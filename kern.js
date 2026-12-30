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

class Lijn {
  constructor(kamer, sleutel, { luisterNaar, opBericht, opStatus }) {
    this.basis = 'autotune-karaoke/' + kamer + '/';
    this.opStatus = opStatus;
    this.gehad = new Set();
    this.klaar = crypto.subtle.digest('SHA-256', new TextEncoder().encode(sleutel))
      .then(h => crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']))
      .then(k => { this.k = k; });
    this.laatste = null;
    this.clients = SERVERS.map(url => {
      const c = mqtt.connect(url, { clientId: 'ak' + nieuwId(12), reconnectPeriod: 2500, connectTimeout: 8000, keepalive: 25 });
      c.on('connect', () => {
        c.subscribe(this.basis + luisterNaar);
        if (this.laatste) c.publish(...this.laatste);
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
    });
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
    const args = [this.basis + naar, mqtt.Buffer ? mqtt.Buffer.from(pakket) : pakket, { retain: onthoud, qos: 0 }];
    if (onthoud) this.laatste = args;
    for (const c of this.clients) if (c.connected) c.publish(...args);
  }
}

// De nummerkiezer, op de telefoon en op het grote scherm hetzelfde.
const NAMEN = { autotune: 'Autotune-klassiekers', meezingers: 'Meezingers', nederlands: 'Nederlands' };
function nummerKiezer(plek, opKeuze) {
  let groep = 'alles';
  const zoek = maak('input', { type: 'search', placeholder: 'Zoek op nummer of artiest', 'aria-label': 'Zoek een nummer', oninput: teken });
  const knoppen = maak('div', { class: 'groepen' });
  for (const [g, naam] of [['alles', 'Alles'], ['autotune', 'Autotune'], ['meezingers', 'Meezingers'], ['nederlands', 'Nederlands']])
    knoppen.append(maak('button', { type: 'button', 'data-g': g, 'aria-pressed': String(g === groep), onclick: () => {
      groep = g;
      for (const b of knoppen.children) b.setAttribute('aria-pressed', String(b.dataset.g === g));
      teken();
    } }, naam));
  const lijst = maak('ul', { class: 'nummers' });

  const link = maak('input', { type: 'url', placeholder: 'Plak hier de YouTube-link', 'aria-label': 'YouTube-link', inputmode: 'url' });
  const zoekYt = maak('a', { class: 'knop stil', target: '_blank', rel: 'noopener' }, 'Zoek op YouTube');
  const melding = maak('p', { class: 'melding', role: 'status' });
  const eigen = maak('form', { class: 'eigen', onsubmit: async e => {
    e.preventDefault();
    const vid = videoId(link.value);
    if (!vid) { melding.textContent = 'Dit is geen link naar een YouTube-video.'; return; }
    melding.textContent = 'Video controleren…';
    try {
      const v = await controleerVideo(vid);
      if (v.bestaatNiet) { melding.textContent = 'YouTube kan deze video niet vinden.'; return; }
      if (!v.mag) { melding.textContent = 'Deze video mag niet op andere sites spelen. Dat geldt voor bijna alles van Sing King en KaraFun. Kies een andere versie, bijvoorbeeld van Zoom Karaoke of Party Tyme.'; return; }
      melding.textContent = ''; link.value = '';
      opKeuze({ vid, titel: v.titel.slice(0, 90), artiest: '', toon: null });
    } catch { melding.textContent = 'Geen verbinding met YouTube. Probeer het nog een keer.'; }
  } },
    maak('h3', {}, 'Staat het er niet bij?'),
    maak('p', {}, 'Zoek een karaokeversie op YouTube, kopieer de link en plak hem hier.'),
    zoekYt, link, maak('button', { class: 'knop' }, 'Gebruik deze video'), melding);

  const plat = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
  function teken() {
    const q = plat(zoek.value.trim());
    const gevonden = NUMMERS.filter(n => (groep === 'alles' || n.groep === groep) && plat(n.artiest + ' ' + n.titel).includes(q));
    let vorige = null;
    lijst.replaceChildren(...gevonden.flatMap(n => {
      const kop = n.groep !== vorige && maak('li', { class: 'kop' }, NAMEN[n.groep]);
      vorige = n.groep;
      return [kop, maak('li', {}, maak('button', { type: 'button', onclick: () => opKeuze(n) }, maak('b', {}, n.titel), ' ', maak('span', {}, n.artiest)))].filter(Boolean);
    }));
    if (!gevonden.length) lijst.append(maak('li', { class: 'leeg' }, 'Niet gevonden in de lijst. Je kunt hieronder zelf een video toevoegen.'));
    zoekYt.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent((zoek.value.trim() + ' karaoke zoom').trim());
  }
  plek.replaceChildren(zoek, knoppen, lijst, eigen);
  teken();
}
