/** The one cup of the park: on the tables, in a hand, beside somebody (pure model, no GPU). */
import type { Mesher } from '../render/mesher';
import type { V3 } from '../render/math';

/** what is in a cup */
const COFFEE = '#b08a70';

/** where the handle of a cup in somebody's hand points, and so of every cup that goes from hand to hand */
export const HANDLE = 2.2;

/** it stands on y = 0, open, with a rim and something in it; its handle points to +x turned by `turn` */
export function cupOn(m: Mesher, col: string, turn = 0): void {
  m.tube([{ y: 0, rx: 0.034 }, { y: 0.008, rx: 0.041 }, { y: 0.03, rx: 0.044 }, { y: 0.09, rx: 0.046 }, { y: 0.095, rx: 0.0445 }, { y: 0.0951, rx: 0.04 }, { y: 0.089, rx: 0.0395 }], col, { n: 20, capTop: false });
  const ink = m.outline;
  m.outline = 0;
  m.tube([{ y: 0.0885, rx: 0.0397 }, { y: 0.089, rx: 0.0397 }], COFFEE, { n: 20, capBottom: false });
  m.outline = ink * 0.8;
  const n = 9;
  const pts = Array.from({ length: n }, (_, i): V3 => {
    const a = (i / (n - 1)) * Math.PI;
    const r = 0.042 + Math.sin(a) * 0.026;
    return [Math.cos(turn) * r, 0.05 + Math.cos(a) * 0.024, Math.sin(turn) * r];
  });
  m.hose(pts, pts.map(() => 0.0068), col, 7);
  m.outline = ink;
}
