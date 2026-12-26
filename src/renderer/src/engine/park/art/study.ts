/**
 * A sheet of close looks at poses and things, for the playground only (`&study=…`): what a model looks
 * like is judged by eye, and here each one stands alone, at any time of its movement, from any side.
 *
 *   study = items separated by `;`
 *     pose:<name>[:<seat>[:<ph>[:<t>]]]     a person in that pose (`ph`: s since a movement began, or the walking phase)
 *     prop:<kind>[:<tint>[:<pitch>[:<roll>]]]
 *     photo                                 a card of the line of memories, front and back
 *   yaw, elev (rad), span (m of height in a tile), y (m, the middle), px (tile size), cols, seed, step (to the next seed),
 *   hair, accessory (what the person wears instead of their own),
 *   who=1 (somebody beside a thing, for its size), food=<kind> (in the hand of who eats)
 *
 * And the same things in the park itself (`parkStudy`), where the simulation would not put them by itself:
 *   look=<x>,<z>,<yaw>,<pitch>,<px per m>   the camera, at once
 *   things=<kind>,<x>,<y>,<z>,<yaw>,<tint>,<pitch>,<fade>;…
 *   acts=<n>,<pose>;…                       the n-th person stays in that pose
 *   photos=<n>                              so many cards on the line
 */
import { appearanceFor } from '../../core/appearance';
import type { AppearanceOverride } from '../../../../../shared/staff';
import { THUMB_H, THUMB_W } from '../../../../../shared/parkMemory';
import { Gpu, type Drawable, type Tile } from '../render/gpu';
import { MAX_BONES } from '../render/bones';
import { Mesher, type MeshData } from '../render/mesher';
import { mul, trs } from '../render/math';
import type { Prop, PropKind } from '../sim/stage';
import { eatOf, newPose, personMesh, poseAt, setBones, type Food, type PoseName, type SeatKind } from './person';
import { photoCardMesh } from './photoCard';
import { propMesh } from './props';
import { PHOTO_LINE } from './scenery';
import { modelOf, type Camera } from './shots';

/** what a seat is: the grass, and a plank or a table top at the height the park has them */
function seatMesh(seat: SeatKind): MeshData {
  const m = new Mesher(() => 0.5);
  m.tube([{ y: -0.012, rx: 1.15 }, { y: 0, rx: 1.15 }], '#b2c991', { n: 40 });
  if (seat === 'bench') m.box(0, 0.42, -0.02, 1.5, 0.04, 0.46, '#c79f78', { ink: 0.9 });
  if (seat === 'table') {
    m.box(0, 0.4, 0, 0.5, 0.045, 0.3, '#c79f78', { ink: 0.9 });
    m.box(0, 0.735, 0.62, 1.5, 0.05, 0.6, '#c79f78', { ink: 0.9 });
  }
  return m.build();
}

/** a picture that could be a group under the tree: sky, lawn, a trunk and a few people in their colours */
export function sampleThumb(): Uint8Array {
  const t = new Uint8Array(THUMB_W * THUMB_H * 3);
  const put = (x: number, y: number, c: readonly [number, number, number]): void => t.set(c, (y * THUMB_W + x) * 3);
  for (let y = 0; y < THUMB_H; y++)
    for (let x = 0; x < THUMB_W; x++) {
      const crown = Math.hypot((x - 24) / 17, (y - 7) / 8) < 1;
      put(x, y, y > 20 ? [178, 201, 145] : crown ? ((x + y) % 5 ? [141, 177, 115] : [163, 194, 132]) : [244, 240, 228]);
    }
  for (let y = 12; y < 22; y++) for (let x = 22; x < 26; x++) put(x, y, [156, 122, 96]);
  const shirts: [number, number, number][] = [[123, 166, 216], [236, 188, 192], [203, 191, 236], [169, 211, 179], [221, 208, 164], [201, 130, 103]];
  shirts.forEach((c, i) => {
    const x = 9 + i * 5 + (i > 2 ? 2 : 0);
    const y = 19 + (i % 2);
    for (const dx of [0, 1]) {
      put(x + dx, y, [246, 214, 190]);
      put(x + dx, y - 1, i % 3 ? [88, 66, 56] : [197, 122, 76]);
      for (const dy of [1, 2, 3]) put(x + dx, y + dy, c);
      put(x + dx, y + 4, [110, 124, 150]);
    }
  });
  return t;
}

export function bootStudy(params: URLSearchParams, into: HTMLElement): void {
  const num = (k: string, d: number): number => {
    const v = Number(params.get(k));
    return params.has(k) && Number.isFinite(v) ? v : d;
  };
  const items = (params.get('study') ?? '').split(';').filter(Boolean);
  const wear = { accessory: params.get('accessory') ?? undefined, hairStyle: params.get('hair') ?? undefined } as AppearanceOverride;
  const px = num('px', 360);
  const cols = Math.min(items.length, num('cols', 4)) || 1;
  const rows = Math.ceil(items.length / cols);
  const dpr = 2;
  const g = new Gpu();
  const tiles: Tile[] = [];
  items.forEach((item, i) => {
    const [what, name = '', a, b, c] = item.split(':');
    const prop = what !== 'pose';
    const cam: Camera = { yaw: num('yaw', -0.5), elev: num('elev', 0.3), x: num('x', 0), y: num('y', prop ? 0.2 : 0.75), span: num('span', prop ? 0.9 : 2.1) };
    const face = modelOf(cam);
    const list: Drawable[] = [];
    const person = (pose: PoseName, seat: SeatKind, ph: number, t: number, x: number): void => {
      const bones = new Float32Array(16 * MAX_BONES);
      const p = poseAt(newPose(), pose, seat, t, ph, 0.37);
      if (pose === 'eat' && params.has('food')) eatOf(p, params.get('food') as Food);
      setBones(bones, p);
      list.push({ mesh: g.mesh(personMesh(appearanceFor(num('seed', 7) + i * num('step', 13), 'main', wear))), model: mul(face, trs(x, 0, 0)), bones });
    };
    if (prop) {
      const mesh = what === 'photo' ? photoCardMesh(sampleThumb()) : propMesh(name as PropKind, Number(a) || 0);
      const lift = what === 'photo' ? 0.42 : 0;
      list.push({ mesh: g.mesh(seatMesh('stand')), model: face });
      list.push({ mesh: g.mesh(mesh), model: mul(face, trs(0, lift, 0, 0, Number(b) || 0, Number(c) || 0)) });
      if (what === 'photo') list.push({ mesh: g.mesh(mesh), model: mul(face, trs(0.5, lift, 0, Math.PI)) });
      if (params.get('who') === '1') person('stand', 'stand', 0, 1, -0.55);
    } else {
      const seat = (a || 'stand') as SeatKind;
      list.push({ mesh: g.mesh(seatMesh(seat)), model: face });
      person(name as PoseName, seat, Number(b) || 0, c === undefined ? num('t', 1.3) : Number(c), 0);
    }
    tiles.push({ x: (i % cols) * px * dpr, y: Math.floor(i / cols) * px * dpr, w: px * dpr, h: px * dpr, list, view: { x: cam.x, y: cam.y * Math.cos(cam.elev), scale: (px * dpr) / cam.span, dpr } });
  });
  g.sheet(cols * px * dpr, rows * px * dpr, tiles);
  // the card's own canvas is cleared after the picture: keep a copy
  const keep = document.createElement('canvas');
  keep.width = cols * px * dpr;
  keep.height = rows * px * dpr;
  keep.getContext('2d')!.drawImage(g.canvas, 0, 0);
  Object.assign(keep.style, { width: `${cols * px}px`, height: `${rows * px}px`, background: '#f7f1e3', display: 'block' });
  keep.id = 'study';
  into.replaceChildren(keep);
  items.forEach((item, i) => {
    const tag = document.createElement('div');
    tag.textContent = item;
    Object.assign(tag.style, { position: 'absolute', left: `${(i % cols) * px + 6}px`, top: `${Math.floor(i / cols) * px + 4}px`, font: '11px sans-serif', color: '#8b7d93' });
    into.append(tag);
  });
}

/** the park's engine as far as this page reaches into it: nothing else may */
interface Inside {
  orbit: { pose: { yaw: number; pitch: number; scale: number | 'auto'; x: number; y: number | null; z: number } };
  sim: { props(out: Prop[]): void; poseNow(a: object): [PoseName, SeatKind]; actors: Map<string, object> };
  gpu: Gpu;
  things(): Drawable[];
}

export function parkStudy(engine: unknown, params: URLSearchParams): void {
  const e = engine as Inside;
  if (!e?.sim || !e.orbit) return;
  const list = (k: string): string[][] => (params.get(k) ?? '').split(';').filter(Boolean).map((s) => s.split(','));
  const things = list('things').map(([kind, x, y, z, yaw, tint, pitch, fade]): Prop => ({ kind: kind as PropKind, x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0, yaw: Number(yaw) || 0, pitch: Number(pitch) || 0, roll: 0, scale: 1, fade: Number(fade) || 0, tint: Number(tint) || 0, tall: 0 }));
  if (things.length) {
    const props = e.sim.props.bind(e.sim);
    e.sim.props = (out) => {
      props(out);
      out.push(...things);
    };
  }
  const acts = new Map(list('acts').map(([n, pose]) => [Number(n), pose as PoseName]));
  if (acts.size) {
    const poseNow = e.sim.poseNow.bind(e.sim);
    e.sim.poseNow = (a) => {
      const own = acts.get([...e.sim.actors.values()].indexOf(a));
      const [name, seat] = poseNow(a);
      return [own ?? name, seat];
    };
  }
  const n = Number(params.get('photos')) || 0;
  if (n) {
    const mesh = e.gpu.mesh(photoCardMesh(sampleThumb()));
    const cards = PHOTO_LINE.slice(0, n).map((p): Drawable => ({ mesh, model: trs(p.x, p.y, p.z, p.yaw) }));
    const all = e.things.bind(e);
    e.things = () => {
      const l = all();
      l.push(...cards);
      return l;
    };
  }
  const look = (params.get('look') ?? '').split(',').map(Number);
  if (look.length >= 2) e.orbit.pose = { x: look[0]!, y: null, z: look[1]!, yaw: look[2] || 0, pitch: look[3] || 0.6, scale: look[4] || 'auto' };
}
