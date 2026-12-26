/**
 * Renderer store (zustand). State + actions; pure transitions live in ./reducers.ts.
 * `createOfficeStore()` builds an isolated store (tests); `officeStore` is the app singleton.
 */
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { collabView, type CollabState, type CollabView } from '@shared/collab';
import type { InitialState } from '@shared/ipc';
import type { StaffDirectory, StaffInfo } from '@shared/staff';
import { defaultSettings } from '@shared/settings';
import type {
  AgentId,
  AgentsUpdate,
  ClaudeEnvInfo,
  FeedItem,
  HooksAction,
  Locale,
  Settings
} from '@shared/types';
import { navigatorLocale, resolveLocale } from '../i18n';
import type { DeliveryView } from './delivery';
import { PHOTO_OFF, photoStep, photoWithoutPark, type PhotoState, type PhotoStep } from './photo';
import { applyAgentsUpdate, initialAgentsSlice, pushFeed, reconcileSelection, type AgentsSlice, type SelectionState } from './reducers';
import { addToast, MORE_ID } from './toasts';
import type { Provider } from '@shared/provider';

/** (v0.3.0) 'me': Settings → 我 (ui/components/MeSettings.tsx) */
export type SettingsTab = 'general' | 'me' | 'office' | 'claude' | 'hooks' | 'widget' | 'about';
export const SETTINGS_TABS: readonly SettingsTab[] = ['general', 'me', 'office', 'claude', 'hooks', 'widget', 'about'];

export type Dialog = { kind: 'settings'; tab: SettingsTab } | null;

/**
 * (WP10/WP12) Stacked panels over the office: the team view, a profile, the wardrobe, a
 * department's settings and the delivery card. The top one is shown above the others; Esc /
 * close pops it (team → profile → delivery card → back to the profile → back to the team).
 */
export type Panel =
  | { kind: 'team' }
  | { kind: 'profile'; staffId: string }
  | { kind: 'wardrobe'; staffId: string }
  | { kind: 'department'; departmentId: string }
  | { kind: 'delivery'; view: DeliveryView };

/** (WP9) 'maybe': a guessed wait (feed `params.certain === 0`), grey, never 需要你处理 */
export type ToastLevel = 'info' | 'success' | 'warning' | 'maybe' | 'error';

export interface Toast {
  id: string;
  level: ToastLevel;
  at: number;
  /** live feed item (localized at render time) */
  feed?: FeedItem;
  /** already-localized text for app-generated toasts */
  text?: string;
  agentId?: AgentId;
  /** (v0.1.2) the folded line "又有 N 件完成": this many finished turns besides the ones shown */
  more?: number;
}

/** Feed kinds that pop an in-app toast while the window is focused. */
/**
 * (WP9) How a feed item is drawn (toast, ticker): its level, except that a guessed wait
 * (`params.certain === 0`, TRUST.md §2.4) gets the grey 'maybe' look instead of 'warning'.
 */
export function feedLook(item: Pick<FeedItem, 'kind' | 'level' | 'params'>): ToastLevel {
  if (item.kind === 'waiting') {
    const c = item.params?.certain;
    return c === 0 || c === '0' ? 'maybe' : 'warning';
  }
  if (item.kind === 'error') return 'error';
  if (item.kind === 'finished') return 'success';
  return item.level;
}

export const TOAST_KINDS: ReadonlySet<FeedItem['kind']> = new Set(['waiting', 'error', 'finished']);

export const PANEL_MIN = 320;
export const PANEL_MAX = 520;
export const PANEL_DEFAULT = 360;

/** (v0.1.2) the card is up: somebody is chosen, and the panel is not showing that same person */
export function cardShown(s: Pick<OfficeState, 'selectedId'> & { ui: Pick<UiState, 'card' | 'side'> }): boolean {
  return !!s.selectedId && s.ui.card && !(s.ui.side.open && s.ui.side.detailId === s.selectedId);
}

/** (v0.1.2) the two pages of the floating panel */
export type SideTab = 'people' | 'feed';

/** (v0.1.2) the panel floating at the right edge of the canvas; closed until asked for */
export interface SideState {
  open: boolean;
  tab: SideTab;
  /** pinned: a click on the canvas does not put it away */
  pinned: boolean;
  /** the person whose details it shows instead of its pages */
  detailId: AgentId | null;
}

export interface UiState {
  side: SideState;
  panelWidth: number;
  /** (v0.1.2) the card next to the chosen person is up (put away by Esc, kept away while the panel shows that person) */
  card: boolean;
  /** (v0.1.2) 同事: only the people of this tool */
  toolFilter: 'all' | Provider;
  dialog: Dialog;
  hooksPreviewOpen: boolean;
  /** (v0.3.0) what the open hooks preview is for ('install' unless opened for a repair) */
  hooksPreviewAction: HooksAction;
  /** onboarding forced open (URL param / "show again") regardless of settings.onboardingDone */
  onboardingOpen: boolean;
  search: string;
  /** groups of the 同事 page folded (true) or opened (false) by hand; unset: as they come */
  collapsedGroups: Record<string, boolean>;
  /** (WP10/WP12) stacked panels, bottom first */
  panels: Panel[];
  /** (v0.1.1) the park is on the canvas (not the pixel office, not an error) */
  parkDrawn: boolean;
  /** (v0.1.1) the group photo (./photo.ts); never written to disk */
  photo: PhotoState;
  /** (v0.1.2) a photo from the line between the flags, looked at again */
  keptPhoto: { blob: Blob; at: number } | null;
}

/** One-shot camera commands for the office canvas (consumed by nonce). */
export interface ViewCommand {
  kind: 'focus' | 'reset' | 'in' | 'out';
  id?: AgentId;
  nonce: number;
}

export interface OfficeState extends Omit<AgentsSlice, 'collab'>, SelectionState {
  ready: boolean;
  loadError: string | null;
  appVersion: string;
  settings: Settings;
  /** locale used when settings.locale === 'auto' */
  systemLocale: Locale;
  /** resolved UI locale */
  locale: Locale;
  env: ClaudeEnvInfo | null;
  envLoading: boolean;
  feed: FeedItem[];
  toasts: Toast[];
  ui: UiState;
  viewCommand: ViewCommand | null;
  /** (WP12) the staff directory (`InitialState.staff` / `staff:update`); null until known */
  staff: StaffDirectory | null;
  /**
   * (v0.3.0) the collaboration record as the core last sent it (`AgentsUpdate.collab`, docs/COLLAB.md);
   * null until known. Read it only through `collabView` (`collabOf` below).
   */
  collab: CollabState | null;
}

/** (v0.3.0) the record as held (for change detection and the beat feed, which reads it through `collabView`) */
export const collabRecord = (s: Pick<OfficeState, 'collab'>): CollabState | null => s.collab;

/** (v0.3.0) what the windows show of the collaboration record at `now`: the one selector, `collabView` */
export function collabOf(s: Pick<OfficeState, 'collab'>, now: number): CollabView {
  return collabView(s.collab ?? undefined, now);
}

export interface OfficeActions {
  init(s: InitialState): void;
  setLoadError(message: string | null): void;
  applyUpdate(u: AgentsUpdate): void;
  setSettings(s: Settings): void;
  setEnv(e: ClaudeEnvInfo): void;
  setEnvLoading(loading: boolean): void;
  /** add a live feed item; `toast` pops an in-app toast for waiting/error/finished */
  addFeed(item: FeedItem, toast?: boolean): void;
  pushToast(t: Omit<Toast, 'id' | 'at'> & { id?: string }): void;
  dismissToast(id: string): void;
  select(id: AgentId | null, opts?: { focus?: boolean }): void;
  setFollow(id: AgentId | null): void;
  /** follow the selected agent, or stop following */
  toggleFollow(): void;
  requestView(kind: ViewCommand['kind'], id?: AgentId): void;
  openDialog(d: Exclude<Dialog, null>): void;
  closeDialog(): void;
  /** (v0.3.0) `action`: what the preview is for (default 'install') */
  setHooksPreviewOpen(open: boolean, action?: HooksAction): void;
  setOnboardingOpen(open: boolean): void;
  setSearch(q: string): void;
  /** `folded`: how the group is shown right now */
  toggleGroup(key: string, folded?: boolean): void;
  setToolFilter(filter: 'all' | Provider): void;
  setPanelWidth(width: number): void;
  /** (v0.1.2) the panel on that page; asked for again while it shows that page, it closes */
  toggleSide(tab: SideTab): void;
  openSide(tab: SideTab): void;
  closeSide(): void;
  setSidePinned(pinned: boolean): void;
  /** (v0.1.2) the panel on one person's details (they are chosen, the card gives way) */
  showDetail(id: AgentId): void;
  /** back from the details to the page they were opened from */
  closeDetail(): void;
  hideCard(): void;
  /** (v0.1.2) a click on the canvas that chose nobody: an unpinned panel is put away */
  canvasTap(): void;
  /** (v0.1.1) told by the canvas */
  setParkDrawn(drawn: boolean): void;
  /** (v0.1.1) one step of the group photo */
  photo(step: PhotoStep): void;
  /** (v0.1.2) null: put away */
  showKeptPhoto(photo: UiState['keptPhoto']): void;
  /** (WP12) */
  setStaff(dir: StaffDirectory): void;
  /** (WP12) an edit's answer, merged at once (the `staff:update` push is throttled and comes later) */
  mergeStaffInfo(info: StaffInfo): void;
  /** (WP10/WP12) push a panel (the same kind on top is replaced, the same panel is not stacked twice) */
  openPanel(p: Panel): void;
  /** pop the top panel */
  closePanel(): void;
  closePanels(): void;
}

export type OfficeStore = OfficeState & OfficeActions;

const UI_STORAGE_KEY = 'agent-park.ui.v1';

interface PersistedUi {
  sidePinned?: boolean;
  sideTab?: SideTab;
  panelWidth?: number;
  collapsedGroups?: Record<string, boolean>;
}

function readPersistedUi(): PersistedUi {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(UI_STORAGE_KEY) : null;
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === 'object' ? (v as PersistedUi) : {};
  } catch {
    return {};
  }
}

function writePersistedUi(ui: UiState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const data: PersistedUi = {
      sidePinned: ui.side.pinned,
      sideTab: ui.side.tab,
      panelWidth: ui.panelWidth,
      collapsedGroups: ui.collapsedGroups
    };
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable: ignore */
  }
}

export function clampPanelWidth(w: number): number {
  return Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, Number.isFinite(w) ? w : PANEL_DEFAULT)));
}

export function initialUi(persist = true): UiState {
  const p = persist ? readPersistedUi() : {};
  return {
    // a pinned panel is where it was left; an unpinned one starts closed
    side: { open: p.sidePinned === true, tab: p.sideTab === 'feed' ? 'feed' : 'people', pinned: p.sidePinned === true, detailId: null },
    panelWidth: clampPanelWidth(typeof p.panelWidth === 'number' ? p.panelWidth : PANEL_DEFAULT),
    card: false,
    toolFilter: 'all',
    dialog: null,
    hooksPreviewOpen: false,
    hooksPreviewAction: 'install',
    onboardingOpen: false,
    search: '',
    collapsedGroups: p.collapsedGroups && typeof p.collapsedGroups === 'object' ? { ...p.collapsedGroups } : {},
    panels: [],
    parkDrawn: false,
    photo: PHOTO_OFF,
    keptPhoto: null
  };
}

let toastCounter = 0;

const foldDone = (more: number, at: number): Toast => ({ id: MORE_ID, level: 'success', at, more });

export function createOfficeStore(opts: { persistUi?: boolean; now?: () => number } = {}): StoreApi<OfficeStore> {
  const persist = opts.persistUi ?? true;
  const now = opts.now ?? Date.now;
  const systemLocale = navigatorLocale();
  const settings = defaultSettings();

  return createStore<OfficeStore>()((set, get) => {
    const setUi = (patch: Partial<UiState>, save = false): void => {
      const ui = { ...get().ui, ...patch };
      set({ ui });
      if (save && persist) writePersistedUi(ui);
    };

    return {
      ...initialAgentsSlice(),
      selectedId: null,
      followId: null,
      ready: false,
      loadError: null,
      appVersion: '',
      settings,
      systemLocale,
      locale: resolveLocale(settings.locale, systemLocale),
      env: null,
      envLoading: false,
      feed: [],
      toasts: [],
      ui: initialUi(persist),
      viewCommand: null,
      staff: null,
      collab: null,

      init(s) {
        const sys = s.settings.locale === 'auto' ? s.locale : get().systemLocale;
        const slice = applyAgentsUpdate(initialAgentsSlice(), s.agents);
        const sel = reconcileSelection({ selectedId: get().selectedId, followId: get().followId }, slice.agents);
        set({
          ...slice,
          ...sel,
          ready: true,
          loadError: null,
          appVersion: s.appVersion,
          staff: s.staff ?? get().staff,
          collab: s.agents.collab ?? get().collab,
          settings: s.settings,
          systemLocale: sys,
          locale: resolveLocale(s.settings.locale, sys)
        });
      },
      setLoadError(message) {
        set({ loadError: message });
      },
      applyUpdate(u) {
        const st = get();
        // (v0.3.0) the collaboration record travels along; it is read only through collabView
        const prevSlice: AgentsSlice = { agents: st.agents, order: st.order, stats: st.stats, seq: st.seq, ...(st.collab ? { collab: st.collab } : {}) };
        const next = applyAgentsUpdate(prevSlice, u);
        if (next === prevSlice) return; // stale
        const sel = reconcileSelection({ selectedId: st.selectedId, followId: st.followId }, next.agents);
        // (v0.3.0) the record comes whole, and only when it changed
        set({ ...next, ...sel, ...(u.collab ? { collab: u.collab } : {}) });
        // the person whose details are open is gone: back to the page
        const d = st.ui.side.detailId;
        if (d && !(d in next.agents)) setUi({ side: { ...get().ui.side, detailId: null } });
      },
      setSettings(s) {
        set({ settings: s, locale: resolveLocale(s.locale, get().systemLocale) });
      },
      setEnv(e) {
        set({ env: e, envLoading: false });
      },
      setEnvLoading(loading) {
        set({ envLoading: loading });
      },
      addFeed(item, toast = false) {
        const feed = pushFeed(get().feed, item);
        const level = feedLook(item);
        // (v0.1.6) a guessed wait calls nobody: it is in the list, and pops up once it is certain
        if (toast && TOAST_KINDS.has(item.kind) && level !== 'maybe') {
          const t: Toast = { id: `feed:${item.id}`, level, at: now(), feed: item, agentId: item.agentId };
          set({ feed, toasts: addToast(get().toasts, t, foldDone) });
        } else {
          set({ feed });
        }
      },
      pushToast(t) {
        const toast: Toast = { ...t, id: t.id ?? `toast:${++toastCounter}`, at: now() };
        set({ toasts: addToast(get().toasts, toast, foldDone) });
      },
      dismissToast(id) {
        set({ toasts: get().toasts.filter((x) => x.id !== id) });
      },
      select(id, o) {
        const st = get();
        const selectedId = id && id in st.agents ? id : null;
        // following someone else stops when the selection moves away
        const followId = st.followId && st.followId !== selectedId ? null : st.followId;
        set({
          selectedId,
          followId,
          viewCommand: o?.focus && selectedId ? { kind: 'focus', id: selectedId, nonce: (st.viewCommand?.nonce ?? 0) + 1 } : st.viewCommand
        });
        // (v0.1.2) the card comes with the choice and goes with it
        if (get().ui.card !== !!selectedId) setUi({ card: !!selectedId });
        if (selectedId) get().photo({ type: 'elsewhere' });
      },
      setFollow(id) {
        const st = get();
        if (id && !(id in st.agents)) return;
        set(id ? { followId: id, selectedId: id } : { followId: null });
        if (id) get().photo({ type: 'elsewhere' });
      },
      toggleFollow() {
        const st = get();
        if (st.followId) set({ followId: null });
        else if (st.selectedId) set({ followId: st.selectedId });
      },
      requestView(kind, id) {
        const nonce = (get().viewCommand?.nonce ?? 0) + 1;
        set({ viewCommand: { kind, id, nonce }, ...(kind === 'reset' ? { followId: null } : {}) });
      },
      openDialog(d) {
        setUi({ dialog: d });
      },
      closeDialog() {
        setUi({ dialog: null, hooksPreviewOpen: false });
      },
      setHooksPreviewOpen(open, action = 'install') {
        setUi(open ? { hooksPreviewOpen: true, hooksPreviewAction: action } : { hooksPreviewOpen: false });
      },
      setOnboardingOpen(open) {
        setUi({ onboardingOpen: open });
      },
      setSearch(q) {
        setUi({ search: q });
      },
      toggleGroup(key, folded) {
        const cur = get().ui.collapsedGroups;
        setUi({ collapsedGroups: { ...cur, [key]: !(folded ?? cur[key] === true) } }, true);
      },
      setToolFilter(filter) {
        setUi({ toolFilter: filter });
      },
      setPanelWidth(width) {
        setUi({ panelWidth: clampPanelWidth(width) }, true);
      },
      toggleSide(tab) {
        const side = get().ui.side;
        if (side.open && side.tab === tab && !side.detailId) get().closeSide();
        else get().openSide(tab);
      },
      openSide(tab) {
        setUi({ side: { ...get().ui.side, open: true, tab, detailId: null } }, true);
      },
      closeSide() {
        const side = get().ui.side;
        if (side.open || side.detailId) setUi({ side: { ...side, open: false, detailId: null } });
      },
      setSidePinned(pinned) {
        setUi({ side: { ...get().ui.side, pinned } }, true);
      },
      showDetail(id) {
        if (!(id in get().agents)) return;
        if (get().selectedId !== id) get().select(id);
        setUi({ side: { ...get().ui.side, open: true, detailId: id } });
      },
      closeDetail() {
        setUi({ side: { ...get().ui.side, detailId: null } });
      },
      hideCard() {
        if (get().ui.card) setUi({ card: false });
      },
      canvasTap() {
        const { selectedId, ui } = get();
        if (!selectedId && ui.side.open && !ui.side.pinned) get().closeSide();
      },
      setParkDrawn(drawn) {
        const { parkDrawn, photo } = get().ui;
        if (parkDrawn !== drawn) setUi({ parkDrawn: drawn, photo: drawn ? photo : photoWithoutPark(photo) });
      },
      photo(step) {
        const { photo: cur, parkDrawn } = get().ui;
        const photo = photoStep(cur, step, parkDrawn);
        if (photo === cur) return;
        // the photo is of everybody: nobody is chosen or followed, and no unpinned panel covers the tree
        if (step.type === 'open') set({ selectedId: null, followId: null });
        const side = get().ui.side;
        setUi({ photo, ...(step.type === 'open' ? { card: false, ...(side.pinned ? {} : { side: { ...side, open: false, detailId: null } }) } : {}) });
      },
      showKeptPhoto(keptPhoto) {
        setUi({ keptPhoto });
      },
      setStaff(dir) {
        set({ staff: dir });
      },
      mergeStaffInfo(info) {
        const dir = get().staff;
        if (!dir || !dir.staff.some((x) => x.id === info.id)) return;
        set({ staff: { ...dir, staff: dir.staff.map((x) => (x.id === info.id ? info : x)) } });
      },
      openPanel(p) {
        const panels = get().ui.panels;
        const top = panels[panels.length - 1];
        const same = (a: Panel, b: Panel): boolean => JSON.stringify(a) === JSON.stringify(b);
        const existing = panels.findIndex((x) => same(x, p));
        // reopening a panel that is already in the stack goes back to it
        if (existing >= 0) setUi({ panels: panels.slice(0, existing + 1) });
        else if (top && top.kind === p.kind) setUi({ panels: [...panels.slice(0, -1), p] });
        else setUi({ panels: [...panels, p] });
      },
      closePanel() {
        setUi({ panels: get().ui.panels.slice(0, -1) });
      },
      closePanels() {
        setUi({ panels: [] });
      }
    };
  });
}

/** App-wide singleton store. */
export const officeStore = createOfficeStore();

/** (v0.1.2) the store of the page a component stands on: the app's, unless the page brings its own (the board) */
export const StoreContext = createContext<StoreApi<OfficeStore>>(officeStore);

export function useOfficeStore(): StoreApi<OfficeStore> {
  return useContext(StoreContext);
}

export function useOffice<T>(selector: (s: OfficeStore) => T): T {
  return useStore(useOfficeStore(), selector);
}

/** the main window's store; a component that the board shows too asks `useOfficeStore` */
export const officeActions = (): OfficeStore => officeStore.getState();
