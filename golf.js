// De blauwe achtergrond: draadbollen, meetlijnen en rasterpunten, met daaroverheen een stem (dun)
// die door autotune op de juiste noot wordt gezet (dik).
function golf(canvas) {
  const c = canvas.getContext('2d'), stil = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const melodie = [4, 5, 7, 7, 9, 7, 5, 4, 2, 4, 5, 0, 2, 4, 7, 11, 9, 7, 5, 4];
  const noot = x => melodie[((Math.floor(x) % melodie.length) + melodie.length) % melodie.length];
  let b = 0, h = 0, d = 1, fond = null;

  function bol(k, x, y, r, a) {
    k.strokeStyle = `rgba(150,200,255,${a})`; k.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      k.beginPath(); k.ellipse(x, y, Math.abs(r * Math.cos(i * Math.PI / 7)), r, 0.35, 0, 7); k.stroke();
      const v = r * Math.sin((i - 3) * Math.PI / 7);
      k.beginPath(); k.ellipse(x - v * .34, y + v * .94, Math.sqrt(r * r - v * v), Math.sqrt(r * r - v * v) * .28, 0.35, 0, 7); k.stroke();
    }
  }
  function maakFond() {
    fond = document.createElement('canvas'); fond.width = b * d; fond.height = h * d;
    const k = fond.getContext('2d'); k.scale(d, d);
    k.fillStyle = '#020a4a'; k.fillRect(0, 0, b, h);
    for (const [x, y, r, kl] of [[.2, .3, .55, '#0a3fd0'], [.85, .45, .5, '#1b6cf0'], [.5, .95, .5, '#0631a8'], [.62, .1, .3, '#000428']]) {
      const g = k.createRadialGradient(b * x, h * y, 0, b * x, h * y, b * r);
      g.addColorStop(0, kl); g.addColorStop(1, kl + '00'); k.fillStyle = g; k.fillRect(0, 0, b, h);
    }
    k.strokeStyle = 'rgba(120,180,255,.10)'; k.lineWidth = b / 28;
    for (let i = 0; i < 5; i++) { k.beginPath(); k.arc(b * (.15 + i * .06), h * 1.2, b * (.3 + i * .11), Math.PI, 0); k.stroke(); }
    bol(k, b * .83, h * .26, h * .19, .3); bol(k, b * .1, h * .72, h * .26, .18);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 34; x++) {
      const s = 3.4 * (1 - x / 34) * (1 - Math.abs(y - 8) / 9);
      if (s > .3) { k.fillStyle = 'rgba(170,215,255,.35)'; k.fillRect(b * .56 + x * 9, h * .72 + y * 9, s, s); }
    }
    k.strokeStyle = 'rgba(190,220,255,.35)'; k.lineWidth = 1; k.beginPath();
    for (const p of [[[0, .16], [.12, .16], [.2, .3], [.44, .3]], [[0, .2], [.1, .2], [.24, .45], [.24, .62], [.4, .62]], [[1, .58], [.8, .58], [.74, .68], [.52, .68]], [[.3, 0], [.3, .1], [.5, .1], [.55, .02], [1, .02]], [[.05, 1], [.05, .88], [.3, .88], [.34, .95], [.34, 1]]])
      p.forEach(([x, y], i) => i ? k.lineTo(Math.round(b * x) + .5, Math.round(h * y) + .5) : k.moveTo(Math.round(b * x) + .5, Math.round(h * y) + .5));
    k.stroke();
    k.fillStyle = 'rgba(0,4,40,.28)'; for (let y = 0; y < h; y += 3) k.fillRect(0, y, b, 1);
  }
  function maat() {
    d = Math.min(devicePixelRatio || 1, 2); b = canvas.clientWidth; h = canvas.clientHeight;
    if (!b || !h) return;
    canvas.width = b * d; canvas.height = h * d; maakFond(); teken(performance.now());
  }
  function stem(x) {
    const f = x - Math.floor(x), g = Math.min(1, f / .35), s = g * g * (3 - 2 * g);
    return noot(x - 1) + (noot(x) - noot(x - 1)) * s + Math.sin(x * 9) * .45 + Math.sin(x * 2.3) * .7;
  }
  function teken(t) {
    if (!b || !fond) return;
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(fond, 0, 0); c.setTransform(d, 0, 0, d, 0, 0);
    const rij = h / 15, y = n => h - (n + 2) * rij, stap = Math.max(80, b / 12), schuif = t / 2400;
    c.lineWidth = 1.5; c.strokeStyle = 'rgba(200,228,255,.75)'; c.beginPath();
    for (let x = 0; x <= b; x += 4) c.lineTo(x, y(stem(x / stap + schuif)));
    c.stroke();
    for (let i = Math.floor(schuif); i <= schuif + b / stap; i++) {
      const x = (i - schuif) * stap;
      c.fillStyle = '#fff'; c.fillRect(x + 2, y(noot(i)) - 4, stap - 4, 8);
      c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x + 2, y(noot(i)) + 7, 3, 3);
    }
  }
  new ResizeObserver(maat).observe(canvas);
  if (!stil) (function lus(t) { if (canvas.offsetParent !== null) teken(t); requestAnimationFrame(lus); })(0);
}
