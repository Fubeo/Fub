// @vitest-environment happy-dom
// Il giro della parte «input» col motore vero (piano dell'editor Word, T24, «Fatto quando»): nella lettera
// del banco si va con la tastiera a fine del primo paragrafo, si compone «perché» con l'IME, si incolla un
// HTML con un grassetto e un collegamento e poi un'immagine; smontata la superficie, il file salvato si
// riapre e ha tutto. La superficie è quella vera, coi suoi eventi sul campo nascosto; il worker gira nello
// stesso processo, col modulo compilato dal plugin (`build/docx-wasm.mjs`): questo file gira solo con
// `FUB_DOCX_WASM=1`, come `../sessione.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions, type PackageSessionPort } from "../../../state/document-session-package";
import { readDirectory, type ZipEntry } from "../../../ui/zip-parts";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DocumentHandle, DxPartContext } from "../context";
import type { DocObject, DocPos, DocWorkerPort, DocWorkerReply } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { asDocxExports, createDocWorkerCore } from "../engine/worker-core";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { MULTI_CLICK_MS } from "../geometry";
import { mount as mountObjects } from "../objects";
import { mountHeaderFooter } from "../states/header-footer";
import { mountDocumentiSurface } from "../surface";
import { mount as mountInput } from ".";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di Node.
interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

/** Un PNG di un pixel. */
const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

let lettera: Uint8Array;
let module: WebAssembly.Module;

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  lettera = new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/banco/lettera.docx`));
  module = await WebAssembly.compile(await loadDocxWasm());
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/// Un worker nello stesso processo: il cuore vero, le risposte in ordine.
function inProcessWorker(): DocWorkerPort {
  const core = createDocWorkerCore({
    instantiate: async () => asDocxExports((await WebAssembly.instantiate(module, {})).exports),
  });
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
}

function registry() {
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  return createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") });
}

const META = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];

/// Le sessioni sopra un host finto che tiene il file in memoria.
function host() {
  const file = { bytes: lettera, revision: 1, writes: 0 };
  let closed = (): void => {};
  const closing = (): Promise<void> => new Promise((resolve) => (closed = resolve));
  const port: PackageSessionPort = {
    readPackage: async () => ({ meta: META, bytes: file.bytes, revision: String(file.revision) }),
    writePackage: async (header, bytes) => {
      expect(header.base).toBe(String(file.revision));
      file.bytes = new Uint8Array(bytes);
      file.revision += 1;
      file.writes += 1;
      return { revision: String(file.revision) };
    },
    saveDraft: async () => {},
    readDraftPackage: async () => null,
    discardDraft: async () => {},
    documentClosed: async () => closed(),
  };
  const sessions = new PackageSessions<DocEngine>({
    port,
    vault: () => null,
    engine: ({ crashed }) => new DocEngine({
      port: inProcessWorker,
      crashed,
      fonts: { twins: async () => [], registry: registry() },
      system: async () => [],
    }),
  });
  return { sessions, file, closing };
}

/** Un fotogramma dopo il lavoro in corso, come `requestAnimationFrame`. */
const frame = (run: () => void): (() => void) => {
  let live = true;
  queueMicrotask(() => live && run());
  return () => {
    live = false;
  };
};

async function parts(bytes: Uint8Array): Promise<Map<string, ZipEntry>> {
  const entries = await readDirectory(new Blob([new Uint8Array(bytes)]));
  return new Map(entries.map((entry) => [entry.name, entry]));
}

/// Un evento con i campi che il campo nascosto legge: happy-dom non ha `CompositionEvent`, e il suo
/// `ClipboardEvent` non porta dei `files`.
function event<T extends object>(type: string, fields: T): Event & T {
  return Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
}

function clipboard(entries: Record<string, string>, files: File[] = []): { clipboardData: Pick<DataTransfer, "files" | "getData"> } {
  return { clipboardData: { files: files as unknown as FileList, getData: (type: string) => entries[type] ?? "" } };
}

describe("scrivere col motore vero (T24)", () => {
  it("tastiera, IME, incolla di un HTML e di un'immagine: salvati e riaperti, ci sono tutti", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const before = await parts(lettera);
    let doc: DocumentHandle | null = null;
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: id, parent }, {
      sessions,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      frame,
      observeSize: () => () => {},
      parts: [
        { name: "input", mount: mountInput },
        { name: "prova", mount: (ctx) => ((doc = ctx.doc), () => {}) },
      ],
    });
    const root = parent.querySelector<HTMLElement>(".dx")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false), { timeout: 20_000 });
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const sent = vi.spyOn(DocEngine.prototype, "cmd");
    const asked = (command: string): number => sent.mock.calls.filter(([, name]) => name === command).length;
    /** I comandi in coda nel riquadro finiscono in ordine: l'ultimo dice che i primi sono finiti. */
    const settled = async (): Promise<void> => void (await doc!.cmd("review.wordCount"));

    // Mod+Home e Fine: a fine del primo paragrafo, la data su una riga sola.
    ime.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", ctrlKey: true, bubbles: true, cancelable: true }));
    ime.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    // La composizione: l'anteprima si vede mentre si compone, il testo va al motore alla fine.
    ime.dispatchEvent(event("compositionstart", { data: "" }));
    ime.dispatchEvent(event("compositionupdate", { data: "perch" }));
    expect(root.querySelector<HTMLElement>(".dx-pre")?.textContent).toBe("perch");
    ime.dispatchEvent(event("compositionend", { data: " perché" }));
    await settled();
    expect(asked("caret.docStart")).toBe(1);
    expect(asked("caret.end")).toBe(1);
    expect(asked("text.insert")).toBe(1);

    // L'HTML con un grassetto e un collegamento, poi un'immagine sola, senza testo.
    const html = '<b>grassetto</b> <a href="https://example.org">collegamento</a>';
    ime.dispatchEvent(event("paste", clipboard({ "text/plain": "grassetto collegamento", "text/html": html })));
    await settled();
    expect(asked("edit.paste")).toBe(1);
    ime.dispatchEvent(event("paste", clipboard({}, [new File([PIXEL], "pixel.png", { type: "image/png" })])));
    // `FileReader` risponde dopo: l'immagine parte quando ha letto il file.
    await vi.waitFor(() => expect(asked("insert.picture")).toBe(1));
    await settled();

    // Smontata, la superficie salva e la sessione chiude.
    const gone = closing();
    surface.destroy();
    await gone;
    expect(file.writes).toBe(1);
    expect(sessions.has(id)).toBe(false);

    // Riaperta dai byte salvati, con un motore nuovo: la copia di tutto ha il testo e il suo vestito.
    const again = sessions.acquire(id);
    await again.ready;
    const all = await again.engine.cmd(null, "select.all");
    const copied = (await again.engine.cmd(all.outcome.selection, "edit.copy")).outcome.result as { text?: string; html?: string };
    expect(copied.text).toContain("perché");
    expect(copied.html).toContain("perché");
    expect(copied.html).toMatch(/<(b|strong)\b[^>]*>grassetto|font-weight:\s*(bold|700)[^>]*>grassetto/);
    expect(copied.html).toContain("example.org");
    const goneAgain = closing();
    again.release();
    await goneAgain;
    expect(file.writes).toBe(1);

    // Nessuna parte si perde, e c'è l'immagine nuova. Le parti che le modifiche non toccano non sono
    // uguali byte per byte: le rimette com'erano l'innesto dell'host alla scrittura (ADR 0255), che qui
    // l'host finto non fa (vedi `../sessione.motore.test.ts`).
    const after = await parts(file.bytes);
    expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
    expect([...after.keys()].filter((name) => name.startsWith("word/media/") && !before.has(name))).toHaveLength(1);
    expect(after.get("word/media/barche.png")?.crc).toBe(before.get("word/media/barche.png")?.crc);
  }, 60_000);
});

describe("il clic nel testo che si vede, col motore vero", () => {
  it("in una casella e in una nota si scrive lì: anche salvato e riaperto, e Annulla lo toglie", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const parent = document.createElement("div");
    document.body.append(parent);
    let ctx!: DxPartContext;
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: id, parent }, {
      sessions,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      frame,
      observeSize: () => () => {},
      parts: [
        { name: "input", mount: mountInput },
        { name: "states", mount: mountHeaderFooter },
        { name: "objects", mount: (c) => ((ctx = c), mountObjects(c, { notify: vi.fn(), rasterize: async () => "", openEditor: () => Promise.reject(new Error("nessun disegno")) })) },
      ],
    });
    const root = parent.querySelector<HTMLElement>(".dx")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false), { timeout: 20_000 });
    const stage = root.querySelector<HTMLElement>(".dx-stage")!;
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const settled = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) await ctx.doc.cmd("review.wordCount");
      await new Promise((r) => setTimeout(r, 30));
    };
    const fire = (type: string, at: { page: number; x: number; y: number }, init: PointerEventInit = {}): void => {
      const { u, tops } = ctx.pane.view();
      stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: at.x * u, clientY: ((tops[at.page] ?? 0) + at.y) * u, ...init }));
    };
    type Spot = { page: number; x: number; y: number };
    /** Preme e rilascia; con `to` trascina fin lì. */
    const press = async (from: Spot, to: Spot | null = null, init: PointerEventInit = {}): Promise<void> => {
      // Due clic vicini nel tempo sarebbero un doppio clic, che sceglie la parola.
      await new Promise((r) => setTimeout(r, MULTI_CLICK_MS + 100));
      fire("pointerdown", from, init);
      if (to) fire("pointermove", to, { ...init, buttons: 1 });
      fire("pointerup", to ?? from, init);
      await settled();
    };
    const write = async (data: string): Promise<void> => {
      ime.dispatchEvent(event("beforeinput", { inputType: "insertText", data, dataTransfer: null }));
      await settled();
    };
    const key = async (name: string, init: KeyboardEventInit = {}): Promise<void> => {
      ime.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
      await settled();
    };
    /** Dove si vede la lettera a `pos`. */
    const spot = async (pos: DocPos): Promise<Spot> => {
      const { caret } = await ctx.doc.caret({ anchor: pos, focus: pos });
      return { page: caret!.page, x: caret!.x + 0.2, y: caret!.top + caret!.height / 2 };
    };
    const stories = (): unknown[] => [ctx.pane.selection()!.anchor.story, ctx.pane.selection()!.focus.story];
    /** Il testo di tutta la storia di `pos`. */
    const text = async (pos: DocPos): Promise<string> => {
      const all = await ctx.doc.cmd("select.all", undefined, { selection: { anchor: pos, focus: pos } });
      return ((await ctx.doc.cmd("edit.copy", undefined, { selection: all.selection })).result as { text: string }).text;
    };

    let box: DocObject | null = null;
    for (let page = 0; page < ctx.doc.pageCount() && !box; page++) box = (await ctx.doc.objects({ page })).objects.find((o) => o?.textBox) ?? null;
    expect(box).not.toBeNull();
    const { page, x, y, w, h } = box!;
    await press({ page, x: x + 12, y: y + h / 2 });
    const story = ctx.pane.selection()!.focus.story;
    expect(story).not.toBe("body");
    const third: DocPos = { story, path: [0], off: 3 };
    await press(await spot(third));
    expect(ctx.pane.selection()).toEqual({ anchor: third, focus: third });
    const before = await text(third);
    const body: DocPos = { story: "body", path: [0], off: 0 };
    const letter = await text(body);
    await press(await spot(third));
    await write("q");
    expect(await text(third)).toBe(`${before.slice(0, 3)}q${before.slice(3)}`);
    expect(await text(body)).toBe(letter);
    await press(await spot(third));
    await key("z", { ctrlKey: true });
    expect(await text(third)).toBe(before);

    // Trascinando fuori la scelta resta nella casella; dal testo, passando sopra la casella, resta nel testo.
    const inside = await spot(third);
    await press(inside, { page, x: x + w + 40, y: y + h + 30 });
    expect(stories()).toEqual([story, story]);
    expect(ctx.pane.selection()!.anchor).not.toEqual(ctx.pane.selection()!.focus);
    const under = (await ctx.doc.hit(page, x + 5, y + h / 2, false, "body"))!;
    const start = await spot({ ...under, off: 0 });
    await press({ ...start, y: start.y + 60 });
    expect(stories()).toEqual(["body", "body"]);
    await press({ page, x: 80, y: y + h + 60 }, inside);
    expect(stories()).toEqual(["body", "body"]);
    // Maiusc e un clic nella casella, dal testo: il cursore va lì, senza una scelta fra due testi.
    await press(inside, null, { shiftKey: true });
    expect(ctx.pane.selection()).toEqual({ anchor: third, focus: third });

    // Esc sceglie la casella, un altro Esc la lascia nel testo.
    expect(ctx.state.get().selectedObject).toBeNull();
    await key("Escape");
    expect(ctx.state.get().chosen?.kind).toBe("text");
    expect(stories()).toEqual([box!.pos.story, box!.pos.story]);
    await key("Escape");
    expect(ctx.state.get().selectedObject).toBeNull();
    expect(stories()).toEqual([box!.pos.story, box!.pos.story]);

    await press(await spot(third));
    await write("q");
    // La nota: una nuova in cima, scritta e poi ritrovata col clic, anche a destra della sua riga corta.
    const made = await ctx.doc.cmd("references.footnote", undefined, { selection: { anchor: body, focus: body } });
    await write("Breve");
    const note = made.selection.focus;
    await press(await spot(body));
    expect(stories()).toEqual(["body", "body"]);
    const end = await spot({ ...note, off: note.off + 5 });
    await press({ ...end, x: end.x + 150 });
    await write("!");
    expect(await text(note)).toContain("Breve!");

    const gone = closing();
    surface.destroy();
    await gone;
    expect(file.writes).toBeGreaterThan(0);
    const again = sessions.acquire(id);
    await again.ready;
    const found = async (what: string) => (await again.engine.client.find(again.engine.docId!, what, null)).hits.map((one) => one.start.story);
    const typed = `${before.slice(0, 3)}q${before.slice(3, 6)}`;
    expect(await found(typed)).toHaveLength(1);
    expect((await found(typed))[0]).not.toBe("body");
    expect((await found("Breve!"))[0]).not.toBe("body");
    const goneAgain = closing();
    again.release();
    await goneAgain;
  }, 60_000);
});
