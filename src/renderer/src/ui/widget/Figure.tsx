/**
 * Figures for the DOM widget forms (roster cards, pill heads, overlay cards) and the wardrobe: the
 * park's people (engine/park/portrait.ts, same models and poses) drawn into small canvases, all
 * animated by ONE shared ticker at ~5 fps that stops while the window is hidden. A canvas is only
 * touched when its frame changes. Without WebGL 2 they are the office's pixel figures.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { DeliveryKind } from '@shared/delivery';
import type { AppearanceOverride } from '@shared/staff';
import type { AgentKind } from '@shared/types';
import { FIGURE_SIZE, renderFigure } from '../../engine';
import type { FigurePose } from '../../engine/api';
import { FIGURE_RATIO, type Framing } from '../../engine/park/art/shots';
import { MAX_H, onPeople, parkFigure, peopleReady, type FigurePicture } from '../../engine/park/portrait';
import { drawDeliverable, drawSign, signOf } from '../../engine/park/signs';

const FPS = 5;

type Draw = (t: number) => void;
const draws = new Set<Draw>();
let timer: ReturnType<typeof setInterval> | null = null;

function tick(): void {
  const t = performance.now();
  for (const d of draws) d(t);
}

function syncTimer(): void {
  const want = draws.size > 0 && !(typeof document !== 'undefined' && document.hidden);
  if (want && !timer) timer = setInterval(tick, Math.round(1000 / FPS));
  else if (!want && timer) {
    clearInterval(timer);
    timer = null;
  }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', syncTimer);

function register(d: Draw): () => void {
  draws.add(d);
  syncTimer();
  return () => {
    draws.delete(d);
    syncTimer();
  };
}

export interface FigureProps {
  seed: number;
  kind?: AgentKind;
  colorHint?: number;
  pose: FigurePose;
  uncertain?: boolean;
  /** hold a still frame (focus mode / reduced motion); 'raiseHand' still moves */
  still?: boolean;
  marker?: boolean;
  /** height in CSS px (the pixel figures take the nearest whole device-pixel scale) */
  height: number;
  /** CSS zoom applied by an ancestor (device px per CSS px = dpr × zoom) */
  zoom?: number;
  className?: string;
  /** (WP12) the person's wardrobe override */
  appearance?: AppearanceOverride;
  /** (WP10) the deliverable on the little desk in front of the figure */
  deskItem?: DeliveryKind;
  /** the wardrobe shows the whole person, standing or sitting on the grass; default: behind a table */
  framing?: Exclude<Framing, 'portrait'>;
}

/** a park figure into its canvas, if it differs from what is there (`was`) */
function drawPark(ctx: CanvasRenderingContext2D, q: FigureProps, h: number, dpr: number, t: number, was: string): string {
  const { width: W, height: H } = ctx.canvas;
  const pic: FigurePicture | null = parkFigure(q.seed, Math.min(MAX_H, h), (dpr * Math.min(MAX_H, h)) / h, t, q);
  // still being drawn: what is there stays (a change of clothes never blinks)
  if (!pic) return was;
  const sign = q.marker === false ? null : signOf(q.pose, q.uncertain === true);
  const up = sign && (!q.still || q.pose === 'raiseHand') ? Math.floor(t / 400) % 2 : 0;
  const now = `${q.seed}|${pic.frame}|${up}|${sign?.glyph ?? ''}${sign?.level ?? ''}|${q.deskItem ?? ''}|${W}x${H}`;
  if (now === was && last.get(ctx) === pic.strip) return was;
  last.set(ctx, pic.strip);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic.strip, pic.frame * pic.w, 0, pic.w, pic.h, 0, 0, W, H);
  if (q.deskItem && (q.framing ?? 'bust') === 'bust') drawDeliverable(ctx, q.deskItem, W, H);
  if (sign) drawSign(ctx, sign, W, H, up);
  return now;
}
/** the picture a canvas shows now */
const last = new WeakMap<CanvasRenderingContext2D, HTMLCanvasElement>();
const redraw = new WeakMap<HTMLCanvasElement, () => void>();

export function Figure(p: FigureProps): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null);
  const props = useRef(p);
  props.current = p;
  const park = useSyncExternalStore(onPeople, peopleReady);

  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1) * (p.zoom ?? 1);
  const scale = Math.max(1, Math.round((p.height * dpr) / FIGURE_SIZE.height));
  const devH = park ? Math.max(1, Math.round(p.height * dpr)) : FIGURE_SIZE.height * scale;
  const devW = park ? Math.max(1, Math.round(devH * FIGURE_RATIO)) : FIGURE_SIZE.width * scale;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (park) {
      let was = '';
      const paint: Draw = (t) => {
        was = drawPark(ctx, props.current, devH, dpr, t, was);
      };
      paint(performance.now());
      redraw.set(canvas, () => paint(performance.now()));
      const offs = [register(paint), onPeople(() => paint(performance.now()))];
      return () => {
        redraw.delete(canvas);
        for (const off of offs) off();
      };
    }
    const draw: Draw = (t) => {
      const q = props.current;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      renderFigure(ctx, q.seed, 0, 0, scale, {
        pose: q.pose,
        t,
        kind: q.kind,
        colorHint: q.colorHint,
        uncertain: q.uncertain,
        still: q.still,
        marker: q.marker,
        appearance: q.appearance,
        deskItem: q.deskItem
      });
    };
    draw(performance.now());
    return register(draw);
  }, [park, scale, devH, dpr]);
  // another person, state or outfit: do not wait for the ticker
  useEffect(() => {
    redraw.get(ref.current!)?.();
  }, [p.seed, p.kind, p.colorHint, p.pose, p.uncertain, p.appearance, p.deskItem, p.marker, p.framing]);

  return (
    <canvas
      ref={ref}
      className={p.className}
      width={devW}
      height={devH}
      style={{ width: devW / dpr, height: devH / dpr, imageRendering: park ? 'auto' : 'pixelated' }}
      aria-hidden="true"
    />
  );
}
