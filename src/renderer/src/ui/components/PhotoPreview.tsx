/** The finished card of the group photo: save it, take another one, done. `KeptPhoto`: one from the line, looked at again. */
import { useEffect, useState, type ReactNode } from 'react';
import { officeActions, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { Icon } from './Icon';
import { Modal } from './Modal';
import '../photo.css';

type Saving = 'idle' | 'saving' | 'saved' | 'failed';

export function PhotoPreview(): React.JSX.Element | null {
  const photo = useOffice((s) => s.ui.photo);
  return photo.mode === 'shown' ? <Preview blob={photo.blob} name={photo.name} /> : null;
}

/** the window it is shown in, and nothing of what it does */
export function PhotoWindow({ url, footer, onClose }: { url: string | null; footer: ReactNode; onClose: () => void }): React.JSX.Element {
  const t = useT();
  return (
    <Modal title={t('photo.open')} icon="camera" width={760} className="ao-photo-modal" onClose={onClose} testId="photo-preview" footer={footer}>
      {/* async: four million pixels are unpacked beside the pictures on the screen, not in the middle of one: the park behind it may still be turning */}
      <div className="ao-photo-frame">{url ? <img src={url} alt={t('photo.alt')} draggable={false} decoding="async" /> : null}</div>
    </Modal>
  );
}

/** (v0.1.2) a photo the island kept: the same window, without "another one"; Esc closes it and nothing behind it */
export function KeptPhoto({ blob, name, onClose }: { blob: Blob; name: string; onClose: () => void }): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return <Preview blob={blob} name={name} onClose={onClose} />;
}

function Preview({ blob, name, onClose }: { blob: Blob; name: string; onClose?: () => void }): React.JSX.Element {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState<Saving>('idle');
  const save = window.office.savePhoto;

  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  const onSave = async (): Promise<void> => {
    if (!save || saving === 'saving') return;
    setSaving('saving');
    try {
      const r = await save(new Uint8Array(await blob.arrayBuffer()), name);
      setSaving(r === 'saved' ? 'saved' : 'idle');
    } catch {
      setSaving('failed');
    }
  };
  const step = (type: 'retake' | 'close') => (): void => officeActions().photo({ type });
  const close = onClose ?? step('close');

  return (
    <PhotoWindow
      url={url}
      onClose={close}
      footer={
        <>
          {onClose ? null : (
            <button type="button" className="ao-btn" onClick={step('retake')} data-testid="photo-again">
              {t('photo.again')}
            </button>
          )}
          <span className="ao-photo-note" role="status" data-testid="photo-note">
            {saving === 'failed' ? <span className="is-failed">{t('photo.saveFailed')}</span> : null}
            {saving === 'saved' ? (
              <span className="is-saved">
                <Icon name="check" size={14} />
                {t('photo.saved')}
              </span>
            ) : null}
          </span>
          <button type="button" className="ao-btn" onClick={close} data-testid="photo-done">
            {t('photo.done')}
          </button>
          {save ? (
            <button type="button" className="ao-btn primary" data-autofocus aria-disabled={saving === 'saving'} onClick={() => void onSave()} data-testid="photo-save">
              {saving === 'saving' ? t('photo.saving') : t('photo.save')}
            </button>
          ) : null}
        </>
      }
    />
  );
}
