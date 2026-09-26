/**
 * Command line of npm run model-convert (pure: parsing and validation only, so Vitest can check it).
 */
import path from "node:path";

export const INPUT_FORMATS = [".glb", ".gltf", ".obj", ".fbx", ".ply", ".stl"];
export const AXES = ["+x", "-x", "+y", "-y", "+z", "-z"];
export const POSES = ["auto", "t", "a", "i"];

export const USAGE = `npm run model-convert -- --id <model> --in <file> [options]

Turns an image-to-3D export (one mesh, textured or vertex-coloured, any pose / scale / orientation) into a
drop-in contract file (design/models/README.md) and runs the contract check on it.

  --id <model>          contract model: hero, imp, wisp, brute, gunner, dummy, blade, gauntlets, whip, scythe, ...
  --in <file>           ${INPUT_FORMATS.join(" ")}
  --out <file.glb>      default public/models/<id>.glb (written only when the check passes)
  --facing <axis>       the input's front: +z -z +x -x (+y -y with --up) or auto (default: symmetry + eyes / toes)
  --up <axis>           the input's up axis (default +y, the glTF convention; weapons: auto)
  --pose <p>            auto | t | a | i: narrows the arm-pose search (default auto)
  --colors <map.json>   extra colours / remaps / allow lists for the material mapping (README: "--colors")
  --node <root>         weapons with two root parts: convert this one (blade: sword | scabbard,
                        gauntlets: gauntletR | gauntletL); the other is kept from the current file
  --preview             render front / side / three-quarter / parts PNGs next to the output
  --keep                keep the work folder (plan, report, logs)
  --debug               also write per-face debug data into the work folder
  --json                print the result as JSON

  npm run model-convert -- --selftest [required|others|all|hero|imp|scythe|<case> ...] [--preview]
                        synthetic image-to-3D inputs made from the v1 models, converted back and scored
                        (default: required = hero T / A, imp T / A, scythe; about 5 min)`;

/**
 * @param {string[]} argv arguments after the script name
 * @returns {{ mode: "help" | "convert" | "selftest", [k: string]: unknown }}
 */
export function parseArgs(argv) {
  const out = { mode: "convert", id: null, input: null, output: null, facing: "auto", up: "auto", pose: "auto", colors: null, node: null, preview: false, keep: false, debug: false, json: false, cases: [] };
  const value = (i, flag) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "-h": case "--help": out.mode = "help"; break;
      case "--selftest":
        out.mode = "selftest";
        while (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) out.cases.push(argv[++i]);
        break;
      case "--id": out.id = value(i++, a); break;
      case "--in": out.input = value(i++, a); break;
      case "--out": out.output = value(i++, a); break;
      case "--facing": out.facing = value(i++, a).toLowerCase(); break;
      case "--up": out.up = value(i++, a).toLowerCase(); break;
      case "--pose": out.pose = value(i++, a).toLowerCase(); break;
      case "--colors": case "--colours": out.colors = value(i++, a); break;
      case "--node": out.node = value(i++, a); break;
      case "--preview": out.preview = true; break;
      case "--keep": out.keep = true; break;
      case "--debug": out.debug = true; break;
      case "--json": out.json = true; break;
      default: throw new Error(`unknown argument ${a} (npm run model-convert -- --help)`);
    }
  }
  if (out.mode !== "convert") return out;
  if (!out.id) throw new Error("--id <model> is required");
  if (!/^[a-z][a-z0-9]*$/i.test(out.id)) throw new Error(`--id ${out.id}: not a model id`);
  if (!out.input) throw new Error("--in <file> is required");
  const ext = path.extname(out.input).toLowerCase();
  if (!INPUT_FORMATS.includes(ext)) throw new Error(`--in ${out.input}: unsupported format ${ext || "(none)"} (${INPUT_FORMATS.join(", ")})`);
  if (out.output && path.extname(out.output).toLowerCase() !== ".glb") throw new Error(`--out ${out.output}: must be a .glb file`);
  if (out.facing !== "auto" && !AXES.includes(out.facing)) throw new Error(`--facing ${out.facing}: one of ${AXES.join(" ")} or auto`);
  if (out.up !== "auto" && !AXES.includes(out.up)) throw new Error(`--up ${out.up}: one of ${AXES.join(" ")} or auto`);
  if (out.facing !== "auto" && out.up !== "auto" && out.facing[1] === out.up[1]) throw new Error("--facing and --up must be different axes");
  if (out.facing !== "auto" && out.up === "auto" && out.facing.endsWith("y")) throw new Error("--facing +y / -y needs --up (the default up is +y)");
  if (!POSES.includes(out.pose)) throw new Error(`--pose ${out.pose}: one of ${POSES.join(" ")}`);
  return out;
}
