// De skins. Elke skin heeft een stilstaande laag die één keer wordt getekend en een dunne bewegende laag.
// Die beweegt rustig op 24 beelden per seconde, want Ableton draait op dezelfde computer.
const SKINS = {
  deck: { naam: 'Deck', noot: '#42bfff', stem: '#fff', raster: 'rgba(120,200,255,.13)', vlak: ['#000', '#000'], groteNoot: '#fff' },
  titanium: { naam: 'Titanium', noot: '#ff7a26', stem: '#ffd9b8', raster: 'rgba(255,140,60,.13)', vlak: ['#070a0d', '#1b2229'], gloed: '#ff5a00' },
  blue: { naam: 'Electric blue', noot: '#fff', stem: '#7fd0ff', raster: 'rgba(140,200,255,.15)', vlak: ['#020828', '#0a37b4'], gloed: '#3f9bff' },
  ice: { naam: 'Ice', noot: '#0067c5', stem: '#02386e', raster: 'rgba(0,90,180,.15)', vlak: ['#fff', '#b4dffa'], groteNoot: '#fff' },
  black: { naam: 'Black', noot: '#ff2438', stem: '#fff', raster: 'rgba(255,255,255,.09)', vlak: ['#000', '#121316'], gloed: '#ff0a20' }
};
const RUSTIG = matchMedia('(prefers-reduced-motion: reduce)');
const verloop = (c, x0, y0, x1, y1, ...k) => { const g = c.createLinearGradient(x0, y0, x1, y1); k.forEach((q, i) => g.addColorStop(i / (k.length - 1), q)); return g; };
const licht = (c, x, y, r, van, tot) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, van); g.addColorStop(1, tot); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); };
const cirkel = (c, x, y, r, k, w) => { if (r <= 0) return; c.strokeStyle = k; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.stroke(); };

// Waar het lijnwerk staat, voor het grote tussenscherm en voor een zijkolom.
const banen = (b, h, groot) => {
  const u = groot ? h * .05 : Math.min(b * .1, 26);
  return [
    [[0, h * .3], [b * .1, h * .3], [b * .1 + u * 2, h * .3 + u * 2], [b * .1 + u * 2, h * .56], [b * .1 + u * 4, h * .56 + u * 2], [b * .62, h * .56 + u * 2]],
    [[b, h * .82], [b * .74, h * .82], [b * .74 - u, h * .82 + u], [b * .4, h * .82 + u]],
    groot ? [[b * .45, 0], [b * .45, h * .12], [b * .45 + u, h * .12 + u], [b * .7, h * .12 + u]] : [[0, h * .33], [b * .07, h * .33], [b * .07 + u * 2, h * .33 + u * 2], [b * .07 + u * 2, h * .72]]
  ];
};
function opBaan(p, f) {
  const l = p.slice(1).map(([x, y], i) => Math.hypot(x - p[i][0], y - p[i][1]));
  let rest = f * l.reduce((a, q) => a + q, 0), i = 0;
  while (i < l.length - 1 && rest > l[i]) rest -= l[i++];
  const q = Math.min(1, rest / l[i]);
  return [p[i][0] + (p[i + 1][0] - p[i][0]) * q, p[i][1] + (p[i + 1][1] - p[i][1]) * q];
}

const VAST = {
  blue(c, b, h, groot, plat) {
    c.fillStyle = verloop(c, 0, 0, b * .5, h, '#0a2f9e', '#04104a', '#020720'); c.fillRect(0, 0, b, h);
    c.globalCompositeOperation = 'screen';
    licht(c, b * (groot ? .72 : 1), h * (groot ? .35 : .62), Math.max(b, h) * .55, '#0b52ff', 'rgba(0,30,160,0)');
    licht(c, b * .1, h * (groot ? .1 : .95), Math.max(b, h) * .4, '#0a3ad0', 'rgba(0,20,120,0)');
    c.globalCompositeOperation = 'source-over';
    if (!plat) {
      const k = `rgba(165,210,255,${groot ? .38 : .22})`; c.strokeStyle = c.fillStyle = k; c.lineWidth = 1;
      for (const p of banen(b, h, groot)) { c.beginPath(); p.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](Math.round(x) + .5, Math.round(y) + .5)); c.stroke(); }
      const s0 = groot ? h / 85 : 6;
      for (let y = 0; y < 14; y++) for (let x = 0; x < 30; x++) { const s = s0 * .55 * (1 - x / 30) * (1 - Math.abs(y - 7) / 8); if (s > .4) c.fillRect(b * (groot ? .52 : .3) + x * s0, h * (groot ? .6 : .86) + y * s0, s, s); }
    }
    c.fillStyle = 'rgba(0,3,30,.3)'; for (let y = 0; y < h; y += 3) c.fillRect(0, y, b, 1);
  },
  titanium(c, b, h, groot, plat) {
    c.fillStyle = groot ? verloop(c, 0, 0, b * .3, h, '#4a545f', '#232a32', '#0f1418') : plat ? verloop(c, 0, 0, 0, h, '#e6eaed', '#aab2ba', '#c4cad0') : verloop(c, 0, 0, b * .6, h, '#dde1e5', '#b3bac1', '#d3d8dc', '#a2aab2');
    c.fillRect(0, 0, b, h);
    let z = 7; const kans = () => (z = z * 16807 % 2147483647) / 2147483647;
    for (let y = 0; y < h; y += .5) {
      c.fillStyle = kans() > .5 ? `rgba(255,255,255,${kans() * (groot ? .05 : .2)})` : `rgba(0,0,0,${kans() * (groot ? .12 : .07)})`;
      c.fillRect(kans() * b - b * .6, y, b * (.4 + kans() * .8), .5);
    }
  },
  ice(c, b, h, groot, plat) {
    c.fillStyle = verloop(c, 0, 0, b * .3, h, '#f6fcff', '#c5e6fb', groot ? '#4fa8ea' : '#8ccaf3'); c.fillRect(0, 0, b, h);
    if (plat) return;
    c.fillStyle = `rgba(0,100,190,${groot ? .3 : .12})`; const s = groot ? h / 11 : 34, a = groot ? h / 200 : 3;
    for (let y = s / 2; y < h; y += s) for (let x = s / 2; x < b; x += s) { c.fillRect(x - a, y, 2 * a + 1, 1); c.fillRect(x, y - a, 1, 2 * a + 1); }
  },
  black(c, b, h, groot, plat) {
    c.fillStyle = plat ? verloop(c, 0, 0, 0, h, '#26282c', '#0c0d0f', '#000') : verloop(c, 0, 0, b * .2, h, '#17181b', '#050506', '#000'); c.fillRect(0, 0, b, h);
    if (!plat) licht(c, b * (groot ? .7 : .8), h * (groot ? .5 : .8), Math.max(b, h) * .4, 'rgba(150,0,18,.45)', 'rgba(90,0,10,0)');
  }
};

const BEWEEGT = {
  blue(c, b, h, t, groot) {
    // Lichtbanen die langzaam voorbij schuiven, een draaiende draadbol en pulsen over het lijnwerk.
    const m = Math.min(b, h) * .22;
    for (let i = 0; i < 3; i++) { const x = ((t * (.012 + i * .006) + i * .37) % 1.6 - .3) * b; c.save(); c.translate(x, h / 2); c.rotate(.35); c.fillStyle = verloop(c, -m, 0, m, 0, 'rgba(70,150,255,0)', `rgba(95,170,255,${groot ? .17 : .12})`, 'rgba(70,150,255,0)'); c.fillRect(-m, -h * 1.2, 2 * m, h * 2.4); c.restore(); }
    const bol = (x, y, r, a, s) => {
      c.save(); c.translate(x, y); c.rotate(.35); c.strokeStyle = `rgba(165,210,255,${a})`; c.lineWidth = 1; c.beginPath();
      for (let i = 0; i < 8; i++) { const w = Math.abs(r * Math.cos(i * Math.PI / 8 + t * s)); c.moveTo(w, 0); c.ellipse(0, 0, w, r, 0, 0, 6.2832); }
      for (let i = 0; i < 7; i++) { const v = r * Math.sin((i - 3) * Math.PI / 7.5), q = Math.sqrt(r * r - v * v); c.moveTo(q, v); c.ellipse(0, v, q, q * .24, 0, 0, 6.2832); }
      c.stroke(); c.restore();
    };
    bol(b * (groot ? .8 : .86), h * (groot ? .34 : .66), groot ? h * .24 : b * .42, groot ? .5 : .28, .16); if (groot) bol(b * .6, h * .16, h * .09, .4, -.25);
    c.fillStyle = '#d6ecff'; const s = groot ? h / 130 : 3;
    banen(b, h, groot).forEach((p, i) => { for (let j = 0; j < 7; j++) { const f = (t * .09 + i * .31) % 1.25 - j * .012; if (f > 0 && f < 1) { const [x, y] = opBaan(p, f); c.globalAlpha = (1 - j / 7) * (groot ? 1 : .75); c.fillRect(x - s / 2, y - s / 2, s, s); } } }); c.globalAlpha = 1;
  },
  titanium(c, b, h, t, groot) {
    // Een gegraveerde schaal die langzaam draait, met een lichtstreep over het metaal.
    const x = b * (groot ? .76 : 1), y = h * (groot ? .42 : .74), R = groot ? h * .34 : Math.min(b * .62, h * .4), d = groot ? .75 : .26, l = groot ? .2 : .65;
    for (const [f, w] of [[1, 1.5], [.9, 1], [.55, 1.5], [1.35, 1]]) { cirkel(c, x, y, R * f, `rgba(0,0,0,${d})`, w); cirkel(c, x, y + 1.4, R * f, `rgba(255,255,255,${l})`, w); }
    const kop = (t * .055) % 1, streep = (i, k, w, lang) => { const a = i / 72 * 6.2832 + t * .035; c.strokeStyle = k; c.lineWidth = w; c.beginPath(); c.moveTo(x + Math.cos(a) * R * .9, y + Math.sin(a) * R * .9); c.lineTo(x + Math.cos(a) * R * lang, y + Math.sin(a) * R * lang); c.stroke(); };
    for (let i = 0; i < 72; i++) { const na = (kop - i / 72 + 1) % 1; streep(i, na < .35 ? `rgba(${groot ? '255,122,38' : '190,60,0'},${(1 - na / .35) * (groot ? 1 : .7)})` : `rgba(0,0,0,${d})`, groot ? h / 260 : 1.2, i % 6 ? .95 : .99); }
    const a = -t * .11; c.strokeStyle = `rgba(0,0,0,${d})`; c.lineWidth = groot ? h / 60 : 5; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x, y, R * .7, a + i * 2.094, a + i * 2.094 + 1.1); c.stroke(); }
    const s = ((t / 13) % 1.5 - .25) * b * 1.2, m = b * .22; c.save(); c.translate(s, 0); c.transform(1, 0, -.35, 1, 0, 0); c.fillStyle = verloop(c, -m, 0, m, 0, 'rgba(255,255,255,0)', `rgba(255,255,255,${groot ? .07 : .34})`, 'rgba(255,255,255,0)'); c.fillRect(-m, 0, 2 * m, h); c.restore();
  },
  ice(c, b, h, t, groot) {
    // Ringen die uitdijen als water, met lichtbellen die omhoog drijven.
    const x = b * (groot ? .76 : .9), y = h * (groot ? .4 : .7), R = groot ? h * .3 : b * .4;
    licht(c, x, y, R * 2.2, 'rgba(255,255,255,.8)', 'rgba(255,255,255,0)');
    for (let i = 0; i < 5; i++) { const f = (t * .045 + i / 5) % 1; cirkel(c, x, y, R * (1 + f * 2.4), `rgba(255,255,255,${Math.sin(f * Math.PI) * .85})`, i % 2 ? 1.2 : R * .1 * (1 - f * .6)); }
    for (let i = 0; i < 7; i++) { const f = (t * (.018 + i % 3 * .008) + i * .37) % 1, r = (groot ? h * .035 : 9) * (.5 + i % 4 * .35), bx = b * ((i * .29 + .08) % 1) + Math.sin(t * .4 + i) * r, by = h * (1.05 - f * 1.15); c.fillStyle = `rgba(255,255,255,${.38 * Math.sin(f * Math.PI)})`; c.beginPath(); c.arc(bx, by, r, 0, 6.2832); c.fill(); cirkel(c, bx, by, r, `rgba(255,255,255,${.8 * Math.sin(f * Math.PI)})`, 1); }
    if (!groot) return;
    const g = c.createRadialGradient(x - R * .3, y - R * .4, R * .05, x, y, R); g.addColorStop(0, '#fff'); g.addColorStop(.35, '#9fd6ff'); g.addColorStop(.8, '#1b7fd6'); g.addColorStop(1, '#5fc0ff');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, 6.2832); c.fill(); c.save(); c.clip();
    for (let i = 0; i < 6; i++) { const w = R * Math.cos(i * Math.PI / 6 + t * .2); c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y, Math.abs(w), R, .3, 0, 6.2832); c.stroke(); } c.restore();
    c.fillStyle = verloop(c, 0, y - R * .95, 0, y, 'rgba(255,255,255,.85)', 'rgba(255,255,255,.05)'); c.beginPath(); c.ellipse(x + Math.sin(t * .3) * R * .05, y - R * .48, R * .72, R * .42, 0, 0, 6.2832); c.fill();
  },
  black(c, b, h, t, groot) {
    // Een landschap van geluidsgolven dat naar je toe rolt.
    const y0 = h * (groot ? .3 : .62), n = groot ? 20 : 13, stap = Math.max(4, b / 90), schuif = t * .35, rest = schuif % 1, basis = Math.floor(schuif);
    for (let i = 0; i < n; i++) {
      const z = (i + rest) / n, rij = basis - i, y = y0 + (h - y0) * z * z * 1.05, hoog = h * (groot ? .16 : .1) * (.25 + z), a = Math.sin(Math.min(1, z * 1.4) * Math.PI * .5) * (1 - Math.max(0, z - .85) / .15) * (groot ? .75 : .34);
      c.strokeStyle = ((rij % 5) + 5) % 5 ? `rgba(225,230,238,${a * .5})` : `rgba(255,36,56,${a})`; c.lineWidth = 1.2; c.beginPath();
      for (let x = 0; x <= b + stap; x += stap) { const u = x / b - .5, v = Math.abs(Math.sin(u * 9 + rij * 1.7) * Math.sin(u * 23 + rij * .9) + .5 * Math.sin(u * 41 - rij * 2.3)); c.lineTo(x, y - hoog * v * Math.exp(-u * u * 7)); }
      c.stroke();
    }
  }
};

// Het verloop van de stem op het tussenscherm: dun gezongen, dik op de noot gezet.
const MELODIE = [4, 5, 7, 7, 9, 7, 5, 4, 2, 4, 5, 0, 2, 4, 7, 11, 9, 7, 5, 4], melo = x => MELODIE[((Math.floor(x) % 20) + 20) % 20];
function melodie(c, b, h, t, S) {
  const y = n => h * (.1 + (11 - n) / 11 * .42), stap = b / 10, nu = t / 3, dik = Math.max(5, h / 90);
  const lijn = x => { const g = Math.min(1, (x - Math.floor(x)) / .35), s = g * g * (3 - 2 * g); return melo(x - 1) + (melo(x) - melo(x - 1)) * s + Math.sin(x * 9) * .4; };
  c.strokeStyle = S.stem; c.lineWidth = Math.max(1.5, h / 380); c.beginPath(); for (let x = 0; x <= b; x += 4) c.lineTo(x, y(lijn(x / stap + nu))); c.stroke();
  for (const [k, q, a] of S.gloed ? [[S.gloed, 5, .22], [S.gloed, 2, .4], [S.noot, 0, 1]] : [[S.groteNoot || S.noot, 0, 1]]) { c.globalAlpha = a; c.fillStyle = k; for (let i = Math.floor(nu); i <= nu + b / stap; i++) c.fillRect((i - nu) * stap + 2 - q, y(melo(i)) - dik / 2 - q, stap - 4 + 2 * q, dik + 2 * q); }
  c.globalAlpha = 1;
}

// Deck gebruikt het blauwe beeld alleen in het midden, het paneel eromheen is effen grijs.
VAST.deck = (c, b, h, groot, plat) => { if (groot) VAST.blue(c, b, h, groot, plat); };
BEWEEGT.deck = (c, b, h, t, groot) => { if (groot) BEWEEGT.blue(c, b, h, t, groot); };

const decor = {
  skin: 'deck', lagen: [], vorig: 0,
  voeg(el, soort) {
    const vast = document.createElement('canvas'), los = document.createElement('canvas');
    for (const k of [los, vast]) { k.className = 'decor'; k.setAttribute('aria-hidden', 'true'); el.prepend(k); }
    const laag = { el, soort, vast, los }; this.lagen.push(laag);
    new ResizeObserver(() => { this.vast(laag); this.los(laag, performance.now() / 1000); }).observe(el);
  },
  maat(k, el, max) {
    const b = el.clientWidth, h = el.clientHeight, d = Math.min(devicePixelRatio || 1, max); if (!b || !h) return null;
    if (k.width !== Math.round(b * d) || k.height !== Math.round(h * d)) { k.width = Math.round(b * d); k.height = Math.round(h * d); }
    const c = k.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); return [c, b, h];
  },
  vast(l) { const m = this.maat(l.vast, l.el, 2); if (m) VAST[this.skin](...m, l.soort === 'groot', l.soort === 'plat'); },
  los(l, t) {
    if (l.soort === 'plat' || l.soort !== 'groot' && this.skin === 'deck') return;
    const m = this.maat(l.los, l.el, l.soort === 'groot' ? 1.25 : 1.5); if (!m) return;
    m[0].clearRect(0, 0, m[1], m[2]); BEWEEGT[this.skin](...m, t, l.soort === 'groot'); if (l.soort === 'groot') melodie(...m, t, SKINS[this.skin]);
  },
  zet(skin) { this.skin = SKINS[skin] ? skin : 'deck'; document.documentElement.dataset.skin = this.skin; const t = performance.now() / 1000; for (const l of this.lagen) { this.vast(l); this.los(l, t); } },
  // requestAnimationFrame staat vanzelf stil als het tabblad niet te zien is.
  loop() {
    const lus = nu => { requestAnimationFrame(lus); if (RUSTIG.matches || nu - this.vorig < 40) return; this.vorig = nu; for (const l of this.lagen) if (l.el.clientWidth) this.los(l, nu / 1000); };
    requestAnimationFrame(lus);
  }
};
