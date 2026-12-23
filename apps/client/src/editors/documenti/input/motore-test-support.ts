// Il banco delle prove col motore vero (`*.motore.test.ts` di questa cartella): la superficie vera coi suoi
// eventi, il worker nello stesso processo col modulo compilato dal plugin (`build/docx-wasm.mjs`), e un host
// finto che tiene il file in memoria. Quelle prove girano solo con `FUB_DOCX_WASM=1`.
import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { expect, vi } from "vitest";
import type { ReadPackage } from "../../../host/contract-documents";
import { PackageSessions, type PackageSessionPort } from "../../../state/document-session-package";
import { rest } from "../../../test-wait";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DxPartContext } from "../context";
import type { DocObject, DocPos, DocSelection, DocWorkerPort, DocWorkerReply } from "../engine/protocol";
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

/** La lettera del banco. */
export let lettera: Uint8Array;
let module: WebAssembly.Module;

/// Carica il motore e la lettera: prima di tutte le prove del file.
export async function loadBench(): Promise<void> {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  lettera = new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/banco/lettera.docx`));
  module = await WebAssembly.compile(await loadDocxWasm());
}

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
export function host() {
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
export const frame = (run: () => void): (() => void) => {
  let live = true;
  queueMicrotask(() => live && run());
  return () => {
    live = false;
  };
};

/// Un evento con i campi che il campo nascosto legge: happy-dom non ha `CompositionEvent`, e il suo
/// `ClipboardEvent` non porta dei `files`.
export function event<T extends object>(type: string, fields: T): Event & T {
  return Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
}

type Spot = { readonly page: number; readonly x: number; readonly y: number };

/// Un riquadro vero sopra `sessions`, con il testo, l'intestazione e gli oggetti, e i gesti di chi scrive.
export async function desk(sessions: PackageSessions<DocEngine>, id: string, paneId = "pane:1", paintContext: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null = () => createFakeCanvas().ctx) {
  const parent = document.createElement("div");
  document.body.append(parent);
  let ctx!: DxPartContext;
  const surface = mountDocumentiSurface(RICH_PROFILE, { paneId, documentId: id, parent }, {
    sessions,
    paintContext,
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
    await rest(30);
  };
  const fire = (type: string, at: Spot, init: PointerEventInit = {}): void => {
    const { u, tops } = ctx.pane.view();
    stage.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: at.x * u, clientY: ((tops[at.page] ?? 0) + at.y) * u, ...init }));
  };
  // Due clic vicini nel tempo sarebbero un doppio clic, che sceglie la parola.
  const pause = (): Promise<void> => rest(MULTI_CLICK_MS + 100);
  const click = (at: Spot, init: PointerEventInit = {}): void => {
    fire("pointerdown", at, init);
    fire("pointerup", at, init);
  };
  /** Un tasto e una lettera senza aspettare il motore, come chi batte in fretta. */
  const strike = (name: string, init: KeyboardEventInit = {}): void => void ime.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
  const type = (data: string): void => void ime.dispatchEvent(event("beforeinput", { inputType: "insertText", data, dataTransfer: null }));
  return {
    ctx, surface, root, settled, pause, click, strike, type,
    /** Preme e rilascia; con `to` trascina fin lì. */
    press: async (from: Spot, to: Spot | null = null, init: PointerEventInit = {}): Promise<void> => {
      await pause();
      fire("pointerdown", from, init);
      if (to) fire("pointermove", to, { ...init, buttons: 1 });
      fire("pointerup", to ?? from, init);
      await settled();
    },
    twice: async (at: Spot): Promise<void> => {
      await pause();
      click(at);
      click(at);
      await settled();
    },
    write: async (data: string): Promise<void> => {
      type(data);
      await settled();
    },
    key: async (name: string, init: KeyboardEventInit = {}): Promise<void> => {
      strike(name, init);
      await settled();
    },
    /** Dove si vede la lettera a `pos`. */
    spot: async (pos: DocPos): Promise<Spot> => {
      const { caret } = await ctx.doc.caret({ anchor: pos, focus: pos });
      return { page: caret!.page, x: caret!.x + 0.2, y: caret!.top + caret!.height / 2 };
    },
    /** Gli estremi della selezione, senza i nomi che il motore le dà. */
    sel: (): DocSelection => {
      const { anchor, focus } = ctx.pane.selection()!;
      return { anchor, focus };
    },
    stories: (): unknown[] => [ctx.pane.selection()!.anchor.story, ctx.pane.selection()!.focus.story],
    /** Il testo di tutta la storia di `pos`; la selezione del riquadro resta dov'è. */
    text: async (pos: DocPos): Promise<string> => {
      const { client, docId } = ctx.doc.shared as DocEngine;
      const all = await client.cmd(docId!, { anchor: pos, focus: pos }, "select.all");
      return ((await client.cmd(docId!, all.selection, "edit.copy")).result as { text: string }).text;
    },
    /** Gli oggetti di tutte le pagine. */
    objects: async (): Promise<DocObject[]> => {
      const all: DocObject[] = [];
      for (let page = 0; page < ctx.doc.pageCount(); page++) all.push(...(await ctx.doc.objects({ page })).objects.filter((o): o is DocObject => o !== null));
      return all;
    },
  };
}
