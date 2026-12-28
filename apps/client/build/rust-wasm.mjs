// Un crate Rust come modulo WebAssembly del client, fatto da Vite a ogni build
// (D-2 (a) del piano N3): la shell trova sempre il `.wasm` dei sorgenti di
// adesso, in sviluppo, nei test e nella build, e uno vecchio non può esistere.
// È il passo comune di `canvas-wasm.mjs` (il nucleo della lavagna) e
// `docx-wasm.mjs` (il ponte dei documenti): ognuno dà solo i suoi nomi.
//
// Il plugin dà un modulo virtuale (`virtual:fub-<nome>-wasm`) che esporta
// `load<Nome>Wasm()` (i byte del modulo), `<nome>WasmUrl` (l'indirizzo da cui
// il browser lo scarica, `null` in Vitest) e `<nome>WasmHash`. Ogni volta che
// serve il modulo lancia `cargo rustc -p <crate> --lib --release --target
// wasm32-unknown-unknown --crate-type cdylib` con il suo `CARGO_TARGET_DIR`
// (`target/<nome>-wasm` nella radice del repository): cargo ricompila solo se
// i sorgenti sono cambiati, e con due build insieme la seconda aspetta il
// lucchetto della cartella. Se cargo fallisce non c'è ripiego su un `.wasm`
// di prima: la build si ferma e dice perché.
//
// - `vite build`: un modulo `eager` si compila all'inizio e va sempre fra gli
//   asset (`assets/fub-<nome>-<hash>.wasm`), anche se nessun modulo lo importa
//   ancora; gli altri solo quando qualcuno importa il modulo virtuale.
// - `vite` (sviluppo, banco): compila alla prima richiesta, serve i byte da
//   `/__fub-<nome>-wasm/<hash>.wasm` e osserva i sorgenti: un `.rs` cambiato
//   ricompila e ricarica la pagina.
// - Vitest: compila prima delle prove (un `globalSetup`), poi legge il file
//   dal disco.
//
// Serve `cargo` nel PATH con il bersaglio `wasm32-unknown-unknown`; senza,
// l'errore dice che cosa installare.
//
// Il modulo già compilato: con `FUB_PRECOMPILED_WASM=<cartella>` il passo
// legge `<cartella>/fub-<nome>-wasm.wasm` invece di lanciare cargo, se accanto
// c'è la sua impronta (`fub-<nome>-wasm.json`, scritta da `savePrecompiled`)
// e l'impronta è quella dei sorgenti di adesso. Lo usa la CI dei banchi: il
// motore dei documenti si compila una volta per corsa, nel job che lo prova,
// e gli otto job dei banchi lo leggono dalla sua cache. Un'impronta diversa
// è un errore (`stale-precompiled`), non un ripiego: un modulo vecchio non
// può esistere nemmeno così. Una cartella senza il modulo di quel nome lascia
// compilare cargo, come senza la variabile.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const TARGET = "wasm32-unknown-unknown";

/** La radice del repository: questo file sta in `apps/client/build/`. */
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Le opzioni del profilo, da variabili d'ambiente: niente profilo nuovo nella radice. */
const PROFILE_ENV = {
  CARGO_PROFILE_RELEASE_OPT_LEVEL: "s",
  CARGO_PROFILE_RELEASE_LTO: "true",
  CARGO_PROFILE_RELEASE_PANIC: "abort",
  CARGO_PROFILE_RELEASE_STRIP: "true",
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
};

const INSTALL_HINT = `rustup target add ${TARGET}`;

/** La variabile con la cartella dei moduli già compilati. */
export const PRECOMPILED_ENV = "FUB_PRECOMPILED_WASM";

/** Un errore del passo, con il comando da lanciare quando manca qualcosa. */
export class RustWasmBuildError extends Error {
  /**
   * @param {string} message
   * @param {"cargo-missing" | "target-missing" | "cargo-failed" | "output-missing" | "stale-precompiled"} kind
   */
  constructor(message, kind) {
    super(message);
    this.name = "RustWasmBuildError";
    this.kind = kind;
  }
}

/** Vero se l'errore di cargo è quello di un bersaglio non installato. */
export function isMissingTarget(stderr) {
  return /target may not be installed|can't find crate for `(?:core|std)`/.test(stderr);
}

/** La dimensione del modulo, per la riga che la build stampa. */
export function describeSize(bytes) {
  const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
  return `${kib(bytes.length)}, ${kib(gzipSync(bytes, { level: 9 }).length)} compressi`;
}

/**
 * Che cosa distingue un modulo dall'altro.
 *
 * @typedef {object} RustWasmSpec
 * @property {string} name il nome corto (`canvas`, `docx`): dà il modulo virtuale, la cartella e i nomi esportati
 * @property {string} crate il crate da compilare
 * @property {string} what che cosa è, per i messaggi («il nucleo della lavagna»)
 * @property {readonly string[]} sources le cartelle dei sorgenti, dalla radice: un `.rs` o un `Cargo.toml` cambiato qui lo ricompila
 * @property {boolean} eager se `vite build` lo compila e lo emette anche quando nessuno lo importa
 * @property {Record<string, string>} [env] l'ambiente in più della compilazione
 */

/**
 * Le opzioni di una compilazione.
 *
 * @typedef {object} RustWasmBuildOptions
 * @property {string} [root] la radice del repository
 * @property {string} [targetDir] il `CARGO_TARGET_DIR` (predefinito `<root>/target/<nome>-wasm`)
 * @property {readonly string[]} [cargo] il comando di cargo, con gli argomenti che lo precedono
 * @property {Record<string, string | undefined>} [env] l'ambiente (predefinito `process.env`)
 */

/**
 * Compila il modulo e ne dà i byte.
 *
 * @param {RustWasmSpec} spec
 * @param {RustWasmBuildOptions} [options]
 * @returns {Promise<{ bytes: Buffer, file: string, hash: string }>}
 */
export async function buildRustWasm(spec, options = {}) {
  const label = `fub-${spec.name}-wasm`;
  const root = options.root ?? REPO_ROOT;
  const precompiled = (options.env ?? process.env)[PRECOMPILED_ENV];
  if (precompiled) {
    const found = await readPrecompiled(spec, path.resolve(root, precompiled), root);
    if (found) return found;
  }
  const targetDir = path.resolve(root, options.targetDir ?? `target/${spec.name}-wasm`);
  const [command, ...prefix] = options.cargo ?? ["cargo"];
  const env = { ...(options.env ?? process.env), ...PROFILE_ENV, ...spec.env, CARGO_TARGET_DIR: targetDir };
  const args = ["rustc", "-p", spec.crate, "--lib", "--release", "--locked", "--target", TARGET, "--crate-type", "cdylib"];
  const { code, stderr, spawnError } = await new Promise((resolve) => {
    const child = spawn(command, [...prefix, ...args], { cwd: root, env, stdio: ["ignore", "ignore", "pipe"] });
    let text = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.on("error", (error) => resolve({ code: null, stderr: text, spawnError: error }));
    child.on("close", (status) => resolve({ code: status, stderr: text, spawnError: null }));
  });
  if (spawnError) {
    if (spawnError.code === "ENOENT") {
      throw new RustWasmBuildError(
        `${label}: non trovo \`${command}\`. Il client compila ${spec.what} con Rust: ` +
          `installa Rust (https://rustup.rs), poi il bersaglio con \`${INSTALL_HINT}\`.`,
        "cargo-missing",
      );
    }
    throw new RustWasmBuildError(`${label}: \`${command}\` non parte: ${spawnError.message}`, "cargo-failed");
  }
  if (code !== 0) {
    const tail = stderr.trimEnd().split("\n").slice(-40).join("\n");
    if (isMissingTarget(stderr)) {
      const toolchain = env.RUSTUP_TOOLCHAIN ? ` --toolchain ${env.RUSTUP_TOOLCHAIN}` : "";
      throw new RustWasmBuildError(
        `${label}: manca il bersaglio ${TARGET}, che serve al client per ${spec.what}. ` +
          `Installalo con \`${INSTALL_HINT}${toolchain}\`.\n${tail}`,
        "target-missing",
      );
    }
    throw new RustWasmBuildError(`${label}: cargo è uscito con ${String(code)}.\n${tail}`, "cargo-failed");
  }
  const file = path.join(targetDir, TARGET, "release", `${spec.crate.replaceAll("-", "_")}.wasm`);
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (error) {
    throw new RustWasmBuildError(`${label}: cargo è riuscito ma ${file} non c'è (${String(error)})`, "output-missing");
  }
  return { bytes, file, hash: hashOf(bytes) };
}

/** L'hash corto dei byte del modulo: il nome con cui il browser lo scarica. */
function hashOf(bytes) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

/**
 * L'impronta dei sorgenti e della compilazione di un modulo: lo sha256 del
 * bersaglio, del crate e dell'ambiente della compilazione, poi di ogni
 * sorgente (`sourceFiles`) in ordine di percorso, percorso e byte. Due
 * checkout dello stesso commit danno la stessa; un `.rs`, un `Cargo.toml`,
 * un carattere o una tabella incorporati, il `Cargo.lock` o un'opzione del profilo cambiati no.
 *
 * @param {RustWasmSpec} spec
 * @param {string} [root] la radice del repository
 */
export async function sourcesDigest(spec, root = REPO_ROOT) {
  const digest = createHash("sha256");
  digest.update(JSON.stringify({ target: TARGET, crate: spec.crate, env: { ...PROFILE_ENV, ...spec.env } }));
  const files = (await sourceFiles(spec, root)).map((file) => path.relative(root, file).split(path.sep).join("/")).sort();
  for (const rel of files) {
    const bytes = await readFile(path.join(root, rel));
    digest.update(`\0${rel}\0${bytes.length}\0`);
    digest.update(bytes);
  }
  return digest.digest("hex");
}

/**
 * Scrive in `dir` il modulo appena compilato e la sua impronta, per chi lo
 * legge con `FUB_PRECOMPILED_WASM` (la CI dei banchi).
 *
 * @param {RustWasmSpec} spec
 * @param {{ bytes: Buffer, hash: string }} built ciò che `buildRustWasm` ha dato
 * @param {string} dir la cartella
 * @param {string} [root] la radice del repository
 */
export async function savePrecompiled(spec, built, dir, root = REPO_ROOT) {
  const label = `fub-${spec.name}-wasm`;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `${label}.wasm`), built.bytes);
  const meta = { sources: await sourcesDigest(spec, root), hash: built.hash };
  await writeFile(path.join(dir, `${label}.json`), `${JSON.stringify(meta, null, 2)}\n`);
}

/** Il modulo già compilato in `dir`, o `null` se lì non c'è: vedi `PRECOMPILED_ENV`. */
async function readPrecompiled(spec, dir, root) {
  const label = `fub-${spec.name}-wasm`;
  const stale = (why) =>
    new RustWasmBuildError(`${label}: il modulo già compilato in ${dir} ${why}: rifallo, o togli ${PRECOMPILED_ENV}`, "stale-precompiled");
  let meta;
  try {
    meta = JSON.parse(await readFile(path.join(dir, `${label}.json`), "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw stale(`ha un'impronta illeggibile (${String(error)})`);
  }
  if (meta?.sources !== (await sourcesDigest(spec, root))) throw stale("viene da altri sorgenti");
  const file = path.join(dir, `${label}.wasm`);
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (error) {
    throw stale(`non c'è accanto alla sua impronta (${String(error)})`);
  }
  const hash = hashOf(bytes);
  if (hash !== meta.hash) throw stale("non ha i byte della sua impronta");
  return { bytes, file, hash };
}

/** I dati che un crate può mettere nel modulo (`include_bytes!`, `include_str!`, un `build.rs`): i caratteri, le tabelle. */
const DATA_DIRS = new Set(["src", "assets", "data"]);

/** Le cartelle che non entrano nel modulo: i loro dati servono alle prove. */
const TEST_DIRS = new Set(["tests", "fuzz", "benches"]);

/** Vero se `file` (assoluto) è un sorgente da cui viene il modulo. */
function isSource(spec, root, file) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  if (rel === "Cargo.lock" || rel === "Cargo.toml") return true;
  const dir = spec.sources.find((source) => rel.startsWith(`${source}/`));
  if (dir === undefined) return false;
  if (rel.endsWith(".rs") || rel.endsWith("/Cargo.toml")) return true;
  if (rel.endsWith(".md")) return false;
  const parents = rel.slice(dir.length + 1).split("/").slice(0, -1);
  return parents.some((name) => DATA_DIRS.has(name)) && !parents.some((name) => TEST_DIRS.has(name));
}

/** I sorgenti da cui viene il modulo, come percorsi assoluti. */
async function sourceFiles(spec, root) {
  const files = [path.join(root, "Cargo.toml"), path.join(root, "Cargo.lock")];
  for (const dir of spec.sources) {
    for (const entry of await readdir(path.join(root, dir), { recursive: true, withFileTypes: true })) {
      const file = path.join(entry.parentPath, entry.name);
      if (!entry.isDirectory() && isSource(spec, root, file)) files.push(file);
    }
  }
  return files;
}

/**
 * Il plugin di Vite.
 *
 * @param {RustWasmSpec} spec
 * @param {RustWasmBuildOptions} [options] come `buildRustWasm`
 * @returns {import("vite").Plugin}
 */
export function rustWasmPlugin(spec, options = {}) {
  const label = `fub-${spec.name}-wasm`;
  const virtualId = `virtual:${label}`;
  const resolvedId = `\0${virtualId}`;
  const servePrefix = `__${label}/`;
  const Name = spec.name[0].toUpperCase() + spec.name.slice(1);
  const root = options.root ?? REPO_ROOT;
  let command = "serve";
  let base = "/";
  let logger = console;
  /** @type {Promise<{ bytes: Buffer, file: string, hash: string }> | null} */
  let built = null;
  /** Le modifiche ai sorgenti: una build partita prima di una modifica non vale più. */
  let generation = 0;
  let assetRef = null;
  /** Il server di sviluppo, finché i sorgenti non sono osservati. */
  let unwatched = null;

  /** I byte dei sorgenti di adesso: una build che una modifica ha superato si rifà. */
  const current = () => {
    if (!built) {
      const started = generation;
      const attempt = buildRustWasm(spec, options).then(
        // Una modifica arrivata durante la build l'ha già tolta di mezzo
        // (`built = null`): si rifà sui sorgenti nuovi.
        (result) => (started === generation ? result : current()),
        (error) => {
          if (built === attempt) built = null;
          throw error;
        },
      );
      built = attempt;
    }
    return built;
  };

  /** Il modulo nel bundle, una volta sola. */
  const emit = async (context) => {
    let result;
    try {
      result = await current();
    } catch (error) {
      context.error(error instanceof Error ? error.message : String(error));
    }
    if (assetRef === null) {
      assetRef = context.emitFile({ type: "asset", name: `fub-${spec.name}.wasm`, source: result.bytes });
      // Con `vite build --watch` un sorgente cambiato rifà la build.
      for (const file of await sourceFiles(spec, root)) context.addWatchFile(file);
    }
    return result;
  };

  /** I sorgenti osservati dal server di sviluppo: un cambio ricompila e ricarica. */
  const watch = (server) => {
    if (!server.watcher) return;
    server.watcher.add([...spec.sources.map((dir) => path.join(root, dir)), path.join(root, "Cargo.toml"), path.join(root, "Cargo.lock")]);
    const changed = (file) => {
      if (!isSource(spec, root, file)) return;
      generation++;
      built = null;
      const module = server.moduleGraph.getModuleById(resolvedId);
      if (!module) return;
      server.moduleGraph.invalidateModule(module);
      logger.info(`${label}: sorgente cambiato, ricompilo ${spec.what}`, { timestamp: true });
      server.ws.send({ type: "full-reload" });
    };
    for (const event of ["add", "change", "unlink"]) server.watcher.on(event, changed);
  };

  /** Il caricatore del browser: i byte dall'URL del modulo. */
  const fetchLoader = () =>
    [
      `export async function load${Name}Wasm() {`,
      // Le opzioni delle letture locali del client (`src/editors/core/local-fetch.ts`).
      `  const response = await fetch(${spec.name}WasmUrl, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" });`,
      `  if (!response.ok) throw new Error(\`${label}: \${${spec.name}WasmUrl} risponde \${response.status}\`);`,
      `  return response.arrayBuffer();`,
      `}`,
    ].join("\n");

  return {
    name: label,
    configResolved(config) {
      command = config.command;
      base = config.base;
      logger = config.logger;
    },
    async buildStart() {
      // Con `vite build --watch` ogni giro è un bundle nuovo, che non ha i
      // file emessi da quello prima.
      assetRef = null;
      if (command !== "build" || !spec.eager) return;
      logger.info(`${label}: compilo ${spec.what}…`);
      await emit(this);
    },
    writeBundle() {
      if (command !== "build" || !assetRef || !built) return;
      const name = this.getFileName(assetRef);
      return built.then((result) => logger.info(`${label}: ${name} · ${describeSize(result.bytes)}`));
    },
    watchChange(id) {
      if (isSource(spec, root, id)) {
        generation++;
        built = null;
      }
    },
    resolveId(id) {
      return id === virtualId ? resolvedId : null;
    },
    async load(id) {
      if (id !== resolvedId) return null;
      if (unwatched) {
        watch(unwatched);
        unwatched = null;
      }
      let result;
      if (command === "build") {
        result = await emit(this);
      } else {
        try {
          result = await current();
        } catch (error) {
          this.error(error instanceof Error ? error.message : String(error));
        }
      }
      const hash = `export const ${spec.name}WasmHash = ${JSON.stringify(result.hash)};`;
      if (command === "build") {
        return [hash, `export const ${spec.name}WasmUrl = import.meta.ROLLUP_FILE_URL_${assetRef};`, fetchLoader()].join("\n");
      }
      if (process.env.VITEST) {
        // Vitest gira in Node: il file si legge dal disco, quello appena fatto.
        return [
          hash,
          `export const ${spec.name}WasmUrl = null;`,
          `export async function load${Name}Wasm() {`,
          `  const { readFile } = await import("node:fs/promises");`,
          `  return readFile(${JSON.stringify(result.file)});`,
          `}`,
        ].join("\n");
      }
      return [
        hash,
        `export const ${spec.name}WasmUrl = ${JSON.stringify(`${base}${servePrefix}${result.hash}.wasm`)};`,
        fetchLoader(),
      ].join("\n");
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const prefix = `${base}${servePrefix}`;
        if (!req.url?.startsWith(prefix)) return next();
        current().then(
          (result) => {
            if (req.url !== `${prefix}${result.hash}.wasm`) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader("Content-Type", "application/wasm");
            // L'hash è nel nome, e un nome vecchio risponde 404: il browser
            // non può tenere un modulo di prima.
            res.setHeader("Cache-Control", "no-cache");
            res.end(result.bytes);
          },
          (error) => next(error),
        );
      });
      // Un modulo che nessuno importa ancora non fa osservare i suoi
      // sorgenti (per il motore dei documenti, migliaia di file): si
      // comincia alla prima richiesta del modulo virtuale.
      if (spec.eager) watch(server);
      else unwatched = server;
    },
  };
}
