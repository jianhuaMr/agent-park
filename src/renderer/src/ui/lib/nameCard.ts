/**
 * (v0.1.2) The small card next to a chosen person (docs/tasks/V012.md C1): what stands on it, and
 * where it is put. Pure (unit-tested).
 *
 * Only what the session really says is on the card: a line whose fact is missing is left out, it
 * is never filled with a guess or a placeholder.
 */
import { attentionOf, type AttentionLevel } from '@shared/attention';
import { PROVIDER_LABEL, providerOf } from '@shared/provider';
import type { AgentSnapshot, Locale } from '@shared/types';
import { agentPhrase, maybePhrase, waitingPhrase } from '../../i18n/agentText';

export interface CardFacts {
  level: AttentionLevel;
  name: string;
  /** the tool's own name; a helper has none of its own */
  tool?: string;
  /** one sentence: what they are doing; while they wait or after an error, what they were on (absent when the session has no title for it) */
  doing?: string;
  /** only when the conversation lists steps */
  steps?: { done: number; total: number };
  /** epoch ms the state began; absent for somebody who left */
  since?: number;
  /** a certain or a guessed wait: what for (the guess is worded as one) */
  waitingFor?: string;
  /** what the session itself showed when it asked */
  waitingMessage?: string;
  /** the message the turn ended with */
  error?: string;
}

function clean(s: string | undefined): string | undefined {
  const t = s?.replace(/\s+/g, ' ').trim();
  return t ? t : undefined;
}

export function cardFacts(a: AgentSnapshot, locale: Locale): CardFacts {
  const level = attentionOf(a);
  const facts: CardFacts = { level, name: a.displayName };
  const stopped = a.status === 'waiting' || a.status === 'error';
  // the lines below say why they stopped; this one is not to say it twice
  const doing = stopped ? clean(a.title) : agentPhrase(a, locale);
  if (doing) facts.doing = doing;
  if (a.kind === 'main') facts.tool = PROVIDER_LABEL[providerOf(a.sessionId)];
  if (a.todos && a.todos.length > 0) facts.steps = { done: a.todos.filter((t) => t.status === 'completed').length, total: a.todos.length };
  if (a.status !== 'offline') facts.since = level === 'unconfirmed' ? a.lastActivityAt : a.statusSince;
  if (a.status === 'waiting' && a.waiting) {
    const what = waitingPhrase(a.waiting.reason, a.currentTool?.name, locale);
    facts.waitingFor = a.waiting.certain ? what : maybePhrase(what, locale);
    const message = clean(a.waiting.message);
    if (message) facts.waitingMessage = message;
  }
  if (a.status === 'error') {
    const error = clean(a.lastError);
    if (error) facts.error = error;
    else facts.doing = agentPhrase(a, locale);
  }
  return facts;
}

/* ------------------------------------------------------------------ placement */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** beside the person; above or below only where a narrow park has no room on either side */
export type CardSide = 'right' | 'left' | 'below' | 'above';

export interface CardPlace {
  left: number;
  top: number;
  side: CardSide;
  /** how far from the first choice on that side: away from the person, and along them (CSS px) */
  out: number;
  along: number;
}

/** something the card should not lie over; `weight`: how bad it is to hide all of it */
export interface Shy extends Box {
  weight: number;
}

/** between the person and the card */
export const CARD_GAP = 14;
/** kept free at the window's edges */
export const CARD_MARGIN = 8;
/** above a head stands its mark */
const MARK = 26;
/** steps the card is moved by while it looks for a better place */
const STEP = 16;
const OUT = [0, 28, 64, 110] as const;
/** a place is kept until another one is better by this much: a card does not hop about as the island turns */
const KEEP = 0.3;
/** the least it counts to lie over something at all */
const TOUCH = 0.15;

/** the head and the mark over it: what of a person the card is not to hide */
export function faceOf(person: Box): Box {
  const h = Math.min(person.height, person.width * 0.88);
  return { x: person.x + person.width * 0.1, y: person.y - MARK + 4, width: person.width * 0.8, height: h + MARK - 4 };
}

/**
 * Beside the person, never over them: to the right when there is room, else to the left, the top
 * of the card level with the head; always inside `area` (the part of the window that is not under
 * the panel). It moves up, down, outwards or to the other side where it would lie over `shy`:
 * other people's faces, notes and controls. `was`: the place it has, kept while it is about as
 * good as any. Null: the person is out of sight, or there is no room at all.
 */
export function placeCard(person: Box, card: { width: number; height: number }, area: Box, shy: readonly Shy[] = [], was?: Pick<CardPlace, 'side' | 'out' | 'along'>): CardPlace | null {
  const x0 = area.x + CARD_MARGIN;
  const x1 = area.x + area.width - CARD_MARGIN - card.width;
  const y0 = area.y + CARD_MARGIN;
  const y1 = area.y + area.height - CARD_MARGIN - card.height;
  const cx = person.x + person.width / 2;
  const cy = person.y + person.height / 2;
  if (cx < area.x || cx > area.x + area.width || cy < area.y || cy > area.y + area.height) return null;
  if (x1 < x0 || y1 < y0) return null;

  let best: CardPlace | null = null;
  let least = Infinity;
  const look = (side: CardSide, out: number, along: number, bias: number): void => {
    let [left, top] = [0, 0];
    if (side === 'right' || side === 'left') {
      left = side === 'right' ? person.x + person.width + CARD_GAP + out : person.x - CARD_GAP - out - card.width;
      if (left < x0 || left > x1) return;
      top = Math.min(Math.max(person.y - 6 + along, y0), y1);
    } else {
      top = side === 'below' ? person.y + person.height + CARD_GAP + out : person.y - MARK - CARD_GAP - out - card.height;
      if (top < y0 || top > y1) return;
      left = Math.min(Math.max(cx - card.width / 2 + along, x0), x1);
    }
    let cost = bias + out * 0.002 + Math.abs(along) * 0.0015;
    for (const s of shy) {
      const w = Math.min(left + card.width, s.x + s.width) - Math.max(left, s.x);
      const h = Math.min(top + card.height, s.y + s.height) - Math.max(top, s.y);
      if (w > 0 && h > 0) cost += s.weight * (TOUCH + (w * h) / (s.width * s.height));
    }
    if (was && was.side === side && was.out === out && was.along === along) cost -= KEEP;
    if (cost < least) {
      least = cost;
      best = { left: Math.round(left), top: Math.round(top), side, out, along };
    }
  };
  // beside them: from "its last line at the head" down to "its first line at the feet"
  const up = Math.ceil(Math.max(0, card.height - 20) / STEP);
  const down = Math.ceil(person.height / STEP);
  for (const out of OUT) {
    for (let k = -up; k <= down; k++) {
      look('right', out, k * STEP, 0);
      look('left', out, k * STEP, 0.05);
    }
  }
  if (best) return best;
  const across = Math.ceil(card.width / 2 / STEP);
  for (const out of OUT) {
    for (let k = -across; k <= across; k++) {
      look('below', out, k * STEP, 0);
      look('above', out, k * STEP, 0.05);
    }
  }
  return best;
}
