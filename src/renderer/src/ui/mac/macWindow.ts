/**
 * (v0.1.2) The main window on macOS: its title bar is hidden and the traffic lights stand on the canvas
 * (src/main/shell/macWindow.ts). `html.is-mac` turns on the rules of mac.css, `html.is-fullscreen` says the
 * lights are gone, and a strip along the top edge moves the window. Elsewhere nothing of this happens.
 */
import type { OfficeAPI, Unsubscribe } from '@shared/ipc';
import { isMac } from '../lib/platform';
import './mac.css';

export function installMacWindow(api: Pick<OfficeAPI, 'platform' | 'onWindowState'>, doc: Document = document): Unsubscribe {
  if (!isMac(api.platform)) return () => undefined;
  const root = doc.documentElement;
  root.classList.add('is-mac');
  // first in the page: what floats over it and takes clicks is cut out of the strip after it
  const strip = doc.createElement('div');
  strip.className = 'ao-drag-strip';
  strip.setAttribute('aria-hidden', 'true');
  doc.body.prepend(strip);
  const off = api.onWindowState?.(({ fullScreen }) => root.classList.toggle('is-fullscreen', fullScreen));
  return () => {
    off?.();
    strip.remove();
    root.classList.remove('is-mac', 'is-fullscreen');
  };
}
