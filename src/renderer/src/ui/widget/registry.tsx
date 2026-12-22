/**
 * The component of every widget form. The list itself, its order and the default are in
 * src/shared/widgetForms.ts: a new form is one entry there and one here.
 */
import type { WidgetForm } from '@shared/types';
import type { BodyProps } from './body';
import { PillBody } from './forms';
import { OfficeBody } from './OfficeBody';
import { QueueBody } from './QueueBody';

export interface FormSpec {
  Body: (p: BodyProps) => React.JSX.Element;
  /** drawn by an engine, which scales itself and reports the pointer; else DOM with `data-agent-id` */
  drawn: boolean;
}

export const FORMS: Record<WidgetForm, FormSpec> = {
  queue: { Body: QueueBody, drawn: true },
  office: { Body: OfficeBody, drawn: true },
  pill: { Body: PillBody, drawn: false }
};

/** takes over when a form cannot be drawn (no WebGL 2) */
export const PLAIN_FORM: WidgetForm = 'pill';
