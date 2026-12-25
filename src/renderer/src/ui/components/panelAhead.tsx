/**
 * The panel's 同事 page and each person's details, laid out once while nothing happens (ui/lib/ahead.ts):
 * its first opening would else hold up a picture of the island's flight to that person. A plain
 * copy in a box nobody sees: not for the pointer, the tab key or a screen reader, and gone afterwards.
 */
import { useEffect, useRef, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { buildRoster } from '@shared/attention';
import type { AgentId, AgentSnapshot, TimelineEntry } from '@shared/types';
import { later, type Chore } from '../../engine/park/later';
import { parkAvatar, peopleReady } from '../../engine/park/portrait';
import { staffOfAgent } from '../../store/staff';
import { officeStore, useOffice } from '../../store/store';
import { layAhead } from '../lib/ahead';
import { DetailPage } from './AgentDetail';
import { AgentList } from './AgentList';
import { CARD_FACE } from './common';

/** people, whoever needs the user first; with more than that the rest open as they always did */
const PEOPLE = 16;
/** lines of the timeline: about what is in view, and no more work than that */
const LINES = 12;
/** faces drawn before anybody asks */
const FACES = 40;
const SETTLE_MS = 1500;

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
  document.querySelector('.ao-app')?.append(box);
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
      () => officeStore.getState().ui.side.detailId !== id
    );
  } finally {
    // one after the other: whoever else has work for a free moment comes in between
    then();
  }
}

function* list(): Chore {
  yield* layAhead(() => still(<AgentList />), show, () => !document.querySelector('.ao-side') && !officeStore.getState().ui.search);
}

/** the faces of whoever is here, for the name card: it opens while the island flies to them, and then nothing is drawn */
export function useFacesAhead(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // not among the first pictures, which show how fast the card is; and once for many who come together
    const soon = (): void => void (timer ??= setTimeout(ask, SETTLE_MS));
    const ask = (): void => {
      timer = undefined;
      if (!peopleReady() || later.slow) return;
      const { order, agents, staff } = officeStore.getState();
      for (const id of order.slice(0, FACES)) {
        const a = agents[id];
        if (a && a.status !== 'offline') parkAvatar(a.avatarSeed, CARD_FACE, { kind: a.kind, appearance: staffOfAgent(staff, a)?.appearance });
      }
    };
    soon();
    const off = officeStore.subscribe((s, was) => {
      if (s.order !== was.order || s.staff !== was.staff) soon();
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);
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
