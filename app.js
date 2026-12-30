// Het bedieningsscherm. Dit scherm is de baas: het bewaart de wachtrij en vertelt de telefoons hoe het ervoor staat.
let avond = bewaar.lees('avond', null) || { kamer: nieuwId(8), sleutel: nieuwId(16), rij: [], nu: null, beurten: {} };
let tonen = bewaar.lees('tonen', {});        // gemeten of zelf gekozen toonladders per video
const gezien = new Set();                    // aanvragen die al verwerkt zijn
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
  lijn?.stuur('stand', { t: Date.now(), nu: bezig ? licht(avond.nu) : null, klaar: bezig ? null : licht(avond.nu), rij: avond.rij.map(licht), gezien: [...gezien].slice(-40) }, true);
}

function vanTelefoon(b) {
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
      onReady: () => { spelerKlaar = true; teken(); },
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
  speler.unMute(); speler.setVolume(100);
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
  const uniek = new Map([...(avond.nu ? [avond.nu] : []), ...avond.rij, ...NUMMERS].map(n => [n.vid, n]));
  const lijst = [...uniek.values()].filter(n => !tonen[n.vid]);
  if (!lijst.length) return toost('Alle nummers zijn al gemeten.');
  if (!await meterAan()) return;
  check = { lijst, totaal: lijst.length, nu: null };
  checkVolgende();
}
function checkVolgende() {
  clearTimeout(check.klok);
  check.nu = check.lijst.shift();
  if (!check.nu) { toost('Soundcheck klaar.'); return checkStop(); }
  meter.reset();
  speler.unMute();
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
  $('#toon-kop').textContent = !n ? 'Toonsoort' : autotune.uit ? (k ? 'Auto-Tune staat op' : 'Auto-Tune staat op chromatic') : 'Zet Auto-Tune op';
  $('#toon-naam').textContent = k ? majeur(k.t) : meet && s?.seconden > 6 ? majeur(s.toon) + '?' : n ? 'Onbekend' : '–';
  $('#toon-bron').textContent = !n ? '' :
    (k ? 'zelfde noten als ' + mineur(k.t) + '. ' : '') +
    (meet ? `Meten, ${Math.floor(s?.seconden || 0)} seconden gehoord` : !k ? 'Zet de meter aan en speel een stukje' : k.bron === 'schatting' ? 'Schatting, nog niet gemeten' : k.bron === 'gemeten' ? 'Gemeten' : 'Zelf ingesteld');
  $('#toon-kies').value = k ? k.t : '';
  $('#toon-kies').disabled = !n;
  $('#meter span').textContent = !meter.aan ? 'Meter aanzetten' : 'Meet opnieuw';
  $('#meter').classList.toggle('aan', meter.aan);
  // Auto-Tune volgt het nummer dat klaarstaat of speelt.
  if (!check) autotune.zet(k ? k.t : null);
  $('#koppel').classList.toggle('aan', !!autotune.uit);
  $('#koppel span').textContent = autotune.uit ? 'Auto-Tune gekoppeld' : 'Koppel Auto-Tune';
}

function teken() {
  const n = avond.nu || avond.rij[0], speelt = (bezig && !los) || !!check;
  document.body.classList.toggle('speelt', speelt);
  $('#tussen').hidden = speelt;
  $('#t-boven').textContent = !n ? '' : bezig ? 'Speelt in het andere venster' : 'Nu aan de beurt';
  $('#t-naam').textContent = !n ? 'Kies een nummer' : n.naam || n.titel;
  $('#t-nummer').textContent = !n ? 'Zoek links in de lijst of laat iemand de QR-code scannen.' : n.naam ? [n.titel, n.artiest].filter(Boolean).join(' van ') : n.artiest;
  const nu = new Date(), morgen = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() + 1);
  $('#t-let').textContent = n && los === n.vid && !bezig ? 'Deze video mag hier niet spelen. Hij opent in een eigen venster.' :
    n && nu.getMonth() === 11 && nu.getDate() === 31 && morgen - nu < 330000 ? 'Let op: dit nummer loopt waarschijnlijk door middernacht heen.' : '';
  $('#t-start').hidden = !n;
  $('#t-start').textContent = bezig ? 'Klaar, volgende' : 'Start het nummer';
  $('#pauze').disabled = $('#opnieuw').disabled = !bezig || !!los;
  $('#volgende').disabled = !n || !!check;
  $('#volgende').textContent = bezig ? 'Volgende' : 'Sla over';
  $('#soundcheck').textContent = check ? `Stop soundcheck (${check.totaal - check.lijst.length} van ${check.totaal})` : 'Soundcheck';

  const wacht = avond.nu ? avond.rij : avond.rij.slice(1);
  $('#rij').replaceChildren(...wacht.map((i, p) => maak('li', {}, maak('i', {}, String(p + 1).padStart(2, '0') + '.'),
    maak('div', {}, maak('b', {}, i.naam || i.titel), maak('span', {}, i.naam ? i.titel : i.artiest)),
    toonVan(i) && maak('em', { title: 'Toonsoort' }, NOTEN[toonVan(i).t].split('/')[0]),
    maak('button', { title: 'Omhoog', 'aria-label': 'Zet ' + i.titel + ' hoger', onclick: () => schuif(i) }, '↑'),
    maak('button', { title: 'Weghalen', 'aria-label': 'Haal ' + i.titel + ' weg', onclick: () => { avond.rij = avond.rij.filter(x => x !== i); verwerk(); } }, '×'))));
  if (!wacht.length) $('#rij').append(maak('li', { class: 'leeg' }, 'Nog niemand in de rij.'));
  $('#strook').textContent = wacht.length ? 'Hierna: ' + wacht.slice(0, 4).map(i => i.naam ? i.naam + ' met ' + i.titel : i.titel).join('  /  ') : 'Scan de QR-code en zet jezelf in de rij';
  tekenToon();
}
function schuif(i) {
  const p = avond.rij.indexOf(i);
  if (p < 1) return;
  avond.rij.splice(p, 1); avond.rij.splice(p - 1, 0, i);
  [i.ronde, avond.rij[p].ronde] = [Math.min(i.ronde, avond.rij[p].ronde), Math.max(i.ronde, avond.rij[p].ronde)];
  verwerk();
}

function tekenKlok() {
  const nu = new Date(), el = $('#klok');
  if (nu.getMonth() === 0 && nu.getDate() === 1) { el.textContent = 'Gelukkig ' + nu.getFullYear() + '!'; return; }
  if (nu.getMonth() !== 11 || nu.getDate() !== 31) { el.textContent = ''; return; }
  const s = Math.ceil((new Date(nu.getFullYear() + 1, 0, 1) - nu) / 1000), p = x => String(x).padStart(2, '0');
  el.textContent = `Nog ${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)} tot ${nu.getFullYear() + 1}`;
}

/* ---------- knoppen ---------- */
nummerKiezer($('#kiezer'), n => {
  const naam = kort($('#wie').value, 24);
  voegToe({ id: nieuwId(), wie: 'scherm', naam, titel: n.titel, artiest: n.artiest, vid: n.vid });
  $('#wie').value = '';
  toost(n.titel + ' staat in de rij');
});
$('#kiezer input[type=search]').addEventListener('keydown', e => {
  if (e.key === 'Enter') { $('#kiezer .nummers button')?.click(); e.target.select(); }
});
$('#t-start').onclick = () => bezig ? klaar() : start();
$('#pauze').onclick = pauze;
$('#opnieuw').onclick = () => { if (bezig) { speler.seekTo(0); speler.playVideo(); } };
$('#volgende').onclick = () => { if (!avond.nu) pakVolgende(); klaar(); };
$('#soundcheck').onclick = soundcheck;
$('#koppel').onclick = async () => {
  if (autotune.uit) { const k = toonVan(avond.nu || avond.rij[0]); autotune.zet(k ? k.t : null, true); return toost('Toonsoort opnieuw naar Auto-Tune gestuurd'); }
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
  $('#scherm').textContent = aan ? 'Terug' : 'Groot scherm';
}
$('#scherm').onclick = grootScherm;
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('groot')) grootScherm(); });
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, select')) { if (e.key === 'Escape') e.target.blur(); return; }
  if (e.key === '/') { e.preventDefault(); if (document.body.classList.contains('groot')) grootScherm(); $('#kiezer input').focus(); }
  if (e.key === 'f') grootScherm();
  if (e.key === 'n' && !$('#volgende').disabled) $('#volgende').click();
  if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); if (check) return; bezig ? (los ? klaar() : pauze()) : start(); }
});
// Na een klik in de video of op een knop moeten de sneltoetsen blijven werken.
document.addEventListener('click', e => e.target.closest('button')?.blur());

/* ---------- start ---------- */
bezig = false;
bewaar.zet('avond', avond);
const adres = new URL('mee.html', location.href); adres.hash = avond.kamer + '.' + avond.sleutel;
const qr = qrcode(0, 'M'); qr.addData(adres.href); qr.make();
$('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
$('#qr').href = adres.href;
const lijn = new Lijn(avond.kamer, avond.sleutel, { luisterNaar: 'vraag', opBericht: vanTelefoon, opStatus: ok => { $('#lijnstatus').textContent = ok ? 'Telefoons kunnen meedoen' : 'Geen verbinding, opnieuw proberen…'; } });
golf($('#golf'));
teken(); zend(); tekenKlok();
setInterval(tekenKlok, 1000);
setInterval(zend, 20000);
setInterval(() => { if (!bezig) teken(); }, 30000);
window.addEventListener('beforeunload', e => { if (bezig) e.preventDefault(); });
