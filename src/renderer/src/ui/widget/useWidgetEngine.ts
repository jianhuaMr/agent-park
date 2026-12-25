/**
 * The engine behind a drawn widget form: made once per `key`, given the latest data, its events
 * passed on to WidgetApp, and destroyed with everything it holds (GPU context, timers, listeners)
 * when the form or the key changes.
 */
import { useEffect, useRef, type RefObject } from 'react';
import type { AgentId } from '@shared/types';
import type { EngineOptions, OfficeEngine } from '../../engine/api';
import { watchDevicePixelRatio } from '../lib/dpr';
import { exposeForE2E } from '../lib/e2e';
import { isMac } from '../lib/platform';
import type { BodyProps } from './body';
import { attachDrag } from './drag';

type Common = Pick<EngineOptions, 'canvas' | 'scene' | 'locale' | 'scale' | 'reducedMotion' | 'sound' | 'focusMode'>;

export function useWidgetEngine(p: BodyProps, key: unknown, make: (common: Common) => OfficeEngine): RefObject<HTMLCanvasElement | null> {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // latest values for the engine, which outlives many renders
  const latest = useRef({ p, make });
  latest.current = { p, make };
  const { engineRef } = p;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const i = latest.current.p;
    const h = (): BodyProps['handlers'] => latest.current.p.handlers;
    let engine: OfficeEngine;
    try {
      engine = latest.current.make({ canvas, scene: 'widget', locale: i.locale, scale: i.scale, reducedMotion: i.reducedMotion, sound: i.sound, focusMode: i.focusMode });
    } catch {
      i.onBroken();
      return;
    }
    engineRef.current = engine;
    const offE2E = exposeForE2E('__aoWidgetEngine', engine);
    if (i.staff) engine.setStaff(i.staff);
    if (i.ready) engine.setAgents(i.agents);
    engine.setStats(i.stats);

    let overContent = false;
    let hovered: AgentId | null = null;
    const center = (id: AgentId | null): number => {
      const r = id ? engine.agentScreenRect(id) : null;
      return r ? r.x + r.width / 2 : canvas.clientWidth / 2;
    };
    const drag = attachDrag(canvas, {
      canStart: () => hovered === null && overContent,
      onStart: () => h().dragStart(),
      move: (dx, dy) => h().drag(dx, dy),
      end: () => h().dragEnd()
    });
    const offs = [
      engine.on('pointerOverContent', (over) => {
        overContent = over;
        h().over(over);
      }),
      engine.on('hover', (id) => {
        hovered = id;
        h().hover(id, center(id));
      }),
      engine.on('select', (id) => {
        if (drag.justDragged() || drag.active) return;
        h().click(id, center(id));
      }),
      engine.on('activate', (id) => h().activate(id)),
      engine.on('openDelivery', (id) => {
        if (drag.justDragged() || drag.active) return;
        h().delivery(id, center(id));
      }),
      engine.on('contextMenu', (id) => h().context(id))
    ];
    // only a scene that turns has a yaw
    const onWheel = (e: WheelEvent): void => {
      // sideways only two fingers on a touchpad turn it (macOS)
      if (engine.getYaw && (e.deltaY !== 0 || (e.deltaX !== 0 && isMac(window.office.platform)))) h().wheel();
    };
    canvas.addEventListener('wheel', onWheel, { passive: true });
    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(canvas);
    const offDpr = watchDevicePixelRatio(() => engine.resize());
    const onVisibility = (): void => engine.setPaused(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    // the form or the place can change while the widget is hidden
    if (document.hidden) onVisibility();
    return () => {
      for (const off of offs) off();
      drag.detach();
      canvas.removeEventListener('wheel', onWheel);
      ro.disconnect();
      offDpr();
      offE2E();
      document.removeEventListener('visibilitychange', onVisibility);
      engine.destroy();
      if (engineRef.current === engine) engineRef.current = null;
      h().hover(null, 0);
      h().over(false);
    };
  }, [engineRef, key]);

  useEffect(() => {
    if (p.staff) engineRef.current?.setStaff(p.staff);
  }, [engineRef, p.staff]);
  useEffect(() => {
    if (p.ready) engineRef.current?.setAgents(p.agents);
  }, [engineRef, p.ready, p.agents]);
  useEffect(() => engineRef.current?.setStats(p.stats), [engineRef, p.stats]);
  useEffect(() => engineRef.current?.setLocale(p.locale), [engineRef, p.locale]);
  useEffect(
    () => engineRef.current?.setOptions({ scale: p.scale, reducedMotion: p.reducedMotion, sound: p.sound, focusMode: p.focusMode }),
    [engineRef, p.scale, p.reducedMotion, p.sound, p.focusMode]
  );
  return canvasRef;
}
