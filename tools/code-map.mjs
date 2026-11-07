#!/usr/bin/env node
/**
 * Generates CODE_MAP.md: every file in src/, tests/ and tools/ with its line count, commit count and role, plus which
 * src/ top-level folders import which.
 *
 *   npm run code-map                                  rewrite CODE_MAP.md (byte-identical when nothing changed)
 *   node tools/code-map.mjs --check-recipes           exit 1 and name every backticked path in docs/RECIPES.md that does not exist
 *   node tools/code-map.mjs --check-recipes <file>    the same for another markdown file, paths still relative to the repo root
 *
 * Role = the first sentence of the file's top comment, else its main exported symbols, else a test file's first
 * describe() title. The top comment is the first comment before any code other than imports, unless it is a one-liner on
 * the declaration right below it (see describesFile). Exit codes: 0 ok, 1 bad recipe paths, 2 usage or infrastructure
 * (no git, unreadable file). Standard library only; git is only read.
 */
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = "CODE_MAP.md";
const RECIPES = "docs/RECIPES.md";
const SCOPES = ["src", "tests", "tools"];
/** Row width of a role: the tests and tools sections stay short. */
const ROLE_MAX = { src: 120, other: 80 };
const EXPORTS_MAX = 5;
/** Folders shown as one line in the map: many small files nobody opens by role. Each maps to the line's role. */
const COMPACT = {
  "tools/screens": "capture screen definitions, merged with tools/screens.json by tools/capture.mjs",
  "tools/model-convert": "image-to-3D conversion (Blender), entry cli.mjs, rules per model in rules.mjs",
  "tests/combat": "the pure rules in src/combat/, no World",
};

/** Plain code-unit order: the same on every machine and locale. */
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

class UsageError extends Error {}

function git(...args) {
  try {
    return execFileSync("git", ["-c", "core.quotepath=off", ...args], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    throw new UsageError(`git ${args[0]} failed: ${error.stderr || error.message}`);
  }
}

/** Tracked and new (not ignored) regular files in the mapped folders, sorted; deleted files drop out. */
function listFiles() {
  const paths = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...SCOPES).split("\0").filter(Boolean);
  return [...new Set(paths)]
    .filter((path) => {
      try {
        return lstatSync(join(ROOT, path)).isFile();
      } catch {
        return false;
      }
    })
    .sort(byCode);
}

/** path -> number of commits that touched it. Renames count as a new file: history before one stays on the old path. */
function commitCounts() {
  const counts = new Map();
  for (const line of git("log", "--format=", "--name-only", "--no-renames", "--", ...SCOPES).split("\n")) {
    if (line) counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return counts;
}

function lineCount(text) {
  if (!text) return 0;
  const newlines = text.split("\n").length - 1;
  return text.endsWith("\n") ? newlines : newlines + 1;
}

// ---- role ----

const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|vs|incl|etc|approx|cf|no|nos|fig|deg|min|max)$/i;

/** The comment's first paragraph, cut at the end of its first sentence. */
function firstSentence(comment) {
  const paragraph = comment.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  for (const match of paragraph.matchAll(/[.!?](?=\s|$)/g)) {
    const before = paragraph.slice(0, match.index);
    const open = before.split("(").length - before.split(")").length;
    const inQuote = before.split('"').length % 2 === 0;
    if (open <= 0 && !inQuote && !ABBREVIATION.test(before)) return paragraph.slice(0, match.index + 1);
  }
  return paragraph;
}

/** Fits a role on one row: drops asides in parentheses first, then cuts on a word boundary. */
function fit(role, max) {
  let text = role;
  if (text.length > max) {
    let previous;
    do {
      previous = text;
      text = text.replace(/\s*\([^()]*\)/g, "");
    } while (text !== previous);
  }
  if (text.length > max) text = `${text.slice(0, max).replace(/\s+\S*$/, "")} ...`;
  // A cut through inline code would leave an open backtick swallowing the rest of the row.
  return (text.match(/`/g) ?? []).length % 2 ? text.replaceAll("`", "") : text;
}

const IS_DIRECTIVE = /^\s*(?:@ts-|eslint-|prettier-|<reference|biome-|#region|\/)/;
const IMPORT_AT = /(?:import|export)\s+(?:type\s+)?(?:[^;"'`]*?\sfrom\s*)?["'][^"']+["'][ \t]*;?/y;

/**
 * Does the comment that ended at `at` describe the file? Yes when it stands apart from the code below. Attached to a
 * declaration, a one-liner documents that declaration; two lines or more, or a class right below, read as the file's
 * header in this code base. In a test file only a describe() right below counts (the rest are notes on shims).
 */
function describesFile(text, at, isTest, body) {
  if (/^[ \t]*\n[ \t]*\n/.test(text.slice(at, at + 400))) return true;
  const next = text.slice(at).trimStart();
  if (!next || next.startsWith("import ")) return true;
  if (isTest) return /^describe\(/.test(next);
  return body.split("\n").filter((line) => line.trim()).length >= 2 || /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s/.test(next);
}

/** The text of the file's top comment (see the header of this tool), or null. */
function topComment(text, isTest) {
  let at = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
  let seenImport = false;
  /** The body, null when it documents the declaration below, false when it is a note on the next import (keep scanning). */
  const accept = (body) => {
    if (seenImport && text.slice(at).trimStart().startsWith("import ")) return false;
    return describesFile(text, at, isTest, body) ? body : null;
  };
  for (;;) {
    while (at < text.length && /\s/.test(text[at])) at += 1;
    IMPORT_AT.lastIndex = at;
    if (IMPORT_AT.test(text)) {
      at = IMPORT_AT.lastIndex;
      seenImport = true;
      const trailing = text.slice(at).match(/^[ \t]*\/\/[^\n]*/); // a note on this import
      if (trailing) at += trailing[0].length;
    } else if (text.startsWith("/*", at)) {
      const end = text.indexOf("*/", at + 2);
      if (end < 0) return null;
      const body = text.slice(at + 2, end).replace(/^\*+/, "");
      at = end + 2;
      if (IS_DIRECTIVE.test(body)) continue;
      const lines = body.split("\n").map((line) => line.replace(/^\s*\*+ ?/, ""));
      const stop = lines.findIndex((line) => /^\s*@\w+/.test(line));
      const accepted = accept((stop < 0 ? lines : lines.slice(0, stop)).join("\n"));
      if (accepted !== false) return accepted;
    } else if (text.startsWith("//", at)) {
      const lines = [];
      while (text.startsWith("//", at)) {
        const end = text.indexOf("\n", at);
        lines.push(text.slice(at + 2, end < 0 ? text.length : end));
        at = end < 0 ? text.length : end + 1;
        while (text[at] === " " || text[at] === "\t") at += 1;
      }
      if (IS_DIRECTIVE.test(lines[0])) continue;
      const accepted = accept(lines.join("\n"));
      if (accepted !== false) return accepted;
    } else {
      return null;
    }
  }
}

const KIND_RANK = { class: 0, function: 1, "function*": 1, const: 2, let: 2, enum: 2, interface: 3, type: 3 };

/** Exported names, the ones most likely to matter first: classes, functions, values, then types. */
function exportedSymbols(text) {
  const found = [];
  for (const match of text.matchAll(/^export\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(class|function\*?|const|let|enum|interface|type)\s+([A-Za-z_$][\w$]*)/gm)) {
    found.push({ rank: KIND_RANK[match[1]], name: match[2] });
  }
  for (const match of text.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from)/gm)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop();
      if (name) found.push({ rank: 2, name });
    }
  }
  const seen = new Set();
  return found
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.name)
    .filter((name) => !seen.has(name) && seen.add(name));
}

/** Top-level keys of a JSON file; none when it does not parse (the map still gets written). */
function jsonKeys(text) {
  try {
    return Object.keys(JSON.parse(text));
  } catch {
    return [];
  }
}

function jsonRole(text) {
  const keys = jsonKeys(text);
  return `${keys.length} keys: ${keys.slice(0, 3).join(", ")}${keys.length > 3 ? ", ..." : ""}`;
}

function commentRole(path, text) {
  const extension = posix.extname(path);
  if (/\.(?:[cm]?[jt]s)$/.test(path)) return topComment(text, /\.test\.[cm]?[jt]s$/.test(path));
  if (extension === ".css") return text.match(/^\s*\/\*([\s\S]*?)\*\//)?.[1] ?? null;
  if (extension === ".html") return text.match(/<!--([\s\S]*?)-->/)?.[1] ?? text.match(/<title>([^<]+)<\/title>/)?.[1] ?? null;
  if (extension === ".py") {
    const body = text.replace(/^#!.*\n/, "").replace(/^#.*coding[:=].*\n/, "").trimStart();
    return body.match(/^(?:"""|''')([\s\S]*?)(?:"""|''')/)?.[1] ?? body.match(/^#(.*)/)?.[1] ?? null;
  }
  return null;
}

/** A comment naming a local path would publish it: such a role falls back to the file's exports. */
const LOCAL_PATH = /(?:\b[A-Za-z]:[\\/]|\/Users\/|\/home\/)/;

/** A test file's first describe() title, else its first test's. */
const suiteTitle = (text) => {
  const title = (name) => text.match(new RegExp(`^(?:${name})\\(\\s*(["'\`])((?:(?!\\1).)+)\\1`, "m"))?.[2];
  return title("describe") ?? title("\\s*(?:it|test)");
};

function roleOf(path, text) {
  if (posix.extname(path) === ".json") return jsonRole(text);
  const max = path.startsWith("src/") ? ROLE_MAX.src : ROLE_MAX.other;
  const comment = commentRole(path, text);
  if (comment && firstSentence(comment) && !LOCAL_PATH.test(comment)) return fit(firstSentence(comment), max);
  const symbols = exportedSymbols(text);
  if (symbols.length) {
    const shown = symbols.slice(0, EXPORTS_MAX).map((name) => `\`${name}\``).join(", ");
    return `exports ${shown}${symbols.length > EXPORTS_MAX ? `, +${symbols.length - EXPORTS_MAX} more` : ""}`;
  }
  const suite = suiteTitle(text);
  return suite ? fit(suite, max) : "(no top comment, no exports)";
}

// ---- imports ----

/** Relative import statements of a file as { spec, typeOnly }; statements start a line in this code style, comment lines do not. */
function importsOf(text) {
  const found = [];
  const statement = /^(?:import|export)\s+(type\s+)?(?:([^;"'`]*?)\sfrom\s*)?["'](\.{1,2}\/[^"']+)["']/gm;
  for (const match of text.matchAll(statement)) {
    const braces = match[2]?.match(/^\s*\{([\s\S]*)\}\s*$/)?.[1];
    const names = braces?.split(",").map((part) => part.trim()).filter(Boolean);
    found.push({ spec: match[3], typeOnly: Boolean(match[1]) || Boolean(names?.length && names.every((name) => name.startsWith("type "))) });
  }
  for (const match of text.matchAll(/^(?!\s*(?:\*|\/\/)).*?\bimport\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/gm)) {
    found.push({ spec: match[1], typeOnly: /typeof\s+import\(\s*$/.test(match[0].slice(0, match[0].lastIndexOf("(") + 1)) });
  }
  return found;
}

/** from folder -> to folder -> { value: files, type: files }, plus the imports that leave src/. */
function folderGraph(files) {
  const folders = new Set(files.filter((f) => f.path.startsWith("src/")).map((f) => f.path.split("/")).filter((s) => s.length > 2).map((s) => s[1]));
  const folderOf = (path) => {
    const parts = path.split("/");
    if (parts.length > 2 || folders.has(parts[1])) return parts[1];
    return "(root)";
  };
  const graph = new Map();
  const outside = new Set();
  for (const file of files) {
    if (!file.path.startsWith("src/") || !/\.(?:[cm]?[jt]s)$/.test(file.path)) continue;
    const from = folderOf(file.path);
    if (!graph.has(from)) graph.set(from, new Map());
    const perTarget = new Map();
    for (const { spec, typeOnly } of importsOf(file.text)) {
      const target = posix.normalize(posix.join(posix.dirname(file.path), spec));
      if (!target.startsWith("src/")) {
        outside.add(`${from} -> ${target}`);
        continue;
      }
      const to = folderOf(target);
      if (to === from) continue;
      perTarget.set(to, (perTarget.get(to) ?? true) && typeOnly);
    }
    for (const [to, typeOnly] of perTarget) {
      const edges = graph.get(from);
      if (!edges.has(to)) edges.set(to, { value: 0, type: 0 });
      edges.get(to)[typeOnly ? "type" : "value"] += 1;
    }
  }
  return { graph, outside: [...outside].sort(byCode) };
}

function renderGraph(files) {
  const { graph, outside } = folderGraph(files);
  const lines = [
    "## Imports between src/ folders",
    "",
    "From the import statements; (n) = importing files. type-only = every import from that folder is `import type`, so nothing runs.",
    "",
    "| folder | imports | type-only |",
    "|---|---|---|",
  ];
  for (const from of [...graph.keys()].sort(byCode)) {
    const edges = [...graph.get(from).entries()].sort(([a], [b]) => byCode(a, b));
    const list = (key) => edges.filter(([, edge]) => edge[key]).map(([to, edge]) => `${to} (${edge[key]})`).join(", ") || "-";
    lines.push(`| ${from} | ${list("value")} | ${list("type")} |`);
  }
  if (outside.length) lines.push("", `Imports leaving src/: ${outside.map((edge) => `\`${edge}\``).join(", ")}.`);
  return lines;
}

// ---- rendering ----

/** `path` 120L 4c: role. A `.d.mts` next to its `.mjs` shares that row. */
const row = (file) => `- \`${file.path}\` ${file.lines}L ${file.commits}c${file.declarations ? ` (+ .d.mts ${file.declarations.lines}L)` : ""}: ${file.role}`;

const totals = (files) => {
  const count = files.length + files.filter((file) => file.declarations).length;
  const lines = files.reduce((sum, file) => sum + file.lines + (file.declarations?.lines ?? 0), 0);
  return `${count} ${count === 1 ? "file" : "files"}, ${lines} lines`;
};

/** Folds each `x.d.mts` into the row of the `x.mjs` beside it. */
function foldDeclarations(files) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  return files.filter((file) => {
    const sibling = file.path.endsWith(".d.mts") ? byPath.get(file.path.replace(/\.d\.mts$/, ".mjs")) : undefined;
    if (sibling) sibling.declarations = file;
    return !sibling;
  });
}

function compactLine(folder, files) {
  const parts = files.map((file) => {
    const local = file.path.slice(folder.length + 1);
    const suite = suiteTitle(file.text);
    if (suite) return `\`${local}\` ${file.lines}L ${file.commits}c (${fit(suite, 40)})`;
    if (posix.extname(file.path) !== ".json") return `\`${local}\` ${file.lines}L ${file.commits}c`;
    const prefixes = [...new Set(jsonKeys(file.text).map((key) => key.split("-")[0]))].sort(byCode);
    const shown = prefixes.slice(0, 3).map((prefix) => `${prefix}-*`).join(" ");
    return `\`${local}\` ${file.lines}L ${file.commits}c (${shown}${prefixes.length > 3 ? " ..." : ""})`;
  });
  return `- \`${folder}/\` ${totals(files)}, ${COMPACT[folder]}: ${parts.join(", ")}`;
}

function renderSection(title, files, folderHeadings) {
  const lines = [`## ${title}/ (${totals(files)})`];
  const groups = new Map();
  for (const file of files) {
    const compact = Object.keys(COMPACT).find((folder) => file.path.startsWith(`${folder}/`));
    const key = compact ?? (folderHeadings ? posix.dirname(file.path) : title);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  for (const key of [...groups.keys()].sort(byCode)) {
    const group = groups.get(key);
    if (COMPACT[key]) {
      lines.push(compactLine(key, group));
      continue;
    }
    if (folderHeadings) lines.push(`### ${key}/ (${totals(group)})`);
    lines.push(...group.map(row));
  }
  return [...lines, ""];
}

function generate() {
  const commits = commitCounts();
  const files = listFiles().map((path) => {
    const text = readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
    return { path, text, lines: lineCount(text), commits: commits.get(path) ?? 0, role: roleOf(path, text) };
  });
  const scope = (name) => foldDeclarations(files.filter((file) => file.path.startsWith(`${name}/`)));
  return [
    "<!-- markdownlint-disable -->",
    "# CODE_MAP.md",
    "",
    "Generated by `tools/code-map.mjs` (`npm run code-map`), do not hand-edit. Tasks to exact files: `docs/RECIPES.md`.",
    "Row format: `path` lines L, commits c (from `git log`, renames start over): role (first sentence of the top comment, else the exports).",
    "",
    ...renderGraph(files),
    "",
    ...renderSection("src", scope("src"), true),
    ...renderSection("tests", scope("tests"), false),
    ...renderSection("tools", scope("tools"), false),
  ].join("\n").replace(/\n+$/, "\n");
}

// ---- --check-recipes ----

const PATH_EXTENSIONS = /\.(?:ts|mts|mjs|js|json|md|css|html|py|glb|png|txt)$/;

/** Candidate paths among the words of every code span and fenced block: a slash or a known file extension, no code punctuation. */
function backtickedPaths(markdown) {
  const paths = new Set();
  for (const match of markdown.matchAll(/```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g)) {
    for (const word of (match[1] ?? match[2]).split(/\s+/)) {
      const isAbsolute = /^(?:[A-Za-z]:[\\/]|[\\/]|~)/.test(word);
      if (isAbsolute || (/^[\w./*<>@-]+$/.test(word) && !word.startsWith("-") && (word.includes("/") || PATH_EXTENSIONS.test(word)))) paths.add(word);
    }
  }
  return [...paths].sort(byCode);
}

/** Exact-case existence from the repo root, also on case-insensitive disks; `*` and `<placeholder>` match within one path segment. */
function pathProblem(path) {
  if (/^(?:[A-Za-z]:[\\/]|[\\/]|~)/.test(path)) return "absolute path, must be repo-relative";
  const segments = path.split("/").filter(Boolean);
  if (segments.includes("..") || segments.includes(".")) return "must be repo-relative, without . or ..";
  let current = [ROOT];
  for (const segment of segments) {
    const pattern = new RegExp(`^${segment.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*|<[^>]*>/g, ".*")}$`);
    const next = [];
    for (const directory of current) {
      let entries = [];
      try {
        entries = readdirSync(directory);
      } catch {
        // A file used as a folder: no match.
      }
      next.push(...entries.filter((entry) => pattern.test(entry)).map((entry) => join(directory, entry)));
    }
    if (!next.length) return "does not exist";
    current = next;
  }
  return null;
}

function checkRecipes(file) {
  let markdown;
  try {
    markdown = readFileSync(file, "utf8");
  } catch (error) {
    throw new UsageError(`cannot read ${file}: ${error.code ?? error.message}`);
  }
  const paths = backtickedPaths(markdown);
  if (!paths.length) throw new UsageError(`no backticked paths found in ${file}: nothing was checked`);
  const problems = paths.map((path) => [path, pathProblem(path)]).filter(([, problem]) => problem);
  for (const [path, problem] of problems) console.error(`${path}: ${problem}`);
  console.log(problems.length ? `recipes: ${problems.length} of ${paths.length} paths bad` : `recipes: all ${paths.length} paths exist`);
  return problems.length ? 1 : 0;
}

// ---- entry ----

function main(args) {
  if (args[0] === "--help" || args[0] === "-h") {
    console.log("usage: node tools/code-map.mjs [--check-recipes [file]]");
    return 0;
  }
  if (args[0] === "--check-recipes" && args.length <= 2 && !args[1]?.startsWith("-")) {
    return checkRecipes(args[1] ?? join(ROOT, RECIPES));
  }
  if (args.length) throw new UsageError(`unknown arguments: ${args.join(" ")}\nusage: node tools/code-map.mjs [--check-recipes [file]]`);
  const map = generate();
  writeFileSync(join(ROOT, OUTPUT), map);
  console.log(`${OUTPUT}: ${lineCount(map)} lines`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
