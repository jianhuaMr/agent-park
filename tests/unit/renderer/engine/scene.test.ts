/**
 * (v0.3.0) createSceneEngine: the engine of the place asked for, and the office on the same
 * canvas when the park cannot be drawn (no WebGL2).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineOptions, OfficeEngine } from '../../../../src/renderer/src/engine/api';

const mocks = vi.hoisted(() => ({ office: vi.fn(), park: vi.fn() }));
vi.mock('../../../../src/renderer/src/engine/index', () => ({ createOfficeEngine: mocks.office }));
vi.mock('../../../../src/renderer/src/engine/park', () => ({ createParkEngine: mocks.park }));

const opts = { canvas: {}, scene: 'office', locale: 'en' } as unknown as EngineOptions;
const officeEngine = { name: 'office' } as unknown as OfficeEngine;
const parkEngine = { name: 'park' } as unknown as OfficeEngine;

let createSceneEngine: (typeof import('../../../../src/renderer/src/engine/scene'))['createSceneEngine'];

beforeEach(async () => {
  mocks.office.mockReset().mockReturnValue(officeEngine);
  mocks.park.mockReset().mockReturnValue(parkEngine);
  vi.resetModules(); // the warning is given once per page
  ({ createSceneEngine } = await import('../../../../src/renderer/src/engine/scene'));
});

describe('createSceneEngine', () => {
  it('draws the office without touching the park', () => {
    expect(createSceneEngine('office', opts)).toEqual({ engine: officeEngine, place: 'office' });
    expect(mocks.office).toHaveBeenCalledWith(opts);
    expect(mocks.park).not.toHaveBeenCalled();
  });

  it('draws the park without touching the office', () => {
    expect(createSceneEngine('park', opts)).toEqual({ engine: parkEngine, place: 'park' });
    expect(mocks.park).toHaveBeenCalledWith(opts);
    expect(mocks.office).not.toHaveBeenCalled();
  });

  it('falls back to the office on the same canvas when the park throws, and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.park.mockImplementation(() => {
      throw new Error('no WebGL2');
    });
    expect(createSceneEngine('park', opts)).toEqual({ engine: officeEngine, place: 'office' });
    expect(createSceneEngine('park', opts).place).toBe('office');
    expect(mocks.office).toHaveBeenCalledWith(opts);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('no WebGL2');
  });

  it('an office that cannot be drawn is still an error', () => {
    mocks.office.mockImplementation(() => {
      throw new Error('no canvas');
    });
    expect(() => createSceneEngine('office', opts)).toThrow('no canvas');
  });
});
