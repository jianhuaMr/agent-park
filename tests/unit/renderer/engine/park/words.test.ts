/** What is said over a head in the park (docs/tasks/V012.md, B) and on a board (D1): the words themselves. */
import { describe, expect, it } from 'vitest';
import type { AttentionLevel } from '../../../../../src/shared/attention';
import { textUnits } from '../../../../../src/renderer/src/engine/text';
import { changeWord, hoverLine, LINE_UNITS, marked, signText, wordRank } from '../../../../../src/renderer/src/engine/park/view/words';
import { agent, delivered, failed, waiting } from './people';

const LEVELS: AttentionLevel[] = ['waiting', 'error', 'maybeWaiting', 'delivered', 'unconfirmed', 'working', 'calm', 'offline'];

describe('the marks', () => {
  it('are for four states only: waits, may wait, failed, cannot be told', () => {
    expect(LEVELS.filter(marked)).toEqual(['waiting', 'error', 'maybeWaiting', 'unconfirmed']);
  });
});

describe('the word about a change', () => {
  const who = agent('x');
  it('says what it is now, in both languages, and is short', () => {
    expect(changeWord('working', 'waiting', agent('x', waiting), 'zh-CN')).toBe('等你授权');
    expect(changeWord('working', 'waiting', agent('x', { status: 'waiting', waiting: { reason: 'question', certain: true } }), 'en')).toBe('has a question');
    expect(changeWord('working', 'error', agent('x', failed), 'zh-CN')).toBe('出错了');
    expect(changeWord('working', 'error', agent('x', failed), 'en')).toBe('Error');
    expect(changeWord('working', 'delivered', agent('x', delivered()), 'zh-CN')).toBe('已交付');
    expect(changeWord('working', 'maybeWaiting', who, 'zh-CN')).toBe('可能在等你');
    expect(changeWord('working', 'unconfirmed', who, 'en')).toBe('Unconfirmed');
    expect(changeWord('calm', 'working', who, 'zh-CN')).toBe('开工');
    expect(changeWord('delivered', 'working', who, 'en')).toBe('Started');
    expect(changeWord('waiting', 'working', who, 'zh-CN')).toBe('继续');
    expect(changeWord('error', 'working', who, 'en')).toBe('Resumed');
    expect(changeWord('working', 'calm', agent('x', { status: 'resting' }), 'zh-CN')).toBe('休息中');
    expect(changeWord('working', 'calm', agent('x', { status: 'idle' }), 'zh-CN')).toBe('空闲');
    for (const locale of ['zh-CN', 'en'] as const)
      for (const from of LEVELS)
        for (const to of LEVELS)
          for (const reason of ['permission', 'question', 'input', 'unknown'] as const)
            expect(textUnits(changeWord(from, to, agent('x', { status: 'idle', waiting: { reason, certain: true } }), locale)), `${from} ${to}`).toBeLessThanOrEqual(18);
  });
  it('is none where nothing changed, for who leaves, and for a delivery that was only looked at', () => {
    for (const l of LEVELS) expect(changeWord(l, l, who, 'en')).toBe('');
    for (const l of LEVELS) expect(changeWord(l, 'offline', who, 'en')).toBe('');
    expect(changeWord('delivered', 'calm', agent('x', { status: 'done' }), 'zh-CN')).toBe('');
  });
  it('goes first for whoever waits, then a failure, then a delivery', () => {
    expect([...LEVELS].sort((a, b) => wordRank(a) - wordRank(b)).slice(0, 3)).toEqual(['waiting', 'error', 'delivered']);
    expect(new Set(LEVELS.slice(2).filter((l) => l !== 'delivered').map(wordRank)).size).toBe(1);
  });
});

describe('the line under a name', () => {
  const tool = (activity: 'writing' | 'running', summary: string): object => ({ currentTool: { id: 't', name: 'T', activity, summary, startedAt: 0 } });
  it('is what the snapshot says: the file that is edited, what is waited for, what went wrong', () => {
    expect(hoverLine('working', agent('x', { activity: 'writing', ...tool('writing', 'src/ui/App.tsx') }), true, 'zh-CN')).toBe('编辑 App.tsx');
    expect(hoverLine('working', agent('x', { activity: 'running', ...tool('running', 'npm test') }), true, 'en')).toBe('Running npm test');
    expect(hoverLine('working', agent('x', { activity: 'thinking', ...tool('running', 'npm test') }), true, 'zh-CN')).toBe('思考中');
    expect(hoverLine('working', agent('x', { activity: 'thinking' }), true, 'en')).toBe('Thinking');
    expect(hoverLine('waiting', agent('x', waiting), true, 'zh-CN')).toBe('等你授权');
    expect(hoverLine('waiting', agent('x', { status: 'waiting', waiting: { reason: 'permission', certain: true, message: 'npm publish' } }), true, 'zh-CN')).toBe('等你授权：npm publish');
    expect(hoverLine('error', agent('x', { ...failed, lastError: 'exit 1' }), true, 'en')).toBe('Error: exit 1');
    expect(hoverLine('delivered', agent('x', delivered()), true, 'zh-CN')).toBe('已交付');
    expect(hoverLine('unconfirmed', agent('x'), true, 'zh-CN')).toBe('暂时无法确认');
    expect(hoverLine('calm', agent('x', { status: 'resting' }), true, 'en')).toBe('Resting');
    expect(hoverLine('calm', agent('x', { status: 'idle' }), true, 'zh-CN')).toBe('空闲');
  });
  it('never claims work that is not known: nothing for somebody without a session', () => {
    expect(hoverLine('calm', agent('x', { status: 'idle' }), false, 'zh-CN')).toBe('');
    expect(hoverLine('working', agent('x'), false, 'en')).toBe('');
  });
  it('is no longer than 14 characters, 28 Latin ones: what does not fit is left out, the state stays', () => {
    const long = 'a very long text of what went wrong, made up for this test, with no end in sight';
    expect(hoverLine('error', agent('x', { ...failed, lastError: long }), true, 'zh-CN')).toBe('出错了');
    expect(hoverLine('waiting', agent('x', { status: 'waiting', waiting: { reason: 'permission', certain: true, message: long } }), true, 'en')).toBe('needs approval');
    const line = hoverLine('working', agent('x', { activity: 'running', ...tool('running', long) }), true, 'en');
    expect(line.startsWith('Running a very long')).toBe(true);
    expect(line.endsWith('…')).toBe(true);
    for (const locale of ['zh-CN', 'en'] as const)
      for (const level of LEVELS)
        for (const more of [long, '一段很长很长的说明文字，为这个测试编出来的，没有尽头，一直写下去'])
          expect(textUnits(hoverLine(level, agent('x', { status: 'waiting', activity: 'writing', lastError: more, waiting: { reason: 'question', certain: true, message: more }, delivery: { at: 0, durationSec: 1, edits: 0, commands: 0, summary: more }, ...tool('writing', more) }), true, locale)), `${level} ${locale}`).toBeLessThanOrEqual(LINE_UNITS);
  });
});

describe('the name on a board', () => {
  it('is 16 characters wide at most, Latin letters half as wide, and ends with … when cut', () => {
    expect(signText('agent-park')).toBe('agent-park');
    expect(signText('一二三四五六七八九十一二三四五六')).toBe('一二三四五六七八九十一二三四五六');
    expect(signText('一二三四五六七八九十一二三四五六七')).toBe('一二三四五六七八九十一二三四五…');
    const cut = signText('a-folder-with-a-very-long-name-that-goes-on');
    expect(cut.endsWith('…')).toBe(true);
    expect(textUnits(cut)).toBeLessThanOrEqual(32);
    expect(signText('  spaced   out ')).toBe('spaced out');
  });
});
