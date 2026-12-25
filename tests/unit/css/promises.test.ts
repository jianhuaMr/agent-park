/**
 * What style sheets promise. The pulse of "somebody waits for you" runs all the time: it may only change
 * what the graphics card does by itself. And what is laid out ahead of its time is seen by nobody.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(new URL(`../../../src/renderer/src/ui/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const theme = read('theme.css');
/** what is between the braces of the first rule that begins with `head` */
function block(head: string, css = theme): string {
  const from = css.indexOf('{', css.indexOf(`\n${head}`));
  let deep = 0;
  for (let i = from; i < css.length; i++) {
    if (css[i] === '{') deep++;
    else if (css[i] === '}' && --deep === 0) return css.slice(from + 1, i);
  }
  throw new Error(`no ${head}`);
}

describe('the pulse', () => {
  it('changes nothing but size and opacity', () => {
    const names = [...block('@keyframes ao-pulse').matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
    expect(new Set(names)).toEqual(new Set(['opacity', 'transform']));
  });

  it('is on a layer of its own, not on the dot; at rest nothing is left of it', () => {
    expect(block('.ao-dot.is-pulsing {')).not.toMatch(/animation|shadow/);
    const ring = block('.ao-dot.is-pulsing::after');
    expect(ring).toMatch(/animation: ao-pulse/);
    expect(ring).toMatch(/opacity: 0;/);
  });

  it('stands still while the window is not the one in use', () => {
    expect(block('.is-away .ao-dot.is-pulsing::after {')).toContain('animation: none');
  });
});

describe('the box for what is laid out ahead', () => {
  it('is out of sight, moves nothing around it, and nothing in it runs', () => {
    const app = read('app.css');
    const box = block('.ao-ahead {', app);
    for (const d of ['position: absolute', 'contain: strict', 'visibility: hidden', 'pointer-events: none']) expect(box).toContain(d);
    expect(block('.ao-ahead * {', app)).toContain('animation: none');
  });
});

describe('the box for what is painted ahead', () => {
  it('is on top of everything, for no eye and no pointer, but not nothing: what is not seen at all is not painted', () => {
    const box = block('.ao-painted-ahead {', read('photo.css'));
    for (const d of ['position: fixed', 'inset: 0', 'pointer-events: none']) expect(box).toContain(d);
    const opacity = Number(/opacity: ([\d.]+)/.exec(box)![1]);
    expect(opacity).toBeGreaterThan(0);
    // less than half a step of a colour
    expect(opacity * 255).toBeLessThan(0.5);
    expect(Number(/z-index: (\d+)/.exec(box)![1])).toBeGreaterThanOrEqual(Math.max(...[...read('app.css').matchAll(/z-index: (\d+)/g)].map((m) => Number(m[1]))));
  });
});
