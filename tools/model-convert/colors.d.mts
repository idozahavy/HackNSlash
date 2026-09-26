import type { ContractModel } from "../../src/view/models/modelCheck.mjs";

export type Lab = [number, number, number];
export function srgbToLinear(c: number): number;
export function hexToLinear(hex: string): [number, number, number];
export function linearToOklab(rgb: [number, number, number]): Lab;
export function hexToOklab(hex: string): Lab;
export function labDistance(p: Lab, q: Lab, wl?: number): number;
export function nearest(lab: Lab, refs: { name: string; labs: Lab[] }[], wl?: number): { name: string | null; distance: number };
export interface ColorRemap { to: string; from?: string[]; nodes?: string[]; near?: Lab; within?: number; box?: { min: number[]; max: number[] } }
export interface ColorMap { palette: Record<string, Lab[]>; remap: ColorRemap[]; allow: Record<string, string[]> }
export function parseColorMap(json: unknown, model: Pick<ContractModel, "materials" | "nodes"> & { id?: string }, meshNodes: string[]): ColorMap;
