import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Orbit, outlineOf } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { Tags, type TagsHost } from '../../../../../src/renderer/src/engine/park/view/tags';
import { fineness, tipOf } from '../../../../../src/renderer/src/engine/park/render/labels';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { PARK_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { buildCast } from '../../../../../src/renderer/src/mock/scenario';
import { agent, delivered, failed, NOW, spread, waiting, World } from './people';
import { residentId } from '../../../../../src/renderer/src/engine/sim/presence';

type Put = { key: string; x: number; y: number; alpha: number };
/** a canvas that only writes down which stamp is put where */
function paper(): { ctx: CanvasRenderingContext2D; puts: Put[] } {
  const puts: Put[] = [];
  const own: Record<string, unknown> = {
    globalAlpha: 1,
    measureText: (s: string) => ({ width: s.length * 7 }),
    drawImage: (_: unknown, sx: number, sy: number, sw: number, sh: number, x: number, y: number) => puts.push({ key: `${sx},${sy},${sw},${sh}`, x, y, alpha: own['globalAlpha'] as number })
  };
  const ctx = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => ({ addColorStop: () => undefined })), set: (o, k: string, v) => ((o[k] = v), true) });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, puts };
}
beforeEach(() => void vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => paper().ctx }) }));
afterEach(() => void vi.unstubAllGlobals());

const outline = outlineOf([sceneryMesh(PARK_MAP).verts, ...crownMeshes(PARK_MAP).map((c) => c.mesh.verts)]);
// (at all three tables, as before projects sat together: these are about words, not about seats)
const crowd = spread([agent('person w1', waiting), agent('person w2', waiting), agent('person f', failed), agent('person d1', delivered()), agent('person d2', delivered()), agent('person d3', delivered()), agent('person q', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('person a'), agent('person b'), agent('person c')]);

/** a table full of people who all have something to say */
const full = spread([agent('a0', waiting), agent('a1', failed), agent('a2', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('a3', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), ...[4, 5, 6, 7, 8].map((i) => agent(`a${i}`, delivered())), ...[0, 1, 2, 3, 4].map((i) => agent(`ac${i}`))]);

function scene(always = true, people = crowd, d = 1): { tags: Tags; orbit: Orbit; look: (dt: number, plan?: boolean, now?: boolean) => Put[]; world: World; host: TagsHost } {
  const world = new World(people);
  world.sim.settle();
  const orbit = new Orbit(PARK_MAP.bounds, outline);
  orbit.resize(1424 * d, 861 * d, d);
  const { ctx, puts } = paper();
  const host: TagsHost = { sim: world.sim, orbit, widget: false, always, locale: 'en', hovered: null, selected: null, now: () => NOW, hand: () => null, faceOf: () => null, hidden: () => false };
  const tags = new Tags(host, ctx);
  const look = (dt: number, plan = false, now = false): Put[] => {
    orbit.step(dt);
    tags.step(dt, d, plan, now, now);
    puts.length = 0;
    tags.draw();
    return [...puts];
  };
  look(0, true, true);
  return { tags, orbit, look, world, host };
}

type Box = { x: number; y: number; w: number; h: number };
type Shown = { a: { id: string; kind: string; leaving: boolean }; name: string; level: string; say: boolean; brief: boolean; b: Box; m: Box; p: Box; talk: { at: number }; form: { at: number } };
/** the people the app shows by itself, on the canvas of a window of 1440 x 900, with words about as wide as they are there */
function shown(yaw = 0): { orbit: Orbit; look: () => void; speak: Shown[]; list: Shown[] } {
  const world = new World(buildCast({ now: NOW }));
  world.sim.settle();
  const orbit = new Orbit(PARK_MAP.bounds, outline);
  orbit.resize(1060, 812, 1);
  const own: Record<string, unknown> = { font: '', drawImage: () => undefined };
  own['measureText'] = (s: string) => ({ width: [...s].reduce((w, c) => w + (c > '\u2e80' ? 1 : 0.55), 0) * Number(/([\d.]+)px/.exec(String(own['font']))![1]) });
  const ctx = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => undefined), set: (o, k: string, v) => ((o[k] = v), true) }) as unknown as CanvasRenderingContext2D;
  const tags = new Tags({ sim: world.sim, orbit, widget: false, always: false, locale: 'zh-CN', hovered: null, selected: null, now: () => NOW, hand: () => null, faceOf: () => null, hidden: () => false }, ctx);
  orbit.calm = true;
  orbit.turnBy(yaw);
  orbit.calm = false;
  orbit.step(0);
  tags.step(0, 1, true, true, true);
  const look = (): void => {
    orbit.step(1 / 60);
    tags.step(1 / 60, 1, false, false);
  };
  const { speak, list } = tags as unknown as { speak: Shown[]; list: Shown[] };
  return { orbit, look, speak, list };
}

describe('names and bubbles', () => {
  it('go with their people through a turn: no trembling, no leaps, no blinking', () => {
    const { orbit, look } = scene();
    orbit.grab();
    const seen: Map<string, Put>[] = [];
    // two thirds of a turn, 70 degrees a second
    for (let i = 0; i < 60 * 3.5; i++) {
      orbit.drag(-(70 / 180) * (1424 / 60), 0, 1424);
      // the small signs look the same for several people: only what bears a name can be told apart
      seen.push(new Map(look(1 / 60).filter((p) => Number(p.key.split(',')[2]) > 24).map((p) => [p.key, p])));
    }
    const keys = new Set(seen.flatMap((m) => [...m.keys()]));
    // everybody was seen
    expect(keys.size).toBeGreaterThanOrEqual(crowd.length);
    for (const k of keys) {
      const way = seen.map((m) => m.get(k));
      for (let i = 30; i < way.length; i++) {
        const [a, b, c] = [way[i - 2], way[i - 1], way[i]];
        // the change of its speed from one picture to the next, px
        if (a && b && c) expect(Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y), `${k} ${i}`).toBeLessThan(4);
        // comes and goes softly
        if (c && !b) expect(c.alpha).toBeLessThan(0.35);
        if (b && !c) expect(b.alpha).toBeLessThan(0.35);
      }
      // gone and back too soon would be a blink
      let gone = -1;
      for (let i = 31; i < way.length; i++) {
        if (way[i - 1] && !way[i]) gone = i;
        if (!way[i - 1] && way[i] && gone >= 0) expect(i - gone, k).toBeGreaterThan(40);
      }
    }
  });

  for (const speed of [25, 70])
    it(`cover nobody's words through a whole turn at ${speed} degrees a second, whoever waits least of all`, () => {
      for (const pitch of [18, 34, 60]) {
        const { orbit, tags, look } = scene();
        orbit.calm = true;
        orbit.fly({ pitch: (pitch * Math.PI) / 180 });
        orbit.calm = false;
        look(0, true, true);
        orbit.grab();
        type Said = { say: boolean; level: string; talk: { at: number }; form: { at: number }; b: { x: number; y: number; w: number; h: number }; p: { x: number; y: number; w: number; h: number }; a: { leaving: boolean } };
        const { speak: says, drawn, list } = tags as unknown as { speak: Said[]; drawn: Said[]; list: Said[] };
        const n = Math.round((360 / speed) * 60);
        let [covered, amber, astray] = [0, 0, 0];
        const high = new Map<Said, number>();
        for (let i = 0; i < n; i++) {
          orbit.drag(-(speed / 180) * (1424 / 60), 0, 1424);
          look(1 / 60);
          // whose words can be read
          const full = says.filter((t) => t.say && t.talk.at > 0.3 && t.form.at < 0.6);
          let [any, one] = [false, false];
          for (let a = 0; a < full.length; a++)
            for (let b = 0; b < a; b++) {
              const [p, q] = [full[a]!.b, full[b]!.b];
              // the edges may touch while one of them goes
              if (Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) < 8 || Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) < 8) continue;
              any = true;
              // the one that is drawn first lies under the other
              const under = drawn.indexOf(full[a]!) < drawn.indexOf(full[b]!) ? full[a]! : full[b]!;
              if (under.level === 'waiting') one = true;
            }
          if (any) covered++;
          if (one) amber++;
          // nobody has to guess whose words they are
          for (const t of full) {
            // what hung higher where the island stood, over the words of others, only comes down from there, and soon
            const up = t.p.y - (t.b.y + t.b.h);
            expect(up, `${pitch} ${i}`).toBeLessThan(i / 60 < 23 / speed + 0.5 ? Math.max(75, (high.get(t) ?? 110) + 0.5) : 75);
            high.set(t, up);
            // the tail ends at its own head, or at nobody's
            const tip = tipOf(t.b.y + t.b.h, t.p.y, 1);
            const mid = t.p.x + t.p.w / 2;
            if (t.p.y - tip > 8 && list.some((o) => o !== t && !o.a.leaving && mid > o.p.x && mid < o.p.x + o.p.w && tip > o.p.y - 12 && tip < o.p.y + o.p.h * 0.45)) astray++;
          }
        }
        expect(covered / n, `pitch ${pitch}`).toBeLessThan(0.01);
        expect(amber, `pitch ${pitch}`).toBe(0);
        // for as long as it takes to become a sign, no longer
        expect(astray / n, `pitch ${pitch}`).toBeLessThan(0.01);
      }
    });

  it('leave every face free in the front view, and hang where they do since projects sit together', () => {
    const { speak, list } = shown();
    const says = speak.filter((t) => t.say);
    // the middle of each bubble, px from the top of the park, with everybody at the place of their project (V012 D1)
    const before: Record<string, number> = { 阿蓝: 360, 布丁: 325, 枫叶: 291, Kiko: 309, 栗子: 275, 小米: 385, 小午: 274, Pixel: 257 };
    expect(says.map((t) => t.name).sort()).toEqual(Object.keys(before).sort());
    for (const t of says) {
      // three of one project have something to say at one table: one of them says it with the sign alone
      expect(t.brief, t.name).toBe(t.name === '小米');
      expect(Math.abs(t.b.y + t.b.h / 2 - before[t.name]!), t.name).toBeLessThan(10);
      for (const o of list) {
        if (o === t) continue;
        const face = { x: o.p.x, y: o.p.y, w: o.p.w, h: o.p.h * 0.5 };
        // what is drawn of it: the words, or the sign alone
        const b = t.brief ? t.m : t.b;
        const [w, h] = [Math.min(b.x + b.w, face.x + face.w) - Math.max(b.x, face.x), Math.min(b.y + b.h, face.y + face.h) - Math.max(b.y, face.y)];
        // no more than its edge
        expect(w > 0 && h > 0 ? (w * h) / (face.w * face.h) : 0, `${t.name} over ${o.a.id}`).toBeLessThan(0.1);
      }
    }
  });

  it('of whoever waits stay when the island is pulled from where it stood: the others make room', () => {
    const seen = (t: Shown): number => t.talk.at * (1 - t.form.at);
    // from the front, and from two sides where the tail ends near somebody else already at rest
    for (const from of [0, 30, 60])
      for (const v of [1.5, 3, 6, 7.7, 10, 14])
        for (const dir of [-1, 1]) {
          const { orbit, look, speak } = shown((from * Math.PI) / 180);
          const says = speak.filter((t) => t.say && !t.brief);
          const t = says.find((q) => q.level === 'waiting')!;
          const at = `from ${from}, ${v} px to the ${dir < 0 ? 'left' : 'right'}`;
          const stood = orbit.view.cam.yaw;
          let up = t.p.y - t.b.y - t.b.h;
          orbit.grab();
          for (let i = 1; i <= 45 && Math.abs(orbit.view.cam.yaw - stood) < (22 * Math.PI) / 180; i++) {
            orbit.drag(dir * v, 0, 1440);
            look();
            expect(seen(t), `${at}, ${i}`).toBeGreaterThan(0.95);
            // from where it hung high it only comes down, softly
            const now = t.p.y - t.b.y - t.b.h;
            expect(now, `${at}, ${i}`).toBeLessThan(Math.max(75, up + 0.5));
            expect(Math.abs(now - up), `${at}, ${i}`).toBeLessThan(7);
            up = now;
            // nothing readable lies over other words
            const full = says.filter((q) => q.talk.at > 0.3 && q.form.at < 0.6);
            for (const q of full) if (q !== t) expect(Math.min(q.b.x + q.b.w, t.b.x + t.b.w) - Math.max(q.b.x, t.b.x) > 8 && Math.min(q.b.y + q.b.h, t.b.y + t.b.h) - Math.max(q.b.y, t.b.y) > 8, `${at}, ${i}: ${q.name}`).toBe(false);
            // and it does not fall silent all around
            if (i <= 30) expect(says.filter((q) => seen(q) < 0.5).length, `${at}, ${i}`).toBeLessThanOrEqual(3);
          }
        }
  });

  it('set off and go out softly: from picture to picture each moves about as far as before', () => {
    for (const from of [0, 90, 180, 270])
      for (const v of [3, 5, 6.5, 7.7, 7.9])
        for (const dir of [-1, 1]) {
          const { orbit, look, speak } = shown((from * Math.PI) / 180);
          const way = new Map<Shown, number[]>();
          orbit.grab();
          for (let i = 1; i <= 120; i++) {
            orbit.drag(dir * v, 0, 1424);
            look();
            for (const t of speak) {
              // where it hangs over its head, as long as it can be read
              const w = t.say && t.talk.at * (1 - t.form.at) > 0.15 ? [...(way.get(t) ?? []), t.b.y - t.p.y].slice(-3) : [];
              way.set(t, w);
              const [a, b, c] = w;
              if (c !== undefined) expect(Math.abs(c - 2 * b! + a!), `from ${from}, ${v} px to the ${dir < 0 ? 'left' : 'right'}, ${i}: ${t.name}`).toBeLessThan(2.5);
            }
          }
        }
  });

  it('lie side by side wherever the island stands: no words over words, no sign lost under them', () => {
    type Said = { say: boolean; brief: boolean; level: string; b: Box; m: Box };
    type Box = { x: number; y: number; w: number; h: number };
    const over = (p: Box, q: Box): boolean => Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 3 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 3;
    let [signs, lost, looks] = [0, 0, 0];
    for (const pitch of [14, 34, 68]) {
      const { orbit, tags, look } = scene(true, full);
      orbit.calm = true;
      orbit.fly({ pitch: (pitch * Math.PI) / 180 });
      for (let k = 0; k < 36; k++) {
        orbit.turnBy(Math.PI / 18);
        // it stands for a moment
        for (let i = 0; i < 14; i++) look(1 / 60, i === 12, true);
        looks++;
        const said = (tags as unknown as { drawn: Said[] }).drawn.filter((t) => t.say);
        said.forEach((t, i) => {
          if (t.brief) signs++;
          // whoever waits says it in words
          if (t.level === 'waiting') expect(t.brief, `${pitch} ${k}`).toBe(false);
          for (const u of said.slice(i + 1)) {
            // `u` is drawn over it
            if (!t.brief) expect(over(t.b, u.brief ? u.m : u.b), `${pitch} ${k}`).toBe(false);
            else if (!u.brief && over(t.m, u.b)) lost++;
          }
        });
      }
    }
    expect(signs).toBeGreaterThan(0);
    // only where people sit so close that there is no other place
    expect(lost / looks).toBeLessThan(0.04);
  });

  it('say it all again once the island stands, wherever there is room', () => {
    const { orbit, tags, look } = scene();
    orbit.grab();
    for (let i = 0; i < 70; i++) {
      orbit.drag(-14, 0, 1424);
      look(1 / 60);
    }
    orbit.release();
    for (let i = 0; i < 240; i++) look(1 / 60, i % 30 === 0);
    const says = (tags as unknown as { speak: { say: boolean; brief: boolean }[] }).speak.filter((t) => t.say);
    const after = says.filter((t) => t.brief).length;
    // the same place, looked at afresh
    look(0, true, true);
    expect(says.length).toBeGreaterThan(5);
    expect(after).toBeLessThanOrEqual(says.filter((t) => t.brief).length);
  });

  it('stay readable while somebody sits down or stands up, and go to their best place then', () => {
    const { look, tags, world, orbit } = scene(true, full);
    orbit.calm = true;
    type Said = { a: { id: string; y: number }; say: boolean; brief: boolean; high: number; up: { at: number }; b: { y: number } };
    const { speak } = tags as unknown as { speak: Said[] };
    for (let k = 0; k < 12; k++) {
      orbit.turnBy(Math.PI / 6);
      for (let i = 0; i < 90; i++) look(1 / 60, i === 12);
      const says = speak.filter((t) => t.say && !t.brief).map((t) => ({ t, y: t.b.y }));
      expect(says[0]!.t.a.id).toContain('a0');
      for (const by of [-0.38, 0.38]) {
        const { t, y } = says[0]!;
        const from = t.a.y;
        for (let i = 1; i <= 20; i++) {
          world.sim.actors.get(t.a.id as never)!.y = from + (by * i) / 20;
          look(1 / 60);
          expect(t.brief, `${k} ${by} ${i}`).toBe(false);
          // down on the seat: the words do not go along at first
          if (by < 0 && i < 10) expect(Math.abs(t.b.y - y), `${k} ${i}`).toBeLessThan(3);
        }
        for (let i = 0; i < 90; i++) look(1 / 60);
        expect(t.brief).toBe(false);
        // where the plan wants it
        expect(Math.abs(t.up.at - t.high), `${k} ${by}`).toBeLessThan(6);
      }
    }
  });

  it('do not fall silent for a moment when the island comes to rest', () => {
    type Said = { say: boolean; brief: boolean; level: string };
    for (const pitch of [14, 34, 60]) {
      const { orbit, tags, look } = scene(true, full);
      orbit.calm = true;
      orbit.fly({ pitch: (pitch * Math.PI) / 180 });
      orbit.calm = false;
      look(0, true, true);
      const { speak } = tags as unknown as { speak: Said[] };
      for (let k = 0; k < 9; k++) {
        orbit.grab();
        for (let i = 0; i < 70; i++) {
          orbit.drag(-(75 / 180) * (1424 / 60), 0, 1424);
          look(1 / 60);
        }
        orbit.release();
        while (orbit.busy) look(1 / 60);
        const was = new Map(speak.map((t) => [t, t.brief]));
        const cut = new Set<Said>();
        for (let i = 0; i < 150; i++) {
          look(1 / 60);
          for (const t of speak) {
            if (!t.say) continue;
            if (t.brief && was.get(t) === false) cut.add(t);
            if (!t.brief && was.get(t)) expect(cut.has(t), `${pitch} ${k} ${i} ${t.level}`).toBe(false);
            was.set(t, t.brief);
          }
        }
      }
    }
  });

  it('are finished soon after the island stands, with no name left waiting for its time', () => {
    const { orbit, tags, look } = scene();
    orbit.grab();
    for (let i = 0; i < 130; i++) {
      orbit.drag(-10, 0, 1424);
      look(1 / 60);
    }
    orbit.release();
    while (orbit.busy) look(1 / 60);
    let n = 0;
    orbit.step(0);
    while (tags.step(1 / 60, 1, n === 0, false)) if (n++ > 100) break;
    expect(n).toBeLessThan(75);
    const names = look(0).map((p) => p.key).sort();
    // looked at afresh, a second later, it is the same
    for (let i = 0; i < 70; i++) look(1 / 60, true);
    expect(look(0).map((p) => p.key).sort()).toEqual(names);
  });

  it('hang into the face a little rather than fall silent at the upper edge', () => {
    const { orbit, look, tags, world } = scene();
    const a = world.sim.actors.get('person w1')!;
    const t = (tags as unknown as { list: { a: unknown; brief: boolean; b: Box; p: Box }[] }).list.find((q) => q.a === a)!;
    type Box = { y: number; h: number };
    orbit.calm = true;
    for (const [room, words] of [[60, true], [32, true], [-20, false]] as const) {
      // so many px between the edge and the head
      a.y += (tags.boxOf(a).y - room) / (orbit.view.scale * orbit.view.cam.u[1]!);
      for (let i = 0; i < 14; i++) look(1 / 60, i === 12, true);
      expect(Math.abs(t.p.y - room), `${room}`).toBeLessThan(2);
      expect(t.brief, `${room}`).toBe(!words);
      expect(t.b.y).toBeGreaterThanOrEqual(4);
    }
  });

  it('come to an end however many there are, and after somebody sat down', () => {
    const many = [...Array(9).keys()].flatMap((i) => [agent(`m${i}`, waiting), agent(`n${i}`, failed)]);
    const { orbit, tags, look, world } = scene(true, many);
    const ends = (): number => {
      let n = 0;
      while (tags.step(1 / 60, 1, false, false)) if (n++ > 200) break;
      return n;
    };
    orbit.calm = true;
    orbit.turnBy(1);
    look(1 / 60);
    expect(ends()).toBeLessThan(120);
    for (const a of world.sim.actors.values()) a.y -= 0.35;
    look(1 / 60);
    expect(ends()).toBeLessThan(120);
  });

  it('stand on whole pixels when nothing moves, and do not creep while people breathe', () => {
    const { look, world } = scene();
    for (let i = 0; i < 90; i++) look(1 / 60);
    const first = look(1 / 60);
    for (const p of first) expect([p.x % 1, p.y % 1, p.alpha]).toEqual([0, 0, 1]);
    for (let i = 0; i < 60; i++) {
      for (const a of world.sim.actors.values()) a.y += Math.sin(i / 9) * 2e-4;
      expect(look(1 / 60)).toEqual(first);
    }
  });

  it('stay with somebody who goes on under another id: no word begins anew, now or later', () => {
    type Said = { a: { id: string }; named: boolean; call: { at: number }; say: boolean; talk: { at: number } };
    const { look, tags, world } = scene(true, [agent('x', { staffId: 'p-x' })]);
    world.come(['bo']);
    for (let i = 0; i < 90; i++) look(1 / 60, i % 20 === 0);
    const { list } = tags as unknown as { list: Said[] };
    const a = world.a(residentId('bo'));
    const t = list.find((q) => q.a === a)!;
    expect([t.named, t.call.at]).toEqual([true, 1]);
    // their session begins, and at once it needs me
    world.set([agent('x', { staffId: 'p-x' }), agent('s1', { ...waiting, staffId: 'bo' })]);
    expect(world.a('s1')).toBe(a);
    let least = 1;
    for (let i = 0; i < 90; i++) {
      look(1 / 60, i % 20 === 0);
      expect(list.filter((q) => q.a === a)).toEqual([t]);
      expect(list.length).toBe(world.sim.actors.size);
      // either the name or the words are there all the time
      least = Math.min(least, t.call.at + t.talk.at);
    }
    expect(least).toBeGreaterThan(0.5);
    expect([t.say, t.talk.at]).toEqual([true, 1]);
    // two sessions change their people: the words go to the other person, they do not fly over with the id
    world.set([agent('x', { staffId: 'p-x' }), agent('s1', { ...waiting, staffId: 'p-x' }), agent('s2', { staffId: 'bo' })]);
    look(1 / 60);
    expect(list.find((q) => q.a === a)).toBe(t);
    expect(new Set(list.map((q) => q.a)).size).toBe(list.length);
  });

  it('are not written over somebody outside the gate, nor over who walks out because they were here already', () => {
    type Said = { a: { id: string; leaving: boolean }; named: boolean; say: boolean };
    const x = agent('x', { staffId: 'p-x' });
    const { look, tags, world } = scene(true, [x]);
    const { list } = tags as unknown as { list: Said[] };
    world.come(['bo']);
    world.run(8);
    const news = [0, 1, 2].map((i) => agent(`n${i}`, { ...waiting, staffId: `n${i}` }));
    world.set([x, ...news, agent('s1')]);
    const out = [...world.sim.actors.values()].filter((a) => a.outside);
    expect(out.length).toBeGreaterThan(1);
    look(1 / 60, true, true);
    for (const a of out) expect(list.some((t) => t.a === a)).toBe(false);
    world.run(4);
    look(1 / 60, true, true);
    for (const a of out) expect(list.some((t) => t.a === a)).toBe(true);
    // the new session turns out to be the colleague's: the one who came in for it walks out again
    const [b, bo] = [world.a('s1'), world.a(residentId('bo'))];
    world.set([x, ...news, agent('s1', { staffId: 'bo' })]);
    expect(world.a('s1')).toBe(bo);
    expect([b.leaving, b.id.startsWith('gone:'), b.helper]).toEqual([true, true, false]);
    look(1 / 60, true, true);
    const of = (a: unknown): Said => list.find((t) => t.a === a)!;
    expect([of(b).named, of(b).say]).toEqual([false, false]);
    expect(of(bo).named).toBe(true);
  });

  it('are written for the way once they are on it, and come to rest on whole pixels, on every display', () => {
    for (const d of [1, 1.25, 1.5, 1.75, 2]) {
      const { orbit, look, tags } = scene(true, crowd, d);
      // so small are the pixels of the finest displays that there are no others for the way
      const finer = fineness(d) > 1;
      expect(finer).toBe(d < 1.9);
      expect(tags.coarse).toBe(finer);
      const work = tags.refining();
      while (!work.next().done) continue;
      expect(tags.coarse).toBe(false);
      type Said = { calm: { at: number }; talk: { at: number }; at: { x: number; y: number }[]; say: boolean; brief: boolean; form: { at: number }; stamp: { sw: number }; fine: ({ sw: number } | null)[] };
      const { drawn } = tags as unknown as { drawn: Said[] };
      orbit.grab();
      let [glide, soft] = [0, 0];
      for (let i = 0; i < 90; i++) {
        orbit.drag(-6 * d, 0, 1424 * d);
        const puts = look(1 / 60, i % 30 === 0);
        while (!work.next().done) continue;
        if (i < 45) continue;
        for (const t of (tags as unknown as { drawn: Said[] }).drawn) {
          if (!t.say || t.talk.at < 1 || t.form.at > 0 || t.calm.at > 0.02) continue;
          const mine = puts.filter((p) => Math.abs(p.x - t.at[1]!.x) < 9 * d && Math.abs(p.y - t.at[1]!.y) < 9 * d);
          glide++;
          // only the fine one, wherever it is just now
          if (mine.length === 1 && Number(mine[0]!.key.split(',')[2]) === (finer ? t.fine[1]! : t.stamp).sw && mine[0]!.alpha === 1) soft++;
        }
      }
      expect(drawn.length).toBeGreaterThan(5);
      expect(glide, `${d}`).toBeGreaterThan(60);
      // a new one may not be painted yet
      expect(soft / glide, `${d}`).toBeGreaterThan(0.95);
      orbit.release();
      for (let i = 0; i < 300; i++) look(1 / 60, i % 30 === 0);
      const rest = look(1 / 60);
      expect(rest.length).toBeGreaterThan(5);
      for (const p of rest) expect([p.x % 1, p.y % 1, p.alpha], `${d}`).toEqual([0, 0, 1]);
    }
  });

  it('go out here and come again there where the way to the new place is right through other words', () => {
    type Said = { a: { id: string }; say: boolean; talk: { at: number }; form: { at: number }; up: { at: number }; dx: { at: number }; high: number; leaps: boolean };
    const { orbit, look, tags } = scene(true, full);
    // how much is seen of its words: a sign has none
    const seen = (t: Said): number => t.talk.at * (1 - t.form.at);
    const list = (): Said[] => (tags as unknown as { speak: Said[] }).speak.filter((t) => t.say);
    let leaps = 0;
    for (let k = 0; k < 18; k++) {
      orbit.grab();
      const was = new Map<string, { up: number; dx: number; seen: number }>();
      for (let i = 0; i < 170; i++) {
        if (i < 40) orbit.drag(-9, 0, 1424);
        if (i === 40) orbit.release();
        look(1 / 60, i % 25 === 0);
        for (const t of list()) {
          const o = was.get(t.a.id);
          // a step of its own that no glide makes: nobody sees it before, nor in that picture
          if (o && Math.hypot(t.up.at - o.up, t.dx.at - o.dx) > 14) expect(Math.max(o.seen, seen(t)), `${k} ${i} ${t.a.id}`).toBeLessThan(0.35);
          if (o && t.leaps) leaps++;
          was.set(t.a.id, { up: t.up.at, dx: t.dx.at, seen: seen(t) });
        }
      }
      // it is over, and nobody was forgotten
      expect(list().filter((t) => t.leaps || t.talk.at < 1), `${k}`).toEqual([]);
    }
    expect(leaps).toBeGreaterThan(0);
  });

  it('are at once in their place when nothing is to move', () => {
    const { orbit, look, tags } = scene();
    orbit.calm = true;
    orbit.turnBy(1.3);
    const a = look(0, true, true);
    expect(tags.step(0, 1, true, true)).toBe(false);
    expect(look(0, true, true)).toEqual(a);
    for (const p of a) expect([p.x % 1, p.y % 1, p.alpha]).toEqual([0, 0, 1]);
  });

  it('answer the pointer where they are seen, and whoever waits out of sight has a head at the edge', () => {
    const { orbit, look, tags, world } = scene();
    const a = world.sim.actors.get('person w1')!;
    const box = tags.boxOf(a);
    expect(tags.at(box.x + box.w / 2, box.y + box.h * 0.6)?.id).toBeTruthy();
    // close to somebody at the other side
    orbit.calm = true;
    orbit.fly({ x: -a.x, y: 0.8, z: -a.z, scale: 9 });
    look(0, true, true);
    const [x, y] = orbit.toScreen(a.x, 0.8, a.z);
    expect(x < 0 || y < 0 || x > 1424 || y > 861).toBe(true);
    expect(tags.anyAway).toBe(true);
    let found = null as ReturnType<Tags['at']>;
    for (let px = 0; px <= 1424 && !found?.away; px += 8) for (let py = 0; py <= 861 && !found?.away; py += 8) found = tags.at(px, py);
    expect(found).toMatchObject({ away: true });
    expect(['person w1', 'person w2']).toContain(found!.id);
  });
});
