/**
 * The side panel with each person in it, laid out once while nothing happens (ui/lib/ahead.ts):
 * its first opening would else hold up a picture of the island's flight to that person. A plain
 * copy in a box nobody sees: not for the pointer, the tab key or a screen reader, and gone afterwards.
 */
import { useEffect, useRef, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { buildRoster } from '@shared/attention';
import type { AgentId, AgentSnapshot, TimelineEntry } from '@shared/types';
import { later, type Chore } from '../../engine/park/later';
import { officeStore, useOffice } from '../../store/store';
import { layAhead } from '../lib/ahead';
import { DetailPage } from './AgentDetail';
import { AgentList } from './AgentList';

/** people, whoever needs the user first; with more than that the rest open as they always did */
const PEOPLE = 16;
/** lines of the timeline: about what is in view, and no more work than that */
const LINES = 12;

/** drawn once, away from the page, and only its elements kept: no clocks, no handlers, no names to be found by */
export function still(what: ReactElement): HTMLElement | null {
  const host = document.createElement('div');
  const root = createRoot(host, { onUncaughtError: () => undefined });
  flushSync(() => root.render(what));
  const page = host.firstElementChild?.cloneNode(true);
  flushSync(() => root.unmount());
  if (!(page instanceof HTMLElement)) return null;
  for (const el of [page, ...page.querySelectorAll('*')]) for (const a of ['id', 'data-testid', 'data-agent-id']) el.removeAttribute(a);
  return page;
}

/** laid out like the panel, seen by nobody */
export function show(page: HTMLElement): () => void {
  const box = document.createElement('div');
  box.className = 'ao-ahead';
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  box.style.width = `${officeStore.getState().ui.panelWidth}px`;
  box.append(page);
  document.querySelector('.ao-main')?.append(box);
  return () => box.remove();
}

function* people(): Generator<AgentId> {
  const s = officeStore.getState();
  const all = s.order.map((id) => s.agents[id]).filter((a): a is AgentSnapshot => !!a && a.status !== 'offline');
  for (const e of buildRoster(all).slice(0, PEOPLE)) yield e.agent.id;
}

function* person(id: AgentId, entries: TimelineEntry[], then: () => void): Chore {
  try {
    const agent = officeStore.getState().agents[id];
    if (!agent) return;
    yield* layAhead(
      () => still(<DetailPage agent={agent} timeline={{ entries: entries.slice(-LINES), failed: false }} />),
      show,
      () => officeStore.getState().selectedId !== id
    );
  } finally {
    // one after the other: whoever else has work for a free moment comes in between
    then();
  }
}

function* list(): Chore {
  yield* layAhead(() => still(<AgentList compact={false} />), show, () => !document.querySelector('.ao-panel') && !officeStore.getState().ui.search);
}

/** once per window, as soon as somebody is there */
export function usePanelAhead(): void {
  const begun = useRef(false);
  const somebody = useOffice((s) => s.ready && s.order.length > 0);
  useEffect(() => {
    if (!somebody || begun.current) return;
    begun.current = true;
    later.add(list());
    const who = people();
    const next = (): void => {
      const { value: id, done } = who.next();
      if (done || !id) return;
      const go = (entries: TimelineEntry[]): void => later.add(person(id, entries, next));
      window.office.getTimeline(id).then(go, () => go([]));
    };
    next();
  }, [somebody]);
}
