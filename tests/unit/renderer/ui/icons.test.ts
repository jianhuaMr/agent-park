import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon, LogoMark } from '../../../../src/renderer/src/ui/components/Icon';
import { KIND_COLORS, KindIcon } from '../../../../src/renderer/src/ui/components/KindIcon';
import type { DeliveryKind } from '../../../../src/shared/delivery';

/** path data holds nothing but commands and numbers */
function numbersOk(markup: string): boolean {
  return [...markup.matchAll(/ d="([^"]+)"/g)].every(([, d]) => /^[MLHVCSQAZmlhvcsqaz\d\s.,-]+$/.test(d ?? '') && !/NaN|undefined/.test(d ?? ''));
}

describe('icon set', () => {
  it('draws every icon as a smooth 24-grid glyph in the current colour', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(50);
    for (const name of ICON_NAMES) {
      const html = renderToStaticMarkup(createElement(Icon, { name }));
      expect(html, name).toContain('viewBox="0 0 24 24"');
      expect(html, name).toContain('width="14"');
      expect(html, name).toContain('currentColor');
      expect(html, name).not.toContain('crispEdges');
      expect(numbersOk(html), name).toBe(true);
    }
  });

  it('is decorative without a title and named with one', () => {
    expect(renderToStaticMarkup(createElement(Icon, { name: 'bell' }))).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(createElement(Icon, { name: 'bell', title: 'Waiting' }));
    expect(named).toContain('role="img"');
    expect(named).toContain('<title>Waiting</title>');
  });

  it('never draws a line icon too small to read', () => {
    expect(renderToStaticMarkup(createElement(Icon, { name: 'check', size: 7 }))).toContain('width="10"');
  });

  it('draws every delivery kind in its own colour', () => {
    for (const kind of Object.keys(KIND_COLORS) as DeliveryKind[]) {
      const html = renderToStaticMarkup(createElement(KindIcon, { kind, count: 3 }));
      expect(html, kind).toContain(KIND_COLORS[kind][0]);
      expect(html, kind).toContain('×3');
      expect(numbersOk(html), kind).toBe(true);
    }
  });

  it('puts the logo on the page without ids that could collide', () => {
    const html = renderToStaticMarkup(createElement(LogoMark, { size: 48 }));
    expect(html).toContain('width="48"');
    expect(html).not.toContain(' id=');
  });
});
