/**
 * What the park plays besides the people's states: the contract between the simulation (which
 * decides), the models (art/props.ts) and the engine (which draws and takes the pointer). Pure.
 *
 * Rule: a state is never invented. Everything here is either an answer to the pointer, a habit of
 * somebody who is free, or the picture of something the records say (a step done, a file delivered,
 * a request open, an error).
 */
import type { CollabBeatKind } from '../../../../../shared/collab';
import type { AgentId } from '../../../../../shared/types';

/** things that come and go or move; each is one model of art/props.ts */
export type PropKind =
  | 'plane' // a paper plane in the air
  | 'flag' // one step of the task list done, planted beside the seat
  | 'stick' // a step still to do: the bare stick
  | 'folder' // a delivery not looked at yet, on my table; for a moment also one just looked at, fading
  | 'smoke' // one puff over a laptop whose last call failed
  | 'leaf'
  | 'bird'
  | 'ripple' // a ring on the pond
  | 'lid' // the lid of a picnic basket (always drawn, the basket itself stands still)
  | 'sandwich'
  | 'duck' // swimming
  | 'duckWalk' // the same duck on land, waddling
  | 'paper'; // a sheet on the ground or in the air

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  /** 0 = solid … 1 = gone (washed out toward paper, then not drawn) */
  fade: number;
  /** picks one of the model's few colours */
  tint: number;
}

/** what the pointer can touch besides people */
export type TouchKind = 'tree' | 'pond' | 'basket' | 'duck' | 'folders';
export interface Touch {
  kind: TouchKind;
  /** which one: tree number (0 = the big one), blanket number, duck number; 0 otherwise */
  index: number;
  /** the ball around it, world units; the nearest one to the viewer under the pointer wins */
  x: number;
  y: number;
  z: number;
  r: number;
}

/**
 * What ParkSim offers on top of `set` / `step` / `settle`.
 *
 * Time: `step(dt, now, calm)`, any dt. Springs and ways give the same at 60 and at 144 steps a second.
 * `moving` stays true until everything has come to rest: nobody in the air, no plane, leaf or ring,
 * no folder that is still fading. At rest the park still has to be stepped about once a second, or a
 * delivery that arrives then counts as one that nobody saw.
 *
 * Reduced motion shows results only: call `settle()` after every `step` and every `set`. Planes,
 * leaves, birds, rings, waving and strolls are then not played, everybody is at the new place and in
 * the new pose at once, folders lie on the table, the photo stands. A lifted person still follows the
 * hand and is down as soon as they are let go.
 *
 * `calm` (focus mode, and also set with reduced motion): no planes, no strolls, no waving. People
 * still walk to where their state wants them and bring their folders, and the pointer is answered.
 *
 * A second screen gets all of this without the pointer: it steps its own ParkSim with the same
 * states and calls `play` for the same moments. The widget (map kind 'widget') gets `props` with smoke
 * only and no `touches`; every method below answers false or does nothing there. Whoever only draws
 * portraits (queue, status bar) needs nothing of this.
 */
export interface Stage {
  /** everything to draw this frame, appended to `out` */
  props(out: Prop[]): void;
  /** everything that can be touched right now, appended to `out` */
  touches(out: Touch[]): void;
  /**
   * The pointer touched a thing; false: nothing happens. One touch of the water is one wave (three
   * rings from one point), also when touched again at once. A tree lets go of birds only when the
   * last ones were away for 9 s; until then only leaves fall.
   */
  touch(kind: TouchKind, index: number, x: number, z: number): boolean;

  // a click on the ground: lookMe on the press, walkMe when no second press came in time, recallMe
  // when one comes after all

  /**
   * I look towards a point: the head at once, and when I stand the whole body follows. Over after a
   * second, or when I walk. False: I am not in the park, or the photo is on.
   */
  lookMe(x: number, z: number): boolean;
  /** I walk to the nearest free point (false: I am not in the park, or the photo is on) */
  walkMe(x: number, z: number): boolean;
  /**
   * The click was the first half of a double click. Takes back the look, and also the last `walkMe`
   * if it was less than 2 s ago: I turn around, and stand, sit or walk again where I did before, with
   * the same people around me; a round about the pond goes on. False: there was nothing to take back.
   */
  recallMe(): boolean;

  /**
   * A person is picked up (never me, nobody on the way out, not during the photo; false: not
   * this one). They stay where they are until the first `carry`. Caught again on the way down, they
   * go on from the height and speed they have.
   */
  lift(id: AgentId): boolean;
  /**
   * Their place on the ground, exactly and at once: x and z of the Actor are these when this
   * returns. They are kept on the island, unless `out`: seen from low down a hand over the island
   * holds somebody out in front of its edge (view/reach.ts says how far). Only the height (0.55 m) and
   * the legs, which trail behind, are on springs. Call it before `step`: the speed of the hand is
   * measured from step to step.
   */
  carry(x: number, z: number, out?: boolean): void;
  /**
   * Let go. They keep the speed of that moment and land on the nearest free ground of the island; from
   * the middle of the water, or from beyond the edge, they glide there first. No fixed time: about
   * 0.4 s on open ground.
   */
  drop(): void;

  /**
   * A live moment of the record, by the record's own kind (engine/api.ts OfficeBeat); false: not played.
   * A task handed over is a paper plane, at most three in the air. Until it arrives the person sits
   * and waits, unless their state has something else to say.
   * A delivery needs no moment: every new one a `set` shows is brought to my table by its person,
   * with files or without, one after the other; who is asked something meanwhile, or whose helper asks,
   * brings it when that is answered. Those from before the park opened, or from while
   * nobody stepped it for 3 s, lie there at once. The answer only tells whether it is being brought.
   */
  play(kind: CollabBeatKind, id: AgentId): boolean;

  /**
   * Everybody comes together under the big tree for the photo, and goes back to their own place
   * afterwards. Up to 16: me, then the main sessions, then who is here without one; no helpers.
   * Somebody in the hand is put down first. `yaw` = toward the viewer, as Spot.yaw (the camera's yaw
   * plus TO_VIEWER). Called again with another yaw they take new places for it (under 4 s).
   */
  gather(on: boolean, yaw?: number): void;
  /** they turn to look there from the places they have */
  lookTo(yaw: number): void;
  /**
   * How many faces of the photo are hidden by more than half for a camera at `yaw` (as in `gather`)
   * that looks down by `pitch` radians: by heads and bodies, also of people who are not in it, or by
   * the trunk. Meant for when the camera has come to rest and `gathered` is true: 0 → `lookTo(yaw)`,
   * more → `gather(true, yaw)`. Freshly placed for that yaw it is 0 from PHOTO_PITCH_MIN (sim/photo.ts)
   * on, also in a full park.
   */
  hiddenFaces(yaw: number, pitch: number): number;
  /** all who are in the photo stand in place */
  readonly gathered: boolean;
  /** the newest delivery on my table, for a click on the pile */
  readonly topFolder: AgentId | null;
}
