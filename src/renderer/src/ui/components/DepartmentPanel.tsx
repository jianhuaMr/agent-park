/**
 * (WP12) Department settings: its name (empty = the folder name) and theme (auto or one of six).
 * Saved through `departments:edit`. The park has no rooms, so there is no spot to choose.
 */
import { useState } from 'react';
import { DEPARTMENT_THEMES, type DepartmentInfo, type DepartmentTheme } from '@shared/staff';
import type { DepartmentPatch } from '@shared/ipc';
import type { MessageKey } from '../../i18n';
import { departmentById, staffInDepartment } from '../../store/staff';
import { officeActions, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { localizeError } from '../lib/errors';
import { THEME_COLOR, THEME_ICON } from '../lib/themes';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { StaffReadOnlyNote, useStaffReadOnly } from './TeamPanel';

/** The patch for the fields that changed */
export function departmentPatch(
  d: Pick<DepartmentInfo, 'name' | 'folderName' | 'theme' | 'themeSource'>,
  draft: { name: string; theme: DepartmentTheme | 'auto' }
): DepartmentPatch {
  const patch: DepartmentPatch = {};
  const name = draft.name.trim();
  const current = d.name === d.folderName ? '' : d.name;
  if (name !== current) patch.name = name === '' || name === d.folderName ? null : name;
  const theme = d.themeSource === 'auto' ? 'auto' : d.theme;
  if (draft.theme !== theme) patch.theme = draft.theme;
  return patch;
}

export function DepartmentPanel({ departmentId, level }: { departmentId: string; level: 1 | 2 }): React.JSX.Element {
  const t = useT();
  const dir = useOffice((s) => s.staff);
  const d = departmentById(dir, departmentId);
  const close = (): void => officeActions().closePanel();
  if (!d) {
    return (
      <Modal title={t('team.settings')} onClose={close} width={420} level={level} testId="department">
        <p className="ao-hint">{t('dept.unknown')}</p>
      </Modal>
    );
  }
  return <DepartmentForm key={d.id} d={d} level={level} />;
}

function DepartmentForm({ d, level }: { d: DepartmentInfo; level: 1 | 2 }): React.JSX.Element {
  const t = useT();
  const locale = useOffice((s) => s.locale);
  const dir = useOffice((s) => s.staff);
  const [name, setName] = useState(d.name === d.folderName ? '' : d.name);
  const [theme, setTheme] = useState<DepartmentTheme | 'auto'>(d.themeSource === 'auto' ? 'auto' : d.theme);
  const [busy, setBusy] = useState(false);
  const readOnly = useStaffReadOnly();
  const close = (): void => officeActions().closePanel();
  const people = staffInDepartment(dir, d.id).filter((s) => s.kind === 'staff').length;
  const patch = departmentPatch(d, { name, theme });
  const dirty = Object.keys(patch).length > 0;

  const fail = (err: unknown): void => officeActions().pushToast({ level: 'error', text: localizeError(err, locale) });

  const save = async (): Promise<void> => {
    if (!dirty) {
      close();
      return;
    }
    setBusy(true);
    try {
      const next = await window.office.editDepartment(d.id, patch);
      officeActions().setStaff(next);
      officeActions().pushToast({ level: 'success', text: t('dept.saved') });
      close();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t('dept.title', { name: d.name })}
      subtitle={t('dept.people', { n: people })}
      icon={THEME_ICON[d.theme]}
      onClose={close}
      width={560}
      level={level}
      className="ao-dept"
      testId="department"
      footer={
        <>
          <span className="ao-spacer" />
          <button type="button" className="ao-btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="ao-btn primary" disabled={busy || readOnly} onClick={() => void save()} data-testid="dept-save">
            {t('dept.save')}
          </button>
        </>
      }
    >
      <StaffReadOnlyNote />
      {/* read-only: every field and spot is disabled at once */}
      <fieldset className="ao-fieldset" disabled={readOnly}>
      <div className="ao-dept-form">
        <label className="ao-field">
          <span className="ao-label">{t('dept.name')}</span>
          <input
            className="ao-input"
            value={name}
            maxLength={40}
            placeholder={d.temporary ? t('dept.namePlaceholderTemp', { name: d.folderName }) : t('dept.namePlaceholder', { folder: d.folderName })}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save();
            }}
            data-testid="dept-name"
          />
          {d.temporary ? (
            // the temporary group is not one folder: say where its conversations come from, no path
            <span className="ao-field-hint" data-testid="dept-sources">
              {t('dept.tempSources')}
            </span>
          ) : (
            <span className="ao-field-hint ao-mono-small" title={d.cwd}>
              {d.cwd}
            </span>
          )}
        </label>

        <div className="ao-field">
          <span className="ao-label">{t('dept.theme')}</span>
          <div className="ao-dept-themes" role="radiogroup" aria-label={t('dept.theme')}>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'auto'}
              className={`ao-dept-theme${theme === 'auto' ? ' is-on' : ''}`}
              onClick={() => setTheme('auto')}
              data-testid="dept-theme-auto"
            >
              <Icon name="sparkle" size={14} />
              {d.themeSource === 'auto' ? t('dept.themeAutoNow', { theme: t(`theme.${d.theme}` as MessageKey) }) : t('dept.themeAuto')}
            </button>
            {DEPARTMENT_THEMES.map((th) => (
              <button
                key={th}
                type="button"
                role="radio"
                aria-checked={theme === th}
                className={`ao-dept-theme${theme === th ? ' is-on' : ''}`}
                onClick={() => setTheme(th)}
                data-testid={`dept-theme-${th}`}
              >
                <span style={{ color: THEME_COLOR[th] }}>
                  <Icon name={THEME_ICON[th]} size={14} />
                </span>
                {t(`theme.${th}` as MessageKey)}
              </button>
            ))}
          </div>
        </div>

      </div>
      </fieldset>
    </Modal>
  );
}
