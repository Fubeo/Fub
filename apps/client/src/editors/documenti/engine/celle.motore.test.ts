// @vitest-environment happy-dom
// Due riquadri sullo stesso documento, col motore vero e il cuore del worker:
// le celle scelte in uno restano sue mentre l'altro lavora, e quando non si
// ritrovano il comando è rifiutato senza toccare niente. Gira solo con
// `FUB_DOCX_WASM=1`, come `worker-core.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions } from "../../../state/document-session-package";
import { clearHistory, recentNotices } from "../../../ui/notify";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DxPartContext } from "../context";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { mount as mountInput } from "../input";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { dxText } from "../strings";
import { mountDocumentiSurface } from "../surface";
import type { DocPos, DocSelection, DocWorkerPort, DocWorkerReply, DocWorkerRequest, DocWorkerResult } from "./protocol";
import { DocEngine } from "./shared";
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

  it("l'altro riquadro scrive dove il primo ha finito: Annulla toglie solo il suo", async () => {
    const type = async (pane: string, selection: DocSelection, text: string) =>
      (await ok({ type: "cmd", docId, selection, command: "text.insert", params: { text }, pane })).selection;
    const before = await texts();
    await type("b", await type("a", caret(0, 0), "a"), "x");
    expect(await texts()).toBe(`ax${before}`);
    await cmd(null, "edit.undo");
    expect(await texts()).toBe(`a${before}`);
  });
});

describe("due riquadri della superficie", () => {
  /** Il worker nello stesso processo: il cuore vero, le risposte in ordine. */
  const port = (): DocWorkerPort => {
    const handlers = new Set<(reply: DocWorkerReply) => void>();
    let chain = Promise.resolve();
    return {
      post(envelope) {
        chain = chain.then(async () => {
          const { reply } = await core(envelope);
          for (const handler of [...handlers]) handler(reply);
        });
      },
      onMessage(handler) {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
      onError: () => () => {},
      terminate() {},
    };
  };
  const face = (family: string): FontFaceLike => {
    const made: FontFaceLike = { family, load: async () => made };
    return made;
  };
  const meta = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];
  const sessions = () => new PackageSessions<DocEngine>({
    port: {
      readPackage: async () => ({ meta, bytes: lettera, revision: "1" }),
      writePackage: async () => ({ revision: "2" }),
      saveDraft: async () => {},
      readDraftPackage: async () => null,
      discardDraft: async () => {},
      documentClosed: async () => {},
    },
    vault: () => null,
    engine: ({ crashed }) => new DocEngine({
      port,
      crashed,
      fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace: face, fontSet: null, digest: async (bytes) => [...bytes].join(".") }) },
      system: async () => [],
    }),
  });
  const pane = async (paneId: string, on: PackageSessions<DocEngine>) => {
    let ctx!: DxPartContext;
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId, documentId: "Lettera.docx", parent }, {
      sessions: on,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      frame: (run) => {
        let live = true;
        queueMicrotask(() => live && run());
        return () => {
          live = false;
        };
      },
      observeSize: () => () => {},
      parts: [{ name: "input", mount: mountInput }, { name: "prova", mount: (context) => ((ctx = context), () => {}) }],
    });
    const root = parent.querySelector<HTMLElement>(".dx")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false), { timeout: 20_000 });
    const ime = root.querySelector<HTMLElement>(".dx-ime")!;
    const press = (key: string, more: KeyboardEventInit = {}) => ime.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
    return { ctx, press, surface };
  };

  it("l'altro unisce le celle scelte: Canc da fermo non tocca il testo dopo la tabella e lo si dice, Annulla va", async () => {
    const on = sessions();
    const one = await pane("pane:1", on);
    const two = await pane("pane:2", on);
    await one.ctx.doc.cmd("caret.docStart");
    table = (await one.ctx.doc.cmd("insert.table", { rows: 3, cols: 3 })).selection.focus.path;
    const choose = async ({ ctx, press }: typeof one): Promise<void> => {
      await ctx.doc.cmd("caret.set", { pos: at(0, 0) });
      press("ArrowDown", { shiftKey: true });
      await ctx.doc.state([]);
      expect(ctx.pane.selection()?.cells).toBeDefined();
    };
    await choose(one);
    await choose(two);
    await two.ctx.doc.cmd("table.merge");
    await vi.waitFor(() => expect(one.ctx.pane.selection()?.cells).toBeUndefined(), { timeout: 5000 });
    clearHistory();
    const { client, docId: open } = one.ctx.doc.shared as DocEngine;
    const all = async (): Promise<string> => {
      const everything: DocSelection = { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [999], off: 0 } };
      return JSON.stringify(((await client.cmd(open!, everything, "edit.copy")).result as { text: string }).text);
    };
    const before = await all();
    one.press("Delete");
    await one.ctx.doc.state([]);
    expect(await all()).toBe(before);
    expect(recentNotices().map(({ text, times }) => [text, times])).toEqual([[dxText("cellsLost"), 1]]);
    one.press("Delete");
    await one.ctx.doc.state([]);
    expect(await all()).not.toBe(before);
    await one.ctx.doc.undo(-1);
    expect(await all()).toBe(before);
    one.surface.destroy();
    two.surface.destroy();
  }, 30_000);

  it("l'altro scrive più su: il cursore si sposta col suo testo, e ciò che si batte subito va lì", async () => {
    const on = sessions();
    const one = await pane("pane:1", on);
    const two = await pane("pane:2", on);
    const { client, docId: open } = one.ctx.doc.shared as DocEngine;
    const line = async (para: number): Promise<string | null> => {
      const pos = (off: number): DocPos => ({ story: "body", path: [para], off });
      return client.selectedText(open!, { anchor: pos(0), focus: pos(99) });
    };
    await one.ctx.doc.cmd("caret.docStart");
    for (const text of ["Uno", "Due"]) {
      await one.ctx.doc.cmd("text.insert", { text });
      await one.ctx.doc.cmd("text.newParagraph");
    }
    await one.ctx.doc.cmd("caret.set", { pos: { story: "body", path: [1], off: 1 } });
    await two.ctx.doc.cmd("caret.docStart");
    // Senza aspettare che il primo riquadro sappia della modifica.
    await two.ctx.doc.cmd("text.newParagraph");
    await one.ctx.doc.cmd("text.insert", { text: "x" });
    expect([await line(1), await line(2)]).toEqual(["Uno", "Dxue"]);
    // Da fermo: il cursore segue da sé.
    await two.ctx.doc.cmd("text.newParagraph");
    await vi.waitFor(() => expect(one.ctx.pane.selection()?.focus).toEqual({ story: "body", path: [3], off: 2 }), { timeout: 5000 });
    one.press("Delete");
    await one.ctx.doc.state([]);
    expect(await line(3)).toBe("Dxe");
    one.surface.destroy();
    two.surface.destroy();
  }, 30_000);
});
