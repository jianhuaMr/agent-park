/**
 * The forms of the desktop widget, in the order menus and settings show them: the one list.
 *
 * A new form = one entry here, its two names (`widget.form.<id>` in src/renderer/src/i18n,
 * `wmenu.form.<id>` in src/main/shell/i18n.ts; the compiler asks for them) and one component in
 * src/renderer/src/ui/widget/registry.tsx. Pure.
 *
 *   queue   cut-out people on a strip of ground; whoever needs the user stands in line
 *   office  a small island of the park
 *   pill    a quiet status bar
 */
export const WIDGET_FORMS = ['queue', 'office', 'pill'] as const;
export type WidgetForm = (typeof WIDGET_FORMS)[number];
export const DEFAULT_WIDGET_FORM: WidgetForm = 'queue';

/** forms that are gone → the one that took their place */
const REPLACED: Readonly<Record<string, WidgetForm>> = { roster: 'queue' };

/** A stored or requested form; `fallback` when it is none (a form of a later version). */
export function widgetFormOf(v: unknown, fallback: WidgetForm = DEFAULT_WIDGET_FORM): WidgetForm {
  if (typeof v !== 'string') return fallback;
  if ((WIDGET_FORMS as readonly string[]).includes(v)) return v as WidgetForm;
  return Object.hasOwn(REPLACED, v) ? REPLACED[v]! : fallback;
}
