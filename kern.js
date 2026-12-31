// Taal: Engels is de standaard, ?lang=nl is Nederlands. De keuze wordt onthouden.
const TAAL = (() => {
  const q = new URLSearchParams(location.search).get('lang');
  try { if (q) localStorage.setItem('ak-taal', q); return (q || localStorage.getItem('ak-taal')) === 'nl' ? 'nl' : 'en'; } catch { return q === 'nl' ? 'nl' : 'en'; }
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

// Eén zoekveld voor alles: de vaste lijst, YouTube en geplakte links.
// opties.zoekYoutube(q) geeft een lijst video's of gooit een Error met een tekst voor de gebruiker.
const NAMEN = { autotune: T('Autotune classics', 'Autotune-klassiekers'), meezingers: T('Sing-alongs', 'Meezingers'), nederlands: T('Dutch', 'Nederlands') };
const plat = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ø]/g, 'o').replace(/\$/g, 's').replace(/[^a-z0-9 ]/g, '');
for (const n of NUMMERS) n.zoek = ' ' + plat(n.artiest + ' ' + n.titel);

function zoekInLijst(q) {
  const woorden = plat(q).split(' ').filter(Boolean);
  if (!woorden.length) return [];
  return NUMMERS.map(n => ({ n, p: woorden.reduce((p, w) => p < 0 ? p : n.zoek.includes(' ' + w) ? p + 2 : w.length > 2 && n.zoek.includes(w) ? p + 1 : -1, 0) }))
    .filter(x => x.p >= 0).sort((a, b) => b.p - a.p).map(x => x.n);
}

function nummerKiezer(plek, opKeuze, { zoekYoutube, bladeren = false, vanzelf = false, opTypen }) {
  let beurt = 0, wacht;
  const veld = maak('input', { type: 'search', placeholder: T('Search a song', 'Zoek een nummer'), 'aria-label': T('Search a song or paste a YouTube link', 'Zoek een nummer of plak een YouTube-link'), autocomplete: 'off', enterkeyhint: 'search' });
  const form = maak('form', { class: 'zoekbalk', role: 'search', onsubmit: e => { e.preventDefault(); clearTimeout(wacht); ophalen(); } }, veld, maak('button', { class: 'knop' }, T('Search', 'Zoek')));
  const uit = maak('div', { class: 'uitkomst' });
  plek.replaceChildren(form, uit);

  const rij = n => maak('li', {}, maak('button', { type: 'button', onclick: () => kies(n) },
    n.beeld && maak('img', { src: n.beeld, alt: '', width: 80, height: 45, loading: 'lazy' }),
    maak('span', {}, maak('b', {}, n.titel), maak('small', {}, n.artiest || n.kanaal || ''))));
  function kies(n) { opKeuze(n); }
  function leeg() { veld.value = ''; teken(); }

  function teken(youtube) {
    const q = veld.value.trim();
    opTypen?.(!!q);
    if (!q) {
      uit.replaceChildren(...!bladeren ? [] : Object.keys(NAMEN).map((g, i) => maak('details', { class: 'groep', open: !i }, maak('summary', {}, NAMEN[g]), maak('ul', { class: 'nummers' }, ...NUMMERS.filter(n => n.groep === g).map(rij)))));
      return;
    }
    const deel = [];
    const link = videoId(q);
    const eigen = link ? [] : zoekInLijst(q).slice(0, youtube?.lijst?.length ? 4 : 30);
    if (eigen.length) deel.push(maak('ul', { class: 'nummers' }, ...eigen.map(rij)));
    if (youtube?.bezig) deel.push(maak('p', { class: 'hint' }, link ? T('Checking the video…', 'Video controleren…') : T('Searching YouTube…', 'Zoeken op YouTube…')));
    else if (youtube?.fout) deel.push(maak('p', { class: 'melding' }, youtube.fout));
    else if (youtube?.lijst) deel.push(maak('h3', {}, 'YouTube'), youtube.lijst.length ? maak('ul', { class: 'nummers' }, ...youtube.lijst.map(rij)) : maak('p', { class: 'hint' }, T('No karaoke version found that can play here.', 'Geen karaokeversie gevonden die hier mag spelen.')));
    else if (!link) deel.push(maak('button', { type: 'button', class: 'meer', onclick: ophalen }, T(`Search YouTube for “${q}”`, `Zoek “${q}” op YouTube`)));
    uit.replaceChildren(...deel);
  }

  async function ophalen() {
    const q = veld.value.trim(), ik = ++beurt;
    if (!q) return;
    teken({ bezig: true });
    try {
      const vid = videoId(q);
      if (vid) {
        const v = await controleerVideo(vid).catch(() => { throw new Error(T('Can\'t reach YouTube. Try again.', 'Geen verbinding met YouTube. Probeer het nog een keer.')); });
        if (ik !== beurt) return;
        if (v.bestaatNiet) throw new Error(T('YouTube can\'t find this video.', 'YouTube kan deze video niet vinden.'));
        if (!v.mag) throw new Error(T('This video isn\'t allowed on other sites. That goes for almost everything by Sing King and KaraFun. Pick another version.', 'Deze video mag niet op andere sites spelen. Dat geldt voor bijna alles van Sing King en KaraFun. Kies een andere versie.'));
        return kies({ vid, titel: v.titel.slice(0, 90), artiest: '' });
      }
      const lijst = await zoekYoutube(q);
      if (ik === beurt) teken({ lijst });
    } catch (e) { if (ik === beurt) teken({ fout: e.message }); }
  }

  veld.addEventListener('input', () => {
    beurt++; clearTimeout(wacht); teken();
    const q = veld.value.trim();
    if (videoId(q)) ophalen();
    // Staat het niet in de vaste lijst, dan zoekt hij na een korte pauze zelf door op YouTube.
    else if (vanzelf && q.length > 3 && !zoekInLijst(q).length) wacht = setTimeout(ophalen, 1100);
  });
  teken();
  return { veld, leeg };
}
