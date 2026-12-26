/**
 * (WP10 / WP12) What the registry exchanges with the staff directory and the delivery verifier.
 * PURE types: the registry stays free of Node / Electron; the implementations live in
 * core/staff/service.ts and core/delivery/verify.ts.
 */
import type { DeliveryItem, DeliveryKind } from '@shared/delivery';
import type { AgentId, AgentKind, AgentOrigin, AgentStatus, Delivery } from '@shared/types';
import type { DeliveryCandidate } from '../delivery/candidates';

/** The persistent person an agent is (docs/OFFICE.md §1.2). */
export interface AgentIdentity {
  staffId: string;
  departmentId: string;
  /** the person's name in the current language */
  name: string;
  seed: number;
}

/** Light view of an agent for binding decisions (no snapshot, no copies of history). */
export interface AgentPresence {
  id: AgentId;
  kind: AgentKind;
  origin: AgentOrigin;
  status: AgentStatus;
  createdAt: number;
  lastActivityAt: number;
  /** session cwd ('' until known) */
  cwd: string;
  /** subagent_type (subagents) / role preset (office agents) */
  role?: string;
  parentId?: AgentId;
  /** the agent's own avatar seed (before any identity) */
  avatarSeed: number;
  /** the name the agent shows now (identity, nickname or generated) */
  displayName: string;
  /** the name without any staff identity (nickname or generated, in the current locale) */
  baseName: string;
  identity?: AgentIdentity;
  /** (v0.1.6) its session is over, a delivery not looked at keeps it here: it gives its place up to who needs it */
  staying?: boolean;
}

/** A turn that ended normally, after its deliverables were verified. */
export interface TurnOutcome {
  agentId: AgentId;
  kind: AgentKind;
  /** epoch ms the turn ended */
  endedAt: number;
  /** (v0.1.1) main agents: when its piece of work was asked for, by the transcript's clock where known */
  startedAt?: number;
  /** (v0.1.1) `startedAt` is the time of a prompt or a slash command (else of the first thing seen) */
  prompted?: boolean;
  /** (v0.1.1) the first end of this piece of work that had something to hand in */
  handedInAt?: number;
  /**
   * (v0.1.1) this piece handed in a file. Only when `items` cannot tell: they are the files of the
   * whole delivery, which slash commands made of several pieces
   */
  handedIn?: boolean;
  /** (v0.1.1) for the day's count only: the delivery it became part of is reported by itself */
  countOnly?: boolean;
  /** main agents: what lies on the desk ('note' without verified files) */
  deliveryKind: DeliveryKind;
  summary?: string;
  items?: DeliveryItem[];
  /** (v0.1.6) nobody can have looked at it yet; with it the reply in full */
  unseen?: boolean;
  /** (v0.1.6) its session was cleared or archived: nobody is called for it */
  shelved?: boolean;
  text?: string;
  durationSec?: number;
  edits?: number;
  commands?: number;
  /** the same turn again (its reply arrived after it ended and was verified again) */
  revision?: boolean;
}

/** The staff directory as seen from the registry (all calls synchronous and cheap). */
export interface StaffHooks {
  /**
   * The identity of a live agent that has none yet, when it can be decided right now (known
   * folder, binding rules); undefined = later (the directory calls `setIdentity` then). Also
   * asked again when a session comes back into the office.
   * `arriving`: the agent is coming into the office now (before its arrival is announced): a
   * person another present session holds is not taken back, the agent gets another seat
   */
  identify(agent: AgentPresence, arriving?: boolean): AgentIdentity | undefined;
  /** an event of `id` at `at` (work days) */
  activity(id: AgentId, at: number): void;
  /** would a turn of `id` ending at `endedAt` still be counted, for its person or for today? (else nothing is verified for it) */
  wantsTurn(id: AgentId, endedAt: number, startedAt?: number): boolean;
  /** (v0.1.6) is it one its person's record does not have yet? */
  isNewTurn?(id: AgentId, endedAt: number, startedAt?: number): boolean;
  turnDone(o: TurnOutcome): void;
  /** (v0.1.6) the delivery of `id` that ended at `at` was looked at ('all': every one there is) */
  seen?(id: AgentId | 'all', at?: number): void;
  /** (v0.1.6) the session of `id` was cleared or archived: what was not looked at calls nobody */
  shelve?(id: AgentId): void;
  /** (v0.1.6) the newest delivery of `id` that was not looked at, as recorded */
  unseen?(id: AgentId): Delivery | undefined;
  /** (v0.1.1) turns of today that handed in at least one verified file; absent: not known */
  handedInToday?(): number;
}

export interface DeliveryVerifyRequest {
  candidates: DeliveryCandidate[];
  cwd: string;
  turnStartedAt: number;
  /** (WP10) files modified after this (+ slack) were written by a later turn */
  turnEndedAt?: number;
}

/** Verifies candidates on disk (never rejects; see delivery/verify.ts). */
export type DeliveryVerifier = (req: DeliveryVerifyRequest) => Promise<DeliveryItem[]>;
