// Het bedieningsscherm. Dit scherm is de baas: het bewaart de wachtrij en vertelt de telefoons hoe het ervoor staat.
let avond = bewaar.lees('avond', null) || { kamer: nieuwId(8), sleutel: nieuwId(16), rij: [], nu: null, beurten: {} };
let tonen = bewaar.lees('tonen', {});        // gemeten of zelf gekozen toonladders per video
const zoekers = new Map();                   // wanneer een telefoon voor het laatst zocht
const gezien = new Set();                    // aanvragen die al verwerkt zijn
let lijn = null;
let speler = null, spelerKlaar = false, bezig = false, los = null, check = null;

const kort = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
function toost(t) { const el = $('#toost'); el.textContent = t; el.classList.add('aan'); clearTimeout(toost.k); toost.k = setTimeout(() => el.classList.remove('aan'), 4500); }

function toonVan(n) {
  if (!n) return null;
  const eigen = tonen[n.vid];
  if (eigen) return eigen;
  const vast = NUMMERS.find(x => x.vid === n.vid)?.toon;
  return vast == null ? null : { t: vast, bron: 'schatting' };
}

/* ---------- wachtrij ---------- */
// Eerlijke volgorde: wie nog niet geweest is, gaat voor op iemand die al een keer zong.
function voegToe(item) {
  const wie = item.naam.toLowerCase();
  const ronde = i => i.ronde;
  item.ronde = !wie ? Math.max(0, ...avond.rij.map(ronde)) :
    (avond.beurten[wie] || 0) + (avond.nu?.naam.toLowerCase() === wie ? 1 : 0) + avond.rij.filter(i => i.naam.toLowerCase() === wie).length;
  let plek = avond.rij.length;
  while (plek > 0 && avond.rij[plek - 1].ronde > item.ronde) plek--;
  avond.rij.splice(plek, 0, item);
  verwerk();
}

function verwerk() { bewaar.zet('avond', avond); teken(); zend(); }

function zend() {
  const licht = i => i && { id: i.id, wie: i.wie, naam: i.naam, titel: i.titel, artiest: i.artiest };
  lijn?.stuur('stand', { t: Date.now(), nu: bezig ? licht(avond.nu) : null, klaar: bezig ? null : licht(avond.nu), rij: avond.rij.map(licht), youtube: !!youtube.sleutel, gezien: [...gezien].slice(-40) }, true);
}

function vanTelefoon(b) {
  if (b.soort === 'zoek') {
    const nu = Date.now(), wie = kort(b.wie, 20), q = kort(b.q, 60);
    if (!/^\w+$/.test(wie) || !q || nu - (zoekers.get(wie) || 0) < 2000) return;
    zoekers.set(wie, nu);
    youtube.zoek(q, true).then(lijst => ({ lijst }), e => ({ fout: e.message })).then(u => lijn.stuur('gevonden/' + wie, { soort: 'gevonden', id: kort(b.id, 20), ...u }));
    return;
  }
  if (b.soort === 'weg') {
    avond.rij = avond.rij.filter(i => !(i.id === b.id && i.wie === b.wie));
    return verwerk();
  }
  if (b.soort !== 'vraag' || typeof b.id !== 'string' || gezien.has(b.id)) return zend();
  if (!/^[\w-]{11}$/.test(b.vid) || !kort(b.naam, 24) || !kort(b.titel, 90)) return;
  gezien.add(b.id);
  if (avond.rij.filter(i => i.wie === b.wie).length >= 5) return zend();
  voegToe({ id: kort(b.id, 20), wie: kort(b.wie, 20), naam: kort(b.naam, 24), titel: kort(b.titel, 90), artiest: kort(b.artiest, 60), vid: b.vid });
  toost(kort(b.naam, 24) + ' wil ' + kort(b.titel, 90) + ' zingen');
}

/* ---------- afspelen ---------- */
window.onYouTubeIframeAPIReady = () => {
  speler = new YT.Player('speler', {
    width: '100%', height: '100%',
    playerVars: { rel: 0, playsinline: 1, iv_load_policy: 3, origin: location.origin },
    events: {
      onReady: () => { spelerKlaar = true; zetVolume(); teken(); },
      onStateChange: e => {
        if (e.data === YT.PlayerState.ENDED) check ? checkVolgende() : klaar();
        $('#pauze').textContent = e.data === YT.PlayerState.PAUSED ? 'Verder' : 'Pauze';
      },
      onError: () => {
        if (check) return checkVolgende();
        // Mag deze video hier niet spelen, dan opent hij in een eigen venster.
        const n = avond.nu;
        if (!n) return;
        los = n.vid; bezig = false; verwerk();
      }
    }
  });
};
document.head.append(maak('script', { src: 'https://www.youtube.com/iframe_api' }));

function pakVolgende() {
  if (!avond.nu && avond.rij.length) avond.nu = avond.rij.shift();
}
function start() {
  pakVolgende();
  const n = avond.nu;
  if (!n) return;
  if (los === n.vid) {
    window.open('https://www.youtube.com/watch?v=' + n.vid, 'karaokevideo');
    bezig = true; return verwerk();
  }
  if (!spelerKlaar) return toost('YouTube is nog aan het laden.');
  meter.reset();
  zetVolume();
  speler.loadVideoById(n.vid);
  bezig = true;
  verwerk();
}
function klaar() {
  if (avond.nu && bezig) { const w = avond.nu.naam.toLowerCase(); if (w) avond.beurten[w] = (avond.beurten[w] || 0) + 1; }
  if (spelerKlaar) speler.stopVideo();
  avond.nu = null; bezig = false; los = null;
  pakVolgende();
  meter.reset();
  verwerk();
}
function pauze() {
  if (!bezig || !spelerKlaar || los) return;
  speler.getPlayerState() === YT.PlayerState.PAUSED ? speler.playVideo() : speler.pauseVideo();
}

/* ---------- toonsoort ---------- */
let vorigeTijd = 0;
const meter = new ToonsoortMeter(() => {
  // Alleen meten als de video echt loopt, dus niet tijdens reclame of pauze.
  if (!spelerKlaar || speler.getPlayerState() !== 1) return false;
  const t = speler.getCurrentTime(), loopt = t !== vorigeTijd; vorigeTijd = t;
  return loopt;
}, u => {
  const n = check ? check.nu : avond.nu;
  if (!n || (!check && !bezig)) return;
  if (u.klaar && tonen[n.vid]?.bron !== 'zelf' && !meter.vast) {
    meter.vast = true;
    tonen[n.vid] = { t: u.toon, bron: 'gemeten' };
    bewaar.zet('tonen', tonen);
    if (check) return checkVolgende();
  }
  meter.stand = u; tekenToon();
});
const oudeReset = meter.reset.bind(meter);
meter.reset = () => { oudeReset(); meter.vast = false; meter.stand = null; };
meter.opStop = () => { if (check) checkStop(); tekenToon(); };

async function meterAan() {
  if (meter.aan) return true;
  try { await meter.start(); tekenToon(); return true; }
  catch (e) {
    toost(e.message === 'geen geluid' ? 'Zet in het venster van Chrome ook "Tabbladgeluid delen" aan.' : 'Meten kan alleen als je dit tabblad deelt, met geluid. Dat werkt in Chrome op een computer.');
    return false;
  }
}

// Soundcheck: speelt van elk nummer zonder meting een stuk en onthoudt de toonsoort.
async function soundcheck() {
  if (check) return checkStop();
  if (bezig) return toost('Wacht tot dit nummer klaar is.');
  if (!spelerKlaar) return toost('YouTube is nog aan het laden.');
  // Staat er al iets in de rij, dan meet hij alleen dat. Anders de hele lijst.
  const rij = [...(avond.nu ? [avond.nu] : []), ...avond.rij];
  const uniek = new Map((rij.length ? rij : NUMMERS).map(n => [n.vid, n]));
  const lijst = [...uniek.values()].filter(n => !tonen[n.vid]);
  if (!lijst.length) return toost('Deze nummers zijn al gemeten.');
  if (!await meterAan()) return;
  check = { lijst, totaal: lijst.length, nu: null };
  checkVolgende();
}
function checkVolgende() {
  clearTimeout(check.klok);
  check.nu = check.lijst.shift();
  if (!check.nu) { toost('Soundcheck klaar.'); return checkStop(); }
  meter.reset();
  speler.loadVideoById({ videoId: check.nu.vid, startSeconds: 40 });
  check.klok = setTimeout(checkVolgende, 90000); // blijft hij hangen, dan door
  teken();
}
function checkStop() { clearTimeout(check?.klok); check = null; speler.stopVideo(); meter.reset(); teken(); }

/* ---------- tekenen ---------- */
function tekenToon() {
  const n = check ? check.nu : avond.nu || avond.rij[0];
  const k = toonVan(n), s = meter.stand;
  const meet = meter.aan && (bezig || check) && !meter.vast && k?.bron !== 'zelf' && k?.bron !== 'gemeten';
  $('#toon-kop').textContent = !n ? 'Toonsoort' : autotune.uit ? (!autotune.effect ? 'Auto-Tune staat uit' : k ? 'Auto-Tune staat op' : 'Auto-Tune staat op chromatic') : 'Zet Auto-Tune op';
  $('#toon-naam').textContent = k ? majeur(k.t) : meet && s?.seconden > 6 ? majeur(s.toon) + '?' : n ? 'Onbekend' : '–';
  $('#toon-bron').textContent = !n ? '' :
    (k ? mineur(k.t) + ' heeft dezelfde noten. ' : '') +
    (meet ? `Meten, ${Math.floor(s?.seconden || 0)} seconden gehoord` : !k ? 'Zet de meter aan en speel een stukje' : k.bron === 'schatting' ? 'Schatting, nog niet gemeten' : k.bron === 'gemeten' ? 'Gemeten' : 'Zelf ingesteld');
  $('#toon-kies').value = k ? k.t : '';
  $('#toon-kies').disabled = !n;
  $('#meter').textContent = !meter.aan ? 'Meter aanzetten' : 'Meet opnieuw';
  // Auto-Tune volgt het nummer dat klaarstaat of speelt.
  if (!check) autotune.zet(k ? k.t : null);
  $('#koppel').hidden = !!autotune.uit;
  $('#opnieuw-sturen').hidden = !autotune.uit;
  $('#toon').classList.toggle('gekoppeld', !!autotune.uit);
  $('#effect').hidden = !autotune.uit;
  $('#effect').textContent = autotune.effect ? 'Autotune aan' : 'Autotune uit';
  $('#effect').setAttribute('aria-pressed', String(autotune.effect));
  tekenStem();
}

function teken() {
  const n = avond.nu || avond.rij[0], speelt = (bezig && !los) || !!check;
  document.body.classList.toggle('speelt', speelt);
  $('#tussen').hidden = speelt;
  $('#t-boven').textContent = !n ? '' : bezig ? 'Speelt in het andere venster' : 'Nu aan de beurt';
  $('#t-naam').textContent = !n ? 'Kies een nummer' : n.naam || n.titel;
  $('#t-nummer').textContent = !n ? 'Zoek rechtsboven of laat iemand de QR-code scannen.' : n.naam ? [n.titel, n.artiest].filter(Boolean).join(' van ') : n.artiest;
  $('#t-let').textContent = n && los === n.vid && !bezig ? 'Deze video mag hier niet spelen. Hij opent in een eigen venster.' : '';
  $('#t-start').hidden = !n;
  $('#t-start').textContent = bezig ? 'Klaar, volgende' : 'Start het nummer';
  $('#pauze').disabled = $('#opnieuw').disabled = !bezig || !!los;
  $('#volgende').disabled = !n || !!check;
  $('#volgende').textContent = bezig ? 'Volgende' : 'Sla over';
  $('#soundcheck').textContent = check ? `Stop soundcheck (${check.totaal - check.lijst.length} van ${check.totaal})` : 'Soundcheck';

  document.body.classList.toggle('leegpodium', !n);
  const wacht = avond.nu ? avond.rij : avond.rij.slice(1);
  if ($('#rij input') !== document.activeElement || !$('#rij input')) $('#rij').replaceChildren(...wacht.map((i, p) => maak('li', {},
    maak('i', {}, String(p + 1).padStart(2, '0') + '.'),
    i.id === naamVoor ? naamVeld(i) : maak('button', { class: 'wie', title: 'Naam aanpassen', onclick: () => { naamVoor = i.id; teken(); $('#rij input')?.focus(); } }, maak('b', {}, i.naam || i.titel), maak('span', {}, i.naam ? i.titel : i.artiest || 'Wie zingt dit?')),
    maak('button', { class: 'klein', title: 'Omhoog', 'aria-label': 'Zet ' + i.titel + ' hoger', onclick: () => schuif(i) }, '↑'),
    maak('button', { class: 'klein', title: 'Weghalen', 'aria-label': 'Haal ' + i.titel + ' weg', onclick: () => { avond.rij = avond.rij.filter(x => x !== i); verwerk(); } }, '×'))));
  if (!wacht.length) $('#rij').replaceChildren(maak('li', { class: 'leeg' }, 'Nog niemand in de rij.'));
  tekenToon();
}
// Wie een nummer op het scherm toevoegt, kan er meteen een naam bij typen.
let naamVoor = null;
function naamVeld(i) {
  const af = () => {
    if (naamVoor !== i.id) return;
    naamVoor = null;
    const naam = kort(veld.value, 24);
    if (naam && naam !== i.naam && avond.rij.includes(i)) { avond.rij = avond.rij.filter(x => x !== i); i.naam = naam; veld.blur(); voegToe(i); }
    else { veld.blur(); teken(); }
  };
  const veld = maak('input', { maxlength: 24, value: i.naam, placeholder: 'Wie zingt ' + i.titel + '?', 'aria-label': 'Wie zingt ' + i.titel, onblur: af, onkeydown: e => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); af(); } } });
  return veld;
}
function schuif(i) {
  const p = avond.rij.indexOf(i);
  if (p < 1) return;
  avond.rij.splice(p, 1); avond.rij.splice(p - 1, 0, i);
  [i.ronde, avond.rij[p].ronde] = [Math.min(i.ronde, avond.rij[p].ronde), Math.max(i.ronde, avond.rij[p].ronde)];
  verwerk();
}

/* ---------- geluid ---------- */
const geluid = bewaar.lees('geluid', { v: 100, demp: false });
function zetVolume() {
  bewaar.zet('geluid', geluid);
  $('#volume').value = geluid.v;
  $('#demp').textContent = geluid.demp ? 'Gedempt' : 'Muziek';
  $('#demp').setAttribute('aria-pressed', String(geluid.demp));
  if (spelerKlaar) { speler.setVolume(geluid.v); geluid.demp ? speler.mute() : speler.unMute(); }
}
$('#volume').oninput = e => { geluid.v = +e.target.value; geluid.demp = false; zetVolume(); };
$('#demp').onclick = () => { geluid.demp = !geluid.demp; zetVolume(); };
$('#effect').onclick = () => { autotune.zetEffect(!autotune.effect); tekenToon(); };

// Stemvolume: stuurt midi-cc 20 op kanaal 16, dat je in Ableton aan de volumeschuif koppelt.
const stemregel = aan => { $('#stemregel').hidden = !aan; bewaar.zet('stemregel', aan); $('#stemkoppel').textContent = aan ? 'Stemvolume verbergen' : 'Stemvolume uit Ableton tonen'; };
$('#stemvolume').value = bewaar.lees('stemvolume', 108);
$('#stemvolume').oninput = e => { bewaar.zet('stemvolume', +e.target.value); if (!autotune.uit) return toost('Koppel eerst Auto-Tune.'); autotune.uit.send([0xBF, 20, +e.target.value]); };
$('#stemkoppel').onclick = () => { const aan = $('#stemregel').hidden; stemregel(aan); if (aan) toost('Koppel de schuif Stem nog aan de volumeschuif in Ableton. Zie de Ableton-uitleg.'); };
stemregel(bewaar.lees('stemregel', false));

const stem = new Stem($('#stem'), () => autotune.uit && !autotune.effect ? null : toonVan(avond.nu || avond.rij[0])?.t ?? null);
function tekenStem() {
  $('#stem').hidden = !stem.aan; $('#micknop').hidden = stem.aan;
  document.body.classList.toggle('mic', stem.aan);
  $('#instellen').hidden = stem.aan && !!autotune.uit;
}
stem.opStop = tekenStem;
async function micAan(id) {
  try { await stem.start(id); bewaar.zet('mic', stem.id); }
  catch (e) {
    // Is het bewaarde apparaat er niet meer, neem dan de standaardmicrofoon.
    if (id && e.name === 'OverconstrainedError') return micAan();
    toost(e.name === 'NotAllowedError' ? 'Chrome mag de microfoon niet gebruiken. Sta het toe bij het icoon links van het adres.' : 'Geen microfoon gevonden.');
  }
  tekenStem();
}
async function micKiezen() {
  if (!stem.aan) await micAan(bewaar.lees('mic', undefined));
  if (!stem.aan) return;
  $('#miclijst').replaceChildren(...(await stem.apparaten()).map(d => maak('option', { value: d.deviceId, selected: d.deviceId === stem.id }, d.label || 'Microfoon')));
  $('#micvak').showModal();
}
$('#micknop').onclick = $('#mickeuze').onclick = micKiezen;
$('#miclijst').onchange = e => micAan(e.target.value);
$('#micuit').onclick = () => { stem.stop(); tekenStem(); };

/* ---------- knoppen ---------- */
const kiezer = nummerKiezer($('#kiezer'), n => {
  const item = { id: nieuwId(), wie: 'scherm', naam: '', titel: n.titel, artiest: n.artiest, vid: n.vid };
  if (avond.nu || avond.rij.length) naamVoor = item.id;
  voegToe(item);
  kiezer.leeg();
  $('#rij input')?.focus();
}, {
  vanzelf: !!youtube.sleutel,
  opTypen: bezig => document.body.classList.toggle('zoekt', bezig),
  zoekYoutube: q => { if (!youtube.sleutel) { $('#sleutelvak').showModal(); throw new Error('Stel YouTube-zoeken eerst in, of plak hier een YouTube-link.'); } return youtube.zoek(q); }
});
kiezer.veld.addEventListener('keydown', e => { if (e.key === 'Escape') kiezer.leeg(); });
$('#adres').textContent = location.origin + '/*';
$('#sleutelknop').onclick = () => { $('#sleutel').value = youtube.sleutel; $('#sleutelvak').showModal(); };
$('#sleutel-op').onclick = async e => {
  e.preventDefault();
  const s = $('#sleutel').value.trim(), m = $('#sleutelvak .melding');
  if (!s) { m.textContent = 'Plak eerst je sleutel.'; return; }
  m.textContent = 'Testen…';
  try {
    await youtube.vraag(s, 'karaoke');
    bewaar.zet('sleutel', s); bewaar.zet('teller', { dag: youtube.dag(), n: youtube.gebruikt() + 1 });
    location.reload();
  } catch (f) { m.textContent = f.message; }
};
$('#t-start').onclick = () => bezig ? klaar() : start();
$('#pauze').onclick = pauze;
$('#opnieuw').onclick = () => { if (bezig) { speler.seekTo(0); speler.playVideo(); } };
$('#volgende').onclick = () => { if (!avond.nu) pakVolgende(); klaar(); };
$('#soundcheck').onclick = soundcheck;
$('#opnieuw-sturen').onclick = () => { const k = toonVan(avond.nu || avond.rij[0]); autotune.zet(k ? k.t : null, true); toost('Toonsoort opnieuw naar Auto-Tune gestuurd'); };
$('#koppel').onclick = async () => {
  try { await autotune.koppel(tekenToon); bewaar.zet('midi', true); toost('Gekoppeld. De toonsoort gaat nu vanzelf mee.'); }
  catch (e) { toost(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'Chrome mag geen midi gebruiken. Sta het toe bij het icoon links van het adres.' : e.message); }
  tekenToon();
};
if (bewaar.lees('midi', false)) autotune.koppel(tekenToon).then(tekenToon, () => {});
$('#meter').onclick = async () => {
  if (!await meterAan()) return;
  const n = check ? null : avond.nu || avond.rij[0];
  if (n && bezig) { delete tonen[n.vid]; bewaar.zet('tonen', tonen); meter.reset(); }
  tekenToon();
};
$('#toon-kies').append(maak('option', { value: '' }, 'Zelf kiezen'), ...NOTEN.map((_, t) => maak('option', { value: t }, majeur(t) + ' = ' + mineur(t))));
$('#toon-kies').onchange = e => {
  const n = avond.nu || avond.rij[0];
  if (!n) return;
  if (e.target.value === '') delete tonen[n.vid]; else tonen[n.vid] = { t: +e.target.value, bron: 'zelf' };
  bewaar.zet('tonen', tonen); e.target.blur(); teken();
};
$('#leeg').onclick = () => {
  const b = $('#leeg');
  if (!b.dataset.zeker) { b.dataset.zeker = 1; b.textContent = 'Zeker weten?'; setTimeout(() => { delete b.dataset.zeker; b.textContent = 'Nieuwe avond'; }, 3500); return; }
  localStorage.removeItem('ak-avond'); location.reload();
};
function grootScherm() {
  const aan = document.body.classList.toggle('groot');
  if (aan) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
  if (aan) toost('Spatie is start en pauze, N is volgende, F is terug');
  $('#scherm').textContent = aan ? 'Klein scherm' : 'Groot scherm';
}
$('#scherm').onclick = grootScherm;
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('groot')) grootScherm(); });
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, select, dialog')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === '/') { e.preventDefault(); if (document.body.classList.contains('groot')) grootScherm(); kiezer.veld.focus(); }
  if (e.key === 'f') grootScherm();
  if (e.key === 'm') $('#demp').click();
  if (e.key === 'a' && autotune.uit) $('#effect').click();
  if (e.key === 'n' && !$('#volgende').disabled) $('#volgende').click();
  if (e.key === ' ' && !e.target.closest('button, a, summary')) { e.preventDefault(); if (check) return; bezig ? (los ? klaar() : pauze()) : start(); }
});
// Na een klik in de video of op een knop moeten de sneltoetsen blijven werken.
document.addEventListener('click', e => {
  e.target.closest('button')?.blur();
  for (const d of document.querySelectorAll('#menu, #toon')) if (d.open && (!d.contains(e.target) || e.target.closest('#menu .uitklap'))) d.open = false;
});

/* ---------- start ---------- */
bezig = false;
bewaar.zet('avond', avond);
const adres = new URL('mee.html', location.href); adres.hash = avond.kamer + '.' + avond.sleutel;
$('#qr').href = adres.href;
if (window.qrcode) {
  const qr = qrcode(0, 'M'); qr.addData(adres.href); qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  $('#t-qr').append($('#qr svg').cloneNode(true), maak('b', {}, 'Scan en zing mee'));
} else $('#qr').textContent = 'Telefoonpagina';
lijn = new Lijn(avond.kamer, avond.sleutel, { luisterNaar: 'vraag', opBericht: vanTelefoon, opStatus: ok => { $('#lijnstatus').textContent = ok ? 'Telefoons kunnen meedoen' : 'Geen verbinding, opnieuw proberen…'; } });
golf($('#golf'));
teken(); zend();
setInterval(zend, 20000);
window.addEventListener('beforeunload', e => { if (bezig) e.preventDefault(); });
