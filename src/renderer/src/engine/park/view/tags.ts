/**
 * What is written over the picture: names, bubbles, short marks, the heads at its edge, and the names
 * on the boards of the projects.
 *
 * In the park nobody has a name over the head but me, and nobody a sentence (docs/tasks/V012.md, B). A
 * state that wants to be seen is a mark for as long as it lasts; one that has just changed is a short
 * word for a moment; the pointer that rests on somebody brings their name and one line. The widget says
 * what it always said.
 *
 * A bubble hangs over its person. On which side is decided at rest (`plan`), and kept as long as the
 * island moves: then it only gives way upwards, in good time before another one would touch it, and
 * goes back slowly. Where its tail would not reach its person any more, or would end at somebody else,
 * it is a short sign over the head. Whoever waits for the user goes first: the others give way, and
 * nothing is drawn over them; hung up high they come down to their heads before their words go. Names
 * come and go softly, and none of them changes its mind twice within a moment.
 */
import { levelSince, needsMe } from '../../../../../shared/attention';
import type { AttentionLevel } from '../../../../../shared/attention';
import { statusLabel } from '../../../../../shared/tools';
import type { AgentId, Locale } from '../../../../../shared/types';
import { ME_ID } from '../../sim/presence';
import { clipUnits, engineStrings, levelLine } from '../../text';
import { HEAD_TOP, P } from '../art/person';
import { signFace, SIGN } from '../art/props';
import { LINE_POLE, LINE_POLE_R } from '../world/map';
import { drawBoardName, drawName, drawSignMark, drawSpeech, drawTail, fineness, FONT, measureBubble, Stamps, tipOf, type LabelBox, type Stamp } from '../render/labels';
import { clamp } from '../render/math';
import type { Chore } from '../later';
import type { Actor, ParkSim } from '../sim/sim';
import type { Sign } from '../sim/stage';
import { Spring } from './feel';
import { drawHead, headBox } from './heads';
import type { Orbit } from './orbit';
import { changeWord, hoverLine, HOVER_MS, LINGER_MS, marked, NAME_UNITS, NEWS_MS, WORD_MS, WORDS, wordRank } from './words';

/** the middle of a face above the hip */
export const FACE = 0.675;
/** a face ends so far below the top of the head, on the picture */
const CHIN = 0.6;
/** the top of the drawn head above the point HEAD_TOP foreshortens to: a head is round from every angle */
const ROUND_TOP = (HEAD_TOP - FACE) * 0.829;
/** while something moves: seconds between two looks at who says what, and whose name is there */
const LOOK = 0.12;
/** the picture stands for this long, seconds: time to put everything in its best place */
const STANDS = 0.15;
/** … and so long all are on their way there, seconds */
const SETTLES = 0.6;
/** a name that came stays for this long, seconds; one that went stays away longer: back too soon is a blink */
const DWELL = 0.6;
const GONE = 1;
/** a bubble that had to be a sign is one again so long after there is room for it, seconds */
const BACK = 0.8;
/** springs, per second: to a new place, up out of the way, back down while the island still moves */
const GLIDE = 10;
const RISE = 19;
const SINK = 2.5;
const SHOW = 20;
/** nearer than this many px it is there: words that stand are on whole ones */
const THERE = 0.2;
/** so far, seconds, a spring that goes up is behind what it follows */
const LAG = 2 / RISE;
/** a bubble gives way so long before another one would touch it, seconds */
const AHEAD = 0.32;
/** CSS px: between two of them, and the least that is left alone */
const GAP = 5;
const NEAR = 2;
/** a bubble may be so far above its place over the head: further away, nobody knows whose it is … */
const REACH = 46;
/** … and so much further while the island moves: then it cannot step aside */
const STRETCH = 10;
/** … unless everything nearer hides somebody's face: where the picture stands it may go so far, with a clear way down */
const FAR = 100;
/** what it costs to go there; and more than this share of a face is hidden */
const LEAP = 0.5;
/**
 * … and to go away from the pointer that rests on these words, or to come under it with others: more than
 * all the rest together. Whoever is pointed at would be somebody else then, so all goes back, and so on
 */
const AWAY = 1000;
/** what hung higher than REACH at rest may do so until the island has turned so far (radians), or came so much closer (log) */
const HANGS = 0.4;
const HIDES = 0.04;
/** … and its tail may lean so far to the side */
const LEAN = 10;
/** a head so much higher or lower, CSS px: somebody stood up or sat down */
const SAT = 10;
/** slower than this it is only breathing, CSS px a second */
const STIR = 25;
/** how many bubbles say all; the others only their sign */
const ROOM = { park: 14, widget: 2 };
const COLS = [0, -0.15, 0.15, -0.3, 0.3, -0.45, 0.45] as const;
/** a project's name is there with letters of so many CSS px, and is not with those: smaller nobody reads them. The two are close, as a window may stay at any size and a name half gone looks like a fault */
const LEGIBLE = [7.8, 7.6] as const;
/** so much of a name on a board is behind a tree: it begins to go, and is gone; as told by so many points along it */
const BEHIND = [0.08, 0.4] as const;
const LOOKS = 16;
/** … and behind somebody: they only cut it, as they do the board, until what is left says nothing any more */
const CUT = [0.4, 0.7] as const;

export interface Hit {
  id: AgentId;
  bubble: boolean;
  delivered: boolean;
  /** a head at the edge of the picture: the person is elsewhere */
  away: boolean;
}

/** one person and what is written about them */
interface Tag {
  a: Actor;
  /** the picture this was last in */
  seen: number;
  /** box of the person (device px), and how near they are */
  p: LabelBox;
  depth: number;
  /** says something */
  say: boolean;
  /** … by its sign only: for want of room, or because its place is out of reach; since when (s) */
  brief: boolean;
  shortAt: number;
  /** the plan found no free place: at rest it is a sign, and the others leave that one free */
  tight: boolean;
  /** who goes first among those who are equally important */
  turn: number;
  name: string;
  text: string;
  level: AttentionLevel;
  /** the state they were last seen in; null: never yet */
  was: AttentionLevel | null;
  /** the word about its last change, '' = none; and since when (epoch ms) */
  word: string;
  wordAt: number;
  /** speed of the person on the picture, px a second */
  vx: number;
  vy: number;
  /** the bubble against the middle of the head's top; and how far it has gone up out of the way */
  dx: Spring;
  up: Spring;
  /** what the plan says about that */
  high: number;
  /** on its way down there are other words: when the island begins to move it stays above them until they are apart */
  above: boolean;
  /** where the island stood its tail already ended at somebody else: no reason to go as soon as it moves */
  stray: boolean;
  /** its new place is on the other side of other words: it goes out here and comes again there */
  leaps: boolean;
  /** 0 … 1 = there; 0 = all words, 1 = the sign */
  talk: Spring;
  form: Spring;
  /** where the bubble is, and its sign */
  b: LabelBox;
  m: LabelBox;
  /** where the plan leaves room for its sign */
  s: LabelBox;
  col: number;
  row: number;
  /** where the person's head was at the last plan */
  px: number;
  py: number;
  /** so far it has gone down since, on to a seat: the bubble stays up */
  sunk: number;
  stamp: Stamp | null;
  mark: Stamp | null;
  wiped: number;
  /** the name and the bubble once more, for the way: as sharp between the pixels as on them */
  fine: [Stamp | null, Stamp | null];
  fineWiped: number;
  /** the name over the head: wanted, since when (s), 0 … 1 = there */
  named: boolean;
  since: number;
  call: Spring;
  tag: Stamp | null;
  tagWiped: number;
  tagOf: string;
  /** the head at the edge */
  away: boolean;
  awaySince: number;
  edge: Spring;
  ex: Spring;
  ey: Spring;
  /** 1 = still: words stand on whole pixels */
  calm: Spring;
  /** where the name, the bubble and the sign were drawn last */
  at: readonly [Spot, Spot, Spot];
}
interface Spot {
  x: number;
  y: number;
}
/** something on the picture that a bubble has to keep clear of */
interface Block extends LabelBox {
  vx: number;
  vy: number;
}

export interface TagsHost {
  readonly sim: ParkSim;
  readonly orbit: Orbit;
  readonly widget: boolean;
  /** all stand for the photo: the boards are bare, as on the photo */
  readonly posing?: boolean;
  locale: Locale;
  hovered: AgentId | null;
  selected: AgentId | null;
  now(): number;
  /** another picture, please */
  repaint?(): void;
  /** where the pointer is, device px; null: not over the picture */
  hand(): readonly [number, number] | null;
  faceOf(a: Actor): CanvasImageSource | null;
  /** the whole face is behind something that does not become thin */
  hidden(a: Actor): boolean;
  /** a tree is between this point of the park and the viewer */
  behind?(x: number, y: number, z: number): boolean;
}

const walks = (a: Actor): boolean => a.v > 0;
const within = (b: LabelBox, x: number, y: number): boolean => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const meets = (a: LabelBox, b: LabelBox, p: number): boolean => a.x < b.x + b.w + p && b.x < a.x + a.w + p && a.y < b.y + b.h + p && b.y < a.y + a.h + p;

export class Tags {
  /** everybody, the furthest first */
  private readonly list: Tag[] = [];
  /** … by the body: one that goes on under another id keeps its words, and nobody takes them over with an id */
  private readonly byBody = new Map<Actor, Tag>();
  /** who says something, the most important first; and all that is drawn, in this order */
  private readonly speak: Tag[] = [];
  private readonly drawn: Tag[] = [];
  /** … and in which order they give way to each other */
  private readonly turns: Tag[] = [];
  private readonly boxes: LabelBox[] = [];
  private readonly tails: LabelBox[] = [];
  private readonly blocks: Block[] = [];
  private readonly heads: LabelBox[] = [];
  private readonly stamps: Stamps;
  /** the same words for the way; null: the pixels are small enough */
  private fine: Stamps | null = null;
  private count = 0;
  /** seconds */
  private t = 0;
  private looked = -1;
  private planned = -1;
  private fresh = true;
  /** how the picture stood when the places were given out */
  private readonly stood = { yaw: 0, scale: 1 };
  /** the pointer is on the words of whoever is pointed at, here: they say more now, but do not go away under it */
  private held: { t: Tag; x: number; y: number } | null = null;
  /** the last picture's camera; when it last moved; the places have not been looked at since */
  private readonly seen = { x: 0, y: 0, scale: 0, cam: null as unknown };
  private movedAt = -9;
  private stale = true;
  /** a name waits for its time to come or go */
  private due = false;
  /** device px of a CSS px of the words; 0: nothing was written yet */
  private d = 0;
  /** the pointer is on this one, since then (epoch ms); whose name it has brought; and when it left them, null: it is there */
  private aimed: { t: Tag; since: number } | null = null;
  private card: Tag | null = null;
  private left: number | null = null;
  /** who has a session of their own, in this look */
  private readonly leads = new Set<Tag>();
  private readonly told: Tag[] = [];
  private readonly boards: Sign[] = [];
  /**
   * When what is written changes by the clock alone (epoch ms): a name comes or goes, a word has had its
   * time. Infinity: it does not. No picture is needed until then.
   */
  next = Infinity;

  constructor(
    private readonly host: TagsHost,
    private readonly ctx: CanvasRenderingContext2D
  ) {
    this.stamps = new Stamps(1, this.lost);
  }

  /** device-px box of a person */
  boxOf(a: Actor, out: LabelBox = { x: 0, y: 0, w: 0, h: 0 }): LabelBox {
    const { orbit } = this.host;
    const v = orbit.view;
    const { r, u } = v.cam;
    const x = orbit.w / 2 + (a.x * r[0] + a.z * r[2] - v.x) * v.scale;
    const flat = a.x * u[0] + a.z * u[2] - v.y;
    const foot = orbit.h / 2 - (flat + a.y * u[1]) * v.scale;
    const top = orbit.h / 2 - (flat + (a.y + (a.pose[P.hipY]! + FACE) * a.scale) * u[1]) * v.scale - ROUND_TOP * a.scale * v.scale;
    out.w = 0.68 * v.scale;
    out.x = x - out.w / 2;
    out.y = top;
    out.h = foot - top + 0.12 * v.scale;
    return out;
  }

  /** what the words were painted on is gone: all of them once more */
  repaint(): void {
    this.d = 0;
  }
  private readonly lost = (): void => {
    this.repaint();
    this.host.repaint?.();
  };
  /**
   * One picture later. `d`: device px per CSS px of the words; `news`: something new to say;
   * `now`: no glides; `still`: a finished picture, wherever the camera came from. True while something still glides.
   */
  step(dt: number, d: number, news: boolean, now: boolean, still = false): boolean {
    this.t += dt;
    if (d !== this.d) {
      this.d = d;
      this.stamps.clear();
      const f = fineness(d);
      if (f !== (this.fine?.fine ?? 1)) this.fine = f > 1 ? new Stamps(f, this.lost) : null;
      this.fine?.clear();
      for (const t of this.list) t.fineWiped = -1;
      news = true;
    }
    const at1 = now || this.fresh;
    this.gather(dt);
    if (still) for (const t of this.list) t.calm.goal = 1;
    const v = this.host.orbit.view;
    const s = this.seen;
    if (v.x !== s.x || v.y !== s.y || v.scale !== s.scale || v.cam !== s.cam) {
      this.movedAt = this.t;
      this.stale = true;
      s.x = v.x;
      s.y = v.y;
      s.scale = v.scale;
      s.cam = v.cam;
    }
    const stands = at1 || still || this.t - this.movedAt > STANDS;
    const look = news || at1 || still || this.t - this.looked > LOOK;
    if (look) {
      this.looked = this.t;
      this.who(at1);
      if (news) this.stale = true;
    }
    const strayed = this.strayed();
    if (stands && (this.stale || (strayed && this.t - this.planned > DWELL && this.settled()))) {
      this.stale = false;
      this.plan();
      this.planned = this.t;
      if (!at1 && !this.host.widget) this.leap();
    }
    let on = this.glide(dt, at1, !stands);
    if (look || !on) {
      this.names(at1);
      on = this.show(0, at1) || on;
    }
    this.fresh = false;
    // still to be put in its best place, once it has stood for a moment
    return on || this.due || (this.stale && !stands) || strayed;
  }

  /** somebody has gone, sat down or stood up since the places were given out, and nobody walks any more */
  private strayed(): boolean {
    if (this.host.sim.moving) return false;
    for (const t of this.speak) if (t.say && t.talk.goal === 1 && (Math.abs(t.p.x - t.px) > 30 * this.d || Math.abs(t.p.y - t.py) > SAT * this.d)) return true;
    return false;
  }
  private settled(): boolean {
    for (const t of this.speak) if (t.calm.goal === 0) return false;
    return true;
  }

  private tagOf(a: Actor): Tag {
    const s = (at: number, rate: number): Spring => new Spring(at, rate);
    const box = (): LabelBox => ({ x: 0, y: 0, w: 0, h: 0 });
    return {
      a, seen: 0, p: box(), depth: 0, say: false, brief: false, shortAt: -9, tight: false, turn: NaN, name: '', text: '', level: 'calm', was: null, word: '', wordAt: 0, vx: 0, vy: 0, dx: s(0, GLIDE), up: s(0, RISE), high: 0, above: false, stray: false, leaps: false, talk: s(0, SHOW), form: s(0, 2 * SHOW), b: box(), m: box(), s: box(), col: 0, row: 0, px: 0, py: 0, sunk: 0,
      stamp: null, mark: null, wiped: -1, fine: [null, null], fineWiped: -1, named: false, since: -9, call: s(0, SHOW), tag: null, tagWiped: -1, tagOf: '', away: false, awaySince: -9, edge: s(0, SHOW), ex: s(0, GLIDE), ey: s(0, GLIDE), calm: s(1, SHOW), at: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
    };
  }
  /** what is written about whoever has this id now; nothing about somebody outside */
  private byId(id: AgentId): Tag | undefined {
    const a = this.host.sim.actors.get(id);
    return a && this.byBody.get(a);
  }
  /** who is there, where they are on the picture, the furthest first */
  private gather(dt: number): void {
    const { sim, orbit } = this.host;
    const n = ++this.count;
    for (const a of sim.actors.values()) {
      if (a.outside) continue;
      let t = this.byBody.get(a);
      if (!t) {
        t = this.tagOf(a);
        this.byBody.set(a, t);
        this.list.push(t);
      }
      const [x, y] = [t.p.x, t.p.y];
      this.boxOf(a, t.p);
      if (t.seen !== n - 1) t.vx = t.vy = 0;
      else if (dt > 0) {
        t.vx += ((t.p.x - x) / dt - t.vx) * 0.5;
        t.vy += ((t.p.y - y) / dt - t.vy) * 0.5;
      }
      t.calm.goal = Math.abs(t.vx) + Math.abs(t.vy) > STIR * this.d ? 0 : 1;
      t.depth = orbit.near(a.x, a.z);
      t.seen = n;
    }
    // nearly in order already
    const l = this.list;
    let k = 0;
    for (const t of l) {
      if (t.seen !== n) {
        this.byBody.delete(t.a);
        continue;
      }
      let i = k++;
      while (i > 0 && l[i - 1]!.depth > t.depth) {
        l[i] = l[i - 1]!;
        i--;
      }
      l[i] = t;
    }
    l.length = k;
  }

  // ------------------------------------------------------------------ who says what

  private who(at1: boolean): void {
    const { sim, widget, hovered, selected, orbit } = this.host;
    const { speak, leads } = this;
    speak.length = 0;
    leads.clear();
    for (const e of sim.roster) {
      const t = this.byId(e.agent.id);
      if (t) leads.add(t);
    }
    if (!widget) this.timed();
    this.hold();
    const add = (t: Tag, n: number): void => {
      if (at1 || !t.say || Number.isNaN(t.turn)) t.turn = n;
      let i = speak.length;
      while (i > 0 && this.before(t, speak[i - 1]!)) i--;
      speak.splice(i, 0, t);
    };
    // a helper's own request is shown by the lead (one bubble per request)
    let n = 0;
    for (const e of sim.roster) {
      n++;
      const { id } = e.agent;
      const t = this.byId(id);
      if (!t) continue;
      if (widget ? !needsMe(e.level) && e.level !== 'delivered' && e.level !== 'unconfirmed' && id !== hovered && id !== selected : !this.says(t)) continue;
      add(t, n);
    }
    // a helper, or somebody without a session: only what the pointer brings
    if (this.card && !leads.has(this.card)) add(this.card, ++n);
    for (const t of this.list) {
      if (speak.includes(t)) continue;
      this.quiet(t, at1);
      t.away = false;
    }
    let room = widget ? ROOM.widget : ROOM.park;
    let heads = 0;
    for (let i = 0; i < speak.length; i++) {
      const t = speak[i]!;
      const { a, p } = t;
      if (!widget) {
        // nothing is said by somebody who is not in the picture; at its edge nobody comes and goes
        const m = (t.say ? 0.06 : 0) * p.w;
        const out = p.x + p.w * 0.6 < -m || p.x + p.w * 0.4 > orbit.w + m || p.y + p.h * 0.6 < -m || p.y + p.h * 0.35 > orbit.h + m;
        const away = a.level === 'waiting' && (out || this.host.hidden(a)) && heads < 6;
        if (away !== t.away && (at1 || this.t - t.awaySince > DWELL / 2)) {
          t.away = away;
          t.awaySince = this.t;
        }
        if (t.away) heads++;
        if (out) {
          this.quiet(t, at1);
          continue;
        }
      }
      // the park: a mark, unless there is a word about them just now
      if (!widget) this.words(t, at1, t !== this.card && !t.word);
      else if (room-- > 0) this.words(t, at1, false);
      // the short form: who needs the user is never only a gesture
      else if (needsMe(a.level)) this.words(t, at1, true);
      else this.quiet(t, at1);
    }
  }
  /** in the park: there is something over this head */
  private says(t: Tag): boolean {
    return t === this.card || marked(t.a.level) || t.word !== '';
  }
  /** what the clock decides, in the park: the words about a change, and the name the pointer brings */
  private timed(): void {
    const now = this.host.now();
    this.next = Infinity;
    this.changes(now);
    this.point(now);
  }
  /** whose state is another one now gets a word about it for a moment: the most important ones, when there are many */
  private changes(now: number): void {
    const { locale } = this.host;
    const { told, leads } = this;
    told.length = 0;
    for (const t of this.list) {
      const { a } = t;
      const from = t.was;
      t.was = a.level;
      if (!leads.has(t) || a.leaving || now - t.wordAt >= WORD_MS) t.word = '';
      // what was so when the park opened, or when they came in, is no news; nor is what the records say of
      // earlier, as they are read bit by bit after the start
      if (from !== null && from !== a.level && !this.fresh && leads.has(t) && !a.leaving && now - levelSince(a.level, a.who) <= NEWS_MS) {
        t.word = changeWord(from, a.level, a.who, locale);
        t.wordAt = now;
      }
      if (t.word) told.push(t);
    }
    if (told.length > WORDS) {
      // the list is by distance: among equals the newest, then the nearest
      told.sort((p, q) => wordRank(p.a.level) - wordRank(q.a.level) || q.wordAt - p.wordAt || q.depth - p.depth);
      for (const t of told.splice(WORDS)) t.word = '';
    }
    for (const t of told) this.next = Math.min(this.next, t.wordAt + WORD_MS);
  }
  /** the pointer rests on somebody: their name comes after a moment, and stays a moment after it has gone */
  private point(now: number): void {
    const { hovered, selected } = this.host;
    const t = hovered !== null && hovered !== selected ? this.byId(hovered) : undefined;
    // in the hand they are told by the hand; the card of whoever is selected says it all
    const on = t && !t.a.air ? t : null;
    if (on !== (this.aimed?.t ?? null)) this.aimed = on ? { t: on, since: now } : null;
    const over = this.aimed;
    if (this.card && (!this.byBody.has(this.card.a) || this.card.a.id === selected)) this.card = null;
    if (over && (over.t === this.card || now - over.since >= HOVER_MS)) {
      this.card = over.t;
      this.left = null;
    } else if (this.card) {
      this.left ??= now;
      if (now - this.left >= LINGER_MS) this.card = null;
    }
    if (!this.card) this.left = null;
    if (over && over.t !== this.card) this.next = Math.min(this.next, over.since + HOVER_MS);
    if (this.card && this.left !== null) this.next = Math.min(this.next, this.left + LINGER_MS);
  }
  private hold(): void {
    const { hovered } = this.host;
    const t = hovered === null ? undefined : this.byId(hovered);
    const at = t && t.say && t.talk.at > 0.5 ? this.host.hand() : null;
    this.held = t && at && within(t.brief ? t.m : t.b, at[0], at[1]) ? { t, x: at[0], y: at[1] } : null;
  }
  /**
   * Whoever waits comes before everybody, then the one the hand is on. In the widget, where the first one
   * hangs lowest, not if it is on their words: these would go down, and others up to the hand.
   */
  private rank(t: Tag): number {
    const { widget, hovered } = this.host;
    return t.a.level === 'waiting' ? 0 : (widget ? t.a.id === hovered && this.held?.t !== t : t === this.card) ? 1 : 2;
  }
  private before(a: Tag, b: Tag): boolean {
    return this.rank(a) - this.rank(b) < 0 || (this.rank(a) === this.rank(b) && a.turn < b.turn);
  }
  /** two pass each other: the one in front would have to climb over the one behind. While it is only a sign, they change turns */
  private pass(): void {
    const { speak, d } = this;
    for (let i = 1; i < speak.length; i++) {
      const [q, t] = [speak[i - 1]!, speak[i]!];
      if (!t.brief || t.shortAt === Infinity || q.brief || t.p.y < q.p.y + 6 * d || this.rank(q) !== this.rank(t)) continue;
      [q.turn, t.turn] = [t.turn, q.turn];
      [speak[i - 1], speak[i]] = [t, q];
    }
  }
  /** what somebody says, and how large that is; `full`: there are enough bubbles, it is only a sign */
  private words(t: Tag, at1: boolean, full: boolean): void {
    const { widget, locale, hovered, selected, orbit } = this.host;
    const { ctx, d } = this;
    const { a } = t;
    let name: string;
    let say: string;
    if (widget) {
      const now = this.host.now();
      const hot = needsMe(a.level) || a.id === hovered || a.id === selected;
      const line = a.level === 'delivered' && !hot ? engineStrings(locale).toReview : a.level === 'unconfirmed' && !hot ? '' : a.level === 'calm' ? (a.snap.status === 'resting' ? statusLabel('resting', locale) : engineStrings(locale).idle) : levelLine(a.level, a.who, now, locale);
      name = clipUnits(a.snap.displayName, 14);
      // the widget says only what it is ("等你授权"); what exactly is on the hover card
      say = needsMe(a.level) ? line.split(/[：:]/)[0]! : line;
    } else {
      // under the pointer: who it is and one line; else the word about the change; the mark alone has no words
      const card = t === this.card;
      name = card ? clipUnits(a.snap.displayName, NAME_UNITS) : '';
      say = full ? '' : card ? hoverLine(a.level, a.who, a.kind === 'agent', locale) : t.word;
    }
    let text = widget ? clipUnits(say, 24) : say;
    // other words, or words where the mark was: they need a place of their own
    if (!widget && t.say && (t.name !== name || t.text !== text || (!full && t.shortAt === Infinity))) this.stale = true;
    if (!t.stamp || t.wiped !== this.stamps.wiped || t.name !== name || t.text !== text || t.level !== a.level) {
      let m = measureBubble(ctx, name, text, a.level, d, widget);
      // too wide for the smallest widget: the name gives way first, the state last
      for (let n = 12; widget && n >= 6 && m.w > orbit.w - 10 * d; n -= 2) m = measureBubble(ctx, (name = clipUnits(a.snap.displayName, n)), text, a.level, d, true);
      for (let n = 22; widget && n >= 6 && m.w > orbit.w - 10 * d; n -= 2) m = measureBubble(ctx, name, (text = clipUnits(say, n)), a.level, d, true);
      t.b.w = m.w;
      t.b.h = m.h;
      t.name = name;
      t.text = text;
      t.level = a.level;
      this.stampOf(t);
    }
    if (full) {
      t.brief = true;
      t.shortAt = Infinity;
    } else if (t.shortAt === Infinity) t.shortAt = widget ? this.t : -9;
    // coming, not coming back: over the middle of the head, wherever it was before
    if (!t.say && t.talk.at === 0) {
      t.high = 0;
      // no place yet that it would rather keep
      t.row = -1;
      t.dx.set(-t.b.w / 2);
      t.up.set(0);
      t.brief = full;
      t.form.set(full ? 1 : 0);
      this.stale = true;
    }
    t.say = true;
    if (!t.leaps) t.talk.go(1);
    if (at1) t.talk.set(1);
  }
  private quiet(t: Tag, at1: boolean): void {
    if (!t.say) return;
    t.leaps = false;
    t.talk.go(0);
    if (at1) t.talk.set(0);
    if (t.talk.at === 0) t.say = false;
  }
  private stampOf(t: Tag): void {
    const { d } = this;
    const { widget } = this.host;
    const { name, text, level } = t;
    t.stamp = this.stamps.get(`${widget ? 's' : 'b'}|${level}|${name}|${text}`, t.b.w, t.b.h, 5 * d, (c, b) => drawSpeech(c, b, name, text, level, d, widget));
    t.mark = null;
    t.fine[1] = null;
    t.wiped = this.stamps.wiped;
  }
  /** a round mark over the head: its size goes with the picture, a little */
  private markOf(t: Tag): Stamp {
    const { d } = this;
    const { widget, orbit } = this.host;
    const s = orbit.view.scale;
    const w = Math.round(widget ? clamp(0.24 * s, 13 * d, 20 * d) : clamp(0.3 * s, 17 * d, 22 * d));
    if (t.mark && t.mark.w === w && t.wiped === this.stamps.wiped) return t.mark;
    if (t.wiped !== this.stamps.wiped) this.stampOf(t);
    const { level } = t;
    t.mark = this.stamps.get(`m|${level}|${w}`, w, w, 2 * d, (c, b) => drawSignMark(c, b, level, d));
    return t.mark;
  }

  private names(at1: boolean): void {
    this.due = false;
    if (this.host.widget) return;
    // my own name is the only one, and keeps its place: what is said by the people around me goes above it
    const mine = this.byId(ME_ID);
    if (mine) this.call(mine, true, at1);
  }
  private call(t: Tag, on: boolean, at1: boolean): void {
    if (on === t.named) return;
    if (!at1 && this.t - t.since < (on ? GONE : DWELL)) {
      this.due = true;
      return;
    }
    t.named = on;
    t.since = this.t;
  }
  private nameStamp(t: Tag): Stamp {
    const { a } = t;
    const [text, bold, muted] = [a.snap.displayName, a.kind === 'me', a.kind === 'resident'];
    if (t.tag && t.tagWiped === this.stamps.wiped && t.tagOf === text) return t.tag;
    const { d } = this;
    const { ctx } = this;
    const key = `n|${bold ? 1 : 0}${muted ? 1 : 0}|${text}`;
    ctx.font = nameFont(d, bold);
    const w = ctx.measureText(text).width;
    t.tag = this.stamps.get(key, w, 12 * d, 5 * d, (c, b) => void drawName(c, text, b.x + b.w / 2, b.y + b.h / 2, d, { muted, bold }));
    t.tagWiped = this.stamps.wiped;
    t.tagOf = text;
    t.fine[0] = null;
    return t.tag;
  }
  private nameBox(t: Tag): LabelBox {
    const s = this.nameStamp(t);
    return { x: t.p.x + t.p.w / 2 - s.w / 2, y: this.nameY(t.p), w: s.w, h: s.h };
  }
  /** the hair stands up from the head: the more, the nearer one is */
  private get hair(): number {
    return 0.05 * this.host.orbit.view.scale;
  }
  private nameY(p: LabelBox): number {
    return p.y - 14 * this.d - this.hair;
  }

  // ------------------------------------------------------------------ where things belong

  /** the picture stands: everybody's words in their best place. While it moves they stay on their side */
  private plan(): void {
    for (const t of this.speak) t.tight = false;
    // whoever finds no place is a sign, and that one is to be seen as well: with it in mind all look again
    for (let n = 0; n < 3; n++) if (!this.place()) break;
    for (const t of this.speak) {
      t.above = true;
      t.stray = this.rank(t) === 0 && this.astray(t, this.over(t) - t.high);
    }
    const { cam, scale } = this.host.orbit.view;
    this.stood.yaw = cam.yaw;
    this.stood.scale = scale;
  }
  /** nobody is drawn right through the words of somebody else on the way to a new place */
  private leap(): void {
    const { speak, d } = this;
    for (let i = 1; i < speak.length; i++) {
      const t = speak[i]!;
      if (!this.reads(t)) continue;
      const [t0, t1] = [t.b.y, this.over(t) - t.high];
      const tx = t.p.x + t.p.w / 2 + t.dx.goal;
      for (let j = 0; j < i; j++) {
        const u = speak[j]!;
        if (!this.reads(u)) continue;
        const [u0, u1] = [u.b.y, this.over(u) - u.high];
        const ux = u.p.x + u.p.w / 2 + u.dx.goal;
        // side by side they pass each other
        if (Math.min(t.b.x, tx) > Math.max(u.b.x, ux) + u.b.w || Math.min(u.b.x, ux) > Math.max(t.b.x, tx) + t.b.w) continue;
        if (Math.abs(t0 - u0) < 2 * d || (t0 - u0) * (t1 - u1) > 0) continue;
        // the one with the longer way; whoever waits stays in sight
        const q = this.rank(u) > 0 && Math.abs(u1 - u0) > Math.abs(t1 - t0) ? u : t;
        q.leaps = true;
        q.talk.go(0);
      }
    }
  }
  /** all its words are to be read */
  private reads(t: Tag): boolean {
    return t.say && !t.brief && !t.tight && t.form.at < 0.5 && t.talk.goal === 1;
  }
  /** one after the other, the most important first; true: somebody has become a sign */
  private place(): boolean {
    const { widget, orbit } = this.host;
    const { boxes, tails, d } = this;
    let more = false;
    boxes.length = tails.length = 0;
    for (const t of this.speak) if (t.away) boxes.push(this.headOf(t));
    const mine = this.byId(ME_ID);
    if (mine && !widget) boxes.push(this.nameBox(mine));
    const hung = widget ? null : this.hung();
    if (hung) boxes.push(hung);
    // what is only a sign stays over its head: all words go round all of these, whoever comes first
    for (const t of this.speak) {
      if (!t.say || (t.talk.goal !== 1 && !t.leaps) || t.shortAt !== Infinity) continue;
      t.px = t.p.x;
      t.py = t.p.y;
      t.sunk = 0;
      more ||= !t.tight;
      t.tight = true;
      boxes.push(this.signOf(t));
    }
    for (const t of this.speak) {
      if (!t.say || (t.talk.goal !== 1 && !t.leaps) || t.shortAt === Infinity) continue;
      t.px = t.p.x;
      t.py = t.p.y;
      t.sunk = 0;
      const mid = t.p.x + t.p.w / 2;
      const { w, h } = t.b;
      const b = { x: clamp(mid - w / 2, 4 * d, Math.max(4 * d, orbit.w - w - 6 * d)), y: this.over(t), w, h };
      // the widget has no room beside: one above the other
      if (!widget) {
        const stays = hung !== null && t === this.held?.t;
        if (stays) [b.x, b.y] = [hung.x, hung.y];
        const edge = b.y < this.highest(t);
        b.y = Math.max(4 * d, b.y);
        let free = stays || (!edge && this.freePlace(t, b));
        // who is pointed at always gets a name: among many heads it may be on their own coat
        if (!stays && t === this.card && (!free || this.hiding > HIDES)) free = this.onCoat(t, b, free) || free;
        if (free) {
          if (!stays) boxes.push(b);
          const y = b.y + h;
          tails.push({ x: clamp(mid, b.x + 12 * d, b.x + w - 12 * d) - 5 * d, y, w: 10 * d, h: Math.max(0, tipOf(y, t.p.y - d, d) - y) });
        } else {
          b.y = this.over(t);
          boxes.push(this.signOf(t));
          more ||= !t.tight;
        }
        t.tight = !free;
      }
      t.high = t === this.card && b.y > t.p.y ? this.over(t) - b.y : Math.max(0, this.over(t) - b.y);
      t.dx.go(widget ? -w / 2 : b.x - mid);
      // only its sign is there: nobody sees the way it goes
      if (t.form.at === 1) t.dx.set(t.dx.goal);
    }
    return more;
  }
  /**
   * The words the pointer rests on stay where they were given a place, also when they say more now, and
   * all others go round them: or pointing at somebody would change who is pointed at. Null: there are none,
   * or the island has moved since, and they need a new one.
   */
  private hung(): LabelBox | null {
    const { held, d } = this;
    if (!held || held.t.brief || this.movedAt > this.planned) return null;
    const { p, b, dx, up } = held.t;
    const x = clamp(p.x + p.w / 2 + dx.goal, 4 * d, Math.max(4 * d, this.host.orbit.w - b.w - 6 * d));
    const at = { x, y: Math.max(4 * d, this.over(held.t) - up.goal), w: b.w, h: b.h };
    return within(at, held.x, held.y) ? at : null;
  }
  /** where the sign of somebody is, over the head */
  private signOf(t: Tag): LabelBox {
    const { s, p } = t;
    const { w, h } = this.markOf(t);
    s.x = p.x + p.w / 2 - w / 2;
    s.y = p.y - h - this.hair;
    s.w = w;
    s.h = h;
    return s;
  }
  /** at the upper edge a bubble may hang into the face a little, but not over somebody else's words: so high it may want to be */
  private highest(t: Tag): number {
    const { d } = this;
    return 4 * d + Math.min(0, t.p.y - 0.8 * t.b.h - 4 * d) - t.b.h * 0.6;
  }
  /** the top of a bubble right over the head */
  private over(t: Tag): number {
    // whoever waits stands and waves
    const wave = t.a.level === 'waiting' || t.a.level === 'maybeWaiting' ? 0.1 * this.host.orbit.view.scale : 0;
    return t.p.y - t.b.h - 9 * this.d - wave;
  }

  /** moves `b` to the nearest free place that hides nobody's face; false: all are taken, or there are only some that change who is pointed at */
  private freePlace(t: Tag, b: LabelBox): boolean {
    const { d, boxes, tails } = this;
    const { w: width } = this.host.orbit;
    const [bx, by] = [b.x, b.y];
    let [px, py] = [bx, by];
    let best = Infinity;
    // how much of a face the best place hides
    let face = 0;
    const [col0, row0] = [t.col, t.row];
    const { held } = this;
    const mine = held?.t === t;
    for (let row = 0; row <= 16; row++) {
      const y = by - row * 0.25 * (b.h + 5 * d);
      const far = by - y > REACH * d;
      if (y < 4 * d || by - y > FAR * d || (far && best < AWAY && face < HIDES)) break;
      for (let c = 0; c < COLS.length; c++) {
        const col = COLS[c]!;
        // the place it has is left only for a clear gain
        let cost = row * 0.22 + Math.abs(col) * 1.6 + (far ? LEAP : 0) - (row === row0 && c === col0 ? 0.7 : 0);
        if (cost >= best) continue;
        const x = clamp(bx + col * b.w, 4 * d, Math.max(4 * d, width - b.w - 6 * d));
        let taken = false;
        for (const q of boxes)
          if (x < q.x + q.w + 3 * d && q.x < x + b.w + 3 * d && y < q.y + q.h + 3 * d && q.y < y + b.h + 3 * d) {
            taken = true;
            break;
          }
        if (taken) continue;
        const mid = t.p.x + t.p.w / 2;
        const tail = clamp(mid, x + 12 * d, x + b.w - 12 * d);
        if (Math.abs(mid - tail) > LEAN * d) continue;
        // not under the tail of another one, nor over the sign of somebody who has no more than that
        b.x = x;
        b.y = y;
        if (far && !this.clear(t, y + b.h)) continue;
        if (held && within(b, held.x, held.y) !== mine) cost += AWAY;
        let hides = 0;
        for (const q of tails) if (meets(b, q, 0)) cost += 3;
        for (const o of this.speak) if (o.tight && o !== t && meets(b, o.s, 0)) cost += 10;
        for (const o of this.list) {
          if (o === t || o.a.leaving) continue;
          const q = o.p;
          const qh = q.h * 0.5;
          // right above somebody else's head it would read as their words
          const gap = q.y - (y + b.h);
          if (tail > q.x - 6 * d && tail < q.x + q.w + 6 * d && gap > -4 * d && gap < 34 * d && row > 0) cost += 5;
          const ox = Math.min(x + b.w, q.x + q.w) - Math.max(x, q.x);
          const oy = Math.min(y + b.h, q.y + qh) - Math.max(y, q.y);
          if (ox <= 0 || oy <= 0) continue;
          cost += ((o.a.kind === 'resident' ? 2.5 : 4) * ox * oy) / (q.w * Math.min(qh, b.h));
          hides = Math.max(hides, (ox * oy) / (q.w * qh));
        }
        if (cost >= best) continue;
        best = cost;
        face = hides;
        px = x;
        py = y;
        t.col = c;
        t.row = row;
      }
    }
    // it stays or becomes a sign: that changes nothing under the pointer
    if (best >= AWAY && !(mine && !t.brief)) {
      [b.x, b.y, t.col, t.row] = [bx, by, col0, row0];
      return false;
    }
    b.x = px;
    b.y = py;
    this.hiding = face;
    return best < Infinity;
  }
  /** how much of a face the place found last hides */
  private hiding = 0;
  /** moves `b` below the face of its own person, if that hides less of the others than the place it has (`had`: it has one) */
  private onCoat(t: Tag, b: LabelBox, had: boolean): boolean {
    const { d, boxes } = this;
    const { w: width, h: height, view } = this.host.orbit;
    let best = had ? this.hiding : Infinity;
    const [mid, top] = [t.p.x + t.p.w / 2, t.p.y + CHIN * view.scale + 2 * d];
    let to: readonly [number, number] | null = null;
    for (let row = 0; row < 6; row++) {
      const y = top + row * 6 * d;
      if (y + b.h > height - 4 * d) break;
      for (const col of COLS) {
        const x = clamp(mid - b.w / 2 + col * b.w, 4 * d, Math.max(4 * d, width - b.w - 6 * d));
        const at = { x, y, w: b.w, h: b.h };
        // over no mark if that can be; never over my name, or over the one of somebody who waits
        const over = boxes.filter((q) => meets(at, q, 2 * d));
        if (over.some((q) => !this.speak.some((o) => o.s === q && this.rank(o) > 0))) continue;
        let hides = 0.02 * row + 0.05 * Math.abs(col) + 0.3 * over.length;
        for (const o of this.list) {
          if (o === t || o.a.leaving) continue;
          const q = o.p;
          const h = CHIN * view.scale;
          const [ox, oy] = [Math.min(x + b.w, q.x + q.w) - Math.max(x, q.x), Math.min(y + b.h, q.y + h) - Math.max(y, q.y)];
          if (ox > 0 && oy > 0) hides += (ox * oy) / (q.w * h);
        }
        if (hides >= best) continue;
        best = hides;
        to = [x, y];
      }
    }
    if (!to) return false;
    [b.x, b.y] = to;
    return true;
  }

  // ------------------------------------------------------------------ every picture

  /** how soon a bubble at (x, y) that goes with its person is touched by `q`: 0 = not for a while … 1 = it is */
  private soon(t: Tag, x: number, y: number, q: Block, down = t.vy): number {
    const slow = STIR * this.d;
    const [vx, vy] = [t.vx - q.vx, down - q.vy];
    return Math.max(0, 1 - touch(x, y, t.b.w, t.b.h, Math.abs(vx) < slow ? 0 : vx, Math.abs(vy) < slow ? 0 : vy, q, NEAR * this.d) / AHEAD);
  }
  /** how far up a bubble that hangs at (x, y) and goes down with `vy` has to go now; and in `ahead`: in a moment */
  private lift(t: Tag, x: number, y: number, vy: number): number {
    const { d, blocks } = this;
    const { h } = t.b;
    let up = 0;
    this.ahead = 0;
    let done = 0;
    for (let n = 0; n < blocks.length; n++) {
      let pick = -1;
      let [more, full, early] = [0, 0, false];
      for (let i = 0; i < blocks.length; i++) {
        if (i < 31 && (done >> i) & 1) continue;
        const q = blocks[i]!;
        // where that one will be when the spring has got there
        const need = y + h + GAP * d - q.y - up + Math.max(0, vy - q.vy) * LAG;
        if (need <= 0) continue;
        const soon = this.soon(t, x, y - up, q, vy);
        if (soon <= 0) continue;
        // the lowest one first, then what is above it
        if (pick >= 0 && need >= full) continue;
        pick = i;
        full = need;
        more = need * soon * soon * (3 - 2 * soon);
        early = soon > 0.3;
      }
      if (pick < 0) break;
      done |= 1 << pick;
      if (early) this.ahead = up + full;
      up += more;
    }
    return up;
  }
  private ahead = 0;
  /** one more thing to keep clear of; the same objects every picture */
  private block(x: number, y: number, w: number, h: number, vx: number, vy: number): void {
    const q = (this.pool[this.blocks.length] ??= { x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0 });
    q.x = x;
    q.y = y;
    q.w = w;
    q.h = h;
    q.vx = vx;
    q.vy = vy;
    this.blocks.push(q);
  }
  private readonly pool: Block[] = [];

  /** so far up `t` has to stay for the words of `u`, on its way down; 0: they are not in its way */
  private hangs(t: Tag, u: Tag): number {
    const [b, c, m] = [t.b, u.b, GAP * this.d];
    if (u === t || !u.say || u.brief || u.talk.goal !== 1 || c.y < b.y + b.h * 0.5 || c.x > b.x + b.w + m || b.x > c.x + c.w + m) return 0;
    return Math.max(0, this.over(t) + b.h + 3 * this.d - c.y);
  }
  /** the most important first; but whoever hangs over somebody else since the picture stood goes after them */
  private line(t: Tag): void {
    const { turns, speak } = this;
    if (turns.includes(t)) return;
    if (t.above) {
      let any = false;
      if (!t.brief)
        for (const u of speak) {
          if (!this.hangs(t, u)) continue;
          any = true;
          this.line(u);
        }
      t.above = any;
    }
    turns.push(t);
  }

  /** `moves`: the island does */
  private glide(dt: number, now: boolean, moves: boolean): boolean {
    const { orbit, widget } = this.host;
    const { d, blocks } = this;
    let on = this.show(dt, now);
    blocks.length = this.heads.length = 0;
    if (moves) this.pass();
    // it has just stopped, and the best places are about to be given out: all stay as they are until then
    const waits = moves && this.movedAt !== this.t;
    for (const t of this.speak) {
      if (!t.away && t.edge.at === 0) continue;
      const h = this.headOf(t);
      this.heads.push(h);
      t.ex.go(h.x);
      t.ey.go(h.y);
      // just come: it stands there and only fades in
      if (now || t.edge.at < 0.05) {
        t.ex.set(h.x);
        t.ey.set(h.y);
      } else {
        on = t.ex.step(dt, THERE) || on;
        on = t.ey.step(dt, THERE) || on;
      }
      if (t.away) this.block(t.ex.at, t.ey.at, h.w, h.h, 0, 0);
    }
    const mine = widget ? undefined : this.byId(ME_ID);
    if (mine) {
      const n = this.nameBox(mine);
      this.block(n.x, n.y, n.w, n.h, mine.vx, mine.vy);
    }
    const { turns } = this;
    turns.length = 0;
    // turned that far it is another picture: what hung higher there comes down, or goes
    const { stood } = this;
    const other = Math.abs(orbit.view.cam.yaw - stood.yaw) > HANGS || Math.abs(Math.log(orbit.view.scale / stood.scale)) > HANGS;
    if (moves)
      for (const t of this.speak) {
        if (other) t.stray = false;
        this.line(t);
      }
    for (const t of moves ? turns : this.speak) {
      if (!t.say) continue;
      const { p, b, m } = t;
      const mid = p.x + p.w / 2;
      const gone = t.leaps && t.talk.at === 0;
      if (t.leaps && (gone || moves || now)) {
        t.leaps = false;
        t.talk.go(1);
        on = true;
      }
      if (now || gone) t.dx.set(t.dx.goal);
      else if (!t.leaps) on = t.dx.step(dt, THERE) || on;
      const y = this.over(t);
      b.x = clamp(mid + t.dx.at, 4 * d, Math.max(4 * d, orbit.w - b.w - 6 * d));
      // at rest from the place it was given, on the way from the head up; it stays there when its person sits down
      const holds = !moves && !widget && Math.abs(p.x - t.px) < SAT * d;
      const sunk = holds ? clamp(p.y - t.py, 0, b.h) : 0;
      if (holds) t.up.at += sunk - t.sunk;
      t.sunk = sunk;
      const from = moves ? 0 : t.high + sunk;
      const most = (moves ? REACH + STRETCH : REACH) * d;
      const reach = moves && (other || !t.above) ? most : Math.max(most, t.high);
      let need = from + this.lift(t, b.x, y - from, sunk ? 0 : t.vy);
      // not down through the words below it
      if (moves && t.above)
        for (const u of turns) {
          if (u === t) break;
          need = Math.max(need, this.hangs(t, u));
        }
      let far = Math.max(need, from + this.ahead);
      const first = this.rank(t) === 0;
      // in a moment its tail would end at somebody else's head
      const nears = moves && !widget && !t.stray && this.astray(t, y - t.up.at, AHEAD);
      let tight = !moves && t.tight;
      if (waits) need = far = t.up.goal;
      else if (moves && t.above) {
        // no higher than where the island stood, and there a little less was between them
        tight = far > reach + GAP * d;
        need = Math.min(need, reach);
        if (!tight) far = Math.min(far, reach);
        // whoever waits is not the one to go: down to its own head, and from the next picture on the others make room
        if (first && (tight || nears) && !turns.some((u) => this.rank(u) === 0 && this.hangs(t, u) > 0)) {
          t.above = tight = false;
          need = far = Math.min(t.up.at, reach);
        }
      }
      // all go straight to the places they were given (the widget gives none): nobody runs from one that only passes
      else if (!moves && !widget && this.t - this.planned < SETTLES) need = far = from;
      // is it still theirs? above them, no higher than the tail reaches, and not beyond the edge
      const top = widget || far > NEAR * d ? 4 * d : this.highest(t);
      const lean = Math.abs(mid - clamp(mid, b.x + 12 * d, b.x + b.w - 12 * d));
      const stray = moves && !widget && this.astray(t, y - Math.max(far, t.up.at));
      if (moves && !stray) t.stray = false;
      const lost = lean > LEAN * d || (!widget && (tight || (moves ? far > reach || (stray && !t.stray) : need > reach + b.h))) || y - far < top;
      if (t.shortAt !== Infinity && !waits) {
        if (lost) {
          t.brief = true;
          t.shortAt = this.t;
        } else if (t.brief) {
          if (now || this.t - t.shortAt > BACK) t.brief = false;
          else on = true;
        }
      }
      t.form.go(t.brief ? 1 : 0);
      if (now) t.form.set(t.form.goal);
      else on = t.form.step(dt, 0.01) || on;
      if (now || gone || t.form.at === 1) t.up.set(lost ? 0 : need);
      // it goes out where it is
      else if (t.leaps) t.up.speed = 0;
      else if (!t.brief) {
        // up in time; down slowly, but out of the way of what comes at it there
        let hurry = 0;
        if (moves && need < t.up.at) for (const q of blocks) hurry = Math.max(hurry, this.soon(t, b.x, y - t.up.at, q));
        const down = t.up.at - need;
        // … down quickly from where it is too high or about to stray, and never so slowly at last that it runs past its place
        t.up.go(need, down < 0 ? RISE : moves ? Math.max(SINK + (RISE - SINK) * hurry, nears || t.up.at > reach ? GLIDE : 0, Math.min(RISE, -t.up.speed / Math.max(down, THERE))) : GLIDE);
        on = t.up.step(dt, THERE) || on;
      } else {
        // what goes out on its way comes to a soft stop meanwhile
        t.up.go(t.up.at + t.up.speed / SHOW, SHOW);
        on = t.up.step(dt, THERE) || on;
      }
      b.y = Math.max(4 * d, y - t.up.at);
      const s = this.markOf(t);
      m.w = s.w;
      m.h = s.h;
      m.x = clamp(widget ? Math.min(p.x + p.w - s.w * 0.55, orbit.w - s.w - 2 * d) : mid - s.w / 2, 2 * d, Math.max(2 * d, orbit.w - s.w - 2 * d));
      m.y = widget ? p.y - s.w * 0.3 : p.y - s.h - this.hair;
      // two heads side by side: the sign of the second one goes above the first
      if (!widget && t.form.at > 0)
        for (const q of this.speak) {
          if (q === t) break;
          if (!q.say || q.away || q.form.at === 0) continue;
          const k = (1 - Math.min(1, Math.abs(q.m.x - m.x) / m.w)) * 2;
          const l = 1 - Math.min(1, Math.abs(q.m.y - m.y) / m.h);
          if (k > 0 && l > 0) m.y -= (m.y + m.h + d - q.m.y) * Math.min(1, k) * l * (2 - l) * q.form.at;
        }
      m.y = Math.max(2 * d, m.y);
      if (t.talk.goal !== 1) continue;
      // about to say it all again: the others make room first
      const back = t.brief && !lost && t.shortAt !== Infinity && this.t - t.shortAt > BACK - 0.35;
      const c = t.brief && !back ? m : b;
      this.block(c.x, c.y, c.w, c.h, t.vx, c === b ? t.vy - t.up.speed : t.vy);
    }
    return on;
  }
  /** with its top at `y` its tail would end at somebody else's head: it would read as their words; or will, in `s` seconds */
  private astray(t: Tag, y: number, s = 0): boolean {
    const { d, list } = this;
    const { p } = t;
    const tip = tipOf(y + t.b.h, p.y, d);
    // it reaches its own
    if (p.y - tip < 8 * d) return false;
    const mid = p.x + p.w / 2;
    for (const o of list) {
      if (o === t || o.a.leaving) continue;
      const q = o.p;
      const [x, top] = [mid + (t.vx - o.vx) * s, tip + (t.vy - o.vy) * s];
      if (x > q.x - 2 * d && x < q.x + q.w + 2 * d && top > q.y - 14 * d && top < q.y + q.h * 0.5) return true;
    }
    return false;
  }
  /** nobody else's head is on the way from `y` straight down to its own */
  private clear(t: Tag, y: number): boolean {
    const { d, list } = this;
    const mid = t.p.x + t.p.w / 2;
    for (const o of list) {
      if (o === t || o.a.leaving) continue;
      const q = o.p;
      if (mid > q.x - 2 * d && mid < q.x + q.w + 2 * d && q.y + q.h * 0.5 > y && q.y < t.p.y + 4 * d) return false;
    }
    return true;
  }
  private headOf(t: Tag): LabelBox {
    const { orbit } = this.host;
    return headBox(t.p.x + t.p.w / 2, t.p.y + 0.27 * orbit.view.scale, orbit.w, orbit.h, this.d, this.heads);
  }
  /** what comes and goes */
  private show(dt: number, now: boolean): boolean {
    let on = false;
    for (const t of this.list) {
      t.call.goal = t.named ? 1 : 0;
      t.edge.goal = t.away ? 1 : 0;
      for (const s of [t.talk, t.call, t.edge, t.calm]) {
        if (now) s.set(s.goal);
        // whoever only moves about does not keep the picture busy
        else if (dt > 0) on = (s.step(dt, 0.01) && (s !== t.calm || s.goal === 1)) || on;
        else on ||= s !== t.calm && s.at !== s.goal;
      }
      if (t.say && !t.leaps && t.talk.at === 0 && t.talk.goal === 0) t.say = false;
    }
    return on;
  }

  draw(): void {
    const { ctx, d, stamps } = this;
    const { widget, orbit } = this.host;
    this.write();
    if (!widget)
      for (const t of this.list) {
        if (t.call.at < 0.02) continue;
        const s = this.nameStamp(t);
        const x = t.p.x + t.p.w / 2 - s.w / 2;
        const y = this.nameY(t.p);
        if (x > orbit.w || x + s.w < 0 || y > orbit.h || y + s.h < 0) continue;
        this.put(t, 0, s, this.stand(t, 0, x, y), t.call.at);
      }
    // the most important ones last, so that nothing is over their words; who falls silent is under all
    const l = this.drawn;
    l.length = 0;
    for (const t of this.list) if (t.say && t.talk.at >= 0.02 && !this.speak.includes(t)) l.push(t);
    for (let i = this.speak.length - 1; i >= 0; i--) {
      const t = this.speak[i]!;
      if (t.say && t.talk.at >= 0.02) l.push(t);
    }
    for (let i = 0; i < l.length; i++) {
      const t = l[i]!;
      if (t.wiped !== stamps.wiped) this.stampOf(t);
      const k = t.form.at;
      const [words, sign] = [t.talk.at * (1 - k), t.talk.at * k];
      // (no room for the words of somebody who has no mark: then there is nothing)
      if (sign > 0.02 && (widget || marked(t.level))) {
        const s = this.markOf(t);
        const o = this.stand(t, 2, t.m.x, t.m.y);
        ctx.globalAlpha = sign;
        stamps.put(ctx, s, o.x, o.y);
      }
      if (words <= 0.02) continue;
      const o = this.stand(t, 1, t.b.x, t.b.y);
      this.put(t, 1, t.stamp!, o, words);
      ctx.globalAlpha = words;
      const [mid, head] = [t.p.x + t.p.w / 2, t.p.y - d];
      drawTail(ctx, { x: o.x, y: o.y, w: t.b.w, h: t.b.h }, mid, head, t.level, d, widget);
      this.front(i, clamp(mid, o.x + 12 * d, o.x + t.b.w - 12 * d), o.y + t.b.h, tipOf(o.y + t.b.h, head, d, widget));
    }
    for (const t of this.list) {
      if (t.edge.at < 0.02) continue;
      ctx.globalAlpha = t.edge.at;
      const r = (this.heads[0]?.w ?? 40 * d) / 2;
      drawHead(ctx, { x: t.ex.at, y: t.ey.at, w: 2 * r, h: 2 * r }, this.host.faceOf(t.a), t.p.x + t.p.w / 2, t.p.y + 0.27 * orbit.view.scale, d, t.a.id === this.host.hovered);
    }
    ctx.globalAlpha = 1;
  }
  /**
   * The names of the projects on their boards: ink on the face of the board, as large and as slanted as that
   * is on the picture, so it is part of the island and not of the page. Too small to read, there is only the
   * board. Whoever stands before it, and the thin pole of the bunting, cuts the name as they do the board;
   * behind a tree it goes softly.
   */
  private write(): void {
    const { host, ctx, d, boards } = this;
    boards.length = 0;
    if (host.widget || host.posing) return;
    host.sim.signs(boards);
    if (!boards.length) return;
    const { orbit } = host;
    const { cam, scale } = orbit.view;
    const flat = Math.cos(cam.pitch - SIGN.lean);
    const size = SIGN.ink * scale;
    const seen = clamp((size * flat - LEGIBLE[1] * d) / ((LEGIBLE[0] - LEGIBLE[1]) * d), 0, 1);
    if (seen === 0) return;
    for (let i = 0; i < boards.length; i++) {
      const s = boards[i]!;
      if (!s.text || s.fade >= 1) continue;
      const [x, y] = orbit.toScreen(s.x, s.y, s.z);
      const { room } = signFace(s.tint);
      const w = room * scale;
      const h = size * flat;
      if (x - w / 2 > orbit.w || x + w / 2 < 0 || y - h > orbit.h || y + h < 0) continue;
      const depth = orbit.near(s.x, s.z);
      let alpha = (1 - s.fade) * seen;
      alpha *= 1 - soft(this.shaded(i, s, room), BEHIND);
      if (alpha <= 0) continue;
      ctx.save();
      const pole = this.pole(depth, x, y, w, h);
      if (pole) this.without(x, y, w, h, () => ctx.rect(pole[0], y - h, pole[1] - pole[0], 2 * h));
      for (let k = this.list.length - 1; k >= 0; k--) {
        const { p, depth: near } = this.list[k]!;
        // the furthest first: all others are behind it
        if (near <= depth) break;
        const ox = Math.min(x + w / 2, p.x + p.w) - Math.max(x - w / 2, p.x);
        const oy = Math.min(y + h / 2, p.y + p.h) - Math.max(y - h / 2, p.y);
        if (ox <= 0 || oy <= 0) continue;
        alpha *= 1 - soft((ox * oy) / (w * h), CUT);
        // a head, and what is below it
        const [mid, r] = [p.x + p.w / 2, 0.31 * scale];
        this.without(x, y, w, h, () => ctx.ellipse(mid, p.y + r, r, r, 0, 0, 2 * Math.PI));
        this.without(x, y, w, h, () => ctx.rect(mid - 0.26 * scale, p.y + r * 1.4, 0.52 * scale, p.h));
      }
      ctx.globalAlpha = alpha;
      if (alpha > 0) drawBoardName(ctx, s.text, x, y, size, flat, w);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  /** how much of the name on a board, the `i`th, is behind a tree. Looked at again only when the island has turned, or the board is another one */
  private shaded(i: number, s: Sign, room: number): number {
    const { host } = this;
    if (!host.behind) return 0;
    const { cam } = host.orbit.view;
    const was = this.shade[i];
    if (was && was.cam === cam && was.x === s.x && was.z === s.z && was.room === room) return was.share;
    let n = 0;
    for (let k = 0; k < LOOKS; k++) {
      const at = ((k + 0.5) / LOOKS - 0.5) * room;
      if (host.behind(s.x + cam.r[0] * at, s.y, s.z + cam.r[2] * at)) n++;
    }
    this.shade[i] = { cam, x: s.x, z: s.z, room, share: n / LOOKS };
    return n / LOOKS;
  }
  private readonly shade: { cam: unknown; x: number; z: number; room: number; share: number }[] = [];
  /** from now on nothing is written there (around a name at x, y) */
  private without(x: number, y: number, w: number, h: number, there: () => void): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.rect(x - w, y - h, 2 * w, 2 * h);
    there();
    ctx.clip('evenodd');
  }
  /** the pole of the bunting is before a name there: from where to where, device px */
  private pole(depth: number, x: number, y: number, w: number, h: number): readonly [number, number] | null {
    const { orbit } = this.host;
    const [px, top, pz] = LINE_POLE;
    if (orbit.near(px, pz) <= depth) return null;
    const [sx, sy] = orbit.toScreen(px, top, pz);
    // (with its ink)
    const r = LINE_POLE_R * orbit.view.scale + this.d;
    if (sx + r < x - w / 2 || sx - r > x + w / 2 || sy > y + h || orbit.toScreen(px, 0, pz)[1] < y - h) return null;
    return [sx - r, sx + r];
  }
  /** the tail of `drawn[n]`, at `x` from `y` down to `tip`, goes behind the words of the others: that part of them once more */
  private front(n: number, x: number, y: number, tip: number): void {
    const { ctx, d, stamps, drawn } = this;
    for (let i = 0; i < n; i++) {
      const q = drawn[i]!;
      const words = q.talk.at * (1 - q.form.at);
      if (words <= 0.02 || q.wiped !== stamps.wiped) continue;
      const o = q.at[1];
      const [top, end] = [Math.max(y + 2 * d, o.y - d), Math.min(tip + 2 * d, o.y + q.b.h + d)];
      const [l, r] = [Math.max(x - 7 * d, o.x - d), Math.min(x + 7 * d, o.x + q.b.w + d)];
      if (end <= top || r <= l) continue;
      const f = this.fineOf(q, 1);
      if (f) {
        ctx.globalAlpha = words;
        this.fine!.part(ctx, f, o.x, o.y, l - o.x, top - o.y, r - l, end - top);
      }
      ctx.globalAlpha = f ? words * q.calm.at : words;
      if (!f || q.calm.at > 0.02) stamps.part(ctx, q.stamp!, f ? Math.round(o.x) : o.x, f ? Math.round(o.y) : o.y, l - o.x, top - o.y, r - l, end - top);
    }
  }
  /** words on their way are equally sharp in every picture; when they stand, the ones for whole pixels come through */
  private put(t: Tag, which: 0 | 1, s: Stamp, o: Spot, alpha: number): void {
    const { ctx, stamps } = this;
    const f = this.fineOf(t, which);
    if (f) {
      ctx.globalAlpha = alpha;
      this.fine!.put(ctx, f, o.x, o.y);
      if (t.calm.at <= 0.02) return;
    }
    ctx.globalAlpha = f ? alpha * t.calm.at : alpha;
    stamps.put(ctx, s, f ? Math.round(o.x) : o.x, f ? Math.round(o.y) : o.y);
  }
  /** null: they stand, or the fine ones are not painted yet */
  private fineOf(t: Tag, which: 0 | 1): Stamp | null {
    if (!this.fine || t.calm.at === 1 || t.fineWiped !== this.fine.wiped) return null;
    return t.fine[which];
  }
  /** paints the next of the words for the way that is missing; false: all are there */
  private refine(): boolean {
    const { fine, d } = this;
    const { widget } = this.host;
    if (!fine) return false;
    for (const t of this.list) {
      if (t.fineWiped !== fine.wiped) t.fine[0] = t.fine[1] = null;
      t.fineWiped = fine.wiped;
      const { name, text, level, stamp } = t;
      if (t.say && !t.fine[1] && stamp) {
        t.fine[1] = fine.get(`${level}|${name}|${text}`, stamp.w, stamp.h, stamp.pad, (c, b) => drawSpeech(c, b, name, text, level, d, widget));
        // the sheet was full: what lay on it has to be painted again, and this one is there
        t.fineWiped = fine.wiped;
        return true;
      }
      if (t.named && !t.fine[0] && t.tag) {
        const { tag, a } = t;
        const { displayName } = a.snap;
        t.fine[0] = fine.get(`${a.kind === 'me' ? 1 : 0}${a.kind === 'resident' ? 1 : 0}|${displayName}`, tag.w, tag.h, tag.pad, (c, b) => void drawName(c, displayName, b.x + b.w / 2, b.y + b.h / 2, d, { muted: a.kind === 'resident', bold: a.kind === 'me' }));
        t.fineWiped = fine.wiped;
        return true;
      }
    }
    return false;
  }
  /** some words have none for the way yet */
  get coarse(): boolean {
    if (!this.fine) return false;
    for (const t of this.list) if ((t.say && t.stamp && !(t.fine[1] && t.fineWiped === this.fine.wiped)) || (t.named && t.tag && !(t.fine[0] && t.fineWiped === this.fine.wiped))) return true;
    return false;
  }
  /** paints them, one after the other */
  *refining(): Chore {
    for (let n = 0; n < 200 && this.refine(); n++) yield;
  }
  /** words that stand still stand on whole pixels, words that glide do not */
  private stand(t: Tag, which: 0 | 1 | 2, x: number, y: number): Spot {
    const k = t.calm.at;
    const o = t.at[which];
    const [ix, iy] = [Math.abs(x - o.x) > 0.75 || o.x % 1 !== 0 ? Math.round(x) : o.x, Math.abs(y - o.y) > 0.75 || o.y % 1 !== 0 ? Math.round(y) : o.y];
    o.x = k === 1 ? ix : x + (ix - x) * k;
    o.y = k === 1 ? iy : y + (iy - y) * k;
    return o;
  }

  // ------------------------------------------------------------------ the pointer

  /**
   * Who is there, words before people, the nearest first; device px. `rests`: the pointer does, so words
   * that only pass under it do not count, unless they are those of the one it is on already.
   */
  at(x: number, y: number, rests = false): Hit | null {
    const r = (this.heads[0]?.w ?? 0) / 2;
    for (const t of this.list) if (t.away && Math.hypot(x - t.ex.at - r, y - t.ey.at - r) <= r) return { id: t.a.id, bubble: false, delivered: false, away: true };
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const t = this.drawn[i]!;
      if (!t.say || t.talk.goal !== 1 || (t.brief && !this.host.widget && !marked(t.level))) continue;
      // the mark the pointer came to has become a name: where it was is still theirs, or they would be lost by being found
      if ((within(t.brief ? t.m : t.b, x, y) || (t === this.card && within(t.m, x, y))) && !(rests && this.passes(t, x, y))) return { id: t.a.id, bubble: true, delivered: t.level === 'delivered', away: false };
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i]!;
      // whose face is behind the trunk is not seen: the click is for the trunk
      if (t.a.kind !== 'me' && !t.a.leaving && within(t.p, x, y) && !this.host.hidden(t.a)) return { id: t.a.id, bubble: false, delivered: false, away: false };
    }
    return null;
  }
  /** words that are over this point now will not stay there: on the way to their place, or with somebody who walks */
  private passes(t: Tag, x: number, y: number): boolean {
    if (t.a.id === this.host.hovered) return false;
    return this.stale || walks(t.a) || ((t.dx.busy || t.up.busy) && !this.ends(t, x, y));
  }
  /** they will hang over this point when they are where they go to now */
  private ends(t: Tag, x: number, y: number): boolean {
    if (t.brief) return within(t.m, x, y);
    const { b, p } = t;
    const { d } = this;
    const left = clamp(p.x + p.w / 2 + t.dx.goal, 4 * d, Math.max(4 * d, this.host.orbit.w - b.w - 6 * d));
    const top = Math.max(4 * d, this.over(t) - t.up.goal);
    return x >= left && x <= left + b.w && y >= top && y <= top + b.h;
  }
  /** the places are about to be given out, or some words are on their way to this point: who is there cannot be told yet */
  soonAt(x: number, y: number): boolean {
    if (this.stale) return true;
    for (const t of this.speak) if (t.say && !walks(t.a) && (t.leaps || t.talk.goal === 1) && !(t.talk.goal === 1 && within(t.brief ? t.m : t.b, x, y)) && this.ends(t, x, y)) return true;
    return false;
  }
  /** somebody has words over the head */
  get speaking(): boolean {
    return this.speak.length > 0;
  }
  /** a head is at the edge */
  get anyAway(): boolean {
    return this.list.some((t) => t.away);
  }
}

/** how soon a box that moves (vx, vy) against another one comes nearer to it than `m`, s; 0 = it is, Infinity = never */
function touch(x: number, y: number, w: number, h: number, vx: number, vy: number, q: LabelBox, m: number): number {
  // the room before and behind it, each way: less than nothing while they are side by side
  const [l, r, a, b] = [q.x - m - x - w, x - q.x - q.w - m, q.y - m - y - h, y - q.y - q.h - m];
  const from = Math.max(0, vx < 0 ? begins(r, -vx) : begins(l, vx), vy < 0 ? begins(b, -vy) : begins(a, vy));
  const to = Math.min(vx < 0 ? ends(l, -vx) : ends(r, vx), vy < 0 ? ends(a, -vy) : ends(b, vy));
  return from < to ? from : Infinity;
}
const begins = (room: number, v: number): number => (v ? room / v : room < 0 ? 0 : Infinity);
const ends = (room: number, v: number): number => (v ? -room / v : room < 0 ? Infinity : 0);
/** how much is gone when it is `x`: from the first of the two on, all at the second */
function soft(x: number, [from, to]: readonly [number, number]): number {
  const k = clamp((x - from) / (to - from), 0, 1);
  return k * k * (3 - 2 * k);
}
function nameFont(d: number, bold: boolean): string {
  return `${bold ? 700 : 600} ${12 * d}px ${FONT}`;
}
