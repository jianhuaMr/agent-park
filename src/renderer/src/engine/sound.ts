/**
 * Tiny optional WebAudio synth: soft key clicks while agents type (rate-limited), a chime when an
 * agent finishes, a ping when one needs the user; and in the park the wind and the water. Never throws (no AudioContext, autoplay policy,
 * suspended context …) — every call is best-effort.
 */
type AudioCtor = new () => AudioContext;

function audioCtor(): AudioCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** how long the noise is before it begins again (s), and how loud it is at the most: under the hum of a quiet room */
const NOISE_S = 7;
const WIND_GAIN = 0.09;
const WATER_GAIN = 0.06;

export class SoundFx {
  private ctx: AudioContext | null = null;
  private failed = false;
  private nextClickAt = 0;
  private lastChimeAt = 0;
  private lastPingAt = 0;

  constructor(public enabled: boolean) {}

  private ac(): AudioContext | null {
    if (!this.enabled || this.failed) return null;
    try {
      if (!this.ctx) {
        const C = audioCtor();
        if (!C) {
          this.failed = true;
          return null;
        }
        this.ctx = new C();
      }
      if (this.rest) clearTimeout(this.rest), (this.rest = null);
      // (it begins to run a moment later: what is put into it now is heard then)
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => undefined);
      return this.ctx;
    } catch {
      this.failed = true;
      return null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0): void {
    const ctx = this.ac();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
      if (this.air === '' || this.air === '0,0') this.settle();
    } catch {
      /* ignore */
    }
  }

  /** call every frame with whether anyone is typing; clicks are rate-limited */
  typing(active: boolean, nowMs: number): void {
    if (!active || !this.enabled || nowMs < this.nextClickAt) return;
    this.nextClickAt = nowMs + 90 + Math.random() * 220;
    this.tone(1400 + Math.random() * 900, 0.025, 'square', 0.012);
  }

  chime(nowMs: number): void {
    if (nowMs - this.lastChimeAt < 600) return;
    this.lastChimeAt = nowMs;
    this.tone(1318.5, 0.35, 'sine', 0.05);
    this.tone(1975.5, 0.5, 'sine', 0.04, 0.12);
  }

  ping(nowMs: number): void {
    if (nowMs - this.lastPingAt < 600) return;
    this.lastPingAt = nowMs;
    this.tone(880, 0.18, 'triangle', 0.06);
    this.tone(1174.7, 0.22, 'triangle', 0.05, 0.1);
  }

  /** a folder comes to lie on a wooden table: soft and low, over at once */
  setDown(nowMs: number): void {
    if (nowMs - this.lastChimeAt < 600) return;
    this.lastChimeAt = nowMs;
    this.tone(196, 0.09, 'sine', 0.07);
    this.tone(523.3, 0.22, 'sine', 0.035, 0.015);
    this.tone(784, 0.3, 'sine', 0.018, 0.05);
  }

  private wind: GainNode | null = null;
  private water: GainNode | null = null;
  private air = '';
  private rest: ReturnType<typeof setTimeout> | null = null;
  /**
   * The air of the park, both 0 … 1: leaves in the wind, and the water of the pond. Told only when it
   * changes; at 0 for both it fades, and then the machine has nothing to do for it any more
   */
  around(wind: number, water: number): void {
    const on = this.enabled ? [wind, water].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 40) / 40) : [0, 0];
    const key = on.join();
    if (key === this.air || (!this.ctx && !on[0] && !on[1])) return;
    this.air = key;
    if (!on[0] && !on[1]) {
      this.level(this.wind, 0);
      this.level(this.water, 0);
      return this.settle();
    }
    const ctx = this.ac();
    if (!ctx) return;
    try {
      if (!this.wind) this.breathe(ctx);
      this.level(this.wind, on[0]! * WIND_GAIN);
      this.level(this.water, on[1]! * WATER_GAIN);
    } catch {
      /* ignore */
    }
  }
  /** nothing is heard any more: the machine stops as well */
  private settle(): void {
    if (this.rest) clearTimeout(this.rest);
    this.rest = setTimeout(() => void this.ctx?.suspend().catch(() => undefined), 3000);
  }
  private level(g: GainNode | null, v: number): void {
    if (g && this.ctx) g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.45);
  }
  /** one stretch of noise, whose end goes over into its beginning, through two filters */
  private breathe(ctx: AudioContext): void {
    const n = ctx.sampleRate * NOISE_S;
    const over = Math.floor(ctx.sampleRate / 2);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const raw = new Float32Array(n + over);
    // pink rather than white: nothing hisses
    for (let i = 0, a = 0, b = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      a = 0.985 * a + 0.12 * w;
      b = 0.8 * b + 0.25 * w;
      raw[i] = (a + b + w * 0.12) * 0.5;
    }
    for (let i = 0; i < n; i++) d[i] = i < over ? raw[i]! * Math.sqrt(i / over) + raw[n + i]! * Math.sqrt(1 - i / over) : raw[i]!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const out = (from: AudioNode): GainNode => {
      const g = ctx.createGain();
      g.gain.value = 0;
      from.connect(g);
      g.connect(ctx.destination);
      return g;
    };
    const leaves = this.filter(ctx, 'bandpass', 520, 0.45);
    src.connect(leaves);
    this.wind = out(leaves);
    // the water comes and goes in small laps, no two alike
    const laps = ctx.createGain();
    laps.gain.value = 0.55;
    const drops = this.filter(ctx, 'bandpass', 1150, 0.9);
    src.connect(drops);
    drops.connect(laps);
    for (const [hz, much] of [[0.37, 0.25], [0.61, 0.18]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = hz;
      g.gain.value = much;
      o.connect(g);
      g.connect(laps.gain);
      o.start();
    }
    this.water = out(laps);
    src.start();
  }
  private filter(ctx: AudioContext, type: BiquadFilterType, f: number, q: number): BiquadFilterNode {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  destroy(): void {
    if (this.rest) clearTimeout(this.rest);

    try {
      void this.ctx?.close().catch(() => undefined);
    } catch {
      /* ignore */
    }
    this.ctx = this.wind = this.water = null;
    this.air = '';
  }
}
