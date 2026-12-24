/** Between the park and what the island remembers: the memory to the engine, its notes to the main process, photos both ways. */
import { describe, expect, it, vi } from 'vitest';
import type { OfficeAPI } from '@shared/ipc';
import { emptyParkMemory, PHOTOS_KEPT, THUMB_H, THUMB_W, type MemoryNote, type ParkMemory } from '@shared/parkMemory';
import type { EngineEvents, OfficeEngine } from '../../../../src/renderer/src/engine/api';
import { createOfficeApiMock } from '../../../../src/renderer/src/mock/officeApiMock';
import { keepParkPhoto, linkParkMemory, type KeptPhoto, type MemoryApi } from '../../../../src/renderer/src/ui/lib/parkMemoryLink';

const THUMB = 'A'.repeat(THUMB_W * THUMB_H * 4);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const came = (staffId: string): MemoryNote => ({ kind: 'came', staffId, at: Date.now(), with: [] });

/** an engine that only listens and is told */
function fakeEngine() {
  const listeners = new Map<string, Set<(...args: never[]) => void>>();
  const got: (ParkMemory | null | undefined)[] = [];
  const engine: Pick<OfficeEngine, 'on' | 'setOptions'> = {
    on(event, cb) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(cb as (...args: never[]) => void);
      return () => set.delete(cb as (...args: never[]) => void);
    },
    setOptions: (o) => void got.push(o.memory)
  };
  const fire = <K extends keyof EngineEvents>(event: K, ...args: Parameters<EngineEvents[K]>): void => {
    for (const cb of listeners.get(event) ?? []) (cb as unknown as (...a: Parameters<EngineEvents[K]>) => void)(...args);
  };
  const listening = (): number => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  return { engine, got, fire, listening };
}
const mockApi = (): OfficeAPI => createOfficeApiMock({ living: false, freeze: true, empty: true });

describe('the park and the memory', () => {
  it('the engine gets the memory at the start and whenever it changes', async () => {
    const api = mockApi();
    const e = fakeEngine();
    const off = linkParkMemory(e.engine, api, vi.fn());
    await tick();
    expect(e.got).toHaveLength(1);
    expect(e.got[0]).toMatchObject({ ...emptyParkMemory(), faded: expect.any(String) as string });

    e.fire('remembered', [came('a'), { kind: 'sat', cell: '1,2', seconds: 12 }]);
    expect(e.got).toHaveLength(2);
    expect(e.got[1]!.people).toHaveProperty('a');
    expect(e.got[1]!.sat).toEqual({ '1,2': 12 });
    expect(await api.parkMemory!()).toBe(e.got[1]);

    off();
    expect(e.listening()).toBe(0);
    api.noteParkMemory!([came('b')]);
    expect(e.got).toHaveLength(2); // nothing after it is undone
  });

  it('notes go on as they are; an empty list is not sent', () => {
    const note = vi.fn();
    const e = fakeEngine();
    linkParkMemory(e.engine, { noteParkMemory: note }, vi.fn());
    e.fire('remembered', []);
    expect(note).not.toHaveBeenCalled();
    const notes = [came('a')];
    e.fire('remembered', notes);
    expect(note).toHaveBeenCalledExactlyOnceWith(notes);
  });

  it('a memory pushed before the first answer is the newer one', async () => {
    let answer: (m: ParkMemory) => void = () => undefined;
    let push: (m: ParkMemory) => void = () => undefined;
    const api: MemoryApi = {
      parkMemory: () => new Promise((r) => (answer = r)),
      onParkMemory: (cb) => {
        push = cb;
        return () => undefined;
      }
    };
    const e = fakeEngine();
    linkParkMemory(e.engine, api, vi.fn());
    const newer = { ...emptyParkMemory(), days: ['2031-03-10'] };
    push(newer);
    answer(emptyParkMemory());
    await tick();
    expect(e.got).toEqual([newer]);
  });

  it('a preload without the memory, a memory that cannot be read: nothing happens, nothing throws', async () => {
    const e = fakeEngine();
    const off = linkParkMemory(e.engine, {}, vi.fn());
    e.fire('remembered', [came('a')]);
    e.fire('openPhoto', 'x');
    off();
    const failing = linkParkMemory(e.engine, { parkMemory: () => Promise.reject(new Error('no')) }, vi.fn());
    await tick();
    failing();
    expect(e.got).toEqual([]);
  });

  it('a new group photo is kept once, with its small picture; a photo on the line opens again', async () => {
    const api = mockApi();
    const e = fakeEngine();
    const shown: KeptPhoto[] = [];
    linkParkMemory(e.engine, api, (p) => shown.push(p));
    await tick();

    const thumbs = vi.fn(async () => THUMB);
    expect(await keepParkPhoto(new Blob([PNG]), api, thumbs)).toBe(true);
    expect(thumbs).toHaveBeenCalledTimes(1);
    const memory = e.got.at(-1)!;
    expect(memory.photos).toHaveLength(1);
    expect(memory.photos[0]!.thumb).toBe(THUMB);

    e.fire('openPhoto', memory.photos[0]!.id);
    await tick();
    expect(shown).toHaveLength(1);
    expect(shown[0]!.at).toBe(memory.photos[0]!.at);
    expect(shown[0]!.blob.type).toBe('image/png');
    expect(new Uint8Array(await shown[0]!.blob.arrayBuffer())).toEqual(PNG);

    // not on the line, or gone meanwhile: nothing opens
    e.fire('openPhoto', 'nothing');
    await api.clearParkMemory!();
    e.fire('openPhoto', memory.photos[0]!.id);
    await tick();
    expect(shown).toHaveLength(1);
    expect(e.got.at(-1)!.photos).toEqual([]);
  });

  it('of two photos asked for, the later one is shown; none after the link is undone', async () => {
    const answers = new Map<string, (png: Uint8Array | null) => void>();
    let push: (m: ParkMemory) => void = () => undefined;
    const api: MemoryApi = {
      onParkMemory: (cb) => {
        push = cb;
        return () => undefined;
      },
      parkPhoto: (id) => new Promise((r) => answers.set(id, r))
    };
    const e = fakeEngine();
    const shown: KeptPhoto[] = [];
    const off = linkParkMemory(e.engine, api, (p) => shown.push(p));
    const a = { id: '0000000a-00000001', at: 1, thumb: THUMB };
    const b = { id: '0000000b-00000002', at: 2, thumb: THUMB };
    push({ ...emptyParkMemory(), photos: [a, b] });
    e.fire('openPhoto', a.id);
    e.fire('openPhoto', b.id);
    answers.get(b.id)!(PNG);
    answers.get(a.id)!(PNG);
    await tick();
    expect(shown.map((p) => p.at)).toEqual([2]);

    e.fire('openPhoto', a.id);
    off();
    answers.get(a.id)!(PNG);
    await tick();
    expect(shown).toHaveLength(1);
  });

  it('a photo that cannot be kept leaves everything as it was', async () => {
    const add = vi.fn(async () => emptyParkMemory());
    expect(await keepParkPhoto(new Blob([PNG]), {}, async () => THUMB)).toBe(false);
    expect(await keepParkPhoto(new Blob([PNG]), { addParkPhoto: add }, async () => '')).toBe(false);
    expect(await keepParkPhoto(new Blob([PNG]), { addParkPhoto: add }, () => Promise.reject(new Error('no')))).toBe(false);
    expect(add).not.toHaveBeenCalled();
    expect(await keepParkPhoto(new Blob([PNG]), { addParkPhoto: () => Promise.reject(new Error('full')) }, async () => THUMB)).toBe(false);
    // in a place without a way to unpack a PNG there is no small picture, and nothing is kept
    expect(await keepParkPhoto(new Blob([PNG]), { addParkPhoto: add })).toBe(false);
  });
});

describe('the mock keeps a memory like the main process', () => {
  it('only pictures, the newest so many, and empties', async () => {
    const api = mockApi();
    await expect(api.addParkPhoto!(new Uint8Array([1, 2, 3]), THUMB)).rejects.toThrow(/INVALID_ARGS/);
    await expect(api.addParkPhoto!(PNG, 'x')).rejects.toThrow(/INVALID_ARGS/);
    const ids: string[] = [];
    for (let i = 0; i < PHOTOS_KEPT + 1; i++) ids.push((await api.addParkPhoto!(PNG, THUMB)).photos.at(-1)!.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect((await api.parkMemory!()).photos.map((p) => p.id)).toEqual(ids.slice(1));
    expect(await api.parkPhoto!(ids[0]!)).toBeNull();
    expect(await api.parkPhoto!(ids[1]!)).toEqual(PNG);
    const told = vi.fn();
    api.onParkMemory!(told);
    const empty = await api.clearParkMemory!();
    expect(empty.photos).toEqual([]);
    expect(told).toHaveBeenCalledWith(empty);
    expect(await api.parkPhoto!(ids[1]!)).toBeNull();
  });
});
