// Gives the snippets after it `S.film(id, name, { n, ms, scale, w, h })`: n pictures of one person, one every `ms`,
// side by side in OUT/name.jpg. Movements are judged from these, not from a single picture. The camera goes along.
S.film = async (id, name, { n = 10, ms = 250, scale = 6.5, w = 184, h = 230 } = {}) => {
  const url = await page.evaluate(async ({ id, n, ms, scale, w, h }) => {
    const e = window.__aoEngine;
    const canvas = document.querySelector('[data-testid="office-canvas"]');
    const k = canvas.width / canvas.getBoundingClientRect().width;
    const strip = Object.assign(document.createElement('canvas'), { width: n * w, height: h });
    const g = strip.getContext('2d');
    const paint = e.paint;
    let next = 0;
    let i = 0;
    await new Promise((done) => {
      const end = () => (clearInterval(awake), clearTimeout(late), (e.paint = paint), done());
      const awake = setInterval(() => e.wake(), Math.min(ms, 100));
      const late = setTimeout(end, n * ms + 5000);
      e.paint = function (...q) {
        const a = e.sim.actors.get(id);
        if (!a) return end();
        e.setPose({ x: a.x, z: a.z, y: 0.65, scale }, 0);
        paint.apply(this, q);
        const now = performance.now();
        const r = e.agentScreenRect(id);
        if (now < next || !r) return;
        next = now + ms;
        g.drawImage(canvas, (r.x + r.width / 2 - w / 2) * k, (r.y + r.height - h * 0.9) * k, w * k, h * k, i * w, 0, w, h);
        g.font = '12px sans-serif';
        g.fillText(`${a.level} ${a.play?.doing?.what ?? a.play?.kind ?? ''}`, i * w + 4, 14);
        if (++i >= n) end();
      };
    });
    return strip.toDataURL('image/jpeg', 0.9);
  }, { id, n, ms, scale, w, h });
  fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
  return `${name}.jpg`;
};
return { ok: true };
