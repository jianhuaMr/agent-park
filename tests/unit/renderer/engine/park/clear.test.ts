/** v0.1.5: who calls for the user, what is heard, and the boards from every side */
import { describe, expect, it, vi } from 'vitest';
import { poseAt, newPose, P } from '../../../../../src/renderer/src/engine/park/art/person';
import type { Sign } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { PARK_MAP, signTurn, TO_VIEWER } from '../../../../../src/renderer/src/engine/park/world/map';
import { SoundFx } from '../../../../../src/renderer/src/engine/sound';
import { agent, delivered, waiting, World } from './people';

const RAD = Math.PI / 180;

describe('somebody waits for the user', () => {
  it('calls with the whole arm, then the hand just stays up; who may be waiting never calls', () => {
    const wide = (name: 'raise' | 'raiseOn' | 'mayAsk', from: number, to: number): number => {
      const xs: number[] = [];
      for (let t = from; t < to; t += 0.05) xs.push(poseAt(newPose(), name, 'table', t, 0, 0)[P.hrx]!);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(wide('raise', 0, 2.3)).toBeGreaterThan(0.2);
    expect(wide('raise', 2.4, 5.1)).toBeLessThan(0.01);
    expect(wide('raiseOn', 0, 5.2)).toBeLessThan(0.01);
    expect(wide('mayAsk', 0, 5.2)).toBeLessThan(0.01);
  });
  it('calling is no walking: it costs no more pictures than work does', () => {
    const w = new World([agent('a')]);
    w.run(2);
    w.now_('a', { ...waiting, statusSince: w.now });
    w.run(30);
    expect(w.sim.moving).toBe(false);
    let hand = 0;
    w.run(11, () => {
      expect(w.sim.moving).toBe(false);
      hand = Math.max(hand, Math.abs(w.a('a').drift[P.hrx]!));
    });
    expect(hand).toBeGreaterThan(0.3);
  });
});

describe('the boards of the projects', () => {
  it('have a place for every side, and do not come and go on the edge between two', () => {
    for (const z of PARK_MAP.zones) {
      expect(signTurn(z, 0)).toBe(-1);
      expect(signTurn(z, 180 * RAD)).toBeGreaterThanOrEqual(0);
      let had = -1;
      for (let d = 0; d < 720; d += 1) {
        const is = signTurn(z, d * RAD, had);
        if (is !== had) for (const near of [-5, 5, -3, 0]) expect(signTurn(z, (d + near) * RAD, is), `${z.id} ${d}`).toBe(is);
        had = is;
      }
    }
  });
  it('go over while somebody turns the island, and back again', () => {
    const w = new World([agent('a')]);
    w.sim.settle();
    const at = (): Sign => {
      const out: Sign[] = [];
      w.sim.signs(out);
      expect(out).toHaveLength(1);
      return { ...out[0]! };
    };
    const front = at();
    w.sim.face(Math.PI);
    expect(w.sim.moving).toBe(true);
    w.run(2);
    expect(at().x).not.toBe(front.x);
    expect(at().text).toBe(front.text);
    expect(at().fade).toBe(0);
    w.sim.face(0, true);
    expect(at()).toEqual(front);
    // there and back before it was gone: it was never away
    w.sim.face(Math.PI);
    w.run(0.15);
    w.sim.face(0);
    let most = 0;
    w.run(1, () => void (most = Math.max(most, at().fade)));
    expect(most).toBeLessThan(0.6);
    expect(at()).toEqual(front);
    expect(Math.cos(w.sim.plays.viewer - TO_VIEWER)).toBeCloseTo(1);
  });
});

describe('sounds', () => {
  it('a folder is told of when it lies on the table, once', () => {
    const w = new World([agent('a')]);
    w.sim.settle();
    w.run(1);
    w.now_('a', delivered(w.now));
    w.until(() => w.sim.topFolder === 'a', 60);
    w.run(10);
    expect(w.sim.plays.pile.landed).toEqual(['a']);
  });
  it('… also when it never gets there on foot, and not what lay there from the start', () => {
    const w = new World([agent('b', delivered())]);
    w.sim.settle();
    w.run(1);
    w.now_('b', {});
    w.set([agent('a', delivered(w.now))]);
    w.run(1);
    w.sim.settle();
    expect(w.sim.plays.pile.landed.filter((id) => id === 'a')).toEqual(['a']);
    expect(w.sim.plays.pile.landed).not.toContain('b');
  });
  it('off: no machine is ever started; on: the air begins, fades, and the machine stops', () => {
    vi.useFakeTimers();
    let made = 0;
    let stopped = 0;
    const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() });
    const node = () => ({ connect: vi.fn(), start: vi.fn(), stop: vi.fn(), gain: param(), frequency: param(), Q: param(), type: '', buffer: null, loop: false });
    class Fake {
      state = 'running';
      currentTime = 0;
      sampleRate = 800;
      destination = {};
      constructor() {
        made++;
      }
      createGain = node;
      createOscillator = node;
      createBiquadFilter = node;
      createBufferSource = node;
      createBuffer = (_: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
      resume = async (): Promise<void> => undefined;
      suspend = async (): Promise<void> => void stopped++;
      close = async (): Promise<void> => undefined;
    }
    vi.stubGlobal('window', { AudioContext: Fake });
    const s = new SoundFx(false);
    s.around(1, 1);
    s.setDown(1000);
    s.ping(1000);
    expect(made).toBe(0);
    s.enabled = true;
    s.around(0, 0);
    expect(made).toBe(0);
    s.around(0.5, 0.2);
    expect(made).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(stopped).toBe(0);
    s.around(0, 0);
    vi.advanceTimersByTime(4000);
    expect(stopped).toBe(1);
    // a ping of its own: the machine stops again after it
    s.ping(5000);
    vi.advanceTimersByTime(4000);
    expect(stopped).toBe(2);
    s.destroy();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
