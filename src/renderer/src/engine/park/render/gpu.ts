/**
 * The park's renderer (WebGL 2, no library). Draws into its own off-screen canvas; the engine
 * copies the picture to the page's canvas, so office and park can share one canvas element.
 *
 *   1. sun pass  — when the light turned (it turns with the viewer): how far the sun sees
 *      (shadow map of everything that stands still)
 *   2. still pass — once after the camera came to rest: ground, trees, furniture → a kept picture + depth
 *   3. each frame — the kept picture, then only the people and small animals (flat shadow on the
 *      ground, ink hull, paint, ink lines)
 *
 * So a frame in which somebody types costs a few small models, not the whole park. While the
 * camera moves (`moving: true`) everything is drawn directly, and nothing is kept.
 *
 * Tree crowns are models of their own: one that hides somebody is left out of the kept picture and
 * laid over the people instead, washed thin (`veil`).
 *
 * Brush strokes belong to the things, not to the screen: each surface takes them from the nearest
 * of four fixed directions (`strokes`), the front view being the first choice.
 */
import { LINE, VERT, type MeshData } from './mesher';
import { weld } from './weld';
import { cross, FRONT, ident, norm, type Camera, type M4, type V3 } from './math';

import { MAX_BONES } from './bones';

const CE = Math.cos(FRONT.pitch).toFixed(8);
const SE = Math.sin(FRONT.pitch).toFixed(8);

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform vec3 uR, uU, uF;
uniform vec4 uCam; // picture centre x, y, world -> clip x, y
uniform float uPx; // world units per device pixel
vec4 project(vec3 w){
  return vec4((dot(w, uR) - uCam.x) * uCam.z, (dot(w, uU) - uCam.y) * uCam.w, dot(w, uF) / 70.0, 1.0);
}
`;

const BODY_VS = `${COMMON}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aHull;
layout(location=3) in vec3 aCol;
layout(location=4) in vec4 aPar;
uniform mat4 uM;
uniform mat4 uB[${MAX_BONES}];
uniform float uHull;     // 0: paint; else the ink outline, world units
uniform vec4 uFlatten;   // xyz toward the sun, w = 1: lay the model on the ground as its shadow
out vec3 vN; out vec3 vW; out vec3 vC; flat out float vFlat; flat out float vPaint;
out vec3 vT; out vec3 vTN; // place and normal in the model itself: what the strokes hold on to
void main(){
  vT = aPos + vec3(0.37, 0.61, 0.23) * aPar.z; vTN = aNor;
  mat4 m = uM * uB[int(aPar.z + 0.5)];
  vec4 w = m * vec4(aPos, 1.0);
  vN = normalize(mat3(m) * aNor);
  if (uHull > 0.0) {
    vec3 h = mat3(m) * aHull;
    vec2 s = vec2(dot(h, uR), dot(h, uU));
    float l = length(s);
    if (l > 1e-4) s /= l;
    w.xyz += (uR * s.x + uU * s.y) * uHull * aPar.y + uF * 0.025;
  }
  if (uFlatten.w > 0.5) {
    w.xyz -= uFlatten.xyz * (max(w.y, 0.0) / uFlatten.y);
    w.y = 0.03;
  }
  vW = w.xyz; vC = aCol; vFlat = aPar.x; vPaint = aPar.w;
  gl_Position = project(w.xyz);
  if (uHull > 0.0 && aPar.y < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const BODY_FS = `${COMMON}
in vec3 vN; in vec3 vW; in vec3 vC; flat in float vFlat; flat in float vPaint;
in vec3 vT; in vec3 vTN;
uniform int uMode;       // 0 paint, 1 ink, 2 shadow on the ground
uniform vec2 uHold;      // the side of the model its strokes were made for (x, z); 0: they lie on the picture
uniform float uVeil;     // 1 = there, less = seen through
uniform vec3 uSun;
uniform mat4 uSunM;
uniform highp sampler2D uSunMap;
uniform vec3 uIsle;      // half sizes and exponent of the ground: no shadow beyond it
uniform float uGhost;    // 0..1: washed out toward paper (a person who may not be there)
out vec4 o;
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
// one layer of brush dabs: rows of overlapping strokes along angle a; -0.5..0.5
float dabs_(vec2 p, float a, float w, float seed){
  float c = cos(a), s = sin(a);
  vec2 q = vec2(p.x*c + p.y*s, -p.x*s + p.y*c) / w;
  q.y += (vn(vec2(q.x * 0.7, seed)) - 0.5) * 0.5;
  float row = floor(q.y);
  float len = 3.0 + 3.0 * h11(row * 3.7 + seed);
  float u = q.x / len + h11(row * 9.1 + seed) * 7.0;
  float id = floor(u), f = fract(u);
  float v = mix(h21(vec2(id - 1.0, row + seed)), h21(vec2(id, row + seed)), smoothstep(0.0, 0.18, f)) - 0.5;
  float bristle = vn(vec2(q.x * 0.5, q.y * 7.0 + seed)) - 0.5;
  return v + bristle * 0.35 + (0.5 - f) * 0.25;
}
// the strokes as seen from one side (h) of the model, looking down 34 degrees
vec2 from(vec2 h){ return vec2(dot(vT.xz, vec2(h.y, -h.x)), ${CE} * vT.y - ${SE} * dot(vT.xz, h)); }
float facing(vec3 n, vec2 h){ return abs(${CE} * dot(n.xz, h) + ${SE} * n.y); }
/**
 * Strokes of a surface: from the front wherever that does not stretch them, else from the best of
 * the three other sides, with a soft change between them on round things and none on flat ones.
 */
float strokes(vec3 n, float a, float w, float seed){
  if (uHold == vec2(0.0)) return dabs_(vec2(dot(vW, uR), dot(vW, uU)), a, w, seed);
  vec2 h1 = vec2(uHold.y, -uHold.x);
  float f0 = facing(n, uHold), f1 = facing(n, h1), f2 = facing(n, -uHold), f3 = facing(n, -h1);
  float k0 = vFlat > 0.5 ? step(0.4, f0) : smoothstep(0.38, 0.52, f0);
  float d = k0 > 0.0 ? dabs_(from(uHold), a, w, seed) * k0 : 0.0;
  if (k0 < 1.0) {
    float m = max(f1, max(f2, f3));
    vec3 k = max(vec3(f1, f2, f3) - m + (vFlat > 0.5 ? 0.0001 : 0.1), 0.0);
    k *= (1.0 - k0) / (k.x + k.y + k.z);
    if (k.x > 0.0) d += dabs_(from(h1), a, w, seed) * k.x;
    if (k.y > 0.0) d += dabs_(from(-uHold), a, w, seed) * k.y;
    if (k.z > 0.0) d += dabs_(from(-h1), a, w, seed) * k.z;
  }
  return d;
}
float shade(vec3 w, vec3 n){
  vec4 s = uSunM * vec4(w + n * 0.07 + uSun * 0.03, 1.0);
  vec3 p = s.xyz * 0.5 + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
  float t = 1.0 / float(textureSize(uSunMap, 0).x), r = 0.0;
  for (int i = 0; i < 9; i++) {
    vec2 o2 = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * t * 1.1;
    r += step(texture(uSunMap, p.xy + o2).r, p.z - 0.0012);
  }
  return r / 9.0;
}
void main(){
  if (uMode == 2) {
    if (pow(abs(vW.x) / uIsle.x, uIsle.z) + pow(abs(vW.z) / uIsle.y, uIsle.z) > 0.985) discard;
    o = vec4(vec3(0.30, 0.31, 0.44) * 0.36, 0.36); return; }
  if (uMode == 1) {
    // ink: warm black, with a little of the colour it runs along
    vec3 k = mix(vec3(0.20, 0.17, 0.155), vC * 0.36, 0.45);
    k = mix(k, vec3(0.98, 0.97, 0.94), uGhost * 0.45);
    o = vec4(k, 1.0) * uVeil; return;
  }
  vec3 n = normalize(vN);
  vec3 tn = uHold == vec2(0.0) ? n : normalize(vTN);
  vec3 c = vC;
  if (vPaint < 2.5) {
    float ndl = dot(n, uSun);
    float soft = 1.0 - vFlat;
    float away = 1.0 - smoothstep(mix(0.08, -0.12, soft), mix(0.2, 0.42, soft), ndl);
    float lit = smoothstep(mix(0.6, 0.62, soft), mix(0.7, 0.95, soft), ndl);
    if (vPaint > 0.5 && vPaint < 1.5) {
      // the lawn: patches of a lighter and a deeper green with soft watercolour edges
      float a = vn(vW.xz * 0.23 + 3.1) * 0.65 + vn(vW.xz * 0.61 + 9.0) * 0.35;
      c = mix(c, c * vec3(0.90, 0.945, 0.86), smoothstep(0.47, 0.56, a));
      c = mix(c, c * vec3(1.055, 1.03, 0.98), 1.0 - smoothstep(0.30, 0.40, a));
      c *= 1.0 + strokes(tn, 0.42, 0.26, 2.0) * 0.055;
    } else if (vPaint > 1.5) {
      float a = vn(vW.xz * vec2(0.8, 0.8) + 5.0);
      c = mix(c, c * vec3(0.86, 0.94, 0.98), smoothstep(0.45, 0.6, a));
    } else {
      float ang = vFlat > 0.5 ? (tn.y > 0.5 ? -0.42 : 1.5708) : 0.9;
      float seed = vFlat > 0.5 ? floor(tn.x * 2.0 + tn.z * 5.0) : 4.0;
      c *= 1.0 + strokes(tn, ang, vFlat > 0.5 ? 0.1 : 0.085, seed) * 0.085;
    }
    c = mix(c, vec3(1.0, 0.975, 0.90), 0.13 * lit * soft);
    float g = max(away * 0.82, shade(vW, n) * (1.0 - away) * 0.86);
    c *= mix(vec3(1.0), vec3(0.70, 0.715, 0.85), g);
  }
  c = mix(c, vec3(0.98, 0.97, 0.94), uGhost * 0.45);
  o = vec4(clamp(c, 0.0, 1.0), 1.0) * uVeil;
}`;

const LINE_VS = `${COMMON}
layout(location=0) in vec2 aQ;   // 0..1 along, -1..1 across
layout(location=1) in vec3 aA;
layout(location=2) in vec3 aB;
layout(location=3) in vec3 aCol;
layout(location=4) in vec4 aPar; // width at a, at b (CSS px), bone, seed
uniform mat4 uM;
uniform mat4 uB[${MAX_BONES}];
uniform float uLine;             // world units per CSS px of line
out vec3 vC;
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
void main(){
  mat4 m = uM * uB[int(aPar.z + 0.5)];
  vec3 a = (m * vec4(aA, 1.0)).xyz, b = (m * vec4(aB, 1.0)).xyz;
  vec2 pa = vec2(dot(a, uR), dot(a, uU)), pb = vec2(dot(b, uR), dot(b, uU));
  vec2 d = pb - pa; float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  vec2 nn = vec2(-d.y, d.x);
  // the pen presses unevenly
  float press = 0.78 + 0.44 * h11(aPar.w + aQ.x * 3.0);
  float w = mix(aPar.x, aPar.y, aQ.x) * uLine * press * 0.5;
  vec3 p = mix(a, b, aQ.x);
  vec2 off = nn * aQ.y * w + d * (aQ.x * 2.0 - 1.0) * w * 0.6;
  p += uR * off.x + uU * off.y - uF * 0.02;
  vC = aCol;
  gl_Position = project(p);
}`;
const LINE_FS = `${COMMON}
in vec3 vC; out vec4 o; uniform float uGhost, uVeil;
void main(){ o = vec4(mix(vC, vec3(0.98, 0.97, 0.94), uGhost * 0.45), 1.0) * uVeil; }`;

const SUN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uSunM;
void main(){ gl_Position = uSunM * vec4(aPos, 1.0); }`;
const SUN_FS = `#version 300 es
precision highp float;
void main(){}`;

const QUAD_VS = `#version 300 es
out vec2 vT;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vT = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const KEPT_FS = `#version 300 es
precision highp float;
in vec2 vT; uniform sampler2D uCol; uniform highp sampler2D uDepth; out vec4 o;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); o = texelFetch(uCol, p, 0); gl_FragDepth = texelFetch(uDepth, p, 0).r; }`;
const COPY_FS = `#version 300 es
precision highp float;
in vec2 vT; uniform sampler2D uCol; out vec4 o;
void main(){ o = texelFetch(uCol, ivec2(gl_FragCoord.xy), 0); }`;

interface Prog {
  p: WebGLProgram;
  u(name: string): WebGLUniformLocation | null;
}
export interface GpuMesh {
  /** corners of its triangles */
  count: number;
  lineCount: number;
  body: WebGLVertexArrayObject;
  line: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
}
export interface Drawable {
  mesh: GpuMesh;
  model: M4;
  bones?: Float32Array;
  shadow?: boolean;
  /** 0..1 washed out */
  ghost?: number;
  /** 0..1 see-through, 1 = gone */
  fade?: number;
}
export interface ViewState {
  /** picture-plane centre (world units) and scale (device px per world unit) */
  x: number;
  y: number;
  scale: number;
  /** device px per CSS px */
  dpr: number;
  /** where from (default: the front) */
  cam?: Camera;
}
/** what the camera does while this picture is made */
export interface Shown {
  /** the camera is on its way: draw everything, keep nothing */
  moving?: boolean;
  /** how thin each crown of `setStill` is: 0 = there, 1 = as thin as it gets */
  veils?: ArrayLike<number>;
}

/** one small picture of a sheet (`Gpu.sheet`): where it goes (px from the top left) and what is in it */
export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
  view: ViewState;
  list: readonly Drawable[];
}

/** sides of the models: the park was painted from its front corner, people and things from their own front */
const HOLD_WORLD: readonly [number, number] = [Math.SQRT1_2, Math.SQRT1_2];
const HOLD_MODEL: readonly [number, number] = [0, 1];
const HOLD_NONE: readonly [number, number] = [0, 0];
/** a crown at its thinnest: what is left of its paint and of its ink */
const VEIL_PAINT = 0.2;
const VEIL_INK = 0.38;

const IDENT = ident();
const IDENT_BONES = (() => {
  const b = new Float32Array(16 * MAX_BONES);
  for (let i = 0; i < MAX_BONES; i++) b.set(IDENT, i * 16);
  return b;
})();

/** a lost context normally comes back at once; after this long it will not */
const RESTORE_MS = 6000;

export class Gpu {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private body!: Prog;
  private lineP!: Prog;
  private sunP!: Prog;
  private keptP!: Prog;
  private copyP!: Prog;
  private quad!: WebGLBuffer;
  private empty!: WebGLVertexArrayObject;
  private w = 0;
  private h = 0;
  /** the part being drawn: the whole picture, or one tile of a sheet */
  private vw = 0;
  private vh = 0;
  /** what the buffers were made for: `kept` = with the still picture */
  private kept = false;
  private samples = 4;
  private msFb!: WebGLFramebuffer;
  private msCol!: WebGLRenderbuffer;
  private msDep!: WebGLRenderbuffer;
  private keptFb!: WebGLFramebuffer;
  private keptCol!: WebGLTexture;
  private outFb!: WebGLFramebuffer;
  private outCol!: WebGLTexture;
  private depFb!: WebGLFramebuffer;
  private depTex!: WebGLTexture;
  private sunTex!: WebGLTexture;
  private sunFb!: WebGLFramebuffer;
  private readonly sunM = new Float32Array(16);
  private sunYaw = NaN;
  private radius = 1;
  private still: GpuMesh | null = null;
  private crowns: Drawable[] = [];
  /** the still park as one list, and the part of it that is kept */
  private readonly solid: Drawable[] = [];
  private keptKey = '';
  private isle: V3 = [1, 1, 2];
  /** the context is gone; the owner must rebuild when `onRestored` fires */
  get lost(): boolean {
    // the event comes later than the loss itself: ask the context too
    return this.gone || this.gl.isContextLost();
  }
  private gone = false;
  onRestored: (() => void) | null = null;
  /** the picture will not come back */
  onFailed: (() => void) | null = null;
  private wait: ReturnType<typeof setTimeout> | undefined;
  private readonly offs: (() => void)[] = [];

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    const lost = (e: Event): void => {
      e.preventDefault();
      this.gone = true;
      clearTimeout(this.wait);
      this.wait = setTimeout(() => this.onFailed?.(), RESTORE_MS);
    };
    const back = (): void => {
      clearTimeout(this.wait);
      try {
        this.init();
        this.gone = false;
        this.onRestored?.();
      } catch (err) {
        console.error('[park] the picture could not be rebuilt', err);
        this.gone = true;
        this.onFailed?.();
      }
    };
    this.canvas.addEventListener('webglcontextlost', lost);
    this.canvas.addEventListener('webglcontextrestored', back);
    this.offs.push(() => {
      this.canvas.removeEventListener('webglcontextlost', lost);
      this.canvas.removeEventListener('webglcontextrestored', back);
    });
    this.init();
  }

  private prog(vs: string, fs: string): Prog {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`park shader: ${gl.getShaderInfoLog(s) ?? ''}`);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`park program: ${gl.getProgramInfoLog(p) ?? ''}`);
    const cache = new Map<string, WebGLUniformLocation | null>();
    return {
      p,
      u: (name) => {
        let l = cache.get(name);
        if (l === undefined) cache.set(name, (l = gl.getUniformLocation(p, name)));
        return l;
      }
    };
  }

  private init(): void {
    const gl = this.gl;
    this.body = this.prog(BODY_VS, BODY_FS);
    this.lineP = this.prog(LINE_VS, LINE_FS);
    this.sunP = this.prog(SUN_VS, SUN_FS);
    this.keptP = this.prog(QUAD_VS, KEPT_FS);
    this.copyP = this.prog(QUAD_VS, COPY_FS);
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.empty = gl.createVertexArray();
    this.msFb = gl.createFramebuffer();
    this.msCol = gl.createRenderbuffer();
    this.msDep = gl.createRenderbuffer();
    this.keptFb = gl.createFramebuffer();
    this.keptCol = gl.createTexture();
    this.outFb = gl.createFramebuffer();
    this.outCol = gl.createTexture();
    this.depFb = gl.createFramebuffer();
    this.depTex = gl.createTexture();
    this.sunFb = gl.createFramebuffer();
    this.sunTex = gl.createTexture();
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    this.w = this.h = 0;
    this.kept = false;
    // no sun map yet: everything is outside of it, so nothing stands in the shade
    this.depthTexture(this.sunTex, 1, 1);
    this.sunM.fill(0);
    this.sunM[12] = 9;
    this.sunM[15] = 1;
    this.keptKey = '';
    this.still = null;
    this.crowns = [];
    this.sunYaw = NaN;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  mesh(d: MeshData): GpuMesh {
    const gl = this.gl;
    const vb = gl.createBuffer();
    const lb = gl.createBuffer();
    const ib = gl.createBuffer();
    const { verts, index } = weld(d.verts, VERT);
    const body = gl.createVertexArray();
    gl.bindVertexArray(body);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    [3, 3, 3, 3, 4].reduce((off, n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, VERT * 4, off * 4);
      return off + n;
    }, 0);
    const line = gl.createVertexArray();
    gl.bindVertexArray(line);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lb);
    gl.bufferData(gl.ARRAY_BUFFER, d.lines, gl.STATIC_DRAW);
    [3, 3, 3, 4].reduce((off, n, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, LINE * 4, off * 4);
      gl.vertexAttribDivisor(i + 1, 1);
      return off + n;
    }, 0);
    gl.bindVertexArray(null);
    return { count: index.length, lineCount: d.lines.length / LINE, body, line, buffers: [vb, lb, ib] };
  }

  free(m: GpuMesh): void {
    const gl = this.gl;
    gl.deleteVertexArray(m.body);
    gl.deleteVertexArray(m.line);
    for (const b of m.buffers) gl.deleteBuffer(b);
  }

  /** everything that stands still, the tree crowns apart; `radius` = how far from the origin it reaches */
  setStill(d: MeshData, radius: number, isle: V3, crowns: readonly MeshData[] = []): void {
    this.isle = isle;
    this.radius = radius;
    if (this.still) this.free(this.still);
    for (const c of this.crowns) this.free(c.mesh);
    this.still = this.mesh(d);
    this.crowns = crowns.map((c) => ({ mesh: this.mesh(c), model: IDENT }));
    this.keptKey = '';
    this.sunYaw = NaN;
    const N = Math.min(3072, this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number);
    this.depthTexture(this.sunTex, N, N);
  }

  /** what the sun sees, when it has moved */
  private sunMap(c: Camera): void {
    if (c.yaw === this.sunYaw || !this.still) return;
    this.sunYaw = c.yaw;
    const gl = this.gl;
    // it looks along its rays at a square around the origin
    const f: V3 = [-c.sun[0], -c.sun[1], -c.sun[2]];
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    const s = 1 / this.radius;
    const m = this.sunM;
    m.set([r[0] * s, u[0] * s, f[0] * s * 0.5, 0, r[1] * s, u[1] * s, f[1] * s * 0.5, 0, r[2] * s, u[2] * s, f[2] * s * 0.5, 0, 0, 0, 0, 1]);
    const N = Math.min(3072, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sunFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sunTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.viewport(0, 0, N, N);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.sunP.p);
    gl.uniformMatrix4fv(this.sunP.u('uSunM'), false, m);
    gl.bindVertexArray(this.still.body);
    gl.drawElements(gl.TRIANGLES, this.still.count, gl.UNSIGNED_INT, 0);
    for (const { mesh } of this.crowns) {
      gl.bindVertexArray(mesh.body);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private depthTexture(t: WebGLTexture, w: number, h: number): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  }

  private resize(w: number, h: number, kept: boolean): void {
    if (w === this.w && h === this.h && (this.kept || !kept)) return;
    this.kept = kept;
    const gl = this.gl;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.keptKey = '';
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msCol);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msDep);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH24_STENCIL8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msCol);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.msDep);
    for (const [fb, t] of [[this.outFb, this.outCol], [this.keptFb, this.keptCol]] as const) {
      if (fb === this.keptFb && !kept) return;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    }
    this.depthTexture(this.depTex, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.depFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }

  private view(p: Prog, v: ViewState): void {
    const gl = this.gl;
    const c = v.cam ?? FRONT;
    gl.useProgram(p.p);
    gl.uniform3f(p.u('uR'), ...c.r);
    gl.uniform3f(p.u('uU'), ...c.u);
    gl.uniform3f(p.u('uF'), ...c.f);
    gl.uniform4f(p.u('uCam'), v.x, v.y, (2 * v.scale) / this.vw, (2 * v.scale) / this.vh);
    gl.uniform1f(p.u('uPx'), 1 / v.scale);
  }

  /** ink width in world units: thin when far away, never thicker than a pen stroke up close */
  private inkWidth(v: ViewState): number {
    const css = v.scale / v.dpr; // CSS px per world unit
    const px = Math.min(1.7, Math.max(0.62, css / 46));
    return (px * v.dpr) / v.scale;
  }

  /** the paint program, ready for `drawSet` and `veil` */
  private startBody(v: ViewState, hold: readonly [number, number]): Prog {
    const gl = this.gl;
    const b = this.body;
    this.view(b, v);
    gl.uniform3f(b.u('uSun'), ...(v.cam ?? FRONT).sun);
    gl.uniformMatrix4fv(b.u('uSunM'), false, this.sunM);
    gl.uniform2f(b.u('uHold'), ...hold);
    gl.uniform1f(b.u('uVeil'), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sunTex);
    gl.uniform1i(b.u('uSunMap'), 0);
    gl.uniform4f(b.u('uFlatten'), 0, 1, 0, 0);
    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    return b;
  }
  private put(p: Prog, d: Drawable): void {
    const gl = this.gl;
    gl.uniformMatrix4fv(p.u('uM'), false, d.model);
    gl.uniformMatrix4fv(p.u('uB'), false, d.bones ?? IDENT_BONES);
    gl.uniform1f(p.u('uGhost'), d.ghost ?? 0);
  }

  private drawSet(list: readonly Drawable[], v: ViewState, hold: readonly [number, number]): void {
    const gl = this.gl;
    const iw = this.inkWidth(v);
    const b = this.startBody(v, hold);
    const set = (d: Drawable): void => {
      this.put(b, d);
      gl.bindVertexArray(d.mesh.body);
    };
    // shadows on the ground first, each pixel once
    if (list.some((d) => d.shadow)) {
      gl.uniform1i(b.u('uMode'), 2);
      gl.uniform3f(b.u('uIsle'), ...this.isle);
      gl.uniform1f(b.u('uHull'), 0);
      gl.uniform4f(b.u('uFlatten'), ...(v.cam ?? FRONT).sun, 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      for (const d of list) {
        if (!d.shadow) continue;
        set(d);
        gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
      }
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.BLEND);
      gl.uniform4f(b.u('uFlatten'), 0, 1, 0, 0);
    }
    for (const d of list) {
      set(d);
      gl.uniform1i(b.u('uMode'), 1);
      gl.uniform1f(b.u('uHull'), iw);
      gl.cullFace(gl.FRONT);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
      gl.uniform1i(b.u('uMode'), 0);
      gl.uniform1f(b.u('uHull'), 0);
      gl.cullFace(gl.BACK);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    }
    const l = this.startLines(v);
    for (const d of list) {
      if (!d.mesh.lineCount) continue;
      this.put(l, d);
      this.lines(d.mesh);
    }
  }
  private startLines(v: ViewState): Prog {
    const gl = this.gl;
    const l = this.lineP;
    this.view(l, v);
    gl.uniform1f(l.u('uLine'), this.inkWidth(v));
    gl.uniform1f(l.u('uVeil'), 1);
    gl.disable(gl.CULL_FACE);
    return l;
  }
  private lines(m: GpuMesh): void {
    const gl = this.gl;
    gl.bindVertexArray(m.line);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.lineCount);
  }

  /** the depth of a list and nothing else, its ink too when wanted */
  private depthOf(list: readonly Drawable[], v: ViewState, ink: boolean): void {
    const gl = this.gl;
    const iw = this.inkWidth(v);
    const b = this.body;
    this.view(b, v);
    gl.uniform4f(b.u('uFlatten'), 0, 1, 0, 0);
    gl.enable(gl.CULL_FACE);
    // the ink shader is the short one
    gl.uniform1i(b.u('uMode'), 1);
    for (const d of list) {
      this.put(b, d);
      gl.bindVertexArray(d.mesh.body);
      gl.uniform1f(b.u('uHull'), 0);
      gl.cullFace(gl.BACK);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
      if (!ink) continue;
      gl.uniform1f(b.u('uHull'), iw);
      gl.cullFace(gl.FRONT);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    }
    if (!ink) return;
    const l = this.startLines(v);
    for (const d of list) {
      if (!d.mesh.lineCount) continue;
      this.put(l, d);
      this.lines(d.mesh);
    }
  }

  /** a crown somebody stands behind, or something that fades: its outer surface only, laid thinly over what is there */
  private veil(d: Drawable, v: ViewState, hold: readonly [number, number], paint: number, ink: number): void {
    const gl = this.gl;
    gl.colorMask(false, false, false, false);
    this.depthOf([d], v, false);
    gl.colorMask(true, true, true, true);
    const b = this.startBody(v, hold);
    this.put(b, d);
    gl.bindVertexArray(d.mesh.body);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(b.u('uMode'), 0);
    gl.uniform1f(b.u('uHull'), 0);
    gl.uniform1f(b.u('uVeil'), paint);
    gl.cullFace(gl.BACK);
    gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    gl.uniform1i(b.u('uMode'), 1);
    gl.uniform1f(b.u('uHull'), this.inkWidth(v));
    gl.uniform1f(b.u('uVeil'), ink);
    gl.cullFace(gl.FRONT);
    // inside the crown each ball had its own outline: only where nothing was inked yet
    gl.depthFunc(gl.LESS);
    gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    gl.depthFunc(gl.LEQUAL);
    if (d.mesh.lineCount) {
      const l = this.startLines(v);
      this.put(l, d);
      gl.uniform1f(l.u('uVeil'), ink);
      this.lines(d.mesh);
    }
    gl.disable(gl.BLEND);
  }

  private resolve(to: WebGLFramebuffer): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  private begin(): void {
    const gl = this.gl;
    this.vw = this.w;
    this.vh = this.h;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFb);
    gl.viewport(0, 0, this.w, this.h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  }

  /** draw one picture (w × h device px) into `this.canvas` */
  render(w: number, h: number, v: ViewState, people: readonly Drawable[], how: Shown = {}): void {
    const gl = this.gl;
    if (this.lost || !this.still || w < 1 || h < 1) return;
    this.resize(w, h, true);
    const c = v.cam ?? FRONT;
    this.sunMap(c);
    const thin = (i: number): number => how.veils?.[i] ?? 0;
    const solid = this.solid;
    solid.length = 0;
    solid.push({ mesh: this.still, model: IDENT });
    let key = `${v.x}|${v.y}|${v.scale}|${v.dpr}|${c.yaw}|${c.pitch}`;
    this.crowns.forEach((d, i) => {
      if (thin(i) > 0) key += `|${i}`;
      else solid.push(d);
    });
    if (how.moving) {
      this.begin();
      this.drawSet(solid, v, HOLD_WORLD);
    } else {
      if (key !== this.keptKey) {
        this.begin();
        this.drawSet(solid, v, HOLD_WORLD);
        this.resolve(this.keptFb);
        // … and its depth with the ink, so that people behind something never paint over its outline
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.depFb);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.depthOf(solid, v, true);
        this.keptKey = key;
      }
      this.begin();
      gl.depthFunc(gl.ALWAYS);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.keptP.p);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.depTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.keptCol);
      gl.uniform1i(this.keptP.u('uCol'), 0);
      gl.uniform1i(this.keptP.u('uDepth'), 1);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LEQUAL);
    }
    const whole = people.some((d) => d.fade) ? people.filter((d) => !d.fade) : people;
    if (whole.length) this.drawSet(whole, v, HOLD_MODEL);
    if (whole !== people) for (const d of people) if (d.fade && d.fade < 1) this.veil(d, v, HOLD_MODEL, 1 - d.fade, 1 - d.fade);
    this.crowns.forEach((d, i) => {
      const k = Math.min(1, thin(i));
      if (k > 0) this.veil(d, v, HOLD_WORLD, 1 + (VEIL_PAINT - 1) * k, 1 + (VEIL_INK - 1) * k);
    });
    this.present();
  }

  /**
   * Many small pictures on an empty ground at once (portraits, figures), drawn into `this.canvas`
   * (w × h). Needs no still world, and does without its buffers.
   */
  sheet(w: number, h: number, tiles: readonly Tile[]): void {
    if (this.lost || w < 1 || h < 1) return;
    this.resize(w, h, false);
    this.begin();
    for (const t of tiles) {
      this.vw = t.w;
      this.vh = t.h;
      this.gl.viewport(t.x, h - t.y - t.h, t.w, t.h);
      this.drawSet(t.list, t.view, HOLD_NONE);
    }
    this.present();
  }

  /** the finished picture into the canvas */
  private present(): void {
    const gl = this.gl;
    this.resolve(this.outFb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.copyP.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.outCol);
    gl.uniform1i(this.copyP.u('uCol'), 0);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  destroy(): void {
    for (const off of this.offs) off();
    clearTimeout(this.wait);
    this.onRestored = this.onFailed = null;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
