import type { ActionFlags } from "./actions";

/** What one device reports each time the input hub samples it (once per sim step). */
export interface DeviceState {
  held: ActionFlags;
  /** Went down since the previous poll. */
  pressed: ActionFlags;
  moveX: number;
  moveY: number;
}

export interface InputSource {
  poll(): DeviceState;
  /** Camera look delta since the last call, in radians (view-only, not part of the sim). */
  consumeLook(): { dx: number; dy: number };
}
