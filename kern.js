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
// 'AC/DC' en 'Jay-Z' ook aan elkaar vindbaar maken.
const maakVindbaar = n => {
  const t = n.artiest + ' ' + n.titel;
  n.zoek = ' ' + plat(t) + (/\w[-/]\w/.test(t) ? ' ' + plat(t.replace(/[-/]/g, '')) : '');
  n.kop = plat(n.titel); n.wie = plat(n.artiest);
  return n;
};
NUMMERS.forEach(maakVindbaar);

// De grote lijst: per regel artiest, titel, video en duur, met de bekendste nummers bovenaan.
// Komt pas na de pagina zelf binnen en wordt in stukjes klaargezet, zodat niets hapert.
const BIEB = [];
let biebBinnen = false;
const biebKlaar = (async () => {
  if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r, { once: true }));
  for (let poging = 0; poging < 5; poging++) {
    try {
      const r = await fetch('bieb.txt');
      if (!r.ok) throw 0;
      const regels = (await r.text()).split('\n');
      for (let i = 0; i < regels.length;) {
        for (const eind = performance.now() + 8; i < regels.length && performance.now() < eind; i++) {
          const [artiest, titel, vid] = regels[i].split('\t');
          if (vid) BIEB.push(maakVindbaar({ artiest, titel, vid }));
        }
        await new Promise(r => setTimeout(r));
      }
      return true;
    } catch { await new Promise(r => setTimeout(r, 2000 * 2 ** poging)); }
  }
  return false;
})();

const VULWOORD = new Set(['the', 'and', 'en', 'n', 'ft', 'feat', 'karaoke']);
function zoekInLijst(q) {
  const heel = plat(q), alle = heel.split(' ').filter(Boolean), echt = alle.filter(w => !VULWOORD.has(w));
  const woorden = (echt.length ? echt : alle).map(w => [w, ' ' + w]);
  if (!woorden.length) return [];
  const goed = [], eigen = [];
  const kijk = n => {
    let p = 0;
    for (const [w, begin] of woorden) {
      if (n.zoek.includes(begin)) p += 2;
      else if (w.length > 2 && n.zoek.includes(w)) p += 1;
      else return;
    }
    if (n.wie === heel) eigen.push(goed.length); else if (n.kop === heel) p += 3; else if (n.kop.startsWith(heel)) p += 1;
    goed.push({ n, p });
  };
  NUMMERS.forEach(kijk); BIEB.forEach(kijk);
  // 'queen' is de band, 'hello' is een titel: alleen een artiest met veel nummers gaat voor.
  for (const i of eigen) goed[i].p += eigen.length > 7 ? 4 : 2;
  return goed.sort((a, b) => b.p - a.p).map(x => x.n);
}

function nummerKiezer(plek, opKeuze, { openYoutube, uitleg, bladeren = false, magApart = false }) {
  let groep = null, beurt = 0, laatste = '', gehad = null, toon = 50, stand = {};
  const veld = maak('input', { type: 'search', placeholder: T('Search a song', 'Zoek een nummer'), 'aria-label': T('Search a song or paste a YouTube link', 'Zoek een nummer of plak een YouTube-link'), autocomplete: 'off', enterkeyhint: 'search' });
  const form = maak('form', { class: 'zoekbalk', role: 'search', onsubmit: e => { e.preventDefault(); naarYoutube(); } }, veld, maak('button', { class: 'knop', 'aria-label': T('Search on YouTube', 'Zoek op YouTube') }, T('Search', 'Zoek')));
  const uit = maak('div', { class: 'uitkomst scherm' });
  plek.replaceChildren(form, uit);

  const rij = n => maak('li', {}, maak('button', { type: 'button', onclick: () => opKeuze(n) }, maak('span', {}, maak('b', {}, n.titel), maak('small', {}, n.artiest || ''))));
  const knop = (tekst, onclick) => maak('button', { type: 'button', class: 'knop breed', onclick }, tekst);
  // Na het kiezen blijft de categorie open staan, op dezelfde plek.
  function leeg() { const hoog = veld.value ? 0 : uit.scrollTop; beurt++; veld.value = ''; teken(); uit.scrollTop = hoog; }

  function teken(nieuw = {}, meer = 50) {
    stand = nieuw; toon = meer;
    const hoog = uit.scrollTop;
    const q = veld.value.trim(), deel = [];
    if (stand.bezig) deel.push(maak('p', { class: 'hint' }, T('Checking the video…', 'Video controleren…')));
    if (stand.fout) deel.push(maak('p', { class: 'melding', role: 'alert' }, stand.fout));
    if (stand.apart) deel.push(knop(T('Add it anyway', 'Toch toevoegen'), () => opKeuze(stand.apart)), maak('p', { class: 'hint' }, T('It will open in its own window when it\'s their turn.', 'Hij opent in een eigen venster als het zover is.')));
    if (stand.open) deel.push(maak('p', { class: 'hint' }, uitleg), knop(T('Paste link', 'Plak link'), plakken));
    else if (q && !stand.bezig) deel.push(knop(T('Search on YouTube', 'Zoek op YouTube'), naarYoutube));
    const eigen = q && !videoId(q) ? zoekInLijst(q) : [];
    if (q && !videoId(q) && !eigen.length && !stand.bezig && !stand.open && !stand.fout) deel.push(maak('p', { class: 'hint' }, biebBinnen ? T('Not in the list. Try another spelling, or search on YouTube.', 'Staat niet in de lijst. Probeer een andere spelling of zoek op YouTube.') : T('Still loading the song list…', 'De nummerlijst laadt nog…')));
    if (eigen.length) deel.push(maak('ul', { class: 'nummers' }, ...eigen.slice(0, toon).map(rij)));
    if (eigen.length > toon) deel.push(knop(T('Show more', 'Meer tonen'), () => teken(stand, toon + 100)));
    if (!q && bladeren && !groep) for (const [en, nl, soorten] of GROEPEN) deel.push(maak('h3', {}, T(en, nl)), maak('ul', { class: 'groepen' }, ...soorten.map(g => maak('li', {}, maak('button', { type: 'button', onclick: () => { groep = g; teken(); } }, T(g[1], g[2]), maak('small', {}, String(g[3].length)))))));
    if (!q && bladeren && groep) deel.push(
      maak('div', { class: 'terug' }, maak('button', { type: 'button', class: 'knop icoon terugknop', title: T('All categories', 'Alle categorieën'), 'aria-label': T('All categories', 'Alle categorieën'), onclick: () => { groep = null; teken(); } }), maak('h3', {}, T(groep[1], groep[2]))),
      maak('ul', { class: 'nummers' }, ...groep[3].map(([artiest, titel, vid]) => rij({ artiest, titel, vid }))));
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
  veld.addEventListener('input', () => { beurt++; teken(); if (videoId(veld.value)) uitLink(veld.value); });
  teken();
  biebKlaar.then(() => {
    biebBinnen = true;
    if (!BIEB.length) return teken(stand);
    const aantal = (Math.floor((BIEB.length + NUMMERS.length) / 1000) * 1000).toLocaleString(T('en-US', 'nl-NL'));
    veld.placeholder = T(`${aantal} songs`, `${aantal} nummers`);
    if (veld.value.trim() && !stand.bezig && !stand.fout) teken(stand);
  });
  return { veld, leeg, uitLink, kijkKlembord, sla: t => { gehad = videoId(t) || gehad; } };
}
