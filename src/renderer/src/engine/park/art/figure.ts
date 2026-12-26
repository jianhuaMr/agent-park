/**
 * The body everybody has, in whole pieces (render/clay.ts): a jumper with its sleeves, a pair of
 * trousers, hands with a thumb, shoes with a sole. Modelled upright with the arms a little out, in
 * the space of the hips; the bones bend it without a seam (render/bones.ts, `JOINT`).
 *
 * One shape for each kind of jumper: it is made once, and each person only puts colours on it.
 */
import { mixHex } from '../../core/palette';
import { carve, egg, len, limbAt, meet, melt, press, slit, soft, type Clay, type Net } from '../render/clay';
import type { Mesher } from '../render/mesher';
import { APART, intoBone, rootOf } from '../render/bones';
import { rgb, type V3 } from '../render/math';
import { B } from './person';

/** 0 tee, 1 long sleeves, 2 stripes, 3 hoodie */
export interface Wear { skin: string; shirt: string; light: string; pants: string; shoe: string; style: number }

const SHOULDER: V3 = [0.135, 0.355, 0];
const OUT: V3 = [Math.sin(APART), -Math.cos(APART), 0];
const ELBOW = 0.2;
const HIP_X = 0.078;
const KNEE = -0.3;
const ANKLE = -0.58;
/** where the wool of a sleeve ends, and where its ribs begin */
const [CUFF, RIBS] = [0.35, 0.318];
const TEE = 0.135;
const STRIPE = 0.043;
const hill = (v: number, w: number): number => Math.exp(-((v / w) ** 2));
const way = (x: number, y: number): number => (Math.abs(x) - SHOULDER[0]) * OUT[0] + (y - SHOULDER[1]) * OUT[1];

function profile(rows: readonly (readonly number[])[]): (y: number, i: number) => number {
  // each height is asked for three numbers, and by a whole row of the net
  let had = NaN;
  const out = [0, 0, 0, 0];
  const at = (y: number, i: number): number => {
    if (y <= rows[0]![0]!) return rows[0]![i]!;
    for (let k = 1; k < rows.length; k++) {
      const [a, b] = [rows[k - 1]!, rows[k]!];
      if (y > b[0]!) continue;
      // one smooth line through all of them: with a rest at each it would be a stack of rings
      const [o, c] = [rows[k - 2] ?? a, rows[k + 1] ?? b];
      const w = b[0]! - a[0]!;
      const [ma, mb] = [((b[i]! - o[i]!) / (b[0]! - o[0]!)) * w, ((c[i]! - a[i]!) / (c[0]! - a[0]!)) * w];
      const t = (y - a[0]!) / w;
      return a[i]! + t * (ma + t * (3 * (b[i]! - a[i]!) - 2 * ma - mb + t * (2 * (a[i]! - b[i]!) + ma + mb)));
    }
    return rows[rows.length - 1]![i]!;
  };
  return (y, i) => {
    if (y !== had) {
      had = y;
      for (let k = 1; k < 4; k++) out[k] = at(y, k);
    }
    return out[i]!;
  };
}
// height: half as wide, half as deep, and how far forward. A small round belly, a back that curves in above the seat, a chest that comes up again
const WOOL = profile([[-0.04, 0.148, 0.121, 0], [-0.004, 0.15, 0.123, 0.002], [0.026, 0.17, 0.142, 0.007], [0.1, 0.166, 0.139, 0.012], [0.19, 0.154, 0.124, 0.006], [0.28, 0.142, 0.114, 0.002], [0.35, 0.112, 0.094, -0.006], [0.42, 0.075, 0.074, -0.008]]);
const COTTON = profile([[-0.04, 0.166, 0.138, 0.004], [0.03, 0.163, 0.136, 0.007], [0.1, 0.158, 0.132, 0.01], [0.19, 0.15, 0.12, 0.006], [0.28, 0.141, 0.112, 0.002], [0.35, 0.112, 0.094, -0.006], [0.42, 0.075, 0.074, -0.008]]);

const shirtOf = (style: number): Clay => {
  const tee = style === 0;
  const cut = tee ? COTTON : WOOL;
  return (x_, y, z) => {
    const x = Math.abs(x_);
    const [rx, rz, cz] = [cut(y, 1), cut(y, 2), cut(y, 3)];
    const r = len(x / rx, (z - cz) / rz);
    let d = (r - 1) * Math.min(rx, rz) * (1 + 0.12 * Math.min(1, r));
    d = meet(Math.max(d, y - 0.402), -0.036 - y, 0.03);
    d = melt(d, limbAt(x, y, z, [0.03, 0.372, -0.004], [0.12, 0.352, -0.002], 0.04, 0.05), 0.05);
    const t = way(x, y);
    const c = Math.max(-0.01, Math.min((tee ? TEE : CUFF) - 0.008, t));
    const thick = tee ? 0.052 + 0.007 * soft(0.02, TEE, c) : 0.053 - 0.006 * soft(0, 0.17, c) + 0.006 * hill(c - 0.292, 0.04) - 0.0145 * soft(0.306, 0.322, c) + 0.0022 * soft(-0.02, 0.04, z) * hill(c - 0.2, 0.03) * Math.sin(c * 170);
    let s = len(x - SHOULDER[0] - OUT[0] * c, y - SHOULDER[1] - OUT[1] * c, z) - thick;
    // the sleeve ends flat, not as a ball
    s = meet(s, t - (tee ? TEE : CUFF), 0.01);
    d = melt(d, s, 0.016 + 0.024 * soft(0.2, 0.33, y));
    if (style === 3) {
      // the hood lies on the back and comes around to the front
      const back = soft(0.09, -0.08, z);
      d = melt(d, len(len(x / 1.05, z + 0.012) - 0.088 - 0.012 * back, (y - 0.392 + 0.012 * back) * (0.95 - 0.3 * back)) - 0.02 - 0.014 * back, 0.01);
    } else d = melt(d, len(len(x / 1.06, z + 0.006) - 0.066, (y - 0.4) * 0.75) - 0.0115, 0.008);
    return carve(d, egg(x, y - 0.45, z + 0.006, 0.064, 0.07, 0.06), 0.008);
  };
};
/** where the sleeve is sewn on, over the height */
const PIT = profile([[0.1, 0.208], [0.2, 0.168], [0.27, 0.146], [0.42, 0.112]]);
const seam = (x: number, y: number): number => Math.abs(x) - PIT(y, 1);
const collarAt = (x: number, y: number, z: number): number => len(len(x / 1.06, z + 0.006) - 0.066, y - 0.402) - 0.0185;
const stripeAt = (y: number, z: number): number => y - 0.03 + 0.006 * soft(-0.1, 0.13, z);

const pants: Clay = (x_, y, z) => {
  const x = Math.abs(x_);
  let seat = Math.max(egg(x_, y + 0.018, z, 0.143, 0.095, 0.116), y - 0.03);
  seat = melt(seat, egg(x - 0.052, y + 0.052, z + 0.046, 0.074, 0.074, 0.074), 0.03);
  // a little fuller at the calf than behind the knee, and the cloth rests on the shoe
  const rest = 0.0028 * hill(y + 0.485, 0.03) * Math.sin(y * 210 + z * 24) + 0.0026 * soft(-0.02, 0.05, -z) * hill(y - KNEE, 0.035) * Math.sin(y * 190);
  const thigh = limbAt(x, y, z, [HIP_X - 0.002, -0.05, 0], [HIP_X, KNEE, 0.004], 0.0765, 0.059);
  const shin = limbAt(x, y, z, [HIP_X, KNEE, 0.004], [HIP_X, -0.5, -0.002], 0.059, 0.054);
  let leg = meet(melt(thigh, shin, 0.03) - rest, -0.512 - y, 0.01);
  leg = melt(leg, meet(len(x - HIP_X, z + 0.002) - 0.0605, Math.abs(y + 0.512) - 0.017, 0.012), 0.004);
  let d = melt(seat, leg, 0.05);
  if (y < -0.08) d = Math.max(d, 0.002 - x);
  return d;
};

const shoe: Clay = (x_, y_, z_) => {
  const s = Math.sign(x_) || 1;
  const [c, sn] = [Math.cos(0.075), Math.sin(0.075)];
  const y0 = y_ - ANKLE - 0.006;
  const [y, z] = [y0 * c - z_ * sn, z_ * c + y0 * sn];
  const x = (x_ - s * HIP_X) * s - 0.005 * soft(0, 0.12, z);
  const w = 0.048 + 0.011 * soft(-0.02, 0.08, z);
  const t = Math.max(-0.014, Math.min(0.086, z));
  const sole = meet(len(x, z - t) - (w + 0.004), Math.max(-0.0535 - y, y + 0.027), 0.011);
  const toe = egg(x, y + 0.028, z - 0.078, 0.053, 0.044, 0.061);
  const vamp = limbAt(x, y, z, [0, 0.022, 0.004], [0, -0.02, 0.07], 0.044, 0.035);
  const heel = egg(x, y + 0.01, z + 0.008, 0.049, 0.05, 0.051);
  const upper = Math.max(melt(melt(toe, vamp, 0.03), heel, 0.03), -0.035 - y);
  return melt(sole, upper, 0.003);
};
const soleAt = (y: number, z: number): number => (y - ANKLE - 0.006) * Math.cos(0.075) - z * Math.sin(0.075) + 0.028;

/** a left arm and its hand, in the space of the forearm: the wrist at -0.2, four fingers together, a thumb toward the front. It stays within 5 cm of the place of the hand: what is held begins there */
const handAt: Clay = (x, y, z) => {
  const palm = melt(egg(x, y + 0.196, z, 0.0225, 0.032, 0.0315), limbAt(x, y, z, [0, -0.1, 0], [0, -0.17, 0], 0.0285, 0.0225), 0.016);
  const fingers = melt(egg(x + 0.004, y + 0.22, z - 0.001, 0.019, 0.027, 0.029), egg(x + 0.01, y + 0.234, z - 0.002, 0.0155, 0.0155, 0.024), 0.012);
  const thumb = melt(limbAt(x, y, z, [-0.004, -0.18, 0.02], [-0.012, -0.203, 0.034], 0.0125, 0.0112), limbAt(x, y, z, [-0.012, -0.203, 0.034], [-0.017, -0.219, 0.034], 0.0112, 0.0092), 0.003);
  return melt(melt(palm, fingers, 0.01), thumb, 0.006);
};
/** the bare arm below a short sleeve, as it is modelled */
const bare: Clay = (x_, y, z) => {
  const x = Math.abs(x_);
  const on = (d: number): V3 => [SHOULDER[0] + OUT[0] * d, SHOULDER[1] + OUT[1] * d, 0];
  return melt(limbAt(x, y, z, on(0.07), on(ELBOW), 0.037, 0.033), limbAt(x, y, z, on(ELBOW), on(0.35), 0.034, 0.0245), 0.02);
};

// ---------------------------------------------------------------- from clay to a model

interface Piece { p: V3[]; n: V3[]; bone: number[]; shut: number[]; tri: number[]; part: number[] }
type Skin = (x: number, y: number, z: number) => readonly [number, number];
/** how much of the sky a point does not see: under a hem, in an armpit, between the legs. Paint, not light: it stays while the person moves */
function shutAt(all: Clay, x: number, y: number, z: number, n: V3): number {
  let k = 0;
  for (const [d, w] of [[0.015, 1], [0.035, 0.8], [0.07, 0.55]] as const) k += w * Math.max(0, 1 - all(x + n[0] * d, y + n[1] * d, z + n[2] * d) / d);
  return Math.min(1, k * 0.42);
}
function* piece(net: Net, part: (x: number, y: number, z: number) => number, skin: Skin, all: Clay): Generator<void, Piece> {
  const o: Piece = { p: [], n: [], bone: [], shut: [], tri: net.tri, part: [] };
  const { at, to, tri } = net;
  for (let i = 0; i < at.length; i += 3) {
    const [x, y, z] = [at[i]!, at[i + 1]!, at[i + 2]!];
    const n: V3 = [to[i]!, to[i + 1]!, to[i + 2]!];
    const [bone, w] = skin(x, y, z);
    const root = rootOf(bone);
    o.p.push(intoBone(root, x, y, z));
    o.n.push(intoBone({ at: [0, 0, 0], turn: root.turn }, ...n));
    o.bone.push(bone + Math.min(0.998, Math.max(0, w)));
    o.shut.push(shutAt(all, x, y, z, n));
    if (i % 1500 === 0) yield;
  }
  for (let i = 0; i < tri.length; i += 3) {
    const mid = (k: number): number => (at[tri[i]! * 3 + k]! + at[tri[i + 1]! * 3 + k]! + at[tri[i + 2]! * 3 + k]!) / 3;
    o.part.push(part(mid(0), mid(1), mid(2)));
  }
  return o;
}
const mirrored = (net: Net): Net => ({ at: net.at.map((v, i) => (i % 3 ? v : -v)), to: net.to.map((v, i) => (i % 3 ? v : -v)), tri: net.tri.map((_, i) => net.tri[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]!) });

const made = new Map<string, Piece[]>();
/** 0 shirt, 1 its light stripes, 2 its ribs, 3 trousers, 4 what is turned up, 5 shoe, 6 sole, 7 skin */
function* pieces(style: number, near: boolean): Generator<void, Piece[]> {
  const key = `${style}|${near}`;
  const had = made.get(key);
  if (had) return had;
  // from afar still less than three px a triangle (`NEARBY`)
  const h = near ? 1 : 2.4;
  const shirt = shirtOf(style);
  const clothes: Clay = (x, y, z) => Math.min(shirt(x, y, z), pants(x, y, z));
  // the head above: a little dusk under the chin
  const all: Clay = (x, y, z) => Math.min(clothes(x, y, z), egg(x, y - 0.695, z, 0.247, 0.262, 0.243) + 0.02);
  const arm = (x: number, y: number): readonly [number, number] => {
    const s = x > 0 ? 0 : 2;
    const t = way(x, y);
    return t > ELBOW - 0.05 ? [B.foreL + s, 1 - soft(ELBOW - 0.05, ELBOW + 0.05, t)] : [B.armL + s, 0];
  };
  const out: Piece[] = [];
  const wool = yield* press(shirt, [-0.42, -0.05, -0.17], [0.42, 0.44, 0.17], 0.0125 * h);
  const end = style === 0 ? TEE - 0.014 : RIBS;
  const hem = style === 0 ? -0.022 : 0.0;
  if (style === 2) {
    for (let k = 0; k < 8; k++) slit(wool, (x, y, z) => (seam(x, y) < 0.004 ? stripeAt(y, z) - k * STRIPE : 1));
    for (let k = 0; k < 7; k++) slit(wool, (x, y) => (seam(x, y) > -0.004 ? way(x, y) - 0.03 - k * STRIPE : 1));
  }
  slit(wool, (x, y) => way(x, y) - end);
  slit(wool, (_, y) => y - hem);
  if (style !== 3) slit(wool, collarAt);
  out.push(yield* piece(
    wool,
    (x, y, z) => {
      if ((seam(x, y) > 0 && way(x, y) > end) || (y < hem && Math.abs(x) < 0.19) || (style !== 3 && collarAt(x, y, z) < 0)) return 2;
      if (style !== 2) return 0;
      const k = seam(x, y) < 0 ? stripeAt(y, z) / STRIPE : (way(x, y) - 0.03) / STRIPE;
      return k > 0 && k < 7 && Math.floor(k) % 2 === 0 ? 1 : 0;
    },
    (x, y) => {
      const s = x > 0 ? 0 : 2;
      const q = seam(x, y);
      const wide = 0.014 + 0.034 * soft(0.23, 0.33, y);
      if (q > 0 && way(x, y) > ELBOW - 0.05) return arm(x, y);
      if (q > -wide) return [B.armL + s, 1 - soft(-wide, wide, q)];
      return [B.torso, 0.75 * soft(0.1, -0.03, y)];
    },
    all
  ));
  yield;
  const denim = yield* press(pants, [-0.18, -0.55, -0.15], [0.18, 0.05, 0.15], 0.0145 * h);
  slit(denim, (_, y) => y + 0.4955);
  out.push(yield* piece(
    denim,
    (_, y) => (y < -0.4955 ? 4 : 3),
    (x, y) => {
      const s = x > 0 ? 0 : 2;
      if (y < KNEE + 0.055) return [B.shinL + s, soft(KNEE - 0.055, KNEE + 0.055, y)];
      // between the legs the cloth stays with the hips
      const fork = 0.96 * soft(0.055, 0.004, Math.abs(x)) * soft(-0.2, -0.1, y);
      return y < 0 ? [B.thighL + s, Math.max(fork, soft(-0.135, 0, y))] : [B.hip, 0];
    },
    clothes
  ));
  yield;
  const foot = yield* press(shoe, [0.005, -0.66, -0.08], [0.16, -0.5, 0.17], 0.0085 * h);
  slit(foot, (_, y, z) => soleAt(y, z));
  const palm = yield* press(handAt, [-0.06, -0.27, -0.06], [0.06, -0.09, 0.07], 0.0068 * h);
  for (const s of [0, 2]) {
    out.push(yield* piece(s ? mirrored(foot) : foot, (_, y, z) => (soleAt(y, z) < 0 ? 6 : 5), () => [B.shinL + s, 0], (x, y, z) => Math.min(shoe(x, y, z), pants(x, y, z))));
    const own = s ? mirrored(palm) : palm;
    const q: Piece = { p: [], n: [], bone: [], shut: [], tri: own.tri, part: own.tri.filter((_, i) => i % 3 === 0).map(() => 7) };
    for (let i = 0; i < own.at.length; i += 3) {
      const p: V3 = [own.at[i]!, own.at[i + 1]!, own.at[i + 2]!];
      const n: V3 = [own.to[i]!, own.to[i + 1]!, own.to[i + 2]!];
      q.p.push(p);
      q.n.push(n);
      q.bone.push(B.foreL + s);
      q.shut.push(shutAt((x, y, z) => handAt(s ? -x : x, y, z), ...p, n));
    }
    out.push(q);
    yield;
  }
  if (style === 0) out.push(yield* piece(yield* press(bare, [-0.4, 0.0, -0.05], [0.4, 0.37, 0.05], 0.0115 * h), () => 7, arm, clothes));
  made.set(key, out);
  return out;
}

/** the shapes of all of them, in many small pieces: nobody has to wait for one later */
export function* bodies(): Generator<void, void> {
  for (const style of [0, 1, 2, 3]) for (const near of [false, true]) yield* pieces(style, near);
}

const DEEP: V3 = [0.7, 0.62, 0.7];
export function* figure(m: Mesher, w: Wear, near: boolean): Generator<void> {
  const all = yield* pieces(w.style, near);
  const cols = [w.shirt, w.light, mixHex(w.shirt, '#4a3c44', 0.1), w.pants, mixHex(w.pants, '#ffffff', 0.16), w.shoe, mixHex(w.shoe, '#fff8ea', 0.8), w.skin].map((c) => rgb(c));
  for (const q of all) {
    for (let i = 0; i < q.tri.length; i++) {
      const v = q.tri[i]!;
      const c = cols[q.part[Math.floor(i / 3)]!]!;
      const k = q.shut[v]! * 0.8;
      m.corner(q.p[v]!, q.n[v]!, [c[0] * (1 - k * (1 - DEEP[0])), c[1] * (1 - k * (1 - DEEP[1])), c[2] * (1 - k * (1 - DEEP[2]))], q.bone[v]!);
    }
    yield;
  }
  // what a pen adds: laces, a pocket, the strings of a hood
  for (const s of [0, 2]) {
    m.bone = B.shinL + s;
    const x0 = s ? -HIP_X : HIP_X;
    for (const [z, r] of [[0.046, 0.018], [0.064, 0.02], [0.082, 0.0205]] as const)
      m.line(Array.from({ length: 5 }, (_, i): V3 => {
        const x = (i / 2 - 1) * r;
        let y = -0.49;
        for (let k = 0; k < 40; k++) y -= Math.max(0.0002, shoe(x0 + x, y, z - Math.abs(x) * 0.3) * 0.7);
        return [x, y - KNEE + 0.0015, z - Math.abs(x) * 0.3];
      }), 1.3, mixHex(w.shoe, '#fff8ea', 0.86), 0, false, true);
  }
  if (w.style) {
    m.bone = B.torso;
    if (w.style === 3) {
      // a pocket across the belly
      const wool = shirtOf(3);
      const on = (x: number, y: number): V3 => {
        let z = 0.3;
        for (let k = 0; k < 40; k++) z -= Math.max(0.0002, wool(x, y, z) * 0.7);
        return [x, y - 0.02, z + 0.002];
      };
      const edge = [[-0.098, 0.03], [-0.098, 0.062], [-0.088, 0.085], [-0.064, 0.122], [0.064, 0.122], [0.088, 0.085], [0.098, 0.062], [0.098, 0.03]] as const;
      const line: V3[] = [];
      for (let i = 0; i + 1 < edge.length; i++) for (let k = 0; k < 6; k++) line.push(on(edge[i]![0] + ((edge[i + 1]![0] - edge[i]![0]) * k) / 6, edge[i]![1] + ((edge[i + 1]![1] - edge[i]![1]) * k) / 6));
      m.line([...line, on(0.098, 0.03)], 0.8, mixHex(w.shirt, '#4a3c44', 0.42));
    }
    if (w.style === 3) for (const x of [0.034, -0.034]) m.line([[x, 0.352, 0.098], [x * 1.12, 0.3, 0.121], [x * 1.05, 0.255, 0.127]], 1.1, '#fbf6ea');
  }
}

/** the fingers of a right hand around a cup, in the space of the cup */
export function grip(m: Mesher, skin: string): void {
  const wrap = (y: number, from: number, to: number, thick: number): void =>
    m.hose(Array.from({ length: 6 }, (_, i): V3 => {
      const a = from + ((to - from) * i) / 5;
      const k = 0.0525 + 0.005 * Math.sin((i / 5) * Math.PI);
      return [Math.cos(a) * k, y - i * 0.0012, Math.sin(a) * k];
    }), [0.95, 1, 1, 0.98, 0.92, 0.78].map((k) => k * thick), skin, 10, 2);
  for (let i = 0; i < 4; i++) wrap(0.069 - i * 0.0175, -1.75, -3.5 + (i === 3 ? 0.35 : i === 0 ? 0.12 : 0), 0.0102);
  wrap(0.062, -1.35, 0.3, 0.0115);
}
