// Prove della guardia del disco del motore del disegno (`elenco.mjs`):
//   node --test tools/disegno-disco/elenco.test.mjs
//
// La prova grande copia i crate del motore che Fub compila in una cartella
// temporanea, aggiunge un sito che tocca il disco e controlla che `--check`
// cada nominandolo. Le altre provano le regole su righe scritte qui.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VECTORCRAFT, DISCO, MAPPA, COLONNE, crateCompilati, siti, controlla, leggiElenco, scriviElenco, comandiDi } from "./elenco.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "elenco.mjs");

function check(...opzioni) {
  return spawnSync(process.execPath, [SCRIPT, "--check", ...opzioni], { encoding: "utf8" });
}

/// Una copia dei crate compilati (manifest e `src/`) e di `upstream.lock`.
function copiaDelMotore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "disegno-disco-"));
  fs.copyFileSync(path.join(VECTORCRAFT, "upstream.lock"), path.join(dir, "upstream.lock"));
  for (const c of crateCompilati()) {
    const da = path.join(VECTORCRAFT, "crates", c);
    const a = path.join(dir, "crates", c);
    fs.mkdirSync(a, { recursive: true });
    fs.copyFileSync(path.join(da, "Cargo.toml"), path.join(a, "Cargo.toml"));
    fs.cpSync(path.join(da, "src"), path.join(a, "src"), { recursive: true });
  }
  return dir;
}

test("l'elenco del repository copre ogni sito del motore", () => {
  const r = check();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /siti del motore, ognuno con la sua riga/);
});

test("un sito aggiunto in una copia del motore fa cadere --check, nominandolo", (t) => {
  const dir = copiaDelMotore();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // La copia senza cambi passa con l'elenco vero.
  assert.equal(check("--vectorcraft", dir).status, 0);
  const lib = path.join(dir, "crates", "engine", "src", "lib.rs");
  fs.appendFileSync(lib, '\npub fn sbircia_il_disco() -> Vec<u8> {\n    std::fs::read("/etc/hostname").unwrap_or_default()\n}\n');
  const r = check("--vectorcraft", dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sito nuovo, senza riga: crates\/engine\/src\/lib\.rs · sbircia_il_disco · std::fs/);
});

test("un sito dietro #[cfg(test)] non conta", () => {
  const r = siti("#[cfg(test)]\nmod prove {\n  fn a() { std::fs::read(\"x\"); }\n}\nfn b() {}\n");
  assert.deepEqual(r.siti, []);
});

/// I siti di un sorgente come `funzione · primitiva`.
function trovati(src) {
  return siti(src).siti.map((x) => `${x.funzione} · ${x.primitiva}`);
}

test("un nome importato è un sito come il suo cammino intero", () => {
  assert.deepEqual(trovati("use std::fs::read;\nfn a(p: &str) { read(p); }\n"), ["a · std::fs"]);
  assert.deepEqual(trovati("use std::{fs::{self as f, File as Archivio}, io};\nfn a() { f::write(p, b); }\nfn b() { Archivio::open(p); }\n"), ["a · std::fs", "b · File::open"]);
  assert.deepEqual(trovati("use crate::byte::read;\nfn a(p: &str) { read(p); }\nfn b(r: R) { r.read(p); }\n"), []);
});

test("un nome importato due volte tiene tutti i suoi cammini", () => {
  const src = "use std::fs::write;\nfn a(p: &str, b: &[u8]) { let _ = write(p, b); }\n#[cfg(test)]\nmod t { use std::fmt::write; }\n";
  assert.deepEqual(trovati(src), ["a · std::fs"]);
});

test("un modulo con un altro nome si segue fino in fondo, e una volta sola", () => {
  assert.deepEqual(trovati("use std::fs as f;\nfn a(p: &str) { let _ = f::File::open(p); }\n"), ["a · File::open"]);
  assert.deepEqual(trovati("use std::fs as f;\nfn a(p: &str) { let _ = f::read_dir(p); }\n"), ["a · read_dir"]);
  assert.deepEqual(trovati("use std as s;\nfn a(p: &str) { let _ = s::fs::read(p); }\n"), ["a · std::fs"]);
  assert.deepEqual(trovati("use std as s;\nfn a(p: &str) { let _ = s::fs::File::open(p); }\n"), ["a · File::open"]);
});

test("creare una cartella e chiedere di un percorso con una funzione sono siti", () => {
  assert.deepEqual(trovati("fn a(d: &Path) { std::fs::DirBuilder::new().create(d); }\n"), ["a · DirBuilder"]);
  assert.deepEqual(trovati("fn a(p: &Path) -> bool { Path::exists(p) }\nfn b(ps: &[&Path]) -> bool { ps.iter().copied().any(Path::is_dir) }\n"), [
    "a · Path::exists",
    "b · Path::exists",
  ]);
});

test("creare un file nuovo e chiedere se un percorso c'è sono siti", () => {
  assert.deepEqual(trovati("fn a() { File::create_new(p); }\nfn b(p: &Path) -> bool { p.exists() }\nfn c(p: &Path) -> bool { p.is_dir() }\n"), ["a · File::create_new", "b · Path::exists", "c · Path::exists"]);
});

test("un array o un tipo fn nella firma non stacca il corpo dalla funzione", () => {
  assert.deepEqual(trovati("fn a(x: [u8; 4]) -> [u8; 2] { std::fs::read(p); }\nfn b(f: fn(&str) -> bool) { std::fs::read(p); }\n"), ["a · std::fs", "b · std::fs"]);
});

test("unconfined con i generici apre lo stesso la sua chiamata", () => {
  const r = siti("fn a() { unconfined::<Option<u8>>(|| std::fs::read(p)); }\nfn b() { std::fs::read(p); }\n").siti;
  assert.equal(r.find((x) => x.funzione === "a" && x.primitiva === "std::fs").libero, true);
  assert.equal(r.find((x) => x.funzione === "b").libero, false);
});

test("any(…) spegne un elemento solo se tutte le sue strade sono spente", () => {
  const spento = (cfg) => siti(`#[cfg(${cfg})]\nfn a() { std::fs::read(p); }\n`).siti.map((x) => x.feature.length > 0);
  assert.deepEqual(spento('feature = "pdf"'), [true]);
  assert.deepEqual(spento('all(unix, feature = "pdf")'), [true]);
  assert.deepEqual(spento('any(feature = "pdf", feature = "metafile")'), [true]);
  assert.deepEqual(spento('any(feature = "pdf", unix)'), [false]);
  assert.deepEqual(spento('not(feature = "pdf")'), [false]);
  assert.deepEqual(spento("any(test, unix)"), [false]);
  assert.deepEqual(spento('any(test, feature = "pdf")'), [true]);
});

test("un elenco che non si legge non si riscrive: le note a mano restano", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "disegno-disco-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const disco = path.join(dir, "disco.tsv");
  const vero = fs.readFileSync(DISCO, "utf8").trimEnd();
  const righe = vero.split("\n");
  for (const guasto of [`${vero}\ntronca\tqui\n`, `${vero}\n${righe.at(-1)}\n`]) {
    fs.writeFileSync(disco, guasto);
    const r = spawnSync(process.execPath, [SCRIPT, "--disco", disco], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /non si riscrive/);
    assert.equal(fs.readFileSync(disco, "utf8"), guasto);
  }
  fs.writeFileSync(disco, `${vero}\n`);
  assert.equal(spawnSync(process.execPath, [SCRIPT, "--disco", disco]).status, 0);
  assert.equal(fs.readFileSync(disco, "utf8"), fs.readFileSync(DISCO, "utf8"));
  assert.deepEqual(fs.readdirSync(dir), ["disco.tsv"]);
});

// --- le regole su righe scritte qui ----------------------------------------------

const REV = "0".repeat(40);
const IDS = new Set(["document.save", "color.loadProfile", "text.addFontFiles"]);

function sito(funzione, extra = {}) {
  return { file: "crates/engine/src/x.rs", funzione, primitiva: "std::fs", righe: [1], spento: false, libero: false, ...extra };
}

function riga(funzione, campi) {
  return { file: "crates/engine/src/x.rs", funzione, primitiva: "std::fs", comandi: "—", come: "nessuno", task: "", nota: "perché", ...campi };
}

function problemi(siti, righe) {
  const elenco = leggiElenco(scriviElenco(REV, righe));
  return controlla({ siti, sconosciute: [] }, elenco, IDS);
}

test("le righe giuste passano", () => {
  assert.deepEqual(
    problemi(
      [sito("a"), sito("b"), sito("c", { spento: true }), sito("d")],
      [
        riga("a", { comandi: "document.save", come: "fub" }),
        riga("b", { comandi: "color.loadProfile", come: "kernel", task: "T14" }),
        riga("c", { come: "spento", nota: "" }),
        riga("d", { comandi: "text.addFontFiles", come: "escluso", nota: "D12" }),
      ],
    ),
    [],
  );
});

test("un id che non è nella mappa cade", () => {
  const p = problemi([sito("a")], [riga("a", { comandi: "file.inventato", come: "rifiutato" })]);
  assert.equal(p.length, 1);
  assert.match(p[0], /«file\.inventato» non è una riga della mappa/);
});

test("un valore di come non ammesso cade", () => {
  const p = problemi([sito("a")], [riga("a", { come: "forse" })]);
  assert.match(p.join("\n"), /come «forse» non è fra/);
});

test("kernel e byte vogliono il task, escluso vuole D6, D9 o D12", () => {
  const p = problemi(
    [sito("a"), sito("b"), sito("c")],
    [
      riga("a", { comandi: "color.loadProfile", come: "kernel" }),
      riga("b", { comandi: "color.loadProfile", come: "byte" }),
      riga("c", { comandi: "text.addFontFiles", come: "escluso", nota: "non serve" }),
    ],
  ).join("\n");
  assert.match(p, /una riga kernel vuole il suo task/);
  assert.match(p, /una riga byte vuole il suo task/);
  assert.match(p, /una riga esclusa dice il perché con D6, D9 o D12/);
});

test("un sito dentro unconfined non è «rifiutato»", () => {
  const p = problemi([sito("a", { libero: true })], [riga("a", { comandi: "document.save", come: "rifiutato" })]);
  assert.match(p.join("\n"), /sta dentro unconfined/);
});

test("ambiente e nessuno non nominano comandi e dicono perché", () => {
  const p = problemi(
    [sito("a"), sito("b")],
    [riga("a", { come: "ambiente", comandi: "document.save" }), riga("b", { come: "nessuno", nota: "" })],
  ).join("\n");
  assert.match(p, /una riga ambiente non nomina comandi/);
  assert.match(p, /una riga nessuno dice perché nella nota/);
});

test("spento solo dietro una feature spenta, e viceversa", () => {
  const p = problemi(
    [sito("a"), sito("b", { spento: true })],
    [riga("a", { come: "spento" }), riga("b", { come: "nessuno" })],
  ).join("\n");
  assert.match(p, /«spento», ma non sta dietro una feature spenta/);
  assert.match(p, /sta dietro una feature spenta, è «spento»/);
});

test("righe doppie, sparite e siti senza riga cadono", () => {
  const p = problemi([sito("a"), sito("nuovo")], [riga("a"), riga("a"), riga("vecchio")]).join("\n");
  assert.match(p, /doppia/);
  assert.match(p, /x\.rs · vecchio · std::fs\): il sito non c'è più nel motore/);
  assert.match(p, /sito nuovo, senza riga: crates\/engine\/src\/x\.rs · nuovo · std::fs/);
});

test("comandiDi legge «—», le virgole e la forma", () => {
  assert.deepEqual(comandiDi("—"), []);
  assert.deepEqual(comandiDi("a.b, c.d:path"), [
    { id: "a.b", argomento: null },
    { id: "c.d", argomento: "path" },
  ]);
});

test("i file dell'elenco e della mappa esistono con le colonne giuste", () => {
  const testo = fs.readFileSync(DISCO, "utf8");
  assert.equal(testo.split("\n")[1], COLONNE.join("\t"));
  assert.ok(fs.existsSync(MAPPA));
});
