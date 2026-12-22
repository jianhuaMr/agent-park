import { it } from 'vitest';
import { CodexSource, CODEX_DIALECT } from 'C:/Users/yangj/orca/agent-park/src/main/core/sources/codex';
import { AgentRegistry } from 'C:/Users/yangj/orca/agent-park/src/main/core/model/registry';
it('real files: counts only', async () => {
  const reg = new AgentRegistry({ now: Date.now, locale: 'en', timers: { setTimeout: () => 0, clearTimeout: () => {} }, dialects: { claude: CODEX_DIALECT, codex: CODEX_DIALECT, antigravity: CODEX_DIALECT } } as never);
  for (const hours of [72, 24 * 365]) {
    const c: Record<string, number> = {}; const inc = (k: string) => (c[k] = (c[k] ?? 0) + 1);
    let batches = 0;
    const sink = { emit() {}, emitMany(es: any[]) { batches++; for (const e of es) { inc(e.type + (e.type === 'turn.end' ? ':' + e.reason : e.type === 'tool.start' ? ':' + (e.name.startsWith('mcp__') ? 'mcp' : e.name) : e.type === 'tool.end' ? (e.interrupted ? ':int' : e.denied ? ':denied' : e.isError ? ':err' : ':ok') : e.type === 'session.meta' && e.title ? ':title' : '')); if (hours > 72) reg.ingest(e); } } };
    const s = new CodexSource({ sink: sink as never, env: {}, historyHours: hours, activeWindowMinutes: 30 });
    const t = performance.now(); await s.start(); const ms = Math.round(performance.now() - t);
    const t2 = performance.now(); for (let i = 0; i < 20; i++) await s.pollFast(); const f = (performance.now() - t2) / 20;
    const t3 = performance.now(); await s.pollSlow(); const sl = performance.now() - t3;
    const i = s.info(); await s.stop();
    console.log(hours, 'h: start ms', ms, 'fast ms', f.toFixed(1), 'slow ms', sl.toFixed(1), 'exists', i.exists, 'sessions', i.sessionCount, 'batches', batches, JSON.stringify(c, null, 1));
  }
  reg.finishInitialLoad(); reg.tick();
  for (const a of reg.list()) console.log(a.kind, a.status, a.entrypoint, a.permissionMode, 'title', !!a.title, 'prompt', !!a.firstPrompt, 'model', !!a.model, 'text', !!a.lastText, JSON.stringify(a.counters), 'delivery', !!a.delivery);
}, 60000);
