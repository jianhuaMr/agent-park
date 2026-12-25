/**
 * How the island feels in the hand: every number of its motion, and the laws behind them (pure).
 *
 * The island is heavy. A hand does not move it, it pulls: the hand sets an angle, and the island is
 * drawn there, the harder the further it is behind. It never turns faster than `top`, which it comes
 * near softly, and it takes a while to gain or lose speed. Let go, it rolls on for a moment and stops.
 *
 * Everything is a function of time, never of frames: 60 and 144 pictures a second show the same
 * movement. Place and speed are always continuous, whoever takes over from whom.
 */
import { clamp } from '../render/math';

const DEG = Math.PI / 180;

/** degrees and seconds; one of these per thing that turns */
export interface Weight {
  /** how firmly the hand holds it: larger = closer behind the hand, and quicker to stand */
  grip: number;
  /** the fastest it ever turns, degrees a second */
  top: number;
  /** the strongest pull, degrees a second gained in a second: smaller = heavier */
  pull: number;
  /** share of the hand's own speed that is felt at once: it starts with the hand, not after it */
  touch: number;
  /** a hand further ahead than this slips: a yank turns it no faster and no further */
  slip: number;
  /** how it runs out when let go: 100 degrees a second end after 200 / roll x sqrt(100) / 100 s */
  roll: number;
}

/** the park, around: over the whole window it turns half a turn */
export const TURN: Weight = { grip: 14, top: 100, pull: 340, touch: 0.22, slip: 19.5, roll: 22.4 };
/** the park, up and down: heavier */
export const TILT: Weight = { grip: 11.5, top: 62, pull: 230, touch: 0.12, slip: 16, roll: 24 };
/** the small island of the widget: the same thing, lighter */
export const SMALL: Weight = { grip: 17, top: 100, pull: 620, touch: 0.25, slip: 30, roll: 30 };

/** a pull over the whole window, degrees around; up and down a px does less */
export const HALF_TURN = 180;
export const TILT_SHARE = 0.85;
/** one press of an arrow key, degrees */
export const KEY_TURN = 30;
/** a key that is held down turns it on; never further ahead than this, degrees */
export const KEY_AHEAD = 35;

/** the wheel, for one of its px (a notch is 100 or 120 of them) */
export const WHEEL = {
  /** px of a notch, where the system does not say it itself */
  notch: 100,
  /** closer or further, share of the size; two fingers on a touchpad say more with less */
  size: 0.0012,
  pinch: 0.01,
  /** steps below this come from a touchpad, already smooth: taken as they are */
  fine: 40,
  /** the small island around, degrees: a notch is a quarter of the way to its next side */
  turn: 0.2
};

/** springs of the camera (per second): the higher, the sooner there; 99% after 6.6 / rate */
export const RATE = {
  /** one notch of the wheel: as direct as it can be without a jump */
  wheel: 36,
  /** the way to a place and its size; place ahead of size, so that nobody swings out of the picture */
  place: 8.5,
  size: 6.2,
  /** never slower than this on a long way around */
  slowest: 3.4,
  /** held on the way: what is left of the speed */
  hold: 13,
  /** back from beyond an end */
  back: 11
};
/**
 * Whoever is followed is lifted while they walk: the camera runs out on the spot. `far`: px of the page
 * it still goes at most; at least as quick as `soft` (per second), quicker for who goes fast or is seen
 * from near, but never as hard as a blow. On a flight close to somebody that comes first: from its
 * fastest the edges of the picture go on for more than `far`, but stand within a tenth of a second.
 */
export const STAY = { far: 10, soft: 22, hard: 45 };
/** give beyond an end: how much at most, and how stiff from the start (1 = follows the hand at first) */
export const GIVE = {
  /** degrees */
  tilt: { most: 7, soft: 0.6 },
  /** share of the size */
  size: { most: 0.13, soft: 0.5 },
  /** share of the window */
  place: { most: 0.09, soft: 0.5 },
  /** m of the picture: somebody in a hand that has left the island */
  hand: { most: 0.6, soft: 1 }
};
/** the wheel has no end: this long after its last notch (s) the hand is taken to be off it */
export const WHEEL_ENDS = 0.12;
/** ms from letting go of a click on the ground until I set out: a second press within them is a double click */
export const WALK_AFTER = 240;

/** longest step of the sums, s */
const STEP = 1 / 500;
/** nearer than this and slower than that it stands: far below a pixel (radians, radians a second) */
const NEAR = 0.004 * DEG;
const SLOW = 0.05 * DEG;

/** beyond an end: the further, the less; `d` = how far the hand is beyond it */
export function rubber(d: number, g: { most: number; soft: number }): number {
  const k = (Math.abs(d) * g.soft) / g.most;
  return Math.sign(d) * g.most * (k / (1 + k));
}

type Doing = 'rests' | 'held' | 'rolls' | 'goes';

/**
 * One angle of the island. Radians outside, whatever a hand or a goal wants of it:
 * `grab`, `drag`, `release`; `go` to an angle; `set` at once.
 */
export class Heavy {
  /** where it is, and how fast it turns (per second) */
  at: number;
  speed = 0;
  /** where it is drawn to */
  goal: number;
  doing: Doing = 'rests';
  /** the hand's own angle: may be beyond an end; and where it first held the island */
  private hand = 0;
  private taken = 0;
  /** what the hand did since the last step, and when in it (s) it let go; NaN: it holds on */
  private moved = 0;
  private gone = NaN;
  /** it stood when the hand took hold of it, and the hand only clicked: what it does now is to come back from that */
  private stood = false;
  private readonly top: number;
  private readonly pull: number;
  private readonly slip: number;
  private readonly roll: number;

  constructor(
    private readonly w: Weight,
    at: number,
    /** may change: whoever is beyond it then stays there until something moves them */
    public min = -Infinity,
    private readonly max = Infinity
  ) {
    this.at = this.goal = at;
    this.top = w.top * DEG;
    this.pull = w.pull * DEG;
    this.slip = w.slip * DEG;
    this.roll = w.roll * Math.sqrt(DEG);
  }

  get busy(): boolean {
    return this.doing !== 'rests' && !(this.doing === 'held' && this.moved === 0 && !(this.gone >= 0) && this.stands());
  }
  /** it turns by itself: a hand on it now is a brake. The way back from the few px of a click is none */
  get rolls(): boolean {
    return this.busy && !(this.doing === 'goes' && this.stood);
  }
  /** where it will stand if nobody touches it any more */
  get end(): number {
    if (this.doing === 'goes' || this.doing === 'held') return clamp(this.goal, this.min, this.max);
    return clamp(this.at + (Math.sign(this.speed) * 2 * Math.abs(this.speed) ** 1.5) / (3 * this.roll), this.min, this.max);
  }
  private stands(): boolean {
    return Math.abs(this.goal - this.at) < NEAR && Math.abs(this.speed) < SLOW;
  }
  private inside(a: number): number {
    const end = clamp(a, this.min, this.max);
    return a === end ? a : end + rubber((a - end) / DEG, GIVE.tilt) * DEG;
  }

  set(at: number): void {
    this.at = this.goal = clamp(at, this.min, this.max);
    this.speed = this.moved = 0;
    this.gone = NaN;
    this.doing = 'rests';
  }
  /** drawn to an angle by itself */
  go(goal: number): void {
    this.goal = clamp(goal, this.min, this.max);
    this.moved = 0;
    this.gone = NaN;
    this.doing = 'goes';
    this.stood = false;
  }
  /** a hand on it: it holds the place where the island can stand without a swing back */
  grab(): void {
    if (this.doing === 'held') return;
    this.stood = !this.rolls;
    const v = this.speed;
    // the shortest way to stand without a swing back: what the grip and what the weight need
    const ahead = (0.92 * v) / this.w.grip + (0.36 * v * Math.abs(v)) / this.pull;
    // already beyond an end: the hand is as far out as would have brought it here
    const end = clamp(this.at, this.min, this.max);
    const out = (this.at - end) / DEG;
    const k = Math.min(0.95, Math.abs(out) / GIVE.tilt.most);
    this.hand = this.at === end ? this.at + ahead : end + Math.sign(out) * ((k / (1 - k)) * GIVE.tilt.most * DEG) / GIVE.tilt.soft;
    this.goal = this.taken = this.inside(this.hand);
    this.moved = 0;
    this.gone = NaN;
    this.doing = 'held';
  }
  drag(by: number): void {
    if (this.doing === 'held') this.moved += by;
  }
  /** … with less motion: it is there at once, and still in the hand, which may have only clicked */
  put(by: number): void {
    this.grab();
    this.at = this.goal = this.hand = clamp(this.at + by, this.min, this.max);
    this.speed = 0;
  }
  /** the hand lets go, `after` s since the last step: a slow screen makes no other throw than a fast one */
  release(after = 0): void {
    if (this.doing !== 'held') return;
    this.gone = Math.max(0, after);
    this.stood = false;
  }
  /** the press was only a click: what little it pulled is taken back */
  forget(): void {
    if (this.doing !== 'held') return;
    const { stood } = this;
    this.go(this.taken);
    this.stood = stood;
  }

  /** `dt` s pass */
  step(dt: number): void {
    if (this.gone >= 0) {
      const held = Math.min(this.gone, dt);
      this.gone = NaN;
      if (held > 0) this.draw(held);
      this.moved = 0;
      this.doing = 'rolls';
      dt -= held;
    }
    if (dt <= 0 || this.doing === 'rests') return;
    if (this.doing === 'rolls') dt = this.rollOn(dt);
    if (dt > 0) this.draw(dt);
  }
  /** drawn to the goal, which the hand carries along */
  private draw(dt: number): void {
    const n = Math.ceil(dt / STEP);
    const h = dt / n;
    const { at, moved } = this;
    // the hand went there evenly since the last picture; how far it slipped shows on the way
    const hand = moved / dt;
    this.moved = 0;
    for (let i = 0; i < n; i++) {
      if (hand !== 0) {
        const ahead = this.goal - this.at;
        const hold = ahead * hand > 0 ? Math.max(0, 1 - (ahead / this.slip) ** 4) : 1;
        this.hand += hand * h * hold;
        this.goal = this.inside(this.hand);
      }
      // midpoint rule: exact far beyond what a screen can show
      const a = this.push(this.at, this.speed, hand);
      const v = this.speed + (a * h) / 2;
      const b = this.push(this.at + (this.speed * h) / 2, v, hand);
      this.at += v * h;
      this.speed += b * h;
    }
    if (hand === 0 && this.stands()) {
      this.at = this.goal;
      this.speed = 0;
      if (this.doing === 'goes') this.doing = 'rests';
    } else if (Number.isNaN(this.at)) this.set(at);
  }
  /** the pull on it at this moment */
  private push(at: number, speed: number, hand: number): number {
    const { grip, touch } = this.w;
    // critically damped while it is slow: the fastest way there without a swing
    const wanted = this.top * Math.tanh((grip * 0.5 * (this.goal - at) + touch * hand) / this.top);
    return this.pull * Math.tanh((2 * grip * (wanted - speed)) / this.pull);
  }
  /** let go: the root of its speed falls evenly; the time that is left when it met an end */
  private rollOn(dt: number): number {
    const end = clamp(this.at, this.min, this.max);
    const back = this.at !== end;
    const v = Math.abs(this.speed);
    const s = Math.sign(this.speed);
    const root = Math.sqrt(v);
    const stop = (2 * root) / this.roll;
    const far = (t: number): number => (2 * (root ** 3 - (root - (this.roll * t) / 2) ** 3)) / (3 * this.roll);
    if (!back) {
      const t = Math.min(dt, stop);
      const to = this.at + s * far(t);
      if (to >= this.min && to <= this.max) {
        this.at = to;
        this.speed = s * (root - (this.roll * t) / 2) ** 2;
        if (t < dt || Math.abs(this.speed) < SLOW) {
          this.speed = 0;
          this.goal = this.at;
          this.doing = 'rests';
        }
        return 0;
      }
      // on to the end, and there it is caught
      let [a, b] = [0, t];
      for (let i = 0; i < 24; i++) {
        const m = (a + b) / 2;
        const x = this.at + s * far(m);
        if (x >= this.min && x <= this.max) a = m;
        else b = m;
      }
      this.at = s > 0 ? this.max : this.min;
      this.speed = s * (root - (this.roll * a) / 2) ** 2;
      dt -= a;
    }
    this.goal = clamp(this.at, this.min, this.max);
    this.doing = 'goes';
    return dt;
  }
}

/**
 * A number drawn to a goal without a swing (critically damped, solved exactly): place and speed go
 * on unbroken when the goal changes on the way.
 */
export class Spring {
  at: number;
  speed = 0;
  goal: number;
  constructor(
    at: number,
    public rate: number
  ) {
    this.at = this.goal = at;
  }
  set(at: number): void {
    this.at = this.goal = at;
    this.speed = 0;
  }
  go(goal: number, rate = this.rate): void {
    this.goal = goal;
    this.rate = rate;
  }
  get busy(): boolean {
    return this.at !== this.goal || this.speed !== 0;
  }
  /**
   * True while it is still on its way; `near`: closer than this it is there. `flow`: the goal itself moves
   * so fast (per second) and was set to where it is after this step: once caught up it is met exactly.
   */
  step(dt: number, near: number, flow = 0): boolean {
    if (flow !== 0) {
      this.at += flow * dt;
      this.speed -= flow;
      this.step(dt, near);
      this.speed += flow;
      return true;
    }
    if (!this.busy) return false;
    const { rate } = this;
    const d = this.at - this.goal;
    const c = this.speed + rate * d;
    const e = Math.exp(-rate * dt);
    this.at = this.goal + (d + c * dt) * e;
    this.speed = (this.speed - rate * c * dt) * e;
    if (Math.abs(this.at - this.goal) > near || Math.abs(this.speed) > near * rate) return true;
    this.set(this.goal);
    return false;
  }
}
