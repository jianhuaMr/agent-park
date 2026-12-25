import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardPointer, LOOK_MS, REST_LOOK_MS, RESTS_AFTER_MS } from '../../../src/main/shell/boardPointer';

// the board on a display to the right of the primary one, without the focus
let cursor = { x: 1500, y: 100 };
let waits = true;
let moves: Array<[number, number]> = [];
let looks = 0;
let pointer: BoardPointer;

beforeEach(() => {
  vi.useFakeTimers();
  cursor = { x: 1500, y: 100 };
  waits = true;
  moves = [];
  looks = 0;
  pointer = new BoardPointer({
    waits: () => waits,
    area: () => ({ x: 1440, y: 0, width: 1180, height: 820 }),
    cursor: () => (looks++, cursor),
    move: (x, y) => {
      moves.push([x, y]);
      pointer.heard('mouseMove'); // Electron says its own moves there as well
    }
  });
});
afterEach(() => {
  pointer.stop();
  vi.useRealTimers();
});

describe('BoardPointer (macOS: the pointer over a board without the focus)', () => {
  it('does nothing until the pointer comes', () => {
    vi.advanceTimersByTime(60_000);
    expect(pointer.running).toBe(false);
    expect(looks).toBe(0);
  });

  it('tells the page where the pointer is, in px of the page, once for every place', () => {
    pointer.heard('mouseEnter');
    vi.advanceTimersByTime(LOOK_MS * 3);
    expect(moves).toEqual([[60, 100]]);
    cursor = { x: 1510, y: 120 };
    vi.advanceTimersByTime(LOOK_MS);
    expect(moves).toEqual([[60, 100], [70, 120]]);
  });

  it('one timer, however many moves are heard', () => {
    pointer.heard('mouseEnter');
    pointer.heard('mouseMove');
    pointer.heard('mouseLeave'); // Chromium says one for the first move that it drops
    looks = 0;
    vi.advanceTimersByTime(LOOK_MS);
    expect(looks).toBe(1);
    expect(pointer.running).toBe(true);
  });

  it('looks less often once the pointer rests, and often again when it moves', () => {
    pointer.heard('mouseEnter');
    vi.advanceTimersByTime(RESTS_AFTER_MS + LOOK_MS * 4);
    looks = 0;
    vi.advanceTimersByTime(REST_LOOK_MS * 5);
    expect(looks).toBe(5);
    cursor = { x: 1600, y: 200 };
    vi.advanceTimersByTime(REST_LOOK_MS);
    looks = 0;
    vi.advanceTimersByTime(LOOK_MS * 5);
    expect(looks).toBe(5);
  });

  it('ends when the pointer goes out (the edges of the next display are not the board)', () => {
    for (const out of [{ x: 1439, y: 100 }, { x: 2620, y: 100 }, { x: 1500, y: 820 }]) {
      cursor = { x: 1500, y: 100 };
      pointer.heard('mouseEnter');
      expect(pointer.running).toBe(true);
      cursor = out;
      vi.advanceTimersByTime(LOOK_MS);
      expect(pointer.running).toBe(false);
    }
  });

  it('ends when the board gets the focus or is not shown: the system tells the page itself', () => {
    pointer.heard('mouseEnter');
    waits = false;
    vi.advanceTimersByTime(LOOK_MS);
    expect(pointer.running).toBe(false);
    pointer.heard('mouseMove');
    expect(pointer.running).toBe(false);
  });

  it('says nothing while a button is down, and goes on after it', () => {
    pointer.heard('mouseEnter');
    pointer.heard('mouseDown');
    cursor = { x: 1700, y: 300 };
    pointer.heard('mouseMove');
    vi.advanceTimersByTime(5000);
    expect(moves).toEqual([]);
    pointer.heard('mouseUp');
    vi.advanceTimersByTime(LOOK_MS);
    expect(moves).toEqual([[260, 300]]);
  });

  it('a press whose end was not heard does not end it for good', () => {
    pointer.heard('mouseDown');
    pointer.heard('mouseEnter');
    expect(pointer.running).toBe(true);
  });
});
