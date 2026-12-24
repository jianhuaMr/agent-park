/**
 * What is said over a head in the park, and for how long: a mark as long as a state lasts, a short word
 * when it changes, a name and one line under the pointer. And what stands on a project's board.
 * Pure: no canvas, no clock of its own.
 */
import type { AttentionLevel } from '../../../../../shared/attention';
import { statusLabel } from '../../../../../shared/tools';
import type { AgentSnapshot, Locale } from '../../../../../shared/types';
import { clipUnits, engineStrings, oneLine, textUnits, waitingDetail } from '../../text';

/** the pointer rests on somebody for so long before their name comes, ms … */
export const HOVER_MS = 150;
/** … and it stays so long after the pointer has gone */
export const LINGER_MS = 300;
/** a word about a change is there for so long, and so many of them at a time */
export const WORD_MS = 3000;
export const WORDS = 4;
/** one line under a name: 14 CJK characters, 28 Latin ones */
export const LINE_UNITS = 28;
/** a name under the pointer, and a project on its board (16 CJK characters wide) */
export const NAME_UNITS = 24;
export const SIGN_UNITS = 32;

const MARKS: Partial<Record<AttentionLevel, true>> = { waiting: true, maybeWaiting: true, error: true, unconfirmed: true };
/** the states that have a mark over the head as long as they last */
export const marked = (level: AttentionLevel): boolean => MARKS[level] === true;

const OWN: Record<Locale, { started: string; resumed: string }> = {
  'zh-CN': { started: '开工', resumed: '继续' },
  en: { started: 'Started', resumed: 'Resumed' }
};
const own = (locale: Locale): (typeof OWN)['en'] => OWN[locale] ?? OWN['zh-CN'];

/** what a state is called when nothing more is known, or nothing more fits */
function head(level: AttentionLevel, who: AgentSnapshot, locale: Locale): string {
  const S = engineStrings(locale);
  switch (level) {
    case 'waiting':
      return S.waitReason[who.waiting?.reason ?? 'unknown'];
    case 'maybeWaiting':
      return S.maybeWaiting;
    case 'error':
      return statusLabel('error', locale);
    case 'delivered':
      return S.toReview;
    case 'unconfirmed':
      return S.unconfirmed;
    case 'calm':
      return who.status === 'resting' || who.status === 'done' ? statusLabel(who.status, locale) : S.idle;
    default:
      return '';
  }
}

/**
 * The word over a head when its state has changed from `from` to `to`; '': nothing to say (it has not
 * changed, they are leaving, or a delivery was only looked at).
 */
export function changeWord(from: AttentionLevel, to: AttentionLevel, who: AgentSnapshot, locale: Locale): string {
  if (from === to || to === 'offline') return '';
  if (to === 'working') return from === 'calm' || from === 'delivered' || from === 'offline' ? own(locale).started : own(locale).resumed;
  if (to === 'calm' && (from === 'delivered' || from === 'offline')) return '';
  return head(to, who, locale);
}

/** who is told first when more change at once than there is room for: waits for the user, failed, delivered, the rest */
export function wordRank(level: AttentionLevel): number {
  return level === 'waiting' ? 0 : level === 'error' ? 1 : level === 'delivered' ? 2 : 3;
}

/**
 * The one line under a name the pointer rests on, from what the snapshot really says; '': only the name
 * (somebody without a session). What a state is, and what about if that fits; never how long.
 */
export function hoverLine(level: AttentionLevel, who: AgentSnapshot, session: boolean, locale: Locale): string {
  if (!session || level === 'offline') return '';
  if (level === 'working') return clipUnits(workLine(who, locale), LINE_UNITS);
  const h = head(level, who, locale);
  const more = level === 'waiting' || level === 'maybeWaiting' ? waitingDetail(who) : level === 'error' ? oneLine(who.lastError ?? '') : level === 'delivered' ? oneLine(who.delivery?.summary ?? '') : '';
  const all = more ? `${h}${engineStrings(locale).colon}${more}` : h;
  return textUnits(all) <= LINE_UNITS ? all : h;
}
/** "编辑 App.tsx": the verb of the bubbles, and what it is about (of a file only its name) */
function workLine(who: AgentSnapshot, locale: Locale): string {
  const S = engineStrings(locale);
  const tool = who.currentTool;
  const act = tool && who.activity !== 'thinking' ? tool.activity : who.activity;
  if (!tool || act === 'thinking' || act === 'none') return S.verb[act] || S.thinking;
  const about = oneLine(tool.summary || tool.name);
  const short = act === 'writing' || act === 'reading' ? (about.split(/[\\/]+/).filter(Boolean).pop() ?? about) : about;
  return short ? `${S.verb[act]} ${short}` : S.verb[act];
}

/** a project's name as it fits on its board */
export const signText = (name: string): string => clipUnits(name, SIGN_UNITS);
