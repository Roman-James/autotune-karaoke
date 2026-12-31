// Taal: Engels is de standaard, ?language=nl is Nederlands. De keuze wordt onthouden.
const TAAL = (() => {
  const q = new URLSearchParams(location.search).get('language');
  try { if (q) localStorage.setItem('ak-language', q); return (q || localStorage.getItem('ak-language')) === 'nl' ? 'nl' : 'en'; } catch { return q === 'nl' ? 'nl' : 'en'; }
})();
const T = (en, nl) => TAAL === 'nl' ? nl : en;
if (TAAL === 'nl') {
  document.documentElement.lang = 'nl';
  for (const el of document.querySelectorAll('[data-nl]')) el.innerHTML = el.dataset.nl;
  for (const el of document.querySelectorAll('[data-nl-tip]')) { for (const a of ['placeholder', 'aria-label', 'title']) if (el.hasAttribute(a)) el.setAttribute(a, el.dataset.nlTip); }
}

// Gedeeld door het grote scherm en de telefoons.
const NOTEN = ['C', 'C#/Db', 'D', 'D#/Eb', 'E', 'F', 'F#/Gb', 'G', 'G#/Ab', 'A', 'A#/Bb', 'B'];
const majeur = t => NOTEN[t] + ' major';
const mineur = t => NOTEN[(t + 9) % 12] + ' minor';

const $ = (s, el = document) => el.querySelector(s);
function maak(tag, attrs = {}, ...kinderen) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kinderen.filter(k => k != null && k !== false));
  return el;
}
const nieuwId = (n = 10) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

const bewaar = {
  lees(k, anders) { try { return JSON.parse(localStorage.getItem('ak-' + k)) ?? anders; } catch { return anders; } },
  zet(k, v) { try { localStorage.setItem('ak-' + k, JSON.stringify(v)); } catch {} }
};

// Haalt het video-id uit elke vorm van YouTube-link.
function videoId(tekst) {
  const m = String(tekst).match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})(?![\w-])/);
  return m ? m[1] : null;
}

// YouTube antwoordt 401 als een video niet op andere sites mag spelen.
async function controleerVideo(vid) {
  const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid));
  if (r.ok) return { mag: true, titel: (await r.json()).title };
  if (r.status === 401 || r.status === 403) return { mag: false };
  return { mag: false, bestaatNiet: true };
}

// Verbinding tussen scherm en telefoons. Loopt over twee openbare doorgeefservers tegelijk,
// zodat de avond doorgaat als er een uitvalt. Alles is versleuteld met de sleutel uit de QR-code.
const SERVERS = window.TESTSERVERS || ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];

// Laadt de verbindingscode los van de rest, met nieuwe pogingen. Zo werkt het scherm ook als dit een keer mislukt.
async function laadMqtt() {
  for (let poging = 0; !window.mqtt; poging++) {
    await new Promise(klaar => document.head.append(maak('script', { src: 'lib/mqtt.min.js' + (poging ? '?' + poging : ''), onload: klaar, onerror: klaar })));
    if (!window.mqtt) await new Promise(r => setTimeout(r, Math.min(15000, 1000 * 2 ** poging)));
  }
}

const publiceer = (c, [onderwerp, pakket, opties]) => c.publish(onderwerp, mqtt.Buffer ? mqtt.Buffer.from(pakket) : pakket, opties);

class Lijn {
  constructor(kamer, sleutel, { luisterNaar, opBericht, opStatus }) {
    this.basis = 'autotune-karaoke/' + kamer + '/';
    this.opStatus = opStatus;
    this.gehad = new Set();
    this.klaar = crypto.subtle.digest('SHA-256', new TextEncoder().encode(sleutel))
      .then(h => crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']))
      .then(k => { this.k = k; });
    this.laatste = null;
    this.clients = [];
    laadMqtt().then(() => { this.clients = SERVERS.map(url => {
      const c = mqtt.connect(url, { clientId: 'ak' + nieuwId(12), reconnectPeriod: 2500, connectTimeout: 8000, keepalive: 25 });
      c.on('connect', () => {
        for (const l of [].concat(luisterNaar)) c.subscribe(this.basis + l);
        if (this.laatste) publiceer(c, this.laatste);
        this.meld();
      });
      c.on('close', () => this.meld());
      c.on('error', () => {});
      c.on('message', async (_, data) => {
        await this.klaar;
        try {
          const b = new Uint8Array(data);
          const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, this.k, b.slice(12));
          const bericht = JSON.parse(new TextDecoder().decode(open));
          if (this.gehad.has(bericht._)) return;
          this.gehad.add(bericht._);
          opBericht(bericht);
        } catch { /* niet voor ons */ }
      });
      return c;
    }); });
  }
  get verbonden() { return this.clients.some(c => c.connected); }
  meld() { this.opStatus?.(this.verbonden); }
  async stuur(naar, inhoud, onthoud = false) {
    await this.klaar;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const dicht = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.k,
      new TextEncoder().encode(JSON.stringify({ ...inhoud, _: nieuwId(12) }))));
    const pakket = new Uint8Array(12 + dicht.length);
    pakket.set(iv); pakket.set(dicht, 12);
    const args = [this.basis + naar, pakket, { retain: onthoud, qos: 0 }];
    if (onthoud) this.laatste = args;
    for (const c of this.clients) if (c.connected) publiceer(c, args);
  }
}

// Zoeken gaat op YouTube zelf: YouTube laat zijn zoekpagina niet in een andere site zetten, dus die opent in een eigen venster.
// Een gekozen video komt terug door hem naar de site te slepen of door de link te kopiëren.
const zoekAdres = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(/karaoke|instrumental/i.test(q) ? q : q + ' karaoke');

// Eén zoekveld voor alles: de vaste lijst, YouTube en geplakte links.
// opties.openYoutube(q) opent YouTube en geeft een Error-tekst terug als dat niet lukt; opties.uitleg is de hulptekst daarna.
const plat = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/g, 'o').replace(/\$/g, 's').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Voor snel zoeken staat elk stukje van de lijst als één lange tekst klaar, met per nummer een regel ' titel \t artiest \t extra'.
const ZOEKTEKST = [];
function maakVindbaar(nummers) {
  const plek = new Int32Array(nummers.length + 1); let s = '';
  nummers.forEach((n, i) => {
    plek[i] = s.length;
    const t = n.artiest + ' ' + n.titel;
    // 'AC/DC' en 'Jay-Z' ook aan elkaar vindbaar maken.
    s += ' ' + plat(n.titel) + ' \t ' + plat(n.artiest) + ' \t' + (/\w[-/]\w/.test(t) ? ' ' + plat(t.replace(/[-/]/g, '')) : '') + '\n';
  });
  plek[nummers.length] = s.length;
  ZOEKTEKST.push({ s, plek, nummers });
}
for (const n of NUMMERS) n.l = LABELS[n.vid] || '';
maakVindbaar(NUMMERS);

// De grote lijst: per regel artiest, titel, video en labels, met de bekendste nummers bovenaan.
// Komt pas na de pagina zelf binnen en wordt in stukjes klaargezet, zodat niets hapert. De minder bekende helft volgt daarna.
const BIEB = [];
let biebBinnen = false;
async function haalBieb(bestand) {
  for (let poging = 0; poging < 5; poging++) {
    try {
      const r = await fetch(bestand);
      if (!r.ok) throw 0;
      const regels = (await r.text()).split('\n');
      for (let i = 0; i < regels.length; i += 1500) {
        const deel = [];
        for (const regel of regels.slice(i, i + 1500)) {
          const [artiest, titel, vid, l = ''] = regel.split('\t');
          if (vid) deel.push({ artiest, titel, vid, l });
        }
        maakVindbaar(deel); BIEB.push(...deel);
        await new Promise(r => setTimeout(r));
      }
      return true;
    } catch { await new Promise(r => setTimeout(r, 2000 * 2 ** poging)); }
  }
  return false;
}
const biebKlaar = (async () => {
  if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r, { once: true }));
  return haalBieb('bieb.txt');
})();
const biebHelemaal = biebKlaar.then(() => haalBieb('bieb2.txt'));

const VULWOORD = new Set(['the', 'and', 'en', 'n', 'ft', 'feat', 'karaoke']);
// Elk nummer heeft labels: een kleine letter voor de taal, een cijfer voor de jaren, hoofdletters voor de categorieën.
const TALEN = [['e', 'English', 'Engels'], ['n', 'Dutch', 'Nederlands'], ['d', 'German', 'Duits'], ['f', 'French', 'Frans'], ['i', 'Italian', 'Italiaans'], ['s', 'Spanish', 'Spaans']];
const JAREN = [['6', '60s and older', '60 en ouder'], ['7', '70s', 'Jaren 70'], ['8', '80s', 'Jaren 80'], ['9', '90s', 'Jaren 90'], ['0', '2000s', 'Jaren 00'], ['1', '2010s', 'Jaren 10'], ['2', '2020s', 'Jaren 20']];
// Lijntekeningen op een raster van 16, allemaal even dik.
const LIJNEN = {
  alles: 'M2 3.5h12M2 8h12M2 12.5h12', mee: 'M3.3 5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M1 14c0-3.2 1.6-4.8 4.5-4.8S10 10.8 10 14M10.5 2.9a2.2 2.2 0 0 1 0 4.2M12 9.6c2 .6 3 2 3 4.4',
  golf: 'M1 12h4V7h4V3h3v6h3', duet: 'M1.5 8a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0-8.4 0M6.1 8a4.2 4.2 0 1 0 8.4 0a4.2 4.2 0 1 0-8.4 0', hart: 'M8 14L2.2 8.2a3.5 3.5 0 0 1 5-5L8 4l.8-.8a3.5 3.5 0 0 1 5 5z',
  vlag: 'M1.5 3h13v10h-13zM1.5 6.3h13M1.5 9.7h13', bier: 'M3 4.5h7.5V14H3zM10.5 6.5H14V11h-3.5M5.5 7.5v3.5M8 7.5v3.5M3 4.5c0-3 3-3 3.7-1.4C8 1.6 10.500 2.200 10.500 4.500', traan: 'M8 1.500C5 6 3.500 8 3.500 10.200a4.500 4.500 0 0 0 9 0C12.500 8 11 6 8 1.500z',
  gem: 'M4 2.500h8L15 6.500 8 14 1 6.500zM1 6.500h14M8 2.500L5.500 6.500 8 14l2.500-7.500z',
  ster: 'M8 1.500l2 4.300 4.700.600-3.500 3.200.900 4.700L8 12l-4.100 2.300.900-4.700L1.300 6.400 6 5.800z', flits: 'M9.500 1L3 9h4.500L6.500 15 13 7H8.500z', mic: 'M6 1.500h4V9H6zM3 7c0 3.200 2 5 5 5s5-1.800 5-5M8 12v3', plaat: 'M1.500 8a6.500 6.500 0 1 0 13 0a6.500 6.500 0 1 0-13 0M6.500 8a1.500 1.500 0 1 0 3 0a1.500 1.500 0 1 0-3 0',
  bal: 'M2.500 9.500a5.500 5.500 0 1 0 11 0a5.500 5.500 0 1 0-11 0M8 1v3M2.500 9.500h11M8 4c-3 3.500-3 7.500 0 11M8 4c3 3.500 3 7.500 0 11', hoed: 'M1 10c2 3.600 12 3.600 14 0M3.800 11.700L5 4.500C5.800 2.600 7 3.200 8 4c1-.800 2.200-1.400 3 .500l1.200 7.200', zon: 'M5 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.500 1.500M11.500 11.500L13 13M13 3l-1.500 1.500M4.500 11.500L3 13',
  stick: 'M4 5a4 4 0 1 0 8 0a4 4 0 1 0-8 0M7 9v6h2V9', masker: 'M2.500 2.500h11V8c0 3.500-2.500 6-5.500 6s-5.500-2.500-5.500-6zM5 6.300h2M9 6.300h2M5.500 9.700c1.500 1.500 3.500 1.500 5 0', ballon: 'M4 5.800a4 4.600 0 1 0 8 0a4 4.600 0 1 0-8 0M8 10.500c-1.500 1.500 1.500 3 0 4.500', boom: 'M8 1L4 6.500h2L2.500 12h11L10 6.500h2zM8 12v3',
  taal: 'M1.500 8a6.500 6.500 0 1 0 13 0a6.500 6.500 0 1 0-13 0M1.500 8h13M8 1.500c-3.500 4-3.500 9 0 13M8 1.500c3.500 4 3.500 9 0 13', jaren: 'M2 3.500h12V14H2zM2 7h12M5 1.500v3M11 1.500v3'
};
const lijn2 = naam => { const s = maak('span', { class: 'teken', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 16 16"><path d="${LIJNEN[naam]}"/></svg>`; return s; };

function zoekInLijst(q, past = () => true) {
  const heel = plat(q), alle = heel.split(' ').filter(Boolean), echt = alle.filter(w => !VULWOORD.has(w));
  const woorden = (echt.length ? echt : alle).sort((a, b) => b.length - a.length);
  if (!woorden.length) return [];
  const goed = [], eigen = [], eerst = woorden[0], naald = eerst.length > 2 ? eerst : ' ' + eerst;
  // Het langste woord wijst de regels aan, de andere woorden hoeven alleen daar te kloppen.
  for (const { s, plek, nummers } of ZOEKTEKST) {
    for (let p = s.indexOf(naald), i = 0; p >= 0; p = s.indexOf(naald, plek[i + 1])) {
      if (p >= plek[i + 1]) { let a = i + 1, z = nummers.length; while (z - a > 1) { const m = (a + z) >> 1; if (plek[m] <= p) a = m; else z = m; } i = a; }
      const kop = s.startsWith(heel, plek[i] + 1), precies = kop && s[plek[i] + 1 + heel.length] === ' ' && s[plek[i] + 2 + heel.length] === '\t';
      if (goed.length > 2e4 && !precies || !past(nummers[i])) continue;   // bij één letter past bijna alles
      const regel = s.slice(plek[i], plek[i + 1]);
      let punten = 0;
      for (const w of woorden) {
        if (regel.includes(' ' + w)) punten += 2;
        else if (w.length > 2 && regel.includes(w)) punten += 1;
        else { punten = -1; break; }
      }
      if (punten < 0) continue;
      if (regel.includes('\t ' + heel + ' \t')) eigen.push(goed.length); else if (precies) punten += 3; else if (kop) punten += 1;
      goed.push({ n: nummers[i], p: punten });
    }
  }
  // 'queen' is de band, 'hello' is een titel: alleen een artiest met veel nummers gaat voor.
  for (const i of eigen) goed[i].p += eigen.length > 7 ? 4 : 2;
  return goed.sort((a, b) => b.p - a.p).map(x => x.n);
}

function nummerKiezer(plek, opKeuze, { openYoutube, uitleg, bladeren = false, magApart = false }) {
  let groep = null, beurt = 0, laatste = '', gehad = null, toon = 50, stand = {};
  const veld = maak('input', { type: 'search', placeholder: T('Search a song', 'Zoek een nummer'), 'aria-label': T('Search a song or paste a YouTube link', 'Zoek een nummer of plak een YouTube-link'), autocomplete: 'off', enterkeyhint: 'search' });
  // Het kruisje maakt het veld leeg en gaat terug naar de categorieën.
  const wis = maak('button', { type: 'button', class: 'knop wis', title: T('Clear', 'Wissen'), 'aria-label': T('Clear search', 'Zoekopdracht wissen'), hidden: '', onclick: () => wissen() }, '×');
  const form = maak('form', { class: 'zoekbalk', role: 'search', onsubmit: e => { e.preventDefault(); naarYoutube(); } }, veld, wis, maak('button', { class: 'knop', 'aria-label': T('Search on YouTube', 'Zoek op YouTube') }, T('Search', 'Zoek')));
  const uit = maak('div', { class: 'uitkomst scherm' });
  // Twee filters, die overal op werken: op de categorieën, op een open lijst en op zoeken.
  const kies = { taal: '', jaren: '' };
  const past = n => (!kies.taal || n.l.includes(kies.taal)) && (!kies.jaren || n.l.includes(kies.jaren));
  const filter = (soort, naam, alle, keuzes) => {
    const s = maak('select', { 'aria-label': naam, onchange: () => { kies[soort] = s.value; vak.classList.toggle('aan', !!s.value); s.options[0].textContent = s.value ? alle : naam; tel(); teken(stand); } }, maak('option', { value: '' }, naam), ...keuzes.map(([w, en, nl]) => maak('option', { value: w }, T(en, nl))));
    const vak = maak('label', { class: 'filter' }, lijn2(soort), s);
    return vak;
  };
  const filters = maak('div', { class: 'filters' }, filter('taal', T('Language', 'Taal'), T('All languages', 'Alle talen'), TALEN), filter('jaren', T('Decade', 'Jaren'), T('All decades', 'Alle jaren'), JAREN));
  plek.replaceChildren(form, ...(bladeren ? [filters] : []), uit);
  let aantallen = null;
  function tel() {
    if (!biebBinnen) return;
    aantallen = { '': 0 };
    for (const l of [NUMMERS, BIEB]) for (const n of l) if (past(n)) { aantallen['']++; for (const k of n.l) aantallen[k] = (aantallen[k] || 0) + 1; }
  }
  // Een categorie begint met het handgekozen deel, daarna komt de rest van de grote lijst op bekendheid.
  function inhoud(g) {
    if (!g[0]) return [...NUMMERS, ...BIEB].filter(past);
    const begin = g[4].map(([artiest, titel, vid, l]) => ({ artiest, titel, vid, l })), al = new Set(begin.map(n => n.vid));
    return [...begin, ...NUMMERS.filter(n => n.l.includes(g[0]) && !al.has(n.vid)), ...BIEB.filter(n => n.l.includes(g[0]) && !al.has(n.vid))].filter(past);
  }

  const rij = n => maak('li', {}, maak('button', { type: 'button', onclick: () => opKeuze(n) }, maak('span', {}, maak('b', {}, n.titel), maak('small', {}, n.artiest || ''))));
  const knop = (tekst, onclick) => maak('button', { type: 'button', class: 'knop breed', onclick }, tekst);
  // Na het kiezen blijft de categorie open staan, op dezelfde plek.
  function wissen() { beurt++; veld.value = ''; groep = null; teken(); veld.focus(); }
  function leeg() { beurt++; if (!veld.value && groep) return; const hoog = veld.value ? 0 : uit.scrollTop; veld.value = ''; teken(); uit.scrollTop = hoog; }

  // Scrol je naar het einde, dan komt de rest er vanzelf bij.
  const eind = new IntersectionObserver(r => { if (r.some(x => x.isIntersecting)) teken(stand, toon + 100); }, { rootMargin: '200px' });
  function meerKnop() { const k = knop(T('Show more', 'Meer tonen'), () => teken(stand, toon + 100)); eind.disconnect(); eind.observe(k); return k; }

  function teken(nieuw = {}, meer = 50) {
    stand = nieuw; toon = meer;
    const hoog = uit.scrollTop;
    const q = veld.value.trim(), deel = [];
    wis.hidden = !veld.value;
    if (stand.bezig) deel.push(maak('p', { class: 'hint' }, T('Checking the video…', 'Video controleren…')));
    if (stand.fout) deel.push(maak('p', { class: 'melding', role: 'alert' }, stand.fout));
    if (stand.apart) deel.push(knop(T('Add it anyway', 'Toch toevoegen'), () => opKeuze(stand.apart)), maak('p', { class: 'hint' }, T('It will open in its own window when it\'s their turn.', 'Hij opent in een eigen venster als het zover is.')));
    if (stand.open) deel.push(maak('p', { class: 'hint' }, uitleg), knop(T('Paste link', 'Plak link'), plakken));
    else if (q && !stand.bezig) deel.push(knop(T('Search on YouTube', 'Zoek op YouTube'), naarYoutube));
    const eigen = q && !videoId(q) ? zoekInLijst(q, past) : [];
    if (q && !videoId(q) && !eigen.length && !stand.bezig && !stand.open && !stand.fout) deel.push(maak('p', { class: 'hint' }, biebBinnen ? T('Not in the list. Try another spelling, or search on YouTube.', 'Staat niet in de lijst. Probeer een andere spelling of zoek op YouTube.') + (kies.taal || kies.jaren ? T(' A filter is on.', ' Er staat een filter aan.') : '') : T('Still loading the song list…', 'De nummerlijst laadt nog…')));
    if (eigen.length) deel.push(maak('ul', { class: 'nummers' }, ...eigen.slice(0, toon).map(rij)));
    if (eigen.length > toon) deel.push(meerKnop());
    if (!q && bladeren && !groep) deel.push(maak('ul', { class: 'groepen' }, ...[['', 'alles', 'All songs', 'Alle nummers'], ...GROEPEN].filter(g => !aantallen || aantallen[g[0]]).map(g => maak('li', {}, maak('button', { type: 'button', onclick: () => { groep = g; teken(); } }, lijn2(g[1]), maak('span', {}, T(g[2], g[3])), aantallen && maak('small', {}, aantallen[g[0]].toLocaleString(T('en-US', 'nl-NL'))))))));
    if (!q && bladeren && groep) {
      const alle = inhoud(groep);
      deel.push(maak('div', { class: 'terug' }, maak('button', { type: 'button', class: 'knop icoon terugknop', title: T('All categories', 'Alle categorieën'), 'aria-label': T('All categories', 'Alle categorieën'), onclick: () => { groep = null; teken(); } }), lijn2(groep[1]), maak('h3', {}, T(groep[2], groep[3]))));
      if (alle.length) deel.push(maak('ul', { class: 'nummers' }, ...alle.slice(0, toon).map(rij)));
      else deel.push(maak('p', { class: 'hint' }, biebBinnen ? T('Nothing here with these filters.', 'Niets gevonden met deze filters.') : T('Still loading the song list…', 'De nummerlijst laadt nog…')));
      if (alle.length > toon) deel.push(meerKnop());
    }
    uit.replaceChildren(...deel);
    uit.scrollTop = meer > 50 ? hoog : 0;
  }

  // Moet direct in de klik gebeuren, anders houdt de browser het venster tegen.
  function naarYoutube() {
    const q = veld.value.trim();
    if (!q) return veld.focus();
    if (videoId(q)) return uitLink(q);
    laatste = q; beurt++;
    const fout = openYoutube(q);
    teken(fout ? { fout } : { open: true });
  }

  // Controleert meteen of de video hier mag spelen, dus niet pas als de zanger klaarstaat.
  async function uitLink(tekst, titel) {
    const vid = videoId(tekst), ik = ++beurt;
    if (!vid) return teken({ fout: T('That isn\'t a YouTube link.', 'Dat is geen YouTube-link.'), open: true });
    gehad = vid;
    teken({ bezig: true });
    try {
      const v = await controleerVideo(vid).catch(() => { throw new Error(T('Can\'t reach YouTube. Try again.', 'Geen verbinding met YouTube. Probeer het nog een keer.')); });
      if (ik !== beurt) return;
      if (v.bestaatNiet) throw new Error(T('YouTube can\'t find this video.', 'YouTube kan deze video niet vinden.'));
      if (v.mag) return opKeuze({ vid, titel: v.titel.slice(0, 90), artiest: '' });
      teken({ fout: T('This video isn\'t allowed to play here. That goes for almost everything by Sing King and KaraFun. Pick another version.', 'Deze video mag hier niet spelen. Dat geldt voor bijna alles van Sing King en KaraFun. Kies een andere versie.'), apart: magApart && { vid, titel: (titel || laatste || 'YouTube').slice(0, 90), artiest: '', apart: true } });
    } catch (e) { if (ik === beurt) teken({ fout: e.message }); }
  }

  async function plakken() {
    try { await uitLink(await navigator.clipboard.readText()); }
    catch { veld.focus(); teken({ fout: T('Paste the link in the search field.', 'Plak de link in het zoekveld.'), open: true }); }
  }
  // Na het terugkomen van YouTube: staat er een nieuwe videolink op het klembord, dan is dat de keuze.
  async function kijkKlembord() {
    try { const t = await navigator.clipboard.readText(), vid = videoId(t); if (vid && vid !== gehad) await uitLink(t); return true; } catch { return false; }
  }
  veld.addEventListener('keydown', e => { if (e.key === 'Escape' && veld.value) { e.preventDefault(); e.stopImmediatePropagation(); wissen(); } });
  veld.addEventListener('input', () => { beurt++; teken(); if (videoId(veld.value)) uitLink(veld.value); });
  teken();
  function lijstErbij() {
    biebBinnen = true;
    if (!BIEB.length) return teken(stand);
    tel();
    const hoog = uit.scrollTop;
    if (!stand.bezig && !stand.fout && !stand.open) { teken(stand, toon); uit.scrollTop = hoog; }
    const aantal = (Math.floor((BIEB.length + NUMMERS.length) / 1000) * 1000).toLocaleString(T('en-US', 'nl-NL'));
    veld.placeholder = T(`${aantal} songs`, `${aantal} nummers`);
  }
  biebKlaar.then(lijstErbij); biebHelemaal.then(lijstErbij);
  return { veld, leeg, uitLink, kijkKlembord, sla: t => { gehad = videoId(t) || gehad; } };
}
