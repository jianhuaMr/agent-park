/** (v0.1.2, V012 C1) the card next to a person: only what the session says, and never over the person */
import { describe, expect, it } from 'vitest';
import type { AgentSnapshot } from '@shared/types';
import { makeFakeAgent } from '../../../../src/renderer/src/mock/fakeAgents';
import { CARD_GAP, CARD_MARGIN, cardFacts, faceOf, placeCard, type Shy } from '../../../../src/renderer/src/ui/lib/nameCard';

const NOW = 1_765_000_000_000;
const agent = (id: string, extra: Partial<AgentSnapshot> = {}): AgentSnapshot => makeFakeAgent({ id, ...extra }, NOW);

describe('cardFacts', () => {
  it('an idle person: name, tool, one sentence, since when; nothing else', () => {
    const f = cardFacts(agent('a'), 'zh-CN');
    expect(Object.keys(f).sort()).toEqual(['doing', 'level', 'name', 'since', 'tool']);
    expect(f).toMatchObject({ level: 'calm', name: 'a', tool: 'Claude', since: NOW - 60_000 });
  });

  it('names the tool the session runs in; a helper has none of its own', () => {
    expect(cardFacts(agent('codex:1'), 'en').tool).toBe('Codex');
    expect(cardFacts(agent('agy:1'), 'en').tool).toBe('Antigravity');
    expect(cardFacts(agent('k', { kind: 'subagent', parentId: 'a' }), 'en').tool).toBeUndefined();
  });

  it('steps only when the conversation lists them', () => {
    expect(cardFacts(agent('a', { status: 'working' }), 'zh-CN').steps).toBeUndefined();
    expect(cardFacts(agent('a', { status: 'working', todos: [] }), 'zh-CN').steps).toBeUndefined();
    const todos = [
      { content: 'one', status: 'completed' as const },
      { content: 'two', status: 'in_progress' as const },
      { content: 'three', status: 'pending' as const }
    ];
    expect(cardFacts(agent('a', { status: 'working', todos }), 'zh-CN').steps).toEqual({ done: 1, total: 3 });
  });

  it('a wait says what for, and what the session showed when there is something', () => {
    const bare = cardFacts(agent('a', { status: 'waiting', waiting: { reason: 'question', certain: true } }), 'zh-CN');
    expect(bare.waitingFor).toBe('有问题想问你');
    expect(bare.waitingMessage).toBeUndefined();
    expect(bare.doing).toBeUndefined(); // no title: the wait is not said twice
    const full = cardFacts(agent('a', { status: 'waiting', title: 'the job', waiting: { reason: 'permission', certain: true, message: ' npm  test ' } }), 'zh-CN');
    expect(full).toMatchObject({ doing: 'the job', waitingMessage: 'npm test' });
  });

  it('a guessed wait is worded as a guess', () => {
    const f = cardFacts(agent('a', { status: 'waiting', waiting: { reason: 'permission', certain: false } }), 'zh-CN');
    expect(f.level).toBe('maybeWaiting');
    expect(f.waitingFor).toMatch(/^可能/);
  });

  it('an error says where it went wrong only when the session kept the message', () => {
    expect(cardFacts(agent('a', { status: 'error', lastError: 'exit 1' }), 'zh-CN').error).toBe('exit 1');
    const none = cardFacts(agent('a', { status: 'error' }), 'zh-CN');
    expect(none.error).toBeUndefined();
    expect(none.doing).toBe('遇到了错误');
  });

  it('no wait line and no error line for anybody else', () => {
    const f = cardFacts(agent('a', { status: 'working', lastError: 'old', waiting: { reason: 'input', certain: true } }), 'zh-CN');
    expect(f.waitingFor).toBeUndefined();
    expect(f.error).toBeUndefined();
  });

  it('silence is counted from the last sign of life; somebody who left has no "since"', () => {
    expect(cardFacts(agent('a', { status: 'working', unconfirmedSince: NOW - 5 }), 'zh-CN').since).toBe(NOW - 30_000);
    expect(cardFacts(agent('a', { status: 'offline' }), 'zh-CN').since).toBeUndefined();
  });
});

describe('placeCard', () => {
  const area = { x: 0, y: 0, width: 1000, height: 600 };
  const card = { width: 232, height: 150 };
  const person = (x: number, y = 300): { x: number; y: number; width: number; height: number } => ({ x, y, width: 40, height: 70 });
  const overlaps = (p: { left: number; top: number }, who: { x: number; y: number; width: number; height: number }): boolean =>
    p.left < who.x + who.width && p.left + card.width > who.x && p.top < who.y + who.height && p.top + card.height > who.y;

  it('stands to the right of the person, a gap away, level with the head', () => {
    expect(placeCard(person(400), card, area)).toEqual({ left: 440 + CARD_GAP, top: 294, side: 'right', out: 0, along: 0 });
  });

  it('goes to the left when the right has no room, and never covers the person', () => {
    const who = person(900);
    const p = placeCard(who, card, area);
    expect(p).toMatchObject({ side: 'left', left: 900 - CARD_GAP - card.width });
    expect(overlaps(p!, who)).toBe(false);
    for (let x = 0; x <= 960; x += 40) {
      const at = placeCard(person(x), card, area);
      if (at) expect(overlaps(at, person(x))).toBe(false);
    }
  });

  it('stays inside the window', () => {
    expect(placeCard(person(400, 540), card, area)?.top).toBe(600 - CARD_MARGIN - card.height);
    expect(placeCard(person(400, -20), card, area)?.top).toBe(CARD_MARGIN);
    for (let x = 0; x <= 960; x += 40) {
      const at = placeCard(person(x), card, area);
      if (at) {
        expect(at.left).toBeGreaterThanOrEqual(CARD_MARGIN);
        expect(at.left + card.width).toBeLessThanOrEqual(1000 - CARD_MARGIN);
      }
    }
  });

  it('keeps the side it is on while that side fits, so it does not flip as the island turns', () => {
    expect(placeCard(person(400), card, area, [], { side: 'left', out: 0, along: 0 })?.side).toBe('left');
    expect(placeCard(person(100), card, area, [], { side: 'left', out: 0, along: 0 })?.side).toBe('right');
  });

  it('is not shown for somebody out of sight, or under the panel', () => {
    expect(placeCard(person(1200), card, area)).toBeNull();
    expect(placeCard(person(400, 900), card, area)).toBeNull();
    expect(placeCard(person(700), card, { ...area, width: 640 })).toBeNull();
  });

  it('goes under the person, or over their mark, when neither side has room; not shown when nothing has', () => {
    const narrow = { ...area, width: 400 };
    const under = placeCard(person(180), card, narrow)!;
    expect(under).toMatchObject({ side: 'below', top: 370 + CARD_GAP });
    expect(under.left).toBeGreaterThanOrEqual(CARD_MARGIN);
    expect(under.left + card.width).toBeLessThanOrEqual(400 - CARD_MARGIN);
    const over = placeCard(person(180, 480), card, narrow)!;
    expect(over.side).toBe('above');
    expect(over.top + card.height).toBeLessThan(480 - 20);
    expect(placeCard(person(180), card, { ...area, width: 240 })).toBeNull();
    expect(placeCard(person(180, 100), card, { ...narrow, height: 300 })).toBeNull();
  });

  it('goes round the faces of the others, and what floats, whenever there is a way', () => {
    // a row along a table, and one across from it
    const row = [320, 380, 440, 500, 560].map((x) => person(x, 280 + (x - 320) * 0.4));
    for (const who of row) {
      const shy = row.filter((o) => o !== who).map((o) => ({ ...faceOf(o), weight: 1 }));
      const p = placeCard(who, card, area, shy)!;
      const at = { x: p.left, y: p.top, width: card.width, height: card.height };
      for (const s of shy) expect(at.x < s.x + s.width && at.x + at.width > s.x && at.y < s.y + s.height && at.y + at.height > s.y, `${who.x} over ${s.x}`).toBe(false);
      expect(overlaps(p, who)).toBe(false);
    }
    const note = { x: 460, y: 280, width: 300, height: 60, weight: 3 };
    const p = placeCard(person(400), card, area, [note])!;
    expect(p.left + card.width <= note.x || p.top >= note.y + note.height || p.top + card.height <= note.y).toBe(true);
  });

  it('does not hop for a small gain: only when its place got clearly worse', () => {
    const was = placeCard(person(400), card, area)!;
    const beside = (share: number): Shy[] => [{ x: was.left + card.width - 30 * share, y: was.top + 20, width: 30, height: 30, weight: 1 }];
    expect(placeCard(person(400), card, area, beside(0.2), was)).toEqual(was);
    expect(placeCard(person(400), card, area, beside(1), was)).not.toEqual(was);
  });
});
