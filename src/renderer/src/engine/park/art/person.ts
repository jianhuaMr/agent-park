/**
 * The park's people: one model per look, moved by its bones (pure, no GPU).
 *
 * A pose is a short list of numbers (hip height, turns, where hands and feet are); the limbs find
 * their own bend. Poses are blended toward the wanted one, so sitting down, raising a hand or
 * picking up a document needs no animation of its own.
 */
import type { Appearance } from '../../core/appearance';
import { ACCESSORY_COLORS, HAIR_COLORS, PANTS_COLORS, SHIRT_COLORS, SHOE_COLORS, SKIN_TONES } from '../../core/appearance';
import { mixHex } from '../../core/palette';
import { mulberry32 } from '../../core/rng';
import { AFAR, INK, Mesher, VERT, type MeshData } from '../render/mesher';
import { apply, cross, dot, mul, norm, sub, trs, type M4, type V3 } from '../render/math';
import { HELD, MAX_BONES } from '../render/bones';
import { atOnce } from '../later';
import { cupOn, HANDLE } from './cup';
import { appleOn, cookieOn, folderOn, melonOn, PROP_TINTS, riceBallOn, sandwichOn } from './props';

export const B = { hip: 0, torso: 1, head: 2, eyes: 3, armL: 4, foreL: 5, armR: 6, foreR: 7, thighL: 8, shinL: 9, thighR: 10, shinR: 11, laptop: 12, paper: 13, mug: HELD, thing: 15 } as const;

const UPPER = 0.2;
const FORE = 0.2;
const THIGH = 0.3;
const SHIN = 0.28;
const SHOULDER: V3 = [0.185, 0.36, 0];
const HIP_X = 0.088;
const NECK = 0.42;
/** the hips of somebody on their feet: the legs all but straight. Lower than this everybody stands and walks in a crouch */
export const STAND = 0.624;
/** height of the top of the head above the hip when upright (labels) */
export const HEAD_TOP = NECK + 0.56;

/** gouache versions of the wardrobe colours; amber stays reserved for "someone waits for you" */
const SHIRT_FIX: Record<number, string> = { 1: '#c98267', 3: '#ddd0a4', 14: '#b08d70' };
const ACC_FIX: Record<number, string> = { 1: '#c07a62', 3: '#d8cda6' };
const soft = (hex: string): string => mixHex(hex, '#efe6d8', 0.14);

/** index into the pose list */
export const P = {
  hipY: 0, hipZ: 1, torsoX: 2, torsoY: 3, torsoZ: 4, headX: 5, headY: 6, headZ: 7,
  hlx: 8, hly: 9, hlz: 10, hrx: 11, hry: 12, hrz: 13,
  flx: 14, fly: 15, flz: 16, frx: 17, fry: 18, frz: 19,
  kneeOut: 20, blink: 21, laptop: 22, laptopY: 23, laptopZ: 24, paper: 25, mug: 26,
  /** one of these at a time: a folder in both hands, an open book, a sandwich in the right hand */
  folder: 27, book: 28, food: 29,
  /** 1 = the sheet of paper is in the left hand alone */
  one: 30,
  /** headphones on the head (who wears a pair anyway keeps their own) */
  phones: 31,
  /** in the right hand instead of the sandwich (`eatOf`) */
  apple: 32, riceBall: 33, cookie: 34, melon: 35, size: 36
} as const;
export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(P.size);

/** what a picnic basket gives: each has a model among the things (props.ts) and a place in the right hand */
export type Food = 'sandwich' | 'apple' | 'riceBall' | 'cookie' | 'melon';
const FOOD: Record<Food, number> = { sandwich: P.food, apple: P.apple, riceBall: P.riceBall, cookie: P.cookie, melon: P.melon };
/** whoever eats in this pose eats that: the sandwich of `eat` becomes another thing, as much of it as there was */
export function eatOf(p: Pose, food: Food): Pose {
  let most = 0;
  for (const i of Object.values(FOOD)) {
    most = Math.max(most, p[i]!);
    p[i] = 0;
  }
  p[FOOD[food]] = most;
  return p;
}

export type PoseName =
  | 'stand' | 'walk' | 'type' | 'think' | 'read' | 'raise' | 'error' | 'hold' | 'still' | 'rest' | 'nap' | 'mug'
  | 'lifted' // hangs in the air (the caller lifts the model), legs kicking
  | 'land' // both feet down, knees bent
  | 'dust' // pats the clothes
  | 'wave'
  | 'catch' // both arms up for the plane
  | 'unfold' // looks at the sheet that just came
  | 'bring' // walks with a sheet in the left hand
  | 'ask' // `raise` with a sheet in the left hand
  | 'waitSit' // the same after a long time: on the ground, whatever the seat, the hand half way up
  | 'carry' // walks with a folder in front; stands with it when the phase is 0
  | 'putDown' // bends over a table with the folder
  | 'photoA' | 'photoB' | 'photoC' | 'photoD' // cheerful, on their feet, looking up to the camera
  | 'bookRead'
  | 'eat' // a sandwich in the right hand
  // ---- v0.1.2 (docs/tasks/V012.md). Those of `ONCE` are played once: `ph` is the time since they began (s)
  | 'music' // headphones on (P.phones), the head nods, a hand and a foot tap
  | 'stretch' // arms up and back, a yawn
  | 'sky' // on the back in the grass, hands behind the head: whatever the seat
  | 'crouch' // squats and looks at something low in front: whatever the seat
  | 'point' // shows something ahead with the right arm; the head is the caller's (it looks at me)
  | 'talk' // says something with the hands
  | 'listen' // nods now and then
  | 'ponder' // chin on the hand, no laptop: over a chess board
  | 'chessMove' // reaches over the table and back; only at a table, `ponder` elsewhere
  | 'offer' // holds out the right hand with a cup in it (P.mug)
  | 'akimbo' // hands on the hips, the head up to the viewer
  | 'pluck' // takes something off somebody's head with the right hand
  | 'tiptoe' // walks on the toes, small steps, arms a little out; `ph` is the walking phase
  | 'cheer' // a small fist
  | 'relief' // wipes the forehead
  | 'lookUp' // hands behind the back, the head far up
  | 'toss' // throws something small ahead with the right hand, from low down
  | 'waveBig' // the whole arm
  | 'highFive' // the right hand up and forward to meet another one
  | 'scoot' // shuffles a little to the side while sitting; `stand` on the feet
  | 'sitBack'; // sits and looks around at ease: me on a bench; `stand` on the feet
export type SeatKind = 'stand' | 'bench' | 'table' | 'ground';

const S = Math.sin;

/** what is played once, and how long it takes (s): before 0 and after that the person just stands or sits */
export const ONCE = { stretch: 1.6, chessMove: 1.4, pluck: 1.0, cheer: 0.9, relief: 1.3, toss: 0.9, highFive: 0.8, scoot: 0.7 } as const satisfies Partial<Record<PoseName, number>>;
/** when in it the hand is where it is meant to be (s): the stone leaves it, the hands meet, the leaf is taken, the piece is set down */
export const MOMENT = { toss: 0.42, highFive: 0.36, pluck: 0.45, chessMove: 0.7 } as const;
/** … and where that is, for somebody of scale 1 who stands at the origin and looks along +z (at a table for the chess piece) */
export const HAND_AT = { toss: [-0.2, 0.86, 0.4], highFive: [-0.15, 1.3, 0.34], pluck: [-0.18, 1.24, 0.4], chessMove: [-0.08, 0.83, 0.68], offer: [-0.15, 0.93, 0.38] } as const satisfies Record<string, V3>;

/** 0 … 1, slow at both ends */
const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** up from `a` to `b`, there until `c`, down until `d` */
const there = (x: number, a: number, b: number, c: number, d: number): number => ease((x - a) / (b - a)) * (1 - ease((x - c) / (d - c)));

/** the wanted pose at time t (s); `ph` = walking phase (rad), or the time since a movement of `ONCE` began (s); `k` = the person's own rhythm */
export function poseAt(out: Pose, name: PoseName, seat: SeatKind, t: number, ph: number, k: number): Pose {
  if (name === 'chessMove' && seat !== 'table') name = 'ponder';
  if ((name === 'scoot' || name === 'sitBack') && seat === 'stand') name = 'stand';
  if (name === 'sky') seat = 'ground';
  if (name === 'tiptoe' || name === 'crouch') seat = 'stand';
  out.fill(0);
  const p = out;
  if (name === 'waitSit') seat = 'ground';
  p[P.blink] = (t * 0.27 + k) % 1 < 0.03 ? 0.12 : 1;
  const breathe = S(t * 1.7 + k * 9) * 0.006;
  // legs
  if (seat === 'ground') {
    p[P.hipY] = 0.13;
    p[P.flx] = -0.1; p[P.fly] = 0.07; p[P.flz] = 0.25;
    p[P.frx] = 0.1; p[P.fry] = 0.07; p[P.frz] = 0.3;
    p[P.kneeOut] = 1;
  } else if (seat === 'stand') {
    p[P.hipY] = STAND;
    p[P.flx] = 0.1; p[P.frx] = -0.1;
    p[P.fly] = p[P.fry] = 0.05;
  } else {
    p[P.hipY] = 0.52;
    p[P.flx] = 0.1; p[P.frx] = -0.1;
    p[P.fly] = p[P.fry] = 0.06;
    p[P.flz] = 0.3; p[P.frz] = 0.26;
  }
  const hy = p[P.hipY]!;
  // hands at rest: beside the body, or in the lap
  const hand = (l: V3, r: V3): void => {
    p[P.hlx] = l[0]; p[P.hly] = l[1]; p[P.hlz] = l[2];
    p[P.hrx] = r[0]; p[P.hry] = r[1]; p[P.hrz] = r[2];
  };
  if (seat === 'stand') hand([0.25, hy + 0.0, 0.05], [-0.25, hy + 0.0, 0.05]);
  else hand([0.1, hy + 0.1, 0.24], [-0.1, hy + 0.1, 0.24]);
  p[P.torsoX] = breathe;
  p[P.headX] = -breathe;
  const deskY = seat === 'table' ? 0.79 : seat === 'ground' ? 0.27 : 0.68;
  const deskZ = seat === 'table' ? 0.47 : seat === 'ground' ? 0.4 : 0.36;
  p[P.laptopY] = deskY;
  p[P.laptopZ] = deskZ;
  switch (name) {
    case 'tiptoe': {
      // short, careful steps, the weight high and forward, the hands out for balance
      const a = S(ph);
      const c = Math.cos(ph);
      p[P.hipY] = 0.615 + Math.abs(c) * 0.012;
      p[P.flz] = a * 0.12; p[P.fly] = 0.06 + Math.max(0, c) * 0.13;
      p[P.frz] = -a * 0.12; p[P.fry] = 0.06 + Math.max(0, -c) * 0.13;
      hand([0.41, 0.72 + a * 0.02, 0.05 - a * 0.05], [-0.41, 0.72 - a * 0.02, 0.05 + a * 0.05]);
      p[P.torsoX] = 0.13; p[P.torsoY] = -a * 0.05; p[P.torsoZ] = a * 0.035; p[P.headX] = 0.0; p[P.headY] = a * 0.04;
      break;
    }
    case 'walk':
    case 'bring':
    case 'carry': {
      if (name === 'carry') {
        p[P.folder] = 1;
        p[P.headX] = -0.04;
      }
      const both = (): void => hand([0.17, hy + 0.2, 0.27], [-0.17, hy + 0.2, 0.27]);
      if (name === 'carry' && ph === 0) {
        both();
        break;
      }
      const a = S(ph);
      const c = Math.cos(ph);
      // high over the leg that carries; sim/feet.ts brings the hips down as far as a long step needs
      p[P.hipY] = STAND - 0.012 + Math.abs(c) * 0.008;
      p[P.flz] = a * 0.21; p[P.fly] = 0.05 + Math.max(0, c) * 0.11;
      p[P.frz] = -a * 0.21; p[P.fry] = 0.05 + Math.max(0, -c) * 0.11;
      hand([0.235, 0.612 + Math.abs(a) * 0.036, 0.02 - a * 0.17], [-0.235, 0.612 + Math.abs(a) * 0.036, 0.02 + a * 0.17]);
      p[P.torsoX] = 0.06; p[P.torsoY] = -a * 0.1; p[P.headY] = a * 0.07;
      if (name === 'carry') {
        // both hands are full: less swing, the folder rides along
        p[P.torsoY] = -a * 0.04; p[P.torsoX] = 0;
        both();
        p[P.hly]! += Math.abs(c) * 0.012; p[P.hry]! += Math.abs(c) * 0.012;
      } else if (name === 'bring') {
        p[P.paper] = p[P.one] = 1;
        p[P.hlx] = 0.27; p[P.hly] = 0.78; p[P.hlz] = 0.2 - a * 0.04;
      }
      break;
    }
    case 'type': {
      const q = t * 11 + k * 20;
      p[P.laptop] = 1;
      p[P.torsoX] = 0.1; p[P.headX] = 0.13 + S(t * 0.7 + k * 5) * 0.03; p[P.headY] = S(t * 0.45 + k * 7) * 0.09;
      hand([0.085, deskY + 0.045 + Math.max(0, S(q)) * 0.03, deskZ - 0.07], [-0.085, deskY + 0.045 + Math.max(0, S(q + 2.2)) * 0.03, deskZ - 0.07]);
      break;
    }
    case 'think': {
      p[P.laptop] = 1;
      p[P.torsoX] = 0.05; p[P.headX] = -0.12 + S(t * 0.6 + k) * 0.03; p[P.headZ] = -0.13; p[P.headY] = 0.2 + S(t * 0.4 + k * 3) * 0.1;
      hand([0.08, deskY + 0.045, deskZ - 0.12], [-0.1, hy + NECK + 0.04, 0.24]);
      break;
    }
    case 'read': {
      p[P.paper] = 1; p[P.laptop] = seat === 'table' ? 1 : 0;
      p[P.torsoX] = 0.03; p[P.headX] = 0.2; p[P.headY] = S(t * 0.8 + k * 4) * 0.12;
      hand([0.13, hy + 0.25, 0.32], [-0.13, hy + 0.25, 0.32]);
      break;
    }
    case 'ask':
    case 'raise': {
      if (name === 'ask') {
        p[P.paper] = p[P.one] = 1;
        p[P.hlx] = 0.25; p[P.hly] = hy + 0.2; p[P.hlz] = 0.24;
      }
      const w = S(t * 4.2 + k) * 0.05;
      p[P.torsoZ] = 0.05; p[P.headX] = -0.08; p[P.headZ] = 0.05;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.43 + w, hy + SHOULDER[1] + 0.37, 0.05]);
      break;
    }
    case 'error': {
      p[P.laptop] = seat === 'stand' ? 0 : 1;
      p[P.headX] = 0.16; p[P.headZ] = 0.12 + S(t * 1.6) * 0.02; p[P.torsoX] = 0.05;
      hand([0.08, seat === 'stand' ? hy : deskY + 0.045, seat === 'stand' ? 0.05 : deskZ - 0.12], [-0.3 + S(t * 6) * 0.012, hy + NECK + 0.22, 0.05]);
      break;
    }
    case 'hold': {
      p[P.paper] = 1; p[P.laptop] = seat === 'table' ? 1 : 0;
      p[P.headX] = -0.05; p[P.headZ] = -0.05;
      hand([0.13, hy + 0.22, 0.29], [-0.13, hy + 0.22, 0.29]);
      break;
    }
    case 'still':
      p[P.laptop] = seat === 'stand' ? 0 : 1;
      p[P.torsoX] = 0.03; p[P.headX] = 0.07; p[P.blink] = 1;
      break;
    case 'nap':
      p[P.torsoX] = 0.1; p[P.headX] = 0.34 + S(t * 1.1 + k) * 0.03; p[P.headZ] = 0.16; p[P.blink] = 0.1;
      break;
    case 'mug': {
      const sip = Math.max(0, S(t * 0.5 + k * 11) - 0.86) * 7;
      p[P.mug] = 1; p[P.headY] = S(t * 0.33 + k * 5) * 0.35; p[P.headX] = -0.05 * sip;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.1, hy + 0.22 + sip * 0.17, 0.27 - sip * 0.02]);
      break;
    }
    case 'waitSit': {
      // it has been a while: the head leans, the hand is still up, only lower
      p[P.paper] = p[P.one] = 1;
      p[P.torsoX] = 0.07; p[P.headZ] = -0.14; p[P.headX] = -0.06; p[P.headY] = S(t * 0.5 + k * 6) * 0.14;
      hand([0.27, hy + 0.17, 0.27], [-0.37, hy + 0.56 + S(t * 1.4 + k * 3) * 0.022, 0.16]);
      break;
    }
    case 'lifted': {
      const a = S(t * 9 + k * 6);
      const swing = S(t * 3.1 + k * 6);
      p[P.blink] = 1;
      p[P.flx] = 0.11; p[P.frx] = -0.11;
      p[P.flz] = 0.05 + a * 0.2; p[P.frz] = 0.05 - a * 0.2;
      p[P.fly] = 0.1 + Math.max(0, -a) * 0.1; p[P.fry] = 0.1 + Math.max(0, a) * 0.1;
      p[P.torsoZ] = swing * 0.07; p[P.torsoX] = 0.06; p[P.headX] = 0.1; p[P.headY] = swing * 0.22; p[P.headZ] = -swing * 0.08;
      hand([0.44, hy + 0.42 + a * 0.05, 0.1], [-0.44, hy + 0.42 - a * 0.05, 0.1]);
      break;
    }
    case 'land':
      p[P.hipY] = 0.41; p[P.hipZ] = -0.05;
      p[P.flx] = 0.15; p[P.frx] = -0.15; p[P.flz] = 0.04; p[P.frz] = 0.0;
      p[P.torsoX] = 0.26; p[P.headX] = -0.12; p[P.blink] = 1;
      hand([0.45, 0.72, 0.16], [-0.45, 0.72, 0.16]);
      break;
    case 'dust': {
      // pat, pat: one hand, then the other
      const a = S(t * 11 + k);
      p[P.torsoX] = 0.17; p[P.headX] = 0.26; p[P.headY] = S(t * 2.75) * 0.22; p[P.torsoY] = S(t * 2.75) * 0.1;
      hand([0.21 + Math.max(0, a) * 0.09, hy + 0.05, 0.17], [-0.21 - Math.max(0, -a) * 0.09, hy + 0.05, 0.17]);
      break;
    }
    case 'wave': {
      const a = S(t * 8.5 + k);
      p[P.torsoZ] = 0.04; p[P.headZ] = -0.09; p[P.headX] = -0.06;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.42 + a * 0.09, hy + SHOULDER[1] + 0.27, 0.16]);
      break;
    }
    case 'catch':
      p[P.torsoX] = -0.06; p[P.headX] = -0.26; p[P.blink] = 1;
      if (seat === 'stand') {
        p[P.flz] = 0.07; p[P.frz] = -0.07;
      }
      hand([0.34, hy + 0.7 + S(t * 7) * 0.02, 0.17], [-0.34, hy + 0.7 + S(t * 7 + 1) * 0.02, 0.17]);
      break;
    case 'unfold':
      p[P.paper] = 1;
      p[P.torsoX] = 0.04; p[P.headX] = 0.24; p[P.headY] = S(t * 2.4 + k * 4) * 0.13;
      hand([0.14, hy + 0.2, 0.32], [-0.14, hy + 0.2, 0.32]);
      break;
    case 'putDown':
      p[P.folder] = 1;
      p[P.hipZ] = -0.05; p[P.torsoX] = 0.56; p[P.headX] = -0.18;
      p[P.flz] = 0.05; p[P.frz] = -0.08;
      hand([0.17, 0.82, 0.5], [-0.17, 0.82, 0.5]);
      break;
    case 'photoA': {
      // one hand high
      p[P.headX] = -0.2; p[P.headZ] = 0.1; p[P.torsoZ] = -0.05; p[P.torsoX] = 0;
      hand([0.27, hy + 0.03, 0.06], [-0.42 + S(t * 5 + k * 9) * 0.03, hy + SHOULDER[1] + 0.36, 0.08]);
      break;
    }
    case 'photoB':
      // hurray
      p[P.hipY] = hy - Math.abs(S(t * 3 + k * 9)) * 0.012;
      p[P.headX] = -0.24; p[P.torsoX] = -0.05;
      p[P.flx] = 0.13; p[P.frx] = -0.13;
      hand([0.45, hy + SHOULDER[1] + 0.32, 0.06], [-0.45, hy + SHOULDER[1] + 0.32, 0.06]);
      break;
    case 'photoC':
      // proud: both hands on the hips
      p[P.headX] = -0.17; p[P.headZ] = -0.16; p[P.torsoZ] = 0.06; p[P.torsoY] = 0.12;
      p[P.frz] = 0.07; p[P.frx] = -0.13;
      hand([0.24, hy + 0.1, 0.05], [-0.24, hy + 0.1, 0.05]);
      break;
    case 'photoD':
      // ta-da
      p[P.headX] = -0.2; p[P.headZ] = 0.13; p[P.torsoZ] = 0.05; p[P.torsoX] = 0.02;
      p[P.flx] = 0.17; p[P.frx] = -0.08; p[P.flz] = 0.07;
      hand([0.53, hy + 0.43, 0.14], [-0.53, hy + 0.36, 0.14]);
      break;
    case 'bookRead': {
      const u = (t * 0.11 + k) % 1; // now and then a page is turned
      const turn = u < 0.07 ? S((u / 0.07) * Math.PI) : 0;
      p[P.book] = 1;
      p[P.torsoX] = 0.05 + breathe; p[P.headX] = 0.25; p[P.headY] = S(t * 0.55 + k * 4) * 0.09;
      hand([0.13, hy + 0.19, 0.27], [-0.13 + turn * 0.12, hy + 0.19 + turn * 0.07, 0.27]);
      break;
    }
    case 'eat': {
      const bite = Math.max(0, S(t * 1.3 + k * 9));
      p[P.food] = 1;
      p[P.headX] = 0.05 + (1 - bite) * 0.03; p[P.headY] = S(t * 0.4 + k * 5) * 0.2 * (1 - bite);
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.13 + bite * 0.05, hy + 0.3 + bite * 0.13, 0.32 - bite * 0.03]);
      break;
    }
    case 'music': {
      const beat = t * 4.6 + k * 20;
      const nod = S(beat);
      p[P.phones] = 1;
      p[P.headX] = 0.07 + nod * 0.055; p[P.headZ] = S(beat / 2) * 0.05; p[P.headY] = S(t * 0.21 + k * 5) * 0.16;
      p[P.torsoZ] = S(beat / 2) * 0.018; p[P.blink] = (t * 0.09 + k) % 1 < 0.45 ? 0.1 : p[P.blink]!;
      // the right hand keeps time on the leg, the right toes on the ground
      const tap = Math.max(0, S(beat + 0.5)) * 0.035;
      if (seat === 'stand') hand([0.25, hy, 0.05], [-0.24, hy + 0.02 + tap, 0.1]);
      else hand([0.1, hy + 0.1, 0.24], [-0.12, hy + 0.11 + tap, 0.27]);
      p[P.fry]! += Math.max(0, -nod) * 0.03;
      break;
    }
    case 'stretch': {
      const u = there(ph, 0, 0.5, 1.0, ONCE.stretch);
      const rest: V3 = seat === 'stand' ? [0.25, hy, 0.05] : [0.1, hy + 0.1, 0.24];
      const up: V3 = [0.4 + S(t * 5) * 0.006, hy + 0.7, -0.03];
      const at = (i: 0 | 1 | 2): number => rest[i] + (up[i] - rest[i]) * u;
      // the hands go out sideways on the way up, not through the face
      const out = S(Math.min(1, u) * Math.PI) * 0.1;
      hand([at(0) + out, at(1), at(2)], [-at(0) - out, at(1), at(2)]);
      p[P.torsoX] = -0.13 * u; p[P.headX] = -0.24 * u; p[P.hipZ] = 0.02 * u;
      if (u > 0.3) p[P.blink] = 0.1;
      break;
    }
    case 'sky': {
      const sway = S(t * 0.23 + k * 6);
      p[P.hipY] = 0.165; p[P.kneeOut] = 0;
      p[P.flx] = 0.1; p[P.fly] = 0.07; p[P.flz] = 0.555;
      // one knee up, the foot flat
      p[P.frx] = -0.12; p[P.fry] = 0.065; p[P.frz] = 0.3;
      p[P.torsoX] = -1.45 + breathe * 2; p[P.headX] = 0.22 + sway * 0.03; p[P.headY] = sway * 0.12;
      hand([0.19, 0.25, -0.6], [-0.19, 0.25, -0.6]);
      break;
    }
    case 'crouch': {
      const look = S(t * 0.4 + k * 6);
      p[P.hipY] = 0.285; p[P.hipZ] = -0.15;
      p[P.flx] = 0.13; p[P.frx] = -0.13; p[P.flz] = 0.03; p[P.frz] = 0.0;
      p[P.fly] = p[P.fry] = 0.05;
      p[P.torsoX] = 0.46 + breathe; p[P.headX] = 0.12 + look * 0.03; p[P.headY] = look * 0.1; p[P.headZ] = 0.06;
      // the arms lie over the knees
      hand([0.09, 0.36, 0.25], [-0.14, 0.35, 0.24]);
      break;
    }
    case 'point': {
      const a = S(t * 2.2 + k * 3) * 0.012;
      p[P.torsoY] = 0.1; p[P.torsoX] = 0.04; p[P.headY] = 0;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.2, hy + 0.4 + a, 0.42]);
      break;
    }
    case 'talk': {
      // two hands that say something: one leads, the other follows, never in step
      const a = t * 2.6 + k * 20;
      const lead = S(a) * 0.5 + S(a * 0.37 + 1) * 0.5;
      const lap = seat === 'stand' ? 0.24 : 0.2;
      p[P.torsoX] = 0.03; p[P.headX] = -0.02 + S(a * 0.5) * 0.03; p[P.headZ] = S(a * 0.31) * 0.05; p[P.headY] = S(a * 0.23) * 0.08;
      hand([0.17 + S(a * 0.6 + 2) * 0.02, hy + lap + S(a * 0.6 + 2) * 0.02, 0.27], [-0.2 - lead * 0.04, hy + lap + 0.08 + lead * 0.05, 0.3 + Math.cos(a) * 0.02]);
      break;
    }
    case 'listen': {
      // two small nods, then a long while none
      const u = (t * 0.19 + k * 3) % 1;
      const nod = u < 0.16 ? S((u / 0.16) * Math.PI * 2) ** 2 * S((u / 0.16) * Math.PI) : 0;
      p[P.headX] = 0.02 + nod * 0.1; p[P.headZ] = -0.07; p[P.headY] = S(t * 0.27 + k * 4) * 0.04;
      p[P.torsoX] = 0.03;
      if (seat === 'stand') hand([0.1, hy + 0.06, 0.16], [-0.09, hy + 0.05, 0.17]);
      break;
    }
    case 'ponder': {
      const sway = S(t * 0.33 + k * 5);
      p[P.torsoX] = seat === 'stand' ? 0.05 : 0.14; p[P.headX] = 0.17 + sway * 0.02; p[P.headZ] = 0.1; p[P.headY] = sway * 0.06;
      // the chin in the right hand, the left arm under its elbow, or on the table
      const z = seat === 'stand' ? 0.24 : 0.28;
      const left: V3 = seat === 'table' ? [0.1, deskY + 0.03, deskZ - 0.1] : seat === 'stand' ? [-0.04, hy + 0.24, 0.18] : [0.1, hy + 0.1, 0.24];
      hand(left, [-0.06, hy + (seat === 'stand' ? 0.42 : 0.4), z]);
      break;
    }
    case 'chessMove': {
      // out to the board, the piece up and a little further, down, and back
      const out = there(ph, 0, 0.5, 0.85, ONCE.chessMove);
      const lift = there(ph, 0.3, 0.5, 0.58, MOMENT.chessMove) * 0.05;
      const [gx, gy, gz] = HAND_AT.chessMove;
      const from: V3 = [-0.1, hy + 0.1, 0.24];
      p[P.torsoX] = 0.14 + 0.36 * out; p[P.hipZ] = 0.04 * out; p[P.headX] = 0.17 - 0.2 * out; p[P.torsoY] = 0.1 * out;
      hand([0.1, deskY + 0.03, deskZ - 0.1], [from[0] + (gx - from[0]) * out, from[1] + (gy - from[1]) * out + lift + S(out * Math.PI) * 0.06, from[2] + (gz - from[2]) * out]);
      break;
    }
    case 'offer': {
      const a = S(t * 1.3 + k * 4) * 0.008;
      const [gx, gy, gz] = HAND_AT.offer;
      p[P.mug] = 1;
      p[P.torsoX] = 0.07; p[P.headX] = -0.03; p[P.headZ] = -0.06; p[P.headY] = 0;
      // the other hand has a cup of its own to hold
      hand([0.16, hy + 0.24, 0.25], [gx, gy - STAND + hy + a, gz]);
      break;
    }
    case 'akimbo': {
      p[P.headX] = -0.3; p[P.headZ] = 0.1 + S(t * 1.1 + k) * 0.015; p[P.headY] = 0; p[P.torsoX] = -0.03; p[P.torsoZ] = -0.03;
      if (seat === 'stand') {
        p[P.flx] = 0.15; p[P.frx] = -0.15;
      }
      hand([0.25, hy + 0.09, 0.03], [-0.25, hy + 0.09, 0.03]);
      break;
    }
    case 'pluck': {
      // up on the toes to the other one's hair, a pinch, and down again
      const up = there(ph, 0, MOMENT.pluck - 0.05, 0.6, ONCE.pluck);
      const [gx, gy, gz] = HAND_AT.pluck;
      const from: V3 = seat === 'stand' ? [-0.25, hy, 0.05] : [-0.1, hy + 0.1, 0.24];
      p[P.torsoX] = 0.16 * up; p[P.headX] = -0.14 * up; p[P.headY] = 0; p[P.torsoY] = 0.12 * up;
      if (seat === 'stand') p[P.hipY] = hy + 0.035 * up;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [from[0] + (gx - from[0]) * up, from[1] + (gy - STAND + hy - from[1]) * up, from[2] + (gz - from[2]) * up]);
      break;
    }
    case 'cheer': {
      // the fist comes up beside the chest and is pulled down a little: yes
      const up = there(ph, 0, 0.26, 0.56, ONCE.cheer);
      const pull = there(ph, 0.26, 0.38, 0.56, 0.8);
      const from: V3 = seat === 'stand' ? [-0.25, hy, 0.05] : [-0.1, hy + 0.1, 0.24];
      const to: V3 = [-0.31, hy + 0.47 - pull * 0.11, 0.19];
      p[P.torsoX] = 0.02 + pull * 0.07; p[P.headX] = pull * 0.12; p[P.torsoZ] = -0.03 * up;
      if (pull > 0.4) p[P.blink] = 0.12;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [from[0] + (to[0] - from[0]) * up, from[1] + (to[1] - from[1]) * up, from[2] + (to[2] - from[2]) * up]);
      break;
    }
    case 'relief': {
      // the back of the hand over the brow, from the eye out to the temple: the head comes to meet it (the arm is
      // short). Then the shoulders come down
      const up = there(ph, 0, 0.36, 0.86, ONCE.relief);
      const wipe = ease((ph - 0.36) / 0.5);
      const from: V3 = seat === 'stand' ? [-0.25, hy, 0.05] : [-0.1, hy + 0.1, 0.24];
      const to: V3 = [-0.215 - wipe * 0.1, hy + 0.67, 0.275 - wipe * 0.2];
      p[P.headX] = 0.14 * up; p[P.headY] = -0.32 * up; p[P.headZ] = 0.09 * up;
      p[P.torsoX] = 0.04 + 0.05 * there(ph, 0.7, 1.0, 1.1, ONCE.relief);
      if (up > 0.5) p[P.blink] = 0.1;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [from[0] + (to[0] - from[0]) * up, from[1] + (to[1] - from[1]) * up, from[2] + (to[2] - from[2]) * up]);
      break;
    }
    case 'lookUp': {
      const sway = S(t * 0.27 + k * 6);
      p[P.headX] = -0.56 + S(t * 0.4 + k) * 0.03; p[P.headY] = sway * 0.16; p[P.headZ] = sway * 0.04; p[P.torsoX] = -0.06;
      if (seat === 'stand') hand([0.07, hy + 0.03, -0.17], [-0.07, hy + 0.03, -0.17]);
      break;
    }
    case 'toss': {
      // back and low, then forward and open: the hand lets go at MOMENT.toss
      const back = there(ph, 0, 0.2, 0.24, MOMENT.toss);
      const fwd = there(ph, 0.2, MOMENT.toss, 0.56, ONCE.toss);
      const [gx, gy, gz] = HAND_AT.toss;
      const from: V3 = seat === 'stand' ? [-0.25, hy, 0.05] : [-0.1, hy + 0.1, 0.24];
      const wind: V3 = [-0.31, hy + 0.1, -0.2];
      const at = (i: 0 | 1 | 2, g: number): number => from[i] + (wind[i] - from[i]) * back + (g - from[i]) * fwd;
      p[P.torsoY] = -0.22 * back + 0.16 * fwd; p[P.torsoX] = 0.05 + 0.1 * fwd; p[P.headX] = -0.04 * fwd; p[P.headY] = 0;
      if (seat === 'stand') {
        p[P.flz] = 0.1; p[P.frz] = -0.08;
      }
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [at(0, gx), at(1, gy - STAND + hy), at(2, gz)]);
      break;
    }
    case 'waveBig': {
      const a = S(t * 6.2 + k);
      p[P.torsoZ] = 0.05 + a * 0.035; p[P.headZ] = -0.08; p[P.headX] = -0.1;
      if (seat === 'stand') p[P.hipY] = hy + Math.abs(a) * 0.012;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [-0.36 + a * 0.2, hy + SHOULDER[1] + 0.38 - Math.abs(a) * 0.05, 0.1]);
      break;
    }
    case 'highFive': {
      const up = there(ph, 0, MOMENT.highFive, MOMENT.highFive + 0.06, ONCE.highFive);
      const [gx, gy, gz] = HAND_AT.highFive;
      const from: V3 = seat === 'stand' ? [-0.25, hy, 0.05] : [-0.1, hy + 0.1, 0.24];
      p[P.torsoX] = 0.07 * up; p[P.torsoY] = 0.1 * up; p[P.headX] = -0.1 * up; p[P.headY] = 0;
      hand([p[P.hlx]!, p[P.hly]!, p[P.hlz]!], [from[0] + (gx - from[0]) * up, from[1] + (gy - STAND + hy - from[1]) * up, from[2] + (gz - from[2]) * up]);
      break;
    }
    case 'scoot': {
      // both hands on the seat, the weight off it for a moment, twice
      const on = there(ph, 0, 0.12, 0.58, ONCE.scoot);
      const hop = Math.abs(S((Math.min(Math.max(ph, 0), ONCE.scoot) / ONCE.scoot) * Math.PI * 2)) * on;
      p[P.hipY] = hy + hop * 0.03; p[P.torsoX] = 0.1 * on; p[P.headX] = 0.1 * on;
      const lap: V3 = [0.1, hy + 0.1, 0.24];
      const down: V3 = [0.27, hy - 0.04, 0.03];
      const at = (i: 0 | 1 | 2): number => lap[i] + (down[i] - lap[i]) * on;
      hand([at(0), at(1), at(2)], [-at(0), at(1), at(2)]);
      break;
    }
    case 'sitBack': {
      // at ease: leaning back, an arm along the back rest (on the grass: on both hands), looking around and up into the trees
      const a = t * 0.22 + k * 5;
      p[P.headY] = S(a) * 0.5 + S(a * 2.3 + 1) * 0.1; p[P.headX] = -0.06 - Math.max(0, S(a * 0.6 + 2)) * 0.16;
      if (seat === 'ground') {
        p[P.torsoX] = -0.3 + breathe; p[P.headX]! += 0.14;
        p[P.flz] = 0.42; p[P.frz] = 0.47; p[P.flx] = -0.04; p[P.frx] = 0.05; p[P.kneeOut] = 0.5;
        hand([0.24, 0.07, -0.25], [-0.24, 0.07, -0.25]);
      } else {
        p[P.torsoX] = (seat === 'bench' ? -0.1 : -0.05) + breathe; p[P.hipZ] = 0.02;
        p[P.flz] = 0.38; p[P.frz] = 0.3;
        // a table has no back to lay an arm on: that hand lies on the table
        hand(seat === 'bench' ? [0.37, hy + 0.3, -0.1] : [0.12, deskY + 0.03, deskZ - 0.12], [-0.11, hy + 0.1, 0.25]);
      }
      break;
    }
    case 'rest':
    case 'stand':
      p[P.headY] = S(t * 0.33 + k * 5) * 0.32;
      break;
  }
  return p;
}

/** a limb bone, into place `i` of `bones`: from joint `o` along `d` (its mesh hangs down -y) */
function limbBone(bones: Float32Array, i: number, o: V3, d: V3, fwd: V3): void {
  const y: V3 = [-d[0], -d[1], -d[2]];
  const f = dot(fwd, y);
  let z: V3 = [fwd[0] - y[0] * f, fwd[1] - y[1] * f, fwd[2] - y[2] * f];
  if (Math.hypot(z[0], z[1], z[2]) < 0.05) z = cross([1, 0, 0], y);
  z = norm(z);
  const x = cross(y, z);
  const at = i * 16;
  for (let k = 0; k < 3; k++) {
    bones[at + k] = x[k]!;
    bones[at + 4 + k] = y[k]!;
    bones[at + 8 + k] = z[k]!;
    bones[at + 12 + k] = o[k]!;
  }
  bones[at + 3] = bones[at + 7] = bones[at + 11] = 0;
  bones[at + 15] = 1;
}

/** two bones, `i` and the next one, from `s` to reach `t`; the joint bends toward `pole` */
function reach(bones: Float32Array, i: number, s: V3, t: V3, a: number, b: number, pole: V3, fwd: V3): void {
  let d = sub(t, s);
  const len = Math.min(Math.max(Math.hypot(d[0], d[1], d[2]), 0.04), (a + b) * 0.998);
  d = norm(d);
  const c = (a * a + len * len - b * b) / (2 * a * len);
  const h = Math.sqrt(Math.max(0, 1 - c * c)) * a;
  const k = dot(pole, d);
  const side = norm([pole[0] - d[0] * k, pole[1] - d[1] * k, pole[2] - d[2] * k]);
  const m: V3 = [s[0] + d[0] * c * a + side[0] * h, s[1] + d[1] * c * a + side[1] * h, s[2] + d[2] * c * a + side[2] * h];
  const e: V3 = [s[0] + d[0] * len, s[1] + d[1] * len, s[2] + d[2] * len];
  limbBone(bones, i, s, norm(sub(m, s)), fwd);
  limbBone(bones, i + 1, m, norm(sub(e, m)), fwd);
}

/**
 * Where the elbow goes for a hand at `h`: back for an arm that hangs or swings, out for a hand on the hip, down in front
 * of the chest, out to the side above the shoulder. One runs into the other, so an arm that is raised never flips over on the way.
 */
function elbow(s: V3, h: V3, side: 1 | -1): V3 {
  const up = ease((h[1] - s[1]) / 0.22);
  const front = ease((h[2] - s[2] - 0.08) / 0.16) * (1 - up);
  // (a hand that swings by goes as high, but not beside the body)
  const hip = ease((h[1] - s[1] + 0.345) / 0.055) * (1 - ease((Math.abs(h[2] - s[2]) - 0.05) / 0.07));
  const mix = (hang: number, bent: number, before: number, above: number): number => {
    const rest = hang + (bent - hang) * hip;
    return (rest + (before - rest) * front) * (1 - up) + above * up;
  };
  return [side * mix(0.22, 0.7, 0.3, 1), mix(-0.2, -0.6, -1, -0.1), mix(-1, -0.5, -0.15, -0.1)];
}

/**
 * There is one bone for the folder, the book, what is eaten and the headphones: they lie `FAR` from
 * each other, and the bone brings the one that is wanted to the hands or onto the head. The others stay
 * far outside of any picture.
 */
const FAR = 400;
/** the sandwich first, then the rest of the basket: they lie at 2, then 4, 5, 6, 7 times `FAR`; the headphones at 3 */
const FOODS = [P.food, P.apple, P.riceBall, P.cookie, P.melon] as const;
const GONE = trs(0, -50, 0, 0, 0, 0, 0.0001);

/** worked in again and again: everybody gets new bones in every picture */
const [hip, torso, head, one, both] = Array.from({ length: 5 }, () => new Float32Array(16)) as [M4, M4, M4, M4, M4];
/** fill `bones` (MAX_BONES matrices) from a pose */
export function setBones(bones: Float32Array, p: Pose): void {
  const put = (i: number, m: M4): void => bones.set(m, i * 16);
  trs(0, p[P.hipY]!, p[P.hipZ]!, 0, 0, 0, 1, 1, hip);
  mul(hip, trs(0, 0.02, 0, p[P.torsoY]!, p[P.torsoX]!, p[P.torsoZ]!, 1, 1, one), torso);
  mul(torso, trs(0, NECK, 0, p[P.headY]!, p[P.headX]!, p[P.headZ]!, 1, 1, one), head);
  put(B.hip, hip);
  put(B.torso, torso);
  put(B.head, head);
  put(B.eyes, mul(head, trs(0, 0.245, 0, 0, 0, 0, 1, Math.max(0.08, p[P.blink]!), one), both));
  const sl = apply(torso, SHOULDER[0], SHOULDER[1], SHOULDER[2]);
  const sr = apply(torso, -SHOULDER[0], SHOULDER[1], SHOULDER[2]);
  const hr: V3 = [p[P.hrx]!, p[P.hry]!, p[P.hrz]!];
  const hl: V3 = [p[P.hlx]!, p[P.hly]!, p[P.hlz]!];
  reach(bones, B.armL, sl, hl, UPPER, FORE, elbow(sl, hl, 1), [0, 0.3, 1]);
  reach(bones, B.armR, sr, hr, UPPER, FORE, elbow(sr, hr, -1), [0, 0.3, 1]);
  const o = p[P.kneeOut]!;
  const hipL = apply(hip, HIP_X, 0, 0);
  const hipR = apply(hip, -HIP_X, 0, 0);
  reach(bones, B.thighL, hipL, [p[P.flx]!, p[P.fly]!, p[P.flz]!], THIGH, SHIN, [o * 1.2, 0.5, 1 - o * 0.5], [o * 0.4, 0.2, 1]);
  reach(bones, B.thighR, hipR, [p[P.frx]!, p[P.fry]!, p[P.frz]!], THIGH, SHIN, [-o * 1.2, 0.5, 1 - o * 0.5], [-o * 0.4, 0.2, 1]);
  const s = (v: number): number => (v > 0.98 ? 1 : v);
  put(B.laptop, p[P.laptop]! > 0.03 ? trs(0, p[P.laptopY]!, p[P.laptopZ]!, 0, 0, 0, s(p[P.laptop]!), undefined, one) : GONE);
  // between the hands, or in the left one: q goes from the middle to that hand
  const q = 0.5 + p[P.one]! / 2;
  const mid = (i: 0 | 1 | 2): number => hl[i] * q + hr[i] * (1 - q);
  put(B.paper, p[P.paper]! > 0.03 ? trs(mid(0), mid(1) + 0.07, mid(2) + 0.03, 0, -0.35, p[P.one]! * -0.12, s(p[P.paper]!), undefined, one) : GONE);
  put(B.mug, p[P.mug]! > 0.03 ? trs(p[P.hrx]!, p[P.hry]! + 0.02, p[P.hrz]! + 0.06, 0, 0, 0, s(p[P.mug]!), undefined, one) : GONE);
  const [folder, book, phones] = [p[P.folder]!, p[P.book]!, p[P.phones]!];
  let food = 0;
  let which = 0;
  for (let i = 0; i < FOODS.length; i++) {
    if (p[FOODS[i]!]! <= food) continue;
    food = p[FOODS[i]!]!;
    which = i;
  }
  const most = Math.max(folder, book, food, phones);
  if (most <= 0.03) put(B.thing, GONE);
  else if (folder === most) put(B.thing, trs(mid(0), mid(1) + 0.035, mid(2) + 0.025, 0, Math.max(0, 1.05 - p[P.torsoX]! * 1.9), 0, s(most)));
  else if (book === most) put(B.thing, mul(trs(0, hl[1] + 0.05, hl[2] + 0.02, 0, -1.1, 0, s(most)), trs(-FAR, 0, 0)));
  // what is left of it goes on lying on the hand
  else if (food === most) put(B.thing, mul(trs(hr[0] + 0.012, hr[1] + 0.1 - (1 - s(most)) * 0.065, hr[2] + 0.012, 0.2, 0, 0, s(most)), trs(-(which ? 3 + which : 2) * FAR, 0, 0)));
  else put(B.thing, mul(head, mul(trs(0, 0, 0, 0, 0, 0, s(most), undefined, one), trs(-3 * FAR, 0, 0), both), both));
  for (let i = B.thing + 1; i < MAX_BONES; i++) put(i, GONE);
}

/**
 * Part of a ball from the top down to `limit`, its edge folded inward: without the fold the ink
 * has nothing to hold on to where the shell ends, and comes off when seen from behind.
 */
function shell(m: Mesher, c: V3, r: V3, col: string, nLon: number, nLat: number, limit: (phi: number) => number): void {
  // of the rows it really gets (fewer from afar), the last one is the fold
  const rows = m.rows(nLat + 1, Math.max(...r), true);
  const more = rows / (rows - 1);
  m.ball(c[0], c[1], c[2], r[0], r[1], r[2], col, {
    nLon,
    nLat: nLat + 1,
    limit: (phi) => limit(phi) * more,
    bump: (th, phi) => (th > limit(phi > Math.PI ? phi - Math.PI * 2 : phi) * (more + 1) * 0.5 ? 0.2 : 1)
  });
}

/** thin lines on the hair, front and sides; the front ones end above the fringe */
function strands(m: Mesher, c: number, r: number, col: string): void {
  for (const [phi, from, to] of [[-0.62, 0.3, 0.78], [-0.28, 0.42, 0.72], [0.22, 0.34, 0.74], [0.66, 0.26, 0.8], [1.35, 0.5, 1.2], [-1.35, 0.5, 1.2], [2.3, 0.6, 1.4], [-2.3, 0.6, 1.4], [3.1, 0.7, 1.5]] as const) {
    m.line(Array.from({ length: 9 }, (_, i): V3 => {
      const th = from + ((to - from) * i) / 8;
      const p = phi + Math.sin((i / 8) * Math.PI) * 0.07;
      const k = r + 0.006;
      return [Math.sin(p) * Math.sin(th) * 0.272 * k, c + Math.cos(th) * 0.268 * k, Math.cos(p) * Math.sin(th) * 0.262 * k - 0.012];
    }), 0.9, col, 0.8);
  }
}

function hair(m: Mesher, a: Appearance, col: string): void {
  const c = 0.255;
  const cap = (front: number, side: number, back: number, r = 1.07): void =>
    shell(m, [0, c + 0.008, -0.012], [0.272 * r, 0.268 * r, 0.262 * r], col, 48, 13, (phi) => {
      const q = Math.abs(phi) / Math.PI;
      const s = q < 0.5 ? front + (side - front) * ease((q - 0.17) / 0.23) : side + (back - side) * ease((q - 0.5) / 0.5);
      return s + Math.sin(phi * 5 + 0.6) * 0.055 * (1 - ease((q - 0.18) / 0.14));
    });
  const hat = a.accessory === 'cap' || a.accessory === 'beanie';
  // a few strands, combed from the crown down to the fringe
  if (!hat && a.hairStyle !== 'bald' && a.hairStyle !== 'curly') strands(m, c + 0.008, a.hairStyle === 'bob' ? 1.1 : 1.07, mixHex(col, INK, 0.3));
  switch (a.hairStyle) {
    case 'bald':
      return;
    case 'long':
      cap(1.0, 1.95, 2.2);
      m.ball(0, 0.06, -0.15, 0.235, 0.27, 0.12, col, { nLon: 26, nLat: 13 });
      m.ball(0.225, 0.13, -0.03, 0.06, 0.19, 0.09, col, { nLon: 20, nLat: 14 });
      m.ball(-0.225, 0.13, -0.03, 0.06, 0.19, 0.09, col, { nLon: 20, nLat: 14 });
      break;
    case 'bob':
      cap(1.02, 2.15, 2.25, 1.1);
      m.ball(0.21, 0.14, 0.0, 0.085, 0.13, 0.14, col, { nLon: 20, nLat: 14 });
      m.ball(-0.21, 0.14, 0.0, 0.085, 0.13, 0.14, col, { nLon: 20, nLat: 14 });
      break;
    case 'bun':
      cap(0.98, 1.65, 2.05);
      if (!hat) m.ball(0, 0.56, -0.06, 0.115, 0.1, 0.11, col, { nLon: 24, nLat: 16 });
      break;
    case 'ponytail':
      cap(0.98, 1.65, 2.05);
      // high and to one side: seen from the front as well
      m.ball(0.155, 0.39, -0.205, 0.05, 0.05, 0.05, mixHex(col, INK, 0.35), { nLon: 18, nLat: 12 });
      // it swings out and falls, full in the middle, to a tip that turns up a little
      m.hose([[0.165, 0.39, -0.215], [0.195, 0.395, -0.25], [0.228, 0.365, -0.28], [0.25, 0.31, -0.298], [0.26, 0.245, -0.302], [0.26, 0.18, -0.297], [0.256, 0.125, -0.287], [0.262, 0.085, -0.28]], [0.032, 0.05, 0.063, 0.069, 0.066, 0.052, 0.032, 0.01], col, 18, 2);
      break;
    case 'curly': {
      cap(0.95, 1.75, 2.1);
      const n = hat ? 0 : 13;
      for (let i = 0; i < n; i++) {
        const u = (i * 2.399) % (Math.PI * 2);
        const th = 0.25 + (i / n) * 1.25;
        if (Math.cos(u) > 0.35 && th > 0.95) continue;
        m.ball(Math.sin(u) * Math.sin(th) * 0.24, c + Math.cos(th) * 0.25, Math.cos(u) * Math.sin(th) * 0.23 - 0.02, 0.098, 0.092, 0.098, col, { nLon: 15, nLat: 9 });
      }
      break;
    }
    case 'spiky': {
      cap(0.92, 1.6, 1.95);
      if (hat) break;
      const spike = (x: number, y: number, z: number, rx: number, rz: number): void => {
        m.at(x, y, z, () => m.tube([{ y: -0.03, rx: 0.088 }, { y: 0.02, rx: 0.08 }, { y: 0.06, rx: 0.064 }, { y: 0.1, rx: 0.044 }, { y: 0.14, rx: 0.022 }, { y: 0.17, rx: 0.005 }], col, { n: 18, capTop: false, capBottom: false }), 0, rx, rz);
      };
      spike(0, 0.47, 0.08, 0.55, 0); spike(0.11, 0.47, 0.02, 0.25, -0.5); spike(-0.11, 0.47, 0.02, 0.25, 0.5);
      spike(0.04, 0.5, -0.07, -0.25, -0.2); spike(-0.08, 0.47, -0.12, -0.5, 0.3); spike(0.12, 0.42, -0.12, -0.5, -0.6);
      break;
    }
    default:
      cap(0.94, 1.55, 1.95);
      if (!hat) m.ball(0.06, 0.475, 0.1, 0.15, 0.065, 0.13, col, { nLon: 24, nLat: 14 });
  }
}

function accessory(m: Mesher, a: Appearance, acc: string): void {
  const ring = (x: number, r: number): V3[] => Array.from({ length: 33 }, (_, i): V3 => [x + Math.cos((i / 32) * 6.2832) * r, 0.243 + Math.sin((i / 32) * 6.2832) * r, 0.268]);
  switch (a.accessory) {
    case 'glasses':
    case 'shades':
      if (a.accessory === 'shades') for (const x of [0.098, -0.098]) m.ball(x, 0.243, 0.245, 0.07, 0.052, 0.03, '#3a3a46', { nLon: 24, nLat: 12 });
      else for (const x of [0.098, -0.098]) m.line(ring(x, 0.066), 1.25, '#4a4038');
      m.line([[-0.03, 0.25, 0.272], [0.03, 0.25, 0.272]], 1.2, '#4a4038');
      m.line([[0.164, 0.25, 0.262], [0.27, 0.262, 0.03]], 1.1, '#4a4038');
      m.line([[-0.164, 0.25, 0.262], [-0.27, 0.262, 0.03]], 1.1, '#4a4038');
      break;
    case 'headphones': {
      const arc = Array.from({ length: 25 }, (_, i): V3 => [Math.cos((i / 24) * Math.PI) * 0.3, 0.26 + Math.sin((i / 24) * Math.PI) * 0.31, -0.01]);
      m.hose(arc, arc.map(() => 0.023), acc, 9);
      for (const x of [0.29, -0.29]) m.ball(x, 0.24, 0, 0.05, 0.095, 0.085, acc, { nLon: 20, nLat: 14 });
      break;
    }
    case 'cap':
      shell(m, [0, 0.275, -0.012], [0.3, 0.29, 0.292], acc, 36, 11, () => 1.22);
      m.at(0, 0.375, 0.2, () => m.ball(0, 0, 0.09, 0.2, 0.022, 0.16, acc, { nLon: 32, nLat: 12 }), 0, 0.16);
      break;
    case 'beanie':
      shell(m, [0, 0.265, -0.014], [0.302, 0.315, 0.294], acc, 36, 11, () => 1.2);
      m.at(0, 0.375, -0.014, () => m.tube([{ y: -0.04, rx: 0.292, rz: 0.284 }, { y: 0.0, rx: 0.306, rz: 0.298 }, { y: 0.045, rx: 0.262, rz: 0.254 }], mixHex(acc, '#ffffff', 0.25), { n: 44, capTop: false, capBottom: false }));
      m.ball(0, 0.6, -0.014, 0.06, 0.055, 0.06, '#f3ede0', { nLon: 20, nLat: 14 });
      break;
    case 'bow': {
      // on top of the hair, also of thick hair
      const r = a.hairStyle === 'curly' ? 0.37 : a.hairStyle === 'bald' ? 0.28 : a.hairStyle === 'bob' ? 0.335 : 0.32;
      m.at(r * 0.52, 0.263 + r * 0.8, r * 0.3, () => {
        m.ball(0.065, 0, 0, 0.07, 0.05, 0.03, acc, { nLon: 18, nLat: 12 });
        m.ball(-0.065, 0, 0, 0.07, 0.05, 0.03, acc, { nLon: 18, nLat: 12 });
        m.ball(0, 0, 0.015, 0.027, 0.03, 0.028, acc, { nLon: 16, nLat: 10 });
      }, 0.4, 0, -0.5);
      break;
    }
    default:
  }
}

/** a small pair over the head, whatever is on it: in the head's own space */
function phones(m: Mesher, a: Appearance): void {
  const hat = a.accessory === 'cap' || a.accessory === 'beanie';
  const curly = a.hairStyle === 'curly' && !hat;
  // over the hair and the hat, the cups on the ears
  const x = curly ? 0.335 : a.hairStyle === 'bob' ? 0.315 : hat ? 0.312 : 0.298;
  const top = curly ? 0.375 : a.accessory === 'beanie' ? 0.35 : hat || a.hairStyle === 'bob' ? 0.335 : 0.318;
  // a bun sits where the band would: the band goes in front of it
  const lean = a.hairStyle === 'bun' && !hat ? 0.3 : 0.06;
  const [band, cup, pad] = ['#7d8ea3', '#8fa1b5', '#f1ebdf'];
  m.at(0, 0.235, 0, () => {
    const arc = Array.from({ length: 13 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI) * x, Math.sin((i / 12) * Math.PI) * top, 0]);
    m.hose(arc, arc.map(() => 0.017), band, 7);
    for (const s of [1, -1]) {
      m.ball(s * (x - 0.012), 0, 0, 0.03, 0.07, 0.062, pad, { nLon: 10, nLat: 7 });
      m.ball(s * (x + 0.012), 0, 0, 0.03, 0.078, 0.07, cup, { nLon: 10, nLat: 7 });
    }
  }, 0, lean);
}

/** lying open, the reader at -z */
function openBook(m: Mesher, cover: string): void {
  for (const s of [1, -1])
    m.at(0, 0, 0, () => {
      m.box(s * 0.078, -0.004, 0, 0.156, 0.01, 0.216, cover, { ink: 0.8 });
      m.box(s * 0.071, 0.01, 0, 0.142, 0.018, 0.196, '#fffdf6', { ink: 0 });
      for (let i = 0; i < 4; i++) m.line([[s * 0.025, 0.02, 0.06 - i * 0.038], [s * (i === 3 ? 0.08 : 0.12), 0.02, 0.06 - i * 0.038]], 0.8, '#9aa3ad');
    }, 0, 0, s * 0.24);
}

/** the cheeks are full, the chin is a little narrower; the face itself, where eyes and mouth lie, stays as it is */
const jaw = (th: number, phi: number): number => {
  const t = Math.min(1, Math.max(0, (th - 1.65) / 0.9));
  return 1 - 0.055 * Math.sin(phi) ** 2 * t * t * (3 - 2 * t);
};
/** the end of a sleeve */
function cuff(m: Mesher, y: number, r: number, col: string): void {
  m.tube([{ y: y - 0.004, rx: r - 0.006 }, { y, rx: r + 0.002 }, { y: y + 0.02, rx: r + 0.006 }, { y: y + 0.027, rx: r - 0.002 }], col, { n: 20 });
}
/** a hand that hangs: a palm, fingers a little bent forward, and a thumb toward the front and the middle. None of it leaves the place of a ball of 5 cm: what is held begins there, and nothing may come through it */
function hand(m: Mesher, s: 1 | -1, skin: string): void {
  m.at(0, -FORE, 0, () => {
    m.ball(0, 0.012, 0, 0.042, 0.04, 0.045, skin, { nLon: 16, nLat: 10 });
    m.at(0, -0.013, 0.001, () => m.ball(0, 0, 0, 0.037, 0.0375, 0.041, skin, { nLon: 16, nLat: 10 }), 0, -0.2);
    m.hose([[-s * 0.018, 0.027, 0.012], [-s * 0.032, 0.013, 0.018], [-s * 0.037, -0.004, 0.022], [-s * 0.034, -0.018, 0.023]], [0.017, 0.0165, 0.015, 0.0115], skin, 10, 2);
  });
}
/** a sole, a toe cap, and the opening the leg stands in; it ends where the ground begins */
function shoeOn(m: Mesher, col: string, pants: string): void {
  // the shin of who stands leans back over the heel: with the toes a little up the sole does not go into the lawn
  m.at(0, -SHIN + 0.006, 0, () => {
    const sole = mixHex(col, '#fff8ea', 0.62);
    m.tube([{ y: -0.056, rx: 0.06, rz: 0.108, cz: 0.045 }, { y: -0.05, rx: 0.066, rz: 0.115, cz: 0.045 }, { y: -0.034, rx: 0.067, rz: 0.116, cz: 0.045 }, { y: -0.03, rx: 0.063, rz: 0.112, cz: 0.045 }], sole, { n: 24 });
    m.tube(
      [{ y: -0.032, rx: 0.061, rz: 0.109, cz: 0.045 }, { y: -0.018, rx: 0.063, rz: 0.108, cz: 0.043 }, { y: 0.0, rx: 0.061, rz: 0.097, cz: 0.034 }, { y: 0.016, rx: 0.056, rz: 0.08, cz: 0.02 }, { y: 0.032, rx: 0.051, rz: 0.063, cz: 0.007 }, { y: 0.05, rx: 0.048, rz: 0.052, cz: 0 }],
      col,
      { n: 24 }
    );
    for (const [y, z, w] of [[0.013, 0.105, 0.026], [0.029, 0.077, 0.024]] as const) m.line([[-w, y - 0.004, z - 0.006], [0, y + 0.002, z + 0.003], [w, y - 0.004, z - 0.006]], 1.1, sole);
    m.tube([{ y: 0.022, rx: 0.056 }, { y: 0.027, rx: 0.063 }, { y: 0.046, rx: 0.064 }, { y: 0.052, rx: 0.058 }], mixHex(pants, INK, 0.14), { n: 22 });
  }, 0, -0.075);
}
/** open, its keys toward -z */
function laptopOn(m: Mesher): void {
  m.slab(0, 0.008, 0, 0.36, 0.018, 0.25, 0.022, '#d9dadb', { top: '#cfd1d5', soft: 0.005 });
  const y = 0.0178;
  const key = (x: number, z: number, w: number, d: number, col: string): void => m.quad([x - w / 2, y, z - d / 2], [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], col);
  for (let k = 0; k < 4; k++) for (let i = 0; i < 10; i++) key((i - 4.5) * 0.0295, 0.06 - k * 0.029, 0.024, 0.0225, '#7d818e');
  key(0, -0.056, 0.15, 0.0225, '#7d818e');
  for (const x of [-0.103, 0.103]) key(x, -0.056, 0.04, 0.0225, '#7d818e');
  key(0, -0.095, 0.11, 0.044, '#bfc2c8');
  m.at(0, 0.016, 0.125, () => {
    m.at(0, 0.12, 0.004, () => m.slab(0, 0, 0, 0.36, 0.014, 0.235, 0.022, '#e4e3df', { soft: 0.004 }), 0, Math.PI / 2);
    m.quad([0.163, 0.018, -0.0038], [-0.163, 0.018, -0.0038], [-0.163, 0.224, -0.0038], [0.163, 0.224, -0.0038], '#4b505c');
    m.quad([0.155, 0.026, -0.0045], [-0.155, 0.026, -0.0045], [-0.155, 0.216, -0.0045], [0.155, 0.216, -0.0045], '#7fb0c4');
    m.outline = 0;
    m.ball(0, 0.125, 0.011, 0.022, 0.022, 0.004, '#8fb09a', { nLon: 18, nLat: 10 });
    m.outline = 1;
  }, 0, 0.3);
}

/** the model of a look; `helper` = a subagent (smaller scale is the caller's, badge is ours) */
export const personMesh = (a: Appearance): MeshData => atOnce(personSteps(a));
/** … piece by piece (later.ts) */
export function* personSteps(a: Appearance): Generator<void, MeshData> {
  const near = yield* shape(a, 0);
  yield;
  const { verts } = yield* shape(a, AFAR);
  return { ...near, verts: outsideIn(near.verts), afar: outsideIn(verts), held: HELD };
}
/**
 * What is made last lies outside: the hair over the head, the head over the neck. Drawn first, it
 * spares the card the paint of everything it hides
 */
function outsideIn(v: Float32Array): Float32Array {
  const size = 3 * VERT;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += size) out.set(v.subarray(i, i + size), v.length - size - i);
  return out;
}
function* shape(a: Appearance, bend: number): Generator<void, MeshData> {
  const rnd = mulberry32(a.seed ^ 0x51a7);
  const m = new Mesher(rnd, bend);
  const skin = mixHex(SKIN_TONES[a.skin]![0], '#fff3e4', 0.08);
  const hairC = soft(a.hair === 4 ? '#c57a4c' : a.hair === 5 ? '#dcc795' : HAIR_COLORS[a.hair]![0]);
  const shirt = soft(SHIRT_FIX[a.shirt] ?? SHIRT_COLORS[a.shirt]![0]);
  const pants = soft(PANTS_COLORS[a.pants]![0]);
  const shoe = soft(SHOE_COLORS[a.shoes]![0]);
  const acc = soft(ACC_FIX[a.accColor] ?? ACCESSORY_COLORS[a.accColor]![0]);
  const style = Math.floor(rnd() * 4); // 0 tee, 1 long sleeves, 2 stripes, 3 hoodie
  const light = mixHex(shirt, '#ffffff', 0.45);
  const long = style !== 0;

  m.bone = B.hip;
  m.tube([{ y: -0.092, rx: 0.09, rz: 0.08 }, { y: -0.085, rx: 0.12, rz: 0.1 }, { y: -0.068, rx: 0.147, rz: 0.118 }, { y: -0.04, rx: 0.165, rz: 0.13 }, { y: 0.05, rx: 0.165, rz: 0.13 }], pants, { n: 24 });

  m.bone = B.torso;
  m.tube(
    [
      { y: -0.02, rx: 0.178, rz: 0.142 }, { y: 0.05, rx: 0.186, rz: 0.146 }, { y: 0.12, rx: 0.186, rz: 0.146 }, { y: 0.19, rx: 0.184, rz: 0.142 },
      { y: 0.26, rx: 0.179, rz: 0.136 }, { y: 0.3, rx: 0.1735, rz: 0.131 }, { y: 0.33, rx: 0.165, rz: 0.124 }, { y: 0.36, rx: 0.149, rz: 0.114 }, { y: 0.385, rx: 0.125, rz: 0.1 }, { y: 0.415, rx: 0.07, rz: 0.066 }
    ],
    (y) => (style === 2 && Math.round(y / 0.07) % 2 === 0 ? light : shirt),
    { n: 32 }
  );
  // where the cloth ends: a hem below, a collar around the neck
  const seam = mixHex(shirt, '#40343a', 0.16);
  m.outline = 0.7;
  m.tube([{ y: -0.024, rx: 0.176, rz: 0.14 }, { y: -0.018, rx: 0.185, rz: 0.149 }, { y: 0.004, rx: 0.187, rz: 0.15 }, { y: 0.01, rx: 0.18, rz: 0.144 }], seam, { n: 32, capTop: false, capBottom: false });
  if (style !== 3) m.tube([{ y: 0.374, rx: 0.129, rz: 0.101 }, { y: 0.381, rx: 0.131, rz: 0.106 }, { y: 0.397, rx: 0.119, rz: 0.098 }, { y: 0.414, rx: 0.095, rz: 0.083 }, { y: 0.421, rx: 0.08, rz: 0.072 }], style === 2 ? shirt : seam, { n: 28, capTop: false, capBottom: false });
  m.outline = 1;
  if (style === 3) {
    m.ball(0, 0.375, -0.06, 0.155, 0.065, 0.12, mixHex(shirt, '#40343a', 0.12), { nLon: 28, nLat: 14 });
    m.line([[0.05, 0.36, 0.112], [0.055, 0.26, 0.143]], 1, '#fbf6ea');
    m.line([[-0.05, 0.36, 0.112], [-0.055, 0.25, 0.143]], 1, '#fbf6ea');
  }
  if (a.intern) {
    m.line([[0.09, 0.4, 0.07], [0.05, 0.28, 0.135], [0, 0.19, 0.15], [-0.05, 0.28, 0.135], [-0.09, 0.4, 0.07]], 1.5, '#5f8fb0');
    m.box(0, 0.145, 0.155, 0.085, 0.1, 0.012, '#fdfaf2', { ink: 0.8 });
  }
  m.limb([0, 0.37, 0], [0, 0.46, 0], 0.056, 0.056, skin, 16);

  yield;
  for (const s of [1, -1]) {
    m.bone = s > 0 ? B.armL : B.armR;
    m.limb([0, 0.0, 0], [0, -UPPER * (long ? 1 : 0.62), 0], 0.066, long ? 0.054 : 0.063, shirt, 16);
    if (!long) {
      m.limb([0, -0.08, 0], [0, -UPPER, 0], 0.046, 0.044, skin, 14);
      cuff(m, -UPPER * 0.62 - 0.036, 0.055, seam);
    }
    m.bone = s > 0 ? B.foreL : B.foreR;
    if (long) {
      m.limb([0, 0, 0], [0, -FORE * 0.62, 0], 0.054, 0.05, shirt, 16);
      cuff(m, -FORE * 0.62 - 0.04, 0.043, seam);
    }
    m.limb([0, long ? -0.12 : 0, 0], [0, -FORE + 0.02, 0], long ? 0.033 : 0.044, 0.032, skin, 14);
    hand(m, s as 1 | -1, skin);
    m.bone = s > 0 ? B.thighL : B.thighR;
    m.limb([0, 0, 0], [0, -THIGH, 0], 0.088, 0.07, pants, 18);
    m.bone = s > 0 ? B.shinL : B.shinR;
    m.limb([0, 0, 0], [0, -SHIN + 0.055, 0], 0.07, 0.056, pants, 18);
    shoeOn(m, shoe, pants);
  }

  yield;
  // head
  m.bone = B.head;
  m.ball(0, 0.255, 0, 0.272, 0.262, 0.258, skin, { nLon: 40, nLat: 22, bump: jaw });
  if (a.hairStyle !== 'long' && a.hairStyle !== 'bob' && a.accessory !== 'headphones') for (const x of [0.268, -0.268]) m.ball(x, 0.225, 0, 0.034, 0.05, 0.036, skin, { nLon: 13, nLat: 9 });
  m.outline = 0;
  // the cheeks follow the face: seen from the side they stay on it
  m.paint = 3;
  for (const x of [0.165, -0.165]) m.at(x, 0.172, 0.187, () => m.ball(0, 0, 0, 0.05, 0.027, 0.013, mixHex(skin, '#e0705f', 0.4), { nLon: 20, nLat: 6 }), Math.sign(x) * 0.62);
  m.paint = 0;
  m.ball(0, 0.205, 0.257, 0.022, 0.017, 0.016, mixHex(skin, '#c0604a', 0.28), { nLon: 12, nLat: 7 });
  m.outline = 1;
  if (a.beard) {
    m.ball(0, 0.1, 0.045, 0.2, 0.12, 0.2, hairC, { nLon: 30, nLat: 16 });
  }
  // the mouth lies on the skin; a beard is thicker
  const lip = a.beard ? 0.254 : 0.24;
  m.line(Array.from({ length: 11 }, (_, i): V3 => [(i / 5 - 1) * 0.05, 0.1325 + (i / 5 - 1) ** 2 * 0.0155, lip]), 1.5, a.beard ? '#54302b' : '#7c3f38', 0.4);
  const brow = a.hairStyle === 'bald' ? '#6b5145' : mixHex(hairC, INK, 0.5);
  for (const s of [1, -1]) m.line(Array.from({ length: 9 }, (_, i): V3 => {
    const t = i / 4 - 1;
    return [(0.1 + t * 0.04) * s, 0.324 - t * t * 0.013, 0.2375 - t * 0.015 - t * t * 0.0025];
  }), 1.5, brow, 0.5);
  yield;
  hair(m, a, hairC);
  yield;
  accessory(m, a, acc);

  m.bone = B.eyes; // origin = the middle of the face, so that blinking closes toward the eye line
  m.outline = 0;
  m.paint = 3;
  for (const x of [0.098, -0.098]) {
    m.ball(x, 0, 0.236, 0.029, 0.04, 0.02, '#33292a', { nLon: 18, nLat: 9 });
    m.ball(x + 0.01, 0.015, 0.254, 0.009, 0.011, 0.006, '#ffffff', { nLon: 10, nLat: 6 });
  }
  m.paint = 0;
  m.outline = 1;

  m.bone = B.laptop;
  laptopOn(m);

  m.bone = B.paper;
  m.box(0, 0.06, 0, 0.24, 0.31, 0.012, '#fffdf6', { ink: 1 });
  for (let i = 0; i < 4; i++) for (const z of [0.0075, -0.0075]) m.line([[-0.08, 0.15 - i * 0.05, z], [i === 3 ? 0.01 : 0.08, 0.15 - i * 0.05, z]], 1, '#7b93ad');

  m.bone = B.mug;
  // the same cup as the one that stands on a table (art/props.ts, `cup`), with something in it
  m.at(0, -0.05, 0, () => cupOn(m, PROP_TINTS.cup[0]!, HANDLE));

  m.bone = B.thing;
  folderOn(m, PROP_TINTS.folder[0]!);
  m.at(FAR, 0, 0, () => openBook(m, mixHex(mixHex(acc, '#8a7f8c', 0.35), '#ffffff', 0.3)));
  m.at(2 * FAR, -0.06, 0, () => sandwichOn(m, PROP_TINTS.sandwich[0]!), 0, 0.35, 0, 0.6);
  if (a.accessory !== 'headphones') m.at(3 * FAR, 0, 0, () => phones(m, a));
  // above the hand, small enough that one sees the hand that has it; each the way it is eaten: the apple and the rice ball upright, the cookie on its edge, the melon by its rind
  m.at(4 * FAR, -0.065, 0, () => appleOn(m, PROP_TINTS.apple[0]!), 0, 0, 0, 0.75);
  m.at(5 * FAR, -0.07, 0, () => riceBallOn(m, PROP_TINTS.riceBall[0]!), 0, 0, 0, 0.75);
  m.at(6 * FAR, -0.02, 0.01, () => cookieOn(m, PROP_TINTS.cookie[0]!), 0, 1.25, 0, 0.75);
  m.at(7 * FAR, -0.03, 0, () => melonOn(m, PROP_TINTS.melon[0]!), Math.PI / 2, 0, 0.5, 0.62);
  return m.build();
}
