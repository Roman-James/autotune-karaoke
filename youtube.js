// Zoeken via de officiële YouTube Data API. De sleutel staat alleen in de browser van het karaokescherm;
// telefoons vragen het scherm om te zoeken. Google geeft 100 zoekopdrachten per dag, die om 09:00 (NL) opnieuw beginnen.
const youtube = {
  get sleutel() { return bewaar.lees('sleutel', ''); },
  dag: () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }),
  gebruikt() { const t = bewaar.lees('teller', {}); return t.dag === this.dag() ? t.n : 0; },

  async vraag(sleutel, q) {
    const p = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', maxResults: '15', regionCode: 'NL', q, key: sleutel });
    let r;
    try { r = await fetch('https://www.googleapis.com/youtube/v3/search?' + p); }
    catch { throw new Error(T('Can\'t reach YouTube. Try again.', 'Geen verbinding met YouTube. Probeer het nog een keer.')); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j.items || [];
    const reden = JSON.stringify(j.error || '');
    if (/quota|rateLimit|RESOURCE_EXHAUSTED/i.test(reden)) throw new Error(T('Today\'s searches are used up. You can still paste a YouTube link in the search field.', 'De zoekopdrachten van vandaag zijn op. Je kunt nog wel een YouTube-link in het zoekveld plakken.'));
    if (/REFERRER/i.test(reden)) throw new Error(T(`This key isn't allowed for ${location.origin}. Change the website restriction at Google.`, `Deze sleutel is niet toegestaan voor ${location.origin}. Pas de websitebeperking aan bij Google.`));
    if (/SERVICE_DISABLED|accessNotConfigured/i.test(reden)) throw new Error(T('The YouTube Data API isn\'t on for this key yet. Click Enable in step 1 and wait a few minutes.', 'De YouTube Data API staat nog niet aan voor deze sleutel. Klik bij stap 1 op Enable en wacht een paar minuten.'));
    if (/API_KEY_INVALID|keyInvalid|badRequest/i.test(reden)) throw new Error(T('Google doesn\'t recognise this key.', 'Google herkent deze sleutel niet.'));
    throw new Error(T(`YouTube won't search right now (error ${r.status}).`, `YouTube wil nu niet zoeken (fout ${r.status}).`));
  },

  async zoek(q, vanGast = false) {
    const sleutel = this.sleutel;
    if (!sleutel) throw new Error(T('YouTube search isn\'t set up yet.', 'YouTube-zoeken staat nog niet aan.'));
    const vraag = plat(q).replace(/ +/g, ' ').trim() || q, cache = bewaar.lees('zoek', {});
    if (cache[vraag]) return cache[vraag];
    const n = this.gebruikt();
    // De laatste 25 zijn voor het scherm zelf, zodat gasten niet alles opmaken.
    if (vanGast && n >= 75) throw new Error(T('YouTube search is used up for phones today. Paste a YouTube link or ask at the screen.', 'Zoeken op YouTube is vandaag op voor telefoons. Plak een YouTube-link of vraag het bij het scherm.'));
    const items = await this.vraag(sleutel, /karaoke|instrumental/i.test(q) ? q : q + ' karaoke');
    bewaar.zet('teller', { dag: this.dag(), n: n + 1 });
    const doc = new DOMParser(), tekst = s => doc.parseFromString(s, 'text/html').documentElement.textContent;
    const lijst = items.filter(i => /^[\w-]{11}$/.test(i.id?.videoId)).map(i => ({ vid: i.id.videoId, titel: tekst(i.snippet.title).slice(0, 90), kanaal: tekst(i.snippet.channelTitle).slice(0, 60), artiest: '', beeld: 'https://i.ytimg.com/vi/' + i.id.videoId + '/mqdefault.jpg' }));
    // Dubbel controleren of ze hier echt mogen spelen.
    const mag = await Promise.all(lijst.map(v => controleerVideo(v.vid).then(c => c.mag, () => true)));
    const goed = lijst.filter((_, i) => mag[i]).slice(0, 12);
    const alle = Object.entries({ ...cache, [vraag]: goed }).slice(-150);
    bewaar.zet('zoek', Object.fromEntries(alle));
    return goed;
  }
};
