// @vitest-environment happy-dom
// Il giro degli oggetti col motore vero (piano dell'editor Word, T26, «Fatto quando»): un .docx con un disegno
// di Fub e un'immagine fuori dalla riga. Il disegno si apre col doppio clic e si cambia, l'immagine si
// trascina col mouse; smontata la superficie, il file salvato si riapre: l'SVG nuovo sta alla stessa ancora e
// misura, l'immagine nel posto nuovo, le altre parti come prima. Il banco è quello di
// `../input/giro.motore.test.ts`: questo file gira solo con `FUB_DOCX_WASM=1`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions, type PackageSessionPort } from "../../../state/document-session-package";
import { readDirectory, type ZipEntry } from "../../../ui/zip-parts";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DxPartContext } from "../context";
import type { DocObject, DocWorkerPort, DocWorkerReply } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { asDocxExports, createDocWorkerCore } from "../engine/worker-core";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { mountDocumentiSurface } from "../surface";
import { mount as mountInput } from "../input";
import { mount as mountObjects } from ".";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di Node.
interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

/** Un PNG di un pixel, in base64: il browser finto non disegna l'SVG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const svgOf = (color: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><rect width="160" height="80" fill="${color}"/></svg>`;

let corpus: Uint8Array;
let module: WebAssembly.Module;

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  corpus = new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/docx/oggetti.docx`));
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
function host(bytes: Uint8Array) {
  const file = { bytes, revision: 1, writes: 0 };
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

/** Il motore vero da solo: per preparare il file di partenza e per rileggere quello salvato. */
async function engineOn(bytes: Uint8Array) {
  const { sessions, file, closing } = host(bytes);
  const lease = sessions.acquire("Prova.docx");
  await lease.ready;
  const { client, docId } = lease.engine;
  const doc = docId!;
  return {
    engine: lease.engine,
    file,
    objects: async (): Promise<DocObject[]> => (await client.objects(doc, { page: 0 })).objects.filter((o): o is DocObject => o !== null),
    text: async (key: string): Promise<string> => new TextDecoder().decode((await client.media(doc, key)) ?? undefined),
    edited: () => lease.edited("prova"),
    async close() {
      const gone = closing();
      lease.release();
      await gone;
    },
  };
}

const drawingOf = (list: readonly DocObject[]): DocObject => list.find((o) => o.svg !== null)!;
const floatingOf = (list: readonly DocObject[]): DocObject => list.find((o) => o.wrap === "square" && o.svg === null)!;

describe("gli oggetti col motore vero (T26)", () => {
  it("un disegno cambiato e un'immagine trascinata: salvati e riaperti, sono lì", async () => {
    // Il file di partenza: il corpus con un disegno di Fub all'inizio.
    const start = { story: "body" as const, path: [0], off: 0 };
    const first = await engineOn(corpus);
    await first.engine.setDrawing({ anchor: start, focus: start }, { svg: svgOf("red"), png: PIXEL, w: 160, h: 80, alt: "Schema" });
    first.edited();
    await first.close();
    const prepared = first.file.bytes;

    const { sessions, file, closing } = host(prepared);
    let ctx!: DxPartContext;
    const editor = { svg: svgOf("red"), text: (): string => editor.svg, focus: vi.fn(), fit: vi.fn() };
    const notify = vi.fn();
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: "Prova.docx", parent }, {
      sessions,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      frame,
      observeSize: () => () => {},
      parts: [
        { name: "input", mount: mountInput },
        { name: "objects", mount: (c) => ((ctx = c), mountObjects(c, { notify, rasterize: async () => PIXEL, openEditor: async () => editor })) },
      ],
    });
    const root = parent.querySelector<HTMLElement>(".dx")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false), { timeout: 20_000 });
    const stage = root.querySelector<HTMLElement>(".dx-stage")!;
    const { u } = ctx.pane.view();
    Object.defineProperty(stage, "clientWidth", { value: 595 * u });
    const fire = (type: string, x: number, y: number, buttons = 0): boolean =>
      stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, clientX: x * u, clientY: y * u }));
    const top = (o: DocObject): number => (ctx.pane.view().tops[o.page] ?? 0) + o.y;
    const read = async (): Promise<DocObject[]> => (await ctx.doc.objects({ page: 0 })).objects.filter((o): o is DocObject => o !== null);
    const click = (at: readonly [number, number]): void => {
      fire("pointerdown", ...at);
      fire("pointerup", ...at);
    };
    /** Il puntatore sopra un oggetto, quando il riquadro sa già che c'è: chiede gli oggetti della pagina una volta sola. */
    const over = async (o: DocObject): Promise<readonly [number, number]> => {
      const at = [o.x + o.w / 2, top(o) + o.h / 2] as const;
      fire("pointermove", ...at);
      await new Promise((resolve) => setTimeout(resolve, 30));
      return at;
    };

    // Il doppio clic apre il disegno, «Fine» (Esc) lo scrive.
    const before = drawingOf(await read());
    const at = await over(before);
    click(at);
    click(at);
    await vi.waitFor(() => expect(editor.focus).toHaveBeenCalledOnce());
    editor.svg = svgOf("blue");
    ctx.layers.ime.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(root.querySelector(".rich-drawing-editor")).toBeNull());

    // L'immagine fuori dalla riga si trascina di 60 × 90 punti.
    const image = floatingOf(await read());
    const from = await over(image);
    click(from);
    await vi.waitFor(() => expect(root.querySelector(".dx-frame")).not.toBeNull());
    fire("pointerdown", ...from);
    fire("pointermove", from[0] + 60, from[1] + 90, 1);
    fire("pointerup", from[0] + 60, from[1] + 90);
    await ctx.doc.cmd("review.wordCount");
    expect(notify).not.toHaveBeenCalled();

    const gone = closing();
    surface.destroy();
    await gone;
    expect(file.writes).toBe(1);

    const again = await engineOn(file.bytes);
    const list = await again.objects();
    const drawing = drawingOf(list);
    expect(await again.text(drawing.svg!)).toBe(svgOf("blue"));
    expect(drawing.pos).toEqual(before.pos);
    expect([drawing.w, drawing.h, drawing.wrap, drawing.alt]).toEqual([before.w, before.h, before.wrap, before.alt]);
    const moved = floatingOf(list);
    expect(moved.x).toBeCloseTo(image.x + 60, 0);
    expect(moved.y).toBeCloseTo(image.y + 90, 0);
    expect([moved.w, moved.h]).toEqual([image.w, image.h]);
    await again.close();

    // Le parti che nessuno ha toccato sono uguali; il documento e il disegno no.
    const [old, now] = [await parts(prepared), await parts(file.bytes)];
    for (const name of ["[Content_Types].xml", "_rels/.rels", "word/styles.xml", "word/settings.xml"]) {
      expect(now.get(name)?.crc, name).toBe(old.get(name)?.crc);
    }
    expect([...now.keys()].filter((name) => name.endsWith(".svg"))).toHaveLength(1);
  }, 60_000);
});
