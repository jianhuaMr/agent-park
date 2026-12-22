/**
 * (WP10) The deliverable's type icon, shared by the main window and the widget — sheet a green
 * table, document a blue page, slides an orange board, image a picture frame, code a grey-purple
 * window, a text
 * answer an off-white sticky note with a blue pin. The note is never yellow: amber only means
 * "waiting for you".
 *
 * Drawn like the scene: an ink line around soft colours, on a 24 × 24 grid. The kind colours
 * mirror the engine's desk objects (engine/render/deskItems.ts `DELIVERY_COLORS`). No
 * stylesheet needed.
 */
import { memo } from 'react';
import type { DeliveryKind } from '@shared/delivery';

/** [main, dark, light] — keep in step with the desk objects */
export const KIND_COLORS: Readonly<Record<DeliveryKind, readonly [string, string, string]>> = {
  sheet: ['#5fae6e', '#3f8150', '#a6dcae'],
  doc: ['#5f8fd6', '#3d68a8', '#b9d2f6'],
  slides: ['#e08a5e', '#b0603d', '#f4c1a1'],
  image: ['#a98a6a', '#7c6249', '#d9c8b2'],
  code: ['#8a7fa8', '#635a80', '#c4bcd9'],
  note: ['#f3ecdd', '#d6ccb6', '#ffffff']
};

const INK = '#3b332c';
const PAPER = '#fdf9ef';
const PIN = '#6ea8ff';
const SKY = '#c4dff0';
const HILL = '#6fae62';
const HILL_DARK = '#4a8a50';
const SUN = '#fff6dc';

interface Shape {
  d: string;
  fill?: string;
  /** line colour; none = fill only */
  line?: string;
  /** line width on the 24 grid */
  w?: number;
}

const INK_W = 1.7;

/** [main, dark, light] of the kind → its shapes, back to front (24 × 24 grid) */
const DRAW: Record<DeliveryKind, (c: readonly [string, string, string]) => Shape[]> = {
  sheet: ([m, d]) => [
    { d: 'M4.5 3h15A1.5 1.5 0 0 1 21 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5v-15A1.5 1.5 0 0 1 4.5 3z', fill: PAPER },
    { d: 'M4.5 3h15A1.5 1.5 0 0 1 21 4.5V9H3V4.5A1.5 1.5 0 0 1 4.5 3zM3 9h6v12H4.5A1.5 1.5 0 0 1 3 19.5z', fill: m },
    { d: 'M9 9v12M15 9v12M9 15h12M3 15h6', line: d, w: 1.4 },
    { d: 'M4.5 3h15A1.5 1.5 0 0 1 21 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5v-15A1.5 1.5 0 0 1 4.5 3zM3 9h18', line: INK }
  ],
  code: ([m]) => [
    { d: 'M4 3.5h16A1.5 1.5 0 0 1 21.5 5v14a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 19V5A1.5 1.5 0 0 1 4 3.5z', fill: m, line: INK },
    { d: 'M9.3 8.5L5.8 12l3.5 3.5M14.7 8.5l3.5 3.5-3.5 3.5', line: PAPER, w: 2 }
  ],
  doc: ([m, , l]) => [
    { d: 'M4 20V4a1.5 1.5 0 0 1 1.5-1.5H14L20 8.5V20a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20z', fill: m, line: INK },
    { d: 'M14 2.5V7a1.5 1.5 0 0 0 1.5 1.5H20z', fill: l, line: INK },
    { d: 'M7.5 12.5h9M7.5 16.5h6', line: PAPER, w: 1.8 }
  ],
  slides: ([m, d]) => [
    { d: 'M12 17v4M8 21.5l4-3.5 4 3.5', line: INK },
    { d: 'M3.5 3h17A1 1 0 0 1 21.5 4v12a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', fill: m, line: INK },
    { d: 'M5.7 6h12.6v8H5.7z', fill: PAPER },
    { d: 'M8.5 12.2v-1.5M12 12.2V9.5M15.5 12.2V8', line: d, w: 2 }
  ],
  image: ([m]) => [
    { d: 'M3.5 3.5h17a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z', fill: m, line: INK },
    { d: 'M5.7 6.7h12.6v10.6H5.7z', fill: SKY },
    { d: 'M14 9.3a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0z', fill: SUN },
    { d: 'M5.7 17.3v-2.6L9.5 10.5l5 6.8z', fill: HILL_DARK },
    { d: 'M9.5 17.3l4.7-4.3 4.1 2.7v1.6z', fill: HILL }
  ],
  note: ([m, d]) => [
    { d: 'M5 4.5h14A1.5 1.5 0 0 1 20.5 6v10L15.5 21.5H5A1.5 1.5 0 0 1 3.5 20V6A1.5 1.5 0 0 1 5 4.5z', fill: m, line: INK },
    { d: 'M20.5 16h-3.5a1.5 1.5 0 0 0-1.5 1.5v4z', fill: d, line: INK },
    { d: 'M7.5 11h9M7.5 15h5', line: '#a89a82', w: 1.8 },
    { d: 'M9.5 4.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0z', fill: PIN, line: INK, w: 1.4 }
  ]
};

const SHAPES = Object.fromEntries((Object.keys(DRAW) as DeliveryKind[]).map((k) => [k, DRAW[k](KIND_COLORS[k])])) as Record<DeliveryKind, Shape[]>;

export interface KindIconProps {
  kind: DeliveryKind;
  /** CSS px */
  size?: number;
  /** accessible name; omitted = decorative */
  label?: string;
  /** files in the delivery: "×3" next to the icon when > 1 */
  count?: number;
  className?: string;
}

export const KindIcon = memo(function KindIcon({ kind, size = 24, label, count, className }: KindIconProps): React.JSX.Element {
  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'block', flex: 'none' }}
    >
      {SHAPES[kind].map((p) => (
        <path key={p.d} d={p.d} fill={p.fill} stroke={p.line} strokeWidth={p.line ? (p.w ?? INK_W) : undefined} />
      ))}
    </svg>
  );
  return (
    <span
      className={`ao-kind-icon kind-${kind}${className ? ` ${className}` : ''}`}
      data-kind={kind}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'flex-end', flex: 'none', lineHeight: 1 }}
    >
      {svg}
      {count !== undefined && count > 1 ? (
        <span
          className="ao-kind-count"
          style={{
            marginLeft: 1,
            font: `700 ${Math.max(9, Math.round(size * 0.42))}px/1 var(--font-ui, system-ui)`,
            color: 'inherit',
            letterSpacing: 0
          }}
        >
          ×{count}
        </span>
      ) : null}
    </span>
  );
});
