/**
 * A click on the ground sends me there (docs/tasks/V011.md E1): I look there with the press itself, and
 * set out WALK_AFTER ms after it was let go of, when it can no longer have been the quick first half of
 * a double click. A second press that comes later all the same takes the way back. Only the timing
 * (pure): which press may send me, and where to, is for the engine to say.
 */
import { WALK_AFTER } from './feel';

interface Place {
  x: number;
  z: number;
}
/** what I do; each says whether anything came of it */
export interface Walker {
  look(x: number, z: number): boolean;
  walk(x: number, z: number): boolean;
  /** takes back the last look, and the way that followed it */
  back(): boolean;
}

export class GroundClick {
  /** the ground under the press, as long as it may send me */
  private at: Place | null = null;
  /** I look, or am on my way, because of the last press: a second one takes that back */
  private mine = false;
  /** … on my way, not only looking */
  private left = false;
  /** the system has counted this press: a mouse's at once, a finger's only when it was a tap, never when it pulls */
  private told = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly me: Walker) {}

  /** a button goes down; `at`: the ground there, null: this press sends me nowhere */
  press(at: Place | null): void {
    this.cancel();
    this.at = at;
    this.told = false;
  }
  /** … and the system counts it (`mousedown.detail`): 2 is the second of two at one place within the time of a double click */
  counted(n: number): void {
    this.told = true;
    if (n > 1) return this.undo();
    this.mine = this.at !== null && this.me.look(this.at.x, this.at.z);
    this.left = false;
    // nobody there who could go
    if (!this.mine) this.cancel();
  }
  /** it pulls, so it was no click. A walk that a finger's tap before it began was meant, and goes on */
  pulled(): void {
    if (this.told || !this.left) this.undo();
    else this.cancel();
  }
  /** the button is let go of; `at`: the ground there, null: that is something else by now */
  letGo(at: Place | null): void {
    if (!this.at || !at) return this.cancel();
    const { x, z } = at;
    this.timer = setTimeout(() => {
      this.cancel();
      this.left = this.me.walk(x, z);
    }, WALK_AFTER);
  }
  /** whoever has not set out yet stays */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = this.at = null;
  }
  private undo(): void {
    this.cancel();
    if (this.mine) this.me.back();
    this.mine = false;
  }
}
