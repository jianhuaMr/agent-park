/**
 * URL params understood by the browser mock (deterministic screenshots / manual testing):
 *   ?mock=1            (implied whenever the mock is active)
 *   &select=<index>    select the n-th agent (display order) after load: their card comes up
 *   &panel=people|feed open the floating panel on that page    &pin=1   pinned
 *   &detail=1          with select: the panel on that person's details
 *   &dialog=settings:<tab> | onboarding | hooksPreview
 *   &locale=en|zh-CN   UI language (default zh-CN)
 *   &empty=1           start with an empty office (demo mode can populate it)
 *   &freeze=1          stop the simulation clock after the initial setup
 *   &platform=darwin   which system the page thinks it is on (default: the browser's)
 *   &fullscreen=1      with platform=darwin: the window is in full screen
 *   &cli=0             pretend the Claude Code CLI is not installed
 *   &staffReadOnly=1   the staff record cannot be read: the directory is read-only, edits are refused
 *   &memory=<days>     the island was in use for so many days: photos, own seats, a young tree (fakeMemory.ts)
 * Widget (widget.html):
 *   ?mock=w1|w1wait|w5|w20|w20hot|trust|w1unc|wdlv   a fixed synthetic cast (widgetPresets.ts), frozen
 *   &form=<src/shared/widgetForms>  widget form       &scale=1|2|3     widget size
 *   &focus=1                        focus mode for 30 min
 *   &away=<minutes>                 send "you are back after N minutes" once loaded
 *   &anchor=top-left|…              anchored corner   (UI states: ui/widget/devParams.ts)
 */
import type { Locale, WidgetForm } from '@shared/types';
import { WIDGET_FORMS } from '@shared/widgetForms';
import { isWidgetPreset, type WidgetPreset } from './widgetPresets';

export interface MockParams {
  select?: number;
  panel?: 'people' | 'feed';
  pin: boolean;
  detail: boolean;
  dialog?: string;
  locale?: Locale;
  empty: boolean;
  freeze: boolean;
  cliFound: boolean;
  staffReadOnly: boolean;
  platform?: string;
  fullScreen: boolean;
  preset?: WidgetPreset;
  form?: WidgetForm;
  scale?: number;
  focus: boolean;
  awayMin?: number;
  memoryDays?: number;
}

export function readMockParams(search: string = typeof location !== 'undefined' ? location.search : ''): MockParams {
  const p = new URLSearchParams(search);
  const flag = (k: string): boolean => p.get(k) === '1' || p.get(k) === 'true';
  const sel = p.get('select');
  const panel = p.get('panel');
  const locale = p.get('locale');
  const form = p.get('form');
  const num = (k: string): number | undefined => {
    const v = p.get(k);
    return v !== null && /^\d+$/.test(v) ? Number(v) : undefined;
  };
  return {
    select: sel !== null && /^\d+$/.test(sel) ? Number(sel) : undefined,
    panel: panel === 'people' || panel === 'feed' ? panel : undefined,
    pin: flag('pin'),
    detail: flag('detail'),
    dialog: p.get('dialog') ?? undefined,
    locale: locale === 'en' || locale === 'zh-CN' ? locale : undefined,
    empty: flag('empty'),
    freeze: flag('freeze'),
    cliFound: p.get('cli') !== '0',
    staffReadOnly: flag('staffReadOnly'),
    platform: p.get('platform') ?? undefined,
    fullScreen: flag('fullscreen'),
    preset: isWidgetPreset(p.get('mock')) ? (p.get('mock') as WidgetPreset) : undefined,
    form: WIDGET_FORMS.find((f) => f === form),
    scale: num('scale'),
    focus: flag('focus'),
    awayMin: num('away'),
    memoryDays: num('memory')
  };
}
