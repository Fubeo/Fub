#!/usr/bin/env node
// I test del client che una PR può cambiare quando non tocca il client.
//
// **Perché.** Una PR di soli crate o di soli documenti rifaceva tutti i test
// del client, 35 minuti di macchina, sugli stessi byte che `main` ha già
// provato. Dicembre 2026: 84 delle ultime 250 PR unite. Alcuni test però
// leggono file fuori da `apps/client/` (il nucleo della lavagna, i modelli dei
// disegni, le fixture dei crate, i documenti), e quelli devono girare se la PR
// tocca i file che leggono. Quali sono si ricava dai sorgenti, seguendo gli
// import: un elenco scritto a mano resterebbe indietro al primo test nuovo.
//
// La regola: ogni file del client ha i suoi posti fuori dal client, cioè i
// percorsi che nomina; un test ha quelli di ogni file a cui arriva. Gira se la
// PR tocca uno dei suoi posti. Chi nomina la radice del repository può leggere
// ovunque, e gira sempre. Nel dubbio un test entra: costa solo tempo.
//
// Se la PR tocca il client, le dipendenze di Cargo, la toolchain, la CI o
// questo script, girano tutti. Su `main` girano sempre tutti: un test che
// leggesse un posto che la regola non vede diventerebbe rosso lì.
//
// Uso:
//   node .github/scripts/test-del-client-toccati.mjs <file con un percorso per riga>
//       stampa `tutti`, `nessuno` o i file di test, separati da uno spazio
//   node .github/scripts/test-del-client-toccati.mjs --posti
//       stampa ogni test che legge fuori dal client, coi suoi posti
//   node .github/scripts/test-del-client-toccati.mjs --self-test
//
// Niente dipendenze npm, come gli altri script di questa cartella.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { sectionName } from "./cargo-lines.mjs";

const CLIENT = "apps/client";

/** Un file cambiato qui può muovere ogni test. */
const TUTTI = /^(apps\/client\/|\.cargo\/|rust-toolchain|Cargo\.(toml|lock)$|\.github\/(workflows\/ci\.yml|scripts\/test-del-client-toccati\.mjs)$)/;

/** I moduli compilati da Rust: il modulo virtuale e il crate da cui nasce. */
const MODULI = new Map([
  ["virtual:fub-canvas-wasm", { crate: "fub-canvas-wasm", altri: [] }],
  ["virtual:fub-docx-wasm", { crate: "fub-docx-wasm", altri: ["vendor/"] }],
]);

/** Le cartelle della radice che un file può nominare senza risalire. */
const RADICI = /["'`/]((?:crates|vendor|esempi|docs|assets|tests\/fixtures|tools|\.github|\.claude)\/[^"'`\s$*?)]*)/g;

const IMPORT = /(?:\bfrom|\bimport|\bimport\(|\bmock\()\s*["']([^"']+)["']/g;
const RISALE = /["'`]((?:\.\.\/)+[^"'`$*]*|(?:\.\.\/)*\.\.)["'`$*]/g;
/** `path.resolve(qui, "..", "..", "docs")`: i pezzi, uno per argomento. */
const A_PEZZI = /(?:["']\.\.["']\s*,\s*)+["'][^"']+["']/g;

const SORGENTE = /\.(?:ts|mts|mjs|js)$/;
const TEST = /\.test\.(?:ts|mjs)$/;

const codice = (testo) =>
  testo
    .split("\n")
    .map((riga) => (/^\s*(?:\/\/|\/?\*)/.test(riga) ? "" : riga))
    .join("\n");

function* sorgenti(cartella) {
  for (const voce of fs.readdirSync(cartella, { withFileTypes: true })) {
    if (["node_modules", "dist", ".output"].includes(voce.name)) continue;
    const intero = path.join(cartella, voce.name);
    if (voce.isDirectory()) yield* sorgenti(intero);
    else if (SORGENTE.test(voce.name)) yield intero;
  }
}

/** I crate del workspace da cui un crate dipende, lui compreso, come posti. */
function crateSotto(radice, nome, visti = new Set()) {
  const manifesto = path.join(radice, "crates", nome, "Cargo.toml");
  if (visti.has(nome) || !fs.existsSync(manifesto)) return visti;
  visti.add(nome);
  let conta = false;
  for (const riga of fs.readFileSync(manifesto, "utf8").split("\n")) {
    const sezione = sectionName(riga);
    // Quelle dei suoi test (`dev-dependencies`) non entrano nel modulo.
    if (sezione !== null) conta = /dependencies/.test(sezione) && !sezione.includes("dev-dependencies");
    const dipendenza = conta && riga.match(/^(fub-[\w-]+)/)?.[1];
    if (dipendenza) crateSotto(radice, dipendenza, visti);
  }
  return visti;
}

/** Per ogni test del client, i posti fuori dal client a cui arriva. */
export function postiDeiTest(radice) {
  const client = path.join(radice, CLIENT);
  const file = new Set(sorgenti(client));
  const relativo = (intero) => path.relative(radice, intero).split(path.sep).join("/");
  const fuori = (posto) => posto !== CLIENT && !posto.startsWith(`${CLIENT}/`);
  const moduli = new Map(
    [...MODULI].map(([id, { crate, altri }]) => [id, [...[...crateSotto(radice, crate)].map((c) => `crates/${c}/`), ...altri]]),
  );

  const nodi = new Map();
  for (const f of file) {
    const testo = codice(fs.readFileSync(f, "utf8"));
    const qui = path.dirname(f);
    const dipendenze = [];
    const posti = new Set();
    const risale = (scritto) => {
      const intero = path.resolve(qui, scritto);
      // Un file del client nominato e non importato (`vite.bench.config.ts`,
      // che il palco dà a Vite): si carica lo stesso, coi suoi posti.
      if (file.has(intero)) dipendenze.push(intero);
      const posto = relativo(intero);
      // Sopra la radice, o la radice stessa: da lì si arriva ovunque.
      if (posto === "" || posto.startsWith("..")) posti.add("");
      else if (fuori(posto)) posti.add(posto);
    };
    for (const [, scritto] of testo.matchAll(IMPORT)) {
      if (moduli.has(scritto)) for (const posto of moduli.get(scritto)) posti.add(posto);
      if (!scritto.startsWith(".")) continue;
      const base = path.resolve(qui, scritto.split("?")[0]);
      const trovato = ["", ".ts", ".mts", ".mjs", ".js", "/index.ts"].map((e) => base + e).find((p) => file.has(p));
      if (trovato) dipendenze.push(trovato);
    }
    for (const [, scritto] of testo.matchAll(RISALE)) risale(scritto.split("?")[0]);
    for (const [pezzi] of testo.matchAll(A_PEZZI)) risale(pezzi.match(/[^"',\s]+/g).join("/"));
    for (const [, posto] of testo.matchAll(RADICI)) {
      // `./tools/…` è anche una cartella del disegno, dentro il client.
      if (posto.startsWith("tools/") && !fs.existsSync(path.join(radice, posto.split("/").slice(0, 2).join("/")))) continue;
      posti.add(posto);
    }
    nodi.set(f, { dipendenze, posti });
  }

  const esito = new Map();
  for (const f of file) {
    if (!TEST.test(f)) continue;
    const visti = new Set([f]);
    const posti = new Set();
    for (const x of visti) {
      for (const posto of nodi.get(x).posti) posti.add(posto);
      for (const y of nodi.get(x).dipendenze) visti.add(y);
    }
    esito.set(path.relative(client, f).split(path.sep).join("/"), posti);
  }
  return esito;
}

/** `tutti`, `nessuno` o i test da rifare, dai file cambiati. */
export function daRifare(radice, cambiati) {
  if (cambiati.some((f) => TUTTI.test(f))) return "tutti";
  const test = [...postiDeiTest(radice)]
    .filter(([, posti]) => [...posti].some((posto) => cambiati.some((f) => f.startsWith(posto))))
    .map(([nome]) => nome)
    .sort();
  return test.length ? test.join(" ") : "nessuno";
}

function autoprova() {
  const radice = fs.mkdtempSync(path.join(os.tmpdir(), "test-del-client-"));
  const metti = (file, testo) => {
    fs.mkdirSync(path.dirname(path.join(radice, file)), { recursive: true });
    fs.writeFileSync(path.join(radice, file), testo);
  };
  const rotti = [];
  const atteso = (cambiati, voluto) => {
    const avuto = daRifare(radice, cambiati);
    if (avuto !== voluto) rotti.push(`${cambiati}: «${avuto}», atteso «${voluto}»`);
  };
  try {
    metti("crates/fub-canvas-wasm/Cargo.toml", "[dependencies]\nfub-nucleo = { workspace = true }\n");
    metti("crates/fub-nucleo/Cargo.toml", "[dependencies]\nserde = 1\n[dev-dependencies]\nfub-prove = 1\n");
    metti("crates/fub-prove/Cargo.toml", "[dependencies]\n");
    metti("apps/client/src/dentro.test.ts", 'import { a } from "./sotto/a";\n// ../../../docs/x.md nei commenti non conta\n');
    metti("apps/client/src/sotto/a.ts", 'import "../b";\n');
    metti("apps/client/src/b.ts", "export const b = 1;\n");
    metti("apps/client/src/nucleo.ts", 'import { l } from "virtual:fub-canvas-wasm";\n');
    metti("apps/client/src/lavagna.test.ts", 'const m = await import("./nucleo");\n');
    metti("apps/client/src/modelli.ts", 'const m = import.meta.glob("../../../crates/fub-x/templates/*.svg");\n');
    metti("apps/client/src/modelli.test.ts", 'export * from "./modelli";\n');
    metti("apps/client/src/pezzi.test.ts", 'const f = path.resolve(qui, "..", "..", "..", "docs", "y.md");\n');
    metti("apps/client/src/radice.test.ts", 'const r = new URL("../../../", import.meta.url);\n');
    metti("apps/client/banco.config.ts", 'leggi(qui("../../crates/fub-y/app.json"));\n');
    metti("apps/client/src/palco.test.ts", 'const c = new URL("../banco.config.ts", import.meta.url);\n');
    metti("apps/client/src/nome.test.ts", 'leggi("docs/z.md");\n');
    atteso(["apps/client/src/b.ts"], "tutti");
    atteso(["crates/fub-x/src/lib.rs", "Cargo.lock"], "tutti");
    atteso(["crates/fub-x/src/lib.rs"], "src/radice.test.ts");
    atteso(["crates/fub-x/templates/a.svg"], "src/modelli.test.ts src/radice.test.ts");
    atteso(["crates/fub-nucleo/src/lib.rs"], "src/lavagna.test.ts src/radice.test.ts");
    atteso(["crates/fub-prove/src/lib.rs"], "src/radice.test.ts");
    atteso(["crates/fub-y/app.json"], "src/palco.test.ts src/radice.test.ts");
    atteso(["docs/y.md"], "src/pezzi.test.ts src/radice.test.ts");
    atteso(["docs/z.md"], "src/nome.test.ts src/pezzi.test.ts src/radice.test.ts");
    fs.rmSync(path.join(radice, "apps/client/src/radice.test.ts"));
    atteso(["crates/fub-x/src/lib.rs"], "nessuno");
  } finally {
    fs.rmSync(radice, { recursive: true, force: true });
  }
  for (const r of rotti) console.error(`autoprova: ${r}`);
  if (!rotti.length) console.log("autoprova: ogni test gira quando cambia un posto che legge");
  return rotti.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [argomento] = process.argv.slice(2);
  const radice = path.resolve(import.meta.dirname, "../..");
  if (argomento === "--self-test") process.exit(autoprova());
  if (argomento === "--posti") {
    for (const [test, posti] of postiDeiTest(radice)) if (posti.size) console.log(`${test}\t${[...posti].map((p) => p || "(radice)").join(" ")}`);
  } else {
    console.log(daRifare(radice, fs.readFileSync(argomento, "utf8").split("\n").filter(Boolean)));
  }
}
