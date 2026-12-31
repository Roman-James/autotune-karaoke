// Het bedieningsscherm. Dit scherm is de baas: het bewaart de wachtrij en vertelt de telefoons hoe het ervoor staat.
let avond = bewaar.lees('avond', null) || { kamer: nieuwId(8), sleutel: nieuwId(16), rij: [], nu: null, beurten: {} };
let tonen = bewaar.lees('tonen', {});        // gemeten of zelf gekozen toonladders per video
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
  lijn?.stuur('stand', { t: Date.now(), nu: bezig ? licht(avond.nu) : null, klaar: bezig ? null : licht(avond.nu), rij: avond.rij.map(licht), skin: decor.skin, gezien: [...gezien].slice(-40) }, true);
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
  toost(T(`${kort(b.naam, 24)} wants to sing ${kort(b.titel, 90)}`, `${kort(b.naam, 24)} wil ${kort(b.titel, 90)} zingen`));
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
        $('#pauze').textContent = !bezig ? 'Start' : e.data === YT.PlayerState.PAUSED ? T('Resume', 'Verder') : T('Pause', 'Pauze');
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
  if (avond.nu?.apart) los = avond.nu.vid;   // deze mag hier niet spelen en krijgt een eigen venster
}
function start() {
  pakVolgende();
  const n = avond.nu;
  if (!n) return;
  if (los === n.vid) {
    window.open('https://www.youtube.com/watch?v=' + n.vid, 'karaokevideo');
    bezig = true; return verwerk();
  }
  if (!spelerKlaar) return toost(T('YouTube is still loading.', 'YouTube is nog aan het laden.'));
  meter.reset();
  // Bij elke start opnieuw sturen: is Ableton later opgestart of omgeleid, dan klopt het weer.
  { const k = toonVan(n); autotune.zet(k ? k.t : null, true); }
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
meter.opStil = () => tekenToon();
meter.opStop = () => { if (check) checkStop(); tekenToon(); };

async function meterAan() {
  if (meter.aan) return true;
  try { await meter.start(); tekenToon(); return true; }
  catch (e) {
    toost(e.message === 'geen geluid' ? T('Turn on Also allow tab audio in that window.', 'Zet in dat venster ook het delen van tabbladgeluid aan.') : T('Measuring only works if you share this tab with its audio, in Chrome or Brave on a computer.', 'Meten kan alleen als je dit tabblad deelt, met geluid. Dat werkt in Chrome of Brave op een computer.'));
    return false;
  }
}

// Soundcheck: speelt van elk nummer zonder meting een stuk en onthoudt de toonsoort.
async function soundcheck() {
  if (check) return checkStop();
  if (bezig) return toost(T('Wait until this song is done.', 'Wacht tot dit nummer klaar is.'));
  if (!spelerKlaar) return toost(T('YouTube is still loading.', 'YouTube is nog aan het laden.'));
  // Staat er al iets in de rij, dan meet hij alleen dat. Anders de hele lijst.
  const rij = [...(avond.nu ? [avond.nu] : []), ...avond.rij];
  const uniek = new Map((rij.length ? rij : NUMMERS).map(n => [n.vid, n]));
  const lijst = [...uniek.values()].filter(n => !tonen[n.vid]);
  if (!lijst.length) return toost(T('These songs are already measured.', 'Deze nummers zijn al gemeten.'));
  if (!await meterAan()) return;
  check = { lijst, totaal: lijst.length, nu: null };
  checkVolgende();
}
function checkVolgende() {
  clearTimeout(check.klok);
  check.nu = check.lijst.shift();
  if (!check.nu) { toost(T('Soundcheck done.', 'Soundcheck klaar.')); return checkStop(); }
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
  $('#toon-kop').textContent = meet && meter.stil > 12 ? T('Can\'t hear the music', 'Ik hoor geen muziek') : meet ? T('Listening', 'Luistert') : !n ? T('Key', 'Toonsoort') : autotune.uit ? (!autotune.effect ? T('Auto-Tune is off', 'Auto-Tune staat uit') : k ? T('Auto-Tune is set to', 'Auto-Tune staat op') : T('Auto-Tune is on chromatic', 'Auto-Tune staat op chromatic')) : T('Set Auto-Tune to', 'Zet Auto-Tune op');
  $('#toon-naam').textContent = k ? majeur(k.t) : meet && s?.seconden > 6 ? majeur(s.toon) + '?' : n ? T('Unknown', 'Onbekend') : '–';
  $('#toon-bron').textContent = !n ? '' :
    (k ? T('Same notes as ' + mineur(k.t) + '. ', mineur(k.t) + ' heeft dezelfde noten. ') : '') +
    (meet && meter.stil > 12 ? T('Can\'t hear the music. Turn up the Music slider.', 'Ik hoor de muziek niet. Zet de schuif Muziek hoger.') : meet ? T(`Measuring, heard ${Math.floor(s?.seconden || 0)} seconds`, `Meten, ${Math.floor(s?.seconden || 0)} seconden gehoord`) : !k ? meter.aan ? T('Detected while the song plays', 'Wordt herkend zodra het nummer speelt') : T('Click Detect keys, or choose one', 'Klik op Herken toonsoorten, of kies er een') : k.bron === 'schatting' ? T('Estimate, not measured yet', 'Schatting, nog niet gemeten') : k.bron === 'gemeten' ? T('Measured', 'Gemeten') : T('Set by you', 'Zelf ingesteld'));
  $('#toon-kies').value = k ? k.t : '';
  $('#toon-kies').disabled = !n;
  $('#toon-regel').textContent = (k ? '= ' + mineur(k.t) + '. ' : '') + $('#toon-bron').textContent.replace(/^.*?(dezelfde noten|Same notes as [^.]*)\. /, '');
  $('#meter').textContent = !meter.aan ? T('Detect keys', 'Herken toonsoorten') : T('Detect again', 'Herken opnieuw');
  // Auto-Tune volgt het nummer dat klaarstaat of speelt.
  if (!check) autotune.zet(k ? k.t : null);
  $('#koppel').hidden = !!autotune.uit;
  $('#opnieuw-sturen').hidden = !autotune.uit;
  $('#toon').classList.toggle('gekoppeld', !!autotune.uit);
  $('#effect').hidden = !autotune.uit;
  $('#effect').textContent = autotune.effect ? T('Autotune on', 'Autotune aan') : T('Autotune off', 'Autotune uit');
  $('#effect').setAttribute('aria-pressed', String(autotune.effect));
  tekenStem();
}

function teken() {
  const n = avond.nu || avond.rij[0], speelt = (bezig && !los) || !!check;
  document.body.classList.toggle('speelt', speelt);
  $('#tussen').hidden = speelt;
  $('#t-boven').textContent = !n ? '' : bezig ? T('Playing in the other window', 'Speelt in het andere venster') : T('Up now', 'Nu aan de beurt');
  $('#t-naam').textContent = !n ? T('Pick a song', 'Kies een nummer') : n.naam || n.titel;
  $('#t-nummer').textContent = !n ? T('Search on the left, or let someone scan the QR code.', 'Zoek links of laat iemand de QR-code scannen.') : n.naam ? [n.titel, n.artiest].filter(Boolean).join(T(' by ', ' van ')) : n.artiest;
  $('#t-let').textContent = n && los === n.vid && !bezig ? T('This video can\'t play here. It opens in its own window.', 'Deze video mag hier niet spelen. Hij opent in een eigen venster.') : '';
  $('#t-start').hidden = !n;
  $('#t-start').textContent = bezig ? T('Done, next', 'Klaar, volgende') : T('Start the song', 'Start het nummer');
  if (!bezig) $('#pauze').textContent = 'Start';
  else if (spelerKlaar && speler.getPlayerState() !== 2) $('#pauze').textContent = T('Pause', 'Pauze');
  $('#pauze').disabled = !!check || !!los || !n;
  $('#opnieuw').disabled = !bezig || !!los;
  $('#volgende').disabled = !n || !!check;
  $('#volgende').textContent = bezig ? T('Next', 'Volgende') : T('Skip', 'Sla over');
  $('#soundcheck').textContent = check ? `Stop soundcheck (${check.totaal - check.lijst.length}/${check.totaal})` : 'Soundcheck';

  document.body.classList.toggle('leegpodium', !n);
  const wacht = avond.nu ? avond.rij : avond.rij.slice(1);
  if ($('#rij input') !== document.activeElement || !$('#rij input')) $('#rij').replaceChildren(...wacht.map((i, p) => maak('li', {},
    maak('i', {}, String(p + 1).padStart(2, '0') + '.'),
    i.id === naamVoor ? naamVeld(i) : maak('button', { class: 'wie', title: T('Change name', 'Naam aanpassen'), onclick: () => { naamVoor = i.id; teken(); $('#rij input')?.focus(); } }, maak('b', {}, i.naam || i.titel), maak('span', {}, i.naam ? i.titel : i.artiest || T('Who\'s singing?', 'Wie zingt dit?'))),
    maak('button', { class: 'klein', title: T('Move up', 'Omhoog'), 'aria-label': T(`Move ${i.titel} up`, `Zet ${i.titel} hoger`), onclick: () => schuif(i) }, '↑'),
    maak('button', { class: 'klein', title: T('Remove', 'Weghalen'), 'aria-label': T(`Remove ${i.titel}`, `Haal ${i.titel} weg`), onclick: () => { avond.rij = avond.rij.filter(x => x !== i); verwerk(); } }, '×'))));
  if (!wacht.length) $('#rij').replaceChildren(maak('li', { class: 'leeg' }, T('Nobody in the queue yet.', 'Nog niemand in de rij.')));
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
  const veld = maak('input', { maxlength: 24, value: i.naam, placeholder: T(`Who sings ${i.titel}?`, `Wie zingt ${i.titel}?`), 'aria-label': T(`Who sings ${i.titel}`, `Wie zingt ${i.titel}`), onblur: af, onkeydown: e => { if (e.key === 'Enter' || e.key === 'Escape') { e.stopPropagation(); af(); } } });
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
  $('#volume').style.setProperty('--vol', (geluid.demp ? 0 : geluid.v) + '%');
  $('#demp').textContent = geluid.demp ? T('Muted', 'Gedempt') : T('Music', 'Muziek');
  $('#demp').setAttribute('aria-pressed', String(geluid.demp));
  if (spelerKlaar) { speler.setVolume(geluid.v); geluid.demp ? speler.mute() : speler.unMute(); }
}
$('#volume').oninput = e => { geluid.v = +e.target.value; geluid.demp = false; zetVolume(); };
if (TAAL === 'nl') { $('#taal').href = '?lang=en'; $('#uitleglink').href = 'uitleg.html'; }
$('#demp').onclick = () => { geluid.demp = !geluid.demp; zetVolume(); };
$('#effect').onclick = () => { autotune.zetEffect(!autotune.effect); tekenToon(); };

// Stemvolume: stuurt midi-cc 20 op kanaal 16, dat je in Ableton aan de volumeschuif koppelt.
const stemregel = aan => { $('#stemregel').hidden = !aan; bewaar.zet('stemregel', aan); $('#stemkoppel').textContent = aan ? T('Hide voice volume', 'Stemvolume verbergen') : T('Show Ableton voice volume', 'Stemvolume uit Ableton tonen'); };
$('#stemvolume').value = bewaar.lees('stemvolume', 108);
const stemStand = () => $('#stemvolume').style.setProperty('--vol', $('#stemvolume').value / 1.27 + '%'); stemStand();
$('#stemvolume').oninput = e => { stemStand(); bewaar.zet('stemvolume', +e.target.value); if (!autotune.uit) return toost(T('Connect Auto-Tune first.', 'Koppel eerst Auto-Tune.')); autotune.uit.send([0xBF, 20, +e.target.value]); };
$('#stemkoppel').onclick = () => { const aan = $('#stemregel').hidden; stemregel(aan); if (aan) toost(T('Now map the Voice slider to the volume fader in Ableton. See the Ableton guide.', 'Koppel de schuif Stem nog aan de volumeschuif in Ableton. Zie de Ableton-uitleg.')); };
stemregel(bewaar.lees('stemregel', false));

const stem = new Stem($('#stem'), () => autotune.uit && !autotune.effect ? null : toonVan(avond.nu || avond.rij[0])?.t ?? null);
function tekenStem() {
  if (!stem.aan) stem.teken();
  $('#micknop').hidden = stem.aan;
  document.body.classList.toggle('mic', stem.aan);
  $('#herken').hidden = meter.aan;
}
stem.opStop = tekenStem;
async function micAan(id) {
  try { await stem.start(id); bewaar.zet('mic', stem.id); }
  catch (e) {
    // Is het bewaarde apparaat er niet meer, neem dan de standaardmicrofoon.
    if (id && e.name === 'OverconstrainedError') return micAan();
    toost(e.name === 'NotAllowedError' ? T('The browser isn\'t allowed to use the microphone. Allow it with the icon left of the address.', 'De browser mag de microfoon niet gebruiken. Sta het toe bij het icoon links van het adres.') : T('No microphone found.', 'Geen microfoon gevonden.'));
  }
  tekenStem();
}
async function micKiezen() {
  if (!stem.aan) await micAan(bewaar.lees('mic', undefined));
  if (!stem.aan) return;
  $('#miclijst').replaceChildren(...(await stem.apparaten()).map(d => maak('option', { value: d.deviceId, selected: d.deviceId === stem.id }, d.label || T('Microphone', 'Microfoon'))));
  $('#micvak').showModal();
}
$('#micknop').onclick = $('#mickeuze').onclick = micKiezen;
$('#miclijst').onchange = e => micAan(e.target.value);
$('#micuit').onclick = () => { stem.stop(); tekenStem(); };

/* ---------- skins ---------- */
$('#skins').append(...Object.entries(SKINS).map(([id, s]) => maak('button', { 'data-kies': id, onclick: () => kiesSkin(id) }, s.naam)));
function kiesSkin(id) {
  decor.zet(id); bewaar.zet('look', decor.skin);
  for (const k of document.querySelectorAll('#skins button')) k.setAttribute('aria-pressed', String(k.dataset.kies === decor.skin));
  if (!stem.aan) stem.teken();
  zend();
}
// Is er onder de video geen ruimte, zoals op een ultrawide, dan loopt de stem mee in de balk.
function plaatsStem() {
  const balk = $('#balk').offsetHeight, vol = innerHeight - balk - $('#podium').offsetHeight < 30 && !document.body.classList.contains('groot') && innerWidth > 760;
  const plek = vol ? $('#balk') : document.body, m = $('#midden');
  if (m.parentElement !== plek) vol ? $('#ruimte').after(m) : $('#balk').before(m);
  $('#ruimte').hidden = vol;
}

/* ---------- knoppen ---------- */
const kiezer = nummerKiezer($('#kiezer'), n => {
  const item = { id: nieuwId(), wie: 'scherm', naam: '', titel: n.titel, artiest: n.artiest, vid: n.vid, ...(n.apart && { apart: true }) };
  if (avond.nu || avond.rij.length) naamVoor = item.id;
  voegToe(item);
  kiezer.leeg();
  toost(T(`Added ${n.titel}`, `${n.titel} staat in de rij`));
  $('#rij input')?.focus();
}, {
  bladeren: true, magApart: true, openYoutube,
  uitleg: T('Drag the video you want onto this page. Or copy its link and come back here.', 'Sleep de video die je wilt naar deze pagina. Of kopieer de link en kom hier terug.')
});
kiezer.veld.addEventListener('keydown', e => { if (e.key === 'Escape') kiezer.leeg(); });
['sleutel', 'teller', 'zoek', 'skin'].forEach(k => localStorage.removeItem('ak-' + k));   // van de oude zoekfunctie

/* ---------- YouTube in een eigen venster ---------- */
let zoekt = 0;          // tot wanneer we op een keuze uit YouTube wachten
let klembord = false;   // of een gekopieerde link nog mag meedoen
let magLezen = false;
navigator.permissions?.query({ name: 'clipboard-read' }).then(p => { const zet = () => { magLezen = p.state === 'granted'; }; p.onchange = zet; zet(); }, () => {});
function openYoutube(q) {
  // Een link die al op het klembord stond, telt straks niet als keuze.
  if (magLezen) navigator.clipboard.readText().then(t => kiezer.sla(t), () => {});
  // Het venster komt op de plek van de video, zodat de wachtrij zichtbaar blijft. Speelt er iets, dan mag de tekst niet bedekt raken.
  const v = $('main').getBoundingClientRect(), rand = outerHeight - innerHeight, boven = screenY + rand, links = screen.availLeft || 0;
  let x = screenX + v.left, y = boven, b = v.width, h = innerHeight - $('#balk').offsetHeight;
  if (bezig || b < 480) {
    const vrijR = links + screen.availWidth - screenX - outerWidth, vrijL = screenX - links;
    b = Math.max(480, $('#kast').offsetWidth);
    if (vrijR >= 480) x = screenX + outerWidth; else if (vrijL >= 480) x = screenX - b; else x = screenX;
  }
  const w = window.open(zoekAdres(q), 'ytzoek', `popup,left=${Math.round(x)},top=${Math.round(y)},width=${Math.round(b)},height=${Math.round(h)}`);
  if (!w) return T('The browser blocked the YouTube window. Allow pop-ups for this site and try again.', 'De browser hield het YouTube-venster tegen. Sta pop-ups toe voor deze site en probeer het nog een keer.');
  zoekt = Date.now() + 15 * 60000; klembord = true;
}
// De videospeler vangt slepende bestanden op, dus die gaat even op slot zolang je in het andere venster zit.
const slot = () => document.body.classList.toggle('elders', Date.now() < zoekt && !document.hasFocus());
setInterval(slot, 400);
window.addEventListener('focus', async () => {
  slot();
  if (klembord && Date.now() < zoekt && !document.body.classList.contains('sleept')) await kiezer.kijkKlembord();
});
let vanHier = false;
const isLink = e => !vanHier && [...e.dataTransfer.types].some(t => t === 'text/uri-list' || t === 'text/plain');
const sleepUit = () => document.body.classList.remove('sleept');
document.addEventListener('dragstart', () => { vanHier = true; });
document.addEventListener('dragend', () => { vanHier = false; sleepUit(); });
document.addEventListener('dragenter', e => { if (isLink(e)) { e.preventDefault(); document.body.classList.add('sleept'); } });
document.addEventListener('dragover', e => { if (isLink(e)) { e.preventDefault(); e.dataTransfer.dropEffect = /link/i.test(e.dataTransfer.effectAllowed) && !/copy|all|uninit/i.test(e.dataTransfer.effectAllowed) ? 'link' : 'copy'; } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) sleepUit(); });
document.addEventListener('drop', e => {
  if (!isLink(e)) return;
  e.preventDefault(); sleepUit(); klembord = false;
  const tekst = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  const a = new DOMParser().parseFromString(e.dataTransfer.getData('text/html'), 'text/html').querySelector('a');
  kiezer.uitLink(tekst, (a?.title || a?.textContent || '').trim());
});
// Plakken werkt overal op de pagina.
document.addEventListener('paste', e => { const t = e.clipboardData.getData('text'); if (!e.target.closest?.('input') && videoId(t)) { e.preventDefault(); kiezer.uitLink(t); } });

$('#t-start').onclick = () => bezig ? klaar() : start();
$('#pauze').onclick = () => bezig ? pauze() : start();
$('#opnieuw').onclick = () => { if (bezig) { speler.seekTo(0); speler.playVideo(); } };
$('#volgende').onclick = () => { if (!avond.nu) pakVolgende(); klaar(); };
$('#soundcheck').onclick = soundcheck;
$('#opnieuw-sturen').onclick = () => { const k = toonVan(avond.nu || avond.rij[0]); autotune.zet(k ? k.t : null, true); toost(T('Sent the key to Auto-Tune again', 'Toonsoort opnieuw naar Auto-Tune gestuurd')); };
$('#koppel').onclick = async () => {
  try { await autotune.koppel(tekenToon); bewaar.zet('midi', true); toost(T('Connected. The key now follows every song. Key and Scale in the plugin don\'t move, that\'s normal.', 'Gekoppeld. De toonsoort gaat nu vanzelf mee.')); }
  catch (e) { toost(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? T('The browser isn\'t allowed to use MIDI. Allow it with the icon left of the address.', 'De browser mag geen midi gebruiken. Sta het toe bij het icoon links van het adres.') : e.message); }
  tekenToon();
};
if (bewaar.lees('midi', false)) autotune.koppel(tekenToon).then(tekenToon, () => {});
$('#herken').onclick = async () => { if (await meterAan()) toost(geluid.demp || geluid.v < 5 ? T('Detecting keys is on, but the music is muted. Turn it up so the site can hear it.', 'Toonsoorten herkennen staat aan, maar de muziek is stil. Zet hem harder, anders hoort de site niets.') : T('Detecting keys is on. Each song takes about 20 seconds.', 'Toonsoorten herkennen staat aan. Het duurt ongeveer 20 seconden per nummer.')); };
$('#meter').onclick = async () => {
  if (!await meterAan()) return;
  const n = check ? null : avond.nu || avond.rij[0];
  if (n && bezig) { delete tonen[n.vid]; bewaar.zet('tonen', tonen); meter.reset(); }
  tekenToon();
};
$('#toon-kies').append(maak('option', { value: '' }, T('Choose a key', 'Kies een toonsoort')), ...NOTEN.map((_, t) => maak('option', { value: t }, majeur(t) + ' = ' + mineur(t))));
$('#toon-kies').onchange = e => {
  const n = avond.nu || avond.rij[0];
  if (!n) return;
  if (e.target.value === '') delete tonen[n.vid]; else tonen[n.vid] = { t: +e.target.value, bron: 'zelf' };
  bewaar.zet('tonen', tonen); e.target.blur(); teken();
};
$('#leeg').onclick = () => {
  const b = $('#leeg');
  if (!b.dataset.zeker) { b.dataset.zeker = 1; b.textContent = T('Are you sure?', 'Zeker weten?'); setTimeout(() => { delete b.dataset.zeker; b.textContent = T('New night', 'Nieuwe avond'); }, 3500); return; }
  localStorage.removeItem('ak-avond'); location.reload();
};
function grootScherm() {
  const aan = document.body.classList.toggle('groot');
  if (aan) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
  plaatsStem();
  if (aan) toost(T('Space starts and pauses, N is next, F goes back', 'Spatie is start en pauze, N is volgende, F is terug'));
  $('#scherm').textContent = aan ? T('Exit big screen', 'Klein scherm') : T('Big screen', 'Groot scherm');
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
  for (const d of document.querySelectorAll('#menu, #toon')) if (d.open && (!d.contains(e.target) || e.target.closest('#menu .uitklap') && !e.target.closest('#skins'))) d.open = false;
});

/* ---------- start ---------- */
bezig = false;
bewaar.zet('avond', avond);
const adres = new URL('join.html', location.href); adres.search = TAAL === 'nl' ? '?lang=nl' : '?lang=en'; adres.hash = avond.kamer + '.' + avond.sleutel;
$('#qr').href = adres.href;
if (window.qrcode) {
  const qr = qrcode(0, 'M'); qr.addData(adres.href); qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  $('#t-qr').append($('#qr svg').cloneNode(true), maak('b', {}, T('Scan to sing', 'Scan en zing mee')));
} else $('#qr').textContent = T('Phone page', 'Telefoonpagina');
lijn = new Lijn(avond.kamer, avond.sleutel, { luisterNaar: 'vraag', opBericht: vanTelefoon, opStatus: ok => { $('#lijnstatus').textContent = ok ? T('Phones can join', 'Telefoons kunnen meedoen') : T('No connection, trying again…', 'Geen verbinding, opnieuw proberen…'); } });
decor.voeg($('#kast'), 'kolom'); decor.voeg($('#zij'), 'kolom'); decor.voeg($('#balk'), 'plat'); decor.voeg($('#tussen'), 'groot');
kiesSkin(bewaar.lees('look', 'deck')); decor.loop();
new ResizeObserver(() => { if (!stem.aan) stem.teken(); }).observe($('#stem'));
new ResizeObserver(plaatsStem).observe(document.body); document.fonts?.ready.then(() => { if (!stem.aan) stem.teken(); });
teken(); zend();
setInterval(zend, 20000);
window.addEventListener('beforeunload', e => { if (bezig) e.preventDefault(); });
