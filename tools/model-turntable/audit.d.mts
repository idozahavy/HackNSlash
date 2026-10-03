export interface View { az: number; el: number }
export interface Layer {
  name: string;
  outlined: boolean;
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  indices: ArrayLike<number>;
}
export interface ShellReport { triangles: number; vertices: number; boundary: number; nonManifold: number; degenerate: number; closed: boolean }
export interface CloseReport { name: string; vertices: number; close: number; share: number; nearest: string | null }

export const GAME_LOWEST_PITCH: number;
export function views(): View[];
export function cameraPosition(target: readonly number[], distance: number, view: View): [number, number, number];
export function fitDistance(radius: number, fov: number, margin?: number): number;
export function viewLabel(view: View): string;
export function sheetLayout(count: number, tile: number, cols?: number, gap?: number, header?: number): { width: number; height: number; tiles: { x: number; y: number }[] };
export function isMagenta(r: number, g: number, b: number): boolean;
export function countMagenta(rgba: ArrayLike<number>): number;
export function countDiff(a: ArrayLike<number>, b: ArrayLike<number>, tol?: number): number;
export function countCoverage(rgba: ArrayLike<number>, bg: readonly number[], tol?: number): number;
export function idPalette(n: number, avoid?: readonly (readonly number[])[]): [number, number, number][];
export function classify(rgba: ArrayLike<number>, palette: readonly (readonly number[])[], ink: readonly number[] | null, maxDist?: number): Int16Array;
export function hiddenByOutline(off: ArrayLike<number>, on: ArrayLike<number>, n: number): { visible: number[]; hidden: number[] };
export function silhouetteInk(off: ArrayLike<number>, on: ArrayLike<number>, w: number, h: number, maxD?: number): { perimeter: number; outer: number; inner: number[] };
export function shellCheck(positions: ArrayLike<number>, indices: ArrayLike<number>, eps?: number): ShellReport;
export function closestOnTriangle(p: readonly number[], a: readonly number[], b: readonly number[], c: readonly number[]): number[];
export function closeLayers(layers: readonly Layer[], width: number): CloseReport[];
