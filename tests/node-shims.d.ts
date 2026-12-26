// Minimal types for the few Node built-ins the headless test helper uses
// (keeps @types/node out of the dependency list).
declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: string): void;
}
declare module "node:crypto" {
  export function createHash(algorithm: string): { update(data: Uint8Array): { digest(encoding: "hex"): string } };
}
/** Environment switches for opt-in test tables (style-budget.test.ts). */
declare const process: { readonly env: Record<string, string | undefined> };
declare module "node:path" {
  const path: { resolve(...p: string[]): string; dirname(p: string): string; join(...p: string[]): string };
  export default path;
}
declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
