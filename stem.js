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
    const lus = () => { this.lusId = requestAnimationFrame(lus); this.meet(); this.teken(); };
    lus();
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
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a3fd0'); g.addColorStop(1, '#020a4a');
    c.fillStyle = g; c.fillRect(0, 0, b, h);

    // Rechts: de lijn van de stem (dun) en de noot waar hij op gezet wordt (dik).
    const x0 = Math.min(h, b * .4), rij = h / 13, y = m => h / 2 - (m - this.midden) * rij, x = t => b - (nu - t) / 7000 * (b - x0);
    c.save(); c.beginPath(); c.rect(x0, 0, b - x0, h); c.clip();
    for (let m = Math.floor(this.midden - 7); m <= this.midden + 7; m++) {
      if (toon == null || TOON_LADDER.includes((((m - toon) % 12) + 12) % 12)) { c.fillStyle = 'rgba(160,205,255,.13)'; c.fillRect(x0, y(m) - rij / 2 + .5, b - x0, rij - 1); }
    }
    c.fillStyle = '#fff';
    for (let i = 1; i < this.spoor.length; i++) { const p = this.spoor[i]; if (p.doel != null) c.fillRect(x(this.spoor[i - 1].t), y(p.doel) - Math.max(2, rij * .28), x(p.t) - x(this.spoor[i - 1].t) + 1, Math.max(4, rij * .56)); }
    c.strokeStyle = '#ffb03a'; c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath();
    let pen = false;
    for (const p of this.spoor) { if (p.m == null) { pen = false; continue; } pen ? c.lineTo(x(p.t), y(p.m)) : c.moveTo(x(p.t), y(p.m)); pen = true; }
    c.stroke(); c.restore();

    // Links: de draaischijf, met de afwijking in cent en rondom het binnenkomende signaal.
    const cx = x0 / 2, cy = h / 2, r = x0 / 2 - 6, L = this.laatste, vers = L && nu - L.t < 350;
    c.lineWidth = Math.max(4, r * .1);
    for (let i = 0; i < 28; i++) {
      const a = Math.PI * (.75 + i / 28 * 1.5), aan = i / 28 < this.niveau;
      c.strokeStyle = aan ? i > 25 ? '#ff4a2a' : i > 21 ? '#ffd23f' : '#4fe06a' : 'rgba(255,255,255,.16)';
      c.beginPath(); c.arc(cx, cy, r - c.lineWidth / 2, a, a + .13); c.stroke();
    }
    const ri = r * .74;
    c.fillStyle = 'rgba(0,6,60,.65)'; c.beginPath(); c.arc(cx, cy, ri, 0, 7); c.fill();
    if (vers) {
      const af = Math.max(-1, Math.min(1, L.m - L.doel)), top = -Math.PI / 2;
      c.strokeStyle = Math.abs(af) < .1 ? '#fff' : '#ffb03a'; c.lineWidth = Math.max(3, r * .08);
      c.beginPath(); c.arc(cx, cy, ri - 3, Math.min(top, top + af * 2.2) - .03, Math.max(top, top + af * 2.2) + .03); c.stroke();
    }
    c.fillStyle = vers ? '#fff' : 'rgba(255,255,255,.35)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `${Math.round(r * .5)}px Michroma, Arial`;
    c.fillText(L ? ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][((L.doel % 12) + 12) % 12] : '–', cx, cy);
  }
}
if (typeof module !== 'undefined') module.exports = { vindToon, naarMidi, dichtstbij };
