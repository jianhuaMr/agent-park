/** The bubble over a head: two lines in the park, one in the widget. */
import { describe, expect, it } from 'vitest';
import { measureBubble } from '../../../../../src/renderer/src/engine/park/render/labels';

const ctx = { font: '', measureText: (s: string) => ({ width: s.length * 7 }) } as unknown as CanvasRenderingContext2D;

describe('the bubble with a name', () => {
  it('has the name on a line of its own in the park; in the widget it stays one line', () => {
    const park = measureBubble(ctx, 'somebody', 'waits for you', 'waiting', 1);
    const widget = measureBubble(ctx, 'somebody', 'waits for you', 'waiting', 1, false, true);
    expect(widget.h).toBe(25.5);
    expect(park.h).toBeGreaterThan(widget.h + 10);
    expect(widget.w).toBeGreaterThan(park.w + 40);
  });
});
