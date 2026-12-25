/**
 * (v0.1.2) The 同事 page of the panel (docs/tasks/V012.md C4–C5): the search, a row of tools to
 * filter by, then everybody in groups by what they need from the person. Three lines a person;
 * helpers stand under their lead.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import type { AttentionLevel } from '@shared/attention';
import { PROVIDER_LABEL } from '@shared/provider';
import type { AgentSnapshot, Locale } from '@shared/types';
import type { MessageKey } from '../../i18n';
import { agentPhrase } from '../../i18n/agentText';
import { toneOf } from '../../store/selectors';
import { officeActions, officeStore, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { NARROW_QUERY } from '../lib/narrow';
import { buildPeople, effectiveFilter, entryOf, isFolded, toolsSeen, type PeopleGroup, type PersonRow, type ToolFilter } from '../lib/people';
import { AgentAvatar, OriginBadge, ProviderMark, StatusDot } from './common';
import { Icon } from './Icon';

/** the row was asked for: the camera goes there and the card comes up; somebody who left has no place in the park, so their details open */
export function choosePerson(a: AgentSnapshot): void {
  const s = officeActions();
  if (a.status === 'offline') {
    s.showDetail(a.id);
    return;
  }
  s.select(a.id, { focus: true });
  // a narrow window: the panel lies over the park and would hide the person and their card
  if (window.matchMedia(NARROW_QUERY).matches) s.closeSide();
}

export function AgentList(): React.JSX.Element {
  const t = useT();
  const agents = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const locale = useOffice((s) => s.locale);
  const search = useOffice((s) => s.ui.search);
  const picked = useOffice((s) => s.ui.toolFilter);
  const folded = useOffice((s) => s.ui.collapsedGroups);
  const selectedId = useOffice((s) => s.selectedId);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const all = useMemo(() => order.map((id) => agents[id]).filter((a): a is AgentSnapshot => !!a), [agents, order]);
  const tools = useMemo(() => toolsSeen(all), [all]);
  const filter = effectiveFilter(picked, all);
  const groups = useMemo(() => buildPeople(agents, order, { query: search, filter, locale }), [agents, order, search, filter, locale]);

  // a search never leaves the person in doubt: a single match is chosen, and a choice the search
  // hides is named above the results
  const shownIds = useMemo(() => groups.flatMap((g) => g.rows.flatMap((r) => [r.agent.id, ...r.helpers.map((h) => h.id)])), [groups]);
  const leads = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const onlyMatch = search.trim() && leads.length === 1 ? leads[0]!.agent : undefined;
  // (by id: the rows are new ones with every word from a session)
  const onlyId = onlyMatch && onlyMatch.status !== 'offline' ? onlyMatch.id : undefined;
  useEffect(() => {
    if (onlyId && onlyId !== officeStore.getState().selectedId) officeActions().select(onlyId);
  }, [onlyId]);
  const hiddenSelected = search.trim() && selectedId && !shownIds.includes(selectedId) ? agents[selectedId] : undefined;

  // keep the chosen row in view (the choice may come from the park, a note or the tray)
  useEffect(() => {
    if (!selectedId) return;
    const raf = requestAnimationFrame(() => {
      const box = scrollRef.current;
      const row = box?.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(selectedId)}"]`);
      if (!box || !row) return;
      const b = box.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const stickyHead = 30; // group heads stick to the top
      if (r.top < b.top + stickyHead) box.scrollTop += r.top - b.top - stickyHead;
      else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 4;
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedId]);

  const filters: { value: ToolFilter; label: string }[] = [{ value: 'all', label: t('people.all') }, ...tools.map((p) => ({ value: p, label: PROVIDER_LABEL[p] }))];

  return (
    <div className="ao-people" data-testid="agent-list">
      <div className="ao-people-head">
        <div className="ao-search">
          <Icon name="search" size={14} />
          <input
            ref={inputRef}
            id="ao-agent-search"
            type="search"
            value={search}
            placeholder={t('list.search')}
            aria-label={t('list.search')}
            onChange={(e) => officeActions().setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                if (search) officeActions().setSearch('');
                else inputRef.current?.blur();
              }
            }}
          />
          {search ? (
            <button type="button" className="ao-search-clear" onClick={() => officeActions().setSearch('')} aria-label={t('list.clearSearch')}>
              <Icon name="close" size={10} />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
        {/* one tool only: nothing to choose between */}
        {tools.length > 1 ? (
          <div className="ao-chips" role="radiogroup" aria-label={t('people.filter')} data-testid="tool-filter">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                role="radio"
                aria-checked={f.value === filter}
                className={`ao-chip${f.value === filter ? ' is-active' : ''}`}
                onClick={() => officeActions().setToolFilter(f.value)}
                data-tool={f.value}
              >
                {f.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {hiddenSelected ? (
        <div className="ao-list-hidden-sel" data-testid="list-hidden-selection" role="status">
          <Icon name="info" size={14} />
          <span>{t('list.hiddenSelection', { name: hiddenSelected.displayName })}</span>
          <button type="button" className="ao-link-btn" onClick={() => officeActions().setSearch('')}>
            {t('list.clearSearch')}
          </button>
        </div>
      ) : null}
      <div className="ao-people-scroll" ref={scrollRef}>
        {groups.length === 0 ? (
          <div className="ao-list-empty">{search ? t('list.noMatch', { query: search }) : t('list.empty')}</div>
        ) : (
          groups.map((g) => <Group key={g.level} group={g} folded={isFolded(g.level, folded)} selectedId={selectedId} locale={locale} />)
        )}
        <button type="button" className="ao-people-team" onClick={() => officeActions().openPanel({ kind: 'team' })} title={t('top.teamHint')} data-testid="open-team">
          <Icon name="team" size={14} />
          {t('people.team')}
          <Icon name="chevronRight" size={12} />
        </button>
      </div>
    </div>
  );
}

function groupTitle(level: AttentionLevel): MessageKey {
  return `people.group.${level}` as MessageKey;
}

function Group({ group, folded, selectedId, locale }: { group: PeopleGroup; folded: boolean; selectedId: string | null; locale: Locale }): React.JSX.Element {
  const t = useT();
  const title = t(groupTitle(group.level));
  return (
    <section className={`ao-pgroup st-${group.level}`} data-level={group.level}>
      <button
        type="button"
        className="ao-pgroup-head"
        aria-expanded={!folded}
        onClick={() => officeActions().toggleGroup(group.level, folded)}
        aria-label={t('list.toggleGroup', { name: title })}
      >
        <span className={`ao-dot st-${group.level}`} aria-hidden="true" />
        <span className="ao-pgroup-name">{title}</span>
        <span className="ao-pgroup-count" data-testid={`group-count-${group.level}`}>
          {group.rows.length}
        </span>
        <Icon name={folded ? 'chevronRight' : 'chevronDown'} size={12} className="ao-pgroup-chevron" />
      </button>
      {folded ? null : (
        <ul className="ao-persons" aria-label={title}>
          {group.rows.map((r) => (
            <Person key={r.agent.id} row={r} selectedId={selectedId} locale={locale} />
          ))}
        </ul>
      )}
    </section>
  );
}

const Person = memo(function Person({ row, selectedId, locale }: { row: PersonRow; selectedId: string | null; locale: Locale }): React.JSX.Element {
  const t = useT();
  const a = row.agent;
  const entry = entryOf(a);
  // the title of what they are on; a session without one is known by its project
  const title = a.title ?? a.project.name;
  // a helper who needs the person speaks for the lead
  const state = row.urgentChild ? t('people.helperSays', { name: row.urgentChild.displayName, phrase: agentPhrase(row.urgentChild, locale) }) : agentPhrase(a, locale);
  const selected = a.id === selectedId;
  return (
    <li className="ao-person-item">
      <div
        role="button"
        aria-pressed={selected}
        className={`ao-person st-${row.level}${selected ? ' is-selected' : ''}`}
        data-agent-id={a.id}
        tabIndex={0}
        onClick={() => choosePerson(a)}
        onDoubleClick={() => (a.status === 'offline' ? undefined : officeActions().setFollow(a.id))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            choosePerson(a);
          }
        }}
      >
        <AgentAvatar agent={a} size={36} status={row.level} />
        <div className="ao-person-main">
          <div className="ao-person-top">
            <span className="ao-person-name">{a.displayName}</span>
            {a.kind === 'subagent' ? <span className="ao-badge origin-intern">{t('kind.subagent')}</span> : <ProviderMark sessionId={a.sessionId} />}
            {entry ? (
              <span className="ao-person-entry" data-testid="person-entry">
                {t(`source.${entry}` as MessageKey, { raw: a.entrypoint ?? '' })}
              </span>
            ) : null}
            <OriginBadge origin={a.origin} />
          </div>
          <div className="ao-person-title" title={title}>
            {title}
          </div>
          <div className="ao-person-state">
            <StatusDot status={row.level} pulse={row.level === 'waiting'} />
            <span title={state}>{state}</span>
          </div>
        </div>
      </div>
      {row.helpers.length > 0 ? (
        <ul className="ao-helpers">
          {row.helpers.map((h) => (
            <li key={h.id}>
              <button type="button" className={`ao-helper${h.id === selectedId ? ' is-selected' : ''}`} data-agent-id={h.id} onClick={() => choosePerson(h)}>
                <AgentAvatar agent={h} size={20} status={toneOf(h)} />
                <span className="ao-helper-name">{h.displayName}</span>
                <span className="ao-helper-phrase">{agentPhrase(h, locale)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
});
