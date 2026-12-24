/**
 * (v0.1.2) Between the park and what the island remembers (src/shared/parkMemory.ts): the memory goes to
 * the engine, what the engine tells goes to the main process, a photo touched on the line is fetched and
 * shown, a new group photo is kept. Everything is optional on both sides: an engine that tells nothing, a
 * preload without the memory.
 */
import type { OfficeAPI } from '@shared/ipc';
import type { ParkMemory } from '@shared/parkMemory';
import type { OfficeEngine } from '../../engine/api';
import { thumbOfPng } from './photoThumb';

export type MemoryApi = Pick<OfficeAPI, 'parkMemory' | 'noteParkMemory' | 'addParkPhoto' | 'parkPhoto' | 'onParkMemory'>;

/** a kept photo to look at again: its picture and when it was taken (epoch ms) */
export interface KeptPhoto {
  blob: Blob;
  at: number;
}

/** returns what undoes it; nothing arrives at `engine` or `show` after that */
export function linkParkMemory(engine: Pick<OfficeEngine, 'on' | 'setOptions'>, api: MemoryApi, show: (photo: KeptPhoto) => void): () => void {
  let alive = true;
  let memory: ParkMemory | null = null;
  /** the photo asked for last: an earlier one that arrives late is not shown over it */
  let asked = 0;
  const take = (m: ParkMemory): void => {
    if (!alive) return;
    memory = m;
    engine.setOptions({ memory: m });
  };
  const offs = [
    api.onParkMemory?.(take),
    engine.on('remembered', (notes) => {
      if (notes.length > 0) api.noteParkMemory?.(notes);
    }),
    engine.on('openPhoto', (id) => {
      const mine = ++asked;
      const at = memory?.photos.find((p) => p.id === id)?.at;
      if (at === undefined || !api.parkPhoto) return;
      api.parkPhoto(id).then(
        (png) => {
          // copied: the bytes may sit on a buffer of another kind
          if (alive && png && mine === asked) show({ blob: new Blob([Uint8Array.from(png)], { type: 'image/png' }), at });
        },
        () => undefined // gone: nothing to show
      );
    })
  ];
  // what was pushed meanwhile is newer than the answer to this
  api.parkMemory?.().then(
    (m) => {
      if (memory === null) take(m);
    },
    () => undefined
  );
  return () => {
    alive = false;
    for (const off of offs) off?.();
  };
}

/** keep a group photo that was just taken; whatever goes wrong, the photo in view is not touched */
export async function keepParkPhoto(blob: Blob, api: Pick<OfficeAPI, 'addParkPhoto'>, thumbOfBlob: (png: Blob) => Promise<string> = thumbOfPng): Promise<boolean> {
  if (!api.addParkPhoto) return false;
  try {
    const thumb = await thumbOfBlob(blob);
    if (!thumb) return false;
    await api.addParkPhoto(new Uint8Array(await blob.arrayBuffer()), thumb);
    return true;
  } catch {
    return false;
  }
}
