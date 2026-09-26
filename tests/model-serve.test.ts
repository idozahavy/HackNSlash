import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { modelFiles } from "../tools/lib/modelServe.mjs";

/**
 * The dev-server side of the model loader (tools/lib/modelServe.mjs): /models/index.json lists public/models so
 * the game never requests an absent file, /__model-fixtures/ serves the test fixtures. The fixture route maps a
 * URL onto the disk, so only plain names that are really in the folder may pass.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

type Handler = (req: { url?: string }, res: FakeRes, next: () => void) => void;
interface FakeRes { statusCode: number; headers: Record<string, string>; body: unknown; setHeader(k: string, v: string): void; end(b?: unknown): void }

function server(): Handler {
  const plugin = modelFiles() as unknown as { configResolved(c: { base: string; root: string }): void; configureServer(s: { middlewares: { use(h: Handler): void } }): void };
  plugin.configResolved({ base: "/", root });
  let handler: Handler | null = null;
  plugin.configureServer({ middlewares: { use: (h) => { handler = h; } } });
  return handler!;
}

function get(h: Handler, url: string): { res: FakeRes; passed: boolean } {
  const res: FakeRes = { statusCode: 0, headers: {}, body: undefined, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  let passed = false;
  h({ url }, res, () => { passed = true; });
  return { res, passed };
}

describe("model file routes (dev server)", () => {
  const h = server();

  test("/models/index.json lists the .glb files in public/models (none in the repo)", () => {
    const { res } = get(h, "/models/index.json?t=1");
    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toBe("application/json");
    const list = JSON.parse(String(res.body)) as string[];
    expect(Array.isArray(list)).toBe(true);
    for (const f of list) expect(f).toMatch(/^[a-z]{1,16}\.glb$/);
  });

  test("the fixtures: an index and each file", () => {
    const idx = JSON.parse(String(get(h, "/__model-fixtures/index.json").res.body)) as string[];
    expect(idx).toContain("hero.glb");
    expect(idx.length).toBe(14);
    const { res } = get(h, "/__model-fixtures/hero.glb");
    expect(res.statusCode).toBe(200);
    expect(res.headers["Content-Type"]).toBe("model/gltf-binary");
    const want = new Uint8Array(readFileSync(path.join(root, "design", "models", "fixtures", "hero.glb")));
    const got = new Uint8Array(res.body as Uint8Array);
    expect(got.length).toBe(want.length);
    expect(got.every((b, i) => b === want[i])).toBe(true);
  });

  test("anything else under the fixture route is a 404, never a path on disk", () => {
    for (const url of ["/__model-fixtures/..%2F..%2Fpackage.json", "/__model-fixtures/../../package.json", "/__model-fixtures/HERO.GLB", "/__model-fixtures/nothere.glb", "/__model-fixtures/", "/__model-fixtures/contract.json"]) {
      const { res, passed } = get(h, url);
      expect(passed, url).toBe(false);
      expect(res.statusCode, url).toBe(404);
    }
  });

  test("other URLs and malformed escapes pass through to Vite", () => {
    expect(get(h, "/src/main.ts").passed).toBe(true);
    expect(get(h, "/__model-fixtures/%E0%A4%A").passed).toBe(true);
  });
});
