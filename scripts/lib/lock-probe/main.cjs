/**
 * The app of scripts/lock-probe.mjs: one small window that paints as the park does. Nothing of Agent
 * Park is in it, and it keeps its data in the folder it is given or does not start.
 */
const { app, BrowserWindow, powerMonitor, screen } = require('electron');
const { join } = require('node:path');

const data = process.env.AGENT_OFFICE_USER_DATA;
if (!data) app.exit(1);
else {
  app.setPath('userData', data);
  const probe = (globalThis.__probe = { window: null, shown: false, gone: '', facts: null });
  probe.facts = () => ({
    // 'locked', 'active', 'idle' or 'unknown'
    session: powerMonitor.getSystemIdleState(60),
    displays: screen.getAllDisplays().map((d) => ({ width: d.size.width, height: d.size.height, scale: d.scaleFactor, hz: d.displayFrequency })),
    visible: probe.window.isVisible(),
    noOcclusion: app.commandLine.getSwitchValue('disable-features').includes('CalculateNativeWinOcclusion')
  });
  void app.whenReady().then(() => {
    const a = screen.getPrimaryDisplay().workArea;
    const [width, height] = [360, 240];
    // shown when its first picture is ready and throttled as usual, like the main window of the app;
    // it does not take the keyboard away from anybody
    const win = (probe.window = new BrowserWindow({
      x: a.x + a.width - width - 24,
      y: a.y + a.height - height - 24,
      width,
      height,
      show: false,
      title: 'Agent Park window probe',
      skipTaskbar: true,
      resizable: false,
      autoHideMenuBar: true,
      backgroundColor: '#fbf8f1'
    }));
    win.once('ready-to-show', () => {
      win.showInactive();
      probe.shown = true;
    });
    win.webContents.on('render-process-gone', (_e, d) => (probe.gone = d.reason));
    void win.loadFile(join(__dirname, 'page.html'));
  });
  app.on('window-all-closed', () => app.quit());
}
