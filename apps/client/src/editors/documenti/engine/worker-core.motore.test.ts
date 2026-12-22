// Il cuore del worker col modulo vero del ponte, compilato dal plugin
// (`build/docx-wasm.mjs`) come lo carica il worker. Il motore intero si
// compila in minuti: questo file gira solo con `FUB_DOCX_WASM=1` (nella CI
// nel job degli invarianti, dopo `check-docx-wasm.mjs` che ha già fatto il
// modulo; in `scripts/check.sh` con lo scope del ponte).

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import type { PageDisplay } from "./display";
import type { DocWorkerReply, DocWorkerRequest, DocWorkerResult } from "./protocol";
import { asDocxExports, createDocWorkerCore, type DocWorkerCore } from "./worker-core";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di
/// Node (come in `fonts/twins.test.ts`).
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

/** Un PNG di un pixel, in base64. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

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

async function ask(request: DocWorkerRequest): Promise<DocWorkerReply> {
  return (await core({ kind: "call", id: nextId++, request })).reply;
}

async function ok<T extends DocWorkerResult["type"]>(request: DocWorkerRequest & { readonly type: T }) {
  const reply = await ask(request);
  if (!reply.ok) throw new Error(`${request.type}: ${reply.error.code} ${reply.error.message}`);
  return reply.result as Extract<DocWorkerResult, { readonly type: T }>;
}

/** Il testo di una pagina: le lettere della lista, nell'ordine in cui le dà il ponte. */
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

const CORPUS = "crates/fub-format-rich/tests/corpus/docx";

describe("il cuore del worker col modulo vero", () => {
  it("apre, scrive, dipinge, serializza e riapre lo stesso testo", async () => {
    // Carlito non è fra i caratteri del motore: entra una faccia, e la
    // seconda volta nessuna (le facce che ci sono già si saltano).
    const carlito = read("apps/client/public/fonts/documenti/Carlito-Regular.ttf");
    expect(await ok({ type: "addFont", bytes: carlito })).toEqual({ type: "addFont", faces: 1 });
    expect(await ok({ type: "addFont", bytes: carlito })).toEqual({ type: "addFont", faces: 0 });

    const opened = await ok({
      type: "open",
      bytes: read(`${CORPUS}/senza-perdite.docx`),
      options: { nowMs: 1765800000000, offsetSecs: 3600, lang: "it-IT", author: "Prova" },
    });
    expect(opened.pageCount).toBeGreaterThanOrEqual(1);
    const first = await ok({ type: "display", docId: opened.docId, page: 0 });
    expect(first.revision).toBe(0);
    expect(textOf(first.list).length).toBeGreaterThan(0);

    await ok({ type: "cmd", docId: opened.docId, selection: null, command: "caret.docStart" });
    const typed = await ok({
      type: "cmd",
      docId: opened.docId,
      selection: null,
      command: "text.insert",
      params: { text: "Ciao Fub " },
    });
    expect(typed.revision).toBe(1);
    // La prima pagina, già data, è cambiata: il ponte lo dice.
    expect(typed.dirtyPages).toContain(0);
    expect(typed.selection.focus.story).toBe("body");
    expect(typed.caret?.page).toBe(0);

    const after = await ok({ type: "display", docId: opened.docId, page: 0 });
    expect(after.revision).toBe(1);
    // Le parole scritte stanno all'inizio del corpo, dopo l'intestazione
    // della pagina («Pagina 1»), che il ponte dà per prima.
    expect(textOf(first.list)).not.toContain("Ciao Fub");
    expect(textOf(after.list)).toContain("Ciao Fub Relazione");

    const size = await ok({ type: "pageSize", docId: opened.docId, page: 0 });
    expect(size.widthPt).toBeCloseTo(after.list.w, 1);
    const hit = await ok({ type: "hit", docId: opened.docId, page: 0, x: typed.caret?.x ?? 0, y: (typed.caret?.top ?? 0) + 2 });
    expect(hit.pos?.story).toBe("body");
    // L'intestazione della pagina («Pagina 1»): la sua parte, e il posto di un punto lì dentro.
    expect(size.margins.every((margin) => margin > 0)).toBe(true);
    expect(size.header.story).not.toBeNull();
    const top = await ok({ type: "hit", docId: opened.docId, page: 0, x: size.margins[3] + 1, y: size.header.y[0] + 2, header: true });
    expect(top.pos?.story).toEqual({ part: size.header.story });
    expect(after.list.hf).toBeGreaterThan(0);
    const caret = await ok({ type: "caret", docId: opened.docId, selection: null });
    expect(caret.selection).toEqual(typed.selection);
    // Il cursore di un altro riquadro: la sua selezione, stretta al documento.
    const start = { story: "body" as const, path: [0], off: 0 };
    const other = await ok({ type: "caret", docId: opened.docId, selection: { anchor: start, focus: start } });
    expect(other.rects).toEqual([]);
    expect(other.caret?.page).toBe(0);

    // Il correttore: il paragrafo scritto, con la lingua del documento, e il
    // rettangolo di «Fub» (byte 5..8) dove sta nella pagina.
    const proof = await ok({ type: "proofText", docId: opened.docId, page: 0 });
    expect(proof.revision).toBe(1);
    const para = proof.paras.find((p) => p.text.startsWith("Ciao Fub "));
    expect(para).toMatchObject({ lang: "it-IT", list: false, skip: [] });
    const marks = await ok({
      type: "proofRects",
      docId: opened.docId,
      page: 0,
      ranges: [{ path: para?.path ?? [], start: 5, end: 8 }],
    });
    expect(marks.rects).toHaveLength(1);
    expect(marks.rects[0]).toHaveLength(1);
    expect(marks.rects[0]?.[0]?.w).toBeGreaterThan(5);

    // Il testo scelto, intero e senza muovere la selezione di chi non chiede.
    const chosen = await ok({ type: "selectedText", docId: opened.docId, selection: { anchor: start, focus: { ...start, off: 8 } } });
    expect(chosen).toMatchObject({ text: "Ciao Fub", revision: 1 });
    await ok({ type: "caret", docId: opened.docId, selection: { anchor: start, focus: start } });

    // La ricerca: le maiuscole non contano, e la selezione non si muove.
    const found = await ok({ type: "find", docId: opened.docId, text: "FUB", from: null });
    expect(found.hits[0]).toMatchObject({ start: { story: "body", off: 5 }, end: { off: 8 } });
    expect(found.hits[0]?.rects[0]).toMatchObject({ page: 0 });
    expect(found).toMatchObject({ next: 0, revision: 1, total: found.hits.length });
    expect((await ok({ type: "caret", docId: opened.docId, selection: null })).selection).toEqual({ anchor: start, focus: start });

    const saved = await ok({ type: "serialize", docId: opened.docId });
    expect([saved.bytes[0], saved.bytes[1]]).toEqual([0x50, 0x4b]);
    expect(saved.elapsedMs).toBeGreaterThanOrEqual(0);

    // Il pacchetto riaperto dal modulo dà lo stesso testo.
    const again = await ok({ type: "open", bytes: saved.bytes, options: {} });
    const reopened = await ok({ type: "display", docId: again.docId, page: 0 });
    expect(textOf(reopened.list)).toBe(textOf(after.list));

    await ok({ type: "close", docId: again.docId });
    await ok({ type: "close", docId: opened.docId });
    const twice = await ask({ type: "close", docId: opened.docId });
    expect(twice.ok ? null : twice.error.code).toBe("handle");
  });

  it("gli oggetti di una pagina: i loro posti, il disegno nuovo e i suoi byte", async () => {
    const opened = await ok({ type: "open", bytes: read(`${CORPUS}/oggetti.docx`), options: {} });
    const { docId } = opened;
    const { objects } = await ok({ type: "objects", docId, ask: { page: 0 } });
    expect(objects.map((o) => o?.kind).sort()).toEqual(["equation", "image", "image", "text"]);
    expect(objects.every((o) => o?.hf === false)).toBe(true);
    const start = { story: "body" as const, path: [0], off: 0 };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"></svg>';
    const placed = await ask({ type: "setDrawing", docId, selection: { anchor: start, focus: start }, drawing: { svg, png: PIXEL, w: 120, h: 60 } });
    expect(placed).toMatchObject({ ok: true, result: { type: "cmd", revision: 1, result: { pos: start } } });
    const made = (await ok({ type: "objects", docId, ask: { pos: [start] } })).objects[0]!;
    expect([made.w, made.h].map(Math.round)).toEqual([120, 60]);
    const { bytes } = await ok({ type: "media", docId, key: made.svg! });
    expect(new TextDecoder().decode(bytes)).toBe(svg);
    const wrong = await ask({ type: "setDrawing", docId, selection: null, drawing: { svg: "ciao", png: PIXEL } });
    expect(wrong.ok ? null : wrong.error.code).toBe("params");
    await ok({ type: "close", docId });
  });

  it("un tratto a mano arriva coi suoi punti, la penna e l'ordine; gli altri oggetti dicono che non lo sono", async () => {
    const { docId } = await ok({ type: "open", bytes: read(`${CORPUS}/oggetti.docx`), options: {} });
    const before = (await ok({ type: "objects", docId, ask: { page: 0 } })).objects;
    expect(before.every((o) => o?.ink === null)).toBe(true);
    const points = [[200, 30], [230, 42], [260, 30]];
    await ok({ type: "cmd", docId, selection: null, command: "draw.stroke", params: { page: 0, points, tool: "pen", color: "2563C9", width: 2 } });
    const { objects } = await ok({ type: "objects", docId, ask: { page: 0 } });
    const strokes = objects.flatMap((o) => (o?.ink ? [o.ink] : []));
    expect(strokes).toHaveLength(1);
    expect(strokes[0]).toMatchObject({ tool: "pen", color: "2563C9", width: 2 });
    expect(strokes[0]!.order).not.toBeNull();
    const [x, y] = strokes[0]!.paths[0]![0]!;
    expect([x, y].map(Math.round)).toEqual([200, 30]);
    await ok({ type: "close", docId });
  });

  it("un comando fuori dall'elenco, una pagina che non c'è e un pacchetto ostile danno errori tipati", async () => {
    const opened = await ok({ type: "open", bytes: read(`${CORPUS}/senza-perdite.docx`), options: {} });
    const unknown = await ask({ type: "cmd", docId: opened.docId, selection: null, command: "file.quit" });
    expect(unknown.ok ? null : unknown.error.code).toBe("command");
    const page = await ask({ type: "display", docId: opened.docId, page: 999 });
    expect(page.ok ? null : page.error.code).toBe("page");
    await ok({ type: "close", docId: opened.docId });

    // Un pacchetto ostile si apre o dà un errore del ponte, mai una trappola.
    for (const name of ["ostile-troncato", "ostile-xml-malformato", "ostile-profondo", "ostile-voci-duplicate"]) {
      const hostile = await ask({ type: "open", bytes: read(`${CORPUS}/${name}.docx`), options: {} });
      if (hostile.ok && hostile.result.type === "open") {
        await ok({ type: "display", docId: hostile.result.docId, page: 0 });
        await ok({ type: "close", docId: hostile.result.docId });
      } else {
        expect(hostile.ok ? null : hostile.error.code, name).toMatch(/^(unreadable|limit|request)$/);
      }
    }
    // Il modulo resta buono: un'apertura dopo riesce.
    const next = await ok({ type: "open", bytes: read(`${CORPUS}/senza-perdite.docx`), options: {} });
    await ok({ type: "close", docId: next.docId });
  });
});
