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
import type { DocumentHandle } from "../context";
import type { DocWorkerPort, DocWorkerReply } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { asDocxExports, createDocWorkerCore } from "../engine/worker-core";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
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
