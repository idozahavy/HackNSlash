export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Full volume within this distance (m): the fight around the hero is never quieter than the hero. */
const NEAR = 4;
/** Inverse-distance rolloff: 4 / (4 + 1.07 * 26) puts 30 m about 18 dB down. */
const ROLLOFF = 1.07;
const FAR = 60;
/** Never hard-pan: a sound fully in one ear is tiring on headphones. */
const PAN_WIDTH = 0.85;
/** Pan fades in over this distance so sources on top of the listener stay centred. */
const PAN_RAMP = 2;
/** A little quieter behind the listener (up to -2 dB): a cheap front/back cue without HRTF. */
const REAR_DIP = 0.2;

export function distanceGain(d: number): number {
  const dist = Math.min(d, FAR);
  return dist <= NEAR ? 1 : NEAR / (NEAR + ROLLOFF * (dist - NEAR));
}

/**
 * Stereo pan (-1 left .. 1 right) and gain for a source heard from `ear`, facing `yaw`.
 * yaw 0 faces +z and positive yaw turns right (clockwise from above), so the right-hand
 * direction is (cos yaw, -sin yaw) in the x/z plane.
 */
export function spatialize(src: Vec3, ear: Vec3, yaw: number, out: { pan: number; gain: number } = { pan: 0, gain: 1 }): { pan: number; gain: number } {
  const dx = src.x - ear.x;
  const dz = src.z - ear.z;
  const flat = Math.hypot(dx, dz);
  const dist = Math.hypot(flat, src.y - ear.y);
  if (flat < 1e-6) {
    out.pan = 0;
    out.gain = distanceGain(dist);
    return out;
  }
  const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / flat;
  const front = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / flat;
  const rear = front < 0 ? 1 + REAR_DIP * front : 1;
  out.pan = side * PAN_WIDTH * Math.min(1, flat / PAN_RAMP);
  out.gain = distanceGain(dist) * rear;
  return out;
}
