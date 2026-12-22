import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Orbit, outlineOf } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { Tags, type TagsHost } from '../../../../../src/renderer/src/engine/park/view/tags';
import { tipOf } from '../../../../../src/renderer/src/engine/park/render/labels';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { PARK_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { buildCast } from '../../../../../src/renderer/src/mock/scenario';
import { agent, delivered, failed, NOW, waiting, World } from './people';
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
const crowd = [agent('person w1', waiting), agent('person w2', waiting), agent('person f', failed), agent('person d1', delivered()), agent('person d2', delivered()), agent('person d3', delivered()), agent('person q', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('person a'), agent('person b'), agent('person c')];

/** a table full of people who all have something to say */
const full = [agent('a0', waiting), agent('a1', failed), agent('a2', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('a3', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), ...[4, 5, 6, 7, 8].map((i) => agent(`a${i}`, delivered())), ...[0, 1, 2, 3, 4].map((i) => agent(`ac${i}`))];

function scene(always = true, people = crowd): { tags: Tags; orbit: Orbit; look: (dt: number, plan?: boolean, now?: boolean) => Put[]; world: World; host: TagsHost } {
  const world = new World(people);
  world.sim.settle();
  const orbit = new Orbit(PARK_MAP.bounds, outline);
  orbit.resize(1424, 861, 1);
  const { ctx, puts } = paper();
  const host: TagsHost = { sim: world.sim, orbit, widget: false, always, locale: 'en', hovered: null, selected: null, now: () => NOW, faceOf: () => null, hidden: () => false };
  const tags = new Tags(host, ctx);
  const look = (dt: number, plan = false, now = false): Put[] => {
    orbit.step(dt);
    tags.step(dt, 1, plan, now, now);
    puts.length = 0;
    tags.draw();
    return [...puts];
  };
  look(0, true, true);
  return { tags, orbit, look, world, host };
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

  it('leave every face free in the front view, and hang where they always did', () => {
    const people = buildCast({ now: NOW });
    const world = new World(people);
    world.sim.settle();
    // the canvas of a window of 1440 x 900, with words about as wide as they are there
    const orbit = new Orbit(PARK_MAP.bounds, outline);
    orbit.resize(1060, 812, 1);
    const own: Record<string, unknown> = { font: '', drawImage: () => undefined };
    own['measureText'] = (s: string) => ({ width: [...s].reduce((w, c) => w + (c > '\u2e80' ? 1 : 0.55), 0) * Number(/([\d.]+)px/.exec(String(own['font']))![1]) });
    const ctx = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => undefined), set: (o, k: string, v) => ((o[k] = v), true) }) as unknown as CanvasRenderingContext2D;
    const tags = new Tags({ sim: world.sim, orbit, widget: false, always: false, locale: 'zh-CN', hovered: null, selected: null, now: () => NOW, faceOf: () => null, hidden: () => false }, ctx);
    orbit.step(0);
    tags.step(0, 1, true, true, true);
    type Box = { x: number; y: number; w: number; h: number };
    type Said = { a: { id: string; kind: string; leaving: boolean }; name: string; say: boolean; brief: boolean; b: Box; p: Box };
    const { speak, list } = tags as unknown as { speak: Said[]; list: Said[] };
    const says = speak.filter((t) => t.say);
    // the middle of each bubble as it was in v0.1.0, px from the top of the park
    const before: Record<string, number> = { 阿蓝: 336, 布丁: 370, 枫叶: 271, Kiko: 307, 栗子: 369, 小米: 300, 小午: 295, Pixel: 324 };
    expect(says.map((t) => t.name).sort()).toEqual(Object.keys(before).sort());
    for (const t of says) {
      expect(t.brief, t.name).toBe(false);
      expect(Math.abs(t.b.y + t.b.h / 2 - before[t.name]!), t.name).toBeLessThan(10);
      for (const o of list) {
        if (o === t) continue;
        const face = { x: o.p.x, y: o.p.y, w: o.p.w, h: o.p.h * 0.5 };
        const [w, h] = [Math.min(t.b.x + t.b.w, face.x + face.w) - Math.max(t.b.x, face.x), Math.min(t.b.y + t.b.h, face.y + face.h) - Math.max(t.b.y, face.y)];
        // no more than its edge
        expect(w > 0 && h > 0 ? (w * h) / (face.w * face.h) : 0, `${t.name} over ${o.a.id}`).toBeLessThan(0.1);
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
