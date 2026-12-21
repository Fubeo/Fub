// I comandi del vassoio col motore vero (T27): sulla lettera del banco un
// grassetto, una parola scritta con «Registra» acceso e una nota a piè di
// pagina, poi il pacchetto salvato e riaperto dà le stesse pagine, e lo stato
// che il vassoio legge (`fub_state`) dice le stesse cose. Gira solo con
// `FUB_DOCX_WASM=1`, come `engine/worker-core.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import type { PageDisplay } from "../engine/display";
import type { DocSelection, DocWorkerReply, DocWorkerRequest, DocWorkerResult } from "../engine/protocol";
import { asDocxExports, createDocWorkerCore, type DocWorkerCore } from "../engine/worker-core";
import { OBJECT_LEN } from "../objects/choice";
import { DOC_ACTIONS } from "./commands";
import { BAR_COMMANDS, DX_MARGINS, DX_PAPER } from "./spec";

interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

async function nodeModules(): Promise<NodeModules> {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  return { fs, url };
}

let read: (fromRoot: string) => Uint8Array;
let core: DocWorkerCore;
let nextId = 1;

beforeAll(async () => {
  const { fs, url } = await nodeModules();
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  read = (fromRoot) => new Uint8Array(fs.readFileSync(`${root}/${fromRoot}`));
  const module = await WebAssembly.compile(await loadDocxWasm());
  core = createDocWorkerCore({
    instantiate: async () => asDocxExports((await WebAssembly.instantiate(module, {})).exports),
  });
});

async function ok<T extends DocWorkerResult["type"]>(request: DocWorkerRequest & { readonly type: T }) {
  const reply: DocWorkerReply = (await core({ kind: "call", id: nextId++, request })).reply;
  if (!reply.ok) throw new Error(`${request.type}: ${reply.error.code} ${reply.error.message}`);
  return reply.result as Extract<DocWorkerResult, { readonly type: T }>;
}

function textOf(list: PageDisplay): string {
  let text = "";
  const walk = (items: PageDisplay["d"]): void => {
    for (const item of items) {
      if (item.k === "g") for (const [, , cluster] of item.cl) text += cluster;
      else if (item.k === "t" || item.k === "x") walk(item.d);
    }
  };
  walk(list.d);
  return text;
}

async function pages(docId: number, count: number): Promise<string[]> {
  const out: string[] = [];
  for (let page = 0; page < count; page += 1) out.push(textOf((await ok({ type: "display", docId, page })).list));
  return out;
}

const LETTERA = "crates/fub-format-rich/tests/corpus/banco/lettera.docx";

describe("il vassoio col motore vero (T27)", () => {
  it("grassetto, Registra e una nota: salvati e riaperti, le stesse pagine e lo stesso stato", async () => {
    const opened = await ok({ type: "open", bytes: read(LETTERA), options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT", author: "Prova" } });
    const docId = opened.docId;
    const state = async (selection: DocSelection | null) => (await ok({ type: "state", docId, selection, ids: BAR_COMMANDS })).state;
    const cmd = (command: string, selection: DocSelection | null, params?: unknown) =>
      ok({ type: "cmd", docId, selection, command, ...(params === undefined ? {} : { params }) });

    // Ogni comando del vassoio è uno che il ponte conosce: nessuno è spento
    // perché sconosciuto con il cursore nel corpo.
    await cmd("caret.docStart", null);
    const word = (await cmd("select.word", null)).selection;
    const before = await state(word);
    expect(before.selection).toBe(true);
    expect(before.format["bold"]).toBe(false);
    expect(before.track).toBe(false);
    expect(before.disabled).not.toContain(DOC_ACTIONS["markdown.bold"]!.command);

    // Il grassetto della voce «G» sulla parola scelta.
    const bolded = await cmd(DOC_ACTIONS["markdown.bold"]!.command, word);
    expect((await state(bolded.selection)).format["bold"]).toBe(true);

    // «Registra», poi una parola in fondo: resta segnata come aggiunta.
    await cmd("review.trackChanges", bolded.selection);
    const end = (await cmd("caret.docEnd", null)).selection;
    expect((await state(end)).track).toBe(true);
    const typed = await cmd("text.insert", end, { text: " Fub" });

    // La nota a piè di pagina della voce «Nota», col suo testo.
    const note = await cmd("references.footnote", typed.selection, {});
    expect(note.selection.focus.story).not.toBe("body");
    const noted = await cmd("text.insert", note.selection, { text: "Una nota del vassoio" });

    const shown = await pages(docId, noted.pageCount);
    expect(shown.join("\n")).toContain("Una nota del vassoio");
    expect(shown.join("\n")).toContain("Fub");

    const saved = await ok({ type: "serialize", docId });
    const again = await ok({ type: "open", bytes: saved.bytes, options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT", author: "Prova" } });
    expect(again.pageCount).toBe(noted.pageCount);
    expect(await pages(again.docId, again.pageCount)).toEqual(shown);

    const reState = async (selection: DocSelection | null) =>
      (await ok({ type: "state", docId: again.docId, selection, ids: BAR_COMMANDS })).state;
    await ok({ type: "cmd", docId: again.docId, selection: null, command: "caret.docStart" });
    const reWord = (await ok({ type: "cmd", docId: again.docId, selection: null, command: "select.word" })).selection;
    const after = await reState(reWord);
    expect(after.format["bold"]).toBe(true);
    expect(after.track).toBe(true);

    await ok({ type: "close", docId: again.docId });
    await ok({ type: "close", docId });
  });

  it("la carta, le revisioni e la tabella: ogni comando nuovo del vassoio parte e lo stato lo segue", async () => {
    const { docId } = await ok({ type: "open", bytes: read(LETTERA), options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT", author: "Prova" } });
    const state = async (selection: DocSelection | null = null) => (await ok({ type: "state", docId, selection, ids: BAR_COMMANDS })).state;
    const cmd = (command: string, params?: unknown) => ok({ type: "cmd", docId, selection: null, command, ...(params === undefined ? {} : { params }) });

    await cmd("caret.docStart");
    for (const [preset] of DX_MARGINS) {
      await cmd("layout.margins", { preset });
      expect((await state()).page.margins).toBe(preset);
    }
    await cmd("layout.orientation", { value: "landscape" });
    for (const [name] of DX_PAPER) {
      await cmd("layout.size", { name });
      expect((await state()).page).toMatchObject({ paper: name, landscape: true });
    }

    // Da una revisione all'altra: dopo ogni passo il cursore è su una, e Accetta la toglie dal conto.
    const before = (await state()).changes;
    expect(before).toBeGreaterThan(0);
    await cmd("review.nextChange");
    const on = await state();
    expect(on.change).toBe(true);
    expect(on.disabled).not.toContain("review.accept");
    await cmd("review.accept");
    expect((await state()).changes).toBe(before - 1);
    await cmd("review.acceptAll");
    const clean = await state();
    expect([clean.changes, clean.change]).toEqual([0, false]);

    // Una cella: la sezione Tabella compare, e le sue voci partono tutte.
    await cmd("insert.table", { rows: 2, cols: 2 });
    for (const command of BAR_COMMANDS.filter((id) => id.startsWith("table."))) {
      const now = await state();
      expect(now.table, command).toBe(true);
      expect(now.disabled).not.toContain(command);
      await cmd(command);
    }
    expect((await state()).table).toBe(false);
    await ok({ type: "close", docId });
  });

  it("link, immagine col testo attorno ed equazione: i passi del vassoio stanno nel documento", async () => {
    const { docId } = await ok({ type: "open", bytes: read(LETTERA), options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT", author: "Prova" } });
    const state = async (selection: DocSelection | null = null) => (await ok({ type: "state", docId, selection, ids: BAR_COMMANDS })).state;
    const cmd = (command: string, params?: unknown, selection: DocSelection | null = null, join = false) =>
      ok({ type: "cmd", docId, selection, command, ...(params === undefined ? {} : { params }), ...(join ? { join } : {}) });

    // Il link: nasce col suo testo, si cambia e si toglie sul tratto che lo stato dice.
    await cmd("caret.docStart");
    const word = (await cmd("select.word")).selection;
    await cmd("insert.link", { url: "[[Mostra]]" }, word);
    const inside: DocSelection = { anchor: { ...word.anchor, off: word.anchor.off + 1 }, focus: { ...word.anchor, off: word.anchor.off + 1 } };
    const link = (await state(inside)).link!;
    expect(link).toEqual({ url: "[[Mostra]]", start: word.anchor, end: word.focus });
    const whole = { anchor: link.start, focus: link.end };
    await cmd("insert.link", { url: "https://fub.app/" }, whole);
    expect((await state(inside)).link?.url).toBe("https://fub.app/");
    await cmd("insert.removeLink", undefined, whole);
    expect((await state(inside)).link).toBeNull();

    // L'immagine sta subito prima del cursore, e il testo le gira attorno nello stesso passo di Annulla.
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const end = (await cmd("insert.picture", { data: png }, inside)).selection.focus;
    const picture = { anchor: { ...end, off: end.off - OBJECT_LEN }, focus: end };
    await cmd("arrange.wrap", { wrap: "square" }, picture, true);

    // L'equazione nata dal vassoio si rilegge e si cambia.
    const eq = (await cmd("insert.equation", { latex: "a^2", edit: false })).selection;
    await cmd("equation.set", { latex: "x^2 + 1" }, eq);
    expect((await cmd("equation.get")).result).toMatchObject({ latex: expect.stringContaining("x") });
    await ok({ type: "close", docId });
  });
});
