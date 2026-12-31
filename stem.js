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
    // 30 keer per seconde is genoeg voor het oog en scheelt werk naast Ableton.
    let vorig = 0;
    const lus = nu => { this.lusId = requestAnimationFrame(lus); if (nu - vorig < 30) return; vorig = nu; this.meet(); this.teken(); };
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
    const S = { ...SKINS[decor.skin], ...SKINS[decor.skin].mic, vlak: ['#000', '#000'] };
    c.fillStyle = verloop(c, 0, 0, 0, h, ...S.vlak); c.fillRect(0, 0, b, h);
    c.fillStyle = S.raster; const vak = Math.max(12, h / 7);
    for (let x = 0; x < b; x += vak) c.fillRect(x, 0, 1, h);
    if (!this.aan) { for (let y = vak / 2; y < h; y += vak) c.fillRect(0, y, b, 1); return; }

    // De dunne lijn is wat er gezongen wordt, het dikke blok is de noot waar Auto-Tune op uitkomt.
    const x0 = Math.min(90, h * 1.15), rij = h / 13, y = m => h / 2 - (m - this.midden) * rij, x = t => b - (nu - t) / 7000 * (b - x0);
    c.save(); c.beginPath(); c.rect(x0, 0, b - x0, h); c.clip();
    c.fillStyle = S.raster;
    for (let m = Math.floor(this.midden - 7); m <= this.midden + 7; m++)
      if (toon == null || TOON_LADDER.includes((((m - toon) % 12) + 12) % 12)) c.fillRect(x0, y(m) - rij / 2 + .5, b - x0, rij - 1);
    const balkje = (k, q) => { c.fillStyle = k; for (let i = 1; i < this.spoor.length; i++) { const p = this.spoor[i], v = this.spoor[i - 1]; if (p.doel != null) c.fillRect(x(v.t), y(p.doel) - Math.max(2, rij * .3) - q, x(p.t) - x(v.t) + 1, Math.max(4, rij * .6) + 2 * q); } };
    if (S.gloed) { c.globalAlpha = .3; balkje(S.gloed, 3); c.globalAlpha = 1; }
    balkje(S.noot, 0);
    c.strokeStyle = S.stem; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath();
    let pen = false;
    for (const p of this.spoor) { if (p.m == null) { pen = false; continue; } pen ? c.lineTo(x(p.t), y(p.m)) : c.moveTo(x(p.t), y(p.m)); pen = true; }
    c.stroke(); c.restore();

    // Links het binnenkomende signaal als lampjes, met de noot ernaast.
    const n = Math.max(8, Math.min(16, Math.floor(h / 7))), hoog = (h - 12) / n, L = this.laatste, vers = L && nu - L.t < 350;
    for (let i = 0; i < n; i++) { const f = i / n, aan = f < this.niveau; c.fillStyle = aan ? f > .9 ? '#ff3b30' : f > .75 ? '#ffc21f' : '#2fd66b' : S.raster; c.fillRect(8, h - 6 - (i + 1) * hoog + 1, 12, hoog - 2); }
    c.fillStyle = S.stem; c.globalAlpha = vers ? 1 : .45; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${Math.round(Math.min(26, h * .36))}px Michroma, Arial`;
    c.fillText(L ? ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][((L.doel % 12) + 12) % 12] : '–', (x0 + 20) / 2, h / 2);
    c.globalAlpha = 1;
  }
}
if (typeof module !== 'undefined') module.exports = { vindToon, naarMidi, dichtstbij };
