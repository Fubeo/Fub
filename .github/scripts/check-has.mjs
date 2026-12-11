#!/usr/bin/env node
// Nessun `:has()` nuovo fuori dal soggetto della regola.
//
// In Blink un `:has()` che non sta sul soggetto (`.a:has(…) > .b`,
// `.a:not(:has(…)) .b`, `body:has(…) > .c`) non si sa a quali elementi arrivi,
// e il motore ripassa lo stile di tutta la pagina:
// - quando cambia, in un punto qualunque, una cosa che il suo argomento nomina
//   (un attributo, una classe, uno stato come `:checked` o `:focus-visible`);
// - quando si aggiunge o si toglie un elemento qualsiasi, anche se il suo
//   argomento non lo nomina: basta una regola così in tutto il tema.
// Nel disegno di 49 900 oggetti, a CPU 3×, ognuna di queste cose costava
// 3–5 ms; con le regole tolte, zero (#588, misure nella PR che ha portato
// questa guardia). Lo stesso `:has()` sul soggetto (`.b:has(~ .a)`, i fratelli
// che vengono dopo; `.a:has(> .b)` quando la regola veste `.a`) costa zero.
//
// La guardia legge ogni foglio di stile scritto a mano del client (i generati,
// che portano «GENERATO» in testa, ripetono i loro pezzi) e conta, per file, i
// selettori con un `:has()` prima del composto soggetto. Il conto di oggi sta
// in `EXCEPTIONS` e può solo scendere: una regola nuova così fa fallire, e una
// riscritta va tolta anche dall'elenco.
//
// `--elenco` stampa quelli che restano, uno per riga col file e la riga.
//
// Come si riscrive: il `:has()` sul soggetto coi fratelli dopo
// (`.a > .c:has(~ .b)`), un combinatore fra fratelli (`.a > .b[hidden] ~ .c`),
// o uno stato scritto sull'ancora dal codice che cambia la cosa
// (`#workspace[data-ribbon-hidden]`, `.tab-entry.tab-entry-active`).

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CLIENT = "apps/client/src/";

/// I selettori di oggi, per file. Possono solo scendere (#588: riscriverli
/// tutti toglie il ripasso della pagina a ogni elemento aggiunto o tolto).
const EXCEPTIONS = new Map([
  [`${CLIENT}shells/scrittoio/mobile/mobile.css`, 1],
  [`${CLIENT}shells/scrittoio/sheets/sheets.css`, 9],
  [`${CLIENT}theme/scrittoio/skin/astuccio.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/document-blocks.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/drawers.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/export.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/floating-bar-v71.css`, 3],
  [`${CLIENT}theme/scrittoio/skin/launcher.css`, 2],
  [`${CLIENT}theme/scrittoio/skin/live-cards.css`, 2],
  [`${CLIENT}theme/scrittoio/skin/margine.css`, 8],
  [`${CLIENT}theme/scrittoio/skin/menus.css`, 3],
  [`${CLIENT}theme/scrittoio/skin/nodes.css`, 9],
  [`${CLIENT}theme/scrittoio/skin/search.css`, 7],
  [`${CLIENT}theme/scrittoio/skin/settings-campi.css`, 2],
  [`${CLIENT}theme/scrittoio/skin/sheets.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/tabella.css`, 1],
  [`${CLIENT}theme/scrittoio/skin/tree.css`, 2],
  [`${CLIENT}theme/scrittoio/structure/frame-states.css`, 1],
  [`${CLIENT}theme/scrittoio/structure/grid.css`, 2],
  [`${CLIENT}theme/scrittoio/structure/sheets.css`, 1],
]);

const rootArgument = process.argv.slice(2).find((argument) => !argument.startsWith("--"));
const root = path.resolve(rootArgument ?? process.cwd());

/// Divide al primo livello (fuori da parentesi tonde e quadre).
function splitTop(text, separator) {
  const out = [];
  let round = 0, square = 0, current = "";
  for (const ch of text) {
    if (ch === "(") round++;
    else if (ch === ")") round--;
    else if (ch === "[") square++;
    else if (ch === "]") square--;
    if (round === 0 && square === 0 && ch === separator) {
      out.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out;
}

/// Dove comincia il composto soggetto: dopo l'ultimo combinatore di primo livello.
function subjectStart(selector) {
  let round = 0, square = 0, last = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(") round++;
    else if (ch === ")") round--;
    else if (ch === "[") square++;
    else if (ch === "]") square--;
    else if (round === 0 && square === 0 && " >+~".includes(ch)) last = i + 1;
  }
  return last;
}

/// Ogni `:has(…)` del selettore, con la posizione e l'argomento.
function hasArguments(selector) {
  const found = [];
  let at = 0;
  while ((at = selector.indexOf(":has(", at)) !== -1) {
    let depth = 0, end = at + 4;
    for (; end < selector.length; end++) {
      if (selector[end] === "(") depth++;
      else if (selector[end] === ")" && --depth === 0) break;
    }
    found.push({ at, argument: selector.slice(at + 5, end) });
    at = end;
  }
  return found;
}

/// I selettori colpevoli di un foglio, con la riga.
function findings(text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const found = [];
  let prelude = "", start = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === "{") {
      const head = prelude.trim();
      if (head && !head.startsWith("@") && head.includes(":has(")) {
        const line = clean.slice(0, start).split("\n").length;
        for (const raw of splitTop(head.replace(/\s+/g, " "), ",")) {
          const selector = raw.trim().replace(/\s*([>+~])\s*/g, "$1");
          const subject = subjectStart(selector);
          if (hasArguments(selector).some(({ at }) => at < subject)) found.push({ line, selector });
        }
      }
      prelude = "";
      start = i + 1;
    } else if (ch === "}" || ch === ";") {
      prelude = "";
      start = i + 1;
    } else {
      if (!prelude.trim()) start = i;
      prelude += ch;
    }
  }
  return found;
}

/// Il giudizio: `sheets` è `{ relativo → testo }`.
function judge(sheets, exceptions = EXCEPTIONS) {
  const errors = [];
  const counted = new Map();
  for (const [relative, text] of Object.entries(sheets)) {
    const found = findings(text);
    if (found.length > 0) counted.set(relative, found);
  }
  for (const [relative, found] of counted) {
    const allowed = exceptions.get(relative) ?? 0;
    if (found.length > allowed) {
      errors.push(
        `${relative}: ${found.length} selettori con un \`:has()\` fuori dal soggetto, ${allowed} ammessi\n` +
          found.map(({ line, selector }) => `  ${relative}:${line}: ${selector}`).join("\n"),
      );
    }
  }
  for (const [relative, count] of exceptions) {
    const now = counted.get(relative)?.length ?? 0;
    if (now < count) errors.push(`${relative}: ${now} selettori, l'elenco ne ammette ${count}: accorcia EXCEPTIONS a ${now}`);
  }
  return errors;
}

function selfTest() {
  const ok = `
    /* .a:has(> .b[hidden]) > .c { } in un commento non conta */
    .pane > .pane-tabs[hidden] ~ .note-peek { top: 0; }
    .pane-tabs > .tab-new:has(~ [data-tab-menu][hidden]) { right: 0; }
    #panes:has(> footer.pane-status) { padding: 0; }
    .pane:has(> .pane-tabs[hidden])::after { opacity: 1; }
    @media (width < 600px) { .a:has(> .b) { color: red; } }
  `;
  const bad = {
    "attributo": ".pane:has(> .pane-tabs[hidden]) > .note-peek { top: 0; }",
    "classe": ".tab-entry:has(> .tab-pinned) > .tab-close { opacity: 1; }",
    "dentro :not": "#layout:not(:has(> #sidebar)) > #panes { padding: 0; }",
    "dentro :is": ".thread:is(:hover, :has(:focus-visible)) .item { opacity: 1; }",
    "in un elenco": ".x, body:has(#menu) > .toast { opacity: 0; }",
    "in un @media": "@media (width < 600px) { .a:has(> .b) .c { color: red; } }",
  };
  const file = `${CLIENT}prova.css`;
  const cases = [
    ["sul soggetto, coi fratelli e nei commenti passa", judge({ [file]: ok }, new Map()), 0],
    ...Object.entries(bad).map(([name, text]) => [`${name} fa fallire`, judge({ [file]: text }, new Map()), 1]),
    ["un'eccezione che li conta passa", judge({ [file]: bad.classe }, new Map([[file, 1]])), 0],
    ["un'eccezione tolta dal codice va tolta dall'elenco", judge({ [file]: ok }, new Map([[file, 1]])), 1],
  ];
  const wrong = cases.filter(([, errors, expected]) => errors.length !== expected).map(([name, errors]) => `${name} (${errors.length})`);
  if (wrong.length > 0) throw new Error(wrong.join("; "));
  console.log(`Autoprova di check-has riuscita: ${cases.length} casi.`);
}

function sheetsOf(repoRoot) {
  const listed = execFileSync("git", ["ls-files", "-z", "--", "apps/client/*.css"], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter((relative) => relative && !relative.includes("/node_modules/") && !relative.includes("/vendor/"));
  const sheets = {};
  for (const relative of listed) {
    const text = fs.readFileSync(path.join(repoRoot, relative), "utf8");
    if (/GENERATO/.test(text.slice(0, 400))) continue;
    sheets[relative] = text;
  }
  return sheets;
}

try {
  if (process.argv.includes("--self-test")) {
    selfTest();
    process.exit(0);
  }
  const sheets = sheetsOf(root);
  if (process.argv.includes("--elenco")) {
    // Quelli che restano da riscrivere, uno per riga.
    for (const [relative, text] of Object.entries(sheets)) {
      for (const { line, selector } of findings(text)) console.log(`${relative}:${line}: ${selector}`);
    }
    process.exit(0);
  }
  const errors = judge(sheets);
  if (errors.length > 0) {
    console.error(errors.join("\n"));
    console.error("\nRiscrivi col `:has()` sul soggetto, coi fratelli o con uno stato sull'ancora (vedi la testa di .github/scripts/check-has.mjs).");
    process.exit(1);
  }
  console.log(`Nessun \`:has()\` nuovo fuori dal soggetto: ${Object.keys(sheets).length} fogli.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
