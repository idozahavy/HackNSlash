import type { Contract, ContractModel } from "../../src/view/models/modelCheck.mjs";
import type { ColorMap } from "./colors.mjs";

type V3 = [number, number, number];
export const BUDGET_SHARE: number;
export function worldPositions(model: ContractModel): Map<string, V3>;
export function meshNodes(model: ContractModel): string[];
export function resolvePoint(p: unknown, world: Map<string, V3>, where?: string): V3;

export interface PlanLink { node: string; carry: string[]; pivot: V3; template: V3[]; stations: [number, number]; r: number; index: number }
export interface PlanCut { a: string; b: string; labels: string[]; point: V3; normal: V3; dome: number; [k: string]: unknown }
export interface PlanChain { name: string; side: number; abduct: [number, number]; flex: [number, number]; root: Record<string, unknown>; links: PlanLink[]; joints: PlanCut[] }
export interface PlanRules {
  orient: "upright" | "reference";
  fit: { soleY: number; topY: number; eyeY?: number; centre: { y: [number, number]; x: number; z: number } } | null;
  regions: Record<string, { kind: string; [k: string]: unknown }[]>;
  materialNodes: { materials: string[]; node: string; region: unknown; minRadius: number }[];
  only: Record<string, string[]>;
  bias: { materials: string[]; box: number[][] | null; prefer: string; weight: number }[];
  chains: PlanChain[];
  cuts: PlanCut[];
  allow: Record<string, string[]>;
  zones: Record<string, { inside: boolean; region: unknown }>;
  caps: Record<string, string>;
}
export function resolveRules(model: ContractModel): PlanRules;

export interface Plan {
  version: number;
  id: string;
  kind: string;
  input: string;
  output: string;
  report: string;
  workDir: string;
  reference: string | null;
  existing: string | null;
  options: { facing: string; up: string; pose: string; node: string | null; debug: boolean; seed: number };
  triangles: { min: number; max: number; target: number };
  bounds: ContractModel["bounds"];
  tolerance: number;
  nodes: { name: string; parent: string | null; t: V3; world: V3; mesh: boolean; anchor: boolean }[];
  materials: { name: string; hex: string; linear: V3; oklab: V3; extra: V3[]; finish: string; metallic: number; roughness: number; emissive: boolean }[];
  front: string | null;
  rules: PlanRules;
  remap: ColorMap["remap"];
}
export function buildPlan(
  contract: Contract,
  id: string,
  io: { input: string; output: string; report: string; workDir: string; reference?: string | null; existing?: string | null },
  options: { facing?: string; up?: string; pose?: string; node?: string | null; debug?: boolean; colors?: ColorMap },
): Plan;
