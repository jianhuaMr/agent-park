/**
 * (v0.3.0) The engine for a place: the pixel office or the park (same contract, ./api.ts). The
 * park needs WebGL2; without it the office is drawn on the same canvas, which works because the
 * park never takes another context than '2d' on `opts.canvas`. The returned `place` is what is
 * really drawn, so the page around it can match.
 */
import type { Place } from '../../../shared/types';
import type { EngineOptions, OfficeEngine } from './api';
import { createOfficeEngine } from './index';
import { createParkEngine } from './park';

export interface SceneEngine {
  engine: OfficeEngine;
  /** the place really drawn: 'office' when the park could not be */
  place: Place;
}

let warned = false;

export function createSceneEngine(place: Place, opts: EngineOptions): SceneEngine {
  if (place === 'park') {
    try {
      return { engine: createParkEngine(opts), place: 'park' };
    } catch (err) {
      if (!warned) console.warn(`[engine] the park cannot be drawn, showing the office: ${err instanceof Error ? err.message : String(err)}`);
      warned = true;
    }
  }
  return { engine: createOfficeEngine(opts), place: 'office' };
}
