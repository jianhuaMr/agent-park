/**
 * scripts/lock-probe.mjs decides whether window tests run on a locked screen: a wrong "yes" costs a night,
 * a wrong "no" too. What it concludes is proved here with rounds made up for it; the window itself is not
 * opened by unit tests.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { askAgain, screenLine, SWITCH, verdictOf, within, type Round } from '../../../scripts/lib/lock-probe/look.mjs';
import { requestedArgs } from '../../e2e/helpers';

const ROOT = resolve(import.meta.dirname, '../../..');
const HEARD = { pointermove: 9, pointerdown: 4, pointerup: 4, dblclick: 1, wheel: 1, contextmenu: 1, keydown: 1 };
const PAINTED = { perSecond: 60, visibility: 'visible', webgl: true, lost: false, colours: 12 };
const late = { error: 'no answer within 4000 ms' };
const facts = (session: string): NonNullable<Round['facts']> => ({ session, visible: true, noOcclusion: false, displays: [] });
const round = (o: Partial<Round> = {}): Round => ({ name: 'made up', noOcclusion: false, facts: facts('locked'), painted: PAINTED, screenshot: 12, capture: 12, heard: HEARD, clicked: true, ...o });

/** as a locked session looks to Chromium while it works out what is covered */
const covered: Partial<Round>[] = [
  { painted: { ...PAINTED, perSecond: 0 } },
  { painted: { ...PAINTED, perSecond: 1 } },
  { painted: { ...PAINTED, visibility: 'hidden' } },
  { painted: { ...PAINTED, webgl: false } },
  { painted: { ...PAINTED, lost: true } },
  { painted: { ...PAINTED, colours: 1 } },
  { painted: late }
];

describe('the verdict', () => {
  it('ALL: the first window does everything, and nobody asks a second one', () => {
    expect(verdictOf([round()])).toMatchObject({ word: 'ALL', code: 0, needs: '' });
    expect(askAgain(round())).toBe(false);
  });

  it('a display that saves power paints less often: still ALL', () => {
    expect(verdictOf([round({ painted: { ...PAINTED, perSecond: 30 } })]).word).toBe('ALL');
  });

  for (const [i, bad] of covered.entries()) {
    it(`nothing to see (${i + 1}): asks again; with the switch SWITCH, without help STOP`, () => {
      const first = round({ ...bad, screenshot: undefined, capture: undefined, heard: undefined, clicked: undefined });
      expect(askAgain(first)).toBe(true);
      expect(verdictOf([first, round({ noOcclusion: true })])).toMatchObject({ word: 'SWITCH', code: 10, needs: SWITCH });
      expect(verdictOf([first, { ...first, noOcclusion: true }])).toMatchObject({ word: 'STOP', code: 30, needs: '' });
    });
  }

  it('NO-PICTURE: it lives, but pictures of it do not come; says whether the switch is needed for that', () => {
    for (const blind of [{ screenshot: late }, { capture: late }, { screenshot: 1 }, { capture: 0 }]) {
      expect(askAgain(round(blind))).toBe(true);
      expect(verdictOf([round(blind), round({ ...blind, noOcclusion: true })])).toMatchObject({ word: 'NO-PICTURE', code: 20, needs: '' });
      expect(verdictOf([round({ painted: late }), round({ ...blind, noOcclusion: true })])).toMatchObject({ word: 'NO-PICTURE', needs: SWITCH });
    }
  });

  it('STOP: a window that cannot be clicked is of no use, however well it paints', () => {
    const deaf: Partial<Round>[] = [{ heard: late }, { clicked: late }, ...Object.keys(HEARD).map((k) => ({ heard: { ...HEARD, [k]: 0 } }))];
    for (const d of deaf) {
      const v = verdictOf([round(d), round({ ...d, noOcclusion: true })]);
      expect(v, JSON.stringify(d)).toMatchObject({ word: 'STOP', code: 30 });
      expect(v.why).toContain('do not reach it');
    }
  });

  it('STOP: the window did not open, and why', () => {
    const none: Round = { name: 'made up', noOcclusion: false, error: 'no window' };
    expect(verdictOf([none, { ...none, noOcclusion: true }])).toMatchObject({ word: 'STOP', why: expect.stringContaining('no window') });
    expect(verdictOf([])).toMatchObject({ word: 'STOP' });
  });

  it('UNSURE: everything works, but nobody could say whether the screen was locked: never a green one', () => {
    for (const none of [undefined, late, facts('unknown')]) {
      const first = round({ facts: none });
      // the second window is asked as well: it may know
      expect(askAgain(first)).toBe(true);
      expect(verdictOf([first, round({ noOcclusion: true })])).toMatchObject({ word: 'ALL', code: 0 });
      expect(verdictOf([first, { ...first, noOcclusion: true }])).toMatchObject({ word: 'UNSURE', code: 50, needs: '', why: expect.stringContaining('not known') });
      expect(verdictOf([round({ facts: none, painted: late }), round({ facts: none, noOcclusion: true })])).toMatchObject({ word: 'UNSURE', needs: SWITCH });
      expect(verdictOf([round({ facts: none, capture: late })])).toMatchObject({ word: 'UNSURE' });
      expect(verdictOf([round({ facts: none, heard: late })])).toMatchObject({ word: 'STOP', code: 30 });
    }
    // somebody came or left between the two
    expect(verdictOf([round({ painted: late, facts: facts('active') }), round({ noOcclusion: true })])).toMatchObject({ word: 'UNSURE' });
  });

  it('says of the screen only what was read', () => {
    expect(screenLine([round()])).toBe('screen: locked');
    for (const s of ['active', 'idle']) expect(screenLine([round({ facts: facts(s) })])).toBe('screen: not locked');
    for (const r of [[], [round({ facts: late })], [round({ facts: facts('unknown') })], [round(), round({ facts: facts('active') })]]) expect(screenLine(r)).toBe('screen: not known whether it was locked');
  });

  it('the switch it names is the one the window tests know', () => {
    const [name, value] = SWITCH.split('=');
    expect(requestedArgs({ [name!]: value }).before).toEqual(['-r', expect.stringContaining('no-occlusion.cjs')]);
  });
});

describe('within', () => {
  it('passes on what comes, says what went wrong, and does not wait for what hangs', async () => {
    expect(await within(1_000, () => 7)).toBe(7);
    expect(await within(1_000, () => Promise.reject(new Error('first line\nsecond line')))).toEqual({ error: 'first line' });
    expect(await within(20, () => new Promise(() => {}))).toEqual({ error: 'no answer within 20 ms' });
  });
});

describe('the script', () => {
  it('opens nothing unless it is told to', () => {
    const folders = (): string[] => readdirSync(tmpdir()).filter((f) => f.startsWith('agent-park-probe-'));
    const before = folders();
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/lock-probe.mjs')], { encoding: 'utf8', timeout: 20_000 });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--open-a-window');
    expect(folders()).toEqual(before);
  });

  it('its window keeps to the folder it is given and does not take the keyboard', () => {
    const main = readFileSync(join(ROOT, 'scripts/lib/lock-probe/main.cjs'), 'utf8');
    expect(main.indexOf("app.setPath('userData', data)")).toBeGreaterThan(0);
    expect(main.indexOf("app.setPath('userData', data)")).toBeLessThan(main.indexOf('whenReady'));
    expect(main.match(/new BrowserWindow\(/g)).toHaveLength(1);
    expect(main).toContain('showInactive()');
    expect(main).not.toMatch(/\.show\(\)|\.focus\(/);
  });
});
