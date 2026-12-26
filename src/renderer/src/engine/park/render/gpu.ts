/**
 * The park's renderer (WebGL 2, no library). Draws into its own off-screen canvas; the engine
 * copies the picture to the page's canvas, so office and park can share one canvas element.
 *
 *   1. sun pass  — when the light turned (it turns with the viewer): how far the sun sees
 *      (shadow map of everything that stands still)
 *   2. still pass — once after the camera came to rest: ground, trees, furniture → a kept picture + depth
 *   3. each frame — the kept picture, then only the people and small animals (flat shadow on the
 *      ground, paint, ink hull, ink lines)
 *
 * So a frame in which somebody types costs a few small models, not the whole park. While the
 * camera moves (`moving: true`) everything is drawn directly, and nothing is kept. Both ways use the
 * same programs, so that the picture does not change when the camera comes to rest.
 *
 * Tree crowns are models of their own: one that hides somebody is left out of the kept picture and
 * laid over the people instead, washed thin around whoever is behind it (`veil`).
 *
 * Brush strokes belong to the things, not to the screen: each surface takes them from the nearest
 * of four fixed directions (`strokes`), the front view being the first choice.
 *
 * What makes it quick: chance numbers come from a small texture painted once by the very formula they
 * replace (`NOISE_FS`); every job has its own short program; the camera and all bones are sent once
 * per picture; and nothing is made, compiled or sent to the chip in the middle of a movement.
 */
import type { PhotoStripe } from '../../api';
import { NEARBY, RIM, type MeshData } from './mesher';
import { CORNER, packing, STROKE, type Ball, type Packed, type Surface } from './pack';
import { cross, FRONT, ident, norm, rgb, type Camera, type M4, type V3 } from './math';
import { HOLE, HOLES, type Thin } from '../view/veil';
import { APART, handsFree, JOINT, MAX_BONES, REACH } from './bones';
import { atOnce } from '../later';

const CE = Math.cos(FRONT.pitch).toFixed(8);
const SE = Math.sin(FRONT.pitch).toFixed(8);
/** the chance numbers: one per whole number from -NX/2, -NY/2 on */
const NX = 256;
const NY = 2048;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;
const EYE = `
layout(std140) uniform Eye {
  vec4 uR, uU, uF;   // right, up, into the picture
  vec4 uCam;         // picture centre x, y, world -> clip x, y
  vec4 uSun;         // toward the sun; a point of its map where that is finest
  vec4 uPen;         // width of the ink (world), how much of the finest strokes, a pixel (world), how much of the sun map is in use
  vec4 uIsle;        // half sizes and exponent of the ground: no shadow beyond it; how much softer the shade is close by
  mat4 uSunM;
};
vec4 project(vec3 w){
  return vec4((dot(w, uR.xyz) - uCam.x) * uCam.z, (dot(w, uU.xyz) - uCam.y) * uCam.w, dot(w, uF.xyz) / 70.0, 1.0);
}
`;
/** so many equal things are drawn in one go; their places take as much room as the bones of four people */
const TOGETHER = 64;
/**
 * Where a point of the model is; bones as three rows each, the model's own place already in them.
 * Equal things drawn in one go have one bone each: the first thing the first one, and so on
 */
const table = (l: readonly (readonly [number, number, number, number])[]): string => `vec4[${JOINT.length}](${l.map((v) => `vec4(${v.map((n) => n.toFixed(6)).join(', ')})`).join(', ')})`;
const PLACE = `
#ifdef BONES
// bones.ts: where a bone begins in the space of the one before it, and the sine it is turned by
const vec4 JOINT[${JOINT.length}] = ${table(JOINT.map((j) => [...j.at, Math.sin(j.turn * APART)]))};
const int BEFORE[${JOINT.length}] = int[${JOINT.length}](${JOINT.map((j) => j.before).join(', ')});
vec3 turned(vec3 p, float s){ float c = sqrt(1.0 - s * s); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
layout(std140) uniform Bones { vec4 b[${TOGETHER * 3}]; };
#ifdef LINE
uniform int uMany; // the card counts lines here, and each line comes once for every one of so many things
#define THING (gl_InstanceID % uMany)
#else
#define THING gl_InstanceID
#endif
int rows(float bone){ return (int(bone + 0.5) + THING) * 3; }
vec3 place(vec3 p, int i){ vec4 q = vec4(p, 1.0); return vec3(dot(b[i], q), dot(b[i + 1], q), dot(b[i + 2], q)); }
vec3 swing(vec3 n, int i){ return vec3(dot(b[i].xyz, n), dot(b[i + 1].xyz, n), dot(b[i + 2].xyz, n)); }
// par: bone, and how much (of 255) of the way it goes along with the bone before it
vec3 bent(vec3 p, vec2 par){
  vec3 w = place(p, rows(par.x));
  if (par.y < 0.5) return w;
  int k = int(par.x + 0.5);
  return mix(w, place(turned(p, JOINT[k].w) + JOINT[k].xyz, (BEFORE[k] + THING) * 3), par.y / 255.0);
}
vec3 leant(vec3 n, vec2 par){
  vec3 w = swing(n, rows(par.x));
  if (par.y < 0.5) return w;
  int k = int(par.x + 0.5);
  return mix(w, swing(turned(n, JOINT[k].w), (BEFORE[k] + THING) * 3), par.y / 255.0);
}
#else
#define bent(p, par) (p)
#define leant(n, par) (n)
#define rows(bone) 0
#define place(p, i) (p)
#define swing(n, i) (n)
#endif
`;

/**
 * What stands still, but for a breath of wind: how far it goes (x, z) at one height, that height, and one over
 * the way up to there. The foot stays; the shade is that of the thing at rest. The water itself does not go
 * anywhere (a height below -10): its lighter places do
 */
const SWAY = `
#ifndef BONES
uniform vec4 uSway;
vec3 swayed(vec3 p){
  float k = uSway.z < -10.0 ? 0.0 : max(p.y - uSway.z, 0.0) * uSway.w;
  p.xz += uSway.xy * (k * k);
  return p;
}
#else
#define swayed(p) (p)
#endif
`;

const BODY_VS = `${HEAD}${EYE}${PLACE}${SWAY}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=3) in vec4 aCol;
layout(location=4) in vec4 aPar;
out vec3 vN; out vec3 vW; out vec3 vC; flat out float vFlat; flat out float vPaint;
#ifdef BONES
out vec3 vT; out vec3 vTN; // place and normal in the model itself: what the strokes hold on to
#else
invariant gl_Position;
#endif
void main(){
  vec3 w = bent(aPos, aPar.zw);
  vN = leant(aNor, aPar.zw);
#ifdef BONES
  vT = aPos + vec3(0.37, 0.61, 0.23) * aPar.z; vTN = aNor;
#endif
  vW = w; vC = aCol.rgb; vFlat = aPar.x; vPaint = aPar.y;
  gl_Position = project(swayed(w));
}`;

/** the same shape once more, grown a little: its outline */
const HULL_VS = `${HEAD}${EYE}${PLACE}${SWAY}
layout(location=0) in vec3 aPos;
layout(location=2) in vec4 aHull;
layout(location=3) in vec4 aCol;
layout(location=4) in vec4 aPar;
out vec3 vC;
#ifdef WASHED
out vec3 vW;
#endif
void main(){
  float grow = aCol.a;
  if (grow < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 w = swayed(bent(aPos, aPar.zw));
  vec3 h = leant(aHull.xyz, aPar.zw);
  vec2 s = vec2(dot(h, uR.xyz), dot(h, uU.xyz));
  float l = length(s);
  if (l > 1e-4) s /= l;
  w += (uR.xyz * s.x + uU.xyz * s.y) * uPen.x * 0.72 * grow + uF.xyz * 0.025;
#ifdef WASHED
  vW = w;
#endif
  // warm black, with a little of the colour it runs along
  vC = mix(vec3(0.27, 0.23, 0.205), aCol.rgb * 0.46, 0.5);
  gl_Position = project(w);
}`;

/** thin places of a crown (view/veil.ts) */
const WASH = `
#ifdef WASHED
uniform vec4 uHoles[${HOLES}];
uniform int uHoleN;
uniform float uThin;      // what is left where it is thinnest
float wash(vec3 w){
  vec3 p = vec3(dot(w, uR.xyz), dot(w, uU.xyz), dot(w, uF.xyz));
  float k = 0.0;
  for (int i = 0; i < uHoleN; i++) {
    vec4 h = uHoles[i];
    float far = length((p.xy - h.xy) / vec2(${HOLE.x.toFixed(3)}, ${HOLE.y.toFixed(3)}));
    k = max(k, h.w * (1.0 - smoothstep(0.85, 1.6, far)) * step(p.z, h.z));
  }
  return mix(1.0, uThin, k);
}
#endif
`;

const BODY_FS = `${HEAD}precision highp sampler2DShadow;
${EYE}
in vec3 vN; in vec3 vW; in vec3 vC; flat in float vFlat; flat in float vPaint;
#ifdef BONES
in vec3 vT; in vec3 vTN;
#else
#define vT vW
#define vTN vN
#endif
uniform vec2 uHold;      // the side of the model its strokes were made for (x, z); 0: they lie on the picture
uniform vec2 uGhost;     // washed out toward paper (a person who may not be there); there = 1, less = seen through
uniform sampler2D uNoise;
uniform sampler2DShadow uSunMap;
${WASH}
out vec4 o;
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
// the chance number of a whole place, and between two neighbours of a row
float chance(vec2 at){ return textureLod(uNoise, (at + vec2(${NX / 2}.5, ${NY / 2}.5)) * vec2(${(1 / NX).toFixed(10)}, ${(1 / NY).toFixed(12)}), 0.0).r; }
float vn(vec2 p){ vec2 i = floor(p), f = p - i; return chance(i + f*f*(3.0-2.0*f)); }
// one layer of brush dabs: long strokes along angle a that run into each other; -0.5..0.5
float dabs_(vec2 p, float a, float w, float seed){
  float c = cos(a), s = sin(a);
  vec2 q = vec2(p.x*c + p.y*s, -p.x*s + p.y*c) / w;
  q.y += (vn(vec2(q.x * 0.35, seed)) - 0.5) * 0.9;
  // slanted against each other, so that no two of them end in one line; firm along their sides, soft where they end
  vec2 p2 = vec2(q.x * 0.21 + q.y * 0.37, q.y + seed), i = floor(p2), f = p2 - i;
  float v = chance(i + vec2(smoothstep(0.0, 0.7, f.x), smoothstep(0.18, 0.82, f.y))) - 0.5;
  float bristle = (vn(vec2(q.x * 0.45, q.y * 7.0 + seed)) - 0.5) * uPen.y;
  return v + bristle * 0.4;
}
// the strokes as seen from one side (h) of the model, looking down 34 degrees
vec2 from(vec2 h){ return vec2(dot(vT.xz, vec2(h.y, -h.x)), ${CE} * vT.y - ${SE} * dot(vT.xz, h)); }
float facing(vec3 n, vec2 h){ return abs(${CE} * dot(n.xz, h) + ${SE} * n.y); }
/**
 * Strokes of a surface: from the front wherever that does not stretch them, else from the best of
 * the three other sides, with a soft change between them on round things and none on flat ones.
 */
float strokes(vec3 n, float a, float w, float seed){
#ifdef BONES
  if (uHold == vec2(0.0)) return dabs_(vec2(dot(vW, uR.xyz), dot(vW, uU.xyz)), a, w, seed);
#endif
  float f0 = facing(n, uHold);
  float k0 = vFlat > 0.5 ? step(0.4, f0) : smoothstep(0.38, 0.52, f0);
  float d = k0 > 0.0 ? dabs_(from(uHold), a, w, seed) * k0 : 0.0;
  if (k0 < 1.0) {
    vec2 h1 = vec2(uHold.y, -uHold.x);
    float f1 = facing(n, h1), f2 = facing(n, -uHold), f3 = facing(n, -h1);
    float m = max(f1, max(f2, f3));
    vec3 k = max(vec3(f1, f2, f3) - m + (vFlat > 0.5 ? 0.0001 : 0.1), 0.0);
    k *= (1.0 - k0) / (k.x + k.y + k.z);
    if (k.x > 0.0) d += dabs_(from(h1), a, w, seed) * k.x;
    if (k.y > 0.0) d += dabs_(from(-uHold), a, w, seed) * k.y;
    if (k.z > 0.0) d += dabs_(from(-h1), a, w, seed) * k.z;
  }
  return d;
}
// 0 = in the sun: four soft looks at the map, together as wide as three by three of its points
float four(vec3 p, float apart){
  vec4 t = (p.xyxy + apart * uSun.w * vec4(-1.0, -1.0, 1.0, 1.0)) * uPen.w;
  return 0.25 * (textureLod(uSunMap, vec3(t.xy, p.z), 0.0) + textureLod(uSunMap, vec3(t.zy, p.z), 0.0)
    + textureLod(uSunMap, vec3(t.xw, p.z), 0.0) + textureLod(uSunMap, vec3(t.zw, p.z), 0.0));
}
// how much points of the map so far away count in one direction: as in the four looks … and as in a tent six points wide
vec3 much(vec3 d){
  return mix(0.5 * (max(1.0 - abs(d - 0.75), 0.0) + max(1.0 - abs(d + 0.75), 0.0)), (3.0 - abs(d)) / 9.0, uIsle.w);
}
// So close that single points would show as steps along an edge: nine looks between two points each, twice as
// wide. Only near an edge: where four looks further apart all say the same, that is the answer
float wide(vec3 p){
  float all = four(p, 1.5 / uPen.w);
  if (all == 0.0 || all == 1.0) return all;
  vec2 q = p.xy * uPen.w / uSun.w - 0.5, b = floor(q), f = q - b;
  const vec3 at = vec3(-2.0, 0.0, 2.0);
  vec3 xa = much(f.x - at), xb = much(f.x - at - 1.0), ya = much(f.y - at), yb = much(f.y - at - 1.0);
  vec3 mx = xa + xb, my = ya + yb;
  vec3 x = (b.x + 0.5 + at + xb / mx) * uSun.w, y = (b.y + 0.5 + at + yb / my) * uSun.w;
  return my.x * dot(mx, vec3(textureLod(uSunMap, vec3(x.x, y.x, p.z), 0.0), textureLod(uSunMap, vec3(x.y, y.x, p.z), 0.0), textureLod(uSunMap, vec3(x.z, y.x, p.z), 0.0)))
    + my.y * dot(mx, vec3(textureLod(uSunMap, vec3(x.x, y.y, p.z), 0.0), textureLod(uSunMap, vec3(x.y, y.y, p.z), 0.0), textureLod(uSunMap, vec3(x.z, y.y, p.z), 0.0)))
    + my.z * dot(mx, vec3(textureLod(uSunMap, vec3(x.x, y.z, p.z), 0.0), textureLod(uSunMap, vec3(x.y, y.z, p.z), 0.0), textureLod(uSunMap, vec3(x.z, y.z, p.z), 0.0)));
}
float shade(vec3 w, vec3 n){
  vec3 p = (uSunM * vec4(w + n * 0.07 + uSun.xyz * 0.03, 1.0)).xyz * 0.5 + 0.5;
  p.z -= 0.0012;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
  return 1.0 - (uIsle.w > 0.0 ? wide(p) : four(p, 0.75));
}
#ifdef LEVEL
uniform vec4 uSway;
// what lies level in the park, most of the picture: the lawn, water, ways, blankets. Without a single
// branch: a small card works on far more pixels at once then
void main(){
  bool lawn = vPaint > 0.5 && vPaint < 1.5, water = vPaint > 1.5 && vPaint < 2.5, sand = vPaint > 4.5;
  vec3 c = vC;
  // the lawn: patches of a lighter and a deeper green with soft watercolour edges
  float a = vn(water ? (vW.xz - uSway.xy) * 0.8 + 5.0 : vW.xz * 0.23 + 3.1);
  float b = a * 0.65 + vn(vW.xz * 0.61 + 9.0) * 0.35;
  c = mix(c, c * vec3(0.90, 0.945, 0.86), lawn ? smoothstep(0.47, 0.56, b) : 0.0);
  c = mix(c, c * vec3(1.055, 1.03, 0.98), lawn ? 1.0 - smoothstep(0.30, 0.40, b) : 0.0);
  c = mix(c, c * vec3(0.86, 0.94, 0.98), water ? smoothstep(0.45, 0.6, a) : 0.0);
  c *= 1.0 + dabs_(from(uHold), lawn ? 0.42 : -0.42, lawn ? 0.26 : sand ? 0.34 : 0.1, lawn ? 2.0 : 0.0) * (lawn ? 0.008 : water ? 0.0 : sand ? 0.012 : 0.015);
  // sand: fine specks, a darker one here and there
  float speck = vn(vW.xz * 38.0);
  c *= 1.0 - (sand ? (smoothstep(0.88, 0.94, speck) * 0.018 - smoothstep(0.86, 0.94, 1.0 - speck) * 0.008) * uPen.y : 0.0);
  float away = 1.0 - smoothstep(0.08, 0.2, uSun.y);
  float g = max(away * 0.82, shade(vW, vec3(0.0, 1.0, 0.0)) * (1.0 - away) * 0.86);
  // clean shade: grass stays green in it, sand turns to lavender
  c *= mix(vec3(1.0), lawn ? vec3(0.725, 0.825, 0.755) : water ? vec3(0.75, 0.84, 0.94) : vec3(0.80, 0.785, 0.915), g);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}
#else
void main(){
  vec3 n = normalize(vN);
#ifdef BONES
  vec3 tn = uHold == vec2(0.0) ? n : normalize(vTN);
#else
  vec3 tn = n;
#endif
  vec3 c = vC;
  float brush = 0.0;
  if (vPaint < 2.5 || vPaint > 3.5) {
    bool wood = vPaint > 3.5 && vPaint < 4.5;
    float ndl = dot(n, uSun.xyz);
    float soft = 1.0 - vFlat;
    float away = 1.0 - smoothstep(mix(0.08, -0.12, soft), mix(0.2, 0.42, soft), ndl);
    float lit = smoothstep(mix(0.6, 0.62, soft), mix(0.7, 0.95, soft), ndl);
    float ang = vFlat > 0.5 ? (tn.y > 0.5 ? -0.42 : 1.5708) : 0.9;
    float seed = vFlat > 0.5 ? floor(tn.x * 2.0 + tn.z * 5.0) : 4.0;
    brush = strokes(tn, wood && (vFlat < 0.5 || tn.y < 0.5) ? 1.5708 : wood ? 0.0 : ang, wood ? 0.035 : vFlat > 0.5 ? 0.1 : 0.085, seed);
#ifdef BONES
    c *= 1.0 + brush * 0.03; // people and what they hold: clean colour
#else
    c *= 1.0 + brush * (wood ? 0.04 : 0.012); // clean colour; the strokes only just show on wood
#endif
    c = mix(c, vec3(1.0, 0.975, 0.90), 0.13 * lit * soft);
    float g = away * 0.82;
    if (away < 0.99) g = max(g, shade(vW, n) * (1.0 - away) * 0.86);
#ifdef BONES
    c *= mix(vec3(1.0), vec3(0.85, 0.835, 0.905), g);
#else
    c *= mix(vec3(1.0), vec3(0.78, 0.80, 0.885), g);
#endif
  }
  c = mix(c, vec3(0.98, 0.97, 0.94), uGhost.x * 0.45);
  o = vec4(clamp(c, 0.0, 1.0), 1.0) * uGhost.y;
#ifdef WASHED
  // a glaze: where it is thin, the colour stays in the strokes
  float left = wash(vW);
  o *= left + (1.0 - left) * clamp(-brush * 0.8, -0.14, 0.26);
#endif
}
#endif`;

const INK_FS = `${HEAD}${EYE}
in vec3 vC;
uniform vec2 uGhost;
#ifdef WASHED
in vec3 vW;
#endif
#ifdef LINE
in vec2 vE;
#endif
${WASH}
out vec4 o;
void main(){
  o = vec4(mix(vC, vec3(0.98, 0.97, 0.94), uGhost.x * 0.45), 1.0) * uGhost.y;
#ifdef LINE
  // how much of the pixel the line covers: worked out, so that a thin line does not tremble when it creeps
  float cover = min(vE.y + 0.5 - abs(vE.x), 1.0);
  if (cover <= 0.0) discard;
  o *= cover;
#endif
#ifdef WASHED
  o *= wash(vW);
#endif
}`;

const LINE_VS = `${HEAD}${EYE}${PLACE}${SWAY}
layout(location=0) in vec2 aQ;   // 0..1 along, -1..1 across
layout(location=1) in vec3 aA;
layout(location=2) in vec3 aB;
layout(location=3) in vec4 aCol;
layout(location=4) in vec4 aPar; // width at a, at b (64ths of a CSS px), bone, 1 = with a soft edge
layout(location=5) in float aSeed;
out vec3 vC;
out vec2 vE; // px from the middle of the line, px to its edge
#ifdef WASHED
out vec3 vW;
#endif
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
void main(){
  int i = rows(aPar.z);
  vec3 a = swayed(place(aA, i)), b = swayed(place(aB, i));
  vec2 pa = vec2(dot(a, uR.xyz), dot(a, uU.xyz)), pb = vec2(dot(b, uR.xyz), dot(b, uU.xyz));
  vec2 d = pb - pa; float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  vec2 nn = vec2(-d.y, d.x);
  // the pen presses unevenly
  float press = 0.94 + 0.12 * h11(mod(aSeed, ${RIM}.0) + aQ.x * 3.0);
  float w = mix(aPar.x, aPar.y, aQ.x) * ${1 / 64} * uPen.x * 0.78 * press * 0.5;
  if (aSeed < 0.0) w *= smoothstep(0.0068, 0.004, uPen.z);
  // half a pixel more on both sides, for the soft edge; and the strip is wider still, so that its own
  // edge never cuts a pixel that gets ink: the card keeps the four points of a cut pixel apart from then
  // on, and to lay ink over those took four times as long as to draw the lines
  float soft = uPen.z * aPar.w, half_ = w, end = (w + 0.5 * soft) * 0.6;
  w += w > 0.0 ? 1.25 * soft : 0.0;
  // without one it is all there, also where the middle of a pixel lies beside it
  vE = soft > 0.0 ? vec2(aQ.y * w, half_) / soft : vec2(0.0, 1.0);
  vec3 p = mix(a, b, aQ.x);
  vec2 off = nn * aQ.y * w + d * (aQ.x * 2.0 - 1.0) * end;
  p += uR.xyz * off.x + uU.xyz * off.y - uF.xyz * (aSeed > ${RIM}.0 ? 0.12 : 0.02);
#ifdef WASHED
  vW = p;
#endif
  vC = aCol.rgb;
  gl_Position = project(p);
}`;

/** a model laid on the ground along the light: only where that is … */
const CAST_VS = `${HEAD}${EYE}${PLACE}
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aBone;
void main(){
  vec3 w = bent(aPos, aBone.xy);
  w -= uSun.xyz * (max(w.y, 0.0) / uSun.y);
  w.y = 0.03;
  gl_Position = project(w);
}`;
/** … and the shade itself, once over the whole ground */
const SHADE_VS = `${HEAD}${EYE}
out vec2 vG;
void main(){
  vG = (vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0) * uIsle.xy;
  gl_Position = project(vec3(vG.x, 0.03, vG.y));
}`;
const SHADE_FS = `${HEAD}${EYE}
in vec2 vG; out vec4 o;
void main(){
  if (pow(abs(vG.x) / uIsle.x, uIsle.z) + pow(abs(vG.y) / uIsle.y, uIsle.z) > 0.985) discard;
  // laid over what is there like a glaze, so that people cast the same clean shade as trees
  o = vec4(0.775, 0.795, 0.865, 1.0);
}`;

const SUN_VS = `${HEAD}${EYE}
layout(location=0) in vec3 aPos;
void main(){ gl_Position = uSunM * vec4(aPos, 1.0); }`;
const DEPTH_VS = `${HEAD}${EYE}${SWAY}
layout(location=0) in vec3 aPos;
invariant gl_Position;
void main(){ gl_Position = project(swayed(aPos)); }`;
const NONE_FS = `${HEAD}void main(){}`;

const QUAD_VS = `${HEAD}
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const KEPT_FS = `${HEAD}
uniform sampler2D uCol; uniform highp sampler2D uDepth; out vec4 o;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); o = texelFetch(uCol, p, 0); gl_FragDepth = texelFetch(uDepth, p, 0).r; }`;
const NOISE_FS = `${HEAD}
out vec4 o;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){ o = vec4(h21(floor(gl_FragCoord.xy) - vec2(${NX / 2}.0, ${NY / 2}.0))); }`;

interface Prog {
  p: WebGLProgram;
  hold: WebGLUniformLocation | null;
  ghost: WebGLUniformLocation | null;
  holes: WebGLUniformLocation | null;
  holeN: WebGLUniformLocation | null;
  thin: WebGLUniformLocation | null;
  many: WebGLUniformLocation | null;
  sway: WebGLUniformLocation | null;
}
/** one job for things that stand still, and for things with bones */
interface Pair {
  still: Prog;
  bones: Prog;
}
/** the painted surfaces of a model on the card */
interface Skin {
  /** corners of its triangles; the round ones come first: only they have an outline; then what lies level */
  count: number;
  round: number;
  level: number;
  /** so many at the start and at the end are things that are not always in the hands (`MeshData.held`) */
  held: readonly [number, number];
  /** kinds of their corner numbers */
  type: number;
  bareType: number;
  body: WebGLVertexArrayObject;
  /** places and bones alone */
  bare: WebGLVertexArrayObject;
}
export interface GpuMesh {
  near: Skin;
  /** the same with fewer corners, where they would be closer together than anybody sees (mesher.ts) */
  afar: Skin;
  /** dark lines, laid over the picture with soft edges; and pale marks, painted into it */
  inkCount: number;
  markCount: number;
  /** so many at the end of the ink, and of the marks, are on such things */
  heldLines: readonly [number, number];
  ink: WebGLVertexArrayObject;
  mark: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  /** a ball around its corners (of people it means nothing: their bones move them) */
  ball: Ball;
}
export interface Drawable {
  mesh: GpuMesh;
  model: M4;
  /** none: a thing in one piece, all of it on bone 0 */
  bones?: Float32Array;
  shadow?: boolean;
  /** lies flat on the ground: the shade of the others falls on it */
  mat?: boolean;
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
  /** share of the picture's pixels that are drawn, while moving (1) */
  share?: number;
  /** how much of the finest strokes, 0 … 1 */
  fine?: number;
  /** the thin places of each crown of `setStill` */
  thin?: readonly Thin[];
  /** a breath of wind goes over the island: four numbers for each of the `loose` things of `setStill` (`SWAY`); null: nothing moves */
  sway?: Float32Array | null;
  /** the colour behind everything; none: nothing there */
  paper?: string;
  /** drawn, but not into the canvas */
  unseen?: boolean;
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
/** in place of the crowns that are thin (`keptOf`): all of them are left out */
const LIVE = -1;
/** a height below this in `Shown.sway`: the thing itself does not go anywhere (`SWAY`) */
const STAYS = -10;
/** a crown where it is thinnest: what is left of its paint and of its ink */
const VEIL_PAINT = 0.1;
const VEIL_INK = 0.34;
/** points of the sun map across, the most and the least; between them one for each pixel, in steps */
const SUN = 2048;
const SUN_LEAST = 1024;
const SUN_STEP = 128;
/** where a point of it is so many px of the picture the shade begins to be softer, and is */
const SOFTER = [1.35, 1.8] as const;
/** floats of the camera block, and of one bone (three rows) */
const EYE_SIZE = 44;
const BONE = 12;
/** in the stencil: somebody stands here (1: a shadow lies here) */
const STANDS = 2;
/** what lies in the sun, as the sun sees it */
interface Sun {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  /** its size; 0: gone for now (`rest`) */
  n: number;
  /** so many of its points are in use, from the first corner on */
  used: number;
  m: Float32Array;
  /** the camera it was made for */
  yaw: number;
}
/** what is drawn in one go: a person, something that fades, or equal things */
interface Lot {
  mesh: GpuMesh;
  shadow: boolean;
  mat: boolean;
  ghost: number;
  fade: number;
  /** somebody without anything of `MeshData.held` */
  free: boolean;
  /** which bone is its first */
  at: number;
  of: Drawable[];
}

const IDENT = ident();
/** a wind takes nothing further than this from where it stands (m) */
const SWAY_OUT = 0.5;
/** ink may stick out of the ball around a crown (m) */
const INK_OUT = 0.1;

/**
 * Rows of a large picture that are painted at once. All of it in one go holds up the card, and with it
 * everything on the screen, for longer than one picture of the display; more parts would mean the whole
 * park once more for each
 */
const STRIPE = 180;

/** a lost context normally comes back at once; after this long it will not */
const RESTORE_MS = 6000;

export class Gpu {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  // one program per job; those for things that stand still are made with the first of them
  private body!: Pair;
  private level!: Prog;
  private hull!: Pair;
  private line!: Pair;
  private cast!: Prog;
  private shade!: Prog;
  private washedBody!: Prog;
  private washedHull!: Prog;
  private washedLine!: Prog;
  private depthP!: Prog;
  private sunP!: Prog;
  private keptP!: Prog;
  private quad!: WebGLBuffer;
  private empty!: WebGLVertexArrayObject;
  private eyeBuf!: WebGLBuffer;
  private readonly eyeData = new Float32Array(EYE_SIZE);
  private boneBuf!: WebGLBuffer;
  private boneData = new Float32Array(0);
  /** the lots of this picture, the first `lotN`; kept from picture to picture */
  private readonly lots: Lot[] = [];
  private lotN = 0;
  /** what the buffers were made for: `kept` = with the still picture */
  private w = 0;
  private h = 0;
  private kept = false;
  /** the picture is one from further away: with the models made for that */
  private afar = false;
  /** px of the part that is drawn this time */
  private vw = 0;
  private vh = 0;
  private samples = 4;
  private msFb!: WebGLFramebuffer;
  private msCol!: WebGLRenderbuffer;
  private msDep!: WebGLRenderbuffer;
  private keptFb!: WebGLFramebuffer;
  private keptCol!: WebGLTexture;
  private depFb!: WebGLFramebuffer;
  private depTex!: WebGLTexture;
  /** only for a driver that will not smooth straight into the canvas */
  private outFb: WebGLFramebuffer | null = null;
  private outCol: WebGLTexture | null = null;
  private direct: boolean | null = null;
  private noise!: WebGLTexture;
  private sun!: Sun;
  private radius = 1;
  private still: Drawable | null = null;
  /** the crowns, then what else a wind moves */
  private crowns: Drawable[] = [];
  /** those of them that are drawn anew in every picture, while there is wind */
  private readonly live: Drawable[] = [];
  /** what the kept picture shows then: with the water at rest, or the stones around it would end against the lawn below */
  private readonly under: Drawable[] = [];
  private wind: Float32Array | null = null;
  /** what only the sun sees */
  private shut: GpuMesh | null = null;
  /** the still park as one list, without the crowns that are washed thin or outside the window */
  private readonly solid: Drawable[] = [];
  /** the people who may be in the window */
  private readonly seen: Drawable[] = [];
  /** what the kept picture shows; scale 0: nothing yet */
  private readonly keptOf = { x: 0, y: 0, scale: 0, dpr: 0, yaw: 0, pitch: 0, crowns: 0, paper: '' };
  private isle: V3 = [1, 1, 2];
  private readonly paper: [number, number, number, number] = [0, 0, 0, 0];
  private paperOf = '';
  private readonly part = { w: 0, h: 0 };
  /** counts the contexts: what was made in one that is gone is of no use in the next */
  private life = 0;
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

  // ------------------------------------------------------------------ programs, buffers, models

  /** all at once, so that the driver may work on them side by side */
  private progs(...list: readonly (readonly [vs: string, fs: string, ...set: string[]])[]): Prog[] {
    const gl = this.gl;
    const made = list.map(([vs, fs, ...set]) => {
      const p = gl.createProgram();
      const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const;
      const shaders = parts.map(([type, src]) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src.replace(HEAD, HEAD + set.map((n) => `#define ${n}\n`).join('')));
        gl.compileShader(s);
        gl.attachShader(p, s);
        return s;
      });
      gl.linkProgram(p);
      return { p, shaders };
    });
    return made.map(({ p, shaders }) => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`park program: ${gl.getProgramInfoLog(p) ?? ''} ${shaders.map((s) => gl.getShaderInfoLog(s) ?? '').join(' ')}`);
      for (const s of shaders) gl.deleteShader(s);
      const at = (n: string): WebGLUniformLocation | null => gl.getUniformLocation(p, n);
      gl.useProgram(p);
      gl.uniform1i(at('uSunMap'), 0);
      gl.uniform1i(at('uNoise'), 1);
      gl.uniform1i(at('uCol'), 2);
      gl.uniform1i(at('uDepth'), 3);
      gl.uniform2f(at('uGhost'), 0, 1);
      gl.uniform1i(at('uMany'), 1);
      for (const [i, n] of ['Eye', 'Bones'].entries()) {
        const b = gl.getUniformBlockIndex(p, n);
        if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, b, i);
      }
      return { p, hold: at('uHold'), ghost: at('uGhost'), holes: at('uHoles'), holeN: at('uHoleN'), thin: at('uThin'), many: at('uMany'), sway: at('uSway') };
    });
  }

  private init(): void {
    const gl = this.gl;
    this.life++;
    // Which corner of a triangle its `flat` numbers come from: all three have the same ones (corners.test.ts), so no
    // pixel depends on it. But with the last corner, as WebGL begins, Direct3D needs a step of its own for every
    // painted triangle, a third of a millisecond a picture; with the first one it needs none
    const flat = gl.getExtension('WEBGL_provoking_vertex') as { FIRST_VERTEX_CONVENTION_WEBGL: number; provokingVertexWEBGL(which: number): void } | null;
    flat?.provokingVertexWEBGL(flat.FIRST_VERTEX_CONVENTION_WEBGL);
    const [body, hull, line, cast, shade, noise] = this.progs([BODY_VS, BODY_FS, 'BONES'], [HULL_VS, INK_FS, 'BONES'], [LINE_VS, INK_FS, 'BONES', 'LINE'], [CAST_VS, NONE_FS, 'BONES'], [SHADE_VS, SHADE_FS], [QUAD_VS, NOISE_FS]);
    this.body = { still: body!, bones: body! };
    this.hull = { still: hull!, bones: hull! };
    this.line = { still: line!, bones: line! };
    this.cast = cast!;
    this.shade = shade!;
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.empty = gl.createVertexArray();
    this.eyeBuf = gl.createBuffer();
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.eyeBuf);
    gl.bufferData(gl.UNIFORM_BUFFER, this.eyeData.byteLength, gl.DYNAMIC_DRAW);
    this.boneBuf = gl.createBuffer();
    this.boneData = new Float32Array(0);
    this.msFb = gl.createFramebuffer();
    this.msCol = gl.createRenderbuffer();
    this.msDep = gl.createRenderbuffer();
    this.keptFb = gl.createFramebuffer();
    this.keptCol = gl.createTexture();
    this.depFb = gl.createFramebuffer();
    this.depTex = gl.createTexture();
    this.outFb = this.outCol = null;
    this.direct = null;
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    this.w = this.h = 0;
    this.kept = false;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.chances(noise!);
    // no sun map yet: everything is outside of it, so nothing stands in the shade
    this.sun = this.newSun(1);
    this.keptOf.scale = 0;
    this.still = null;
    this.shut = null;
    this.crowns = [];
  }

  /** the chance numbers, painted once by their formula */
  private chances(p: Prog): void {
    const gl = this.gl;
    this.noise = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, NX, NY);
    this.look(gl.LINEAR, gl.REPEAT);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.noise, 0);
    gl.viewport(0, 0, NX, NY);
    for (const k of [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.STENCIL_TEST]) gl.disable(k);
    gl.useProgram(p.p);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteProgram(p.p);
  }
  private look(filter: number, wrap: number): void {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }
  private newSun(n: number): Sun {
    const m = new Float32Array(16);
    m[12] = 9;
    m[15] = 1;
    const was = this.sun;
    const sun = (this.sun = { tex: this.gl.createTexture(), fb: this.gl.createFramebuffer(), n, used: n, m, yaw: NaN });
    this.sunSize(n);
    if (was) this.sun = was;
    return sun;
  }
  private sunSize(n: number): void {
    const { gl, sun } = this;
    sun.n = sun.used = n;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sun.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, n, n, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    this.look(gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sun.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sun.tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }

  mesh(d: MeshData | Packed): GpuMesh {
    const gl = this.gl;
    const p = 'strokes' in d ? d : atOnce(packing(d));
    const { strokes, lines: total, dark } = p;
    const buffers: WebGLBuffer[] = [];
    const buffer = (target: number, data: ArrayBufferView): void => {
      const b = gl.createBuffer();
      buffers.push(b);
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
    };
    const part = (i: number, n: number, type: number, normed: boolean, stride: number, at: number): void => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, type, normed, stride, at);
    };
    // short numbers where they do
    const pack = ({ verts, index }: Surface['bare'], words: number): number => {
      const small = verts.length / words < 65536;
      buffer(gl.ARRAY_BUFFER, verts);
      buffer(gl.ELEMENT_ARRAY_BUFFER, small ? new Uint16Array(index) : index);
      return small ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT;
    };
    const skin = (s: Surface): Skin => {
      const body = gl.createVertexArray();
      gl.bindVertexArray(body);
      const type = pack(s.corners, CORNER / 4);
      part(0, 3, gl.FLOAT, false, CORNER, 0);
      part(1, 3, gl.SHORT, true, CORNER, 12);
      part(2, 4, gl.BYTE, true, CORNER, 20);
      part(3, 4, gl.UNSIGNED_BYTE, true, CORNER, 24);
      part(4, 4, gl.UNSIGNED_BYTE, false, CORNER, 28);
      const bare = gl.createVertexArray();
      gl.bindVertexArray(bare);
      const bareType = pack(s.bare, 4);
      part(0, 3, gl.FLOAT, false, 16, 0);
      part(1, 4, gl.UNSIGNED_BYTE, false, 16, 12);
      return { count: s.count, round: s.round, level: s.level, held: s.held, type, bareType, body, bare };
    };
    const near = skin(p);
    const afar = p.afar ? skin(p.afar) : near;
    gl.bindVertexArray(null);
    buffer(gl.ARRAY_BUFFER, strokes);
    const lb = buffers[buffers.length - 1]!;
    const lines = (from: number): WebGLVertexArrayObject => {
      const a = gl.createVertexArray();
      const o = from * STROKE;
      gl.bindVertexArray(a);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      part(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, lb);
      part(1, 3, gl.FLOAT, false, STROKE, o);
      part(2, 3, gl.FLOAT, false, STROKE, o + 12);
      part(3, 4, gl.UNSIGNED_BYTE, true, STROKE, o + 24);
      part(4, 4, gl.UNSIGNED_BYTE, false, STROKE, o + 28);
      part(5, 1, gl.FLOAT, false, STROKE, o + 32);
      for (let i = 1; i < 6; i++) gl.vertexAttribDivisor(i, 1);
      return a;
    };
    const ink = lines(0);
    const mark = lines(dark);
    gl.bindVertexArray(null);
    return { near, afar, inkCount: dark, markCount: total - dark, heldLines: p.heldLines, ink, mark, buffers, ball: p.ball };
  }

  free(m: GpuMesh): void {
    const gl = this.gl;
    for (const v of [m.near.body, m.near.bare, m.afar.body, m.afar.bare, m.ink, m.mark]) gl.deleteVertexArray(v);
    for (const b of m.buffers) gl.deleteBuffer(b);
  }

  /**
   * Everything that stands still, apart from the tree crowns and, after them in `crowns`, what else a wind moves; `radius` = how far from the origin it reaches;
   * `shut` = chinks that let no sun through, never drawn
   */
  setStill(d: MeshData, radius: number, isle: V3, crowns: readonly MeshData[] = [], shut?: MeshData): void {
    this.isle = isle;
    this.radius = radius;
    if (this.still) {
      this.free(this.still.mesh);
      for (const c of this.crowns) this.free(c.mesh);
      if (this.shut) this.free(this.shut);
    } else {
      const [body, level, hull, line, wb, wh, wl, depth, sun, kept] = this.progs(
        [BODY_VS, BODY_FS], [BODY_VS, BODY_FS, 'LEVEL'], [HULL_VS, INK_FS], [LINE_VS, INK_FS, 'LINE'],
        [BODY_VS, BODY_FS, 'WASHED'], [HULL_VS, INK_FS, 'WASHED'], [LINE_VS, INK_FS, 'WASHED', 'LINE'],
        [DEPTH_VS, NONE_FS], [SUN_VS, NONE_FS], [QUAD_VS, KEPT_FS]
      );
      this.body.still = body!;
      this.level = level!;
      this.hull.still = hull!;
      this.line.still = line!;
      this.washedBody = wb!;
      this.washedHull = wh!;
      this.washedLine = wl!;
      this.depthP = depth!;
      this.sunP = sun!;
      this.keptP = kept!;
    }
    this.still = { mesh: this.mesh(d), model: IDENT };
    this.crowns = crowns.map((c) => ({ mesh: this.mesh(c), model: IDENT }));
    this.shut = shut ? this.mesh(shut) : null;
    this.keptOf.scale = 0;
    this.sun.yaw = NaN;
    this.sunSize(this.sunMost());
  }
  private sunMost(): number {
    return Math.min(SUN, this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number);
  }

  /** nobody looks for a while: the buffers of the picture go, the models stay. The next picture makes them again */
  rest(): void {
    if (this.lost || this.w <= 1 || !this.sun.n) return;
    this.resize(1, 1, true);
    this.sunSize(1);
    this.sun.n = 0;
    this.sun.yaw = NaN;
    this.gl.flush();
  }

  private resize(w: number, h: number, kept: boolean): void {
    if (w === this.w && h === this.h && (this.kept || !kept)) return;
    this.kept = kept;
    const gl = this.gl;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.keptOf.scale = 0;
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msCol);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.msDep);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH24_STENCIL8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msCol);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.msDep);
    if (this.outFb && this.outCol) this.colour(this.outFb, this.outCol);
    if (!kept) return;
    this.colour(this.keptFb, this.keptCol);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.depTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    this.look(gl.NEAREST, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.depFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }
  /** a picture of the size of the canvas */
  private colour(fb: WebGLFramebuffer, t: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.w, this.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.look(gl.NEAREST, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  }

  // ------------------------------------------------------------------ one picture

  /** what the sun sees, when it has moved. `scale`: px per metre of the picture: a finer map than that nobody sees */
  private sunMap(c: Camera, scale: number): void {
    if (!this.sun.n) this.sunSize(this.sunMost());
    const n = Math.min(this.sun.n, Math.max(SUN_LEAST, Math.round((2 * this.radius * scale) / SUN_STEP) * SUN_STEP));
    if ((c.yaw === this.sun.yaw && n === this.sun.used) || !this.still) return;
    this.sun.yaw = c.yaw;
    this.sun.used = n;
    const gl = this.gl;
    // it looks along its rays at a square around the origin
    const f: V3 = [-c.sun[0], -c.sun[1], -c.sun[2]];
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    const s = 1 / this.radius;
    const m = this.sun.m;
    for (let i = 0; i < 3; i++) {
      m[i * 4] = r[i]! * s;
      m[i * 4 + 1] = u[i]! * s;
      m[i * 4 + 2] = f[i]! * s * 0.5;
      m[i * 4 + 3] = m[12 + i] = 0;
    }
    m[15] = 1;
    this.eyeData.set(m, 28);
    this.sendEye();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sun.fb);
    gl.viewport(0, 0, n, n);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    // everything is closed: the sides toward the sun throw the whole shadow
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.sunP.p);
    // a point of the map is wider than what the corners are off
    this.bare(this.still.mesh, true);
    for (const d of this.crowns) this.bare(d.mesh, true);
    if (this.shut) this.bare(this.shut, true);
  }

  /** ink width in world units: thin when far away, never thicker than a pen stroke up close */
  private inkWidth(v: ViewState): number {
    const css = v.scale / v.dpr; // CSS px per world unit
    const px = Math.min(1.7, Math.max(0.62, css / 46));
    return (px * v.dpr) / v.scale;
  }
  /** where from, for every program; `w` × `h`: px of the picture the view was made for */
  private eye(v: ViewState, w: number, h: number, fine = 1): void {
    const { r, u, f, sun } = v.cam ?? FRONT;
    const e = this.eyeData;
    for (let i = 0; i < 3; i++) {
      e[i] = r[i]!;
      e[4 + i] = u[i]!;
      e[8 + i] = f[i]!;
      e[16 + i] = sun[i]!;
      e[24 + i] = this.isle[i]!;
    }
    e[12] = v.x;
    e[13] = v.y;
    e[14] = (2 * v.scale) / w;
    e[15] = (2 * v.scale) / h;
    e[19] = 1 / this.sun.n;
    e[20] = this.inkWidth(v);
    e[21] = fine;
    e[22] = 1 / v.scale;
    e[23] = this.sun.used / this.sun.n;
    // a point of the map in px of the picture
    const point = (2 * this.radius * v.scale) / this.sun.used;
    const k = this.still ? Math.min(1, Math.max(0, (point - SOFTER[0]) / (SOFTER[1] - SOFTER[0]))) : 0;
    e[27] = k * k * (3 - 2 * k);
    e.set(this.sun.m, 28);
    this.sendEye();
  }
  private sendEye(): void {
    const gl = this.gl;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.eyeBuf);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.eyeData);
  }

  /** a ball in the world reaches into the window */
  private inSight(x: number, y: number, z: number, far: number, v: ViewState, w: number, h: number): boolean {
    const { r, u } = v.cam ?? FRONT;
    return Math.abs(x * r[0] + y * r[1] + z * r[2] - v.x) - far < w / 2 / v.scale && Math.abs(x * u[0] + y * u[1] + z * u[2] - v.y) - far < h / 2 / v.scale;
  }
  /** corners of a model from one on up to another, for `many` things at once */
  private corners(from: number, to: number, type: number, many: number): void {
    const gl = this.gl;
    const at = from * (type === gl.UNSIGNED_INT ? 4 : 2);
    if (many > 1) gl.drawElementsInstanced(gl.TRIANGLES, to - from, type, at, many);
    else gl.drawElements(gl.TRIANGLES, to - from, type, at);
  }
  /** (`free`: without what is held now and then, here and below) */
  private bare(m: GpuMesh, afar = this.afar, many = 1, free = false): void {
    const s = afar ? m.afar : m.near;
    this.gl.bindVertexArray(s.bare);
    this.corners(free ? s.held[0] : 0, s.count - (free ? s.held[1] : 0), s.bareType, many);
  }
  private paintOf(m: GpuMesh, many = 1, free = false): void {
    const s = this.afar ? m.afar : m.near;
    this.gl.bindVertexArray(s.body);
    this.corners(free ? s.held[0] : 0, s.count - (free ? s.held[1] : 0), s.type, many);
  }
  /** what of it lies level … */
  private levelOf(m: GpuMesh): void {
    const gl = this.gl;
    const s = this.afar ? m.afar : m.near;
    if (!s.level) return;
    gl.bindVertexArray(s.body);
    this.corners(s.round, s.round + s.level, s.type, 1);
  }
  /** … and everything else */
  private restOf(m: GpuMesh): void {
    const gl = this.gl;
    const s = this.afar ? m.afar : m.near;
    if (!s.level) return this.paintOf(m);
    gl.bindVertexArray(s.body);
    this.corners(0, s.round, s.type, 1);
    this.corners(s.round + s.level, s.count, s.type, 1);
  }
  private outlineOf(m: GpuMesh, many = 1, free = false): void {
    const s = this.afar ? m.afar : m.near;
    if (!s.round) return;
    this.gl.bindVertexArray(s.body);
    this.corners(free ? s.held[0] : 0, s.round, s.type, many);
  }
  private inkOf(m: GpuMesh, many = 1, free = false): void {
    this.strokesOf(m.ink, m.inkCount - (free ? m.heldLines[0] : 0), many);
  }
  private marksOf(m: GpuMesh, many = 1, free = false): void {
    this.strokesOf(m.mark, m.markCount - (free ? m.heldLines[1] : 0), many);
  }
  /** `many` > 1: with `uMany` set to the same */
  private strokesOf(lines: WebGLVertexArrayObject, count: number, many: number): void {
    const gl = this.gl;
    if (!count) return;
    gl.bindVertexArray(lines);
    // told only when it is another number than last time: that is rare, and it is ten calls for each lot
    if ((this.times.get(lines) ?? 1) !== many) {
      for (let i = 1; i < 6; i++) gl.vertexAttribDivisor(i, many);
      this.times.set(lines, many);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count * many);
  }
  /** for how many things at once these lines were drawn last; none: one */
  private readonly times = new WeakMap<WebGLVertexArrayObject, number>();

  /**
   * The still park without its ink lines: how far everything is first, so that each pixel is painted
   * once; `before` that paint comes whoever stands in front of it. Not `paint`: only that depth
   */
  private park(paint: boolean, before?: () => void, list: readonly Drawable[] = this.solid): void {
    const gl = this.gl;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.depthP.p);
    if (paint) gl.colorMask(false, false, false, false);
    for (let i = 0; i < list.length; i++) {
      this.lean(this.depthP, list[i]!);
      this.bare(list[i]!.mesh);
    }
    if (paint) {
      gl.colorMask(true, true, true, true);
      before?.();
      gl.useProgram(this.level.p);
      gl.uniform2f(this.level.hold, HOLD_WORLD[0], HOLD_WORLD[1]);
      for (let i = 0; i < list.length; i++) {
        this.lean(this.level, list[i]!);
        this.levelOf(list[i]!.mesh);
      }
      gl.useProgram(this.body.still.p);
      gl.uniform2f(this.body.still.hold, HOLD_WORLD[0], HOLD_WORLD[1]);
      for (let i = 0; i < list.length; i++) {
        this.lean(this.body.still, list[i]!);
        this.restOf(list[i]!.mesh);
      }
    }
    gl.cullFace(gl.FRONT);
    gl.useProgram(this.hull.still.p);
    for (let i = 0; i < list.length; i++) {
      this.lean(this.hull.still, list[i]!);
      this.outlineOf(list[i]!.mesh);
    }
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.line.still.p);
    for (let i = 0; i < list.length; i++) {
      this.lean(this.line.still, list[i]!);
      this.marksOf(list[i]!.mesh);
    }
  }
  /** the program that was chosen last draws this thing next, as the wind has it */
  private lean(p: Prog, d: Drawable): void {
    const { wind } = this;
    const i = wind ? this.crowns.indexOf(d) * 4 : -1;
    if (i < 0) this.gl.uniform4f(p.sway, 0, 0, 0, 0);
    else this.gl.uniform4f(p.sway, wind![i]!, wind![i + 1]!, wind![i + 2]!, wind![i + 3]!);
  }
  /** … and its ink lines */
  private parkInk(list: readonly Drawable[] = this.solid): void {
    this.startInk();
    this.gl.useProgram(this.line.still.p);
    for (let i = 0; i < list.length; i++) {
      this.lean(this.line.still, list[i]!);
      this.inkOf(list[i]!.mesh);
    }
    this.endInk();
  }
  /** ink has soft edges: it is laid over what is there, and hides nothing */
  private startInk(): void {
    const gl = this.gl;
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
  }
  private endInk(): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** who is drawn with whom, and the bones of all of them, one after the other */
  private gather(list: readonly Drawable[]): void {
    const { lots } = this;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i]!;
      const [fade, ghost, shadow, mat] = [d.fade ?? 0, d.ghost ?? 0, !!d.shadow, !!d.mat];
      let l: Lot | undefined;
      if (!d.bones && !fade)
        for (let k = n - 1; k >= 0 && !l; k--) {
          const o = lots[k]!;
          if (o.mesh === d.mesh && !o.fade && !o.of[0]!.bones && o.shadow === shadow && o.ghost === ghost && o.of.length < TOGETHER) l = o;
        }
      if (!l) {
        l = lots[n];
        if (!l) lots.push((l = { mesh: d.mesh, shadow, mat, ghost, fade, free: false, at: 0, of: [] }));
        l.mesh = d.mesh;
        l.shadow = shadow;
        l.mat = mat;
        l.ghost = ghost;
        l.fade = fade;
        l.free = !!d.bones && handsFree(d.bones);
        l.of.length = 0;
        n++;
      }
      l.of.push(d);
    }
    for (let i = n; i < this.lotN; i++) lots[i]!.of.length = 0;
    this.lotN = n;
    if (n) this.bones();
  }
  private bones(): void {
    const { gl, lots, lotN } = this;
    let n = 0;
    for (let i = 0; i < lotN; i++) {
      const l = lots[i]!;
      l.at = n;
      // the card wants each lot to begin at a whole block: sixteen bones
      n += Math.ceil(l.of.length / MAX_BONES) * MAX_BONES;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.boneBuf);
    // every lot is shown as much as the longest may have, the last one too
    const size = (n + TOGETHER) * BONE;
    if (size > this.boneData.length) {
      this.boneData = new Float32Array(Math.max(32 * MAX_BONES * BONE, size * 2));
      gl.bufferData(gl.UNIFORM_BUFFER, this.boneData.byteLength, gl.DYNAMIC_DRAW);
    }
    const o = this.boneData;
    for (let i = 0; i < lotN; i++) {
      const l = lots[i]!;
      let at = l.at * BONE;
      for (const { model: m, bones: b } of l.of)
        for (let k = 0; k < (b ? MAX_BONES : 1); k++)
          for (let r = 0; r < 3; r++) {
            if (!b) {
              o[at++] = m[r]!;
              o[at++] = m[4 + r]!;
              o[at++] = m[8 + r]!;
              o[at++] = m[12 + r]!;
              continue;
            }
            const m0 = m[r]!;
            const m1 = m[4 + r]!;
            const m2 = m[8 + r]!;
            const j = k * 16;
            o[at++] = m0 * b[j]! + m1 * b[j + 1]! + m2 * b[j + 2]!;
            o[at++] = m0 * b[j + 4]! + m1 * b[j + 5]! + m2 * b[j + 6]!;
            o[at++] = m0 * b[j + 8]! + m1 * b[j + 9]! + m2 * b[j + 10]!;
            o[at++] = m0 * b[j + 12]! + m1 * b[j + 13]! + m2 * b[j + 14]! + m[12 + r]!;
          }
    }
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, o, 0, n * BONE);
  }
  /** this lot is next */
  private take(l: Lot): void {
    const gl = this.gl;
    gl.bindBufferRange(gl.UNIFORM_BUFFER, 1, this.boneBuf, l.at * BONE * 4, TOGETHER * BONE * 4);
  }

  /** everything that moves by itself (`gather`): its shadows on the ground … */
  private shadows(): void {
    const { gl, lots, lotN: n } = this;
    // where they are, then each of those pixels once; never on whoever stands there already. (Laid on
    // the ground, a side toward the sun looks up, and those are enough: everything is closed)
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.cast.p);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);
    // a mat is as high as the shade: a little nearer, or at rest (one depth for a pixel) half of it would be missing there
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -4);
    let any = false;
    for (let i = 0; i < n; i++) {
      const l = lots[i]!;
      if (!l.shadow || l.fade) continue;
      any = true;
      this.take(l);
      this.bare(l.mesh, this.afar, l.of.length, l.free);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    if (any) {
      gl.stencilFunc(gl.EQUAL, 1, 0xff);
      // (nothing written here: with that, the card would work out the shade of the whole ground before it looks)
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.useProgram(this.shade.p);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.depthMask(true);
    gl.disable(gl.STENCIL_TEST);
  }
  /** … its paint … */
  private bodies(hold: readonly [number, number], mats: boolean): void {
    const { gl, lots, lotN: n } = this;
    if (!n) return;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.body.bones.p);
    gl.uniform2f(this.body.bones.hold, hold[0], hold[1]);
    let ghost = this.washOut(this.body.bones, 0, -1);
    for (let i = 0; i < n; i++) {
      const l = lots[i]!;
      if (l.fade || l.mat !== mats) continue;
      this.take(l);
      ghost = this.washOut(this.body.bones, l.ghost, ghost);
      this.paintOf(l.mesh, l.of.length, l.free);
    }
  }
  /** … and its outlines and lines */
  private pens(): void {
    const { gl, lots, lotN: n } = this;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.useProgram(this.hull.bones.p);
    let ghost = this.washOut(this.hull.bones, 0, -1);
    for (let i = 0; i < n; i++) {
      const l = lots[i]!;
      if (l.fade || !l.mesh.near.round) continue;
      this.take(l);
      ghost = this.washOut(this.hull.bones, l.ghost, ghost);
      this.outlineOf(l.mesh, l.of.length, l.free);
    }
    this.startInk();
    gl.useProgram(this.line.bones.p);
    ghost = this.washOut(this.line.bones, 0, -1);
    let was = 1;
    for (let i = 0; i < n; i++) {
      const l = lots[i]!;
      const { mesh, free, of: { length: many } } = l;
      if (l.fade || !(mesh.inkCount + mesh.markCount)) continue;
      this.take(l);
      ghost = this.washOut(this.line.bones, l.ghost, ghost);
      if (many !== was) gl.uniform1i(this.line.bones.many, (was = many));
      this.marksOf(mesh, many, free);
      this.inkOf(mesh, many, free);
    }
    // whoever draws a line after this draws one thing
    if (was !== 1) gl.uniform1i(this.line.bones.many, 1);
    this.endInk();
  }
  /** all of it, over what is there */
  private people(list: readonly Drawable[], hold: readonly [number, number]): void {
    this.gather(list);
    if (!this.lotN) return;
    // what lies flat on the ground first: the shade of whoever is there falls on it as well
    if (list.some((d) => d.mat)) this.bodies(hold, true);
    this.shadows();
    this.bodies(hold, false);
    this.pens();
  }
  /** what of them comes or goes just now, over everything else */
  private faded(): void {
    for (let i = 0; i < this.lotN; i++) {
      const l = this.lots[i]!;
      if (!l.fade || l.fade >= 1) continue;
      this.take(l);
      this.fading(l, 1 - l.fade);
    }
  }
  private washOut(p: Prog, ghost: number, was: number): number {
    if (ghost !== was) this.gl.uniform2f(p.ghost, ghost, 1);
    return ghost;
  }

  /** something that fades: its outer surface only, laid thinly over what is there */
  private fading(d: Lot, left: number): void {
    const gl = this.gl;
    const { body, hull, line } = this;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(body.bones.p);
    gl.uniform2f(body.bones.ghost, d.ghost, left);
    gl.colorMask(false, false, false, false);
    this.paintOf(d.mesh);
    gl.colorMask(true, true, true, true);
    this.thinly(d.mesh, body.bones, hull.bones, line.bones, d.ghost, left, left);
  }

  /** a crown somebody stands behind, thin around them */
  private veil(d: Drawable, t: Thin): void {
    const gl = this.gl;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.depthP.p);
    this.lean(this.depthP, d);
    gl.colorMask(false, false, false, false);
    this.bare(d.mesh);
    gl.colorMask(true, true, true, true);
    gl.useProgram(this.washedBody.p);
    gl.uniform2f(this.washedBody.hold, HOLD_WORLD[0], HOLD_WORLD[1]);
    this.lean(this.washedBody, d);
    this.holes(this.washedBody, t, VEIL_PAINT);
    gl.useProgram(this.washedHull.p);
    this.lean(this.washedHull, d);
    this.holes(this.washedHull, t, VEIL_INK);
    gl.useProgram(this.washedLine.p);
    this.lean(this.washedLine, d);
    this.holes(this.washedLine, t, VEIL_INK);
    this.thinly(d.mesh, this.washedBody, this.washedHull, this.washedLine, 0, 1, 1);
  }
  private holes(p: Prog, t: Thin, left: number): void {
    const gl = this.gl;
    gl.uniform4fv(p.holes, t.holes);
    gl.uniform1i(p.holeN, t.n);
    gl.uniform1f(p.thin, left);
  }
  /** its depth is there already */
  private thinly(m: GpuMesh, body: Prog, hull: Prog, line: Prog, ghost: number, paint: number, ink: number): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(body.p);
    gl.uniform2f(body.ghost, ghost, paint);
    this.paintOf(m);
    // inside a crown each ball had its own outline: only where nothing was inked yet
    gl.cullFace(gl.FRONT);
    gl.depthFunc(gl.LESS);
    gl.useProgram(hull.p);
    gl.uniform2f(hull.ghost, ghost, ink);
    this.outlineOf(m);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    if (m.inkCount + m.markCount) {
      gl.useProgram(line.p);
      gl.uniform2f(line.ghost, ghost, ink);
      this.marksOf(m);
      this.inkOf(m);
    }
    gl.disable(gl.BLEND);
  }

  /** a new picture of w × h px; or, of one, what is above its lowest `low` rows, as far as `into` reaches */
  private begin(w: number, h: number, into = this.msFb, low = 0): void {
    const gl = this.gl;
    this.vw = w;
    this.vh = h;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sun.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, -low, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.frontFace(gl.CCW);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.clearColor(this.paper[0], this.paper[1], this.paper[2], this.paper[3]);
    gl.clearDepth(1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  }
  private ground(paper: string | undefined): void {
    const p = paper ?? '';
    if (p === this.paperOf) return;
    this.paperOf = p;
    const [r, g, b] = p ? rgb(p) : [0, 0, 0];
    this.paper[0] = r;
    this.paper[1] = g;
    this.paper[2] = b;
    this.paper[3] = p ? 1 : 0;
  }

  /** what of all this is in the window; which crowns are thin, as the bits of a number */
  private choose(v: ViewState, w: number, h: number, all: readonly Drawable[], thin: readonly Thin[] | undefined, live = false): number {
    const { solid, crowns, seen: people } = this;
    solid.length = people.length = this.live.length = this.under.length = 0;
    solid.push(this.still!);
    let washed = 0;
    for (let i = 0; i < crowns.length; i++) {
      const b = crowns[i]!.mesh.ball;
      if (!this.inSight(b[0], b[1], b[2], b[3] + INK_OUT + (this.wind ? SWAY_OUT : 0), v, w, h)) continue;
      if (thin?.[i]?.n) washed += 2 ** i;
      else (live ? this.live : solid).push(crowns[i]!);
    }
    this.under.push(...solid);
    for (let i = 0; i < crowns.length; i++) if (live && this.wind![i * 4 + 2]! < STAYS && this.live.includes(crowns[i]!)) this.under.push(crowns[i]!);
    for (let i = 0; i < all.length; i++) {
      const at = all[i]!.model;
      if (this.inSight(at[12]!, at[13]!, at[14]!, REACH, v, w, h)) people.push(all[i]!);
    }
    return washed;
  }
  /** the park and everybody in it at once, for a picture of which nothing is kept */
  private passing(): void {
    const gl = this.gl;
    this.gather(this.seen);
    this.park(true, () => {
      if (this.seen.some((d) => d.mat)) this.bodies(HOLD_MODEL, true);
      // a shadow lies a little above the ground: it would run over their feet
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.ALWAYS, STANDS, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      this.bodies(HOLD_MODEL, false);
      gl.disable(gl.STENCIL_TEST);
    });
    if (this.lotN) {
      this.shadows();
      this.pens();
    }
    // the lines of the park last: they run over people behind them, with soft edges
    this.parkInk();
  }
  /** what lies over everything else: who comes or goes, and the crowns that are thin */
  private over(washed: number, thin: readonly Thin[] | undefined): void {
    this.faded();
    if (washed) for (let i = 0; i < this.crowns.length; i++) if (Math.floor(washed / 2 ** i) % 2) this.veil(this.crowns[i]!, thin![i]!);
  }

  /**
   * A mark behind everything the card was given so far. Whoever asks later hears whether it has got there,
   * and never waits for it: once, or, with `again`, until it has
   */
  mark(again = false): () => boolean {
    const { gl } = this;
    const at = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return () => {
      const there = at !== null && gl.getSyncParameter(at, gl.SYNC_STATUS) === gl.SIGNALED;
      if (there || !again) gl.deleteSync(at);
      return there;
    };
  }

  /**
   * Draws one picture (w × h device px) into `this.canvas`. What of the canvas it fills, from its
   * lower left corner: less than all only with `how.share`; null: there is no picture.
   */
  render(w: number, h: number, v: ViewState, all: readonly Drawable[], how: Shown = {}): { readonly w: number; readonly h: number } | null {
    const gl = this.gl;
    if (this.lost || !this.still || w < 1 || h < 1) return null;
    this.resize(w, h, true);
    this.ground(how.paper);
    const c = v.cam ?? FRONT;
    // a card that cannot keep up with the movement gets fewer corners as well as fewer pixels, until it is over, from however near
    this.afar = v.scale <= NEARBY * v.dpr || (!!how.moving && (how.share ?? 1) < 0.995);
    this.sunMap(c, v.scale);
    this.eye(v, w, h, how.fine);
    const { solid, seen: people } = this;
    this.wind = how.sway ?? null;
    const live = !!this.wind && !how.moving;
    const washed = this.choose(v, w, h, all, how.thin, live);
    // what the wind moves is no part of the kept picture as long as it blows
    const without = live ? LIVE : washed;
    if (how.moving) {
      const k = how.share ?? 1;
      this.begin(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      this.passing();
    } else {
      const o = this.keptOf;
      if (o.x !== v.x || o.y !== v.y || o.scale !== v.scale || o.dpr !== v.dpr || o.yaw !== c.yaw || o.pitch !== c.pitch || o.crowns !== without || o.paper !== this.paperOf) {
        const { wind } = this;
        this.wind = null;
        this.begin(w, h);
        this.park(true, undefined, this.under);
        // (the ink of the water comes with the water that moves: two strokes of it would be darker)
        this.parkInk();
        this.resolve(this.keptFb);
        // … and its depth with the ink, so that people behind something never paint over its outline
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.depFb);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.park(false);
        // here a line is as wide as it is
        this.eyeData[22] = 0;
        this.sendEye();
        gl.disable(gl.CULL_FACE);
        gl.useProgram(this.line.still.p);
        for (let i = 0; i < solid.length; i++) {
          this.lean(this.line.still, solid[i]!);
          this.inkOf(solid[i]!.mesh);
        }
        this.eye(v, w, h, how.fine);
        o.x = v.x;
        o.y = v.y;
        o.scale = v.scale;
        o.dpr = v.dpr;
        o.yaw = c.yaw;
        o.pitch = c.pitch;
        o.crowns = without;
        o.paper = this.paperOf;
        this.wind = wind;
      }
      this.begin(w, h);
      gl.depthFunc(gl.ALWAYS);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.keptP.p);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.keptCol);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.depTex);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LEQUAL);
      if (live) {
        this.park(true, undefined, this.live);
      }
      this.people(people, HOLD_MODEL);
      // as with everything in motion: the pen runs over whoever is behind
      if (live) this.parkInk(this.live);
    }
    this.over(washed, how.thin);
    if (!how.unseen) this.present();
    this.part.w = this.vw;
    this.part.h = this.vh;
    return this.part;
  }

  /**
   * Many small pictures on an empty ground at once (portraits, figures), drawn into `this.canvas`
   * (w × h). Needs no still world, and does without its buffers.
   */
  sheet(w: number, h: number, tiles: readonly Tile[]): void {
    if (this.lost || w < 1 || h < 1) return;
    this.resize(w, h, false);
    this.afar = false;
    this.ground(undefined);
    this.begin(w, h);
    for (const t of tiles) {
      this.gl.viewport(t.x, h - t.y - t.h, t.w, t.h);
      this.eye(t.view, t.w, t.h);
      this.people(t.list, HOLD_NONE);
      this.faded();
    }
    this.present();
  }

  /**
   * A large picture beside the one of the window, whose canvas and buffers stay as they are: painted in
   * stripes from the top, into buffers of their own. `soon`: each step looks whether the card has
   * finished one, never waits for it, and only then paints the next; `v`, `all` and `how` must stay the
   * same until the end. Otherwise all of it is there after the first step. In the end: whether it was painted.
   */
  *stripes(w: number, h: number, v: ViewState, all: readonly Drawable[], how: Pick<Shown, 'thin' | 'paper' | 'sway'>, got: (s: PhotoStripe) => void, soon: boolean): Generator<void, boolean> {
    if (this.lost || !this.still || w < 1 || h < 1) return false;
    const { gl, life } = this;
    const gone = (): boolean => this.lost || life !== this.life;
    const most = Math.min(STRIPE, h);
    // beside an island that turns, one of its own: else every stripe and every picture of the window would make it anew for the other
    const own = soon ? this.newSun(this.sunMost()) : null;
    const [ms, one] = [gl.createFramebuffer(), gl.createFramebuffer()];
    const store = [gl.createRenderbuffer(), gl.createRenderbuffer(), gl.createRenderbuffer()] as const;
    const room = (b: WebGLRenderbuffer, samples: number, format: number, fb: WebGLFramebuffer, at: number): void => {
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, most);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b);
    };
    room(store[0], this.samples, gl.RGBA8, ms, gl.COLOR_ATTACHMENT0);
    room(store[1], this.samples, gl.DEPTH24_STENCIL8, ms, gl.DEPTH_STENCIL_ATTACHMENT);
    room(store[2], 0, gl.RGBA8, one, gl.COLOR_ATTACHMENT0);
    const rows = new Uint8Array(w * most * 4);
    /** the card has the lowest row first */
    const give = (y: number, n: number): void => {
      const pixels = new Uint8ClampedArray(w * n * 4);
      for (let i = 0; i < n; i++) pixels.set(rows.subarray((n - 1 - i) * w * 4, (n - i) * w * 4), i * w * 4);
      got({ y, h: n, pixels });
    };
    /** painted, and on its way from the card. One at a time: a card that is behind gets no more to do */
    let due: { y: number; h: number; from: WebGLBuffer; done: WebGLSync } | null = null;
    try {
      for (let y = 0; y < h || due; ) {
        if (gone()) return false;
        if (!due) {
          const n = Math.min(most, h - y);
          const { sun } = this;
          if (own) this.sun = own;
          try {
            this.stripe(w, h, v, all, how, y, n, ms, one);
          } finally {
            this.sun = sun;
          }
          if (soon) {
            const from = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, from);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, w * n * 4, gl.STREAM_READ);
            gl.readPixels(0, 0, w, n, gl.RGBA, gl.UNSIGNED_BYTE, 0);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            due = { y, h: n, from, done: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)! };
            gl.flush();
          } else {
            gl.readPixels(0, 0, w, n, gl.RGBA, gl.UNSIGNED_BYTE, rows);
            give(y, n);
          }
          y += n;
        }
        if (soon) yield;
        if (!due || gone() || gl.getSyncParameter(due.done, gl.SYNC_STATUS) !== gl.SIGNALED) continue;
        // whatever goes wrong now leaves nothing, not the rows of the stripe before
        rows.fill(0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, due.from);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, rows, 0, w * due.h * 4);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        const { from, done, ...at } = due;
        due = null;
        gl.deleteBuffer(from);
        gl.deleteSync(done);
        give(at.y, at.h);
      }
      return !gone();
    } finally {
      if (due) {
        gl.deleteBuffer(due.from);
        gl.deleteSync(due.done);
      }
      for (const b of store) gl.deleteRenderbuffer(b);
      if (own) {
        gl.deleteTexture(own.tex);
        gl.deleteFramebuffer(own.fb);
      }
      gl.deleteFramebuffer(ms);
      gl.deleteFramebuffer(one);
    }
  }
  /** `n` rows of it from `y` on, smooth, in `one` */
  private stripe(w: number, h: number, v: ViewState, all: readonly Drawable[], how: Pick<Shown, 'thin' | 'paper' | 'sway'>, y: number, n: number, ms: WebGLFramebuffer, one: WebGLFramebuffer): void {
    const gl = this.gl;
    this.ground(how.paper);
    this.afar = v.scale <= NEARBY * v.dpr;
    this.sunMap(v.cam ?? FRONT, v.scale);
    this.eye(v, w, h);
    this.wind = how.sway ?? null;
    // whoever is not in it is left out
    const washed = this.choose({ ...v, y: v.y + (h / 2 - y - n / 2) / v.scale }, w, n, all, how.thin);
    this.begin(w, h, ms, h - y - n);
    this.passing();
    this.over(washed, how.thin);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one);
    gl.blitFramebuffer(0, 0, w, n, 0, 0, w, n, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, one);
  }

  private resolve(to: WebGLFramebuffer | null): void {
    const gl = this.gl;
    const [w, h] = [this.vw, this.vh];
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  /** the finished picture into the canvas */
  private present(): void {
    const gl = this.gl;
    if (this.direct === null) {
      // asked once: not every driver smooths straight into the canvas
      while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
      this.resolve(null);
      this.direct = gl.getError() === gl.NO_ERROR;
      if (!this.direct) this.colour((this.outFb = gl.createFramebuffer()), (this.outCol = gl.createTexture()));
    } else if (this.direct) this.resolve(null);
    if (!this.direct) {
      const [w, h] = [this.vw, this.vh];
      this.resolve(this.outFb);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.outFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindVertexArray(null);
  }

  destroy(): void {
    for (const off of this.offs) off();
    clearTimeout(this.wait);
    this.onRestored = this.onFailed = null;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

