// Stuurt de toonladder als vastgehouden midinoten naar Auto-Tune Artist.
// In de stand Target Notes stemt Auto-Tune alleen op de noten die op dat moment aan staan,
// dus zeven noten vasthouden is hetzelfde als de toonsoort kiezen.
const LADDER = [0, 2, 4, 5, 7, 9, 11];
const autotune = {
  uit: null, aan: [], stand: undefined, effect: true,
  async koppel(opVerandering) {
    if (!navigator.requestMIDIAccess) throw new Error(T('This browser has no MIDI. Use Chrome on your Mac.', 'Deze browser kent geen midi. Gebruik Chrome op je Mac.'));
    const toegang = await navigator.requestMIDIAccess();
    const kies = () => {
      const poorten = [...toegang.outputs.values()].filter(p => p.state === 'connected');
      const iac = poorten.find(p => /iac/i.test(p.name + ' ' + p.manufacturer));
      if (iac?.id !== this.uit?.id) { this.uit = iac || null; this.aan = []; this.stand = undefined; opVerandering(); }
    };
    toegang.onstatechange = kies;
    kies();
    if (!this.uit) throw new Error(T('IAC Driver not found. Turn it on in Audio MIDI Setup, step 1 of the guide.', 'IAC Driver niet gevonden. Zet hem aan in Audio-MIDI-configuratie, stap 1 van de uitleg.'));
  },
  // toon = 0 t/m 11, of null als hij nog onbekend is: dan alle twaalf noten (chromatic).
  zet(toon, opnieuw = false) {
    this.gewenst = toon;
    if (!this.uit || !this.effect || (toon === this.stand && !opnieuw)) return;
    const nieuw = toon == null ? [...Array(12).keys()] : LADDER.map(i => (toon + i) % 12);
    // Eerst de nieuwe noten aan, dan pas de oude uit, zodat er nooit nul noten aan staan.
    if (opnieuw) this.stil();
    for (const n of nieuw) if (!this.aan.includes(n)) this.uit.send([0x90, 60 + n, 100]);
    for (const n of this.aan) if (!nieuw.includes(n)) this.uit.send([0x80, 60 + n, 0]);
    this.aan = nieuw; this.stand = toon;
  },
  // Zonder noten laat Auto-Tune de stem onbewerkt door. Zo zet je het effect aan en uit.
  zetEffect(aan) {
    this.effect = aan;
    aan ? this.zet(this.gewenst ?? null, true) : this.stil();
  },
  stil() {
    if (!this.uit) return;
    for (let n = 0; n < 12; n++) this.uit.send([0x80, 60 + n, 0]);
    this.aan = []; this.stand = undefined;
  }
};
addEventListener('pagehide', () => autotune.stil());
