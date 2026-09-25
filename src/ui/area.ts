/**
 * The area accent (design/scheme.md, C): `data-area` on <html> switches the accent tokens in
 * src/ui/tokens.css. One area per Twilight look; the attribute is written only when it changes.
 */
export type Area = "plaza" | "neon" | "golden" | "eclipse";

const AREAS: readonly Area[] = ["plaza", "neon", "golden", "eclipse"];
let current: Area | null = null;

export function isArea(v: unknown): v is Area {
  return (AREAS as readonly unknown[]).includes(v);
}

/** Sets the root area (cheap to call every frame: compares against the cached value first). */
export function setArea(area: Area): void {
  if (area === current) return;
  current = area;
  document.documentElement.dataset.area = area;
}
