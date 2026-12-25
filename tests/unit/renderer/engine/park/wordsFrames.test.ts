/**
 * What the words over the heads cost (docs/tasks/V012.md, B): pictures while a word or a name comes or
 * goes, and none while it only waits for its time. Where nothing else moves, the island is not painted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { ParkEngine } from '../../../../../src/renderer/src/engine/park/engine';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';
import { agent } from './people';

const card = vi.hoisted(() => ({ pictures: 0 }));
vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    lost = false;
    mesh = (): unknown => ({});
    free(): void {}
    setStill(): void {}
    rest(): void {}
    mark(): () => boolean {
      return () => true;
    }
    destroy(): void {}
    render(w: number, h: number, _: unknown, __: unknown, how: { unseen?: boolean }): { w: number; h: number } {
      if (!how.unseen) card.pictures++;
      return { w, h };
    }
  }
}));

let dom: FakeLoop;
let open: ParkEngine[] = [];
beforeEach(() => {
  dom = installFakeDom();
  vi.setSystemTime(new Date(2026, 5, 10, 11, 0, 0));
  Object.assign(window, { innerWidth: 1424 });
  card.pictures = 0;
});
afterEach(() => {
  for (const e of open) e.destroy();
  open = [];
  dom.restore();
});

const at = (id: string, p: Partial<AgentSnapshot> = {}): AgentSnapshot => agent(id, { statusSince: Date.now(), lastActivityAt: Date.now(), staffId: `p-${id}`, ...p });
type Over = { a: { id: string }; say: boolean; brief: boolean; text: string; name: string; talk: { at: number } };

/** a park where nothing moves by itself (focus mode, or less motion), with a pointer */
class Park {
  readonly e: ParkEngine;
  private readonly on: Record<string, ((e: unknown) => void)[]> = {};
  constructor(o: { reducedMotion?: boolean; focusMode?: boolean }) {
    const canvas = Object.assign(fakeCanvas(new Map(), 1424, 861), {
      addEventListener: (type: string, f: (e: unknown) => void) => void (this.on[type] ??= []).push(f),
      removeEventListener: () => {},
      focus: () => {}
    });
    const deaf = { addEventListener: () => {}, removeEventListener: () => {} };
    Object.assign(window, deaf);
    Object.assign(document, { elementFromPoint: () => canvas, hidden: false, ...deaf });
    this.e = new ParkEngine({ canvas, scene: 'office', locale: 'en', ...o } as never);
    open.push(this.e);
  }
  /** so many seconds go by; how many pictures were painted meanwhile */
  async run(sec: number): Promise<number> {
    const before = card.pictures;
    for (let i = 0; i < Math.round(sec * 60); i++) await dom.wakeAfter(1000 / 60);
    return card.pictures - before;
  }
  private send(type: string, x: number, y: number): void {
    const e = { clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 0, shiftKey: false, ctrlKey: false, timeStamp: dom.now, preventDefault: () => {} };
    for (const f of this.on[type] ?? []) f(e);
  }
  /** the pointer goes to the middle of somebody */
  onto(id: string): void {
    const r = this.e.agentScreenRect(id)!;
    this.send('pointermove', r.x + r.width / 2, r.y + r.height * 0.6);
  }
  away(): void {
    this.send('pointerleave', 0, 0);
  }
  over(id: string): Over {
    return (this.e as unknown as { tags: { list: Over[] } }).tags.list.find((t) => t.a.id === id)!;
  }
}

describe('the words over the heads and the pictures', () => {
  it('a word about a change: pictures while it comes and goes, none in the three seconds between, none after', async () => {
    const p = new Park({ focusMode: true });
    p.e.setAgents([at('x'), at('y')]);
    await p.run(40);
    expect(await p.run(5)).toBe(0);
    // (somebody who has stopped: a failure would go on moving by itself, with its smoke)
    p.e.setAgents([at('x', { status: 'idle', activity: 'none' }), at('y')]);
    // it comes …
    expect(await p.run(1.2)).toBeGreaterThan(3);
    expect([p.over('x').say, p.over('x').brief, p.over('x').text, p.over('x').talk.at]).toEqual([true, false, 'Idle', 1]);
    // … and is there: nothing is painted for it
    expect(await p.run(1.7)).toBe(0);
    expect(p.over('x').brief).toBe(false);
    // its time is over: it goes, and that is all
    expect(await p.run(0.8)).toBeGreaterThan(3);
    expect(p.over('x').say).toBe(false);
    expect(await p.run(10)).toBe(0);
  });

  it('a name under the pointer: nothing for the 150 ms it waits, pictures while it comes, none while it is there, and the same on its way out', async () => {
    const p = new Park({ focusMode: true });
    p.e.setAgents([at('x'), at('y')]);
    await p.run(40);
    expect(await p.run(5)).toBe(0);
    p.onto('x');
    // somebody is under the pointer: one picture for the page, and then it waits
    expect(await p.run(0.13)).toBeLessThanOrEqual(1);
    expect(p.over('x').say).toBe(false);
    expect(await p.run(0.6)).toBeGreaterThan(3);
    expect([p.over('x').say, p.over('x').name, p.over('x').text, p.over('x').talk.at]).toEqual([true, 'x', 'Editing', 1]);
    expect(await p.run(5)).toBe(0);
    p.away();
    expect(await p.run(0.28)).toBeLessThanOrEqual(1);
    expect(p.over('x').talk.at).toBe(1);
    expect(await p.run(0.6)).toBeGreaterThan(3);
    expect(p.over('x').say).toBe(false);
    expect(await p.run(10)).toBe(0);
  });

  it('with less motion: one picture when the word is there, one when it has gone, and the name the same', async () => {
    const p = new Park({ reducedMotion: true });
    p.e.setAgents([at('x'), at('y')]);
    await p.run(40);
    expect(await p.run(5)).toBe(0);
    p.e.setAgents([at('x'), at('y', { status: 'idle', activity: 'none' })]);
    expect(await p.run(2.9)).toBeLessThanOrEqual(2);
    expect([p.over('y').say, p.over('y').text, p.over('y').talk.at]).toEqual([true, 'Idle', 1]);
    expect(await p.run(0.3)).toBeLessThanOrEqual(2);
    expect(p.over('y').say).toBe(false);
    expect(await p.run(5)).toBe(0);
    p.onto('x');
    expect(await p.run(1)).toBeLessThanOrEqual(3);
    expect([p.over('x').say, p.over('x').talk.at]).toEqual([true, 1]);
    p.away();
    expect(await p.run(1)).toBeLessThanOrEqual(3);
    expect(p.over('x').say).toBe(false);
    expect(await p.run(5)).toBe(0);
  });
});
