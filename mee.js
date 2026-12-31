const [kamer, sleutel] = location.hash.slice(1).split('.');
const wie = bewaar.lees('wie', null) || nieuwId(); bewaar.zet('wie', wie);
const vragen = new Map();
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
    luisterNaar: ['stand', 'gevonden/' + wie],
    opStatus: ok => { verbonden = ok; teken(); },
    opBericht: b => {
      if (b.soort === 'gevonden') return vragen.get(b.id)?.(b);
      if (stand && b.t < stand.t) return;
      stand = b;
      if (['titanium', 'blue', 'ice', 'black'].includes(b.skin)) document.documentElement.dataset.skin = b.skin;
      open = open.filter(v => !b.gezien.includes(v.id));
      teken();
    }
  });
  // Blijf sturen tot het scherm de aanvraag heeft bevestigd.
  setInterval(() => { for (const v of open) lijn.stuur('vraag', v); teken(); }, 4000);
} else $('#aanvraag').hidden = true;

// Het scherm zoekt voor ons, want daar staat de sleutel.
function zoekYoutube(q) {
  if (!stand?.youtube) {
    window.open('https://www.youtube.com/results?search_query=' + encodeURIComponent(q + ' karaoke'), '_blank');
    throw new Error(T('Copy the link of a karaoke video on YouTube and paste it in the search field here.', 'Kopieer op YouTube de link van een karaokevideo en plak hem hier in het zoekveld.'));
  }
  return new Promise((goed, fout) => {
    const id = nieuwId();
    const k = setTimeout(() => { vragen.delete(id); fout(new Error(T('The screen isn\'t answering. Try again.', 'Het scherm antwoordt niet. Probeer het nog een keer.'))); }, 12000);
    vragen.set(id, b => { clearTimeout(k); vragen.delete(id); b.fout ? fout(new Error(b.fout)) : goed(b.lijst); });
    lijn.stuur('vraag', { soort: 'zoek', id, wie, q });
  });
}
const kiezer = nummerKiezer($('#kiezer'), n => {
  const naam = $('#naam').value.trim();
  if (!naam) { $('#naam').classList.add('fout'); $('#naam').focus(); $('#naam').scrollIntoView({ block: 'center' }); return; }
  gekozen = n;
  $('#zeker h2').textContent = n.titel;
  $('#zeker p').textContent = [n.artiest, T('sung by ', 'gezongen door ') + naam].filter(Boolean).join(', ');
  $('#zeker').showModal();
}, { bladeren: true, zoekYoutube });
for (const b of document.querySelectorAll('#zeker button')) b.onclick = () => {
  $('#zeker').close();
  if (b.value !== 'ja') return;
  const v = { soort: 'vraag', id: nieuwId(), wie, naam: $('#naam').value.trim(), titel: gekozen.titel, artiest: gekozen.artiest, vid: gekozen.vid };
  kiezer.leeg(); open.push(v); lijn.stuur('vraag', v); teken(); scrollTo({ top: 0, behavior: 'smooth' });
};
teken();
