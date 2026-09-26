export interface ContractNode { name: string; parent: string | null; t: [number, number, number]; holds: string }
export interface ContractMaterial { name: string; color: string; finish: string; use: string }
export interface ContractModel {
  id: string;
  file: string;
  kind: "character" | "enemy" | "prop" | "weapon";
  title: string;
  /** Quality floor for new deliveries (the prompts' self-check fails under it); the game does not enforce it. */
  minTriangles?: number;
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
export interface CheckStats { triangles: number; materials: number; min: number[]; max: number[] }
export const FRONT: Record<string, string>;
export function readGlbJson(buf: Uint8Array): Record<string, unknown>;
export function checkModel(buf: Uint8Array, model: ContractModel, tol?: number): { failures: string[]; stats: CheckStats };
