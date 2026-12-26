import { describe, expect, it } from 'vitest';
import { atOnce } from '../../../../../src/renderer/src/engine/park/later';
import { egg, press, slit, type Net } from '../../../../../src/renderer/src/engine/park/render/clay';

const ball = (h: number): Net => atOnce(press((x, y, z) => egg(x, y, z, 0.2, 0.15, 0.1), [-0.25, -0.2, -0.15], [0.25, 0.2, 0.15], h));
/** edges that do not have a triangle on both sides */
function gaps({ tri }: Net): number {
  const n = new Map<string, number>();
  for (let i = 0; i < tri.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [tri[i + k]!, tri[i + ((k + 1) % 3)]!];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      n.set(key, (n.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  return [...n.values()].filter((v) => v !== 0).length;
}

describe('a net over clay', () => {
  it('is closed, lies on the shape and looks outward', () => {
    const net = ball(0.02);
    expect(net.tri.length).toBeGreaterThan(900);
    expect(gaps(net)).toBe(0);
    for (let i = 0; i < net.at.length; i += 3) {
      const [x, y, z] = [net.at[i]!, net.at[i + 1]!, net.at[i + 2]!];
      expect(Math.abs(egg(x, y, z, 0.2, 0.15, 0.1))).toBeLessThan(0.0015);
      expect(x * net.to[i]! + y * net.to[i + 1]! + z * net.to[i + 2]!).toBeGreaterThan(0);
    }
    const p = (k: number): number[] => net.at.slice(net.tri[k]! * 3, net.tri[k]! * 3 + 3);
    let volume = 0;
    for (let i = 0; i < net.tri.length; i += 3) {
      const [a, b, c] = [p(i), p(i + 1), p(i + 2)];
      volume += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
    }
    expect(volume).toBeCloseTo((4 / 3) * Math.PI * 0.2 * 0.15 * 0.1, 3);
  });
  it('is still closed where a colour was cut out, and no triangle lies on both sides of the cut', () => {
    const net = ball(0.02);
    slit(net, (_, y) => y - 0.031);
    expect(gaps(net)).toBe(0);
    for (let i = 0; i < net.tri.length; i += 3) {
      const y = [0, 1, 2].map((k) => net.at[net.tri[i + k]! * 3 + 1]! - 0.031);
      expect(Math.min(...y) > -1e-6 || Math.max(...y) < 1e-6).toBe(true);
    }
  });
});
