import contractJson from "../../../design/models/contract.json";
import type { ModelSource } from "../../core/params";
import { parseGlb } from "./glb";
import { checkModel, type Contract } from "./modelCheck.mjs";
import { rebase, type ModelData } from "./rebase";

/**
 * The external 3D models the game uses (design/models/README.md): files dropped into public/models/<id>.glb,
 * checked against the drop-in contract and re-based into game space once at startup, before the View builds
 * its rigs. A model that is absent or fails the check leaves its rig on the built-in primitive model.
 */

export const CONTRACT = contractJson as unknown as Contract;
/** The contract's model ids (tests/models-load.test.ts checks that every one loads from the fixtures). */
export type ModelId = "hero" | "imp" | "wisp" | "brute" | "gunner" | "dummy" | "blade" | "gauntlets" | "whip" | "scythe" | "pistol" | "shotgun" | "rocket" | "spread";

/** A .glb larger than this is refused unread (the hero's budget of 24k triangles is ~1-2 MB). */
export const MAX_MODEL_BYTES = 16 * 1024 * 1024;

export interface ModelStatus {
  id: string;
  status: "loaded" | "failed" | "absent";
  /** Why a file was refused (failed only). */
  reason?: string;
  triangles?: number;
}

export class ModelSet {
  constructor(
    private readonly byId: ReadonlyMap<string, ModelData>,
    readonly source: ModelSource,
    readonly status: readonly ModelStatus[],
  ) {}

  get(id: ModelId): ModelData | undefined {
    return this.byId.get(id);
  }

  get size(): number {
    return this.byId.size;
  }
}

/** No models: every rig uses its built-in primitive model. */
export const NO_MODELS = new ModelSet(new Map(), "off", []);

/**
 * Checks and re-bases the given files (model id -> .glb bytes). Never throws: a file that fails the contract
 * or cannot be read logs ONE console warning naming the file and its first problems, and is left out.
 */
export function loadModelSet(files: Partial<Record<string, Uint8Array>>, source: ModelSource = "on", warn: (msg: string) => void = (m) => console.warn(m)): ModelSet {
  const byId = new Map<string, ModelData>();
  const status: ModelStatus[] = [];
  for (const model of CONTRACT.models) {
    const bytes = files[model.id];
    if (!bytes) {
      status.push({ id: model.id, status: "absent" });
      continue;
    }
    const failed = (reasons: string[]) => {
      const list = reasons.slice(0, 4).join("; ") + (reasons.length > 4 ? `; and ${reasons.length - 4} more` : "");
      warn(`[models] ${model.file} does not fit the model contract, using the built-in ${model.id}: ${list} (run npm run model-check)`);
      status.push({ id: model.id, status: "failed", reason: list });
    };
    if (bytes.length > MAX_MODEL_BYTES) {
      failed([`${bytes.length} bytes, limit ${MAX_MODEL_BYTES}`]);
      continue;
    }
    try {
      const { failures } = checkModel(bytes, model, CONTRACT.tolerance.position);
      if (failures.length) {
        failed(failures);
        continue;
      }
      const data = rebase(parseGlb(bytes), model, CONTRACT);
      if (data.triangles > model.maxTriangles) {
        failed([`${data.triangles} triangles, limit ${model.maxTriangles}`]);
        continue;
      }
      byId.set(model.id, data);
      status.push({ id: model.id, status: "loaded", triangles: data.triangles });
    } catch (e) {
      failed([(e as Error).message ?? String(e)]);
    }
  }
  return new ModelSet(byId, source, status);
}

const FILE_NAME = /^[a-z]{1,16}\.glb$/;

/**
 * Browser: fetches the model files present in the served folder and loads them (see loadModelSet). The folder
 * lists itself in `index.json` (tools/lib/modelServe.mjs: served in dev, written into every build), so absent files are
 * never requested: a 404 would log a console error. `fixtures` serves design/models/fixtures (dev server only).
 */
export async function preloadModels(source: ModelSource): Promise<ModelSet> {
  if (source === "off") return NO_MODELS;
  const base = `${import.meta.env.BASE_URL}${source === "fixtures" ? "__model-fixtures/" : "models/"}`;
  let listed: string[] = [];
  try {
    const r = await fetch(base + "index.json", { cache: "no-cache" });
    if (r.ok) {
      const j: unknown = await r.json();
      if (Array.isArray(j)) listed = j.filter((f): f is string => typeof f === "string" && FILE_NAME.test(f));
    } else if (source === "fixtures") {
      console.warn(`[models] no fixture index at ${base} (fixtures are served by the dev server: npm run dev)`);
    }
  } catch (e) {
    console.warn(`[models] could not list ${base}: ${(e as Error).message}`);
  }
  const files: Record<string, Uint8Array> = {};
  await Promise.all(
    CONTRACT.models.filter((m) => listed.includes(m.file)).map(async (m) => {
      try {
        const r = await fetch(base + m.file, { cache: "no-cache" }); // revalidate: a replaced file shows on the next load
        if (!r.ok) {
          console.warn(`[models] ${m.file}: HTTP ${r.status}, using the built-in ${m.id}`);
          return;
        }
        const len = Number(r.headers.get("content-length") ?? "0");
        if (len > MAX_MODEL_BYTES) {
          console.warn(`[models] ${m.file}: ${len} bytes, limit ${MAX_MODEL_BYTES}; using the built-in ${m.id}`);
          return;
        }
        files[m.id] = new Uint8Array(await r.arrayBuffer());
      } catch (e) {
        console.warn(`[models] ${m.file}: ${(e as Error).message}, using the built-in ${m.id}`);
      }
    }),
  );
  return loadModelSet(files, source);
}
