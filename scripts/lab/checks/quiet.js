// A card that needs half a second for a picture, as on a computer without one: after a turn, and when nobody looks any more.
await page.reload();
await page.waitForFunction(() => window.__aoEngine?.sim.actors.size >= 6, null, { timeout: 20000 });
await page.waitForTimeout(5500);
const r = await page.evaluate(async () => {
  const e = window.__aoEngine, { sim, gpu } = e, paint = e.paint, wait = (ms) => new Promise((f) => setTimeout(f, ms));
  let at = [], t0 = performance.now(), busy = 0;
  gpu.mark = () => { const t = performance.now(); return () => performance.now() - t > 450; };
  e.paint = function (...a) {
    const t = performance.now();
    if (e.orbit.busy) busy = Math.round(t - t0);
    at.push(Math.round(t - t0));
    while (performance.now() - t < 150);
    return paint.apply(this, a);
  };
  try {
    sim.life = () => 'none';
    e.breath.behind = true;
    e.turnBy(1.05);
    await wait(9000);
    const turn = { rest: Math.round(busy), after: at.filter((t) => t > busy) };
    e.resetView();
    await wait(6000);
    delete sim.life;
    const me = [...sim.actors.values()].find((a) => a.kind === 'me');
    sim.walkMe(me.x > 0 ? -4 : 5, me.x > 0 ? 5 : -1);
    e.wake();
    await wait(1500);
    [at, t0] = [[], performance.now()];
    e.watch(false);
    await wait(8000);
    return { turn, away: at };
  } finally {
    delete sim.life;
    delete e.paint;
    delete gpu.mark;
    e.watch(true);
  }
});
// one that falls much later is news of a session, not the end of the movement
const late = r.away.filter((t) => t > 3000 && t < 5000);
return { ok: r.turn.after.length <= 4 && late.length === 0, ...r, errors };
