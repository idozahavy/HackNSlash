/**
 * The frame-data panel's model: one move's frame data laid out on a timeline (startup, active windows,
 * recovery, then the chain and pause windows after it ends). Pure: built from src/combat/framedata.ts,
 * which derives everything from the MoveDefs the sim runs.
 */
import type { ComboTiming } from "../combat/combo";
import { findFrameData, frameTables, type FrameData, type WindowKind } from "../combat/framedata";

export type SegKind = "startup" | WindowKind | "gap" | "recovery" | "chain" | "pause";

export interface TimelineSeg {
  kind: SegKind;
  from: number;
  to: number;
}

export interface FrameTimeline {
  id: string;
  name: string;
  /** Table the move belongs to (Blade, Gauntlets, Magic, Items, Reactions, Enemies). */
  table: string;
  total: number;
  /** Frames the timeline spans: the move plus its after-windows. */
  span: number;
  segs: TimelineSeg[];
  cancelFrom: number;
  interruptFrom: number;
  /** Attack presses from here on are buffered into the next move. */
  bufferFrom: number | null;
  startup: number | null;
  active: number;
  recovery: number;
  onHit: number | null;
  damage: number;
  /** Knockdown / launch first hit: advantage does not apply. */
  knockdown: boolean;
  landing: string | null;
  note: string | null;
}

function tableOf(id: string): { name: string; timing: ComboTiming | undefined } {
  for (const t of frameTables()) if (t.moves.some((m) => m.id === id)) return { name: t.name, timing: t.timing };
  return { name: "", timing: undefined };
}

/** Timeline of a move by id, or null when the id is unknown. */
export function moveTimeline(id: string): FrameTimeline | null {
  const fd = findFrameData(id);
  if (!fd) return null;
  const t = tableOf(id);
  return frameTimeline(fd, t.timing, t.name);
}

export function frameTimeline(fd: FrameData, timing?: ComboTiming, table = ""): FrameTimeline {
  const timed = fd.active.filter((w) => w.kind !== "land").sort((a, b) => a.from - b.from);
  const segs: TimelineSeg[] = [];
  const startup = fd.startup ?? fd.total;
  if (startup > 0) segs.push({ kind: "startup", from: 0, to: Math.min(startup, fd.total) });
  let cursor = startup;
  let active = 0;
  for (const w of timed) {
    const from = Math.max(w.from, 0);
    const to = Math.min(Math.max(w.to, from + 1), fd.total);
    if (from > cursor) segs.push({ kind: "gap", from: cursor, to: from });
    if (to > Math.max(from, cursor)) {
      segs.push({ kind: w.kind, from: Math.max(from, cursor), to });
      active += to - Math.max(from, cursor);
    }
    cursor = Math.max(cursor, to);
  }
  if (cursor < fd.total) segs.push({ kind: "recovery", from: cursor, to: fd.total });
  let span = fd.total;
  if (timing) {
    segs.push({ kind: "chain", from: fd.total, to: fd.total + timing.chainGrace });
    segs.push({ kind: "pause", from: fd.total + timing.pauseMin, to: fd.total + timing.pauseMax });
    span = fd.total + timing.pauseMax;
  }
  const first = timed[0];
  const land = fd.active.find((w) => w.kind === "land");
  return {
    id: fd.id, name: fd.name, table, total: fd.total, span, segs,
    cancelFrom: fd.cancelFrom, interruptFrom: fd.interruptFrom,
    bufferFrom: timing ? Math.max(0, fd.cancelFrom - timing.buffer) : null,
    startup: fd.startup, active, recovery: fd.recovery, onHit: fd.onHit, damage: fd.damage,
    knockdown: fd.onHit === null && first?.kind === "hit",
    landing: land ? `landing hit ${land.to - land.from} f, recovery ${fd.recovery} f` : null,
    note: fd.note ?? (fd.tell !== undefined ? `telegraph ${fd.tell} f` : null),
  };
}

/** "+3", "-2", "0" (frame advantage). */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}
