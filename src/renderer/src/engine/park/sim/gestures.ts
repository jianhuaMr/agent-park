/**
 * A small thing somebody does in between, right where they are (pure): looks up, waves, points,
 * stretches. It lies over what they do and is over by itself; whoever is sent off drops it. One at a
 * time: a new one takes the place of the last.
 */
import type { PoseName } from '../art/person';
import type { Actor } from './sim';

export interface Point {
  x: number;
  z: number;
}
export interface Gesture {
  /** null: only the head */
  pose: PoseName | null;
  /** sim time it begins (it may be in a moment), and how long it takes (s) */
  at: number;
  span: number;
  /** where the body turns, for who stands; null: it stays */
  body: number | null;
  /** what the head turns to: a direction or something in the park; null: as the pose has it */
  look: number | Point | null;
  /** how far the head goes up for it (rad, negative: up); null: as the pose has it */
  tilt: number | null;
  /** a feeling about their work: also when they are not free */
  mood: boolean;
}

export class Gestures {
  private readonly of_ = new Map<Actor, Gesture>();

  give(a: Actor, at: number, span: number, g: Partial<Omit<Gesture, 'at' | 'span'>>): void {
    this.of_.set(a, { pose: null, body: null, look: null, tilt: null, mood: false, ...g, at, span });
  }
  /** what they do now; null: nothing, or not yet */
  of(a: Actor, t: number): Gesture | null {
    const g = this.of_.get(a);
    return g && t >= g.at && t < g.at + g.span && a.spot !== null && a.air === null ? g : null;
  }
  /** now or in a moment */
  has(a: Actor): boolean {
    return this.of_.has(a);
  }
  drop(a: Actor): void {
    this.of_.delete(a);
  }
  /** those that are over; `ok`: they may still do something like this */
  step(t: number, ok: (a: Actor, g: Gesture) => boolean): void {
    for (const [a, g] of this.of_) if (t >= g.at + g.span || a.spot === null || a.air !== null || !ok(a, g)) this.of_.delete(a);
  }
  clear(): void {
    this.of_.clear();
  }
  get busy(): boolean {
    return this.of_.size > 0;
  }
}
