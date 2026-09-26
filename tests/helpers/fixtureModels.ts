import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACT, loadModelSet, type ModelSet } from "../../src/view/models/modelSet";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The committed test fixtures (npm run model-fixtures -> design/models/fixtures/<id>.glb), by model id. */
export function fixtureFiles(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const m of CONTRACT.models) out[m.id] = new Uint8Array(readFileSync(path.join(root, "design", "models", "fixtures", m.file)));
  return out;
}

/** Every fixture loaded through the game's loader (what ?models=fixtures gives the browser). */
export function fixtureModels(): ModelSet {
  return loadModelSet(fixtureFiles(), "fixtures", (m) => {
    throw new Error(`a fixture failed to load: ${m}`);
  });
}

/** A .glb's JSON and BIN chunks, for tests that corrupt a fixture on purpose. */
export function splitGlb(bytes: Uint8Array): { json: Record<string, unknown>; bin: Uint8Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jlen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jlen))) as Record<string, unknown>;
  const b0 = 20 + jlen;
  const blen = dv.getUint32(b0, true);
  return { json, bin: bytes.slice(b0 + 8, b0 + 8 + blen) };
}

/** The inverse of splitGlb (4-byte aligned chunks). */
export function joinGlb(json: unknown, bin: Uint8Array): Uint8Array {
  const enc = new TextEncoder();
  const j0 = enc.encode(JSON.stringify(json));
  const j = new Uint8Array(j0.length + ((4 - (j0.length % 4)) % 4)).fill(0x20);
  j.set(j0);
  const b = new Uint8Array(bin.length + ((4 - (bin.length % 4)) % 4));
  b.set(bin);
  const out = new Uint8Array(12 + 8 + j.length + 8 + b.length);
  const dv = new DataView(out.buffer);
  out.set(enc.encode("glTF"), 0);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, j.length, true);
  out.set(enc.encode("JSON"), 16);
  out.set(j, 20);
  dv.setUint32(20 + j.length, b.length, true);
  out.set(enc.encode("BIN\0"), 24 + j.length);
  out.set(b, 28 + j.length);
  return out;
}

export type { ModelSet };
