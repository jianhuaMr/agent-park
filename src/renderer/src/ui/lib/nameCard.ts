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

export type CardSide = 'right' | 'left';

export interface CardPlace {
  left: number;
  top: number;
  side: CardSide;
}

/** between the person and the card */
export const CARD_GAP = 14;
/** kept free at the window's edges */
export const CARD_MARGIN = 8;

/**
 * Beside the person, never over them: to the right when there is room, else to the left; the top
 * of the card level with the head, pushed back inside `area` (the part of the window that is not
 * under the panel or the corner controls). `was`: the side it is on already is kept while it
 * fits, so a card does not jump from side to side as the island turns. Null: the person is out
 * of sight, or there is no room on either side.
 */
export function placeCard(person: Box, card: { width: number; height: number }, area: Box, was?: CardSide): CardPlace | null {
  const x0 = area.x + CARD_MARGIN;
  const x1 = area.x + area.width - CARD_MARGIN;
  const y0 = area.y + CARD_MARGIN;
  const y1 = area.y + area.height - CARD_MARGIN;
  const cx = person.x + person.width / 2;
  const cy = person.y + person.height / 2;
  if (cx < area.x || cx > area.x + area.width || cy < area.y || cy > area.y + area.height) return null;

  const right = person.x + person.width + CARD_GAP;
  const left = person.x - CARD_GAP - card.width;
  const fits: Record<CardSide, boolean> = { right: right + card.width <= x1, left: left >= x0 };
  const side: CardSide | null = was && fits[was] ? was : fits.right ? 'right' : fits.left ? 'left' : null;
  if (!side) return null;
  const top = Math.min(Math.max(person.y - 6, y0), Math.max(y0, y1 - card.height));
  return { left: Math.round(side === 'right' ? right : left), top: Math.round(top), side };
}
