/**
 * Runs in the page (loaded by toy.html, read as text by selftest.mjs): keeps the graphics card busy with work
 * that is no picture of the page. An image that is sent to the card, another canvas or the photo do the same:
 * the thread is free, every frame is finished in time and costs what it always does, and the screen stands still.
 */
window.__burn = (() => {
  const px = new Uint8Array(4);
  let g = null;
  let much = null;
  let n = 200;
  function make() {
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    g = c.getContext('webgl2');
    const p = g.createProgram();
    for (const [t, s] of [
      [g.VERTEX_SHADER, 'void main(){ vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(v*2.-1.,0,1); }'],
      [g.FRAGMENT_SHADER, 'precision highp float; uniform int N; out vec4 o; void main(){ float a=gl_FragCoord.x; for(int i=0;i<N;i++) a=sin(a*1.1+float(i)); o=vec4(a); }']
    ]) {
      const x = g.createShader(t);
      g.shaderSource(x, `#version 300 es\n${s}`);
      g.compileShader(x);
      g.attachShader(p, x);
    }
    g.linkProgram(p);
    g.useProgram(p);
    much = g.getUniformLocation(p, 'N');
  }
  /** one draw, and nobody waits for it */
  function now() {
    g.uniform1i(much, n);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.flush();
  }
  /** finds out how much work takes the card `ms`: here the thread waits, so before anything is measured; gives the ms it came to */
  function ready(ms) {
    if (!g) make();
    let took = 0;
    for (let k = 0; k < 9; k++) {
      const t = window.__probe.realNow();
      now();
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
      took = window.__probe.realNow() - t;
      // the first one also waits for the program
      if (k && Math.abs(took - ms) < ms * 0.08) break;
      if (k) n = Math.max(20, Math.round(n * Math.min(6, ms / Math.max(took, 2))));
    }
    return took;
  }
  return { ready, now };
})();
