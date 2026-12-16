#!/usr/bin/env node
// Ogni file di `tests/` lo compila qualcuno.
//
// **Perché.** Un crate che riunisce le sue prove in un eseguibile solo
// (`autotests = false` e un `[[test]]` per `tests/tutti.rs`, decisione 0256)
// smette di far scoprire a cargo i file di `tests/`: un file nuovo che nessuno
// dichiara non si compila e non gira, e niente diventa rosso. È il test che un
// giorno non gira più e nessuno se ne accorge, cioè il guaio che la divisione
// per file evitava da sé.
//
// La regola, per ogni crate con `autotests = false`: ogni `tests/<nome>.rs` e
// ogni cartella `tests/<nome>/` è
//   - un `[[test]]` del manifest (un eseguibile a sé), oppure
//   - un `mod <nome>;` di uno di quegli eseguibili (`tutti.rs` o un modulo di
//     sostegno, come `common`).
// I crate che lasciano la scoperta a cargo non hanno niente da controllare.
//
// Il presidio è un conto e non un banco `cargo test` per il motivo di
// `check-crate-type.mjs`: ciò che sorveglia nasce in un manifest e in un
// elenco di file, e il compilatore non ha niente da dire su un file che
// nessuno nomina.
//
// Uso:
//   node .github/scripts/check-test-binari.mjs [radice]
//   node .github/scripts/check-test-binari.mjs --self-test
// Exit code 1 se c'è almeno una violazione, 0 altrimenti.
//
// Niente dipendenze npm, come gli altri presidi di questa cartella.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { sectionName } from "./cargo-lines.mjs";

/** `autotests = false` e i percorsi dei `[[test]]` di un manifest. */
function manifesto(file) {
  let sezione = null;
  let autotests = true;
  const prove = [];
  let corrente = null;
  for (const riga of fs.readFileSync(file, "utf8").split("\n")) {
    const testo = riga.trim();
    const nome = sectionName(testo);
    if (nome !== null) {
      sezione = nome;
      corrente = testo.startsWith("[[test]]") ? { nome: null, percorso: null } : null;
      if (corrente !== null) prove.push(corrente);
      continue;
    }
    const m = testo.match(/^([A-Za-z0-9_-]+)\s*=\s*"?([^"#]*?)"?\s*(?:#.*)?$/);
    if (m === null) continue;
    if (sezione === "package" && m[1] === "autotests") autotests = m[2] !== "false";
    if (corrente !== null && m[1] === "name") corrente.nome = m[2];
    if (corrente !== null && m[1] === "path") corrente.percorso = m[2];
  }
  return {
    autotests,
    percorsi: prove
      .map((p) => p.percorso ?? (p.nome === null ? null : `tests/${p.nome}.rs`))
      .filter((p) => p !== null),
  };
}

/** I `mod <nome>;` di un file Rust, commenti esclusi. */
function moduli(file) {
  const testo = fs
    .readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");
  return [...testo.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z0-9_]+)\s*;/gm)].map(
    (m) => m[1],
  );
}

/** Le violazioni di un crate, come righe da stampare. */
export function controllaCrate(cartella) {
  const file = path.join(cartella, "Cargo.toml");
  const prove = path.join(cartella, "tests");
  if (!fs.existsSync(file) || !fs.existsSync(prove)) return [];
  const { autotests, percorsi } = manifesto(file);
  if (autotests) return [];

  const rel = (p) => path.relative(cartella, p).split(path.sep).join("/");
  const dichiarati = new Set(percorsi.map((p) => p.replace(/^\.\//, "")));
  const nominati = new Set();
  for (const p of dichiarati) {
    const assoluto = path.join(cartella, p);
    if (fs.existsSync(assoluto)) for (const m of moduli(assoluto)) nominati.add(m);
  }
  // Un modulo di sostegno può nominarne altri (`common/mod.rs` con `mod x;`):
  // quelli stanno nella sua cartella, che il compilatore già controlla.

  const violazioni = [];
  for (const voce of fs.readdirSync(prove, { withFileTypes: true })) {
    const p = path.join(prove, voce.name);
    if (voce.isFile() && voce.name.endsWith(".rs")) {
      const nome = voce.name.slice(0, -3);
      if (dichiarati.has(rel(p)) || nominati.has(nome)) continue;
      violazioni.push(`${rel(p)}: non lo compila nessuno`);
    } else if (voce.isDirectory()) {
      const principale = path.join(p, "main.rs");
      if (dichiarati.has(rel(principale)) || nominati.has(voce.name)) continue;
      if (!fs.existsSync(principale) && !fs.existsSync(path.join(p, "mod.rs"))) continue;
      violazioni.push(`${rel(p)}/: non la compila nessuno`);
    }
  }
  return violazioni.map(
    (v) =>
      `- ${path.basename(cartella)}/${v}. Il crate ha \`autotests = false\`:` +
      " aggiungi `mod <nome>;` a `tests/tutti.rs`, o un `[[test]]` al manifest se" +
      " il file tocca lo stato del processo (decisione 0256).",
  );
}

function main(radice) {
  const crates = path.join(radice, "crates");
  if (!fs.existsSync(crates)) {
    console.log(`- ${crates} non esiste: qui il presidio non sta guardando niente.`);
    return 1;
  }
  const violazioni = fs
    .readdirSync(crates, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => controllaCrate(path.join(crates, d.name)));
  for (const v of violazioni) console.log(v);
  return violazioni.length === 0 ? 0 : 1;
}

function autoprova() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "check-test-binari-"));
  const scrivi = (rel, testo) => {
    const p = path.join(base, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, testo);
  };
  const manifestoUnito =
    '[package]\nname = "x"\nautotests = false\n\n[[test]]\nname = "tutti"\npath = "tests/tutti.rs"\n\n' +
    '[[test]]\nname = "globale"\npath = "tests/globale.rs"\n';
  scrivi("crates/a/Cargo.toml", manifestoUnito);
  scrivi("crates/a/tests/tutti.rs", "#[allow(dead_code)]\nmod common;\nmod uno;\n// mod finto;\n");
  scrivi("crates/a/tests/uno.rs", "");
  scrivi("crates/a/tests/globale.rs", "mod sostegno;\n");
  scrivi("crates/a/tests/sostegno.rs", "");
  scrivi("crates/a/tests/common/mod.rs", "");
  scrivi("crates/b/Cargo.toml", manifestoUnito);
  scrivi("crates/b/tests/tutti.rs", "mod uno;\n");
  scrivi("crates/b/tests/uno.rs", "");
  scrivi("crates/b/tests/finto.rs", "");
  scrivi("crates/b/tests/cartella/main.rs", "");
  scrivi("crates/c/Cargo.toml", '[package]\nname = "c"\n');
  scrivi("crates/c/tests/libero.rs", "");

  const casi = [
    ["a", []],
    ["b", ["cartella/", "finto.rs"]],
    ["c", []],
  ];
  let ok = true;
  for (const [crate, attese] of casi) {
    const trovate = controllaCrate(path.join(base, "crates", crate))
      .map((v) => v.match(/^- [a-z]+\/tests\/(\S+?):/)[1])
      .sort();
    if (JSON.stringify(trovate) !== JSON.stringify(attese)) {
      console.log(`autoprova: ${crate} dà ${JSON.stringify(trovate)}, atteso ${JSON.stringify(attese)}`);
      ok = false;
    }
  }
  fs.rmSync(base, { recursive: true, force: true });
  if (ok) console.log("autoprova: ok");
  return ok ? 0 : 1;
}

if (process.argv[2] === "--self-test") process.exit(autoprova());
process.exit(main(path.resolve(process.argv[2] ?? ".")));
