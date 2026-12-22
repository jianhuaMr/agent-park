/**
 * Loaded into Electron before the app (`electron -r <this> <app>`), only when a window test asks for it
 * (AGENT_PARK_E2E_NO_OCCLUSION=1; scripts/lock-probe.mjs says whether it is needed): Chromium does not
 * work out whether its windows are covered. It takes a locked session for a covered one, and covered
 * windows stop painting. Playwright writes `disable-features` itself after the command line was read,
 * so the switch would be lost there; here it is added to what is set already.
 */
const { app } = require('electron');

const has = app.commandLine.getSwitchValue('disable-features');
app.commandLine.appendSwitch('disable-features', [has, 'CalculateNativeWinOcclusion'].filter(Boolean).join(','));
