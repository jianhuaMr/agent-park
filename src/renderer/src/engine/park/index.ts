/**
 * The park: a second place for the same people (docs/PARK.md). Same contract as the pixel
 * office (../api.ts); throws when the machine has no WebGL2 (the caller falls back to the office).
 */
import type { CreateOfficeEngine } from '../api';
import { ParkEngine } from './engine';

export const createParkEngine: CreateOfficeEngine = (opts) => new ParkEngine(opts);
