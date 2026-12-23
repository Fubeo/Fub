#!/usr/bin/env node
// Le licenze che viaggiano con ogni pacchetto di Fub, in un file solo:
//
//   node packaging/licenze/licenze.mjs [--out <file>] [--target <tripletta>]
//
// Di serie scrive `apps/client/dist/licenze.txt`, dopo la build del client:
// così il file entra nell'app (lo apre la scheda «Informazioni», senza rete) e
// i pacchetti lo installano fra le licenze. Non sta nel repository: nasce dai
// lockfile a ogni build, quindi non resta indietro e non sporca le PR che
// cambiano una dipendenza.
//
// Dentro ci sono, in ordine: le licenze di Fub, `THIRD_PARTY_NOTICES.md`, i
// testi che le copie di `vendor/` e i caratteri tengono accanto, e quelli delle
// dipendenze Rust e npm. Un pacchetto che non porta un testo è elencato per
// nome, mai saltato in silenzio.
//
// Niente strumenti scaricati: `cargo metadata --locked`, `Cargo.lock`,
// `package-lock.json` e `node_modules`. L'elenco delle dipendenze Rust può
// essere più largo del binario (Cargo unisce le feature del workspace), mai
// più stretto. Prova: `node --test packaging/licenze/licenze.test.mjs`.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** La prima riga del file: la scheda «Informazioni» la cerca per riconoscerlo
 * (`apps/client/src/panels/licences.ts`). */
export const TITLE = "Fub: licenze e avvisi / licences and notices";

/** Ciò che si distribuisce: l'app e la CLI, e i moduli che il client carica. */
const NATIVE_ROOTS = ["fub-app", "fub-cli"];
const WASM_ROOTS = ["fub-canvas-wasm", "fub-docx-wasm"];
const WASM_TARGET = "wasm32-unknown-unknown";

const LICENCE_NAME = /^(licen[sc]e|copying|copyright|notice|unlicen[sc]e|ofl|patents|third[-_]?party)/i;
const LICENCE_EXT = /^(\.(txt|md|markdown|html|rst|\d+)|)$/i;
/** Le cartelle di prove ed esempi non entrano nel binario: i loro testi (per
 * esempio la GPL dei dati di prova di `rust-stemmers`) direbbero il falso. */
const SKIP_DIRS = /^(node_modules|\.git|target|tests?|test[-_]?(data|files|assets|suite)|testing|fixtures?|examples?|bench(es|marks?)?|fuzz)$/i;

/** `LICENSE-MIT`, `LICENSE.txt`, `LICENSE_FOXIT` sì; `license.rs`, `notice.js` no. */
function isLicenceName(name) {
  if (!LICENCE_NAME.test(name)) return false;
  // `LICENSE-APACHE-2.0`: il «.0» non è un'estensione di codice.
  return LICENCE_EXT.test(path.extname(name));
}

/** I file di licenza sotto `dir`, in ordine; quelli di una cartella
 * `LICENSES/` contano con qualunque nome. */
export function licenceFiles(dir) {
  const found = [];
  const visit = (at, inLicences) => {
    const entries = fs.readdirSync(at, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.test(entry.name)) visit(full, /^licen[sc]es?$/i.test(entry.name));
      } else if (entry.isFile() && (isLicenceName(entry.name) || (inLicences && LICENCE_EXT.test(path.extname(entry.name))))) {
        found.push(full);
      }
    }
  };
  visit(dir, false);
  return found;
}

function readText(file) {
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

/** Gli id raggiungibili da `roots` per dipendenze normali: né di build né di prova. */
export function reachable(metadata, roots) {
  const names = new Map(metadata.packages.map((pkg) => [pkg.id, pkg.name]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const queue = roots.map((root) => {
    const id = metadata.workspace_members.find((member) => names.get(member) === root);
    if (!id) throw new Error(`il workspace non ha il crate ${root}`);
    return id;
  });
  const seen = new Set(queue);
  while (queue.length > 0) {
    const node = nodes.get(queue.pop());
    for (const dep of node?.deps ?? []) {
      if (seen.has(dep.pkg) || !dep.dep_kinds.some((kind) => kind.kind === null)) continue;
      seen.add(dep.pkg);
      queue.push(dep.pkg);
    }
  }
  return seen;
}

/** I crate di terzi raggiunti, con la loro cartella. Quelli del repository
 * (i membri e le copie di `vendor/`) hanno i loro testi in altre sezioni. */
export function cratePackages(metadata, roots) {
  const wanted = reachable(metadata, roots);
  return metadata.packages
    .filter((pkg) => wanted.has(pkg.id) && pkg.source !== null)
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      licence: pkg.license ?? (pkg.license_file ? `file ${pkg.license_file}` : "non dichiarata"),
      url: pkg.repository ?? pkg.homepage ?? `https://crates.io/crates/${pkg.name}`,
      dir: path.dirname(pkg.manifest_path),
      kind: "Rust",
    }));
}

/** I pacchetti npm del lockfile che non servono solo allo sviluppo. Quelli con
 * `os` o `cpu` sono binari per Node (il canvas facoltativo di pdf.js): la
 * WebView non li può caricare e la build non li porta. */
export function npmPackages(clientDir) {
  const lock = JSON.parse(fs.readFileSync(path.join(clientDir, "package-lock.json"), "utf8"));
  const packages = [];
  for (const [at, entry] of Object.entries(lock.packages)) {
    if (at === "" || entry.dev || entry.devOptional || entry.link || entry.os || entry.cpu) continue;
    const dir = path.join(clientDir, at);
    if (!fs.existsSync(path.join(dir, "package.json"))) {
      throw new Error(`manca ${dir}: serve \`npm ci\` in ${clientDir}`);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const repository = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url;
    const licence = manifest.license ?? entry.license;
    packages.push({
      name: manifest.name,
      version: manifest.version,
      licence: typeof licence === "string" ? licence : (licence?.type ?? "non dichiarata"),
      url: repository ?? `https://www.npmjs.com/package/${manifest.name}`,
      dir,
      kind: "npm",
    });
  }
  return packages;
}

/** Un pacchetto una volta sola, in ordine di nome. */
function unique(packages) {
  const byKey = new Map(packages.map((pkg) => [`${pkg.kind} ${pkg.name} ${pkg.version}`, pkg]));
  return [...byKey.values()].sort((a, b) => {
    const [x, y] = [`${a.name} ${a.version} ${a.kind}`, `${b.name} ${b.version} ${b.kind}`];
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

/** I testi uguali, a meno degli spazi, stanno insieme con chi li porta. */
export function groupTexts(items) {
  const groups = new Map();
  for (const { owner, text } of items) {
    if (text === "") continue;
    const key = text.replace(/\s+/g, " ");
    const group = groups.get(key) ?? { owners: new Set(), text };
    group.owners.add(owner);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ owners, text }) => ({ owners: [...owners], text }));
}

const RULE = "=".repeat(78);
const THIN = "-".repeat(78);
const heading = (text) => `${RULE}\n${text}\n${RULE}`;
const describe = (pkg) => `${pkg.name} ${pkg.version} (${pkg.kind}; ${pkg.licence}) ${pkg.url}`;
const block = (group) => `${group.owners.map((owner) => `* ${owner}`).join("\n")}\n\n${group.text}`;

/** Il file intero. `packages` sono le dipendenze, `root` il repository, `rust`
 * i testi della libreria standard di Rust. */
export function compose({ root, packages, rust = [] }) {
  const all = unique(packages);
  const texts = [];
  const missing = [];
  for (const pkg of all) {
    const files = licenceFiles(pkg.dir).map(readText).filter((text) => text !== "");
    if (files.length === 0) missing.push(pkg);
    for (const text of files) texts.push({ owner: describe(pkg), text });
  }
  const own = ["LICENSE-MIT", "LICENSE-APACHE"].map((name) => readText(path.join(root, name)));
  const beside = ["vendor", "apps/client/public/fonts"].flatMap((dir) =>
    licenceFiles(path.join(root, dir)).map((file) => ({
      owner: path.relative(root, file).split(path.sep).join("/"),
      text: readText(file),
    })),
  );
  const parts = [
    TITLE,
    "Fub è software libero, a scelta sotto licenza MIT o Apache-2.0. Questo file\n" +
      "raccoglie le licenze di Fub e del materiale di terzi che porta con sé.\n\n" +
      "Fub is free software, licensed under MIT or Apache-2.0 at your option. This\n" +
      "file gathers the licences of Fub and of the third-party material it ships.\n\n" +
      "Un pacchetto può portare testi su parti che Fub non distribuisce: restano come\n" +
      "li ha scritti il suo autore. A package may carry texts about parts that Fub\n" +
      "does not ship: they stay as their author wrote them.",
    heading("Fub"),
    own.join(`\n\n${THIN}\n\n`),
    heading("Materiale di terzi / Third-party material (THIRD_PARTY_NOTICES.md)"),
    readText(path.join(root, "THIRD_PARTY_NOTICES.md")),
    heading("Testi accanto alle copie / Texts beside the copies"),
    groupTexts(beside).map(block).join(`\n\n${THIN}\n\n`),
  ];
  if (missing.length > 0) {
    parts.push(
      heading("Dipendenze senza un testo di licenza / Dependencies without a licence text"),
      "Dichiarano la licenza nel manifest, ma il pacchetto non ne porta il testo.\n" +
        "They declare their licence in the manifest, but ship no text of it.",
      missing.map((pkg) => `* ${describe(pkg)}`).join("\n"),
    );
  }
  parts.push(
    heading("Dipendenze / Dependencies"),
    groupTexts([...rust, ...texts]).map(block).join(`\n\n${THIN}\n\n`),
  );
  return { text: `${parts.join("\n\n")}\n`, packages: all, missing };
}

function cargo(root, args) {
  return execFileSync("cargo", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function cargoMetadata(root, target) {
  // I sorgenti del bersaglio, che la build scarica comunque subito dopo; con
  // CARGO_NET_OFFLINE (il Flatpak) sono già qui.
  cargo(root, ["fetch", "--quiet", "--locked", "--target", target]);
  return JSON.parse(
    cargo(root, ["metadata", "--format-version", "1", "--locked", "--offline", "--filter-platform", target]),
  );
}

function rustc(root, args) {
  return execFileSync("rustc", args, { cwd: root, encoding: "utf8" });
}

/** La libreria standard sta dentro ogni binario: i suoi testi vengono dal toolchain. */
function rustStandardLibrary(root) {
  const release = /^release: (.+)$/m.exec(rustc(root, ["-vV"]))?.[1];
  const owner = `Rust standard library ${release} (MIT OR Apache-2.0 e altre) https://github.com/rust-lang/rust`;
  const dir = path.join(rustc(root, ["--print", "sysroot"]).trim(), "share", "doc", "rust");
  const notice = path.join(dir, "COPYRIGHT-library.html");
  if (!fs.existsSync(notice)) {
    return [{ owner, text: "Il toolchain di questa build non porta i testi: https://github.com/rust-lang/rust/blob/master/COPYRIGHT" }];
  }
  return [{ owner, text: htmlText(readText(notice)) }];
}

/** Il testo di una pagina HTML semplice, come quella che il toolchain porta. */
export function htmlText(html) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", copy: "©", "#39": "'", "#x27": "'" };
  return html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<li\b[^>]*>/gi, "* ")
    .replace(/<(!|\/?[a-z])[^>]*>/gi, "")
    .replace(/&(#?\w+);/g, (whole, name) => entities[name.toLowerCase()] ?? whole)
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function option(name) {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const client = path.join(root, "apps/client");
  const out = path.resolve(option("--out") ?? path.join(client, "dist/licenze.txt"));
  // Tauri dice ai suoi comandi per quale bersaglio costruisce.
  const target =
    option("--target") ?? process.env.TAURI_ENV_TARGET_TRIPLE ?? /^host: (.+)$/m.exec(rustc(root, ["-vV"]))[1];
  const { text, packages, missing } = compose({
    root,
    rust: rustStandardLibrary(root),
    packages: [
      ...cratePackages(cargoMetadata(root, target), NATIVE_ROOTS),
      ...cratePackages(cargoMetadata(root, WASM_TARGET), WASM_ROOTS),
      ...npmPackages(client),
    ],
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  console.log(
    `${path.relative(process.cwd(), out)}: ${packages.length} dipendenze per ${target}, ` +
      `${Math.round(text.length / 1024)} KB; senza testo ${missing.length}` +
      (missing.length > 0 ? `: ${missing.map((pkg) => `${pkg.name} ${pkg.version}`).join(", ")}` : ""),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
