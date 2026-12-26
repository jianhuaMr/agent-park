import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signFace, SIGN, signTint } from '../../../../../src/renderer/src/engine/park/art/props';
import { boardEms } from '../../../../../src/renderer/src/engine/park/sim/zones';
import { Orbit, outlineOf } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { Tags, type TagsHost } from '../../../../../src/renderer/src/engine/park/view/tags';
import { fineness, tipOf } from '../../../../../src/renderer/src/engine/park/render/labels';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { HOVER_MS, LINGER_MS, NEWS_MS, WORD_MS } from '../../../../../src/renderer/src/engine/park/view/words';
import type { Sign } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { buildCast } from '../../../../../src/renderer/src/mock/scenario';
import { agent, delivered, failed, NOW, spread, waiting, World, type Patch } from './people';
import { residentId } from '../../../../../src/renderer/src/engine/sim/presence';

type Put = { key: string; x: number; y: number; alpha: number };
type Written = { text: string; x: number; y: number; alpha: number; px: number; high: number; narrow: number; holes: number };
/** a canvas that only writes down which stamp is put where, and what is written on it directly */
function paper(): { ctx: CanvasRenderingContext2D; puts: Put[]; texts: Written[] } {
  const puts: Put[] = [];
  const texts: Written[] = [];
  // what is written on a board is turned with it, and parts of it may be left out
  let on = [1, 0, 0, 1, 0, 0];
  let holes = 0;
  const own: Record<string, unknown> = {
    globalAlpha: 1,
    font: '',
    setTransform: (...m: number[]) => void (on = m),
    clip: () => void holes++,
    save: () => void (holes = 0),
    restore: () => void (holes = 0),
    measureText: (s: string) => {
      // over heads as before; on a board, where size counts, half as wide as high
      const px = Number(/([\d.]+)px/.exec(String(own['font']))?.[1] ?? 0);
      return { width: s.length * ([12, 12.5, 24, 25].includes(px) ? 7 : 0.5 * px) };
    },
    fillText: (text: string, x: number, y: number) => {
      const px = Number(/([\d.]+)px/.exec(String(own['font']))?.[1] ?? 0);
      texts.push({ text, x: x * on[0]! + on[4]!, y: y * on[3]! + on[5]!, alpha: own['globalAlpha'] as number, px, high: px * on[3]!, narrow: on[0]!, holes });
    },
    drawImage: (_: unknown, sx: number, sy: number, sw: number, sh: number, x: number, y: number) => puts.push({ key: `${sx},${sy},${sw},${sh}`, x, y, alpha: own['globalAlpha'] as number })
  };
  const ctx = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => ({ addColorStop: () => undefined })), set: (o, k: string, v) => ((o[k] = v), true) });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, puts, texts };
}
beforeEach(() => void vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => paper().ctx }) }));
afterEach(() => void vi.unstubAllGlobals());

const outline = outlineOf([sceneryMesh(PARK_MAP).verts, ...crownMeshes(PARK_MAP).map((c) => c.mesh.verts)]);
// (at all three tables, as before projects sat together: these are about words, not about seats)
const crowd = spread([agent('person w1', waiting), agent('person w2', waiting), agent('person f', failed), agent('person d1', delivered()), agent('person d2', delivered()), agent('person d3', delivered()), agent('person q', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('person a'), agent('person b'), agent('person c')]);

/** a table full of people who all have something to say */
const everybody = [agent('a0', waiting), agent('a1', failed), agent('a2', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), agent('a3', { status: 'waiting', waiting: { reason: 'unknown', certain: false } }), ...[4, 5, 6, 7, 8].map((i) => agent(`a${i}`, delivered())), ...[0, 1, 2, 3, 4].map((i) => agent(`ac${i}`))];
const full = spread(everybody);

/**
 * Some of them have just changed: each has a word about it over the head. (The clock of these tests
 * stands, so the words stay: what is asked here is where words hang, not for how long.)
 */
function stir(world: World, ids: readonly string[]): void {
  const to: Patch[] = [waiting, failed, delivered(), { status: 'working' }];
  ids.forEach((id, i) => world.now_(id, to[i % 4]!));
  world.sim.settle();
}
const STIRRED = ['person a', 'person b', 'person c', 'person d1'];
const STIRRED_FULL = ['ac0', 'ac1', 'ac2', 'a4'];

function scene(people = crowd, d = 1, stirred: readonly string[] = []): { tags: Tags; orbit: Orbit; look: (dt: number, plan?: boolean, now?: boolean) => Put[]; world: World; host: TagsHost; texts: Written[] } {
  const world = new World(people);
  world.sim.settle();
  const orbit = new Orbit(PARK_MAP.bounds, outline);
  orbit.resize(1424 * d, 861 * d, d);
  const { ctx, puts, texts } = paper();
  const host: TagsHost = { sim: world.sim, orbit, widget: false, locale: 'en', hovered: null, selected: null, now: () => world.now, hand: () => null, faceOf: () => null, hidden: () => false };
  const tags = new Tags(host, ctx);
  const look = (dt: number, plan = false, now = false): Put[] => {
    orbit.step(dt);
    tags.step(dt, d, plan, now, now);
    puts.length = texts.length = 0;
    tags.draw();
    return [...puts];
  };
  look(0, true, true);
  if (stirred.length) {
    stir(world, stirred);
    look(0, true, true);
  }
  return { tags, orbit, look, world, host, texts };
}

type Box = { x: number; y: number; w: number; h: number };
type Shown = { a: { id: string; kind: string; leaving: boolean }; name: string; level: string; say: boolean; brief: boolean; b: Box; m: Box; p: Box; talk: { at: number }; form: { at: number } };
/** the people the app shows by itself, on the canvas of a window of 1440 x 900, with words about as wide as they are there */
function shown(yaw = 0, stirred: readonly string[] = []): { orbit: Orbit; look: () => void; speak: Shown[]; list: Shown[]; world: World; host: TagsHost; tags: Tags } {
  const world = new World(buildCast({ now: NOW }));
  world.sim.settle();
  const orbit = new Orbit(PARK_MAP.bounds, outline);
  orbit.resize(1060, 812, 1);
  const own: Record<string, unknown> = { font: '', drawImage: () => undefined };
  own['measureText'] = (s: string) => ({ width: [...s].reduce((w, c) => w + (c > '\u2e80' ? 1 : 0.55), 0) * Number(/([\d.]+)px/.exec(String(own['font']))![1]) });
  const ctx = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => undefined), set: (o, k: string, v) => ((o[k] = v), true) }) as unknown as CanvasRenderingContext2D;
  const host: TagsHost = { sim: world.sim, orbit, widget: false, locale: 'zh-CN', hovered: null, selected: null, now: () => world.now, hand: () => null, faceOf: () => null, hidden: () => false };
  const tags = new Tags(host, ctx);
  orbit.calm = true;
  orbit.turnBy(yaw);
  orbit.calm = false;
  orbit.step(0);
  tags.step(0, 1, true, true, true);
  if (stirred.length) {
    stir(world, stirred);
    orbit.step(0);
    tags.step(0, 1, true, true, true);
  }
  const look = (): void => {
    orbit.step(1 / 60);
    tags.step(1 / 60, 1, false, false);
  };
  const { speak, list } = tags as unknown as { speak: Shown[]; list: Shown[] };
  return { orbit, look, speak, list, world, host, tags };
}

describe('names and bubbles', () => {
  it('are painted anew when the graphics card has lost them', () => {
    const { tags, look } = scene(crowd, 1, STIRRED);
    const { stamps } = tags as unknown as { stamps: { wiped: number } };
    const [was, puts] = [stamps.wiped, look(1 / 60).length];
    expect(look(1 / 60).length).toBe(puts);
    expect(stamps.wiped).toBe(was);
    tags.repaint();
    expect(look(1 / 60).length).toBe(puts);
    expect(stamps.wiped).toBe(was + 1);
  });
  it('go with their people through a turn: no trembling, no leaps, no blinking', () => {
    const { orbit, look } = scene(crowd, 1, STIRRED);
    orbit.grab();
    const seen: Map<string, Put>[] = [];
    // two thirds of a turn, 70 degrees a second
    for (let i = 0; i < 60 * 3.5; i++) {
      orbit.drag(-(70 / 180) * (1424 / 60), 0, 1424);
      // the small signs look the same for several people: only what bears a name can be told apart
      seen.push(new Map(look(1 / 60).filter((p) => Number(p.key.split(',')[2]) > 24).map((p) => [p.key, p])));
    }
    const keys = new Set(seen.flatMap((m) => [...m.keys()]));
    // every word about a change was seen
    expect(keys.size).toBeGreaterThanOrEqual(STIRRED.length);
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
        const { orbit, tags, look } = scene(crowd, 1, STIRRED);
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

  it('are not there in the front view: a mark for each state that has one, my name, and nothing else', () => {
    const { speak, list } = shown();
    const says = speak.filter((t) => t.say);
    expect(says.map((t) => `${t.a.id} ${t.level}`).sort().join()).toEqual(['codex:sess-maple maybeWaiting', 'sess-blue waiting', 'sess-kiko maybeWaiting', 'sess-pudding error'].join());
    for (const t of says) expect([t.brief, t.form.at, t.name, (t as unknown as { text: string }).text], t.a.id).toEqual([true, 1, '', '']);
    expect((list as unknown as { a: { kind: string }; named: boolean }[]).filter((t) => t.named).map((t) => t.a.kind)).toEqual(['me']);
  });

  it('come under the pointer with a name and one line, whoever it is on: hardly ever over a face', () => {
    const share = (b: Box, q: Box): number => {
      const [w, h] = [Math.min(b.x + b.w, q.x + q.w) - Math.max(b.x, q.x), Math.min(b.y + b.h, q.y + q.h) - Math.max(b.y, q.y)];
      return w > 0 && h > 0 ? (w * h) / (q.w * q.h) : 0;
    };
    let [asked, hidden, coats] = [0, 0, 0];
    for (const yaw of [0, 0.6, 1.2, 1.8, 2.4, 3, 3.6, 4.2, 4.8, 5.4]) {
      const { speak, list, world, host, tags, orbit } = shown(yaw);
      const people = list.filter((t) => t.a.kind !== 'me');
      expect(people.length).toBeGreaterThan(8);
      const marks = speak.filter((t) => t.say && t.brief) as unknown as (Shown & { m: Box })[];
      const chin = 0.6 * orbit.view.scale;
      for (const t of people) {
        host.hovered = t.a.id as never;
        orbit.step(0);
        tags.step(0, 1, true, true, true);
        world.now += 200;
        tags.step(0, 1, true, true, true);
        const at = `${t.name} from ${yaw}`;
        expect(speak.filter((q) => q.say && !q.brief), at).toEqual([t]);
        expect(t.name, at).toBe(world.a(t.a.id).snap.displayName);
        // over its own head, and the tail reaches it; or below its own face, where there is no room for that
        if (t.b.y > t.p.y) {
          coats++;
          expect(t.b.y, at).toBeGreaterThanOrEqual(t.p.y + chin);
          expect(t.b.y, at).toBeLessThan(t.p.y + t.p.h);
        } else {
          expect(t.b.y + t.b.h, at).toBeLessThanOrEqual(t.p.y);
          expect(t.p.y - t.b.y - t.b.h, at).toBeLessThan(75);
          for (const o of marks) if (o !== t) expect(share(t.b, o.m), `${at} over the mark of ${o.a.id}`).toBe(0);
        }
        for (const o of marks) if (o !== t && o.level === 'waiting') expect(share(t.b, o.m), `${at} over who waits`).toBe(0);
        asked++;
        const over = list.some((o) => o !== t && share(t.b, { x: o.p.x + o.p.w * 0.14, y: o.p.y, w: o.p.w * 0.72, h: chin }) > 0.15);
        if (over) hidden++;
        // from the front nobody's face is behind the name of somebody else
        if (yaw === 0) expect(over, at).toBe(false);
      }
    }
    // where five heads are in one line there is no better place: three times in 120
    expect(hidden, `${hidden} of ${asked}`).toBeLessThanOrEqual(asked * 0.03);
    // the place below the face is for the few
    expect(coats).toBeLessThan(asked * 0.25);
  });

  it('of whoever waits now stay over them when the island is pulled from where it stood, as words or as their mark', () => {
    const seen = (t: Shown): number => t.talk.at * (1 - t.form.at);
    // from the front, and from two sides where the tail ends near somebody else already at rest
    for (const from of [0, 30, 60])
      for (const v of [1.5, 3, 6, 7.7, 10, 14])
        for (const dir of [-1, 1]) {
          // one who worked waits now: the word about it is over the head
          const { orbit, look, speak } = shown((from * Math.PI) / 180, ['sess-mochi', 'sess-orange', 'sess-mi']);
          const says = speak.filter((t) => t.say && !t.brief);
          const t = says.find((q) => q.level === 'waiting')!;
          const at = `from ${from}, ${v} px to the ${dir < 0 ? 'left' : 'right'}`;
          const stood = orbit.view.cam.yaw;
          let up = t.p.y - t.b.y - t.b.h;
          let read = seen(t);
          orbit.grab();
          for (let i = 1; i <= 45 && Math.abs(orbit.view.cam.yaw - stood) < (22 * Math.PI) / 180; i++) {
            orbit.drag(dir * v, 0, 1440);
            look();
            // it is never silent: where the marks of the others leave no room for the word, its own mark is there
            expect(t.talk.at, `${at}, ${i}`).toBeGreaterThan(0.95);
            // from where it hung high it only comes down, softly
            const now = t.p.y - t.b.y - t.b.h;
            // (a step while only its mark is there is one that nobody sees)
            if (Math.min(read, seen(t)) > 0.3) {
              expect(now, `${at}, ${i}`).toBeLessThan(Math.max(75, up + 0.5));
              expect(Math.abs(now - up), `${at}, ${i}`).toBeLessThan(7);
            }
            up = now;
            read = seen(t);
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
    type Said = { a: { id: string }; say: boolean; brief: boolean; level: string; b: Box; m: Box };
    type Box = { x: number; y: number; w: number; h: number };
    const over = (p: Box, q: Box): boolean => Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 3 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 3;
    let [signs, lost, looks, cut] = [0, 0, 0, 0];
    for (const pitch of [14, 34, 68]) {
      const { orbit, tags, look } = scene(full, 1, STIRRED_FULL);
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
          // the word about a change has found no room among the marks of the others: it is a mark itself, or nothing
          if (t.brief && STIRRED_FULL.includes(t.a.id)) cut++;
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
    expect(cut / looks).toBeLessThan(0.1);
  });

  it('say it all again once the island stands, wherever there is room', () => {
    const { orbit, tags, look } = scene(crowd, 1, STIRRED);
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
    const { look, tags, world, orbit } = scene(full, 1, STIRRED_FULL);
    orbit.calm = true;
    type Said = { a: { id: string; y: number }; say: boolean; brief: boolean; high: number; up: { at: number }; b: { y: number } };
    const { speak } = tags as unknown as { speak: Said[] };
    for (let k = 0; k < 12; k++) {
      orbit.turnBy(Math.PI / 6);
      for (let i = 0; i < 90; i++) look(1 / 60, i === 12);
      const says = speak.filter((t) => t.say && !t.brief).map((t) => ({ t, y: t.b.y }));
      expect(says[0]!.t.a.id).toBe('ac0');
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
      const { orbit, tags, look } = scene(full, 1, STIRRED_FULL);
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
    const { orbit, tags, look } = scene(crowd, 1, STIRRED);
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
    const { orbit, look, tags, world } = scene(crowd, 1, STIRRED);
    const a = world.sim.actors.get('person a')!;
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
    const { orbit, tags, look, world } = scene(many);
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
    const { look, world } = scene(crowd, 1, STIRRED);
    for (let i = 0; i < 90; i++) look(1 / 60);
    const first = look(1 / 60);
    for (const p of first) expect([p.x % 1, p.y % 1, p.alpha]).toEqual([0, 0, 1]);
    for (let i = 0; i < 60; i++) {
      for (const a of world.sim.actors.values()) a.y += Math.sin(i / 9) * 2e-4;
      expect(look(1 / 60)).toEqual(first);
    }
  });

  it('stay with somebody who goes on under another id: the word about it is theirs, and nothing begins anew', () => {
    type Said = { a: { id: string }; named: boolean; word: string; say: boolean; brief: boolean; talk: { at: number } };
    const { look, tags, world } = scene([agent('x', { staffId: 'p-x' })]);
    world.come(['bo']);
    for (let i = 0; i < 90; i++) look(1 / 60, i % 20 === 0);
    const { list } = tags as unknown as { list: Said[] };
    const a = world.a(residentId('bo'));
    const t = list.find((q) => q.a === a)!;
    // somebody without a session has nothing over the head
    expect([t.named, t.say]).toEqual([false, false]);
    // their session begins, and at once it needs me
    world.set([agent('x', { staffId: 'p-x' }), agent('s1', { ...waiting, staffId: 'bo' })]);
    expect(world.a('s1')).toBe(a);
    for (let i = 0; i < 90; i++) {
      look(1 / 60, i % 20 === 0);
      expect(list.filter((q) => q.a === a)).toEqual([t]);
      expect(list.length).toBe(world.sim.actors.size);
    }
    // it is the same person, so this is a change: there is a word about it
    expect([t.say, t.talk.at, t.word, t.brief]).toEqual([true, 1, 'needs approval', false]);
    // two sessions change their people: the words go to the other person, they do not fly over with the id
    world.set([agent('x', { staffId: 'p-x' }), agent('s1', { ...waiting, staffId: 'p-x' }), agent('s2', { staffId: 'bo' })]);
    look(1 / 60);
    expect(list.find((q) => q.a === a)).toBe(t);
    expect(new Set(list.map((q) => q.a)).size).toBe(list.length);
  });

  it('are not written over somebody outside the gate, nor over who walks out because they were here already', () => {
    type Said = { a: { id: string; leaving: boolean }; named: boolean; say: boolean };
    const x = agent('x', { staffId: 'p-x' });
    const { look, tags, world } = scene([x]);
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
    // nobody has a name over the head but me
    expect(list.filter((t) => t.named).map((t) => t.a.id)).toEqual([world.me.id]);
  });

  it('are written for the way once they are on it, and come to rest on whole pixels, on every display', () => {
    for (const d of [1, 1.25, 1.5, 1.75, 2]) {
      const { orbit, look, tags } = scene(crowd, d, STIRRED);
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
          // (the mark of somebody else may hang right there: only what is as wide as these words is them)
          const wide = (p: Put): number => Number(p.key.split(',')[2]);
          const mine = puts.filter((p) => Math.abs(p.x - t.at[1]!.x) < 9 * d && Math.abs(p.y - t.at[1]!.y) < 9 * d && (wide(p) === t.stamp.sw || wide(p) === t.fine[1]?.sw));
          glide++;
          // only the fine one, wherever it is just now
          if (mine.length === 1 && wide(mine[0]!) === (finer ? t.fine[1]! : t.stamp).sw && mine[0]!.alpha === 1) soft++;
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
    // one project, close together on both sides of the long table: spread over three tables nobody's words are in the way
    const { orbit, look, tags } = scene(everybody, 1, ['a8', 'a4', 'a5', 'a6', 'a7']);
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

  it('the widget: a guess keeps its mark when others have the words, and never looks like a rest', () => {
    const guess: Patch = { status: 'waiting', waiting: { reason: 'permission', certain: false } };
    const { tags, look, host } = scene([agent('w', waiting), agent('d', delivered()), agent('m1', guess), agent('m2', guess), agent('i', { status: 'idle' })]);
    (host as { widget: boolean }).widget = true;
    look(0, true, true);
    const over = (tags as unknown as { list: { a: { id: string }; say: boolean; brief: boolean }[] }).list.filter((t) => t.say).map((t) => `${t.a.id}${t.brief ? ' mark' : ''}`);
    expect(over.sort()).toEqual(['d', 'm1 mark', 'm2 mark', 'w']);
  });

  it('are at once in their place when nothing is to move', () => {
    const { orbit, look, tags } = scene(crowd, 1, STIRRED);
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

type Over = { a: { id: string; kind: string }; say: boolean; brief: boolean; named: boolean; name: string; text: string; word: string; level: string; talk: { at: number; goal: number }; form: { at: number } };
const over = (tags: Tags): Over[] => (tags as unknown as { list: Over[] }).list;
const of = (tags: Tags, id: string): Over => over(tags).find((t) => t.a.id === id)!;
/** pictures until nothing is on its way any more; how many */
function rest(tags: Tags, orbit: Orbit): number {
  let n = 0;
  orbit.step(0);
  while (tags.step(1 / 60, 1, n === 0, false)) if (n++ > 200) break;
  return n;
}

describe('over a head in the park (v0.1.2, B)', () => {
  it('is a mark for whoever waits, may wait, failed or cannot be told; nothing for the others; and my name', () => {
    const { tags } = scene([...crowd, agent('person u', { unconfirmedSince: NOW })]);
    const says = over(tags).filter((t) => t.say);
    expect(says.map((t) => `${t.a.id} ${t.level}`).sort()).toEqual(['person f error', 'person q maybeWaiting', 'person u unconfirmed', 'person w1 waiting', 'person w2 waiting']);
    // a mark and no word: what was so when the park opened is no news
    for (const t of says) expect([t.brief, t.form.at, t.talk.at, t.name, t.text, t.word], t.a.id).toEqual([true, 1, 1, '', '', '']);
    expect(over(tags).filter((t) => t.named).map((t) => t.a.kind)).toEqual(['me']);
    expect(tags.next).toBe(Infinity);
  });

  it('is a short word for three seconds when the state changes, and then the mark again, or nothing', () => {
    const { tags, look, world, orbit } = scene();
    world.now_('person a', failed);
    world.now_('person c', delivered(world.now));
    look(1 / 60, true);
    const [a, c] = [of(tags, 'person a'), of(tags, 'person c')];
    expect([a.say, a.brief, a.name, a.text]).toEqual([true, false, '', 'Error']);
    expect([c.say, c.brief, c.name, c.text]).toEqual([true, false, '', 'Delivered']);
    expect(tags.next).toBe(world.now + WORD_MS);
    // nothing is on its way meanwhile: no picture is asked for until the time has come
    expect(rest(tags, orbit)).toBeLessThan(40);
    world.now += WORD_MS - 1;
    look(1 / 60, true);
    expect([a.brief, a.text, c.say, c.talk.goal]).toEqual([false, 'Error', true, 1]);
    world.now += 1;
    look(1 / 60, true);
    expect(tags.next).toBe(Infinity);
    expect(rest(tags, orbit)).toBeLessThan(40);
    // a failure keeps its mark, a delivery has none
    expect([a.say, a.brief, a.form.at, a.text]).toEqual([true, true, 1, '']);
    expect([c.say, c.talk.at]).toEqual([false, 0]);
    // the same state once more is no change
    world.now_('person a', failed);
    look(1 / 60, true);
    expect([a.brief, a.word]).toEqual([true, '']);
  });

  it('is a word for the four that matter most when more change at once: waits, failed, delivered, then the rest', () => {
    const people = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => agent(id));
    const { tags, look, world } = scene(people);
    world.now_('p0', { status: 'idle' });
    world.now_('p1', delivered(world.now));
    world.now_('p2', { status: 'resting' });
    world.now_('p3', waiting);
    world.now_('p4', failed);
    world.now_('p5', waiting);
    look(1 / 60, true);
    expect(over(tags).filter((t) => t.word).map((t) => `${t.a.id} ${t.word}`).sort()).toEqual(['p1 Delivered', 'p3 needs approval', 'p4 Error', 'p5 needs approval']);
    // whoever was left out still has their mark, if the state has one
    expect(over(tags).filter((t) => t.say && t.brief).map((t) => t.a.id)).toEqual([]);
    expect(over(tags).filter((t) => t.say).length).toBe(4);
    // one more, a moment later, and more important than one of them: that one gives way
    world.now += 500;
    world.now_('p6', waiting);
    look(1 / 60, true);
    expect(over(tags).filter((t) => t.word).map((t) => t.a.id).sort()).toEqual(['p3', 'p4', 'p5', 'p6']);
  });

  it('is no word about what the records say of earlier: after the start they are read bit by bit', () => {
    const { tags, look, world } = scene();
    const read = (id: string, patch: Patch, ago: number): Over => {
      world.now_(id, { ...patch, statusSince: world.now - ago });
      look(1 / 60, true);
      return of(tags, id);
    };
    // failed an hour ago, and it is only read now: the mark, and nothing new
    const a = read('person a', failed, 3_600_000);
    expect([a.say, a.brief, a.word, a.level]).toEqual([true, true, '', 'error']);
    // finished yesterday, by the time of the delivery and not of the status
    expect(read('person b', delivered(world.now - 86_400_000), 0).say).toBe(false);
    expect(tags.next).toBe(Infinity);
    // a moment ago, told a little late: news
    expect(read('person c', failed, NEWS_MS / 2).word).toBe('Error');
    expect(read('person b', delivered(world.now - 1000), 1000).word).toBe('');
    // (they were finished before as well; now they begin again)
    expect(read('person b', { status: 'working' }, 500).word).toBe('Started');
  });

  it('is a name and one line 150 ms after the pointer came to rest on somebody, and until 0.3 s after it left', () => {
    const { tags, look, world, host, orbit } = scene();
    const t = of(tags, 'person a');
    host.hovered = 'person a';
    look(1 / 60, true);
    expect([t.say, tags.next]).toEqual([false, world.now + HOVER_MS]);
    world.now += HOVER_MS - 1;
    look(1 / 60, true);
    expect(t.say).toBe(false);
    world.now += 1;
    look(1 / 60, true);
    expect([t.say, t.brief, t.name, t.text, tags.next]).toEqual([true, false, 'person a', 'Editing', Infinity]);
    expect(rest(tags, orbit)).toBeLessThan(40);
    expect(t.talk.at).toBe(1);
    // gone for a moment and back: it stays
    host.hovered = null;
    look(1 / 60, true);
    expect([t.talk.goal, tags.next]).toEqual([1, world.now + LINGER_MS]);
    world.now += LINGER_MS - 1;
    host.hovered = 'person a';
    look(1 / 60, true);
    expect([t.talk.goal, tags.next]).toEqual([1, Infinity]);
    host.hovered = null;
    look(1 / 60, true);
    world.now += LINGER_MS;
    look(1 / 60, true);
    expect([t.talk.goal, tags.next]).toEqual([0, Infinity]);
    expect(rest(tags, orbit)).toBeLessThan(40);
    expect(t.say).toBe(false);
  });

  it('is the mark again when the pointer has left somebody who has one, and only the name of somebody without a session', () => {
    const { tags, look, world, host } = scene(crowd);
    world.come(['bo']);
    world.run(8);
    world.sim.settle();
    look(1 / 60, true, true);
    const point = (id: string | null): void => {
      host.hovered = id as never;
      look(1 / 60, true);
      world.now += Math.max(HOVER_MS, LINGER_MS);
      look(1 / 60, true, true);
    };
    const w = of(tags, 'person w1');
    point('person w1');
    expect([w.brief, w.form.at, w.name, w.text]).toEqual([false, 0, 'person w1', 'needs approval']);
    const bo = of(tags, residentId('bo'));
    point(residentId('bo'));
    expect([w.say, w.brief, w.form.at, w.name]).toEqual([true, true, 1, '']);
    expect([bo.say, bo.brief, bo.text]).toEqual([true, false, '']);
    expect(bo.name).toBe(world.a(residentId('bo')).snap.displayName);
    point(null);
    expect(bo.say).toBe(false);
    // whoever is selected has a card on the page that says it all
    host.selected = 'person a';
    point('person a');
    expect(of(tags, 'person a').say).toBe(false);
    host.selected = null;
    point('person a');
    expect(of(tags, 'person a').say).toBe(true);
    host.selected = 'person a';
    look(1 / 60, true, true);
    expect(of(tags, 'person a').say).toBe(false);
  });

  it('is found by the pointer where the mark was while the name is there: whoever is found is not lost by it', () => {
    const { tags, look, world, host } = scene();
    const w = of(tags, 'person w1') as unknown as { m: { x: number; y: number; w: number; h: number } };
    const [x, y] = [w.m.x + w.m.w / 2, w.m.y + w.m.h - 1];
    expect(tags.at(x, y)).toMatchObject({ id: 'person w1', bubble: true });
    host.hovered = 'person w1';
    look(1 / 60, true);
    world.now += HOVER_MS;
    for (let i = 0; i < 30; i++) look(1 / 60, i === 0);
    expect(of(tags, 'person w1').brief).toBe(false);
    expect(tags.at(x, y)).toMatchObject({ id: 'person w1', bubble: true });
  });

  it('is what it always was on the small island: a name and what it is, at once', () => {
    const world = new World([agent('w', waiting), agent('x')], false, [], 1, WIDGET_MAP);
    world.sim.settle();
    const orbit = new Orbit(WIDGET_MAP.bounds, outline, true);
    orbit.resize(260, 200, 1);
    const { ctx } = paper();
    const host: TagsHost = { sim: world.sim, orbit, widget: true, locale: 'en', hovered: null, selected: null, now: () => world.now, hand: () => null, faceOf: () => null, hidden: () => false };
    const tags = new Tags(host, ctx);
    orbit.step(0);
    tags.step(0, 1, true, true, true);
    const w = of(tags, 'w');
    expect([w.say, w.name, w.text]).toEqual([true, 'w', 'needs approval']);
    expect(of(tags, 'x').say).toBe(false);
    world.now_('x', failed);
    host.hovered = 'x';
    orbit.step(0);
    tags.step(1 / 60, 1, true, false);
    expect([of(tags, 'x').say, of(tags, 'x').name, of(tags, 'x').word, tags.next]).toEqual([true, 'x', '', Infinity]);
  });
});

describe('the name of a project on its board (v0.1.2, D1)', () => {
  const board = (world: World, ...signs: Sign[]): void => void (world.sim.signs = (out) => void out.push(...signs));
  /** a board in the open, as wide as its name */
  const open = (text: string, x = 4, z = -3): Sign => ({ x, y: 0.9, z, text, tint: signTint(boardEms(text), true), fade: 0 });

  it('is written where the board is, as large and as slanted as its face is on the picture', () => {
    const { look, world, orbit, texts } = scene([agent('x')]);
    board(world, open('agent-park'), open('一二三四五六七八', -2, 5));
    look(0, true, true);
    expect(texts.map((t) => t.text)).toEqual(['agent-park', '一二三四五六七八']);
    const [x, y] = orbit.toScreen(4, 0.9, -3);
    expect([texts[0]!.x, texts[0]!.y, texts[0]!.alpha]).toEqual([x, y, 1]);
    const flat = (): number => Math.cos(orbit.view.cam.pitch - SIGN.lean);
    expect(texts[0]!.px).toBeCloseTo(SIGN.ink * orbit.view.scale, 5);
    expect(texts[0]!.high).toBeCloseTo(texts[0]!.px * flat(), 5);
    // it is read in the main view of the usual window: 9 px high
    expect(texts[0]!.high).toBeGreaterThan(9);
    expect(texts[0]!.high).toBeLessThan(SIGN.h * flat() * orbit.view.scale);
    // nearer, the letters are larger with it
    orbit.calm = true;
    orbit.fly({ scale: 6 });
    look(0, true, true);
    expect(texts[0]!.px).toBeCloseTo(SIGN.ink * orbit.view.scale, 5);
    expect(texts[0]!.px).toBeGreaterThan(16);
    // from high above the face is seen from its edge, and so are the letters
    orbit.fly({ pitch: 1.15 });
    look(0, true, true);
    expect(texts[0]!.high / texts[0]!.px).toBeCloseTo(flat(), 5);
    expect(texts[0]!.high / texts[0]!.px).toBeLessThan(0.75);
  });

  it('stays on its board, also when its letters are wider than was thought', () => {
    const { look, world, orbit, texts } = scene([agent('x')]);
    // (the paper of these tests makes every letter half its height wide)
    const room = signFace(2).room * orbit.view.scale;
    for (const n of [4, 7, 8, 9, 20]) {
      board(world, { ...open('w'.repeat(n)), tint: 2 });
      look(0, true, true);
      const t = texts[0]!;
      expect(t.text.length * 0.5 * t.px * t.narrow, `${n}`).toBeLessThanOrEqual(room + 1e-9);
      // hardly smaller, and cut where that is not enough
      expect(t.narrow).toBeGreaterThanOrEqual(0.92);
      if (n * 0.5 * t.px <= room) expect([t.text.length, t.narrow]).toEqual([n, 1]);
      else if (t.text.length < n) expect(t.text).toMatch(/^w+…$/);
    }
  });

  it('is left out where nobody could read it: there is only the board', () => {
    const { look, world, orbit, texts } = scene([agent('x')]);
    board(world, open('agent-park'));
    orbit.resize(960, 640, 1);
    look(0, true, true);
    expect(texts).toEqual([]);
    // on a display with finer pixels the same letters are as small for the eye, with twice as many of them
    const fine = scene([agent('x')], 2);
    board(fine.world, open('agent-park'));
    fine.orbit.resize(960 * 2, 640 * 2, 2);
    fine.look(0, true, true);
    expect(SIGN.ink * fine.orbit.view.scale).toBeGreaterThan(8);
    expect(fine.texts).toEqual([]);
    fine.orbit.resize(1424 * 2, 861 * 2, 2);
    fine.look(0, true, true);
    expect(fine.texts.map((t) => [t.text, t.alpha])).toEqual([['agent-park', 1]]);
    // … also beside a pinned panel: there they are smaller, but not half gone
    orbit.resize(1064, 861, 1);
    look(0, true, true);
    expect(texts.map((t) => [t.text, t.alpha])).toEqual([['agent-park', 1]]);
    // as far away as it goes: no letters in the usual window either
    orbit.resize(1424, 861, 1);
    orbit.calm = true;
    orbit.fly({ scale: 0.1 });
    look(0, true, true);
    expect(texts).toEqual([]);
  });

  it('comes and goes with its board, and is not written for the photo, nor on the small island', () => {
    const { look, world, host, texts } = scene([agent('x')]);
    board(world, { ...open('agent-park'), fade: 0.6 });
    look(0, true, true);
    expect(texts[0]!.alpha).toBeCloseTo(0.4);
    board(world, { ...open('agent-park'), fade: 1 });
    look(0, true, true);
    expect(texts).toEqual([]);
    board(world, open('agent-park'));
    look(0, true, true);
    expect(texts.length).toBe(1);
    (host as { posing?: boolean }).posing = true;
    look(0, true, true);
    expect(texts).toEqual([]);
    (host as { posing?: boolean }).posing = false;
    (host as { widget: boolean }).widget = true;
    look(0, true, true);
    expect(texts).toEqual([]);
  });

  it('is behind whoever stands before the board, and before whoever stands behind it', () => {
    const { look, world, orbit, texts } = scene([agent('x')]);
    const a = world.a('x');
    const { f } = orbit.view.cam;
    const at = (k: number, text = 'a'): Sign => ({ ...open(text, a.x + f[0]! * k, a.z + f[2]! * k), y: 0.55 });
    // a short one behind their back: nothing of it is left to read
    board(world, at(0.5));
    look(0, true, true);
    expect(texts).toEqual([]);
    board(world, at(-0.5));
    look(0, true, true);
    expect(texts.map((t) => [t.text, t.alpha, t.holes])).toEqual([['a', 1, 0]]);
    // only its end is behind somebody: the rest is read, cut where they are as the board is
    const [r0, r2] = [orbit.view.cam.r[0]!, orbit.view.cam.r[2]!];
    const wide = at(0.5, 'agent-park');
    board(world, { ...wide, x: wide.x + r0 * 0.7, z: wide.z + r2 * 0.7 });
    look(0, true, true);
    expect(texts.length).toBe(1);
    expect(texts[0]!.alpha).toBe(1);
    expect(texts[0]!.holes).toBeGreaterThan(0);
  });

  it('goes with what of its board is behind a tree, softly', () => {
    const { look, world, orbit, texts, host } = scene([agent('x')]);
    const { r } = orbit.view.cam;
    const s = open('agent-park');
    // a trunk whose edge is `edge` m to the right of the middle
    const upTo = (edge: number): number => {
      (host as { behind?: TagsHost['behind'] }).behind = (x, _, z) => (x - s.x) * r[0]! + (z - s.z) * r[2]! < edge;
      // (another place, as good as the same: a board that stands is not looked at again)
      board(world, { ...s, x: s.x + edge * 1e-9 });
      look(0, true, true);
      return texts[0]?.alpha ?? 0;
    };
    const { room } = signFace(s.tint);
    const way = Array.from({ length: 21 }, (_, i) => upTo((i / 20 - 0.5) * room));
    expect(way[0]).toBe(1);
    expect(way[10]).toBe(0);
    expect(way.at(-1)).toBe(0);
    for (let i = 1; i < way.length; i++) expect(way[i]! <= way[i - 1]!).toBe(true);
    expect(way.some((k) => k > 0.1 && k < 0.9)).toBe(true);
  });
});
