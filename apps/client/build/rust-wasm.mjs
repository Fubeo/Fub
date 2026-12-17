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

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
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

/** Un errore del passo, con il comando da lanciare quando manca qualcosa. */
export class RustWasmBuildError extends Error {
  /**
   * @param {string} message
   * @param {"cargo-missing" | "target-missing" | "cargo-failed" | "output-missing"} kind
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
  return { bytes, file, hash: createHash("sha256").update(bytes).digest("hex").slice(0, 16) };
}

/** Vero se `file` (assoluto) è un sorgente da cui viene il modulo. */
function isSource(spec, root, file) {
  const rel = path.relative(root, file).split(path.sep).join("/");
  if (rel === "Cargo.lock" || rel === "Cargo.toml") return true;
  if (!rel.endsWith(".rs") && !rel.endsWith("/Cargo.toml")) return false;
  return spec.sources.some((dir) => rel.startsWith(`${dir}/`));
}

/** I sorgenti da cui viene il modulo, come percorsi assoluti. */
async function sourceFiles(spec, root) {
  const files = [path.join(root, "Cargo.toml"), path.join(root, "Cargo.lock")];
  for (const dir of spec.sources) {
    for (const entry of await readdir(path.join(root, dir), { recursive: true })) {
      const file = path.join(root, dir, entry);
      if (isSource(spec, root, file)) files.push(file);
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
    server.watcher.add([...spec.sources.map((dir) => path.join(root, dir)), path.join(root, "Cargo.lock")]);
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
