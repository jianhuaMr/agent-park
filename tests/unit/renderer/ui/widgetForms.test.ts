import { describe, expect, it } from 'vitest';
import { defaultSettings, sanitizeSettings } from '../../../../src/shared/settings';
import { DEFAULT_WIDGET_FORM, WIDGET_FORMS, widgetFormOf } from '../../../../src/shared/widgetForms';
import { translate } from '../../../../src/renderer/src/i18n';

const formOf = (widget: unknown): string => sanitizeSettings({ widget }).widget.form;

describe('widget forms', () => {
  it('the little queue is the default', () => {
    expect(DEFAULT_WIDGET_FORM).toBe('queue');
    expect(defaultSettings().widget.form).toBe('queue');
    expect(formOf({})).toBe('queue');
  });

  it('stored forms: the removed card row becomes the queue, the others stay, nonsense falls back', () => {
    expect(formOf({ form: 'roster', rosterMax: 5 })).toBe('queue');
    expect('rosterMax' in sanitizeSettings({ widget: { rosterMax: 5 } }).widget).toBe(false);
    for (const f of WIDGET_FORMS) expect(formOf({ form: f })).toBe(f);
    for (const f of ['__proto__', 'toString', '', 7, null, ['office']]) expect(formOf({ form: f }), String(f)).toBe('queue');
    expect(widgetFormOf('later', 'pill')).toBe('pill');
  });

  it('changing the form keeps size and place', () => {
    const base = sanitizeSettings({ widget: { form: 'office', scale: 3, placed: true, placement: { anchor: 'top-left', offsetX: 5, offsetY: 6 } } });
    const next = sanitizeSettings({ widget: { form: 'queue' } }, base).widget;
    expect(next).toEqual({ ...base.widget, form: 'queue' });
  });

  it('every form has its name in the settings', () => {
    const names = { 'zh-CN': ['排队小人', '小岛', '状态条'], en: ['Little queue', 'Little island', 'Status bar'] } as const;
    for (const l of ['zh-CN', 'en'] as const) {
      expect(WIDGET_FORMS.map((f) => translate(l, `widget.form.${f}` as 'widget.form.pill'))).toEqual(names[l]);
    }
  });
});
