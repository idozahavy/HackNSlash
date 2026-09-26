/**
 * Vite plugin: lets the game find its external models without requesting absent files (a 404 logs a console
 * error, which fails every capture). See src/view/models/modelSet.ts preloadModels.
 *
 *   /models/index.json            the .glb files in public/models (dev: listed per request, so a dropped-in file
 *                                 shows on the next page load; build: written into the output as models/index.json)
 *   /__model-fixtures/index.json  the test fixtures in design/models/fixtures (dev server and vite preview only)
 *   /__model-fixtures/<id>.glb    one fixture (only names that are in that folder: no path ever reaches the disk)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const MODEL_FILE = /^[a-z]{1,16}\.glb$/;

export function modelFiles() {
  let base = "/";
  let root = process.cwd();
  const publicModels = () => path.join(root, "public", "models");
  const fixtures = () => path.join(root, "design", "models", "fixtures");
  const list = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => MODEL_FILE.test(f)).sort() : []);
  const send = (res, type, body) => {
    res.statusCode = 200;
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  };
  const handler = (withPublic) => (req, res, next) => {
    let url;
    try {
      url = decodeURIComponent((req.url ?? "").split("?")[0] ?? "");
    } catch {
      return next(); // a malformed escape is not ours: Vite answers it
    }
    if (withPublic && url === `${base}models/index.json`) return send(res, "application/json", JSON.stringify(list(publicModels())));
    const prefix = `${base}__model-fixtures/`;
    if (!url.startsWith(prefix)) return next();
    const name = url.slice(prefix.length);
    const files = list(fixtures());
    if (name === "index.json") return send(res, "application/json", JSON.stringify(files));
    if (MODEL_FILE.test(name) && files.includes(name)) return send(res, "model/gltf-binary", readFileSync(path.join(fixtures(), name)));
    res.statusCode = 404;
    res.end();
  };
  return {
    name: "hacknslash-model-files",
    configResolved(config) {
      base = config.base;
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(handler(true));
    },
    configurePreviewServer(server) {
      // the build's own models/index.json lists what it shipped; the fixtures still come from the repo
      server.middlewares.use(handler(false));
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "models/index.json", source: JSON.stringify(list(publicModels())) });
    },
  };
}
