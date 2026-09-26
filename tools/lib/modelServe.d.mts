import type { Plugin } from "vite";

/** Serves /models/index.json (and the test fixtures at /__model-fixtures/) and writes models/index.json into builds. */
export function modelFiles(): Plugin;
