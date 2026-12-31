// Laat live zien wat er in de microfoon komt en naar welke noot Auto-Tune dat trekt.
// Dit is alleen beeld: het geluid wordt niet afgespeeld, opgenomen of verstuurd.
const TOON_LADDER = [0, 2, 4, 5, 7, 9, 11];

// Toonhoogte in Hz via genormaliseerde autocorrelatie, of null als er geen duidelijke toon is.
function vindToon(buf, sr) {
  const n = buf.length, van = Math.floor(sr / 1000), tot = Math.min(Math.floor(sr / 70), n >> 1), len = n - tot;
  const s = new Float32Array(tot + 2);
  let hoogste = 0, onderNul = false;
  for (let lag = 0; lag <= tot; lag++) {
    let r = 0, m = 0;
    for (let i = 0; i < len; i++) { const a = buf[i], b = buf[i + lag]; r += a * b; m += a * a + b * b; }
    s[lag] = m ? 2 * r / m : 0;
    if (s[lag] < 0) onderNul = true;
    if (onderNul && lag >= van && s[lag] > hoogste) hoogste = s[lag];
  }
  if (hoogste < 0.8) return null;
  // De eerste piek die bijna zo hoog is als de hoogste: dat voorkomt een octaaf te laag.
  onderNul = false;
  for (let lag = 1; lag < tot; lag++) {
    if (s[lag] < 0) onderNul = true;
    if (onderNul && lag >= van && s[lag] > hoogste * 0.9 && s[lag] >= s[lag - 1] && s[lag] > s[lag + 1]) {
      const a = s[lag - 1], b = s[lag], c = s[lag + 1];
      return sr / (lag + 0.5 * (a - c) / (a - 2 * b + c || 1));
    }
  }
  return null;
}
const naarMidi = hz => 69 + 12 * Math.log2(hz / 440);
// De dichtstbijzijnde noot in de toonladder. toon = null betekent alle twaalf noten.
function dichtstbij(midi, toon) {
  let beste = Math.round(midi);
  if (toon == null) return beste;
  let afstand = 99;
  for (let n = Math.floor(midi) - 2; n <= Math.ceil(midi) + 2; n++)
    if (TOON_LADDER.includes((((n - toon) % 12) + 12) % 12) && Math.abs(n - midi) < afstand) { afstand = Math.abs(n - midi); beste = n; }
  return beste;
}

class Stem {
  constructor(canvas, toonNu) { this.c = canvas; this.laatste = null; this.toonNu = toonNu; this.spoor = []; this.niveau = 0; this.midden = 60; }
  get aan() { return !!this.stroom; }
  async start(id) {
    this.stop();
    this.stroom = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    const spoor = this.stroom.getAudioTracks()[0];
    this.id = spoor.getSettings().deviceId;
    spoor.addEventListener('ended', () => { this.stop(); this.opStop?.(); });
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx.resume();
    const bron = this.ctx.createMediaStreamSource(this.stroom), splits = this.ctx.createChannelSplitter(2);
    bron.connect(splits);
    // Een microfoon zit vaak op maar één van de twee ingangen: neem de hardste.
    this.an = [0, 1].map(k => { const a = this.ctx.createAnalyser(); a.fftSize = 2048; splits.connect(a, k); return a; });
    this.buf = [new Float32Array(2048), new Float32Array(2048)];
    // Meten kan 30 keer per seconde, dat scheelt werk naast Ableton. Het beeld schuift wel elk frame mee.
    let vorig = 0;
    const lus = nu => { this.lusId = requestAnimationFrame(lus); if (nu - vorig > 30) { vorig = nu; this.meet(); } this.teken(); };
    this.lusId = requestAnimationFrame(lus);
  }
  stop() {
    cancelAnimationFrame(this.lusId);
    this.stroom?.getTracks().forEach(t => t.stop());
    this.ctx?.close(); this.stroom = this.ctx = null; this.spoor = [];
  }
  async apparaten() { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); }
  meet() {
    const sterkte = this.buf.map((b, i) => { this.an[i].getFloatTimeDomainData(b); let s = 0; for (const x of b) s += x * x; return Math.sqrt(s / b.length); });
    const k = sterkte[1] > sterkte[0] ? 1 : 0, db = 20 * Math.log10(sterkte[k] || 1e-6);
    this.niveau = Math.max(Math.min(1, Math.max(0, (db + 60) / 57)), this.niveau * 0.9);
    const hz = db > -48 ? vindToon(this.buf[k], this.ctx.sampleRate) : null;
    const m = hz ? naarMidi(hz) : null, doel = m == null ? null : dichtstbij(m, this.toonNu());
    const nu = performance.now();
    this.spoor.push({ t: nu, m, doel });
    while (this.spoor.length && nu - this.spoor[0].t > 7000) this.spoor.shift();
    if (m != null) { this.midden += (m - this.midden) * 0.04; this.laatste = { m, doel, t: nu }; }
  }
  teken() {
    const el = this.c, d = Math.min(devicePixelRatio || 1, 2), b = el.clientWidth, h = el.clientHeight;
    if (!b || !h) return;
    if (el.width !== Math.round(b * d) || el.height !== Math.round(h * d)) { el.width = Math.round(b * d); el.height = Math.round(h * d); }
    const c = el.getContext('2d'), nu = performance.now(), toon = this.toonNu();
    c.setTransform(d, 0, 0, d, 0, 0);
    const S = { ...SKINS[decor.skin], ...SKINS[decor.skin].mic };
    const klem = (x, a, z) => Math.max(a, Math.min(z, x)), mod = m => ((m % 12) + 12) % 12, naam = m => NOTEN[mod(m)].split('/')[0];
    const inLadder = m => toon == null || TOON_LADDER.includes(mod(m - toon));
    const rijen = h < 130 ? 9 : 13, rij = h / rijen, y = m => h / 2 - (m - this.midden) * rij;
    // Van links naar rechts: het niveau, een toetsenbord, wat er net gezongen is, en de noot van nu.
    const lm = klem(h * .06, 8, 16), xt = lm + 3, bt = klem(h * .24, 30, 64), x0 = xt + bt, xn = b - klem(h * .55, 62, 150), L = this.laatste;
    const vers = this.aan && L && nu - L.t < 350, x = t => xn - (nu - t) / 7000 * (xn - x0);
    c.fillStyle = '#000'; c.fillRect(0, 0, b, h);

    for (let m = Math.floor(this.midden - rijen / 2 - 1); m <= this.midden + rijen / 2 + 1; m++) {
      const top = y(m) - rij / 2, zwart = [1, 3, 6, 8, 10].includes(mod(m)), raak = vers && L.doel === m;
      if (inLadder(m)) { c.fillStyle = S.raster; c.fillRect(x0, top, xn - x0, rij - 1); }
      c.fillStyle = raak ? S.noot : zwart ? '#1c1f22' : inLadder(m) ? '#d6d6d6' : '#85898d'; c.fillRect(xt, top, bt - 1, rij - 1);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(xt, top, bt - 1, 1); c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(xt, top + rij - 3, bt - 1, 2); c.fillRect(x0 - 4, top, 3, rij - 1);
      if (rij > 9 && (raak || mod(m) === 0)) { c.fillStyle = '#000'; c.font = `700 ${Math.round(klem(rij * .72, 8, 15))}px Arial`; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(naam(m), x0 - 5, y(m)); }
    }
    c.save(); c.beginPath(); c.rect(x0, 0, xn - x0, h); c.clip();
    c.fillStyle = 'rgba(255,255,255,.1)';
    for (let t = this.aan ? Math.floor(nu / 1000) * 1000 : nu; t > nu - 7000; t -= 1000) c.fillRect(Math.round(x(t)), 0, 1, h);

    // Een blok is een noot waar Auto-Tune op uitkomt, de lijn is wat er echt gezongen wordt.
    const blokken = [];
    for (const p of this.spoor) {
      if (p.doel == null) continue;
      const v = blokken[blokken.length - 1];
      if (v && v.doel === p.doel && p.t - v.tot < 120) v.tot = p.t; else blokken.push({ doel: p.doel, van: p.t, tot: p.t });
    }
    const dik = rij * .84;
    for (const k of blokken) {
      const l = x(k.van - 17), w = Math.max(3, x(nu - k.tot < 80 ? nu : k.tot + 17) - l), top = y(k.doel) - dik / 2 - .5;
      if (S.gloed) { c.globalAlpha = .25; c.fillStyle = S.gloed; c.fillRect(l - 3, top - 3, w + 6, dik + 6); c.globalAlpha = 1; }
      c.fillStyle = '#000'; c.fillRect(l + 2, top + 3, w, dik);
      c.fillStyle = S.noot; c.fillRect(l, top, w, dik);
      c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(l, top, w, dik * .45);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(l, top, w, 1);
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(l, top + dik * .78, w, dik * .22);
      if (w > dik * 2.2 && dik > 9) { c.fillStyle = '#000'; c.font = `700 ${Math.round(klem(dik * .8, 8, 20))}px Arial`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(naam(k.doel), Math.max(l, x0) + 4, y(k.doel)); }
    }
    c.lineJoin = c.lineCap = 'round'; c.beginPath();
    let vorige = null;
    for (const p of this.spoor) {
      if (p.m == null) { vorige = null; continue; }
      vorige != null && Math.abs(p.m - vorige) < 7 ? c.lineTo(x(p.t), y(p.m)) : c.moveTo(x(p.t), y(p.m));
      vorige = p.m;
    }
    if (vers && vorige != null) c.lineTo(xn, y(L.m));
    c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = 5; c.stroke(); c.strokeStyle = S.stem === S.noot ? '#fff' : S.stem; c.lineWidth = 2; c.stroke();
    c.fillStyle = verloop(c, x0, 0, x0 + 50, 0, 'rgba(0,0,0,.85)', 'rgba(0,0,0,0)'); c.fillRect(x0, 0, 50, h);
    c.restore();

    // Het niveau van de microfoon.
    const n = Math.max(10, Math.floor(h / 7)), hoog = h / n;
    for (let i = 0; i < n; i++) { const f = i / n; c.fillStyle = this.aan && f < this.niveau ? f > .9 ? '#ff3b30' : f > .75 ? '#ffc21f' : '#22d12f' : '#191c1f'; c.fillRect(0, h - (i + 1) * hoog + 1, lm, hoog - 2); }

    // Rechts de noot van nu, met daaronder hoeveel Auto-Tune bijstuurt (100 is een halve toon).
    c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(xn, 0, 1, h);
    if (!this.aan) return;
    if (vers) { c.fillStyle = '#fff'; c.beginPath(); c.moveTo(xn + 1, y(L.m)); c.lineTo(xn + 9, y(L.m) - 5); c.lineTo(xn + 9, y(L.m) + 5); c.fill(); }
    const xm = (xn + 9 + b) / 2, groot = Math.min(klem(h * .24, 18, 60), (b - xn - 14) / 2.1);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = vers ? S.noot : '#8a8a8a'; c.font = `${Math.round(groot)}px Michroma, Arial`; c.fillText(vers ? naam(L.doel) : '–', xm, h * .44);
    if (vers) { const s = Math.round((L.doel - L.m) * 100); c.fillStyle = '#fff'; c.font = `${Math.round(klem(h * .09, 10, 24))}px Silkscreen, monospace`; c.fillText((s > 0 ? '+' : '') + s, xm, h * .44 + groot * 1.05); }
  }
}
if (typeof module !== 'undefined') module.exports = { vindToon, naarMidi, dichtstbij };
