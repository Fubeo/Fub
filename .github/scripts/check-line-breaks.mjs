#!/usr/bin/env node
// Un a capo conta una posizione, anche in una nota CRLF (#394).
//
// `state.sliceDoc()` di CodeMirror unisce le righe col separatore della nota:
// in una nota tutta CRLF ogni suo a capo sono due caratteri, mentre nel
// documento è una posizione. Un `indexOf`, un `match.index` o una lunghezza
// presi da quel testo sbagliano di uno per riga: il tasto finisce accanto, o
// la modifica esce dalla nota e il tasto si perde. In LF, e quindi in quasi
// ogni test, non si vede.
//
// Nel client si legge la nota in due modi soltanto:
// - `state.doc.sliceString(from, to)`: a capo "\n", le posizioni tornano;
// - `fileText(state, from, to)` di `editors/text/line-breaks.ts`: il testo
//   com'è nel file, per gli appunti e per i byte sul disco.
//
// Per la stessa ragione la lunghezza del separatore (`lineBreak.length`) non
// entra in un conto di posizioni: un a capo vale 1.
//
// La guardia legge i sorgenti del client, prove escluse, senza commenti né
// stringhe (`ts-code.mjs`).

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { codeOnly } from "./ts-code.mjs";

const CLIENT = "apps/client/src/";

/// Chi possiede la regola, e la modalità Vim, che corregge `sliceDoc` per la
/// sua libreria.
const OWNERS = new Set(["apps/client/src/editors/text/line-breaks.ts", "apps/client/src/editors/text/vim-lines.ts"]);

const RULES = [
  [/\.\s*sliceDoc\b/g, "`sliceDoc`: leggi con `state.doc.sliceString(from, to)`, o con `fileText` se serve il testo del file"],
  [/\blineBreak\s*\.\s*length\b/g, "`lineBreak.length`: un a capo vale una posizione, qualunque sia il separatore"],
];

/// Le violazioni di un sorgente: riga e regola.
function violations(text) {
  const code = codeOnly(text);
  const out = [];
  for (const [rule, message] of RULES) {
    for (const match of code.matchAll(rule)) out.push({ line: code.slice(0, match.index).split("\n").length, message });
  }
  return out.sort((a, b) => a.line - b.line);
}

if (process.argv.includes("--self-test")) {
  const cases = [
    ["const a = state.sliceDoc(from, to);", 1],
    ["const a = view.state\n  .sliceDoc(from);", 1],
    ["const read = state.sliceDoc.bind(state);", 1],
    ["at + state.lineBreak.length", 1],
    ["const a = state.doc.sliceString(from, to);", 0],
    ["const a = fileText(state, from, to);", 0],
    ["// `state.sliceDoc()` rende gli a capo del file", 0],
    ["const text = \"state.sliceDoc()\";", 0],
    ["const sliceDoc = (from, to) => doc.sliceString(from, to);", 0],
    ["insert: state.lineBreak + marker", 0],
  ];
  const wrong = cases.filter(([source, count]) => violations(source).length !== count);
  if (wrong.length > 0) {
    console.error("Autoprova di check-line-breaks fallita:");
    for (const [source, count] of wrong) console.error(`  attese ${count}, trovate ${violations(source).length}: ${source}`);
    process.exit(1);
  }
  console.log(`Autoprova di check-line-breaks riuscita: ${cases.length} casi.`);
  process.exit(0);
}

const root = path.resolve(process.argv.slice(2).find((argument) => !argument.startsWith("--")) ?? process.cwd());
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...["ts", "tsx", "mts"].map((ending) => `${CLIENT}*.${ending}`)], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((file) => file && !/\.test\.(?:mts|tsx?)$/.test(file) && !OWNERS.has(file) && fs.existsSync(path.join(root, file)));
if (files.length === 0) {
  console.error(`check-line-breaks: nessun sorgente sotto ${CLIENT}: la guardia non guarda più niente.`);
  process.exit(1);
}
const found = files.flatMap((file) => violations(fs.readFileSync(path.join(root, file), "utf8")).map((each) => ({ file, ...each })));
if (found.length > 0) {
  console.error("Posizioni che sbagliano in una nota CRLF:");
  for (const { file, line, message } of found) console.error(`  ${file}:${line} ${message}`);
  process.exit(1);
}
console.log(`check-line-breaks: ${files.length} sorgenti, un a capo conta uno in tutti.`);
