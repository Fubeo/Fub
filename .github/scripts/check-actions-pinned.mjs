#!/usr/bin/env node
// Le GitHub Action esterne sono codice eseguito con i privilegi del workflow:
// un tag mobile non è una dipendenza riproducibile. Ogni `uses:` esterna deve
// quindi puntare a un commit SHA completo; le action locali (`./...`) restano
// libere perché il loro contenuto è già quello del commit del repository, e se
// stanno in `.github/actions/` i loro `uses:` si guardano come quelli dei
// workflow.
//
// Un `uses` si scrive anche fra graffe (`- { uses: a/b@v1 }`), con la chiave fra
// virgolette o col valore a capo: passavano senza essere letti (#509). I casi
// di `selfTest` girano prima di ogni controllo.

import fs from "node:fs";
import path from "node:path";

const WORKFLOWS = ".github/workflows";
const ACTIONS = ".github/actions";
const COMMIT = /^[0-9a-f]{40}$/i;
const USES = /(?:^\s*(?:-\s+)*|[{,]\s*)(?:uses|"uses"|'uses')\s*:(?=\s|$)\s*["']?([^\s"'#,}]*)/g;

/// Le action esterne nominate in un file YAML, con la loro riga. Un valore che
/// non sta sulla riga della chiave torna com'è scritto lì (vuoto, `>-`): non è
/// un commit, e la guardia lo rifiuta.
function externalUses(text) {
  return text.split("\n").flatMap((line, index) =>
    [...line.replace(/(?:^|\s)#.*$/, "").matchAll(USES)]
      .map((match) => ({ line: index + 1, target: match[1] }))
      .filter(({ target }) => !target.startsWith("./")),
  );
}

function pinned(target) {
  const at = target.lastIndexOf("@");
  return at >= 0 && COMMIT.test(target.slice(at + 1));
}

function selfTest() {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  // [testo, quante action esterne, quante non fissate]
  const cases = [
    [`      - uses: a/b@${sha} # v4`, 1, 0],
    ["      - uses: a/b@v4", 1, 1],
    ["        uses: 'a/b@main'", 1, 1],
    [`      - uses: a/b@${sha.slice(0, 7)}`, 1, 1],
    ["      - uses: a/b", 1, 1],
    ["      - uses: ./.github/actions/x", 0, 0],
    ["      # - uses: a/b@v4", 0, 0],
    ["      - name: x # uses: a/b@v4", 0, 0],
    ["      - { uses: a/b@v4 }", 1, 1],
    ["      - { name: x, uses: a/b@v4, with: { y: 1 } }", 1, 1],
    [`      - { uses: a/b@${sha} }`, 1, 0],
    ['      - "uses": a/b@v4', 1, 1],
    ["      - uses : a/b@v4", 1, 1],
    ["      - uses:\n          a/b@v4", 1, 1],
    ["      - uses: >-\n          a/b@v4", 1, 1],
    ["      - run: echo reuses: a/b@v4", 0, 0],
  ];
  for (const [text, external, moving] of cases) {
    const found = externalUses(text);
    const loose = found.filter(({ target }) => !pinned(target));
    if (found.length !== external || loose.length !== moving) {
      console.error(`self-test failed: ${JSON.stringify(text)} → ${found.length} external, ${loose.length} not pinned`);
      process.exit(2);
    }
  }
}

function workflowFiles(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name))
    .map((entry) => path.join(directory, entry.name))
    .sort();
}

/// I file delle action composte del repository, a ogni profondità.
function actionFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { recursive: true })
    .map((name) => path.join(directory, String(name)))
    .filter((file) => /^action\.ya?ml$/i.test(path.basename(file)))
    .sort();
}

selfTest();

const root = process.argv[2] ?? ".";
const workflowRoot = path.join(root, WORKFLOWS);
if (!fs.existsSync(workflowRoot)) {
  console.error(`cannot find ${workflowRoot}: pass the repo root as an argument.`);
  process.exit(2);
}

let inspected = 0;
let problems = 0;
for (const file of [...workflowFiles(workflowRoot), ...actionFiles(path.join(root, ACTIONS))]) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  for (const { line, target } of externalUses(fs.readFileSync(file, "utf8"))) {
    inspected++;
    if (pinned(target)) continue;
    problems++;
    console.error(`${relative}:${line}: action is not pinned to a full commit SHA`);
    console.error(`  ${target || "(the value is not on the line of its key)"}`);
  }
}

if (problems > 0) {
  console.error("");
  console.error(`${problems} external action reference(s) use a moving or incomplete ref.`);
  console.error("Resolve the intended tag to its commit and pin the 40-character SHA.");
  process.exit(1);
}

if (inspected === 0) {
  console.error("no external GitHub Actions found; the guard is probably looking in the wrong place.");
  process.exit(2);
}

console.log(`${inspected} external action reference(s): every one is pinned to a commit SHA.`);
