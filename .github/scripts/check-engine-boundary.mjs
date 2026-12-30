// Il codice di Fub nomina i crate dei motori esterni soltanto dai loro
// adattatori (ADR 0213, 0214 e 0239):
//
// - WordCraft da `fub-format-rich` (documenti), da `fub-docx-wasm` (il ponte
//   del motore nel worker del client, ADR 0255) e da
//   `fub-features/src/proof.rs` (correttore); i test di `fub-host` lo usano per
//   costruire documenti di prova;
// - GridCraft da `fub-format-xlsx` (cartelle di Excel);
// - VectorCraft da `fub-disegno` (disegni);
// - tutti e tre dalle prove di `tools/motori-prova`, programmi di misura fuori
//   dal workspace che collegano un motore a Fub da solo (K0);
// - i crate di craft-libs (`vendor/craft-libs/`) da nessuno con il loro nome:
//   li usano i manifest dei motori in `vendor/`, che il guard non legge; il
//   correttore `craft-proof` entra in `fub-features` con il nome
//   `wordcraft-proof` che il `Cargo.toml` radice gli dà, come prima della 0.19,
//   e il lettore dei metafile `craft-metafile` in `fub-format-rich` (le rese
//   delle immagini dei documenti) col nome `wordcraft-metafile`.
//
// Il guard guarda due cose. I sorgenti, dove un `use wordcraft_…` passerebbe
// da una dipendenza già dichiarata per altro. E i `Cargo.toml` di `crates/`,
// `tools/` ed `esempi/`, dove una riga `vectorcraft-engine = …` porta il motore
// in un crate prima ancora che un sorgente lo usi. `dependency_invariant.rs`
// guarda gli stessi manifest dal grafo di Cargo, ma solo per i membri del
// workspace; qui si vedono anche le prove e gli esempi, che ne stanno fuori.
import fs from "node:fs";
import path from "node:path";

const roots = ["crates", "tools", "esempi"];

/// Una dipendenza da un crate del motore in un `Cargo.toml`, in ogni grafia:
/// `vectorcraft-doc = …`, `vectorcraft-doc.workspace = true`, la tabella
/// `[dependencies.vectorcraft-doc]` e il nome cambiato
/// `doc = { package = "vectorcraft-doc", … }`; il nome anche fra virgolette,
/// doppie o semplici.
function dependency(engine) {
  return new RegExp(
    `^\\s*(?:\\[[^\\]]*\\.\\s*)?["']?${engine}-[a-z0-9-]+["']?\\s*(?:=|\\.|\\])|\\bpackage\\s*=\\s*["']${engine}-`,
  );
}

/// Un crate del motore in un percorso di Rust: `wordcraft_doc::…`,
/// `use wordcraft_docx;`, `extern crate wordcraft_doc as d`, e dentro un gruppo
/// (`use {std::fs, wordcraft_doc};`). Il nome può avere più parti
/// (`vectorcraft_three_d`); per WordCraft e GridCraft la seconda parte non era
/// letta, e un crate chiamato così sarebbe passato (#509).
function rustPath(names) {
  return new RegExp(`\\b${names}\\s*(?:::|;|\\s+as\\b)|\\buse\\s*\\{[^;]*\\b${names}\\s*[,}]`);
}

/// I crate della copia di craft-libs, come li scrive un sorgente Rust
/// (`craft_doc_binary`): i nomi vengono dalla cartella, così un crate copiato
/// dopo è già sorvegliato. I moduli di Fub che cominciano per `craft_`
/// (`craft_files`, `craft_render`) non sono crate della copia.
const craftLibs = fs.existsSync("vendor/craft-libs/crates")
  ? fs.readdirSync("vendor/craft-libs/crates").map((dir) => `craft_${dir.replaceAll("-", "_")}`)
  : [];

const engines = [
  {
    name: "WordCraft",
    crate: rustPath("wordcraft_[a-z0-9_]+"),
    allowed: [
      /^crates\/fub-format-rich\//,
      /^crates\/fub-docx-wasm\//,
      /^crates\/fub-features\/src\/proof\.rs$/,
      /^crates\/fub-host\/tests\//,
      /^tools\/motori-prova\//,
    ],
    dependency: dependency("wordcraft"),
    manifests: [
      /^crates\/fub-format-rich\/Cargo\.toml$/,
      /^crates\/fub-docx-wasm\/Cargo\.toml$/,
      /^crates\/fub-features\/Cargo\.toml$/,
      /^crates\/fub-host\/Cargo\.toml$/,
      /^tools\/motori-prova\//,
    ],
    hint: "Passa da fub-format-rich o da fub-features/src/proof.rs (vedi l'ADR 0213).",
  },
  {
    name: "GridCraft",
    crate: rustPath("gridcraft_[a-z0-9_]+"),
    allowed: [/^crates\/fub-format-xlsx\//, /^tools\/motori-prova\//],
    dependency: dependency("gridcraft"),
    manifests: [/^crates\/fub-format-xlsx\/Cargo\.toml$/, /^tools\/motori-prova\//],
    hint: "Passa da fub-format-xlsx (vedi l'ADR 0214).",
  },
  {
    name: "VectorCraft",
    crate: rustPath("vectorcraft_[a-z0-9_]+"),
    allowed: [/^crates\/fub-disegno\//, /^tools\/motori-prova\//],
    dependency: dependency("vectorcraft"),
    manifests: [/^crates\/fub-disegno\/Cargo\.toml$/, /^tools\/motori-prova\//],
    hint: "Passa da fub-disegno (vedi l'ADR 0239).",
  },
  {
    name: "craft-libs",
    crate: craftLibs.length ? rustPath(`(?:${craftLibs.join("|")})`) : /(?!)/,
    allowed: [],
    dependency: dependency("craft"),
    manifests: [],
    hint: "I crate di craft-libs servono ai motori in vendor/: Fub passa dagli adattatori del motore.",
  },
];

/// I casi che le due letture devono vedere e quelli che devono lasciare: girano
/// prima di ogni controllo.
function selfTest() {
  const rust = [
    ["use wordcraft_doc::Document;", true],
    ["use wordcraft_docx;", true],
    ["extern crate wordcraft_doc as doc;", true],
    ["let d = wordcraft_doc_binary::read(b);", true],
    ["use {std::fs, wordcraft_doc};", true],
    ["fn wordcraft_only_for_a_document() {", false],
    ["let wordcraft_path = 1;", false],
  ];
  const toml = [
    ['wordcraft-doc = "1"', true],
    ["wordcraft-doc.workspace = true", true],
    ["[dependencies.wordcraft-doc]", true],
    ['doc = { package = "wordcraft-doc", path = "x" }', true],
    ["package = 'wordcraft-doc'", true],
    ['"wordcraft-doc" = "1"', true],
    ['[dependencies."wordcraft-doc"]', true],
    ['name = "fub-wordcraft"', false],
  ];
  const [wordcraft] = engines;
  for (const [cases, pattern] of [[rust, wordcraft.crate], [toml, wordcraft.dependency]]) {
    for (const [line, expected] of cases) {
      if (pattern.test(line) === expected) continue;
      console.error(`autoprova fallita: ${line} doveva ${expected ? "essere vista" : "passare"}`);
      process.exit(2);
    }
  }
}
selfTest();

const bad = new Map(engines.map((engine) => [engine, []]));
for (const root of roots) {
  for (const name of fs.readdirSync(root, { recursive: true })) {
    const file = path.join(root, String(name)).split(path.sep).join("/");
    if (file.includes("/target/") || file.includes("/node_modules/")) continue;
    const source = file.endsWith(".rs");
    const manifest = file.endsWith("/Cargo.toml");
    if (!source && !manifest) continue;
    if (!fs.statSync(file).isFile()) continue;
    const lines = fs.readFileSync(file, "utf8").split("\n");
    for (const engine of engines) {
      const allowed = source ? engine.allowed : engine.manifests;
      if (allowed.some((pattern) => pattern.test(file))) continue;
      const pattern = source ? engine.crate : engine.dependency;
      lines.forEach((line, index) => {
        const code = source ? line.replace(/\/\/.*$/, "") : line.replace(/#.*$/, "");
        if (pattern.test(code)) bad.get(engine).push(`${file}:${index + 1}`);
      });
    }
  }
}

let failed = false;
for (const [engine, places] of bad) {
  if (!places.length) continue;
  failed = true;
  console.error(`${engine.name} nominato fuori dagli adattatori: ${places.join(", ")}\n${engine.hint}`);
}
if (failed) process.exit(1);
console.log("confine dei motori: soltanto gli adattatori nominano WordCraft, GridCraft e VectorCraft, nessuno i crate di craft-libs");
