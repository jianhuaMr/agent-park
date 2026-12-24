/** What WidgetApp gives every form of the widget (docs/WIDGET.md §2): one set of props for all. */
import type { RefObject } from 'react';
import type { AttentionCounts, RosterEntry } from '@shared/attention';
import type { StaffDirectory } from '@shared/staff';
import type { AgentId, AgentSnapshot, Locale, OfficeStats, Place, WidgetAnchor } from '@shared/types';
import type { OfficeEngine } from '../../engine/api';

export interface BodyHandlers {
  /** id + horizontal centre of the agent in body CSS px */
  hover(id: AgentId | null, center: number): void;
  click(id: AgentId | null, center: number): void;
  /** (WP10) a delivered piece of work was clicked: show that person's delivery */
  delivery(id: AgentId, center: number): void;
  activate(id: AgentId): void;
  context(id: AgentId | null): void;
  over(over: boolean): void;
  drag(dx: number, dy: number): void;
  dragEnd(): void;
  dragStart(): void;
  /** (v0.1.1) a hand turns the island, or let go at x, y (CSS px of the page, maybe outside) */
  turn(on: boolean, x: number, y: number): void;
  /** (v0.1.1) the wheel turns the island */
  wheel(): void;
}

export interface BodyProps {
  agents: AgentSnapshot[];
  /** the same people, in order of attention (shared/attention.ts) */
  entries: RosterEntry[];
  counts: AttentionCounts;
  stats: OfficeStats;
  /** (WP12) the staff directory (names, looks, departments) */
  staff: StaffDirectory | null;
  /** agents are loaded: an empty list means that nobody is here */
  ready: boolean;
  locale: Locale;
  now: number;
  anchor: WidgetAnchor;
  scale: number;
  /** (v0.3.0) the pixel office's island or the park's (`settings.place`) */
  place: Place;
  reducedMotion: boolean;
  sound: boolean;
  focusMode: boolean;
  /** the list card is open */
  listOpen: boolean;
  handlers: BodyHandlers;
  /** the running engine of a drawn form, for `agentScreenRect` */
  engineRef: RefObject<OfficeEngine | null>;
  /** the chip for the people without a place was clicked */
  onFolded(ids: AgentId[]): void;
  /** the form cannot be drawn on this computer: the status bar takes over */
  onBroken(): void;
}
