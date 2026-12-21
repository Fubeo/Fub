#!/usr/bin/env node
// Il cancello del rilascio: un installer nasce soltanto da un commit che ha
// passato la CI per intero, e un tag del canale stabile soltanto con le firme
// che quel canale promette (docs/development/versioning-and-releases.md).
//
//   node check-release-gate.mjs ci <sha>        la CI di <sha> è verde e completa
//   node check-release-gate.mjs signing <tag>   le firme del canale ci sono
//   node check-release-gate.mjs --self-test     le regole, senza rete
//
// `ci` legge `GITHUB_REPOSITORY` e `GH_TOKEN` (o `GITHUB_TOKEN`); `signing`
// guarda soltanto se le variabili dei segreti sono valorizzate, mai il valore.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { TEST, VISIVI } from "./baseline-dal-runner.mjs";

const CI_WORKFLOW = "ci.yml";

// I job che la CI esegue su ogni push: una corsa che non li ha tutti verdi,
// anche saltati, non è una prova. macOS è in pausa
// (docs/decisions/0245-macos-e-ios-in-pausa.md): `build + test (macos-latest)`
// torna in `TEST` quando torna nella matrice di `ci.yml`. I job dei test
// (Linux e le parti di Windows) sono `TEST` di `baseline-dal-runner.mjs`, che
// la sua autoprova confronta con la matrice. I motori in vendor, i banchi e la
// WebView vera su una PR possono saltare, su `main` no: un job saltato non è
// verde. Qui ci sono tutti i job di un push su `main`, più il banco visivo, che
// fra un'area e l'altra gira solo a mano (`workflow_dispatch`, su `main` o sul
// tag): prima di un rilascio serve quella corsa.
export const REQUIRED_JOBS = [
  "invarianti",
  "supply chain",
  "fmt + clippy",
  ...TEST,
  "documentazione canonica",
  "client",
  // Uno per parte e uno per gruppo: li vuole verdi tutti.
  "test del client (1/3)",
  "test del client (2/3)",
  "test del client (3/3)",
  "varianti di feature (host senza disegni)",
  "varianti di feature (feature e pixel)",
  "varianti di feature (disegni senza motore)",
  // Un job per motore: ognuno verde, non uno qualunque dei quattro.
  "motori in vendor (VectorCraft)",
  "motori in vendor (WordCraft)",
  "motori in vendor (craft-libs)",
  "motori in vendor (GridCraft)",
  "i docx innestati, riletti da LibreOffice",
  // Una luce per job: le vuole verdi tutte e due.
  ...VISIVI,
  "conformità al prototipo (dark)",
  "conformità al prototipo (light)",
  "contrasto e tastiera (dark)",
  "contrasto e tastiera (light)",
  "banchi del grafo",
  "banchi del movimento",
  "banchi dei disegni e della griglia",
  "l'app per la WebView vera",
  "la WebView vera (WebKitGTK, S1–S3)",
  "la WebView vera (WebKitGTK, R1)",
  "le librerie a runtime (ubuntu-latest)",
  "le librerie a runtime (windows-latest)",
];

// Le firme che il canale stabile promette, per piattaforma. Senza macOS non
// si promette la firma Apple; quando torna, tornano qui i sei segreti
// `APPLE_*` (certificato, password, identità, id, password dell'app, team).
export const SIGNING = {
  windows: ["WINDOWS_CERTIFICATE", "WINDOWS_CERTIFICATE_PASSWORD"],
};

/** `true` se il tag è del canale stabile: `vX.Y.Z` senza suffisso. */
export function isStable(tag) {
  return /^v\d+\.\d+\.\d+$/.test(tag);
}

/**
 * Le ragioni per cui le corse di CI di `sha` non bastano; vuoto se una basta.
 * `runs` sono le corse del workflow, `jobsOf(run)` i job di una corsa.
 */
export function ciProblems(sha, runs, jobsOf) {
  const candidates = runs.filter(
    (run) => run.head_sha === sha && run.event !== "schedule" && run.status === "completed",
  );
  if (candidates.length === 0) {
    // Su `main` gira una corsa alla volta: un commit superato da uno più nuovo
    // nell'attesa non ha la sua.
    return [
      `nessuna corsa completata di ${CI_WORKFLOW} per ${sha}: va lanciata su quel commit ` +
        "(docs/development/versioning-and-releases.md), poi si rilancia questo workflow",
    ];
  }
  const problems = [];
  for (const run of candidates) {
    const missing = missingJobs(run, jobsOf(run));
    if (run.conclusion === "success" && missing.length === 0) return [];
    problems.push(
      `corsa ${run.id} (${run.event}): esito ${run.conclusion}` +
        (missing.length ? `, job non verdi: ${missing.join(", ")}` : ""),
    );
  }
  return problems;
}

function missingJobs(run, jobs) {
  return REQUIRED_JOBS.filter(
    (required) =>
      !jobs.some((job) => job.name.startsWith(required) && job.conclusion === "success"),
  );
}

/** Le variabili di firma che mancano per `tag`; vuoto se il canale non ne chiede. */
export function signingProblems(tag, env) {
  if (!isStable(tag)) return [];
  return Object.entries(SIGNING).flatMap(([platform, names]) =>
    names.filter((name) => !env[name]).map((name) => `${platform}: manca ${name}`),
  );
}

async function api(path) {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

async function checkCi(sha) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !/^[0-9a-f]{40}$/.test(sha ?? "")) {
    console.error("uso: GITHUB_REPOSITORY=owner/repo check-release-gate.mjs ci <sha di 40 cifre>");
    process.exit(2);
  }
  const { workflow_runs: runs } = await api(
    `/repos/${repo}/actions/workflows/${CI_WORKFLOW}/runs?head_sha=${sha}&per_page=100`,
  );
  const jobs = new Map();
  for (const run of runs) {
    if (run.head_sha !== sha || run.status !== "completed") continue;
    const { jobs: list } = await api(`/repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
    jobs.set(run.id, list);
  }
  return ciProblems(sha, runs, (run) => jobs.get(run.id) ?? []);
}

/**
 * I job richiesti che `ci.yml` non nomina più: un job rinominato o diviso
 * senza aggiornare `REQUIRED_JOBS` fermerebbe ogni rilascio. Un nome
 * richiesto è l'inizio del nome di un job, o un nome di matrice come «la
 * WebView vera (WebKitGTK, R1)»: il modello del job, con ogni
 * `${{ matrix.… }}` al posto di un valore che `ci.yml` scrive. I nomi di
 * `TEST` li confronta l'autoprova di `baseline-dal-runner.mjs`.
 */
export function requiredMissingFrom(ci, required = REQUIRED_JOBS) {
  const templates = [...ci.matchAll(/^ {4}name: (.+)$/gm)].map((match) => match[1].trim());
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = (name, template) => {
    if (template.startsWith(name)) return true;
    const parts = template.split(/\$\{\{[^}]*\}\}/);
    if (parts.length === 1) return false;
    const found = name.match(new RegExp(`^${parts.map(escape).join("(.+?)")}$`));
    return Boolean(found) && found.slice(1).every((value) => ci.includes(value));
  };
  return required.filter((name) => !TEST.includes(name) && !templates.some((template) => matches(name, template)));
}

function requiredInCi() {
  const ci = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "workflows", CI_WORKFLOW), "utf8");
  return requiredMissingFrom(ci);
}

const FINTO_CI = `jobs:
  prova:
    name: prova (WebKitGTK, \${{ matrix.gruppo }})
    strategy:
      matrix:
        include:
          - gruppo: S1–S3
          - gruppo: R1
    steps:
      - name: un passo
  lungo:
    name: lungo nome del job
`;

function selfTest() {
  const sha = "a".repeat(40);
  const green = REQUIRED_JOBS.map((name) => ({ name: `${name} (x)`, conclusion: "success" }));
  const run = (over) => ({ id: 1, head_sha: sha, event: "push", status: "completed", conclusion: "success", ...over });
  const cases = [
    ["una corsa verde e completa basta", ciProblems(sha, [run({})], () => green).length === 0],
    ["senza corse non si rilascia", ciProblems(sha, [], () => green).length === 1],
    ["una corsa di un altro commit non conta", ciProblems(sha, [run({ head_sha: "b".repeat(40) })], () => green).length === 1],
    ["la corsa settimanale non conta", ciProblems(sha, [run({ event: "schedule" })], () => green).length === 1],
    ["una corsa rossa non basta", ciProblems(sha, [run({ conclusion: "failure" })], () => green).length === 1],
    ["un job saltato non è verde", ciProblems(sha, [run({})], () => green.map((job, i) => (i === 0 ? { ...job, conclusion: "skipped" } : job))).length === 1],
    ["un job mancante non è verde", ciProblems(sha, [run({})], () => green.slice(1)).length === 1],
    ["una luce del banco visivo che manca non è verde", ciProblems(sha, [run({})], () => green.filter((job) => !job.name.startsWith(VISIVI.at(-1)))).length === 1],
    ["una parte di Windows che manca non è verde", ciProblems(sha, [run({})], () => green.filter((job) => !job.name.startsWith(TEST.at(-1)))).length === 1],
    ["ogni job richiesto ha il suo nome in ci.yml", requiredInCi().length === 0],
    ["la WebView, LibreOffice e le librerie a runtime sono richiesti", ["la WebView vera (WebKitGTK, S1–S3)", "la WebView vera (WebKitGTK, R1)", "i docx innestati", "le librerie a runtime (ubuntu-latest)", "le librerie a runtime (windows-latest)"].every((name) => REQUIRED_JOBS.some((required) => required.startsWith(name)))],
    ["un nome di matrice vale con un valore scritto in ci.yml", requiredMissingFrom(FINTO_CI, ["prova (WebKitGTK, R1)", "prova (WebKitGTK, S1–S3)", "lungo"]).length === 0],
    ["un valore di matrice che ci.yml non scrive non vale", requiredMissingFrom(FINTO_CI, ["prova (WebKitGTK, R2)"]).length === 1],
    ["il nome di un passo non è il nome di un job", requiredMissingFrom(FINTO_CI, ["un passo"]).length === 1],
    ["una rossa e una verde: basta la verde", ciProblems(sha, [run({ id: 2, conclusion: "failure" }), run({})], () => green).length === 0],
    ["v1.2.3 è stabile", isStable("v1.2.3")],
    ["v1.2.3-rc.1 non è stabile", !isStable("v1.2.3-rc.1")],
    ["lo stabile senza segreti fallisce", signingProblems("v1.2.3", {}).length === 2],
    ["lo stabile con tutti i segreti passa", signingProblems("v1.2.3", Object.fromEntries(Object.values(SIGNING).flat().map((name) => [name, "x"]))).length === 0],
    ["una variabile vuota è un segreto mancante", signingProblems("v1.2.3", { WINDOWS_CERTIFICATE: "" }).length === 2],
    ["una prerelease non chiede firme", signingProblems("v1.2.3-rc.1", {}).length === 0],
  ];
  const failed = cases.filter(([, ok]) => !ok);
  for (const [name] of failed) console.error(`self-test fallito: ${name}`);
  if (failed.length) process.exit(1);
  console.log(`self-test: ${cases.length} casi del cancello di rilascio`);
}

// La riga di comando gira soltanto quando lo script è lanciato, non quando un
// altro modulo lo importa per le sue funzioni.
async function main(command, value) {
  if (command === "--self-test") {
    selfTest();
  } else if (command === "ci") {
    const problems = await checkCi(value);
    if (problems.length) {
      console.error(`il commit ${value} non ha una CI verde e completa:`);
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exit(1);
    }
    console.log(`CI verde e completa per ${value}`);
  } else if (command === "signing") {
    const problems = signingProblems(value ?? "", process.env);
    if (problems.length) {
      console.error(`il tag ${value} è del canale stabile e non ha le firme che promette:`);
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exit(1);
    }
    console.log(isStable(value ?? "") ? `firme del canale stabile presenti per ${value}` : `${value} non è del canale stabile: firme facoltative`);
  } else {
    console.error("uso: check-release-gate.mjs ci <sha> | signing <tag> | --self-test");
    process.exit(2);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main(...process.argv.slice(2, 4));
}
