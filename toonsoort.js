// Meet in welke toonladder een nummer staat door mee te luisteren met het geluid van dit tabblad.
// Majeur en de bijbehorende mineur hebben dezelfde noten, dus voor autotune is één van de 12 genoeg.
const PROFIEL_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const PROFIEL_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function samenhang(a, b) {
  const ga = a.reduce((x, y) => x + y) / 12, gb = b.reduce((x, y) => x + y) / 12;
  let t = 0, na = 0, nb = 0;
  for (let i = 0; i < 12; i++) { const x = a[i] - ga, y = b[i] - gb; t += x * y; na += x * x; nb += y * y; }
  return t / (Math.sqrt(na * nb) || 1);
}

// Geeft { toon, zeker }: zeker is de voorsprong op de nummer twee.
function besteToonladder(chroma) {
  const scores = [];
  for (let t = 0; t < 12; t++) {
    const vanaf = g => PROFIEL_MAJ.map((_, i) => chroma[(i + g) % 12]);
    scores.push({ t, s: Math.max(samenhang(vanaf(t), PROFIEL_MAJ), samenhang(vanaf((t + 9) % 12), PROFIEL_MIN)) });
  }
  scores.sort((a, b) => b.s - a.s);
  return { toon: scores[0].t, tweede: scores[1].t, zeker: scores[0].s - scores[1].s, scores: scores.reduce((r, x) => { r[x.t] = x.s; return r; }, []) };
}

// Telt de pieken in één spectrum (in dB) op bij de 12 noten.
function telPieken(spectrum, sr, chroma) {
  const hz = sr / (2 * spectrum.length);
  let hoogste = -Infinity;
  const van = Math.floor(100 / hz), tot = Math.floor(2000 / hz);
  for (let i = van; i < tot; i++) if (spectrum[i] > hoogste) hoogste = spectrum[i];
  if (hoogste < -75) return false; // stilte
  const beeld = new Array(12).fill(0);
  for (let i = van; i < tot; i++) {
    const m = spectrum[i], l = spectrum[i - 1], r = spectrum[i + 1];
    if (m < hoogste - 40 || m <= l || m < r) continue;
    const f = (i + 0.5 * (l - r) / (l - 2 * m + r || 1)) * hz;
    const midi = 69 + 12 * Math.log2(f / 440);
    if (Math.abs(midi - Math.round(midi)) > 0.35) continue;
    beeld[((Math.round(midi) % 12) + 12) % 12] += Math.pow(10, m / 40);
  }
  const som = beeld.reduce((a, b) => a + b);
  if (!som) return false;
  for (let i = 0; i < 12; i++) chroma[i] += beeld[i] / som;
  return true;
}

class ToonsoortMeter {
  constructor(speeltNu, opUitslag) {
    this.speeltNu = speeltNu; this.opUitslag = opUitslag; this.reset();
  }
  get aan() { return !!this.stroom; }
  async start() {
    this.stroom = await navigator.mediaDevices.getDisplayMedia({
      video: true, preferCurrentTab: true, selfBrowserSurface: 'include',
      audio: { suppressLocalAudioPlayback: false, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const geluid = this.stroom.getAudioTracks()[0];
    if (!geluid) { this.stop(); throw new Error('geen geluid'); }
    geluid.addEventListener('ended', () => this.stop());
    this.ctx = new AudioContext();
    await this.ctx.resume();
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = 16384; this.an.smoothingTimeConstant = 0;
    this.ctx.createMediaStreamSource(new MediaStream([geluid])).connect(this.an);
    this.buf = new Float32Array(this.an.frequencyBinCount);
    this.klok = setInterval(() => this.meet(), 250);
  }
  stop() {
    clearInterval(this.klok);
    this.stroom?.getTracks().forEach(t => t.stop());
    this.ctx?.close();
    this.stroom = this.ctx = null;
    this.opStop?.();
  }
  reset() { this.chroma = new Array(12).fill(0); this.n = 0; this.stil = 0; this.gelijk = 0; this.vorige = null; }
  meet() {
    if (!this.speeltNu()) return;
    this.an.getFloatFrequencyData(this.buf);
    // Staat het geluid uit, dan is er niets te meten. De teller laat het scherm daarover waarschuwen.
    if (!telPieken(this.buf, this.ctx.sampleRate, this.chroma)) { this.stil++; if (this.stil === 13) this.opStil?.(); return; }
    this.stil = 0;
    this.n++;
    const u = besteToonladder(this.chroma);
    this.gelijk = u.toon === this.vorige ? this.gelijk + 1 : 0;
    this.vorige = u.toon;
    const seconden = this.n / 4;
    // Pas klaar na 20 seconden muziek, als de uitslag 8 seconden hetzelfde bleef.
    const klaar = seconden >= 20 && this.gelijk >= 32 && (u.zeker > 0.05 || seconden >= 40);
    this.opUitslag({ ...u, seconden, klaar, vast: this.gelijk / 4 });
  }
}
if (typeof module !== 'undefined') module.exports = { besteToonladder, telPieken };
