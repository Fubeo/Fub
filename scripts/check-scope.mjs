#!/usr/bin/env node
// Ciò che un diff tocca, per `scripts/check.sh --rapido`.
//
// Legge i file cambiati (uno per riga, da stdin) e stampa righe `chiave=valore`:
//   crates=  i crate del workspace toccati più quelli che li usano, anche solo
//            nei test (un cambio a `fub-abi` riguarda chiunque lo importi), e
//            quelli il cui codice nomina per percorso un file cambiato fuori
//            dai crate (le guardie di `fub-abi` che leggono il client);
//   all=1    quando cambia qualcosa che vale per tutto il workspace;
//   client=1 / docs=1 / github=1 / vendor=1  le altre aree toccate;
//   canvaswasm=1  cambia il nucleo della lavagna (`crates/fub-canvas-core/` o
//            `crates/fub-canvas-wasm/`): il client lo compila in `.wasm`, quindi
//            vale anche client=1 e si rifanno i test della lavagna;
//   docxwasm=1  cambia il ponte dei documenti (`crates/fub-docx-wasm/`) o il
//            motore che porta (`vendor/wordcraft/`, `vendor/craft-libs/`), o
//            il worker che lo carica (`apps/client/src/editors/documenti/engine/`,
//            `apps/client/build/{docx,rust}-wasm*`): si rifà il modulo
//            WebAssembly, si guarda che non importi niente e il worker gira
//            col modulo vero;
//   tauri=   i crate che dipendono da Tauri, per saltarli dove mancano le
//            librerie di sistema.

import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

const root = process.cwd();
const files = fs.readFileSync(0, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

const meta = JSON.parse(execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
}));

const pkgs = meta.packages.map((p) => ({
  name: p.name,
  dir: path.relative(root, path.dirname(p.manifest_path)).split(path.sep).join("/"),
  deps: p.dependencies,
}));
const names = new Set(pkgs.map((p) => p.name));

// chi usa chi, fra i membri del workspace
const users = new Map(pkgs.map((p) => [p.name, new Set()]));
for (const p of pkgs) {
  for (const d of p.deps) {
    if (names.has(d.name) && d.name !== p.name) users.get(d.name).add(p.name);
  }
}

function owner(file) {
  let best = null;
  for (const p of pkgs) {
    if (p.dir === "") continue;
    if ((file === p.dir || file.startsWith(p.dir + "/")) && (!best || p.dir.length > best.dir.length)) best = p;
  }
  return best;
}

const flags = { all: 0, client: 0, canvaswasm: 0, docxwasm: 0, docs: 0, github: 0, vendor: 0 };
const touched = new Set();
for (const f of files) {
  if (f === "Cargo.toml" || f === "Cargo.lock" || f.startsWith(".cargo/") || f === "rust-toolchain.toml" || f === ".config/nextest.toml") flags.all = 1;
  if (f.startsWith("apps/client/")) flags.client = 1;
  if (/^crates\/fub-canvas-(core|wasm)\//.test(f)) flags.client = flags.canvaswasm = 1;
  if (/^(crates\/fub-docx-wasm|vendor\/wordcraft|vendor\/craft-libs)\//.test(f)) flags.docxwasm = 1;
  if (/^apps\/client\/(src\/editors\/documenti\/engine\/|build\/(docx|rust)-wasm)/.test(f) || f === ".github/scripts/check-docx-wasm.mjs") {
    flags.docxwasm = 1;
  }
  if (f.startsWith("docs/") || /^[^/]+\.md$/.test(f)) flags.docs = 1;
  if (f.startsWith(".github/") || f.startsWith("scripts/")) flags.github = 1;
  // La mappa del disegno si confronta con la copia di VectorCraft: la sua
  // guardia sta con quelle di vendor.
  if (f.startsWith("vendor/") || f.startsWith("tools/vendor-craft/") || f.startsWith("tools/disegno-mappa/") || f === "crates/fub-disegno/mappa.tsv") flags.vendor = 1;
  const p = owner(f);
  if (p) touched.add(p.name);
}

const affected = new Set(touched);
const queue = [...touched];
while (queue.length) {
  const n = queue.pop();
  for (const u of users.get(n) ?? []) {
    if (!affected.has(u)) {
      affected.add(u);
      queue.push(u);
    }
  }
}

// Un file fuori dai crate (il client, le doc) che il codice Rust di un crate
// nomina per percorso, intero o relativo (`"../../apps/client/src/…"`): quel
// crate lo legge nei suoi test, che vanno rifatti. Chi lo usa no: il file non
// cambia la sua API. Chi legge una cartella intera senza nominare il file non
// si vede: lo copre il ciclo completo.
const outside = files.filter((f) => !owner(f));
if (outside.length) {
  const rsFiles = (dir) => {
    const out = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === "target" || e.name === "node_modules") continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith(".rs")) out.push(full);
      }
    };
    walk(dir);
    return out;
  };
  for (const p of pkgs) {
    if (p.dir === "" || affected.has(p.name)) continue;
    const dir = path.join(root, p.dir);
    if (rsFiles(dir).some((f) => {
      const source = fs.readFileSync(f, "utf8");
      return outside.some((changed) => source.includes(`"${changed}"`) || source.includes(`/${changed}"`));
    })) affected.add(p.name);
  }
}

const tauri = pkgs.filter((p) => p.deps.some((d) => d.name === "tauri")).map((p) => p.name);

console.log(`crates=${[...affected].sort().join(" ")}`);
for (const [k, v] of Object.entries(flags)) console.log(`${k}=${v}`);
console.log(`tauri=${tauri.sort().join(" ")}`);
