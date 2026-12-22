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
  | 'folder' // a delivery not looked at yet, on my table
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

/** what ParkSim offers on top of set / step / settle */
export interface Stage {
  /** everything to draw this frame, appended to `out` */
  props(out: Prop[]): void;
  /** everything that can be touched right now, appended to `out` */
  touches(out: Touch[]): void;
  /** the pointer touched a thing; false: nothing happens */
  touch(kind: TouchKind, index: number, x: number, z: number): boolean;
  /** I walk to the nearest free point (false: I am not in the park) */
  walkMe(x: number, z: number): boolean;
  /** a person is picked up / carried to (x, z) / let go; never me */
  lift(id: AgentId): boolean;
  carry(x: number, z: number): void;
  drop(): void;
  /** a live moment of the record, by the record's own kind (engine/api.ts OfficeBeat); false: not played */
  play(kind: CollabBeatKind, id: AgentId): boolean;
  /** everybody comes together under the big tree for the photo, and goes back afterwards
   *  (up to 16; `yaw` = toward the viewer, as Spot.yaw; called again with another yaw they turn) */
  gather(on: boolean, yaw?: number): void;
  /** all who are in the photo stand in place */
  readonly gathered: boolean;
  /** the newest delivery on my table, for a click on the pile */
  readonly topFolder: AgentId | null;
}
