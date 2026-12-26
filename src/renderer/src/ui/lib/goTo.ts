/** (v0.1.6) "Go and handle it": the program the session is open in comes to the front, and a line says what to look for. */
import type { GoToResult } from '@shared/goTo';
import type { AgentSnapshot, Locale } from '@shared/types';
import { translate, type MessageKey } from '../../i18n';
import { officeActions } from '../../store/store';
import { localizeError } from './errors';

/** What is said about it: never that the conversation is open, only that it was asked for. */
export function goToWords(r: GoToResult, locale: Locale): string {
  const key = `goTo.${r.opened}${r.title ? '' : '.noTitle'}` as MessageKey;
  return translate(locale, key, { app: r.app, title: r.title ?? '' });
}

export async function goHandle(a: Pick<AgentSnapshot, 'id'>, locale: Locale): Promise<void> {
  try {
    const r = await window.office.goToSession(a.id);
    if (r) officeActions().pushToast({ level: r.opened === 'none' ? 'warning' : 'info', text: goToWords(r, locale) });
  } catch (err) {
    officeActions().pushToast({ level: 'warning', text: localizeError(err, locale) });
  }
}
