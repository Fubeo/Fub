// Due riquadri sullo stesso documento, col motore vero e il cuore del worker:
// le celle scelte in uno restano sue mentre l'altro lavora, e quando non si
// ritrovano il comando è rifiutato senza toccare niente. Gira solo con
// `FUB_DOCX_WASM=1`, come `worker-core.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DocPos, DocSelection, DocWorkerReply, DocWorkerRequest, DocWorkerResult } from "./protocol";
import { asDocxExports, createDocWorkerCore, type DocWorkerCore } from "./worker-core";

interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

let lettera: Uint8Array;
let core: DocWorkerCore;
let nextId = 1;
let docId: number;
let table: readonly number[];

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  lettera = new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/banco/lettera.docx`));
  const module = await WebAssembly.compile(await loadDocxWasm());
  core = createDocWorkerCore({
    instantiate: async () => asDocxExports((await WebAssembly.instantiate(module, {})).exports),
  });
});

const ask = async (request: DocWorkerRequest): Promise<DocWorkerReply> => (await core({ kind: "call", id: nextId++, request })).reply;

async function ok<T extends DocWorkerResult["type"]>(request: DocWorkerRequest & { readonly type: T }) {
  const reply = await ask(request);
  if (!reply.ok) throw new Error(`${request.type}: ${reply.error.code} ${reply.error.message}`);
  return reply.result as Extract<DocWorkerResult, { readonly type: T }>;
}

const cmd = (selection: DocSelection | null, command: string, params?: unknown) =>
  ok({ type: "cmd", docId, selection, command, ...(params === undefined ? {} : { params }) });

const at = (row: number, col: number, off = 0): DocPos => ({ story: "body", path: [...table.slice(0, -3), row, col, 0], off });
const caret = (row: number, col: number): DocSelection => ({ anchor: at(row, col), focus: at(row, col) });

async function texts(rows = 3): Promise<string> {
  const out: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const line: string[] = [];
    for (let col = 0; col < 3; col += 1) {
      const selection = { anchor: at(row, col), focus: at(row, col, 9) };
      line.push((await ok({ type: "selectedText", docId, selection })).text ?? "-");
    }
    out.push(line.join(" "));
  }
  return out.join("/");
}

/** Il riquadro A sceglie le prime due celle della prima colonna. */
const choose = async (): Promise<DocSelection> =>
  (await cmd(caret(0, 0), "caret.set", { pos: at(1, 0), extend: true })).selection;

beforeEach(async () => {
  docId = (await ok({ type: "open", bytes: lettera, options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT" } })).docId;
  await cmd(null, "caret.docStart");
  table = (await cmd(null, "insert.table", { rows: 3, cols: 3 })).selection.focus.path;
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) await cmd(caret(row, col), "text.insert", { text: `${row}${col}` });
  }
  return async () => {
    await ok({ type: "close", docId });
  };
});

describe("le celle scelte sono del riquadro", () => {
  it("l'altro riquadro scrive: Canc svuota solo le celle scelte", async () => {
    const chosen = await choose();
    expect(chosen).toHaveProperty("cells", expect.any(String));
    await cmd(caret(2, 2), "text.insert", { text: "x" });
    await cmd(chosen, "text.delete");
    expect(await texts()).toBe("- 01 02/- 11 12/20 21 x22");
  });

  it("l'altro aggiunge una riga sopra: il cursore e i comandi le ritrovano più in basso", async () => {
    const chosen = await choose();
    await cmd(caret(0, 2), "table.insertRowAbove");
    const now = await ok({ type: "caret", docId, selection: chosen });
    expect(now.selection.anchor).toEqual(at(1, 0));
    expect(now.rects).toHaveLength(2);
    await cmd(chosen, "text.delete");
    expect(await texts(4)).toBe("- - -/- 01 02/- 11 12/20 21 22");
  });

  it("non si ritrovano: il comando è rifiutato, il cursore resta e si riprende a scrivere", async () => {
    const chosen = await choose();
    await cmd(caret(0, 1), "table.insertRowBelow");
    const before = await texts(4);
    for (const [command, params] of [["text.delete"], ["text.insert", { text: "y" }]] as const) {
      const reply = await ask({ type: "cmd", docId, selection: chosen, command, ...(params ? { params } : {}) });
      expect(reply.ok ? null : reply.error.code).toBe("cells");
    }
    expect(await texts(4)).toBe(before);
    const { selection } = await ok({ type: "caret", docId, selection: chosen });
    expect(selection.focus).toEqual(selection.anchor);
    expect(selection).not.toHaveProperty("cells");
    await cmd(selection, "text.insert", { text: "z" });
    expect(await texts(4)).toBe(before.replace("00", "z00"));
  });
});
