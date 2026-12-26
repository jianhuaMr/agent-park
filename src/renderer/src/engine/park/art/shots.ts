/**
 * What a small picture of a person shows (pure, no GPU): the camera of a portrait and of a figure,
 * and the few frames each pose is animated with. The person is the park's own model.
 *
 *   portrait  head and shoulders, turned a little: list avatars
 *   bust      behind the edge of a park table: the widget's cards and pill
 *   stand     the whole person on their feet, `sit` the whole person on the grass: the wardrobe
 */
import type { FigurePose } from '../../api';
import type { Appearance } from '../../core/appearance';
import { Mesher, type MeshData } from '../render/mesher';
import { mul, trs, VF, VR, VU, type M4 } from '../render/math';
import { newPose, P, poseAt, STAND, type Pose, type PoseName, type SeatKind } from './person';

export type Framing = 'portrait' | 'bust' | 'stand' | 'sit';

/** a camera on a person: turned by `yaw`, seen from `elev` above; the middle and height of the picture in metres */
export interface Camera {
  yaw: number;
  elev: number;
  x: number;
  y: number;
  span: number;
}

export interface Shot {
  pose: Pose;
  cam: Camera;
  /** the table edge in front of the person */
  table: boolean;
  /** 0..1 washed out: may not be there any more */
  ghost: number;
}

/** width : height of a figure picture (the same as the old pixel figure, so layouts hold) */
export const FIGURE_RATIO = 24 / 28;

/** the picture plane as the model's own axes (right, up, toward the viewer), then the camera's turn */
export function modelOf(c: Camera): M4 {
  const face = new Float32Array([VR[0], VR[1], VR[2], 0, VU[0], VU[1], VU[2], 0, -VF[0], -VF[1], -VF[2], 0, 0, 0, 0, 1]);
  return mul(face, mul(trs(0, 0, 0, 0, c.elev), trs(0, 0, 0, c.yaw)));
}

/** something on top of the head: the picture steps back a little */
const tall = (a: Appearance): boolean => a.accessory === 'beanie' || a.accessory === 'bow' || a.hairStyle === 'bun' || a.hairStyle === 'spiky';

export function portraitShot(a: Appearance): Shot {
  const pose = poseAt(newPose(), 'stand', 'stand', 0, 0, 0.3);
  pose[P.headY] = 0;
  pose[P.blink] = 1;
  const tail = a.hairStyle === 'ponytail';
  const curls = a.hairStyle === 'curly';
  const wide = tail || a.accessory === 'headphones' || a.accessory === 'cap';
  const span = tall(a) ? 0.86 : curls ? 0.84 : wide ? 0.8 : 0.76;
  return { pose, cam: { yaw: -0.4, elev: 0.16, x: tail ? 0.045 : 0, y: STAND + (tall(a) ? 0.7 : 0.655), span }, table: false, ghost: 0 };
}

/** pose of a figure → how it sits still or moves: `n` drawn frames, played in the order `seq` */
interface Act {
  name: PoseName;
  n: number;
  seq: readonly number[];
  /** ms per step of `seq` */
  ms: number;
}
const LOOK = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 0, 0, 0, 1, 0, 0, 0, 3, 4, 4, 4, 4, 3, 0, 0, 0, 0, 5, 5, 5, 5, 5];
const ACTS: Record<FigurePose, Act> = {
  work: { name: 'type', n: 5, seq: [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 4, 2, 3], ms: 200 },
  think: { name: 'think', n: 4, seq: [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 1, 3, 1, 1], ms: 300 },
  raiseHand: { name: 'raise', n: 4, seq: [0, 1, 2, 3], ms: 380 },
  holdFile: { name: 'hold', n: 3, seq: [0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], ms: 220 },
  error: { name: 'error', n: 4, seq: [0, 1, 2, 3], ms: 260 },
  idle: { name: 'mug', n: 6, seq: LOOK, ms: 200 },
  sleep: { name: 'nap', n: 4, seq: [0, 1, 2, 3, 2, 1], ms: 700 }
};

export interface FigureLook {
  pose: FigurePose;
  uncertain?: boolean;
  still?: boolean;
}

function actOf(o: FigureLook): Act {
  if (o.pose === 'idle' && o.uncertain) return { name: 'still', n: 1, seq: [0], ms: 1000 };
  return ACTS[o.pose] ?? ACTS.idle;
}

/** which drawn frame belongs to time `t` (ms); `who` keeps people from moving in step */
export function frameAt(o: FigureLook, t: number, who = 0): number {
  const a = actOf(o);
  // still (focus mode, reduced motion): hold the first frame — except a raised hand, which needs me
  if ((o.still && o.pose !== 'raiseHand') || !Number.isFinite(t)) return 0;
  return a.seq[(Math.floor(Math.max(0, t) / a.ms) + (who >>> 0) % a.seq.length) % a.seq.length]!;
}

/** every drawn frame of a figure */
export function figureShots(o: FigureLook, framing: Exclude<Framing, 'portrait'>): Shot[] {
  const act = actOf(o);
  const seat: SeatKind = framing === 'bust' ? 'table' : framing === 'sit' ? 'ground' : 'stand';
  const cam: Camera =
    framing === 'bust'
      ? { yaw: -0.26, elev: 0.24, x: act.name === 'raise' ? -0.07 : 0, y: 1.118, span: 1.05 }
      : { yaw: -0.38, elev: 0.26, x: framing === 'sit' ? -0.06 : 0, y: 0.83, span: 1.86 };
  const shots: Shot[] = [];
  for (let i = 0; i < act.n; i++) {
    const p = poseAt(newPose(), act.name, seat, 0, 0, 0);
    p[P.blink] = act.name === 'nap' ? 0.1 : 1;
    const hy = p[P.hipY]!;
    const s = Math.sin((i / 4) * Math.PI * 2);
    switch (act.name) {
      case 'type':
        if (i === 4) p[P.blink] = 0.12;
        p[P.hly]! += [0.03, 0, 0, 0.012, 0][i]!;
        p[P.hry]! += [0, 0.012, 0.03, 0, 0.02][i]!;
        p[P.headX] = 0.1 + (i % 2) * 0.012;
        p[P.headY] = 0;
        break;
      case 'think':
        p[P.headY] = [0.2, 0.12, 0.02, 0.12][i]!;
        p[P.headX] = [-0.12, -0.1, -0.08, -0.1][i]!;
        if (i === 3) p[P.blink] = 0.12;
        break;
      case 'raise':
        // a guess raises the hand half way
        p[P.hrx] = (o.uncertain ? -0.38 : -0.4) + s * 0.035;
        p[P.hry] = hy + (o.uncertain ? 0.54 : 0.76);
        p[P.hrz] = 0.12;
        break;
      case 'hold':
        p[P.laptop] = 0;
        p[P.headY] = i === 1 ? 0.14 : 0;
        if (i === 2) p[P.blink] = 0.12;
        break;
      case 'error':
        p[P.headZ] = 0.12 + s * 0.02;
        p[P.hrx] = -0.3 + s * 0.018;
        break;
      case 'mug': {
        const sip = i === 4 ? 1 : i === 3 ? 0.4 : 0;
        p[P.headY] = i === 2 ? 0.3 : i === 5 ? -0.26 : 0;
        p[P.headX] = -0.06 * sip;
        if (i === 1) p[P.blink] = 0.12;
        p[P.hrx] = -0.12 + 0.06 * sip;
        p[P.hry] = hy + (framing === 'bust' ? 0.36 : 0.24) + sip * (framing === 'bust' ? 0.1 : 0.2);
        p[P.hrz] = 0.33 - sip * 0.02;
        break;
      }
      case 'nap':
        p[P.headX] = 0.3 + i * 0.016;
        break;
    }
    shots.push({ pose: p, cam, table: framing === 'bust', ghost: act.name === 'still' ? 1 : 0 });
  }
  return shots;
}

/** the edge of a park table, seen from its other side (it faces the viewer, whoever sits there may turn) */
export function tableMesh(): MeshData {
  const m = new Mesher(() => 0.5);
  m.box(0, 0.744, 0.44, 0.84, 0.056, 0.3, '#b98563', { top: '#cda27c', ink: 1 });
  return m.build();
}
