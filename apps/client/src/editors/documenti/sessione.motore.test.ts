// La sessione del pacchetto col motore vero (piano dell'editor Word, T21b): la
// lettera del banco si apre, si scrive, si salva sul file e si riapre dai byte
// salvati. Il worker gira nello stesso processo, col modulo compilato dal
// plugin (`build/docx-wasm.mjs`): questo file gira solo con `FUB_DOCX_WASM=1`,
// come `engine/worker-core.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../host/contract-documents";
import { PackageSessions, type PackageSessionPort } from "../../state/document-session-package";
import { readDirectory, type ZipEntry } from "../../ui/zip-parts";
import type { PageDisplay } from "./engine/display";
import type { DocWorkerPort, DocWorkerReply } from "./engine/protocol";
import { DocEngine } from "./engine/shared";
import { asDocxExports, createDocWorkerCore } from "./engine/worker-core";
import { createDocFontRegistry, type FontFaceLike } from "./fonts/faces";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di
/// Node (come in `engine/worker-core.motore.test.ts`).
interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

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

async function parts(bytes: Uint8Array): Promise<Map<string, ZipEntry>> {
  const entries = await readDirectory(new Blob([new Uint8Array(bytes)]));
  return new Map(entries.map((entry) => [entry.name, entry]));
}

describe("la sessione del pacchetto col motore vero", () => {
  it("scrive «ciao» in fondo al primo paragrafo, salva, e riapre la lettera senza perdere parti", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const lease = sessions.acquire(id);
    await lease.ready;
    const engine = lease.engine;
    const pages = engine.pageCount;
    expect(pages).toBeGreaterThanOrEqual(2);

    // Il primo paragrafo è la data, su una riga sola: la sua fine è la fine
    // della riga.
    await engine.cmd(null, "caret.docStart");
    await engine.cmd(null, "caret.end");
    const typed = await engine.cmd(null, "text.insert", { text: " ciao" });
    expect(typed.changed).toBe(true);
    lease.edited("pane:1");
    expect(sessions.isDirty(id)).toBe(true);

    // Il salvataggio passa dal motore al file sulla base letta.
    expect(await sessions.flush(id)).toBe(false);
    expect(file.writes).toBe(1);
    expect(sessions.isDirty(id)).toBe(false);
    expect(sessions.saveState(id)).toBe("salvato");
    // Restituito l'ultimo prestito, la sessione chiude motore e chiave.
    const gone = closing();
    lease.release();
    await gone;
    expect(sessions.has(id)).toBe(false);

    // Riaperto dai byte salvati, con un motore nuovo.
    const again = sessions.acquire(id);
    await again.ready;
    expect(again.engine.pageCount).toBe(pages);
    const first = await again.engine.client.display(again.engine.docId!, 0);
    expect(textOf(first.list)).toContain("Verona, 20 novembre 2026 ciao");
    const goneAgain = closing();
    again.release();
    await goneAgain;
    expect(file.writes).toBe(1);

    // Nessuna parte del file si perde nel pacchetto che la sessione manda a
    // scrivere. Non è il file byte per byte: il motore riscrive quasi ogni
    // parte XML e aggiunge quelle che Word scrive sempre (la tabella dei
    // caratteri, il tema, gli id dei commenti). Le parti che la modifica non
    // tocca le rimette com'erano l'innesto dell'host alla scrittura
    // (`save_package`, ADR 0255), che qui l'host finto non fa: lo provano
    // `crates/fub-format-rich/tests/{graft,innesto_storie,preservation}.rs`
    // col pacchetto scritto da WordCraft come nel worker.
    const before = await parts(lettera);
    const after = await parts(file.bytes);
    expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
    expect(after.get("word/media/barche.png")?.crc).toBe(before.get("word/media/barche.png")?.crc);
  });

  it("in Lettura una cancellatura e il colore di un'aggiunta spariscono dalla carta, ma restano nel file", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const lease = sessions.acquire(id);
    await lease.ready;
    const { engine } = lease;
    const first = async (): Promise<string> => textOf((await engine.client.display(engine.docId!, 0)).list);
    const viewer = engine.viewer();
    await engine.cmd(null, "review.trackChanges", { value: true });
    await engine.cmd(null, "caret.docStart");
    await engine.cmd(null, "caret.right", { extend: true, unit: "word" });
    const cut = await engine.cmd(null, "text.delete");
    expect(cut.changed).toBe(true);
    const marked = await engine.client.display(engine.docId!, 0);
    expect(textOf(marked.list)).toContain("Verona");

    const relaid = vi.fn();
    engine.onRelaid(relaid);
    viewer.reading(true);
    await vi.waitFor(() => expect(relaid).toHaveBeenCalledTimes(1));
    expect(await first()).not.toContain("Verona");
    // Non è una modifica: niente da salvare in più, e la cancellatura resta da decidere.
    expect((await engine.cmd(null, "review.changes")).changed).toBe(false);
    lease.edited("pane:1");
    await sessions.flush(id);
    const saved = file.bytes;

    viewer.reading(false);
    await vi.waitFor(() => expect(relaid).toHaveBeenCalledTimes(2));
    expect(await first()).toContain("Verona");
    const gone = closing();
    viewer.close();
    lease.release();
    await gone;

    // Riaperto, la parola cancellata c'è ancora, coi suoi segni.
    expect(saved).not.toBe(lettera);
    const again = sessions.acquire(id);
    await again.ready;
    expect(textOf((await again.engine.client.display(again.engine.docId!, 0)).list)).toContain("Verona");
    const goneAgain = closing();
    again.release();
    await goneAgain;
  });
});
