const [kamer, sleutel] = location.hash.slice(1).split('.');
const wie = bewaar.lees('wie', null) || nieuwId(); bewaar.zet('wie', wie);
let stand = null, open = [], ontvangen = 0, verbonden = false, gekozen = null;

$('#naam').value = bewaar.lees('naam', '');
$('#naam').oninput = e => { bewaar.zet('naam', e.target.value.trim()); e.target.classList.remove('fout'); };

function teken() {
  $('#status').textContent = !kamer || !sleutel ? T('Scan the QR code on the screen to join.', 'Scan de QR-code op het scherm om mee te doen.') :
    !verbonden ? T('Connecting…', 'Verbinden…') : !stand || Date.now() - stand.t > 70000 ? T('The karaoke screen is off or has no connection.', 'Het karaokescherm staat uit of heeft geen verbinding.') : T('Connected to the screen', 'Verbonden met het scherm');
  const deel = [];
  if (stand) {
    const nu = stand.nu || stand.klaar;
    if (nu) deel.push(maak('p', { class: 'nu' + (nu.wie === wie ? ' ik' : '') }, maak('span', {}, stand.nu ? T('On stage now', 'Nu op het podium') : T('Up now', 'Nu aan de beurt')), maak('b', {}, nu.wie === wie ? T('You, with ', 'Jij, met ') + nu.titel : nu.naam ? nu.naam + T(' with ', ' met ') + nu.titel : nu.titel)));
    stand.rij.forEach((i, n) => { if (i.wie === wie) deel.push(maak('div', { class: 'mijn' },
      maak('p', {}, maak('b', {}, i.titel), maak('span', {}, n === 0 ? T('You\'re next', 'Jij bent hierna') : T(`${n} before you`, `Nog ${n} voor je`))),
      maak('button', { class: 'knop', onclick: () => lijn.stuur('vraag', { soort: 'weg', id: i.id, wie }) }, T('Cancel', 'Toch niet')))); });
  }
  for (const v of open) deel.push(maak('div', { class: 'mijn' }, maak('p', {}, maak('b', {}, v.titel), maak('span', {}, T('Sending…', 'Versturen…')))));
  $('#stand').replaceChildren(...deel);
}

if (kamer && sleutel) {
  window.lijn = new Lijn(kamer, sleutel, {
    luisterNaar: 'stand',
    opStatus: ok => { verbonden = ok; teken(); },
    opBericht: b => {
      if (stand && b.t < stand.t) return;
      stand = b;
      if (['deck', 'titanium', 'blue', 'ice', 'black'].includes(b.skin)) document.documentElement.dataset.skin = b.skin;
      open = open.filter(v => !b.gezien.includes(v.id));
      teken();
    }
  });
  // Blijf sturen tot het scherm de aanvraag heeft bevestigd.
  setInterval(() => { for (const v of open) lijn.stuur('vraag', v); teken(); }, 4000);
} else $('#aanvraag').hidden = true;

function openYoutube(q) {
  return window.open(zoekAdres(q), '_blank') ? null : T('The browser blocked YouTube. Try again.', 'De browser hield YouTube tegen. Probeer het nog een keer.');
}
const kiezer = nummerKiezer($('#kiezer'), n => {
  const naam = $('#naam').value.trim();
  if (!naam) { $('#naam').classList.add('fout'); $('#naam').focus(); $('#naam').scrollIntoView({ block: 'center' }); return; }
  gekozen = n;
  $('#zeker h2').textContent = n.titel;
  $('#zeker p').textContent = [n.artiest, T('sung by ', 'gezongen door ') + naam].filter(Boolean).join(', ');
  $('#zeker').showModal();
}, {
  bladeren: true, openYoutube,
  uitleg: T('On YouTube, tap Share and Copy link. Then come back here and tap Paste link.', 'Tik op YouTube op Delen en Link kopiëren. Kom dan hier terug en tik op Plak link.')
});
for (const b of document.querySelectorAll('#zeker button')) b.onclick = () => {
  $('#zeker').close();
  if (b.value !== 'ja') return;
  const v = { soort: 'vraag', id: nieuwId(), wie, naam: $('#naam').value.trim(), titel: gekozen.titel, artiest: gekozen.artiest, vid: gekozen.vid };
  kiezer.leeg(); open.push(v); lijn.stuur('vraag', v); teken(); scrollTo({ top: 0, behavior: 'smooth' });
};
teken();
