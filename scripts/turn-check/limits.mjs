/**
 * Every number the turning island is held to, in one table. `says` quotes docs/tasks/V011.md
 * (section D unless noted); `what` is how the rig reads it.
 *
 * One rule for the document's "约" (about): ten percent, both ways. Where the document gives a
 * quality and no number ("不闪", "没有突跳"), the number is the rig's own and marked `own`: the
 * finest value a flawless picture still gives when it is measured.
 *
 * Never widen a number to let something pass. If one cannot be reached, prove it (toy.js is such a
 * proof the other way round: one island that passes them all).
 */

import { LIMITS as PARK } from './park/rows.mjs';

/**
 * @typedef {object} Limit
 * @property {string} says @property {string} what @property {string} unit
 * @property {number} [min] @property {number} [max] @property {boolean | string} [own]
 */
const ABOUT = 0.1;
/** @param {number} a @param {number} b */
const about = (a, b = a) => ({ min: +(a * (1 - ABOUT)).toFixed(4), max: +(b * (1 + ABOUT)).toFixed(4) });
/** @param {number} v */
const atMost = (v) => ({ max: +(v * (1 + ABOUT)).toFixed(4) });

/** @satisfies {Record<string, Limit>} */
export const TURNING = {
  // ---- 1. frames
  'frames.turn': { says: '转动…时按屏幕自身的刷新率画（60 / 120 / 144 Hz）', what: 'frames with a new picture while it turns, the worst of 60, 120 and 144 a second', unit: '%', min: 100 },
  'frames.pan': { says: '平移…按屏幕自身的刷新率画', what: 'the same while it is moved aside, 144', unit: '%', min: 100 },
  'frames.zoom': { says: '缩放…按屏幕自身的刷新率画', what: 'the same while it comes closer, 144', unit: '%', min: 100 },
  'frames.fly': { says: '镜头飞行…按屏幕自身的刷新率画', what: 'the same on the way home, 144', unit: '%', min: 100 },
  'frames.lift': { says: '拎人时按屏幕自身的刷新率画', what: 'the same while somebody is carried, 144', unit: '%', min: 100 },
  'cost.median': { says: '标准窗口 1424x861、15 个人：每帧总用时（CPU + GPU）中位数 ≤ 6 ms', what: 'page code + graphics card, a drag after 3 s of turning (the card at its working clock), the worst of three pages', unit: 'ms', max: 6 },
  'cost.p95': { says: '95% ≤ 10 ms', what: 'the very first drag after opening, the worst of three pages', unit: 'ms', max: 10 },
  'cost.max': { says: '整段拖动里没有超过 20 ms 的帧（含第一次转动）', what: 'the same drag, longest frame', unit: 'ms', max: 20 },
  'gap.max': { says: '整段拖动里没有超过 20 ms 的帧', what: 'the same drag, from the first px of the hand on: longest time between two pictures, by when the page had really finished them, laid out and painted, and by when the browser says they were on the screen: the longer of the two (16.7 on a screen of 60, 33.3 with one that came a beat late)', unit: 'ms', max: 20 },
  'later.p95': { says: '95% ≤ 10 ms', what: 'the drags after the first one, the worst of three pages', unit: 'ms', max: 10 },
  'later.max': { says: '没有超过 20 ms 的帧', what: 'the same, longest frame', unit: 'ms', max: 20 },
  'later.gap': { says: '没有超过 20 ms 的帧', what: 'the same drags, each from the first px of the hand on: longest time between two pictures', unit: 'ms', max: 20 },
  'move.p95': { says: '转动、平移、缩放、镜头飞行…；从不掉帧；95% ≤ 10 ms', what: 'closer, aside, turned close by, home, to a person (a double click as quick as a hand, 80 ms from click to click): the worst of them', unit: 'ms', max: 10 },
  'move.max': { says: '转动、平移、缩放、镜头飞行…；从不掉帧', what: 'the same, longest frame', unit: 'ms', max: 20 },
  'move.gap': { says: '转动、平移、缩放、镜头飞行…；从不掉帧', what: 'the same, each from the moment the page hears of what sets it going (wheel, key, double click, the hand): longest time between two pictures', unit: 'ms', max: 20 },
  'first.uploads': { says: '着色器、模型、缓冲都提前备好，不在手势里编译或上传', what: 'shaders, models and buffers made during the first drag', unit: '', max: 0 },
  'big.fps': { says: '2560x1400 同样不低于 60 帧', what: 'pictures in the worst second of a drag, from its first px on (59.4: no screen of 60 keeps the second exactly; one picture lost is 59)', unit: '/s', min: 59.4 },
  'big.move': { says: '2560x1400 同样不低于 60 帧', what: 'the same of the other gestures, each from the moment the page hears of what sets it going: closer, aside, turned close by, home, to a person', unit: '/s', min: 59.4 },
  // ---- 2. weight
  'start.normal': { says: '从静止到全速约 0.25–0.35 秒', what: 'steady pull: until 90% of its full speed', unit: 's', ...about(0.25, 0.35) },
  'start.hard': { says: '从静止到全速约 0.25–0.35 秒', what: 'hard pull: until 90% of the top speed', unit: 's', ...about(0.25, 0.35) },
  'follow.time': { says: '手停住后约 0.4 秒内稳稳跟上', what: 'until it is within 0.5 degrees and slower than 3 a second', unit: 's', ...atMost(0.4) },
  'follow.back': { says: '不来回晃', what: 'any way back after the hand stopped', unit: 'deg', max: 0.1, own: true },
  'width.turn': { says: '拉过整个窗口宽约转 180 度', what: 'a slow pull, reckoned for the whole window', unit: 'deg', ...about(180) },
  'yank.gain': { says: '拉力逐渐饱和，所以猛拽不会更快', what: 'top speed of a yank three times as fast as a hard pull, against that pull', unit: 'x', max: 1.1, own: true },
  'top.max': { says: '最高转速封顶约 100 度/秒', what: 'the fastest it ever turns, all gestures together', unit: 'deg/s', ...atMost(100) },
  'top.reached': { says: '最高转速封顶约 100 度/秒；不能显得慢或迟钝', what: 'the speed a hard pull gets to', unit: 'deg/s', min: 90 },
  'top.soft': { says: '平滑逼近上限，不是硬切', what: 'near the top: loss of push within 1/144 s, share of the strongest push', unit: '%', max: 35, own: true },
  'normal.speed': { says: '正常拖动约 50–80 度/秒', what: 'a hand that crosses 40% of the window in a second: mean speed of the turn', unit: 'deg/s', ...about(50, 80) },
  'first.frame': { says: '按下后的第一帧就要开始动', what: 'frames between the first move of the hand (past the 4 px of a click) and the island', unit: '', max: 0 },
  'first.px': { says: '按下后的第一帧就要开始动', what: 'a slow hand (60 px a second): frames between its very first px and the island', unit: '', max: 0 },
  'first.amount': { says: '动得小，但立刻有反应', what: 'what it does in that frame, share of what the hand did', unit: '%', min: 0.05, max: 50, own: true },
  'newest.point': { says: '帧内用最新的指针位置', what: 'four mouse reports per frame against the last one alone: difference', unit: 'deg', max: 0.05, own: true },
  'paints.frame': { says: '每帧只画一次', what: 'pictures made in one frame, at most', unit: '', max: 1 },
  'pan.direct': { says: '平移…仍然直接跟手', what: 'the island against the hand', unit: 'px', max: 1.5, own: true },
  'zoom.direct': { says: '缩放…仍然直接跟手', what: 'one notch of the wheel: until 95% is done', unit: 's', max: 0.15, own: true },
  'lift.direct': { says: '拎人仍然直接跟手；被抓的那一点与指针相差 ≤ 3 px，绝对距离，横竖两个方向、两种速度', what: 'the point that was gripped against the hand, every picture once lifted, sideways and up-down, 0.12 and 0.6 px a ms', unit: 'px', max: 3 },
  // ---- 3. letting go
  'glide.time': { says: '滑一小段就沉稳停下（约 0.6–0.9 秒）', what: 'until slower than 1 degree a second, from a normal and from a hard pull (the worse)', unit: 's', ...about(0.6, 0.9) },
  'glide.turn': { says: '最多再转约 30 度', what: 'the most it still turns after a hard pull', unit: 'deg', ...atMost(30) },
  'glide.back': { says: '沉稳停下', what: 'any way back', unit: 'deg', max: 0.1, own: true },
  'speed.jumps': { says: '速度连续，没有突跳', what: 'pull, let go, take hold again, pull on: change of speed per frame at 480 against 120 a second (a push gives 25%, a jump 100%)', unit: '%', max: 40, own: true },
  'sweep.jumps': { says: '速度连续，没有突跳', what: 'one steady pull through the whole range, up, down and around: change of speed (turn, and place and size of somebody on it) per frame, 480 against 120', unit: '%', max: 40, own: true },
  'speed.even': { says: '没有突跳；不能…看出一顿一顿', what: 'steady pull at 60, 120, 144: largest difference from the frame before', unit: '%', max: 5, own: true },
  'brake.time': { says: '按住能稳稳刹停', what: 'a hand on the sliding island: until it stands', unit: 's', ...atMost(0.4) },
  'brake.back': { says: '按住能稳稳刹停', what: 'any way back', unit: 'deg', max: 0.1, own: true },
  'rates.end': { says: '按时间计算，60 与 144 帧结果一致', what: 'where the same gesture ends', unit: 'deg', max: 0.5, own: true },
  'rates.way': { says: '按时间计算，60 与 144 帧结果一致', what: 'largest difference on the way (the mouse is asked once a frame: up to one frame of it)', unit: 'deg', max: 1.2, own: true },
  'rates.fly': { says: '按时间计算，60 与 144 帧结果一致；方向键、回正面用同一套重量', what: 'keys and the way home: largest difference on the way', unit: 'deg', max: 1.2, own: true },
  'rates.tilt': { says: '按时间计算，60 与 144 帧结果一致', what: 'tilt and end, wheel, to a person, home, aside: largest difference of the two angles on the way', unit: 'deg', max: 1.2, own: true },
  'rates.place': { says: '按时间计算，60 与 144 帧结果一致', what: 'the same: largest difference of where somebody is on the screen, whatever moves by itself', unit: 'px', max: 1.5, own: true },
  'pitch.heavier': { says: '俯仰更沉一些', what: 'degrees after 0.2 s of the same pull, up against around', unit: 'x', max: 0.9, own: true },
  'key.turn': { says: 'A1 左右方向键每次转 30 度', what: 'one press, either way (the further off)', unit: 'deg', min: 29.8, max: 30.2, own: true },
  'key.jumps': { says: '方向键…用同一套重量', what: 'change of speed per frame, 480 against 120', unit: '%', max: 40, own: true },
  'home.front': { says: 'A9 一键回到主视角（正面、默认俯仰）', what: 'Home, 0, button, double click: the worst distance from the front', unit: 'deg', max: 0.05, own: true },
  'home.typing': { says: 'A9 输入框获得焦点时不触发', what: 'turn after 0 and Home typed into a field', unit: 'deg', max: 0, own: true },
  'home.short': { says: '回正面走近的那一边', what: 'way home from 200 degrees', unit: 'deg', max: 160.5, own: true },
  'home.near': { says: '回正面走近的那一边', what: 'way home by every entrance from ten directions, further than the shorter way', unit: 'deg', max: 0.5, own: true },
  'home.whole': { says: 'A9 正面、默认俯仰、整座岛居中、停止跟随', what: 'from close to somebody who is followed: what is off at the end (deg, % of the size, px)', unit: '', max: 0.5, own: true },
  'head.jumps': { says: '点头像、回正面用同一套重量', what: 'a head at the edge is clicked: change of speed per frame (turn, place, size), 480 against 120; it ends with them in the picture', unit: '%', max: 40, own: true },
  'head.turn': { says: 'A6 点一下镜头转过去', what: 'the same: how far it turns, never the long way round', unit: 'deg', max: 180 },
  'home.jumps': { says: '点头像、回正面用同一套重量', what: 'change of speed per frame, 480 against 120', unit: '%', max: 40, own: true },
  'widget.top': { says: '挂件小岛同样有重量', what: 'the fastest the small island turns under the wheel', unit: 'deg/s', ...atMost(100) },
  'widget.jumps': { says: '挂件小岛同样有重量', what: 'change of speed per frame, 480 against 120', unit: '%', max: 40, own: true },
  'widget.lighter': { says: '按尺寸轻一些', what: 'time until it stands after a small turn, against the large island', unit: 'x', max: 1, own: true },
  'widget.home': { says: '挂件小岛：双击岛上空地或小把手回正面', what: 'double click on its ground: distance from the front', unit: 'deg', max: 0.05, own: true },
  // ---- 4. springs
  'fly.jumps': { says: '镜头飞行、靠近人物…都用临界阻尼弹簧（位置和速度都连续）', what: 'to a person: change of speed per frame (turn, place, size), 480 against 120', unit: '%', max: 40, own: true },
  'fly.break': { says: '中途改目标或被手打断都不跳', what: 'home, and a hand takes hold on the way: the same', unit: '%', max: 40, own: true },
  'break.turn': { says: '随时能打断；中途改目标或被手打断都不跳', what: 'everything that moves, broken off early to late by a hand, keys, home, wheel, a person: change of speed of the turn, 1920 against 480 (a push 25%, a jump of speed 100%, of place 400%)', unit: '%', max: 40, own: true },
  'break.place': { says: '随时能打断；中途改目标或被手打断都不跳', what: 'the same of place and size', unit: '%', max: 40, own: true },
  'fly.back': { says: '临界阻尼', what: 'home: any way back after passing the front', unit: 'deg', max: 0.1, own: true },
  'fly.timed': { says: '不用线性或固定时长的缓动', what: 'time home from 170 degrees against 40 degrees', unit: 'x', min: 1.2, own: true },
  // ---- 5. ends
  'pitch.over': { says: '俯仰到头是橡皮筋', what: 'how far it gives beyond 14 and 68 degrees (the lesser)', unit: 'deg', min: 0.5, max: 15, own: true },
  'pitch.tighter': { says: '越拉越紧', what: 'what the third 100 px beyond the end give, against the first', unit: 'x', max: 0.8, own: true },
  'pitch.returns': { says: '松手弹回', what: 'distance from the end 1.2 s after letting go (the greater)', unit: 'deg', max: 0.05, own: true },
  'zoom.over': { says: '缩放到头同样', what: 'how far it gives beyond the closest and the widest view (the lesser)', unit: '%', min: 0.5, own: true },
  'zoom.returns': { says: '缩放到头同样', what: 'what is left of it 1.2 s later (the greater)', unit: '%', max: 0.1, own: true },
  // ---- 6. picture
  'size.turning': { says: '降采样只能在测出超时后才用', what: 'pixels of the picture in motion against at rest, no frame late', unit: '%', min: 100 },
  // on the park: a picture drawn at 0.6 to 0.98 of its size and sharpened again changes by 0.7 to 1.7,
  // a last step of 0.01 degrees by 0.16
  'rest.pop': { says: '停下后的高清画面淡入，不能“啪”地一变', what: 'largest change of the picture from one frame to the next after it stands (grey levels, people left out)', unit: '', max: 0.15, own: true },
  'late.step': { says: '降采样…切换不可察觉', what: 'pictures come late (40 a second on a screen of 60): largest change of the number of px from one picture to the next', unit: '%', max: 5, own: true },
  'late.pop': { says: '停下后的高清画面淡入，不能“啪”地一变', what: 'then it stands, and the sharp picture comes through: largest step of that, share of the whole change (at once: 100, evenly over a quarter of a second: 7)', unit: '%', max: 20, own: true },
  'strokes.slide': { says: '笔触…在相邻帧之间不闪、不爬、不滑', what: 'dabs of the lawn against the lawn, neighbouring frames, median of all places', unit: 'px', max: 0.15, own: true },
  'strokes.creep': { says: 'A2 笔触贴在物体上，转动时不滑', what: 'the same over eight frames', unit: 'px', max: 0.4, own: true },
  'strokes.same': { says: '笔触…不闪', what: 'the same patch, moved back by the known camera: how alike', unit: '%', min: 80, own: true },
  'still.flicker': { says: '阴影、笔触、墨线在相邻帧之间不闪、不爬', what: 'camera creeping by 0.001 degrees: pixels that go to and fro', unit: '%', max: 0.05, own: true },
  // ---- 7. and 8. people and the rest of the app
  'walk.even': { says: '30 步的模拟不能在 120 帧下看出一顿一顿', what: 'somebody walks, 120 frames: longest step of a frame against the usual one', unit: 'x', max: 1.5, own: true },
  'walk.stall': { says: '30 步的模拟不能在 120 帧下看出一顿一顿', what: 'frames of the walk without a step', unit: '%', max: 2, own: true },
  'react.commits': { says: '转动中不触发 React 重渲染', what: 'React updates in a drag (without new data)', unit: '', max: 0 },
  'busy.cost': { says: '数据更新、标签排版、寻路、头像生成不能造成长帧', what: 'a drag while the states of people change: longest frame', unit: 'ms', max: 20 },
  'busy.gap': { says: '数据更新、标签排版、寻路、头像生成不能造成长帧', what: 'the same, from the first px of the hand on: longest time between two pictures', unit: 'ms', max: 20 },
  'guests.task': { says: '数据更新、标签排版、寻路、头像生成不能造成长帧', what: 'a drag while new people come in and leave: longest single piece of work of the page (the picture itself needs the rest of 16.7 ms)', unit: 'ms', max: 10, own: true },
  'guests.gap': { says: '数据更新、标签排版、寻路、头像生成不能造成长帧', what: 'the same, from the first px of the hand on: longest time between two pictures', unit: 'ms', max: 20 },
  'labels.jump': { says: '标签和气泡跟着人走，不抖、不来回跳位置', what: 'steady turn: a name moves this much differently than in the frame before', unit: 'px', max: 4, own: true },
  'labels.blink': { says: '标签和气泡…不来回跳', what: 'names that go and come back within half a second', unit: '', max: 0, own: true },
  // ---- 9. nothing moves
  'idle.paints': { says: '没有东西动时一帧都不画', what: 'pictures in 5 s of an empty park', unit: '', max: 0 },
  'idle.after': { says: '没有东西动时一帧都不画', what: 'pictures in 4 s of an empty park, after it was turned, moved, sent home, and under a hand that rests on it', unit: '', max: 0 },
  'less.system': { says: '系统“减少动态效果”打开时直接切换', what: 'the switch of the system itself: an arrow key, frames until it is there', unit: '', max: 1 },
  'less.frames': { says: '系统“减少动态效果”打开时直接切换', what: 'an arrow key and Home: frames until it is there', unit: '', max: 1 },
  'less.glide': { says: 'A8 “减少动态效果”打开时没有惯性', what: 'turn after letting go', unit: 'deg', max: 0.05, own: true }
};
/** @typedef {keyof typeof TURNING} Id */

/** all rows: the turning island above, and everything else of V011.md (park/rows.mjs) @type {Record<string, Limit>} */
export const LIMITS = { ...TURNING, ...PARK };
for (const id of Object.keys(PARK)) if (id in TURNING) throw new Error(`two rows called ${id}`);

/** @param {string} id @param {number} value */
export function within(id, value) {
  const l = /** @type {Limit} */ (LIMITS[id]);
  return Number.isFinite(value) && value >= (l.min ?? -Infinity) - 1e-9 && value <= (l.max ?? Infinity) + 1e-9;
}
/** how far a value is from the nearer end of what is allowed, negative when it is beyond; NaN when nothing was measured @param {string} id @param {number} value */
export function room(id, value) {
  const l = /** @type {Limit} */ (LIMITS[id]);
  return Math.min(value - (l.min ?? -Infinity), (l.max ?? Infinity) - value);
}
/**
 * One row read several times, on one page after the other or for one gesture after the other: the worst reading
 * stands. One that could not be read leaves the row without a value, but it does not take away a miss that
 * another one has shown
 * @param {string} id @param {number[]} v @returns {number}
 */
export function worst(id, v) {
  const known = v.filter((x) => !Number.isNaN(x)).sort((a, b) => room(id, a) - room(id, b));
  const w = known[0] ?? NaN;
  return known.length < v.length && within(id, w) ? NaN : w;
}
/** for the note of such a row: a scene that broke off tells of fewer @param {number} n */
export const pages = (n) => (n < 3 ? `${n} of three pages` : 'three pages');
/**
 * What becomes of a row when its scene broke off. What was good until then says nothing of the pages that were
 * still to come: it is not measured. A miss stays the miss it is, and is told together with the reason
 * @param {string} id @param {string} why @param {{ value: number, note: string } | undefined} had what the scene had told
 * @returns {{ value: number, note: string }}
 */
export function brokenOff(id, why, had) {
  if (!had || Number.isNaN(had.value)) return { value: NaN, note: why };
  return within(id, had.value) ? { value: NaN, note: `${why}; until then ${Number(had.value.toFixed(2))}` } : { value: had.value, note: `${had.note}${had.note ? '; ' : ''}then ${why}` };
}
/** @param {string} id */
export function band(id) {
  const l = /** @type {Limit} */ (LIMITS[id]);
  if (l.min !== undefined && l.max !== undefined) return `${l.min}–${l.max}`;
  return l.max !== undefined ? `≤ ${l.max}` : `≥ ${l.min}`;
}
