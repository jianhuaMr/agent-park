/** The forms of the desktop widget as small drawings to choose from (settings). */
import { WIDGET_FORMS } from '@shared/widgetForms';
import type { WidgetForm } from '@shared/types';
import { useT } from '../hooks';

const INK = '#3b332c';

function Body({ x, y, hair, shirt, k = 1, up = false }: { x: number; y: number; hair: string; shirt: string; k?: number; up?: boolean }): React.JSX.Element {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`} stroke={INK} strokeWidth={1.3 / k} strokeLinejoin="round" strokeLinecap="round">
      <path d="M-3 0v-6M3 0v-6" strokeWidth={3 / k} />
      <path d="M-6 -5q0-11 6-11t6 11z" fill={shirt} />
      {up ? <path d="M-5 -12l-6-9" strokeWidth={2.2 / k} /> : null}
      <rect x="-1" y="-13" width="9" height="6.5" rx="1" fill="#e9eaec" />
      <circle cy="-22" r="7.5" fill="#f3d3b4" />
      <path d="M-7.5 -21a7.5 7.5 0 0 1 15 0q-7-1-9-5-1 4-6 5z" fill={hair} />
    </g>
  );
}

const PICTURE: Record<WidgetForm, React.JSX.Element> = {
  queue: (
    <>
      <path d="M6 50q3-5 12-5h86q9 0 11 5-8 5-55 5T6 50z" fill="#b2c991" stroke={INK} strokeWidth="1.3" />
      <Body x={28} y={50} hair="#6b4a3a" shirt="#86bf94" />
      <Body x={59} y={50} hair="#3a3230" shirt="#d9a0a0" />
      <Body x={92} y={50} hair="#a8683f" shirt="#8fb0d6" up />
      <circle cx="104" cy="17" r="6" fill="#ffc531" stroke={INK} strokeWidth="1.3" />
      <path d="M104 13.6v4M104 20.2v.2" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  office: (
    <g stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
      <path d="M8 36v7l52 16 52-16v-7z" fill="#c39c7a" />
      <path d="M60 17l52 19-52 17L8 36z" fill="#b2c991" />
      <path d="M34 30v-8" strokeWidth="3" />
      <circle cx="34" cy="15" r="9.5" fill="#9dbb7d" />
      <path d="M84 33v-6" strokeWidth="3" />
      <circle cx="84" cy="21" r="7.5" fill="#d9b06f" />
      <Body x={58} y={46} hair="#6b4a3a" shirt="#d9a0a0" k={0.72} />
      <Body x={80} y={45} hair="#3a3230" shirt="#8fb0d6" k={0.72} />
    </g>
  ),
  pill: (
    <>
      <rect x="12" y="21" width="96" height="22" rx="11" fill="#fdf9ef" stroke={INK} strokeWidth="1.5" />
      <circle cx="26" cy="32" r="5" fill="#ffc531" stroke={INK} strokeWidth="1.2" />
      <circle cx="66" cy="32" r="4" fill="#86bf94" stroke={INK} strokeWidth="1.2" />
      <path d="M36 32h18M75 32h20" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
    </>
  )
};

export function WidgetFormPicker({ value, onChange }: { value: WidgetForm; onChange(f: WidgetForm): void }): React.JSX.Element {
  const t = useT();
  return (
    <div className="ao-formpick" role="radiogroup" aria-label={t('widget.form')} data-testid="widget-form-pick">
      {WIDGET_FORMS.map((f) => (
        <button key={f} type="button" role="radio" aria-checked={f === value} className={f === value ? 'is-active' : undefined} data-form={f} onClick={() => onChange(f)}>
          <svg viewBox="0 0 120 62" width="120" height="62" fill="none" aria-hidden="true">
            {PICTURE[f]}
          </svg>
          <span>{t(`widget.form.${f}`)}</span>
        </button>
      ))}
    </div>
  );
}
