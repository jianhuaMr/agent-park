/**
 * The rows for everything in docs/tasks/V011.md that is not turning: the same format as limits.mjs
 * (`says`, `what`, `unit`, `min`, `max`, `own`), and in addition
 *
 * - `ref`      the rule of V011.md the row stands on; E wins over A to D
 * - `own`      the number is not in V011.md: why it is this one. No `own` = the number is V011.md's
 * - `by`       who can judge it. sim: the simulation alone (sim.mjs). sim+page: the same, and once more
 *              on the page, where the drawn picture is read; both halves have to pass. page: only the
 *              page. live: the page with the real clock and the warm graphics card
 * - `owner`    who repairs a miss: sim, engine, art, page (ui and main process), widget
 * - `spoilt`   the spoilt version that must miss this row with a number (SPOILT)
 * - `also`     more of them, where one alone does not show that the row reads what the rule says
 * - `witness`  what proves that the scene took place, and how often it has to have been seen at
 *              least. Fewer, or not counted, is a miss, whatever the value says
 *
 * `max: 0` = never, counted, so that a miss says how often. "Never came" is given as the time that
 * was waited, not as NaN: NaN is a miss of the scene ("not there", "not measured") and does not prove
 * that a spoilt version is caught.
 *
 * The file throws when it is loaded if a row has no witness, no scene, no spoilt version or no rule.
 */

import { SPOILT, spoilSource } from './spoilt.mjs';

/**
 * The time of day in every scene, on the page too: people without a session go home between 20:00 and
 * 07:00, so the number of people in the park depends on the clock. Local time, a Thursday morning.
 */
export const CLOCK = { local: '2026-01-15T10:00:00', ms: new Date(2026, 0, 15, 10, 0, 0).getTime() };

/**
 * @typedef {object} Row
 * @property {string} ref @property {string} says @property {string} what @property {string} unit
 * @property {number} [min] @property {number} [max] @property {string} [own]
 * @property {'sim' | 'sim+page' | 'page' | 'live'} by @property {string} owner
 * @property {string} spoilt @property {string[]} [also] @property {{ what: string, min: number }} witness
 */
/** @param {string} what @param {number} [min] */
const seen = (what, min = 1) => ({ what, min });

/** @type {Record<string, Record<string, Row>>} */
const SCENES = {
  // ------------------------------------------------------------ B1, E1 to E4, E24
  me: {
    'me.first': { ref: 'E1', says: '点下的第一帧就有反应（我抬头、转向那一点）', what: 'pictures from the press until my face is at least 1 degree nearer to the point than without the press, and my head higher when I sat over the laptop; 60 and 144 a second, nobody selected', unit: '', max: 1, own: 'the first picture is V011; 1 degree is the least that counts as turning there, a soft start does 1.5 and more at 144', by: 'sim+page', owner: 'engine', spoilt: 'dawdle', also: ['averted', 'glance'], witness: seen('presses on a point that was more than 20 degrees beside where I looked', 8) },
    'me.look': { ref: 'E1', says: '…转向那一点', what: '0.4 s after the same press: angle between where my face looks and the point, sitting and standing, the worst', unit: 'deg', max: 25, own: 'as greet.look: still reads as "at it". 0.4 s: a click takes 0.1 s, then come the 240 ms, then I walk', by: 'sim', owner: 'sim', spoilt: 'glance', also: ['averted'], witness: seen('presses on a point that was more than 20 degrees beside where I looked', 8) },
    'me.delay': { ref: 'E1', says: '松手 240 毫秒内没有第二下才起步', what: 'from letting go of the button to the first picture in which I have moved', unit: 'ms', min: 240, max: 290, own: 'the 240 is V011; the upper end is one step of the 30 a second plus one picture later', by: 'page', owner: 'engine', spoilt: 'hasty', witness: seen('clicks after which I walked, nobody selected', 5) },
    'me.there': { ref: 'B1', says: '点地面，我走过去', what: 'where I stop against the ground point clicked, open lawn; on the page at yaw 0, 90, 200, whole view and close', unit: 'm', max: 0.1, own: 'half the width of a body: less cannot be told apart, more is beside the point', by: 'sim+page', owner: 'sim, engine', spoilt: 'beside', witness: seen('walks of more than half a metre', 8) },
    'me.mark': { ref: 'E1', says: '不画地面小圈', what: 'things drawn on the ground between the press and my arrival that are not there without the click', unit: '', max: 0, by: 'sim+page', owner: 'engine', spoilt: 'ringed', witness: seen('walks that were looked at', 5) },
    'me.blocked': { ref: 'B1', says: '点地面，我走过去', what: 'steps in which I stand in the water, a table, the trunk or off the island, clicks on and behind them', unit: '', max: 0, own: '"I walk there" cannot mean through a table', by: 'sim', owner: 'sim', spoilt: 'straight', witness: seen('clicks after which I really walked', 6) },
    'me.back': { ref: 'E1', says: '第二下来得更晚（到系统双击时间为止）时撤回：我回到刚才的位置或原来的去向', what: 'second press 260 and 660 ms after I set out: rest between me and my former place or goal; before that I sat, stood, walked, led the duck', unit: 'm', max: 0.02, own: 'the same place, to the eye', by: 'sim+page', owner: 'sim, engine', spoilt: 'twoclicks', witness: seen('second presses that found me on the way', 8) },
    'me.double': { ref: 'E1, A9', says: '松手 240 毫秒内没有第二下才起步 / 双击空地', what: 'a double click of 180 ms on open ground: greatest distance from my place meanwhile', unit: 'm', max: 0.02, own: 'no step is to be seen', by: 'page', owner: 'engine', spoilt: 'hasty', witness: seen('double clicks that brought the camera home', 3) },
    'me.camera': { ref: 'E1', says: '只动镜头', what: 'late second press: the camera is not at the front afterwards', unit: 'deg', max: 0.05, own: 'as home.front in limits.mjs', by: 'page', owner: 'engine', spoilt: 'onlyme', witness: seen('late double clicks with the island turned away before', 3) },
    'me.deselect': { ref: 'E2', says: '有人被选中时，点空地只取消选中，不走', what: 'clicks on open ground while somebody is selected after which I walk, or somebody is still selected', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'greedy', witness: seen('people who were selected before the click', 3) },
    'me.brake': { ref: 'E2', says: '岛还在滑行时点一下是刹车，不走', what: 'taps on the gliding island after which I walk, or it glides on', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'greedy', witness: seen('taps while it turned faster than 5 deg/s', 3) },
    'select.quiet': { ref: 'E24', says: '主窗口没选中任何人时点空地不发 `select(null)`；挂件照发', what: 'main window, nobody selected: `select(null)` sent; widget: clicks on empty ground that send none', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'chatty', witness: seen('clicks in each of the two windows', 3) },
    'me.keep': { ref: 'B1', says: '停下后，等我的人改到我身边来等', what: 'how far those who wait move while I still walk', unit: 'm', max: 0.02, own: 'they stand still: only the sway of a pose', by: 'sim', owner: 'sim', spoilt: 'chased', witness: seen('people who wait while I walk for 2 s and more', 5) },
    'me.join': { ref: 'B1', says: '停下后，等我的人改到我身边来等', what: 'after I stop: until the first of them sets out to me', unit: 's', max: 1, own: 'one beat; later it no longer looks like an answer', by: 'sim', owner: 'sim', spoilt: 'alone', witness: seen('people who wait', 5) },
    'me.beside': { ref: 'B1, E14', says: '…改到我身边来等', what: 'on the lawn: distance to me of the one furthest away, five waiting, 15 s after I stopped', unit: 'm', max: 1.9, own: 'the outermost ring of places around me is 1.8 m; at the table the row is wait.near', by: 'sim', owner: 'sim', spoilt: 'alone', witness: seen('people who wait', 5) },
    'me.home': { ref: 'B1', says: '60 秒没有再走，我回到自己的位子', what: 'from standing still to setting out for my seat: after one walk, and after a second one 40 s later (the one further off 60; 90 = not at my seat 20 s after that)', unit: 's', min: 59, max: 61, own: 'the 60 is V011; 1 s either way for the step of the clock', by: 'sim', owner: 'sim', spoilt: 'stays', also: ['impatient'], witness: seen('times I stood on the lawn', 3) }
  },

  // ------------------------------------------------------------ D7, E8, E9 (joins walk.even and walk.stall of limits.mjs)
  steps: {
    'walk.soft': { ref: 'E8', says: '起步、停步约 0.15–0.4 秒', what: 'from standing to 90% of the walking speed, and from there to standing: the shortest of me, a courier, somebody who waits, a newcomer, somebody on the way to the photo', unit: 's', min: 0.15, by: 'sim', owner: 'sim', spoilt: 'robot', witness: seen('walks of more than a second', 8) },
    'walk.brisk': { ref: 'E8', says: '起步、停步约 0.15–0.4 秒', what: 'the same, the longest; holds only together with walk.soft', unit: 's', max: 0.4, by: 'sim', owner: 'sim', spoilt: 'ship', witness: seen('walks of more than a second', 8) },
    'walk.rates': { ref: 'E8', says: '按时间算，60 与 144 帧一致', what: 'the same walk at 60 and at 144: largest distance between the two at the same moment', unit: 'm', max: 0.02, own: 'one pixel in the whole view', by: 'sim', owner: 'sim, engine', spoilt: 'perframe', witness: seen('walks that were compared', 4) },
    'walk.slide': { ref: 'E8', says: '脚踩地时不打滑', what: 'how far a foot that is down moves over the ground in one step, the worst of all steps but the first and last of a walk', unit: 'm', max: 0.04, own: 'two pixels in the whole view, five close to somebody; not proved to be reachable by the first check, so look at the note', by: 'sim', owner: 'sim', spoilt: 'marble', witness: seen('metres walked', 40) },
    'walk.pose': { ref: 'D7', says: '姿势切换全部平滑过渡', what: 'largest move of a hand against the hips, of a foot or the hips against the place, from one picture to the next at 144, eleven changes', unit: 'm', max: 0.06, own: 'the quickest ordinary gesture, a hand raised to wave, does 0.04 on the branch; half as much again is a jump', by: 'sim', owner: 'sim', spoilt: 'snap', witness: seen('changes of pose', 8) },
    'walk.turn': { ref: 'D7', says: '转身…有轻微的加减速', what: 'largest change of a turning person’s turning speed from one picture to the next at 144, against the top of a turn by 180 degrees', unit: '%', max: 35, own: 'at once would be 100 and more; a spring that takes 0.1 s to get going does about 30', by: 'sim', owner: 'sim', spoilt: 'spin', witness: seen('turns', 5) },
    'walk.through': { ref: 'E8', says: '绕开坐着的人', what: 'a busy quarter of an hour with 15 at work and 3 free: how often somebody on the way comes closer than 0.25 m to somebody who sits', unit: '', max: 0, own: 'the 0 is V011 ("around them"); 0.25 m between the middles of two bodies 0.4 m wide is through and not past', by: 'sim', owner: 'sim', spoilt: 'ghosts', witness: seen('walks', 40) },
    'gate.apart': { ref: 'E8', says: '同时进门的人（帮手也算）错开约 0.6 秒', what: 'eight people at once, and four helpers at once: shortest time between two who come in', unit: 's', min: 0.54, own: '"about 0.6": 10% less, as `about` in limits.mjs', by: 'sim+page', owner: 'sim', spoilt: 'rush', witness: seen('people who came in', 12) },
    'gate.prompt': { ref: 'E8', says: '同时进门的人（帮手也算）错开约 0.6 秒', what: 'eight people at once, and four helpers at once, known by name: longest time between one who comes in and the next', unit: 's', max: 0.66, own: '"about 0.6": 10% more', by: 'sim+page', owner: 'sim', spoilt: 'sluice', witness: seen('people who came in', 12) },
    'gate.helpers': { ref: 'E28', says: '还不知道是谁的帮手，可以在门外最多等 2.5 秒，这时不受“错开约 0.6 秒”的上限管', what: 'four helpers at once of whom it is not known yet who they are: longest time one of them stays outside, less 0.66 for each who came in one right after the other just before', unit: 's', max: 2.5, by: 'sim', owner: 'sim', spoilt: 'sluice', also: ['nameless'], witness: seen('helpers who came in', 4) },
    'gate.hidden': { ref: 'E8', says: '轮到之前不画、不能点', what: 'people still outside the gate who are drawn, have a name or a mark, or can be clicked', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'haunted', witness: seen('people who were outside in the pictures that were read', 5) },
    'people.twice': { ref: 'B, stage.ts', says: '（验收检查 3.1：同一个人出现两次）', what: 'a colleague’s session becomes known by name 0.3, 2 and 6 s late: steps with the same person twice, or without them', unit: '', max: 0, own: 'one person is one figure; a state is never invented', by: 'sim', owner: 'sim', spoilt: 'doubles', witness: seen('sessions that turned out to be somebody', 3) },
    'play.step': { ref: 'D7', says: '30 步的模拟不能在 120 帧下看出一顿一顿', what: 'first step after 10 s of rest: way of a person in one picture against the usual one', unit: 'x', max: 1.5, own: 'as walk.even in limits.mjs', by: 'page', owner: 'engine, tick()', spoilt: 'lurch', witness: seen('walks out of a rest of 10 s', 3) },
    'frames.walk': { ref: 'E9', says: '主窗口有人走动时按屏幕刷新率画', what: 'pictures that are new while somebody walks and nothing else moves, 60, 120 and 144 a second', unit: '%', min: 99, own: 'one picture in a hundred is the clock of the browser, as big.fps', by: 'page', owner: 'engine', spoilt: 'thrifty', witness: seen('seconds somebody walked', 3) },
    'widget.walk': { ref: 'E9', says: '挂件走动沿用 v0.1.0 的 15 帧', what: 'widget, somebody changes pose or walks, no hand on it: pictures a second', unit: '/s', max: 15.5, own: 'the 15 is V011; half a picture for where the second begins', by: 'page', owner: 'engine', spoilt: 'lavish', witness: seen('pictures', 20) },
    'widget.hand': { ref: 'E9', says: '手在转小岛时照样全速', what: 'widget, the island turns under the wheel or the handle while somebody walks: pictures that are new', unit: '%', min: 99, own: 'as frames.walk', by: 'page', owner: 'engine', spoilt: 'thrifty', witness: seen('seconds of turning', 2) }
  },

  // ------------------------------------------------------------ B2
  greets: {
    'greet.near': { ref: 'B2, E10', says: '我路过空闲的人（1.3 米内），他转头挥手一次', what: 'free people I pass within 1.3 m who do not wave; those who are asleep have the next row', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'shy', witness: seen('free people passed', 5) },
    'greet.nap': { ref: 'E27', says: '正在打盹的人不挥手，继续睡', what: 'free people who are asleep when I pass within 1.25 m: how many wave, or wake up', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'sleepwave', also: ['light'], witness: seen('sleepers passed', 2) },
    'greet.far': { ref: 'B2', says: '…（1.3 米内）', what: 'greatest distance at which a wave starts, read after the step in which it starts', unit: 'm', max: 1.34, own: 'the 1.3 is V011; 0.035 m is what I walk in one step of 60', by: 'sim', owner: 'sim', spoilt: 'eager', witness: seen('waves', 5) },
    'greet.again': { ref: 'B2', says: '同一个人 40 秒内不重复', what: 'shortest time between two waves of one person, 200 s to and fro', unit: 's', min: 40, by: 'sim', owner: 'sim', spoilt: 'eager', witness: seen('second waves of the same person', 3) },
    'greet.wrong': { ref: 'B2, E10', says: '…空闲的人', what: 'waves of people who work, wait, have an error or a delivery, are resting, or stopped less than 20 s ago', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'eager', witness: seen('such people passed within 1.3 m', 4) },
    'greet.look': { ref: 'B2', says: '他转头', what: 'middle of the wave: angle between where the face looks and me', unit: 'deg', max: 25, own: 'the head turns about 65 degrees and the body follows; 25 still reads as "at me"', by: 'sim', owner: 'sim', spoilt: 'eager', witness: seen('waves', 5) },
    'greet.hand': { ref: 'B2', says: '…挥手一次', what: 'the highest a hand gets over the hips in a wave, as drawn; the lowest of all waves (the other rows here go by the simulation’s own note of a wave)', unit: 'm', min: 0.45, own: 'over the shoulder, as in wait.comes; the branch does 0.63', by: 'sim', owner: 'sim, art', spoilt: 'limp', witness: seen('waves', 5) }
  },

  // ------------------------------------------------------------ B3, E5 to E7 (lift.direct and frames.lift are in limits.mjs)
  lifts: {
    'lift.first': { ref: 'B3, D2', says: '按住一个人拖动 = 拎起来 / 拎人仍然直接跟手', what: 'pictures between passing the 4 px of a click and the first one with the person off their place', unit: '', max: 1, own: '"direct" = in the very next picture', by: 'sim+page', owner: 'engine', spoilt: 'sluggish', witness: seen('people who were lifted', 2) },
    'lift.under': { ref: 'E6', says: '被抓的那一点与指针相差 ≤ 3 px，绝对距离，横竖两个方向、两种速度', what: 'the grabbed point against the pointer, every picture, 400 and 1200 px/s with sudden turns, sideways and up-down; on the page as an absolute distance in the picture, nothing subtracted, at yaw 0 and 135, pitch 14, 34, 68', unit: 'px', max: 3, by: 'sim+page', owner: 'engine, sim', spoilt: 'rubber', witness: seen('runs that covered more than 100 px', 8) },
    'lift.up': { ref: 'B3', says: '离地', what: 'feet above the ground after 1 s in the hand', unit: 'm', min: 0.4, own: '20 px in the whole view: clear of the shadow', by: 'sim+page', owner: 'sim', spoilt: 'dragged', witness: seen('people who were lifted', 2) },
    'lift.kick': { ref: 'B3', says: '蹬腿', what: 'swing of the feet against each other in 1 s in the hand', unit: 'm', min: 0.2, own: 'a third of a leg; less reads as hanging', by: 'sim', owner: 'art', spoilt: 'dragged', witness: seen('people who were lifted', 2) },
    'lift.island': { ref: 'E5', says: '拎着时镜头不动', what: 'turn, shift and zoom of the island meanwhile', unit: 'deg', max: 0.05, own: 'as home.front in limits.mjs', by: 'page', owner: 'engine', spoilt: 'both', witness: seen('people who were carried 200 px', 2) },
    'lift.others': { ref: 'E5', says: '从气泡、边上的头像、我自己身上开始的拖动是转岛', what: 'drags that begin on a bubble, a head at the edge, myself: how many do not turn the island, or lift somebody', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'grabby', witness: seen('drags of 100 px, two of each kind', 6) },
    'lift.click': { ref: 'B3', says: '单击仍是选中，双击仍是靠近', what: 'ten clicks and three double clicks with a hand that trembles 3 px: people lifted, or clicks that select nobody', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'jumpy', witness: seen('clicks that selected somebody', 10) },
    'lift.jumps': { ref: 'D4, E6', says: '拎起和落下都用临界阻尼弹簧（位置和速度都连续）', what: 'height all the time, place from letting go on, caught again in the fall: change of speed per step, 480 against 120; the last fifth of a pixel to the ground left out', unit: '%', max: 40, own: 'as home.jumps in limits.mjs: continuous is 25, a jump 100', by: 'sim', owner: 'sim', spoilt: 'dropped', witness: seen('parts of the movement that were read', 3) },
    'lift.bounce': { ref: 'D4, E6', says: '临界阻尼', what: 'any way back in height on the way up, any way up or below the ground after the last letting go', unit: 'm', max: 0.01, own: 'half a pixel: critically damped does not swing over', by: 'sim', owner: 'sim', spoilt: 'springy', witness: seen('times up and down', 1) },
    'lift.rates': { ref: 'D3, D4', says: '按时间计算，60 与 144 帧结果一致', what: 'the same movement at 60 and 144: largest difference in height, and in place while in the hand', unit: 'm', max: 0.02, own: 'one pixel in the whole view', by: 'sim', owner: 'sim', spoilt: 'springy', witness: seen('people who were lifted') },
    'lift.speed': { ref: 'E6', says: '放下…带着当时的速度', what: 'speed in the first picture after letting go against that of the hand, 2 and 5 m/s', unit: '%', min: 70, own: 'the spring brakes from the first moment on; below 70 the stop is seen', by: 'sim', owner: 'sim', spoilt: 'dead', witness: seen('people let go in the movement', 4) },
    'lift.timed': { ref: 'E6', says: '没有固定时长', what: 'time to the ground from low, from high and from over the water: longest less shortest', unit: 's', min: 0.05, own: 'three pictures: a clock would make all of them alike', by: 'sim', owner: 'sim', spoilt: 'clockwork', witness: seen('falls', 3) },
    'lift.aside': { ref: 'B3', says: '松手后落地', what: 'let go over open lawn, hand at rest: how far from under the hand the person lands', unit: 'm', max: 0.05, own: 'two or three pixels', by: 'sim', owner: 'sim', spoilt: 'thrown', witness: seen('people who were in the air', 4) },
    'lift.land': { ref: 'B3', says: '松手后落地', what: 'let go over water, tables, the trunk, the edge, another person: landings on blocked ground', unit: '', max: 0, own: 'a landing in the water is none', by: 'sim', owner: 'sim', spoilt: 'thrown', witness: seen('people who were in the air over such a place', 6) },
    'lift.dust': { ref: 'B3', says: '拍拍衣服', what: 'from the landing until they set out', unit: 's', min: 0.8, max: 2.5, own: 'one clear pat, and nobody waits for it', by: 'sim', owner: 'sim', spoilt: 'forgets', witness: seen('landings', 2) },
    'lift.back': { ref: 'B3', says: '走回他该在的地方', what: 'the state changed in the hand (works, waits, error, free, delivered): people not at the place of the new state 20 s later (delivered: 35 s, the folder comes first)', unit: '', max: 0, own: 'the times: the longest way across the park and back', by: 'sim', owner: 'sim', spoilt: 'forgets', witness: seen('changes in the hand', 5) },
    'air.none': { ref: 'E7', says: '任何情况下都不许有人留在半空：…每一步都往下落，并且算作“在动”', what: 'steps in which somebody who is not in the hand is above the ground and does not sink, or the park calls itself still; six ways to lose the hand', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'sticky', witness: seen('ways that began in the air', 5) },
    'lift.lost': { ref: 'E7', says: '任何情况下都不许有人留在半空', what: 'released outside the window, focus gone, pointer cancelled, right button meanwhile: people still in the air 1 s later', unit: '', max: 0, own: 'the 1 s: twice what a fall takes', by: 'page', owner: 'engine', spoilt: 'sticky', witness: seen('people in the hand before', 4) },
    'lift.follow': { ref: 'E5, E29', says: '跟随暂停、不发事件；坐着的人被拎起来，镜头一点不动', what: 'the followed person, who sat, is carried 300 px: move of the island on the screen, plus 100 for every `following` event', unit: 'px', max: 1, own: 'one pixel is rounding', by: 'page', owner: 'engine', spoilt: 'chase', witness: seen('followed people who were carried', 2) },
    'lift.halt': { ref: 'E29', says: '镜头正跟着一个走动的人时把他拎起来：…镜头在 0.2 秒内柔和停住（最多 12 px）', what: 'the followed person is lifted while walking: move of the island on the screen from that moment on', unit: 'px', max: 12, by: 'page', owner: 'engine', spoilt: 'chase', witness: seen('followed people who were lifted while they walked, with the camera moving along', 2) },
    'lift.soft': { ref: 'E29', says: '…镜头在 0.2 秒内柔和停住，不在一帧内刹死', what: 'the same: until the camera stands, 60 pictures a second', unit: 's', min: 0.03, max: 0.2, own: 'the 0.2 is V011; the lower end is two pictures: standing in the next one is a hard stop', by: 'page', owner: 'engine', spoilt: 'slam', also: ['chase'], witness: seen('the same', 2) },
    'lift.resume': { ref: 'E5', says: '放下后继续跟', what: 'the same, 3 s after the landing: distance of the person from where the camera holds them', unit: 'px', max: 12, own: 'as near.middle', by: 'page', owner: 'engine', spoilt: 'dropout', witness: seen('followed people who were let go', 2) },
    'lift.react': { ref: 'D8', says: '转动中不触发 React 重渲染', what: 'React updates between the press and the landing', unit: '', max: 0, own: 'D8 says turning; a hand on a person is the same hand', by: 'page', owner: 'page', spoilt: 'noisy', witness: seen('updates counted for one click on a person beforehand') },
    'lift.median': { ref: 'D1', says: '拎人时…每帧总用时（CPU + GPU）中位数 ≤ 6 ms', what: 'somebody carried to and fro for 3 s, 15 people, 1424x861, after 3 s of turning', unit: 'ms', max: 6, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('sixtieths of a second with somebody in the hand', 150) },
    'lift.p95': { ref: 'D1', says: '95% ≤ 10 ms', what: 'the very first lift after opening, not warmed up', unit: 'ms', max: 10, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('sixtieths of a second with somebody in the hand', 150) },
    'lift.max': { ref: 'D1', says: '没有超过 20 ms 的帧', what: 'the same lift, longest frame', unit: 'ms', max: 20, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('sixtieths of a second with somebody in the hand', 150) },
    'lift.gap': { ref: 'D1', says: '没有超过 20 ms 的帧', what: 'the same lift, longest time between two pictures', unit: 'ms', max: 20, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('sixtieths of a second with somebody in the hand', 150) },
    'lift.big': { ref: 'D1', says: '2560x1400 同样不低于 60 帧', what: 'somebody carried at 2560x1400: pictures a second', unit: '/s', min: 59.4, own: 'the 60 is V011; 59.4 as big.fps in limits.mjs', by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('pictures', 150) }
  },

  // ------------------------------------------------------------ B4, E9, E10
  habits: {
    'habit.same': { ref: 'B4', says: '按人固定，不随会话变', what: 'twelve people through five sessions, five openings and without a session: people with more than one habit', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'moody', witness: seen('people', 12) },
    'habit.kinds': { ref: 'B4', says: '看鸭子、树下打盹、爱喝水、散步、看书', what: 'habits that are really shown by 30 colleagues in 400 s (at the pond, asleep, drinking, reading, on a stroll)', unit: '', min: 5, by: 'sim', owner: 'sim', spoilt: 'sheep', witness: seen('colleagues', 30) },
    'habit.busy': { ref: 'B4, E10', says: '只在空闲时', what: 'steps in 10 min in which somebody who works, waits, has an error, is in a team or at rest strolls, reads, drinks or naps', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'lazy', witness: seen('steps in which free people do', 100) },
    'free.who': { ref: 'E10', says: '“空闲”= 空闲满 20 秒、不在小队里、不在休息；没有会话的同事总是空闲', what: 'people taken for free although they are not, or the other way round', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'lazy', witness: seen('people asked', 9) },
    'habit.words': { ref: 'E10', says: '小习惯的打盹不带 zZ，不写成“休息”', what: 'free people whose habit is a nap with a zZ, or called "resting" in a label, card or list, zh and en', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'snore', witness: seen('zZ over somebody who really is at rest, and nappers in the same picture') },
    'habit.crowd': { ref: 'B4', says: '散步', what: 'people on a stroll at the same time, ten free ones, an hour in six parks', unit: '', max: 2, own: 'more than two and the lawn draws the eye away from who waits', by: 'sim', owner: 'sim', spoilt: 'sheep', witness: seen('steps with somebody on a stroll', 1000) },
    'habit.quiet': { ref: 'E9', says: '没人工作、没人等待时，散步之间至少安静 120 秒', what: 'the same hour: shortest time from the end of a stroll to the beginning of the next', unit: 's', min: 120, by: 'sim', owner: 'sim', spoilt: 'sheep', witness: seen('steps with somebody on a stroll', 1000) },
    'habit.still': { ref: 'E9', says: '10 分钟里至少 70% 的时间一帧不画', what: 'the same: share of ten minutes in which nothing asks for a picture, the worst of six parks; on the page the pictures themselves', unit: '%', min: 70, by: 'sim+page', owner: 'sim, engine', spoilt: 'sheep', witness: seen('steps with somebody on a stroll', 1000) }
  },

  // ------------------------------------------------------------ B5 to B7, E3, E4, E16, E25
  things: {
    'thing.first': { ref: 'B5–B7', says: '点…', what: 'click on basket, tree, pond, duck: pictures until something changes there, 60 and 144 a second', unit: '', max: 1, own: 'an answer to the hand comes in the next picture, as E1 says for the ground', by: 'sim+page', owner: 'sim', spoilt: 'numb', witness: seen('things that answered', 10) },
    'thing.pick': { ref: 'B5–B7, E4', says: '点到的东西里池塘最后比，鸭子、篮子优先', what: 'grid of 24 clicks per thing, four yaws: clicks inside the drawn shape that do something else, and clicks more than 10 px outside of it that set it off', unit: '%', max: 5, own: 'the edge of a round shape against a drawn one', by: 'page', owner: 'engine', spoilt: 'bigballs', witness: seen('clicks inside a drawn shape that a thing answered', 200) },
    'thing.double': { ref: 'E3', says: '双击或连点树、池塘、篮子、鸭子、文件夹，不动镜头', what: 'double click and three quick clicks on each of the five, view turned away and close: turn, shift and zoom of the camera', unit: 'deg', max: 0.05, own: 'as home.front in limits.mjs', by: 'page', owner: 'engine', spoilt: 'dblhome', witness: seen('things that answered the clicks', 5) },
    'thing.mixed': { ref: 'E3', says: '“双击空地”只指两下都落在草地或岛外', what: 'two quick clicks 3 px apart, one on a tree, the pond, a basket, a duck and one on the grass beside it, either first, and the pile with the table under it; view turned away and close: turn, shift and zoom of the camera', unit: 'deg', max: 0.05, own: 'as home.front in limits.mjs', by: 'page', owner: 'engine', spoilt: 'dblhome', also: ['lastpress'], witness: seen('pairs that the browser itself called a double click', 10) },
    'thing.drag': { ref: 'A1', says: '按住空地拖动 = 转岛', what: 'drags that begin on a tree, the pond, a basket, a duck, the pile: how many do not turn the island, or set the thing off', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'onpress', witness: seen('drags, and one click on each that sets it off', 5) },
    'hand.cursor': { ref: 'E25', says: '可以碰的东西：指针移上去变成手形，没有文字', what: 'things of the five kinds and people without the hand, open lawn with it, and any title or tooltip over the picture', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'unmarked', witness: seen('places the pointer was moved to', 12) },
    'pond.shore': { ref: 'E4', says: '池塘按水面形状判定，岸边的草地可以走', what: 'twelve clicks on the grass 0.25 m outside the water: how many make a wave, or do not make me walk', unit: '', max: 0, own: 'the 0.25 m: 12 px, clear of the drawn shore', by: 'page', owner: 'engine', spoilt: 'roundpond', witness: seen('clicks on the water nearby that do make a wave', 4) },
    'pond.last': { ref: 'E4', says: '池塘最后比，鸭子、篮子优先', what: 'clicks on a duck that swims, and on the basket and the tree in front of the water: how many only make a wave', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'flood', witness: seen('clicks that a thing answered', 6) },
    'basket.lid': { ref: 'B5', says: '盖子打开，冒出三明治', what: 'after the click: until the lid is open and a sandwich is out', unit: 's', max: 1.5, own: 'later nobody connects it with the click', by: 'sim+page', owner: 'sim', spoilt: 'numb', witness: seen('baskets', 6) },
    'basket.guests': { ref: 'B5', says: '最近的两位空闲的人走过来', what: 'guests missing of two, or with a free person left behind who was nearer both in a straight line and by the way', unit: '', max: 0, own: 'V011 does not say how "nearest" is measured: only who is wrong either way counts', by: 'sim', owner: 'sim', spoilt: 'feast', witness: seen('guests', 10) },
    'basket.busy': { ref: 'B5, E10', says: '空闲的人', what: 'nobody free: people who leave their place for the basket', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'feast', witness: seen('baskets that opened') },
    'basket.sit': { ref: 'B5', says: '坐一会儿', what: 'shortest time a guest sits there', unit: 's', min: 5, own: 'long enough to be seen eating', by: 'sim', owner: 'sim', spoilt: 'snack', witness: seen('guests', 10) },
    'basket.shut': { ref: 'B5', says: '坐一会儿', what: 'from the click until the lid is closed and the guests are back at their own places', unit: 's', max: 60, own: 'a while, not a party', by: 'sim', owner: 'sim', spoilt: 'feast', witness: seen('baskets', 6) },
    'duck.three': { ref: 'B6', says: '连点鸭子三下：它上岸', what: 'three clicks 300 ms apart on the swimming duck, five tries: ducks that come out', unit: '', min: 5, own: 'every try', by: 'sim+page', owner: 'sim', spoilt: 'deaf', witness: seen('tries', 5) },
    'duck.two': { ref: 'B6', says: '连点鸭子三下', what: 'two quick clicks, or three over 6 s: ducks that come out', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'tame', witness: seen('tries whose clicks made a ring', 8) },
    'duck.round': { ref: 'B6', says: '我不在就绕池塘走一圈', what: 'angle walked around the pond', unit: 'deg', min: 330, max: 400, own: 'once around, the ends at the same stone', by: 'sim', owner: 'sim', spoilt: 'lost', witness: seen('ducks on land') },
    'duck.behind': { ref: 'B6', says: '跟着我走一圈', what: 'on the round with me: distance between us, on average', unit: 'm', min: 0.4, max: 1.6, own: 'behind me, not under my feet and not on its own', by: 'sim', owner: 'sim', spoilt: 'lost', witness: seen('ducks on land with me') },
    'duck.lap': { ref: 'B6', says: '跟着我走一圈', what: 'angle the duck walks around the pond while I walk the round with it', unit: 'deg', min: 330, max: 400, own: 'as duck.round', by: 'sim', owner: 'sim', spoilt: 'halflap', witness: seen('rounds I walked') },
    'duck.home': { ref: 'B6', says: '再回水里', what: 'ducks still on land a minute after the round; alone, with me, I am sent elsewhere, I leave', unit: '', max: 0, own: 'the minute', by: 'sim', owner: 'sim', spoilt: 'lost', witness: seen('ducks that were on land', 4) },
    'tree.leaves': { ref: 'B7', says: '落几片叶子', what: 'leaves in the air after one click, the smallest and largest number of all trees', unit: '', min: 3, max: 16, own: 'a few; the big tree is twice the others', by: 'sim+page', owner: 'sim', spoilt: 'autumn', witness: seen('clicks', 20) },
    'tree.birds': { ref: 'B7', says: '飞走一两只小鸟', what: 'birds after the first click on a tree, all trees', unit: '', min: 1, max: 2, by: 'sim+page', owner: 'sim', spoilt: 'flock', witness: seen('clicks that shook leaves', 20) },
    'tree.again': { ref: 'E16', says: '刚飞走鸟的树 9 秒内只落叶', what: 'birds after a second click on the same tree 6 s later', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'startled', witness: seen('first clicks that let birds go', 20) },
    'tree.end': { ref: 'D9', says: '没有东西动时一帧都不画', what: 'after 20 fast clicks on trees: until nothing moves', unit: 's', max: 8, own: 'the fall of a leaf twice', by: 'sim', owner: 'sim', spoilt: 'autumn', witness: seen('leaves in the air', 10) },
    'pond.ring': { ref: 'B7', says: '点池塘：一圈水波', what: 'middle of the first ring against the point clicked, up to 80% of the way to the shore', unit: 'px', max: 6, own: 'under the finger; nearer to the shore the ring has to move in, or it lies on the grass', by: 'sim+page', owner: 'sim', spoilt: 'drain', witness: seen('clicks that made a ring', 12) },
    'pond.wave': { ref: 'E16', says: '一次点击池塘 = 一次水波（可含三道相继的圈）', what: 'rings of one click at the same time, times the number of points they come from', unit: '', min: 1, max: 3, by: 'sim', owner: 'sim', spoilt: 'storm', witness: seen('clicks that made a ring', 12) },
    'pond.come': { ref: 'B7', says: '鸭子游过来', what: 'nearest a duck comes to that point within 8 s, against before, points more than 0.9 m from both', unit: '%', max: 50, own: 'half the way at least: seen as coming', by: 'sim', owner: 'sim', spoilt: 'drain', witness: seen('points far enough from the ducks', 4) }
  },

  // ------------------------------------------------------------ C1, E12
  planes: {
    'plane.from': { ref: 'C1', says: '从我这里飞到他手里 / 我不在时从拱门飞来', what: 'first picture of the plane: distance to me, or to the arch when I am away', unit: 'm', max: 0.8, own: 'an arm in front of me', by: 'sim+page', owner: 'sim', spoilt: 'stray', witness: seen('planes', 8) },
    'plane.hand': { ref: 'C1', says: '飞到他手里', what: 'last picture of the plane: distance to the middle between the two hands, height too', unit: 'm', max: 0.25, own: 'a hand’s breadth in the picture', by: 'sim+page', owner: 'sim', spoilt: 'stray', also: ['overhead'], witness: seen('planes', 8) },
    'plane.time': { ref: 'C1', says: '一只纸飞机', what: 'time in the air, five desks near and far', unit: 's', min: 1, max: 3, own: 'long enough to be found with the eye, short enough not to wait for', by: 'sim', owner: 'sim', spoilt: 'stray', witness: seen('planes', 8) },
    'plane.jumps': { ref: 'D4', says: '位置和速度都连续', what: 'the plane: change of speed per step, 480 against 120', unit: '%', max: 40, own: 'as home.jumps in limits.mjs', by: 'sim', owner: 'sim', spoilt: 'stray', witness: seen('planes read over a second') },
    'plane.read': { ref: 'C1', says: '他拆开看一眼再开工', what: 'the sheet in the hands before the laptop is open', unit: 's', min: 0.6, max: 2.5, own: 'one look', by: 'sim', owner: 'sim', spoilt: 'stray', witness: seen('planes that arrived', 8) },
    'plane.before': { ref: 'E12', says: '飞机到之前，他坐着等（或站着），不打字也不对着打开的电脑想', what: 'steps with a plane in the air in which its person types, thinks at the laptop or reads', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'typist', witness: seen('planes', 6) },
    'plane.yield': { ref: 'E12', says: '状态变成等我或出错时立即让位', what: 'a request, a guessed one or an error while it flies, is caught or is read: steps until the person shows it', unit: '', max: 1, own: '"at once" = in the next step', by: 'sim', owner: 'sim', spoilt: 'stubborn', witness: seen('changes that came in between', 7) },
    'plane.focus': { ref: 'E12', says: '专注模式不演', what: 'planes in focus mode', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'zeal', witness: seen('planes for the same moment without focus') },
    'plane.one': { ref: 'C1', says: '一只纸飞机', what: 'the same moment told twice: planes more or fewer than one', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'gossip', witness: seen('planes') },
    'plane.many': { ref: 'E12', says: '纸飞机同时最多 3 架', what: 'thirteen tasks in one second: planes in the air at once', unit: '', max: 3, by: 'sim+page', owner: 'sim', spoilt: 'gossip', witness: seen('planes', 3) },
    'plane.rest': { ref: 'E12', says: '其余不飞、直接按状态画', what: 'the same: steps in 10 s in which one of those without a plane does not type, think or read with the laptop open', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'stunned', witness: seen('people at work whose task got no plane', 3) },
    'plane.false': { ref: 'C1', says: '接活（live 的 handover）', what: 'planes for: history on opening, a replay, an automation, a helper’s task, a moment older than 30 s', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'retold', witness: seen('planes for a live task by the same way') }
  },

  // ------------------------------------------------------------ C2, E15
  flags: {
    'flag.count': { ref: 'C2, E15', says: '每完成一步插一面小旗，没做的是空杆；最多 8 根，更多时按比例', what: 'flags and sticks against the list, 0/1 to 20/20: differences; longer than 8 = 8 of them, and not more than one off the share', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'boast', witness: seen('lists', 60) },
    'flag.ends': { ref: 'C2', says: '更多时按比例', what: 'lists of 9 to 20 steps: no flag although a step is done, all flags although one is open, or a bare stick although all is done', unit: '', max: 0, own: 'a full row means done', by: 'sim', owner: 'sim', spoilt: 'rounded', witness: seen('long lists', 30) },
    'flag.most': { ref: 'E15', says: '小旗最多 8 根不变', what: 'flags and sticks of one person', unit: '', max: 8, by: 'sim', owner: 'sim', spoilt: 'boast', witness: seen('lists longer than 8', 30) },
    'flag.none': { ref: 'C2', says: '对话里列了步骤的', what: 'flags or sticks for somebody without a list, with the finished list of an earlier task, or who is off to a bench', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'boast', own: 'V011 says who gets flags, not when they go. Left over, they tell of a task that is over, or stand beside an empty seat', witness: seen('flags of those who have a list', 5) },
    'flag.whose': { ref: 'C2', says: '座位旁边', what: 'rows whose middle is nearer to another person than to their own', unit: '', max: 0, own: '"beside the seat" = whose it is must be plain', by: 'sim', owner: 'sim', spoilt: 'fence', witness: seen('rows of eight', 15) },
    'flag.width': { ref: 'E15', says: '一排收紧到自己的座位宽', what: 'width of a full row against the distance to the next seat, the widest', unit: '%', max: 100, own: 'the width of a seat = the distance to the next one', by: 'sim', owner: 'sim', spoilt: 'fence', witness: seen('rows of eight', 15) },
    'flag.time': { ref: 'E15', says: '…其余每步最多算一排', what: 'ten newcomers with lists at once, in a park that had no time to prepare: places for rows worked out in one step', unit: '', max: 1, by: 'sim', owner: 'sim', spoilt: 'hurry', witness: seen('places worked out', 5) },
    'flag.ahead': { ref: 'E15', says: '固定座位的旗子位置在空闲时先算好', what: 'desks and first places on the blankets whose row is not worked out after 30 s in which nobody works', unit: '', max: 0, own: 'the 30 s: one place in a step takes a second, the rest is for people who still walk', by: 'sim', owner: 'sim', spoilt: 'unready', witness: seen('quiet steps', 300) },
    'flag.size': { ref: 'C2', says: '插一面小旗', what: 'height of a flag on the screen, whole view 1424x861', unit: 'px', min: 10, own: 'below that it is a speck', by: 'page', owner: 'art', spoilt: 'sideways', witness: seen('flags in the picture', 8) },
    'flag.edge': { ref: 'E15', says: '从侧面也看得见', what: 'narrowest flag cloth over 24 yaws, in pixels of the picture, share of its widest', unit: '%', min: 40, own: 'still a cloth and not a line', by: 'page', owner: 'engine, art', spoilt: 'sideways', witness: seen('yaws at which the flag was found', 24) }
  },

  // ------------------------------------------------------------ C3, C4, E14
  waits: {
    'wait.comes': { ref: 'C3, E14', says: '等我（确定的）：拿着纸走到我旁边举手', what: 'five certain waits, at my table and on the lawn: people who after 25 s are not on a waiting place, or without the sheet, or without a raised hand', unit: '', max: 0, own: 'the 25 s: across the park from the furthest seat', by: 'sim', owner: 'sim', spoilt: 'homely', witness: seen('certain waits', 40) },
    'wait.places': { ref: 'E14', says: '我身边和桌边一共 8 个等候位', what: 'eight and ten who wait, at the table and around me on open lawn: the fewest who stand on a waiting place', unit: '', min: 8, by: 'sim', owner: 'sim', spoilt: 'homely', witness: seen('certain waits', 40) },
    'wait.near': { ref: 'C3, E14', says: '走到我旁边 / 我身边和桌边', what: 'five, eight and ten who wait while I sit at my table: distance to me of the one furthest away on a waiting place', unit: 'm', max: 2.6, own: 'V011 gives none. The 1.9 m of me.beside do not fit here: the table and its seats take up half of the ring (check-whole.md F5). 2.6 m is still my end of the table, whose other end is 6 m away; the branch has 2.49', by: 'sim', owner: 'sim', spoilt: 'faraway', witness: seen('people on a waiting place', 20) },
    'wait.apart': { ref: 'E14', says: '两两相距 ≥ 0.55 米', what: 'the same: shortest distance between two of them, or one of them and me', unit: 'm', min: 0.55, by: 'sim', owner: 'sim', spoilt: 'squeeze', witness: seen('certain waits', 40) },
    'wait.ninth': { ref: 'E14', says: '坐不下的留在座位上举手', what: 'the ninth and tenth who are not at their own seat with a raised hand', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'meek', witness: seen('people for whom there is no place', 4) },
    'wait.sits': { ref: 'C3', says: '等了 60 秒，在我旁边坐下', what: 'from the start of the wait to sitting', unit: 's', min: 59, max: 62, own: 'the 60 is V011; 2 s to bend the knees', by: 'sim', owner: 'sim', spoilt: 'tired', witness: seen('people who waited 3 min') },
    'wait.stays': { ref: 'C3', says: '…在我旁边坐下', what: 'the two minutes after sitting down, nobody answers: steps in which they do not sit, or have left the place beside me', unit: '', max: 0, own: 'the two minutes', by: 'sim', owner: 'sim', spoilt: 'fidget', witness: seen('steps after sitting down', 1000) },
    'wait.paper': { ref: 'C3', says: '纸还在手里', what: 'steps without the sheet from arriving to 3 min later', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'loser', witness: seen('steps', 1000) },
    'wait.guess': { ref: 'C3', says: '推测的等待留在原位，仍是“?”', what: 'how far a guessed wait walks; on the page also a "?" and no "!"', unit: 'm', max: 0.02, own: 'stays in place', by: 'sim+page', owner: 'sim', spoilt: 'pushy', witness: seen('guessed waits') },
    'wait.done': { ref: 'C3', says: '等我（确定的）', what: 'answered: until he sets out for his seat', unit: 's', max: 1, own: 'one beat, as me.join', by: 'sim', owner: 'sim', spoilt: 'glued', witness: seen('people who stood beside me') },
    'smoke.on': { ref: 'C4', says: '出错：电脑上冒小团烟', what: 'error at the seat: until the first puff', unit: 's', max: 2, own: 'before the eye has moved on', by: 'sim+page', owner: 'sim', spoilt: 'damp', witness: seen('puffs that came') },
    'smoke.place': { ref: 'C4', says: '电脑上冒小团烟', what: 'first picture of the first puff, four seats: distance to a point 0.12 m over the laptop', unit: 'm', max: 0.25, own: 'the width of the laptop', by: 'sim+page', owner: 'sim', spoilt: 'chimney', witness: seen('people with an error and an open laptop', 4) },
    'smoke.off': { ref: 'C4', says: '恢复后散掉', what: 'recovered: until the last puff is gone', unit: 's', min: 0.3, max: 3.5, own: 'drifts off, neither cut nor lasting', by: 'sim', owner: 'sim', spoilt: 'fire', witness: seen('puffs in the air when it recovers') },
    'smoke.false': { ref: 'C4', says: '出错', what: 'fresh puffs over people without an error, or over one who is carried or stands in the photo', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'fire', witness: seen('puffs over the one with an error', 50) }
  },

  // ------------------------------------------------------------ C5, E13
  folders: {
    'folder.first': { ref: 'C5', says: '把文件夹放在我位子前的桌上', what: 'two deliveries at once: first picture of each new folder on the table, distance of the very person whose folder it is', unit: 'm', max: 1, own: 'arm’s length and a bit', by: 'sim+page', owner: 'sim', spoilt: 'magic', also: ['errand'], witness: seen('folders put down', 6) },
    'folder.place': { ref: 'C5', says: '把文件夹放在我位子前的桌上', what: 'where folders lie, old and new, me here and away: distance to my seat, plus 10 for one that does not lie on the table top', unit: 'm', max: 1, own: 'within my reach; the table is 6.6 m long', by: 'sim+page', owner: 'sim', spoilt: 'shelf', witness: seen('folders that lay still', 6) },
    'folder.brought': { ref: 'E13', says: '窗口开着时新出现的未读交付都由他走过来放，包括没有文件的一轮', what: 'two deliveries at once, me here and away, with files and without: folders that their own person did not carry there and put down, or that never came', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'magic', also: ['errand'], witness: seen('folders', 6) },
    'folder.old': { ref: 'E13', says: '打开窗口时已有的、历史和重放的，直接在桌上', what: 'old deliveries that do not lie there in the next step, or that somebody carries', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'porters', witness: seen('folders on the table', 6) },
    'folder.back': { ref: 'C5', says: '再走回去', what: 'couriers not at their place at the end', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'loiter', witness: seen('folders put down', 6) },
    'folder.count': { ref: 'C5', says: '还没看的交付（最多画 6 份）', what: 'folders on the table against min(6, not looked at), 0 to 9 of them and back to 0, me here and away: differences', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'hoard', witness: seen('folders at once', 6) },
    'folder.open': { ref: 'C5', says: '点它打开最新一份', what: 'states in which a click on the pile would not open the newest, or something can be clicked although there is none; on the page the panel that opens', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'oldest', witness: seen('folders at once', 6) },
    'folder.less': { ref: 'C5', says: '看过就少一份', what: 'looked at (on the page: from the pile, the bubble, the side panel): until the pile is one less', unit: 's', max: 1, own: 'seen as the answer to having looked', by: 'sim+page', owner: 'sim', spoilt: 'clingy', witness: seen('piles of three', 3) },
    'folder.pop': { ref: 'D4', says: '位置和速度都连续', what: 'largest change of one folder’s fade or height from one picture to the next at 144, share of the whole', unit: '%', max: 35, own: 'three pictures at least from there to gone', by: 'sim', owner: 'sim', spoilt: 'blink', witness: seen('piles of three', 3) }
  },

  // ------------------------------------------------------------ C6, E17 to E21
  photo: {
    'photo.button': { ref: 'C6', says: '顶栏一个按钮', what: 'park shown: buttons for the photo in the top bar more or fewer than one; pixel office shown: any', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'everywhere', witness: seen('both pictures of the office opened', 2) },
    'photo.time': { ref: 'C6', says: '大家到大树下站好', what: 'from the button until all stand and look, 16 people; 15 at work, and 6 at work with 9 free', unit: 's', max: 8, own: 'the longest one waits for a group; the first check found 4.8 to 7.4 with ways around people', by: 'sim', owner: 'sim', spoilt: 'leisurely', witness: seen('people in the group', 24) },
    'photo.missing': { ref: 'C6', says: '大家', what: 'of 15 people and me: those not in the group', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'leftout', witness: seen('people in the group', 24) },
    'photo.most': { ref: 'E17', says: '最多 16 人', what: '26 people in the park: people in the photo', unit: '', max: 16, by: 'sim', owner: 'sim', spoilt: 'everyone', witness: seen('people in the park', 20) },
    'photo.first': { ref: 'E17', says: '主要同事优先', what: 'the same: sessions left out although somebody without one is in it', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'reversed', witness: seen('people in the photo', 16) },
    'photo.helpers': { ref: 'E17', says: '帮手不来', what: 'the same: helpers in the photo', unit: '', max: 0, by: 'sim', owner: 'sim', spoilt: 'everyone', witness: seen('helpers in the park', 3) },
    'photo.faces': { ref: 'E17', says: '镜头停稳后看脸：有脸被别人或树干挡住一半以上才重新站位', what: 'faces hidden for more than half once everybody stands, the view released at yaw 0, 60, 90, 180, 270 and pitch 20, 22, 34, and with 24 at work in the park at 18 yaws, pitch 20; the simulation read with its own geometry, on the page from the pixels (each person once in a flat colour of their own), also cut by the edge', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'queue', witness: seen('faces looked at', 400) },
    'photo.steady': { ref: 'E17', says: '不按固定角度，也不在转动途中换', what: 'people who take another place while the view turns, or after it came to rest with every face to be seen', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'fidgety', witness: seen('turns of more than 60 degrees, and one after which they do take new places', 3) },
    'photo.pitch': { ref: 'E17', says: '合影时俯仰最低 20 度', what: 'lowest pitch at rest while the photo is on, pulled down as far as it goes', unit: 'deg', min: 20, by: 'page', owner: 'engine', spoilt: 'lowdown', witness: seen('drags that would go below 14 degrees', 2) },
    'photo.look': { ref: 'C6', says: '看向镜头；角度可以自己转', what: 'the view turned by 90 degrees either way and by 25 and let go: angle between where a face looks (body, shoulders and head) and the viewer, the worst', unit: 'deg', max: 20, own: 'both eyes are seen; the poses themselves turn a head by 7', by: 'sim', owner: 'sim', spoilt: 'backs', also: ['dreamers'], witness: seen('people in the group', 40) },
    'photo.marks': { ref: 'E18', says: '等我的标记和边上的头像合影时仍在画面上，不进照片', what: 'photo on, two who wait, one of them off the picture: marks or heads missing on the screen, or to be found in the image', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'hushed', witness: seen('certain waits', 2) },
    'photo.clean': { ref: 'C6, E19', says: '照片上不出现人名、项目名', what: 'names of people or projects, bubbles, buttons, labels in the image', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'brag', witness: seen('names on the screen in front of which the image was made', 5) },
    'photo.edge': { ref: 'C6', says: '一张带纸边、日期、“今天完成 N 件”的图', what: 'of paper edge, date of the fixed clock, line with the number: missing', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'bareprint', witness: seen('images') },
    'photo.count': { ref: 'E19', says: '“今天完成 N 件”= 今天交出了文件的轮数（同一轮算一件，演示不算，重启后不丢）', what: 'the number on the image against `stats.today.finished` and against a list by hand: 3 rounds with files, one of which goes on by itself and hands in files a second time, 2 without, 1 of the demonstration, 1 of yesterday, a restart in between: 3', unit: '', max: 0, by: 'page', owner: 'page, main', spoilt: 'brag', also: ['tally'], witness: seen('deliveries with files today, of 3 rounds', 4) },
    'photo.blank': { ref: 'E19', says: '未知或 0 时整行不写', what: 'images with the line although the number is 0 or not known', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'zero', witness: seen('images, and one with the line at 3', 3) },
    'photo.still': { ref: 'D9', says: '没有东西动时一帧都不画', what: 'all in place: steps in 5 s that ask for a picture; on the page the pictures', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'posing', witness: seen('steps while the group stands', 200) },
    'photo.shot': { ref: 'D1', says: '从不掉帧', what: 'the shutter, no hand on the island: longest time between two pictures while the image is made', unit: 'ms', max: 50, own: 'check-whole.md C18. V011’s 20 ms are for a drag, and that is photo.drag', by: 'live', owner: 'engine, page', spoilt: 'bigprint', witness: seen('images') },
    'photo.drag': { ref: 'D1', says: '整段拖动里没有超过 20 ms 的帧', what: 'the shutter in the middle of a drag: longest frame of the drag, and longest time between two pictures', unit: 'ms', max: 20, by: 'live', owner: 'engine, page', spoilt: 'bigprint', witness: seen('images made with a hand on the island') },
    'photo.then': { ref: 'D1', says: '整段拖动里没有超过 20 ms 的帧', what: 'the shutter, and at once a drag (the button down 60 ms after the click): longest frame of the drag, and longest time between two pictures', unit: 'ms', max: 20, by: 'live', owner: 'engine, page', spoilt: 'bigprint', witness: seen('images still in the making when the drag began') },
    'photo.held': { ref: 'E21', says: '手里拎着人时按合影：先放下，再集合', what: 'the one in the hand: still in the air 1.5 s later, or not in the group', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'clutch', witness: seen('people in the hand when the button is pressed') },
    'photo.back': { ref: 'C6, E17', says: '拍完各回原来的位子', what: 'after the picture (on the page also Esc and the cross): people who 20 s later are not at the very place they had before, at work or free', unit: '', max: 0, own: 'the 20 s: the longest way back', by: 'sim+page', owner: 'sim', spoilt: 'stuckfast', also: ['musical'], witness: seen('people in the group', 24) },
    'photo.save': { ref: 'E20', says: '保存用系统的“另存为”，只写到使用者当场选的位置', what: 'files written without the dialog or beside the chosen place; cancel writes one; test run with the folder for tests', unit: '', max: 0, by: 'page', owner: 'main', spoilt: 'fixedfile', witness: seen('images saved, readable, at full size', 2) }
  },

  // ------------------------------------------------------------ A1, A5, A6, A9
  views: {
    'pan.shift': { ref: 'A1', says: '右键拖动或 Shift + 拖动 = 平移', what: 'both ways, 200 px: turn of the island, plus 100 if it did not move aside', unit: 'deg', max: 0.05, own: 'as home.front in limits.mjs', by: 'page', owner: 'engine', spoilt: 'onehand', witness: seen('drags', 4) },
    'near.middle': { ref: 'A5', says: '镜头靠近并跟着他', what: 'the followed person walks across the park: greatest distance from where the camera holds them', unit: 'px', max: 12, own: 'a quarter of a head, close', by: 'page', owner: 'engine', spoilt: 'loose', witness: seen('metres the person walked', 5) },
    'near.around': { ref: 'A5', says: '仍可以绕着他转', what: 'turned by 180 degrees: way of the person over the screen', unit: 'px', max: 12, own: 'as near.middle', by: 'page', owner: 'engine', spoilt: 'offcentre', witness: seen('turns by 180 degrees', 2) },
    'near.leave': { ref: 'A5', says: '双击空地回全景', what: 'double click on open ground: rest of zoom, turn and place against the front view; still following = 100', unit: '%', max: 1, own: 'nothing the eye finds', by: 'page', owner: 'engine', spoilt: 'loose', witness: seen('people who were followed before', 2) },
    'edge.missing': { ref: 'A6', says: '有人在等而他不在画面里（放大后，或被挡住）：画面边上出现他的头像', what: 'certain waits off the picture or behind something without a head at the edge 0.5 s later, twelve views', unit: '', max: 0, own: 'the 0.5 s', by: 'page', owner: 'engine, page', spoilt: 'blind', witness: seen('people who wait and cannot be seen', 8) },
    'edge.false': { ref: 'A6', says: '有人在等而他不在画面里', what: 'heads for people who can be seen, or who do not wait for certain', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'gallery', witness: seen('heads for people who do wait and cannot be seen, in the same run', 4) },
    'edge.click': { ref: 'A6', says: '点一下镜头转过去', what: 'after a click on the head and the flight: people still not to be seen', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'blind', witness: seen('heads clicked', 4) },
    'home.button': { ref: 'A9', says: '现有的“适应窗口”按钮改成“回到主视角” / “Front view”，不另加按钮；位置固定、始终在', what: 'corner toolbar, zh and en, at home and after turn, tilt, zoom, shift, follow: buttons of the new name more or fewer than one, any of the old name, and states in which it is somewhere else', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'twobuttons', witness: seen('states looked at, both languages', 12) },
    'home.faint': { ref: 'A9', says: '在主视角时变淡', what: 'strength of the button at home against away', unit: '%', max: 70, own: 'the difference is seen without comparing', by: 'page', owner: 'page', spoilt: 'plain', witness: seen('looks read in both states', 2) },
    'home.state': { ref: 'A9', says: '视角离开主视角时图标变实，在主视角时变淡', what: 'after turn, tilt, zoom, shift, follow, and home by each of the three ways: wrong looks', unit: '', max: 0, by: 'page', owner: 'page, engine', spoilt: 'plain', witness: seen('changes of view', 8) }
  },

  // ------------------------------------------------------------ A7, A9, E23, E24
  handle: {
    'handle.hidden': { ref: 'A7', says: '鼠标移上去时岛下方出现一个小把手', what: 'handles to be seen, or to be hit by the pointer, 0.6 s after the pointer left the island and nobody holds it', unit: '', max: 0, own: 'the 0.6 s: it lingers 0.3 s so that the way down to it is possible, and fades', by: 'page', owner: 'widget', spoilt: 'stuck', witness: seen('handles seen while the pointer was on the island', 3) },
    'handle.shown': { ref: 'A7', says: '…出现一个小把手', what: 'pointer over the island: until the handle can be used', unit: 's', max: 0.3, own: 'the hand is not faster than that', by: 'page', owner: 'widget', spoilt: 'latecomer', witness: seen('times the pointer came', 3) },
    'handle.turn': { ref: 'A7', says: '左右拖它也能转', what: 'turn after a drag of 100 px on the handle, either way, also past the edge of the handle (the smaller)', unit: 'deg', min: 20, own: 'a side of the island in two or three pulls', by: 'page', owner: 'widget', spoilt: 'stuck', witness: seen('drags', 2) },
    'handle.window': { ref: 'A7', says: '其余拖动仍然是移动挂件', what: 'window moves asked for while the handle or the wheel turns the island', unit: '', max: 0, by: 'page', owner: 'widget', spoilt: 'towed', witness: seen('window moves from a drag on the island in the same run') },
    'handle.rest': { ref: 'A7', says: '其余拖动仍然是移动挂件', what: 'drags on the lawn, a table, a tree and the rim of the island: how many do not move the window, or turn the island', unit: '', max: 0, by: 'page', owner: 'widget', spoilt: 'stuck', witness: seen('drags of 60 px', 4) },
    'handle.home': { ref: 'A9', says: '挂件小岛：双击岛上空地或小把手回正面', what: 'double click on the handle: left of the turn, plus 100 for a window move', unit: 'deg', max: 0.1, own: 'as widget.home in limits.mjs, by the eye', by: 'page', owner: 'widget', spoilt: 'stuck', witness: seen('islands that were turned away before', 2) },
    'widget.close': { ref: 'E24', says: '挂件照发（用来关名片）', what: 'card open, list open: clicks on empty ground that leave them open', unit: '', max: 0, by: 'page', owner: 'engine, widget', spoilt: 'mute', witness: seen('cards and lists that were open', 2) },
    'widget.only': { ref: 'E23', says: '挂件只有小烟', what: 'on the map of the widget: things drawn besides smoke, things that can be touched, and plays that begin', unit: '', max: 0, by: 'sim+page', owner: 'sim', spoilt: 'party', witness: seen('puffs of smoke', 20) },
    'second.all': { ref: 'E23', says: '副屏显示 B、C 的全部过程', what: 'plane, flag, folder, smoke, sheet, stroll, photo on the second screen while the main window has them: kinds missing', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'partial', witness: seen('kinds in the main window', 6) },
    'second.pointer': { ref: 'E23', says: '不接鼠标', what: 'drags, clicks and wheel on the second screen that change anything', unit: '', max: 0, by: 'page', owner: 'engine, page', spoilt: 'touchable', witness: seen('events that do change the main window', 5) },
    'queue.none': { ref: 'E23', says: '排队小人和状态条都没有', what: 'the same moments with the queue and the status bar: planes, flags, folders, smoke in their pictures', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'spill', witness: seen('people in the queue whose state changes', 3) }
  },

  // ------------------------------------------------------------ E11
  less: {
    'less.show': { ref: 'E11', says: '纸飞机、落叶、水波、挥手、小鸟、鸭子上岸不演', what: 'reduced motion, eleven plays: planes, leaves, birds, rings, ducks on land, waves, people on their way, counted in every step', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'busybody', witness: seen('plays whose result came', 10) },
    'less.late': { ref: 'E11', says: '减少动态效果时只显示结果：人直接在新位置，文件夹直接在桌上，合影直接站好', what: 'the same: steps until the result is there', unit: '', max: 1, own: '"directly" = in the next step', by: 'sim+page', owner: 'sim, engine', spoilt: 'busybody', witness: seen('plays whose result came', 10) },
    'less.hand': { ref: 'E11', says: '拎人仍跟手，松手直接落地', what: 'the same: steps from letting go until the feet are down; 100 and more = away from the hand by the rest in px', unit: '', max: 1, own: '"directly" = in the next step', by: 'sim+page', owner: 'sim, engine', spoilt: 'busybody', witness: seen('people who were lifted') }
  },

  // ------------------------------------------------------------ A2 to A4, D4 (the picture; needs the turning gate passed)
  look: {
    'look.front': { ref: 'A2', says: '正面静止画面与 v0.1.0 一致', what: 'the same people, states and clock, yaw 0, home: pixels that differ from v0.1.0 by more than 12 of 255, without flags, folders and other new things', unit: '%', max: 1, own: 'the grain of the paper and the smoothing of edges; look at the map of differences whatever the number says', by: 'page', owner: 'art, engine', spoilt: 'repaint', witness: seen('pictures compared', 2) },
    'look.shadow': { ref: 'A2', says: '阴影都落在画面右边', what: 'yaw 0, 90, 180, 270: shadows of ten posts, trees and people whose middle is not to the right of their foot', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'sunstill', witness: seen('shadows', 40) },
    'look.ink': { ref: 'A2', says: '墨线粗细不变', what: 'width of the ink of the same ten edges over 24 yaws: widest against narrowest', unit: '%', max: 25, own: 'a quarter of 1 to 2 px cannot be told; the rest is smoothing', by: 'page', owner: 'engine', spoilt: 'thickline', witness: seen('widths read', 200) },
    'crown.part': { ref: 'A4', says: '只淡真正挡住人的那一部分树冠，不整棵一起淡', what: 'one person behind the edge of the big crown: share of the crown that has gone thin', unit: '%', max: 50, own: 'a person covers less than a tenth of it; the seam is soft', by: 'page', owner: 'engine, art', spoilt: 'balding', witness: seen('people behind the crown whose face can be found', 3) },
    'crown.back': { ref: 'A4', says: '转开后恢复', what: 'the view turned away: thinnest place of the crown 1.5 s later', unit: '%', min: 98, own: 'solid to the eye', by: 'page', owner: 'engine', spoilt: 'balding', witness: seen('crowns that were thin before', 3) },
    'crown.jumps': { ref: 'D4', says: '树冠淡出…都用临界阻尼弹簧', what: 'strength of the thin place: change of speed per frame, 480 against 120, also when it turns back half way; and the largest share of it that comes in one picture of 480', unit: '%', max: 40, own: 'as home.jumps in limits.mjs', by: 'page', owner: 'engine', spoilt: 'flick', witness: seen('times it went thin', 3) }
  },

  // ------------------------------------------------------------ everything together
  alive: {
    'amber.false': { ref: 'C3', says: '等我（确定的）', what: 'nobody waits, everything else plays (15 people, flags, folders, smoke, basket, ducks): points in the amber of waiting in the picture', unit: 'px', max: 0, own: 'amber is kept for "somebody waits for you"', by: 'page', owner: 'art', spoilt: 'sunset', witness: seen('amber points once one certain wait is added', 20) },
    'alive.median': { ref: 'D1', says: '中位数 ≤ 6 ms', what: 'turning for 3 s while a plane flies, somebody delivers, leaves fall, smoke rises, a duck walks; 15 people with 8 steps each, after 3 s of turning', unit: 'ms', max: 6, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('things of each of these five kinds in the picture', 5) },
    'alive.p95': { ref: 'D1', says: '95% ≤ 10 ms', what: 'the same as the first drag after opening', unit: 'ms', max: 10, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('things of each of these five kinds in the picture', 5) },
    'alive.max': { ref: 'D1', says: '没有超过 20 ms 的帧', what: 'the same, longest frame', unit: 'ms', max: 20, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('things of each of these five kinds in the picture', 5) },
    'alive.gap': { ref: 'D1', says: '没有超过 20 ms 的帧', what: 'the same, longest time between two pictures', unit: 'ms', max: 20, by: 'live', owner: 'engine', spoilt: 'treacle', witness: seen('things of each of these five kinds in the picture', 5) },
    'crowd.task': { ref: 'D8', says: '数据更新、标签排版、寻路、头像生成不能造成长帧', what: 'ten new sessions with 8 steps each in the middle of a drag: longest single piece of work of the page', unit: 'ms', max: 10, own: 'as guests.task in limits.mjs, whose newcomers have no steps', by: 'live', owner: 'engine, sim', spoilt: 'pileup', witness: seen('newcomers who are there at the end, with flags', 10) },
    'crowd.gap': { ref: 'D1', says: '没有超过 20 ms 的帧', what: 'the same: longest time between two pictures', unit: 'ms', max: 20, by: 'live', owner: 'engine, sim', spoilt: 'pileup', witness: seen('newcomers who are there at the end, with flags', 10) },
    'play.uploads': { ref: 'D1', says: '着色器、模型、缓冲都提前备好，不在手势里编译或上传', what: 'shaders, models, buffers made when each thing plays for the first time', unit: '', max: 0, by: 'page', owner: 'engine', spoilt: 'treacle', witness: seen('kinds of things that were drawn for the first time', 9) },
    'play.still': { ref: 'D9', says: '没有东西动时一帧都不画', what: 'after each play has ended, nobody at work: steps in 5 s that ask for a picture; on the page the pictures', unit: '', max: 0, by: 'sim+page', owner: 'sim, engine', spoilt: 'restless', witness: seen('plays during which something moved', 9) },
    'words.dots': { ref: 'V011, heading', says: '不加中间点分隔', what: 'middle dots in any text of the new surfaces, zh and en', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'dotted', witness: seen('texts read', 10) },
    'words.teach': { ref: 'V011, heading', says: '不加页面教程文字', what: 'texts on the page, zh and en, that are not in v0.1.0 and not on the list: the photo (button, take, cancel, save, close, the line with N, what went wrong), "Front view"', unit: '', max: 0, by: 'page', owner: 'page', spoilt: 'dotted', witness: seen('texts read', 10) }
  }
};

/** @type {Record<string, Row>} */
export const LIMITS = Object.assign({}, ...Object.values(SCENES));
/** which scene brings which rows (run.mjs ROWS) @type {Record<string, string[]>} */
export const ROWS = Object.fromEntries(Object.entries(SCENES).map(([k, v]) => [k, Object.keys(v)]));

export { SPOILT, spoilSource };

// ---- nothing half done gets in

const wrong = [];
for (const [scene, rows] of Object.entries(ROWS)) for (const id of rows) {
  const l = /** @type {Row} */ (LIMITS[id]);
  for (const k of /** @type {const} */ (['ref', 'says', 'what', 'owner'])) if (!l[k]) wrong.push(`${id}: no ${k}`);
  if (!l.witness?.what || !(l.witness.min >= 1)) wrong.push(`${id}: no witness`);
  if (l.min === undefined && l.max === undefined) wrong.push(`${id}: no limit`);
  if (!['sim', 'sim+page', 'page', 'live'].includes(l.by)) wrong.push(`${id}: who judges it?`);
  if ('own' in l && (typeof l.own !== 'string' || l.own.length < 5)) wrong.push(`${id}: own without a reason`);
  for (const name of [l.spoilt, ...(l.also ?? [])]) {
    const s = SPOILT[name];
    if (!s) {
      wrong.push(`${id}: no spoilt version ${name}`);
      continue;
    }
    if (l.by.startsWith('sim') && !spoilSource(name)) wrong.push(`${id}: ${name} cannot be run in the simulation`);
    (s.rows ??= []).push(id);
    s.scene ??= scene;
  }
}
const all = Object.values(ROWS).flat();
if (new Set(all).size !== all.length) wrong.push('a row stands in two scenes');
for (const [name, s] of Object.entries(SPOILT)) if (!s.rows?.length) wrong.push(`${name}: spoils no row`);
if (wrong.length) throw new Error(`rows.mjs:\n  ${wrong.join('\n  ')}`);
