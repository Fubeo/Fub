// Il modulo già compilato (`FUB_PRECOMPILED_WASM`, la CI dei banchi): si legge
// solo se la sua impronta è quella dei sorgenti di adesso, e un'impronta
// diversa è un errore, non un ripiego su un modulo vecchio. Una radice finta
// in una cartella temporanea fa da repository; `cargo` è `false`, così una
// compilazione partita davvero si vede come `cargo-failed`.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { buildRustWasm, PRECOMPILED_ENV, RustWasmBuildError, rustWasmPlugin, savePrecompiled, sourcesDigest } from "./rust-wasm.mjs";

const scratch = await mkdtemp(path.join(tmpdir(), "fub-rust-wasm-"));

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

/** @type {import("./rust-wasm.mjs").RustWasmSpec} */
const SPEC = { name: "prova", crate: "fub-prova", what: "il modulo di prova", sources: ["crates/fub-prova"], eager: false };
const BYTES = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const HASH = createHash("sha256").update(BYTES).digest("hex").slice(0, 16);

let root = "";
let saved = "";

beforeEach(async () => {
  root = await mkdtemp(path.join(scratch, "radice-"));
  saved = path.join(root, "precompilati");
  await mkdir(path.join(root, "crates/fub-prova/src"), { recursive: true });
  await writeFile(path.join(root, "Cargo.toml"), "[workspace]\n");
  await writeFile(path.join(root, "Cargo.lock"), "version = 4\n");
  await writeFile(path.join(root, "crates/fub-prova/Cargo.toml"), "[package]\nname = \"fub-prova\"\n");
  await writeFile(path.join(root, "crates/fub-prova/src/lib.rs"), "pub fn uno() -> u32 { 1 }\n");
  await writeFile(path.join(root, "crates/fub-prova/LEGGIMI.md"), "non è un sorgente\n");
});

/** La compilazione con il modulo già fatto in `saved` e cargo che fallisce sempre. */
const build = () => buildRustWasm(SPEC, { root, cargo: ["false"], env: { ...process.env, [PRECOMPILED_ENV]: saved } });

async function failure(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("doveva fallire");
}

describe("il modulo già compilato", () => {
  it("con l'impronta dei sorgenti di adesso si legge senza cargo", async () => {
    await savePrecompiled(SPEC, { bytes: BYTES, hash: HASH }, saved, root);
    const result = await build();
    expect(result.bytes.equals(BYTES)).toBe(true);
    expect(result.hash).toBe(HASH);
    expect(result.file).toBe(path.join(saved, "fub-prova-wasm.wasm"));
  });

  it("byte diversi da quelli dell'impronta sono un errore", async () => {
    await savePrecompiled(SPEC, { bytes: BYTES, hash: HASH }, saved, root);
    await writeFile(path.join(saved, "fub-prova-wasm.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x02, 0x00, 0x00, 0x00]));
    const error = await failure(build());
    expect(error).toBeInstanceOf(RustWasmBuildError);
    expect(error.kind).toBe("stale-precompiled");
  });

  it("un sorgente cambiato dopo è un errore, non il modulo vecchio", async () => {
    await savePrecompiled(SPEC, { bytes: BYTES, hash: HASH }, saved, root);
    await writeFile(path.join(root, "crates/fub-prova/src/lib.rs"), "pub fn uno() -> u32 { 2 }\n");
    const error = await failure(build());
    expect(error).toBeInstanceOf(RustWasmBuildError);
    expect(error.kind).toBe("stale-precompiled");
    expect(error.message).toContain(PRECOMPILED_ENV);
  });

  it("un file che non è un sorgente non cambia l'impronta; il Cargo.lock sì", async () => {
    const before = await sourcesDigest(SPEC, root);
    await writeFile(path.join(root, "crates/fub-prova/LEGGIMI.md"), "cambiato\n");
    expect(await sourcesDigest(SPEC, root)).toBe(before);
    await writeFile(path.join(root, "Cargo.lock"), "version = 4\n# altro\n");
    expect(await sourcesDigest(SPEC, root)).not.toBe(before);
  });

  it("un carattere incorporato nel modulo cambia l'impronta; un dato delle prove no", async () => {
    const crate = path.join(root, "crates/fub-prova");
    await mkdir(path.join(crate, "assets/fonts"), { recursive: true });
    await mkdir(path.join(crate, "tests/data"), { recursive: true });
    await writeFile(path.join(crate, "assets/fonts/Uno.ttf"), "uno");
    const before = await sourcesDigest(SPEC, root);
    await writeFile(path.join(crate, "tests/data/foto.jpg"), "foto");
    expect(await sourcesDigest(SPEC, root)).toBe(before);
    await writeFile(path.join(crate, "assets/fonts/Uno.ttf"), "due");
    expect(await sourcesDigest(SPEC, root)).not.toBe(before);
  });

  it("con `vite build --watch` ogni giro emette il modulo nel suo bundle", async () => {
    await savePrecompiled(SPEC, { bytes: BYTES, hash: HASH }, saved, root);
    const plugin = rustWasmPlugin(SPEC, { root, cargo: ["false"], env: { ...process.env, [PRECOMPILED_ENV]: saved } });
    plugin.configResolved({ command: "build", base: "/", logger: { info() {} } });
    const round = async (ref) => {
      const watched = [];
      const context = { emitFile: () => ref, addWatchFile: (file) => watched.push(file), error: (message) => { throw new Error(message); } };
      await plugin.buildStart.call(context);
      return { code: await plugin.load.call(context, plugin.resolveId("virtual:fub-prova-wasm")), watched };
    };
    expect((await round("primo")).code).toContain("ROLLUP_FILE_URL_primo");
    const second = await round("secondo");
    expect(second.code).toContain("ROLLUP_FILE_URL_secondo");
    expect(second.watched).toContain(path.join(root, "Cargo.toml"));
  });

  it("senza il modulo di quel nome nella cartella compila cargo, come senza la variabile", async () => {
    await mkdir(saved, { recursive: true });
    const error = await failure(build());
    expect(error).toBeInstanceOf(RustWasmBuildError);
    expect(error.kind).toBe("cargo-failed");
  });
});
