export interface ContractNode { name: string; parent: string | null; t: [number, number, number]; holds: string }
export interface ContractMaterial { name: string; color: string; finish: string; use: string }
export interface ContractModel {
  id: string;
  file: string;
  kind: "character" | "enemy" | "prop" | "weapon";
  title: string;
  maxTriangles: number;
  maxMaterials: number;
  bounds: { minY: [number, number]; maxY: [number, number]; halfWidthX: number; halfDepthZ: number };
  design: string[];
  restPose: string;
  nodes: ContractNode[];
  materials: ContractMaterial[];
}
export interface Contract {
  version: number;
  folder: string;
  tolerance: { position: number; rotation: number };
  finishes: Record<string, { metallic: number; roughness: number; emissive?: boolean }>;
  models: ContractModel[];
}
export const root: string;
export const FRONT: Record<string, string>;
export function loadContract(): Contract;
export function readGlbJson(buf: Uint8Array): Record<string, unknown>;
export function checkModel(
  buf: Uint8Array,
  model: ContractModel,
  tol?: number,
): { failures: string[]; stats: { triangles: number; materials: number; min: number[]; max: number[] } };
