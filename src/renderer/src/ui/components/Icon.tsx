/**
 * The icon set: rounded line icons on a 24 × 24 grid, drawn with `currentColor`. Each icon is
 * one stroked path, one filled path, or both. Details stay at least 3 units apart so that the
 * icons read at 12–14 px.
 */
import type { CSSProperties } from 'react';
import logoUrl from '../../../../../resources/logo.svg?inline';
import logoSmallUrl from '../../../../../resources/logo-small.svg?inline';

interface Glyph {
  /** stroked outline */
  line?: string;
  /** filled shape */
  fill?: string;
}

/** circle as path data */
const o = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

const CLOCK_FACE = o(12, 12, 9);
const FOLDER = 'M3 18V6.5A1.5 1.5 0 0 1 4.5 5H9l2.5 3h8A1.5 1.5 0 0 1 21 9.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z';

const GLYPHS = {
  plus: { line: 'M12 5v14M5 12h14' },
  minus: { line: 'M5 12h14' },
  close: { line: 'M6 6l12 12M18 6L6 18' },
  check: { line: 'M4.5 12.5l5 5L19.5 7' },
  chevronDown: { line: 'M6 9l6 6 6-6' },
  chevronUp: { line: 'M6 15l6-6 6 6' },
  chevronRight: { line: 'M9 6l6 6-6 6' },
  chevronLeft: { line: 'M15 6l-6 6 6 6' },
  search: { line: `${o(10.5, 10.5, 6.5)}M15.5 15.5L20.5 20.5` },
  gear: {
    line: `${o(12, 12, 3)}M10.3 3h3.4l.5 2.7 1.9 1.1 2.6-.9 1.7 2.9-2.1 1.8v2.8l2.1 1.8-1.7 2.9-2.6-.9-1.9 1.1-.5 2.7h-3.4l-.5-2.7-1.9-1.1-2.6.9-1.7-2.9 2.1-1.8v-2.8L3.6 8.8l1.7-2.9 2.6.9 1.9-1.1z`
  },
  folder: { line: FOLDER },
  copy: { line: 'M10 8.5h8.5A1.5 1.5 0 0 1 20 10v9a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 19v-9A1.5 1.5 0 0 1 10 8.5zM4.5 15.5A1.5 1.5 0 0 1 4 14.5V5a1.5 1.5 0 0 1 1.5-1.5H14a1.5 1.5 0 0 1 1.2.6' },
  terminal: { line: 'M5 6.5l5.5 5.5L5 17.5M13 18h6.5' },
  pause: { line: 'M8.5 6v12M15.5 6v12' },
  stop: { line: 'M7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6z', fill: 'M6.5 6.5h11v11h-11z' },
  send: { line: 'M20.5 3.5L10.5 13.5M20.5 3.5L14 20.5l-3.5-7-7-3.5z' },
  arrowRight: { line: 'M4 12h16M13.5 5.5L20 12l-6.5 6.5' },
  pencil: { line: 'M4 20l1-4.5L16 4.5a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19z' },
  camera: { line: `M4.5 7.5H8L9.5 5h5L16 7.5h3.5A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V9a1.5 1.5 0 0 1 1.5-1.5z${o(12, 13.2, 3.5)}` },
  bell: { line: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 21h4M12 5V3' },
  warning: { line: 'M12 4L3 19.5h18zM12 10v4', fill: o(12, 16.8, 1.3) },
  info: { line: `${CLOCK_FACE}M12 11.5V16.5`, fill: o(12, 8, 1.4) },
  clock: { line: `${CLOCK_FACE}M12 7v5.5l3.5 2` },
  branch: { line: `${o(6.5, 5.5, 2.5)}${o(6.5, 18.5, 2.5)}${o(17.5, 7.5, 2.5)}M6.5 8v8M17.5 10c0 4-6 3-10 6.5` },
  eye: { line: `M2.5 12C5 7.5 8.5 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-6 6.5-9.5 6.5S5 16.5 2.5 12z${o(12, 12, 2.7)}` },
  fit: { line: 'M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15' },
  // a desktop with a small card in its corner
  widget: { line: 'M4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4zM8 21h8', fill: 'M12.5 9.5h5a.8.8 0 0 1 .8.8v3.4a.8.8 0 0 1-.8.8h-5a.8.8 0 0 1-.8-.8v-3.4a.8.8 0 0 1 .8-.8z' },
  sidebar: { line: 'M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5zM14.5 4.5v15' },
  play: { line: 'M8 5.5v13l10.5-6.5z', fill: 'M8 5.5v13l10.5-6.5z' },
  user: { line: `${o(12, 8, 4)}M4.5 20.5c.5-4.5 3.5-6.5 7.5-6.5s7 2 7.5 6.5` },
  list: { line: 'M9.5 6H20M9.5 12H20M9.5 18H20', fill: `${o(4.8, 6, 1.5)}${o(4.8, 12, 1.5)}${o(4.8, 18, 1.5)}` },
  globe: { line: `${CLOCK_FACE}M3 12h18M12 3c-5 5.5-5 12.5 0 18M12 3c5 5.5 5 12.5 0 18` },
  book: { line: 'M12 7C10 5.3 7 4.7 3 5v13c4-.3 7 .3 9 2 2-1.7 5-2.3 9-2V5c-4-.3-7 .3-9 2zM12 7v13' },
  phone: { line: 'M5 3.5h3.5l2 5L8 10.5c1 2.5 3 4.5 5.5 5.5l2-2.5 5 2V19a1.8 1.8 0 0 1-1.8 1.8C10.5 20.5 3.5 13.5 3.2 5.3A1.8 1.8 0 0 1 5 3.5z' },
  chat: { line: 'M5.5 4.5h13A2 2 0 0 1 20.5 6.5v8a2 2 0 0 1-2 2H12l-5 4v-4H5.5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z' },
  sparkle: { line: 'M12 3.5c.8 5 3.5 7.7 8.5 8.5-5 .8-7.7 3.5-8.5 8.5-.8-5-3.5-7.7-8.5-8.5 5-.8 7.7-3.5 8.5-8.5z' },
  plug: { line: 'M9 3v5M15 3v5M5.5 8h13v3a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM12 17v4.5' },
  trash: { line: 'M4 7h16M9 7V4.5A1 1 0 0 1 10 3.5h4a1 1 0 0 1 1 1V7M6 7l1 12a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 19l1-12M10 11.5v5M14 11.5v5' },
  external: { line: 'M14 4h6v6M20 4l-9 9M10 5H5.5A1.5 1.5 0 0 0 4 6.5v12A1.5 1.5 0 0 0 5.5 20h12a1.5 1.5 0 0 0 1.5-1.5V14' },
  refresh: { line: 'M20 12a8 8 0 1 1-2.5-5.8L20 8.5M20 3.5v5h-5' },
  zz: { line: 'M4 10h8L4 20h8M14.5 3.5h5.5L14.5 10H20' },
  dots: { fill: `${o(5, 12, 2)}${o(12, 12, 2)}${o(19, 12, 2)}` },
  lock: { line: 'M6.5 10.5h11A1.5 1.5 0 0 1 19 12v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5zM8 10.5V7.5a4 4 0 0 1 8 0v3', fill: o(12, 15.5, 1.6) },
  chip: { line: 'M7.5 6h9A1.5 1.5 0 0 1 18 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zM9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5', fill: 'M10 10h4v4h-4z' },
  keyboard: { line: 'M4 5.5h16A1.5 1.5 0 0 1 21.5 7v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5zM8.5 14.5h7', fill: `${o(7, 10, 1.3)}${o(12, 10, 1.3)}${o(17, 10, 1.3)}` },
  // two coins, no currency
  coin: { line: `${o(9, 9, 6)}M15 9a6 6 0 1 1-6 6M9 7v4` },
  door: { line: 'M6 20.5V5A1.5 1.5 0 0 1 7.5 3.5h9A1.5 1.5 0 0 1 18 5v15.5M3 20.5h18', fill: o(14.3, 12.5, 1.5) },
  bolt: { line: 'M13 3L5 13.5h6L10.5 21 19 10.5h-6.5z' },
  dot: { fill: o(12, 12, 4) },
  expand: { line: 'M12 3v18M8.5 6.5L12 3l3.5 3.5M8.5 17.5L12 21l3.5-3.5' },
  shield: { line: 'M12 3l8 2.8V11c0 5-3.2 8.3-8 10-4.8-1.7-8-5-8-10V5.8z' },
  todo: { line: 'M6 4.5h12A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5z' },
  todoDone: { line: 'M19.5 12.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5h8.5M8.5 11l3.5 3.5L21 5' },
  // team view and department themes
  team: { line: `${o(9, 8, 3.5)}M2.5 19.5c.4-4 2.9-6 6.5-6s6.1 2 6.5 6M15.5 4.7a3.5 3.5 0 0 1 0 6.6M18 14c2 .9 3.2 2.7 3.5 5.5` },
  chart: { line: 'M3.5 20.5h17M6.5 16.5v-4M12 16.5V8.5M17.5 16.5V4.5' },
  palette: { line: 'M12 3.5c-5 0-9 3.7-9 8.5s4 8.5 8.5 8.5c1.8 0 2.3-1.3 1.7-2.7-.7-1.7.3-3.3 2.3-3.3H18c2 0 3-1.3 3-3.2 0-4.4-4-7.8-9-7.8z', fill: `${o(7.5, 12, 1.5)}${o(10, 8, 1.5)}${o(15, 8, 1.5)}` },
  plant: { line: 'M6.5 15h11l-1.5 5.5H8zM12 15V9.5M12 11C7.5 11.5 5 9 4.5 5 9 4.5 11.5 7 12 11zM12 9.5c.3-3.5 2.8-6 7-6 0 4.2-3 6.5-7 6' },
  shirt: { line: 'M8.5 4L3 7l2 4.5 2.5-1V20h9v-9.5l2.5 1L21 7l-5.5-3c-.7 1.5-1.9 2.2-3.5 2.2S9.2 5.5 8.5 4z' },
  pin: { line: 'M8.5 3.5h7M9.5 3.5v6L6.5 14h11l-3-4.5v-6M12 14v6.5' },
  // the park
  tree: { line: 'M7.5 15.5a4 4 0 0 1-2.3-7A4 4 0 0 1 9 4.7a4 4 0 0 1 6.5.3 4 4 0 0 1 3.5 4.2 3.8 3.8 0 0 1-2.5 6.3zM12 11v10M8 21h8' }
} as const satisfies Record<string, Glyph>;

export type IconName = keyof typeof GLYPHS;

export const ICON_NAMES = Object.keys(GLYPHS) as IconName[];

/** below this a line icon is only a smudge: tiny requests are drawn at this size */
const MIN_SIZE = 10;

export interface IconProps {
  name: IconName;
  /** CSS px (default 14, smallest 10) */
  size?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

export function Icon({ name, size = 14, className, style, title }: IconProps): React.JSX.Element {
  const { line, fill }: Glyph = GLYPHS[name];
  const px = Math.max(MIN_SIZE, size);
  return (
    <svg
      className={className ? `ao-icon ${className}` : 'ao-icon'}
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      style={style}
    >
      {title ? <title>{title}</title> : null}
      {fill ? <path d={fill} fill="currentColor" /> : null}
      {line ? (
        <path d={line} stroke="currentColor" strokeWidth={px < 13 ? 2.5 : px < 20 ? 2.2 : 2} strokeLinecap="round" strokeLinejoin="round" />
      ) : null}
    </svg>
  );
}

/**
 * The app logo, the same drawing as the app icon (resources/logo.svg). An image and not inline
 * SVG, so its gradient ids cannot collide when it is on the page twice.
 */
export function LogoMark({ size = 32 }: { size?: number }): React.JSX.Element {
  return (
    <img
      src={size <= 24 ? logoSmallUrl : logoUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="ao-logo-mark"
      style={{ imageRendering: 'auto' }}
    />
  );
}
