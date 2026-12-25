import { describe, expect, it } from 'vitest';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { cameraOf, cross, dot, ELEV, FRONT, fromPicture, onGround, SUN, toPicture, VF, VR, VU } from '../../../../../src/renderer/src/engine/park/render/math';
import { weld } from '../../../../../src/renderer/src/engine/park/render/weld';
import { headBox } from '../../../../../src/renderer/src/engine/park/view/heads';
import { Orbit, outlineOf, PITCH_MAX, PITCH_MIN, UNIT } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { HALF_TURN, TURN } from '../../../../../src/renderer/src/engine/park/view/feel';
import { blobOf, covers, HOLES, Veils } from '../../../../../src/renderer/src/engine/park/view/veil';
import { PHOTO_MAX } from '../../../../../src/renderer/src/engine/park/sim/photo';
import { PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';

const same = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9): void => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]!).toBeCloseTo(b[i]!, digits);
};
const YAWS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);
const PITCHES = [14, 20, 27, 34, 45, 57, 68].map((d) => (d * Math.PI) / 180);

const still = sceneryMesh(PARK_MAP);
const crowns = crownMeshes(PARK_MAP).map((c) => c.mesh);
const outline = outlineOf([still.verts, ...crowns.map((c) => c.verts)]);
const orbit = (w = 1424, h = 861, dpr = 1): Orbit => {
  const o = new Orbit(PARK_MAP.bounds, outline);
  o.resize(w, h, dpr);
  return o;
};
/** pictures (60 a second) until it stands */
const rest = (o: Orbit, most = 600): number => {
  let n = 0;
  while (o.busy && n++ < most) o.step(1 / 60);
  return n;
};
const DEG = Math.PI / 180;

describe('the camera', () => {
  it('is the old fixed view at the front', () => {
    same(FRONT.r, VR);
    same(FRONT.u, VU);
    same(FRONT.f, VF);
    same(FRONT.sun, SUN);
  });

  it('is a right-angled frame everywhere, with the light always from the same side of the picture', () => {
    const light = [dot(SUN, VR), SUN[1]];
    for (const yaw of YAWS)
      for (const pitch of PITCHES) {
        const c = cameraOf(yaw, pitch);
        same(cross(c.r, c.u), [-c.f[0], -c.f[1], -c.f[2]]);
        for (const v of [c.r, c.u, c.f, c.sun]) expect(Math.hypot(...v)).toBeCloseTo(1, 9);
        same([dot(c.sun, c.r), c.sun[1]], light);
      }
  });

  it('finds the ground under a point of the picture', () => {
    same(onGround(FRONT, 1.3, -2.4), fromPicture(1.3, -2.4));
    for (const yaw of YAWS)
      for (const pitch of PITCHES) {
        const c = cameraOf(yaw, pitch);
        const [x, z] = [3.7, -5.1];
        same(onGround(c, dot([x, 0, z], c.r), dot([x, 0, z], c.u)), [x, z], 7);
      }
  });
});

describe('the orbit', () => {
  it('shows the front exactly where it always was', () => {
    const [l, b, r, t] = PARK_MAP.bounds;
    const o = orbit();
    expect(o.view.scale).toBeCloseTo(Math.min(1424 / (r - l), 861 / (t - b)), 9);
    same([o.view.x, o.view.y], [(l + r) / 2, (b + t) / 2]);
    expect(o.view.cam).toBe(FRONT);
    const [px, py] = toPicture(2, 1, -3);
    same(o.toScreen(2, 1, -3), [712 + (px - o.view.x) * o.view.scale, 430.5 - (py - o.view.y) * o.view.scale], 7);
  });

  it('has the whole island in the window from every side, and never jumps in size', () => {
    for (const [w, h] of [[1424, 861], [700, 900], [1900, 600]] as const) {
      const o = orbit(w, h);
      // the island's own corners: rim, crowns, underside
      const pts: [number, number, number][] = [];
      for (const v of [still.verts, ...crowns.map((c) => c.verts)]) for (let i = 0; i < v.length; i += 16 * 37) pts.push([v[i]!, v[i + 1]!, v[i + 2]!]);
      for (const pitch of PITCHES)
        for (const yaw of YAWS) {
          // near the front the view is the old one, which lets the underside hang out of the picture
          if (Math.hypot(Math.min(yaw, Math.PI * 2 - yaw), pitch - ELEV) < 0.5) continue;
          o.pose = { ...o.pose, yaw, pitch };
          const out = pts.filter((p) => {
            const [x, y] = o.toScreen(...p);
            return !(x > -1 && x < w + 1 && y > -1 && y < h + 1);
          });
          expect(out, `${yaw} ${pitch}`).toEqual([]);
        }
      let last = NaN;
      for (let i = 0; i <= 720; i++) {
        o.pose = { ...o.pose, yaw: (i * Math.PI) / 360, pitch: ELEV };
        if (!i) last = o.view.scale;
        expect(Math.abs(o.view.scale / last - 1)).toBeLessThan(0.02);
        last = o.view.scale;
      }
    }
  });

  it('keeps the place under the pointer while zooming, and under the hand while moving aside', () => {
    const o = orbit();
    o.pose = { ...o.pose, yaw: 1.1, scale: 5 };
    const [sx, sy] = [800, 380];
    const p = o.ground(sx, sy);
    o.zoomBy(1.4, sx - 712, 430.5 - sy);
    // all the way there, not only at the end
    for (let i = 0; i < 40; i++) {
      o.step(1 / 60);
      same(o.toScreen(p[0], 0, p[1]), [sx, sy], 5);
    }
    expect(o.scale).toBeCloseTo(7, 6);
    o.pan(30, -12, sx + 30 - 712, 430.5 - sy + 12);
    same(o.toScreen(p[0], 0, p[1]), [sx + 30, sy - 12], 5);
  });

  it('keeps the place under a hand that moves aside while the size is still on its way, and after that hand is off', () => {
    for (const dpr of [1, 2])
      for (const [how, by, frames] of [['chosen', 11, 12], ['chosen', 6, 12], ['chosen', 11, 120], ['wheel', 1.3, 3]] as const) {
        const o = orbit(1424 * dpr, 861 * dpr, dpr);
        o.pose = { ...o.pose, yaw: 1.1, scale: 8 };
        // where the button went down; the hand is taken to pull a few px further on
        const press = [600 * dpr, 300 * dpr] as const;
        if (how === 'chosen') o.sizeTo(by, press[0] - o.w / 2, o.h / 2 - press[1]);
        else o.zoomBy(by, press[0] - o.w / 2, o.h / 2 - press[1]);
        o.step(1 / 60);
        let [x, y] = [press[0] + 5, press[1] - 3];
        const p = o.ground(x, y);
        const which = `${how} ${by}, ${frames} pictures, ${dpr}`;
        for (let i = 0; i < frames; i++) {
          const [dx, dy] = [(200 * dpr) / frames, (90 * dpr) / frames];
          [x, y] = [x + dx, y + dy];
          const before = o.view.scale;
          o.pan(dx, dy, x - o.w / 2, o.h / 2 - y);
          // to move it aside is no change of the size
          expect(o.view.scale, which).toBe(before);
          same(o.toScreen(p[0], 0, p[1]), [x, y], 4);
          o.step(1 / 60);
          same(o.toScreen(p[0], 0, p[1]), [x, y], 4);
        }
        o.panned();
        while (o.busy) {
          o.step(1 / 60);
          same(o.toScreen(p[0], 0, p[1]), [x, y], 1);
        }
        expect(o.scale, which).toBeCloseTo(how === 'chosen' ? by : 8 * by, 6);
      }
  });

  it('gives a little beyond its closest and furthest, and comes back', () => {
    const o = orbit();
    for (const [k, end] of [[1.5, 260 / UNIT], [1 / 1.5, 0.8 * (o.fit() / UNIT)]] as const) {
      let over = 0;
      for (let i = 0; i < 60; i++) {
        if (i < 20) o.zoomBy(k, 0, 0);
        o.step(1 / 60);
        over = Math.max(over, k > 1 ? o.view.scale / UNIT / end : end / (o.view.scale / UNIT));
      }
      expect(over).toBeGreaterThan(1.005);
      expect(over).toBeLessThan(1.15);
      rest(o);
      expect(o.view.scale / UNIT).toBeCloseTo(end, 4);
    }
  });

  it('limits the tilt, not the turn, and comes back to the front by the shorter way', () => {
    const o = orbit();
    o.turnBy(9, 5);
    rest(o);
    expect(o.pose.yaw).toBeCloseTo(9, 9);
    expect(o.pose.pitch).toBeCloseTo(PITCH_MAX, 9);
    o.turnBy(0, -9);
    rest(o);
    expect(o.pose.pitch).toBeCloseTo(PITCH_MIN, 9);
    expect(o.home).toBe(false);
    o.goHome();
    // as fast as its weight allows: 156 degrees with never more than a hundred a second
    const n = rest(o);
    expect(n).toBeLessThan(60 * (((9 - Math.PI * 2) / DEG / TURN.top) + 0.75));
    expect(o.pose).toEqual({ yaw: Math.PI * 2, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 });
    expect(o.home).toBe(true);
    // a whole turn away it is still the same picture
    same([o.view.x, o.view.y, o.view.scale], [orbit().view.x, orbit().view.y, orbit().view.scale], 6);
  });

  it('arrives home with everything at once: the turn, the size and the place', () => {
    // the place on the ground in the middle of the picture
    const mid = (o: Orbit): [number, number] => onGround(o.view.cam!, o.view.x, o.view.y);
    const away = (a: [number, number], b: [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (const far of [40, 90, 150, 179]) {
      const o = orbit();
      o.fly({ yaw: far * DEG, x: 5, y: 0.8, z: -4, scale: 8 });
      rest(o);
      const start = { ...o.view, yaw: o.view.cam!.yaw };
      const end = { ...orbit().view, mid: mid(orbit()) };
      const from = mid(o);
      o.goHome();
      // when nine tenths of the way of each is done, s
      const done = { turn: 0, size: 0, place: 0 };
      for (let i = 1; o.busy && i < 600; i++) {
        o.step(1 / 60);
        const left = {
          turn: Math.abs(o.view.cam!.yaw / start.yaw),
          size: Math.abs(Math.log(o.view.scale / end.scale) / Math.log(start.scale / end.scale)),
          place: away(mid(o), end.mid) / away(from, end.mid)
        };
        for (const k of ['turn', 'size', 'place'] as const) if (left[k] > 0.1) done[k] = i / 60;
      }
      // neither there long before it, nor still going when the island stands
      for (const k of ['size', 'place'] as const) {
        expect(done[k] / done.turn, `${k}, ${far} degrees`).toBeGreaterThan(0.6);
        expect(done[k] / done.turn, `${k}, ${far} degrees`).toBeLessThan(1.15);
      }
    }
  });

  it('goes home at once when nothing is to move', () => {
    const o = orbit();
    o.calm = true;
    o.turnBy(2, 0.2);
    expect(o.pose.yaw).toBeCloseTo(2, 9);
    o.goHome();
    expect(o.pose).toEqual({ yaw: 0, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 });
    expect(o.busy).toBe(false);
  });

  it('with less motion a pull turns it at once, and the few px of a click are taken back as ever', () => {
    const o = orbit();
    o.calm = true;
    for (let i = 0; i < 4; i++) {
      o.grab();
      o.drag(3, 2, 1424);
      expect(o.pose.yaw).toBeCloseTo((-3 * Math.PI) / 1424, 9);
      expect(o.pose.pitch).toBeGreaterThan(ELEV);
      o.forget();
      expect(o.pose).toMatchObject({ yaw: 0, pitch: ELEV });
      expect(o.home).toBe(true);
      expect(o.busy).toBe(false);
    }
    o.grab();
    o.drag(300, 0, 1424);
    o.drag(56, 0, 1424);
    const { yaw } = o.pose;
    expect(yaw).toBeCloseTo(-Math.PI / 4, 9);
    // let go it stays there, and does not roll on
    o.release(0.01);
    for (let i = 0; i < 30; i++) o.step(1 / 60);
    expect(o.pose.yaw).toBe(yaw);
    expect(o.busy).toBe(false);
    // a click there does not take back the pull
    o.grab();
    o.drag(-3, 0, 1424);
    o.forget();
    expect(o.pose.yaw).toBe(yaw);
    // up and down no further than it goes, and back from there with the first px
    o.grab();
    o.drag(0, 5000, 1424);
    expect(o.pose.pitch).toBe(PITCH_MAX);
    o.drag(0, -10, 1424);
    expect(o.pose.pitch).toBeLessThan(PITCH_MAX);
  });

  it('follows somebody, and may be turned meanwhile', () => {
    const o = orbit();
    o.fly({ x: 5, y: 0.8, z: 2, scale: 6 });
    let last = o.toScreen(5, 0.8, 2);
    for (let i = 0; i < 240; i++) {
      const x = 5 - Math.min(i, 180) * 0.02;
      if (i === 60) o.turnBy(1, 0.1);
      o.follow(x, 0.8, 2, 1 / 60);
      o.step(1 / 60);
      const at = o.toScreen(x, 0.8, 2);
      // no picture in which they leap
      expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(45);
      last = at;
      // right there while they walk, a little too far when they stop, and there again
      if (i >= 120) expect(Math.hypot(at[0] - 712, at[1] - 430.5), `${i}`).toBeLessThan(i < 181 ? 0.5 : i < 230 ? 7 : 0.5);
    }
    expect(o.pose.yaw).toBeCloseTo(1, 6);
  });

  it('goes along with a walk: they set out, turn a corner and stop within 12 px of the middle, on every display and over a hitch', () => {
    const where: number[] = [];
    for (const hz of [60, 144]) {
      const o = orbit();
      o.fly({ x: 0, y: 0.8, z: 0, scale: 6.7 });
      const [mx, my] = [712, 430.5];
      let [x, z, v, far, on, quick] = [0, 0, 0, 0, 0, 0];
      const point = (): [number, number] => o.toScreen(0, 0.8, 0);
      let [last, speed] = [point(), 0];
      let t = 0;
      const step = (dt: number, flow = dt): void => {
        // 1.6 m/s after a third of a second; after 1.5 s around a corner, as tight as people walk, and they stop after 3
        v = t < 3 ? Math.min(1.6, v + 5 * dt) : Math.max(0, v - 5 * dt);
        const way = (Math.min(1, Math.max(0, (t - 1.5) / 0.25)) * Math.PI) / 2;
        x += v * dt * Math.cos(way);
        z += v * dt * Math.sin(way);
        t += dt;
        o.follow(x, 0.8, z, dt);
        o.step(flow);
        const at = o.toScreen(x, 0.8, z);
        const now = point();
        const go = Math.hypot(now[0] - last[0], now[1] - last[1]) / flow;
        // how much quicker or slower the picture goes from one to the next
        quick = Math.max(quick, Math.abs(go - speed) * (1 / 60 / flow));
        [last, speed] = [now, go];
        far = Math.max(far, Math.hypot(at[0] - mx, at[1] - my));
        if (t > 1.2 && t < 1.5) on = Math.max(on, Math.hypot(at[0] - mx, at[1] - my));
      };
      o.follow(0, 0.8, 0, 1 / hz);
      while (t < 6) step(1 / hz);
      expect(far, `${hz}`).toBeLessThan(12);
      expect(far, `${hz}`).toBeGreaterThan(3);
      // even walking: they stand still in the picture
      expect(on, `${hz}`).toBeLessThan(0.6);
      // … which gets going softly: 214 px/s are never there at once
      expect(quick, `${hz}`).toBeLessThan(60);
      expect(o.busy).toBe(false);
      expect(o.pose).toMatchObject({ x, z });
      where.push(far);
    }
    expect(Math.abs(where[0]! - where[1]!)).toBeLessThan(1);
    // people make up for a hitch, the picture does not leap: it comes after
    const o = orbit();
    o.fly({ x: 0, y: 0.8, z: 0, scale: 6.7 });
    for (let i = 1; i <= 60; i++) o.follow(i * 0.025, 0.8, 0, 1 / 60), o.step(1 / 60);
    const was = o.toScreen(0, 0.8, 0);
    o.follow(1.5 + 0.15, 0.8, 0, 0.1);
    o.step(0.05);
    const now = o.toScreen(0, 0.8, 0);
    expect(Math.hypot(now[0] - was[0], now[1] - was[1])).toBeLessThan(0.075 * 6.7 * 20 * 1.5);
  });

  it('is left on the way with somebody: it runs out ahead and does not come back', () => {
    const o = orbit();
    o.fly({ x: -3, y: 0.8, z: 0, scale: 6.7 });
    for (let i = 0; i <= 120; i++) o.follow(-3 + i * 0.025, 0.8, 0, 1 / 60), o.step(1 / 60);
    o.leave();
    const xs: number[] = [];
    let last = o.toScreen(0, 0.8, 0)[0];
    for (let i = 0; i < 120; i++) {
      o.step(1 / 60);
      const x = o.toScreen(0, 0.8, 0)[0];
      xs.push(x - last);
      last = x;
    }
    const way = Math.sign(xs[0]!);
    expect(way).not.toBe(0);
    for (const d of xs) expect(d * way).toBeGreaterThan(-0.02);
    const all = Math.abs(xs.reduce((a, b) => a + b, 0));
    expect(all).toBeGreaterThan(5);
    expect(all).toBeLessThan(25);
    expect(o.busy).toBe(false);
  });

  it('is put after somebody who was put elsewhere: softly, not with the speed of the leap', () => {
    const o = orbit();
    o.fly({ x: 0, y: 0.8, z: 0, scale: 6.7 });
    o.follow(0, 0.8, 0, 1 / 60);
    let last = o.toScreen(0, 0.8, 0);
    let most = 0;
    for (let i = 0; i < 90; i++) {
      o.follow(0.4, 0.8, 0, 1 / 60);
      o.step(1 / 60);
      const at = o.toScreen(0, 0.8, 0);
      most = Math.max(most, Math.hypot(at[0] - last[0], at[1] - last[1]));
      last = at;
    }
    // 40 px or so in all
    expect(most).toBeLessThan(4);
    expect(o.toScreen(0.4, 0.8, 0)[0]).toBeCloseTo(712, 1);
  });

  it('a hand turns it, a push runs out by itself, a touch stops it', () => {
    const o = orbit();
    const pull = (px: number, n: number): void => {
      for (let i = 0; i < n; i++) {
        o.drag(-px, 0, 1424);
        o.step(1 / 60);
      }
    };
    o.grab();
    pull(10, 45);
    // the hand is ahead by what the pull needs, never more than it slips at
    const asked = (450 / 1424) * HALF_TURN;
    expect(Math.abs(o.yaw) / DEG).toBeGreaterThan(asked - TURN.slip);
    expect(Math.abs(o.yaw) / DEG).toBeLessThan(asked);
    const from = o.yaw;
    o.release();
    expect(rest(o)).toBeLessThan(0.9 * 60);
    expect(Math.abs(o.yaw - from) / DEG).toBeGreaterThan(8);
    expect(Math.abs(o.yaw - from) / DEG).toBeLessThan(30);

    o.grab();
    pull(10, 45);
    o.release();
    /** degrees a second in the next picture */
    const speed = (): number => {
      const was = o.yaw;
      o.step(1 / 60);
      return (Math.abs(o.yaw - was) / DEG) * 60;
    };
    const had = speed();
    expect(had).toBeGreaterThan(45);
    o.grab();
    // braked within a third of a second: nothing to speak of is left of it
    let left = had;
    for (let i = 0; i < 20; i++) {
      const v = speed();
      expect(v).toBeLessThan(left);
      left = v;
    }
    expect(left).toBeLessThan(0.05 * had);
    expect(rest(o)).toBeLessThan(0.5 * 60);
    expect(o.busy).toBe(false);
    expect(o.step(1 / 60)).toBe(false);
  });

  it('says the scale it is going to have, so that repeated presses add up', () => {
    const o = orbit();
    const s = o.scale;
    o.fly({ scale: s * 1.2 });
    o.step(1 / 60);
    expect(o.scale).toBeCloseTo(s * 1.2, 6);
    expect(o.view.scale / UNIT).toBeLessThan(s * 1.19);
  });

  it('a new wish on the way never makes it jump', () => {
    const o = orbit();
    const seen: number[][] = [];
    const wishes: [number, () => void][] = [
      [0, () => o.fly({ yaw: 2, x: 4, y: 0.8, z: -3, scale: 5 })],
      [20, () => o.goHome()],
      [34, () => o.grab()],
      [35, () => o.drag(-120, 30, 1424)],
      [50, () => o.release()],
      [54, () => o.fly({ x: -4, y: 0.8, z: 5, scale: 7 })],
      [70, () => o.turnBy(-1)],
      [90, () => o.goHome()]
    ];
    for (let i = 0; i < 400; i++) {
      for (const [at, f] of wishes) if (at === i) f();
      o.step(1 / 240);
      const [a, b] = [o.toScreen(0, 0, 0), o.toScreen(6, 0, -4)];
      seen.push([...a, ...b]);
    }
    // the speed of two places in the picture: px per picture, and how much it changes in one of 240 a second
    let kick = 0;
    for (let i = 2; i < seen.length; i++) for (let k = 0; k < 4; k++) kick = Math.max(kick, Math.abs(seen[i]![k]! - 2 * seen[i - 1]![k]! + seen[i - 2]![k]!));
    expect(kick).toBeLessThan(1.6);
  });

  it('the widget always shows all of its island', () => {
    const o = new Orbit(WIDGET_MAP.bounds, outlineOf([sceneryMesh(WIDGET_MAP).verts]), true);
    o.resize(300, 200, 1);
    const s = o.view.scale;
    o.pose = { ...o.pose, scale: 9 };
    expect(o.view.scale).toBe(s);
  });
});

describe('tree crowns in the way', () => {
  const b = blobOf(crowns[0]!);
  const c = cameraOf(2, ELEV);
  type P = [number, number, number];
  const at = (d: number): P => [b.x + c.f[0] * d, b.y + c.f[1] * d, b.z + c.f[2] * d];
  /** one picture with these people; whether something still changes */
  const look = (v: Veils, dt: number, who: Record<string, P>, now = false): boolean => {
    v.start();
    let on = false;
    for (const [id, p] of Object.entries(who)) on = v.add(id, dt, c, ...p, now) || on;
    v.end();
    return on;
  };

  it('grow thin only while somebody stands behind them, softly', () => {
    const v = new Veils(crowns);
    expect(covers(b, c, ...at(4), 0.9)).toBe(true);
    expect(covers(b, c, ...at(-4), 0.9)).toBe(false);
    look(v, 0.1, { a: at(-4) });
    expect(v.thin[0]!.n).toBe(0);

    expect(look(v, 1 / 60, { a: at(4) })).toBe(true);
    expect(v.thin[0]!.n).toBe(1);
    let last = v.thin[0]!.holes[3]!;
    expect(last).toBeLessThan(0.1);
    let n = 0;
    while (look(v, 1 / 60, { a: at(4) }) && n++ < 100) {
      expect(v.thin[0]!.holes[3]! - last).toBeLessThan(0.1);
      last = v.thin[0]!.holes[3]!;
    }
    expect(n).toBeLessThan(60);
    expect(v.thin[0]!.holes[3]).toBe(1);
    // it lies around them, not over the whole tree
    const p = at(4);
    expect(v.thin[0]!.holes[0]).toBeCloseTo(dot(p, c.r), 4);

    // out in front again: whole again, softly as well
    look(v, 1 / 60, { a: at(-4) });
    expect(v.thin[0]!.holes[3]!).toBeGreaterThan(0.9);
    for (let i = 0; i < 90; i++) look(v, 1 / 60, { a: at(-4) });
    expect(v.thin[0]!.n).toBe(0);
  });

  it('are at once what they should be when nothing is to move, and forget who left', () => {
    const v = new Veils(crowns);
    expect(look(v, 0, { a: at(4) }, true)).toBe(false);
    expect(v.thin[0]!.holes[3]).toBe(1);
    look(v, 0, {}, true);
    expect(v.thin[0]!.n).toBe(0);
  });

  it('do not flutter around somebody who stands at their very edge', () => {
    const v = new Veils(crowns);
    // across the picture until just outside: hidden once, then they stay seen through for a little further
    const side = (k: number): P => at(4).map((q, i) => q + c.r[i]! * k) as P;
    let edge = 0;
    while (covers(b, c, ...side(edge), 0.9)) edge += 0.01;
    look(v, 1, { a: side(edge - 0.02) }, true);
    for (let i = 0; i < 20; i++) {
      look(v, 1 / 60, { a: side(edge + (i % 2 ? 0.01 : -0.01)) });
      expect(v.thin[0]!.holes[3]).toBe(1);
    }
  });

  it('take no more people than there are places for', () => {
    const v = new Veils(crowns);
    look(v, 0, Object.fromEntries(Array.from({ length: HOLES + 4 }, (_, i) => [`p${i}`, at(4 + i * 0.1)])), true);
    expect(v.thin[0]!.n).toBe(HOLES);
    // … and that is everybody of the photo
    expect(HOLES).toBeGreaterThanOrEqual(PHOTO_MAX);
  });
});

describe('heads at the edge', () => {
  it('stand inside the picture, on the right side, clear of the buttons and of one another', () => {
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (const [x, y] of [[-300, 400], [-300, 402], [1700, 830], [1700, 845], [700, -50], [700, 400]] as const) {
      const b = headBox(x, y, 1424, 861, 1, taken);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(1424);
      expect(b.y + b.h).toBeLessThanOrEqual(861);
      expect(b.x + b.w > 1424 - 60 && b.y + b.h > 861 - 170).toBe(false);
      for (const q of taken) expect(Math.abs(q.x - b.x) >= b.w || Math.abs(q.y - b.y) >= b.h).toBe(true);
      taken.push(b);
    }
    expect(taken[0]!.x).toBeLessThan(40);
    expect(taken[2]!.x).toBeGreaterThan(1300);
    // under the strip in which the page has its buttons, and no lower
    expect(taken[4]!.y).toBeGreaterThanOrEqual(56);
    expect(taken[4]!.y).toBeLessThan(80);
    // … in a corner too
    for (const [x, y] of [[-300, -300], [1700, -300], [-300, 1200]] as const) {
      const b = headBox(x, y, 1424, 861, 1, []);
      expect(b.y).toBeGreaterThanOrEqual(56);
      expect(b.y + b.h).toBeLessThanOrEqual(861 - 56);
    }
  });
});

describe('welding', () => {
  it('keeps every corner of every triangle and is much smaller', () => {
    const { verts, index } = weld(still.verts, 16);
    expect(index.length * 16).toBe(still.verts.length);
    expect(verts.length * 3).toBeLessThan(still.verts.length);
    let wrong = 0;
    for (let i = 0; i < index.length; i++) for (let k = 0; k < 16; k++) if (verts[index[i]! * 16 + k] !== still.verts[i * 16 + k]) wrong++;
    expect(wrong).toBe(0);
  });
});
