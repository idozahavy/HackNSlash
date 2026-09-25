// Minimal types for the few Node built-ins the headless test helper uses
// (keeps @types/node out of the dependency list).
declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
}
declare module "node:path" {
  const path: { resolve(...p: string[]): string; dirname(p: string): string; join(...p: string[]): string };
  export default path;
}
declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
