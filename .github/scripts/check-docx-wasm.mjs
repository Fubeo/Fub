#!/usr/bin/env node
// Il ponte dei documenti (`crates/fub-docx-wasm`) si compila in un modulo
// WebAssembly che non importa niente (ADR 0255): il worker del client lo
// istanzia con un oggetto d'import vuoto, quindi il motore non ha né disco,
// né rete, né orologio, né numeri casuali, né JavaScript. Una dipendenza che
// porta un import (`getrandom` con `wasm_js`, `js-sys`, `wasm-bindgen`) rompe
// questa promessa senza che nessun test nativo se ne accorga: qui il modulo
// si compila davvero, come lo compilerà il client, e si leggono i suoi import
// e le sue funzioni.
//
// Poi il modulo lavora davvero, istanziato con un oggetto d'import vuoto: un
// carattere, un documento del corpus aperto, la prima pagina, una parola
// scritta, il pacchetto, la chiusura, e un pacchetto ostile che deve dare un
// errore e non una trappola. Un percorso che in WebAssembly chiede numeri
// casuali o va in panico (`panic=abort`) qui si vede; nei test nativi no.
// Il peso compresso con brotli ha un tetto; i tempi e la memoria si stampano.
//
// Uso:
//   node .github/scripts/check-docx-wasm.mjs
//   node .github/scripts/check-docx-wasm.mjs --salva=<cartella>
//   node .github/scripts/check-docx-wasm.mjs --chiave
// Con `--salva` il modulo appena compilato e la sua impronta restano nella
// cartella (dalla radice del repository), prima delle prove: la CI la mette
// nella cache da cui i job dei banchi la leggono (`FUB_PRECOMPILED_WASM`),
// che così non compilano il motore. `--chiave` stampa soltanto la chiave di
// quella cache, senza compilare: la versione di `rustc` e l'impronta dei
// sorgenti del motore.
// Serve `cargo` con il bersaglio `wasm32-unknown-unknown`. La radice è quella
// del repository, da qualsiasi cartella parta. Exit code 1 se il
// modulo non si fa, importa qualcosa, non esporta una funzione del ponte,
// supera il tetto o sbaglia il giro di prova.

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlib } from "node:zlib";
import { buildDocxWasm, docxSourcesDigest, saveDocxWasm } from "../../apps/client/build/docx-wasm.mjs";

/**
 * Il tetto del modulo compresso con brotli (qualità 11): la misura del
 * 17/12/2026 più il 10%. Dice quanto motore porta il worker; si alza solo con
 * il perché nella PR.
 */
export const BROTLI_BUDGET = 6_555_000;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CORPUS = path.join(ROOT, "crates/fub-format-rich/tests/corpus/docx");
const FONT = path.join(ROOT, "vendor/wordcraft/assets/fonts/SourceSans3-Regular.ttf");

/** Le funzioni dell'interfaccia C (`crates/fub-docx-wasm/src/abi.rs`). */
export const EXPORTS = [
  "fub_alloc", "fub_free", "fub_add_font", "fub_open", "fub_cmd", "fub_display", "fub_display_in", "fub_hit", "fub_caret",
  "fub_objects", "fub_set_drawing",
  "fub_proof_text", "fub_proof_rects", "fub_find", "fub_state", "fub_selected_text", "fub_count_words",
  "fub_page_count", "fub_page_size", "fub_serialize", "fub_fonts_needed", "fub_relayout", "fub_face", "fub_media", "fub_close",
  "fub_out_ptr", "fub_out_len",
];

if (process.argv.includes("--chiave")) {
  const rustc = execFileSync("rustc", ["--version"], { encoding: "utf8" }).split(" ")[1];
  console.log(`docx-wasm-${rustc}-${await docxSourcesDigest()}`);
  process.exit(0);
}

// La stessa compilazione del plugin del client (`apps/client/build/docx-wasm.mjs`):
// stesse opzioni, stesso `CARGO_TARGET_DIR`. Il modulo provato qui è quello
// che il worker carica, e le prove col motore vero (`*.motore.test.ts`) che
// girano dopo lo trovano già fatto. Sempre con cargo, anche con
// `FUB_PRECOMPILED_WASM` nell'ambiente: qui si prova la compilazione.
const started0 = performance.now();
let built;
try {
  built = await buildDocxWasm({
    targetDir: process.env.FUB_DOCX_WASM_TARGET_DIR,
    env: { ...process.env, FUB_PRECOMPILED_WASM: "" },
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
console.log(`fub-docx-wasm: compilato da cargo in ${((performance.now() - started0) / 1000).toFixed(0)} s`);
const salva = process.argv.find((arg) => arg.startsWith("--salva="))?.slice("--salva=".length);
if (salva) {
  await saveDocxWasm(built, path.resolve(ROOT, salva));
  console.log(`fub-docx-wasm: il modulo e la sua impronta in ${path.resolve(ROOT, salva)}`);
}

const bytes = built.bytes;
let started = performance.now();
const module = new WebAssembly.Module(bytes);
const compileMs = performance.now() - started;
const imports = WebAssembly.Module.imports(module);
const exported = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
const errors = [];
for (const one of imports) errors.push(`importa ${one.module}.${one.name} (${one.kind}): il ponte non deve importare niente`);
for (const name of EXPORTS) if (!exported.has(name)) errors.push(`non esporta ${name}`);
if (!exported.has("memory")) errors.push("non esporta la sua memoria");
const brotli = brotliCompressSync(bytes, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } }).length;
if (brotli > BROTLI_BUDGET) errors.push(`compresso pesa ${kib(brotli)}, oltre il tetto di ${kib(BROTLI_BUDGET)}`);

const times = errors.length === 0 ? tryOut(module, errors) : null;
console.log(
  `fub-docx-wasm: ${kib(bytes.length)}, ${kib(brotli)} con brotli (tetto ${kib(BROTLI_BUDGET)}), ${imports.length} import, ` +
    `compilato in ${compileMs.toFixed(0)} ms` +
    (times ? `, istanziato in ${times.instantiate} ms, aperto in ${times.open} ms, prima pagina in ${times.display} ms, memoria ${times.memory}` : ""),
);
if (errors.length > 0) {
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}

function kib(n) {
  return `${(n / 1024).toFixed(1)} KiB`;
}

/** Il giro di prova dentro WebAssembly; gli sbagli vanno in `errors`. */
function tryOut(module, errors) {
  const t0 = performance.now();
  let api;
  try {
    api = new WebAssembly.Instance(module, {}).exports;
  } catch (error) {
    errors.push(`non si istanzia senza import: ${String(error)}`);
    return null;
  }
  const instantiate = (performance.now() - t0).toFixed(1);
  const out = () => new Uint8Array(api.memory.buffer, api.fub_out_ptr(), api.fub_out_len()).slice();
  const text = () => new TextDecoder().decode(out());
  /** Scrive `data` in un ingresso del modulo, chiama `call(ptr, len)` e libera. */
  const withInput = (data, call) => {
    const ptr = api.fub_alloc(data.length);
    if (data.length > 0 && ptr === 0) throw new Error(`fub_alloc(${data.length}) nullo`);
    new Uint8Array(api.memory.buffer, ptr, data.length).set(data);
    try {
      return call(ptr, data.length);
    } finally {
      api.fub_free(ptr, data.length);
    }
  };
  const json = (value) => new TextEncoder().encode(JSON.stringify(value));
  const step = (name, check) => {
    try {
      const why = check();
      if (why) errors.push(`${name}: ${why}`);
    } catch (error) {
      errors.push(`${name}: ${error instanceof WebAssembly.RuntimeError ? "trappola" : "errore"} ${String(error)}`);
    }
  };
  const times = { instantiate, open: "-", display: "-", memory: "-" };
  let handle = 0;
  step("un carattere", () => (withInput(readFileSync(FONT), (p, n) => api.fub_add_font(p, n)) === 0 ? null : text()));
  step("aprire un documento del corpus", () => {
    const options = json({ now_ms: 1765800000000, offset_secs: 3600 });
    const started = performance.now();
    handle = withInput(readFileSync(path.join(CORPUS, "senza-perdite.docx")), (p, n) =>
      withInput(options, (op, on) => api.fub_open(p, n, op, on)),
    );
    times.open = (performance.now() - started).toFixed(0);
    return handle !== 0 && JSON.parse(text()).pages >= 1 ? null : text();
  });
  if (handle === 0) return times;
  let faceId = -1;
  step("la prima pagina", () => {
    const started = performance.now();
    if (api.fub_display(handle, 0) !== 0) return text();
    times.display = (performance.now() - started).toFixed(0);
    const page = JSON.parse(text());
    const glyphs = Array.isArray(page.d) ? page.d.find((item) => item.k === "g") : undefined;
    faceId = Number.isInteger(glyphs?.fi) ? glyphs.fi : -1;
    return glyphs ? null : "nessuna lettera nella lista";
  });
  step("i byte di una faccia della pagina", () => {
    if (faceId < 0) return "la voce di lettere non ha `fi`";
    if (api.fub_face(faceId) !== 0) return text();
    const font = out();
    const tag = String.fromCharCode(...font.subarray(0, 4));
    return font.length > 1000 && (tag === "\0\x01\0\0" || tag === "OTTO" || tag === "true") ? null : `non è un carattere: ${tag}`;
  });
  step("una nuova impaginazione", () => {
    if (api.fub_relayout(handle) !== 0) return text();
    const answer = JSON.parse(text());
    return answer.pages >= 1 && answer.revision === "1" && Array.isArray(answer.dirty) ? null : text();
  });
  step("scrivere", () => {
    for (const request of [{ id: "caret.docStart" }, { id: "text.insert", params: { text: "Ciao Fub " } }]) {
      if (withInput(json(request), (p, n) => api.fub_cmd(handle, p, n)) !== 0) return text();
    }
    return null;
  });
  step("il pacchetto", () => {
    if (api.fub_serialize(handle) !== 0) return text();
    const zip = out();
    return zip[0] === 0x50 && zip[1] === 0x4b ? null : "non comincia come uno zip";
  });
  times.memory = `${(api.memory.buffer.byteLength / 1048576).toFixed(0)} MiB`;
  step("chiudere due volte", () => {
    if (api.fub_close(handle) !== 0) return text();
    return api.fub_close(handle) === -1 && JSON.parse(text()).error?.code === "handle" ? null : `la seconda chiusura dice ${text()}`;
  });
  // Come in `tests/api.rs`: un pacchetto ostile si apre o dà un errore, mai una
  // trappola. In WebAssembly la pila è più corta che in nativo, e un panico
  // con `panic=abort` ucciderebbe il worker: qui si vede.
  for (const name of ["ostile-troncato", "ostile-xml-malformato", "ostile-profondo", "ostile-voci-duplicate", "ostile-dimensione-falsa"]) {
    step(`il pacchetto ${name}`, () => {
      const other = withInput(readFileSync(path.join(CORPUS, `${name}.docx`)), (p, n) => api.fub_open(p, n, 0, 0));
      if (other === 0) return typeof JSON.parse(text()).error?.code === "string" ? null : `errore senza codice: ${text()}`;
      if (api.fub_display(other, 0) !== 0) return text();
      return api.fub_close(other) === 0 ? null : text();
    });
  }
  return times;
}
