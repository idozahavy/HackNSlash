import { defineConfig } from "vitest/config";

export default defineConfig({
  // Havok ships a .wasm next to its JS; pre-bundling would break the relative wasm URL.
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // The whole of Babylon ships in one ~7 MB chunk (~1.5 MB gzip). Accepted: the user prefers feel
  // over load size (a 30 s first load is fine). Revisit with subpath imports if it ever matters.
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 9000 },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
