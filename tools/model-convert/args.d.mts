export const INPUT_FORMATS: string[];
export const AXES: string[];
export const POSES: string[];
export const USAGE: string;
export interface ConvertArgs {
  mode: "help" | "convert" | "selftest";
  id: string | null;
  input: string | null;
  output: string | null;
  facing: string;
  up: string;
  pose: string;
  colors: string | null;
  node: string | null;
  preview: boolean;
  keep: boolean;
  debug: boolean;
  json: boolean;
  cases: string[];
}
export function parseArgs(argv: string[]): ConvertArgs;
