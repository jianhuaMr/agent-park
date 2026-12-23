/**
 * What the widget does about the pointer, without a page: when the window takes clicks at all, when
 * a hover card may open, and when the window may change its size.
 */
import type { AgentId } from '@shared/types';

/**
 * The window takes the pointer while there is a reason to; else clicks go through to what is
 * behind. A hand that holds something is a reason of its own: the pointer may be far outside then.
 */
export class Taking {
  private readonly why = new Set<string>();
  private told: boolean | null = null;
  constructor(private readonly tell: (on: boolean) => void) {}

  set(why: 'dom' | 'island' | 'drag' | 'turn', on: boolean): void {
    if (on) this.why.add(why);
    else this.why.delete(why);
    this.sync();
  }
  sync(): void {
    const on = this.why.size > 0;
    if (on === this.told) return;
    this.told = on;
    this.tell(on);
  }
}

export interface Hover {
  id: AgentId;
  center: number;
}

/** The hover card: `delay` ms after the pointer came to somebody; none while a hand holds or turns the island. */
export class HoverCard {
  private target: AgentId | null = null;
  /** the island turned under the pointer: the card comes back when the pointer moves */
  private asleep = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private readonly o: {
      delay: number;
      show(h: Hover | null): void;
      /** a hand is on the widget */
      busy(): boolean;
      /** where the island is turned to, if it turns */
      yaw(): number | undefined;
      /** where somebody is now, once the island has turned */
      center(id: AgentId): number | null;
      /** it stands again: find out who is under the pointer now (tells `over`) */
      look(): void;
    }
  ) {}

  over(id: AgentId | null, center: number): void {
    if (this.target === id && !this.asleep) return;
    this.asleep = false;
    this.target = id;
    this.stop();
    if (id) this.wait(id, center);
    else this.o.show(null);
  }
  /** the island begins to turn: nobody can say who will be under the pointer */
  away(): void {
    this.asleep = true;
    this.stop();
    this.o.show(null);
  }
  /** the pointer moved; whoever it is still on after a turn is not told by `over` */
  moved(): void {
    if (!this.asleep) return;
    this.asleep = false;
    if (this.target) this.wait(this.target, this.o.center(this.target));
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private wait(id: AgentId, center: number | null, turned = false): void {
    // gone out of the picture meanwhile
    if (center === null) return;
    const yaw = this.o.yaw();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.o.busy()) return;
      // let go, it still rolls on: the card waits until it stands
      if (this.o.yaw() !== yaw) return this.wait(id, this.o.center(id), true);
      if (turned) {
        this.o.look();
        // somebody else, or nobody: `over` has seen to it
        if (this.target !== id) return;
      }
      this.o.show({ id, center });
    }, this.o.delay);
  }
}

/**
 * The size of the window: larger at once, smaller a moment later (hover hops between cards), and
 * not at all while a hand holds the island: a transparent window flashes when it changes its size.
 */
export class WindowSize {
  private last = { w: 0, h: 0 };
  private want = { w: 0, h: 0 };
  private held = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private readonly send: (w: number, h: number) => void,
    private readonly delay: number
  ) {}

  fit(w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    this.want = { w, h };
    if (this.held) return;
    this.stop();
    const { last } = this;
    if (w >= last.w && h >= last.h) {
      if (w !== last.w || h !== last.h) this.go(w, h);
      return;
    }
    if (w > last.w || h > last.h) this.go(Math.max(w, last.w), Math.max(h, last.h));
    this.timer = setTimeout(() => this.go(w, h), this.delay);
  }
  hold(on: boolean): void {
    this.held = on;
    if (on) this.stop();
    else this.fit(this.want.w, this.want.h);
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private go(w: number, h: number): void {
    this.last = { w, h };
    this.send(w, h);
  }
}
