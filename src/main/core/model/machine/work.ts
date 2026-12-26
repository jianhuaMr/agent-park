/**
 * State machine, units of work: what a turn did (edits, commands, files, its reply), its delivery
 * at the end — verified on disk first (docs/OFFICE.md §2.4) — and the live text of the current
 * work. PURE TS.
 */
import type { NormalizedEvent, SourceKind } from '@shared/events';
import type { AgentActivity, Delivery } from '@shared/types';
import { deliveryKindOf, KIND_PRIORITY, primaryKind, type DeliveryItem } from '@shared/delivery';
import { demoPath } from '@shared/demoStaff';
import { collectCandidates, replyPaths, shellCommandPaths, writeToolPath, type DeliveryCandidate } from '../../delivery/candidates';
import { newWork, type AgentState, type Piece, type TurnWork } from '../agentState';
import { DELIVERY_FILES_MAX, DELIVERY_KEEP_MS, DELIVERY_TEXT_MAX, LEFT_KEEP_MS, LIVE_TEXT_MAX, WORK_CANDIDATES_MAX } from '../config';
import { baseName, clip, deliverySummary, editedFile, plainLines, str } from '../helpers';
import { ofPreviousTurn } from '../intake';
import { REGISTRY_TIMING } from '../config';
import { StatusLayer } from './status';

export class WorkLayer extends StatusLayer {
  /**
   * (WP8) A turn of a main agent ended normally: it now "holds a document" until the user has
   * seen it. Subagents never deliver (their report belongs to the parent's turn). Turns the user
   * already saw (acks.json / before the first run) or older than DELIVERY_KEEP_HOURS still count
   * for today's total but produce no delivery.
   *
   * (WP10) Only a turn that wrote a file successfully or answered in words delivers. Its files are
   * verified on disk first (docs/OFFICE.md §2.4); the delivery is published once, when the
   * verification is done (<= 1 s), never as an empty one that changes afterwards.
   */
  protected deliver(a: AgentState, at: number, work?: TurnWork, recordOnly = false, live = false): void {
    if (a.kind !== 'main') return;
    const w = work ?? a.work ?? (a.work = newWork(a.turnStartedAt ?? at));
    if (w.endedAt !== at || !w.endedPiece) w.endedPiece = w.piece; // else the same end once more
    w.endedAt = at;
    w.endedPiece.endedAt = at;
    if (live) w.endLive = true;
    if (!w.text && w.files.length === 0 && w.writes.size === 0) {
      // nothing to show yet; a reply that arrives late (transcript behind the Stop hook) delivers
      w.emptyEnd = true;
      return;
    }
    w.emptyEnd = false;
    if (!w.delivered) {
      w.delivered = true;
      if (at >= this.day.start) {
        this.today.deliveries++;
        this.statsDirty = true;
      }
    }
    this.publishWork(a, w, false, recordOnly);
  }

  /**
   * (v0.3.0) A unit of work that already ended got something late (its reply, a tool result that
   * the end overtook): deliver it now if it had nothing to show, else build its delivery again. A
   * replaced unit of work (a new prompt came since) is recorded only, as in order it would have
   * been shown and then put away by the new prompt.
   */
  protected reconsiderEndedWork(a: AgentState, w: TurnWork): void {
    if (w.endedAt === undefined) return;
    const recordOnly = w !== a.work || a.status === 'offline';
    if (recordOnly && a.prev?.work === w && a.prev.open) return; // its end has not come yet
    if (w.emptyEnd) this.deliver(a, w.endedAt, w, recordOnly);
    else if (w.delivered) this.publishWork(a, w, true, recordOnly);
  }

  /**
   * (WP10) Build the delivery of `w` (ended at `w.endedAt`): verify its candidates, then show it
   * (unless seen / expired / superseded) and report the turn to the staff directory (unless
   * already counted). `revision`: the same turn again because its reply arrived late.
   */
  protected publishWork(a: AgentState, w: TurnWork, revision: boolean, recordOnly = false): void {
    const at = w.endedAt;
    if (at === undefined) return;
    const piece = w.endedPiece ?? w.piece;
    const began = piece.recordedAt ?? piece.startAt;
    if (piece.handedInAt === undefined && this.candidatesOf(w, at, w.split ? piece : undefined).length > 0) piece.handedInAt = at;
    if (!this.initialLoaded && this.verifier && a.origin !== 'demo') {
      // (WP10) history replay: verify once the replay is done, and only what will be used
      const list = this.deferredPublish.get(a) ?? [];
      if (!list.some((x) => x.w === w && x.revision === revision && x.piece === piece)) list.push({ w, revision, piece });
      this.deferredPublish.set(a, list);
      // keeps its seat meanwhile — only a turn that will really be shown: one the user already
      // saw (acks.json, or before the first run) or older than 12 h must not keep a long-gone
      // session in the office (it would be hired, or take a live session's person)
      if (!recordOnly) a.pendingDeliveryAt = this.clock() - at < DELIVERY_KEEP_MS && !this.isAcked(a, at, began) ? at : undefined;
      return;
    }
    const staff = a.origin !== 'demo' ? this.staff : undefined;
    let show = !recordOnly && this.clock() - at < DELIVERY_KEEP_MS && !this.isAcked(a, at, began);
    // a revision only replaces a delivery that is still on the desk (or not shown yet)
    if (revision && w.publishedAt === at && a.delivery?.at !== at) show = false;
    let report = false;
    let isNew = false;
    if (staff) {
      try {
        report = revision || staff.wantsTurn(a.id, at, began);
        isNew = report && (staff.isNewTurn?.(a.id, at, began) ?? true); // else for the day's count only
      } catch (err) {
        console.warn('[registry] staff directory call failed', err);
      }
    }
    // (v0.1.6) reported for the first time: nobody can have looked at it here, whatever the end of the session marked
    const first = !revision && a.origin !== 'demo' && (staff ? isNew : a.endedAt !== undefined);
    const unseen = first && this.clock() - at < LEFT_KEEP_MS && (a.endedAt !== undefined ? !this.beforeFirstRun(at) : !this.isAcked(a, at, began));
    if (!show && !report && !unseen && a.left?.at !== at) return;

    const base: Delivery = {
      at,
      durationSec: Math.max(0, Math.round((at - w.startAt) / 1000)),
      edits: w.edits,
      commands: w.commands
    };
    const summary = w.text ? deliverySummary(w.text) : undefined;
    if (summary) base.summary = summary;
    if (w.files.length) base.files = [...w.files];
    if (w.text) base.text = clip(w.text, DELIVERY_TEXT_MAX);
    const finish = (items: DeliveryItem[]): Delivery => {
      const d: Delivery = { ...base, kind: primaryKind(items) };
      if (items.length) d.items = items;
      return d;
    };
    const gen = ++w.verifyGen;
    const apply = (d: Delivery, handedIn?: boolean): void => {
      if (report && staff) {
        this.staffCall(() =>
          staff.turnDone({
            agentId: a.id,
            kind: 'main',
            endedAt: at,
            ...pieceOutcome(piece),
            ...(handedIn !== undefined ? { handedIn } : {}),
            deliveryKind: d.kind ?? 'note',
            ...(d.summary ? { summary: d.summary } : {}),
            ...(d.items ? { items: d.items } : {}),
            durationSec: d.durationSec,
            edits: d.edits,
            commands: d.commands,
            ...(d.text ? { text: d.text } : {}),
            ...(unseen ? { unseen: true } : {}),
            ...(unseen && a.putAway ? { shelved: true } : {}),
            ...(revision ? { revision: true } : {})
          })
        );
        // today's count may have moved, also for a turn that is not shown any more
        this.statsDirty = true;
        this.scheduleFlush();
      }
      // the session was over before its last delivery was ready, or before its reply was read
      if ((unseen || (revision && a.left?.at === at)) && a.status === 'offline' && a.work === w && !a.putAway && this.agents.get(a.id) === a) {
        a.left = d;
        this.markDirty(a);
      }
      if (!show || this.agents.get(a.id) !== a || a.work !== w || w.verifyGen !== gen || a.status === 'offline') return;
      if (w.publishedAt === at && a.delivery?.at !== at) return; // seen in the meantime
      a.delivery = d;
      w.publishedAt = at;
      this.markDirty(a);
      // (v0.3.0) collaboration record: handed in, with files verified on disk
      this.collab.delivered(a, at, d.items?.length ?? 0, w.endLive === true);
    };

    if (a.origin === 'demo') return apply(finish(demoItems(a.project.cwd, this.candidatesOf(w, at))));
    if (!this.verifier) return apply(finish([]));
    const verifier = this.verifier;
    // a delivery made of several pieces: which files are this one's is looked up by itself
    const own = report && w.split ? this.pieceFiles(a, w, piece) : undefined;
    const req = { candidates: this.candidatesOf(w, at), cwd: a.project.cwd, turnStartedAt: w.startAt, turnEndedAt: at };
    if (show) a.pendingDeliveryAt = at;
    // still worth verifying when its turn comes: recorded, or shown and not superseded meanwhile
    const wanted = (): boolean => report || unseen || a.left?.at === at || (show && this.agents.get(a.id) === a && a.work === w && w.verifyGen === gen && a.status !== 'offline');
    const prev = a.verifyChain ?? Promise.resolve();
    const job = prev
      .then(() => {
        if (!wanted()) {
          if (a.pendingDeliveryAt === at && w.verifyGen === gen) a.pendingDeliveryAt = undefined;
          return undefined;
        }
        return req.candidates.length ? verifier(req) : [];
      })
      .catch((err: unknown) => {
        console.warn('[registry] delivery verification failed', err);
        return [] as DeliveryItem[];
      })
      .then((items) => {
        if (items === undefined) return; // superseded before it was verified
        if (a.pendingDeliveryAt === at && w.verifyGen === gen) a.pendingDeliveryAt = undefined;
        if (!own) return apply(finish(items));
        return own().then((handedIn) => apply(finish(items), handedIn));
      });
    a.verifyChain = job;
  }

  /**
   * (v0.1.1) Did `piece` of `w` hand in a file? As for a unit of work: written during it, there now.
   * The candidates are those of this moment (the next piece may write the same file again); the
   * disk is asked when the answer is wanted.
   */
  private pieceFiles(a: AgentState, w: TurnWork, piece: Piece): () => Promise<boolean> {
    const end = piece.endedAt;
    const candidates = end === undefined ? [] : this.candidatesOf(w, end, piece);
    const verifier = this.verifier;
    if (!verifier || end === undefined || !candidates.length) return () => Promise.resolve(false);
    const req = { candidates, cwd: a.project.cwd, turnStartedAt: piece.startAt, turnEndedAt: end };
    return () =>
      verifier(req).then(
        (items) => items.length > 0,
        (err: unknown) => {
          console.warn('[registry] delivery verification failed', err);
          return false;
        }
      );
  }

  /**
   * (v0.1.1) History replay: an earlier piece of a unit of work whose delivery is reported with its
   * last end. The day's count wants it by itself.
   */
  protected countPiece(a: AgentState, w: TurnWork, piece: Piece): void {
    const staff = this.staff;
    const at = piece.endedAt;
    if (!staff || a.origin === 'demo' || at === undefined || at < this.day.start) return;
    this.staffCall(() => {
      if (!staff.wantsTurn(a.id, at)) return;
      a.verifyChain = (a.verifyChain ?? Promise.resolve())
        .then(this.pieceFiles(a, w, piece))
        .then((handedIn) => {
          this.staffCall(() => staff.turnDone({ agentId: a.id, kind: 'main', endedAt: at, ...pieceOutcome(piece), deliveryKind: 'note', handedIn, countOnly: true }));
          this.statsDirty = true;
          this.scheduleFlush();
        });
    });
  }

  /**
   * (WP10) the three candidate sources of a unit of work (§2.4), strongest first, <= 50;
   * (v0.1.1) only those of one `piece` of it when given
   */
  protected candidatesOf(w: TurnWork, at: number, piece?: Piece): DeliveryCandidate[] {
    const from = piece ? Math.min(piece.startAt, piece.recordedAt ?? piece.startAt) : Number.NEGATIVE_INFINITY;
    const to = piece ? at + REGISTRY_TIMING.reorderWindowMs : Number.POSITIVE_INFINITY;
    const inside = (t: number): boolean => t >= from && t <= to;
    const writes: DeliveryCandidate[] = [];
    for (const [path, t] of w.writes) if (inside(t)) writes.push({ path, source: 1, at: t });
    const commands: DeliveryCandidate[] = [];
    for (const [path, t] of w.commandPaths) if (inside(t)) commands.push({ path, source: 2, at: t });
    const text = inside(w.textAt ?? at) ? w.text : piece?.reply;
    const reply = (text ? replyPaths(text) : []).map((path): DeliveryCandidate => ({ path, source: 3, at }));
    return collectCandidates([writes, commands, reply]);
  }

  /** (WP8) latest non-empty thinking / text of the current work -> liveText (one line, <= 240). */
  protected updateLiveText(
    a: AgentState,
    e: Extract<NormalizedEvent, { type: 'assistant.thinking' } | { type: 'assistant.text' }>
  ): void {
    const raw = typeof e.text === 'string' ? e.text : '';
    const text = plainLines(raw).join(' ').replace(/\s+/g, ' ').trim();
    if (!text) return;
    if (e.type === 'assistant.thinking' && /^[.…·\s]+$/.test(text)) return;
    if (ofPreviousTurn(a, e.source, e.at)) return; // older than the current prompt (lagging source)
    if (a.liveText && e.at < a.liveText.at) return;
    a.liveText = { text: clip(text, LIVE_TEXT_MAX), kind: e.type === 'assistant.thinking' ? 'thinking' : 'text', at: e.at };
  }

  /**
   * (WP8) Remember the latest assistant text of the current work (the delivery summary). A text
   * that arrives after its turn already ended (transcript lagging behind the Stop hook) updates
   * the delivery that turn produced.
   */
  protected updateWorkText(a: AgentState, text: string, at: number, source: SourceKind): void {
    const cur = a.work;
    // (v0.3.0) the late reply of the turn a new prompt replaced (STATE-TABLE §5)
    const w = ofPreviousTurn(a, source, at) ? (a.prev && at >= a.prev.work.startAt - REGISTRY_TIMING.reorderWindowMs ? a.prev.work : undefined) : cur;
    if (!w) return;
    if (w.textAt !== undefined && at < w.textAt) return;
    w.text = text;
    w.textAt = at;
    // (WP10) the reply of a turn that already ended (transcript behind the Stop hook): deliver it
    // now, or build that turn's delivery again (summary, full text, files the reply names).
    // (v0.3.0) "already ended" includes a reply stamped a little after the end by another clock
    if (a.kind === 'main' && w.endedAt !== undefined && (w !== cur || (!a.turnOpen && at < w.endedAt + REGISTRY_TIMING.reorderWindowMs))) {
      this.reconsiderEndedWork(a, w);
    }
  }

  /** (WP8) Count a tool call into its unit of work (and the parent's, for a subagent). */
  protected addToolToWork(a: AgentState, name: string, activity: AgentActivity, input: unknown, at: number, work: TurnWork | undefined): void {
    const file = this.dialectOf(a).isEditTool(name) ? editedFile(input) : undefined;
    // (WP10) delivery candidates: the target of a write tool, document paths of a command
    const target = writeToolPath(name, input);
    const command =
      activity === 'running' && input && typeof input === 'object' ? str((input as Record<string, unknown>).command) : undefined;
    const paths = command ? shellCommandPaths(command) : [];
    const remember = (m: Map<string, number>, p: string): void => {
      m.delete(p);
      m.set(p, at);
      if (m.size > WORK_CANDIDATES_MAX) {
        const first = m.keys().next();
        if (!first.done) m.delete(first.value);
      }
    };
    const add = (w: TurnWork | undefined): void => {
      if (!w) return;
      if (target) remember(w.writes, target);
      for (const p of paths) remember(w.commandPaths, p);
      if (activity === 'writing') w.edits++;
      if (activity === 'running') w.commands++;
      if (file) {
        const i = w.files.indexOf(file);
        if (i >= 0) w.files.splice(i, 1);
        w.files.unshift(file);
        if (w.files.length > DELIVERY_FILES_MAX) w.files.length = DELIVERY_FILES_MAX;
      }
    };
    add(work);
    if (a.kind === 'subagent' && a.parentId) {
      const parent = this.agents.get(a.parentId);
      if (parent && parent.turnOpen) add(parent.work);
    }
  }
}

/** (v0.1.1) what the day's count knows a piece of work by */
function pieceOutcome(p: Piece): { startedAt: number; prompted?: boolean; handedInAt?: number } {
  return { startedAt: p.recordedAt ?? p.startAt, ...(p.askedBy ? { prompted: true } : {}), ...(p.handedInAt !== undefined ? { handedInAt: p.handedInAt } : {}) };
}

/**
 * (WP10) Demo agents are not verified (their files do not exist): their deliverables are the
 * candidates themselves, as `demo://` paths the main process refuses to open.
 */
function demoItems(cwd: string, candidates: readonly DeliveryCandidate[]): DeliveryItem[] {
  const seen = new Set<string>();
  const items: DeliveryItem[] = [];
  for (const c of candidates) {
    const name = baseName(c.path);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const path = demoPath(cwd || 'demo', name);
    items.push({ path, name, kind: deliveryKindOf(path) });
  }
  return items.sort((x, y) => KIND_PRIORITY.indexOf(x.kind) - KIND_PRIORITY.indexOf(y.kind)).slice(0, 20);
}
