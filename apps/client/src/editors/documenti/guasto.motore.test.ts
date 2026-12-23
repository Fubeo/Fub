// La battitura ridata dopo un guasto, col motore vero: un documento riaperto
// dai byte di una copia ha le stesse posizioni, quindi i comandi rifatti
// lasciano la stessa carta. Gira solo con `FUB_DOCX_WASM=1`, come
// `sessione.motore.test.ts`; il worker è nello stesso processo e cade a comando.
import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ReadPackage } from "../../host/contract-documents";
import type { DocWorkerPort, DocWorkerReply, DocSelection } from "./engine/protocol";
import { DocEngine } from "./engine/shared";
import { asDocxExports, createDocWorkerCore } from "./engine/worker-core";
import { createDocFontRegistry, type FontFaceLike } from "./fonts/faces";

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di Node.
interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

const META = { v: 1, format: "docx", readonly: null, missing: [], lang: "it-IT", body_only: false, size: 0 } as unknown as ReadPackage["meta"];

let module: WebAssembly.Module;
let read: (name: string) => Uint8Array;

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  read = (name) => new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/${name}`));
  module = await WebAssembly.compile(await loadDocxWasm());
});

function worker(): DocWorkerPort & { fall(): void } {
  const core = createDocWorkerCore({
    instantiate: async () => asDocxExports((await WebAssembly.instantiate(module, {})).exports),
  });
  const replies = new Set<(reply: DocWorkerReply) => void>();
  const errors = new Set<(error: Error) => void>();
  let chain = Promise.resolve();
  return {
    post(envelope) {
      chain = chain.then(async () => {
        const { reply } = await core(envelope);
        for (const handler of [...replies]) handler(reply);
      });
    },
    onMessage(handler) {
      replies.add(handler);
      return () => replies.delete(handler);
    },
    onError(handler) {
      errors.add(handler);
      return () => errors.delete(handler);
    },
    terminate() {},
    fall() { for (const handler of [...errors]) handler(new Error("caduto")); },
  };
}

async function open(name: string) {
  const createFace = (family: string): FontFaceLike => {
    const face: FontFaceLike = { family, load: async () => face };
    return face;
  };
  let last!: ReturnType<typeof worker>;
  const engine = new DocEngine({
    port: () => (last = worker()),
    crashed: () => {},
    now: () => new Date(1_790_000_000_000),
    fonts: { twins: async () => [], registry: createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") }) },
    system: async () => [],
  });
  await engine.open(read(name), META);
  return {
    engine,
    /** Cade, e si riapre dalla copia `kept`. */
    fall: async (kept: { bytes: Uint8Array; copy: number }) => {
      last.fall();
      return engine.reopen(kept.bytes, META, kept.copy);
    },
    /** Le prime pagine, senza i colori: quello di chi ha fatto una revisione dipende dall'ordine in cui il motore li incontra. */
    paper: async () => {
      const pages: unknown[] = [];
      for (let p = 0; p < Math.min(3, engine.pageCount); p += 1) {
        const { list } = await engine.client.display(engine.docId!, p);
        pages.push(JSON.parse(JSON.stringify(list, (key, value: unknown) => (key === "c" ? undefined : value))));
      }
      return pages;
    },
    /** Dei punti del corpo sulle prime pagine: anche nelle celle, negli elenchi, fra le revisioni. */
    spots: async (): Promise<DocSelection[]> => {
      const spots = new Map<string, DocSelection>();
      for (let p = 0; p < Math.min(3, engine.pageCount); p += 1) for (let y = 60; y < 800; y += 37) for (const x of [90, 300]) {
        const pos = await engine.client.hit(engine.docId!, p, x, y);
        if (pos?.story === "body") spots.set(JSON.stringify(pos), { anchor: pos, focus: pos });
      }
      const all = [...spots.values()];
      const step = Math.max(1, Math.floor(all.length / 5));
      return all.filter((_, i) => i % step === 0);
    },
  };
}

type Step = readonly [command: string, params?: unknown];
const BEFORE: readonly Step[] = [["text.insert", { text: "prima" }], ["text.newParagraph"], ["text.insert", { text: "b" }]];
const AFTER: readonly Step[] = [
  ["text.insert", { text: "x" }], ["text.insert", { text: " y" }], ["text.backspace"], ["text.newParagraph"], ["text.insert", { text: "w" }],
  ["text.lineBreak"], ["text.insert", { text: "due parole" }], ["text.deleteWordBack"], ["text.tab"], ["text.insert", { text: "k" }],
  ["text.backspace"], ["text.backspace"], ["text.insert", { text: "ciao " }], ["text.delete"],
];

async function run(engine: DocEngine, from: DocSelection, steps: readonly Step[]): Promise<DocSelection> {
  let selection = from;
  for (const [command, params] of steps) selection = (await engine.cmd(selection, command, params)).outcome.selection;
  return selection;
}

describe("la battitura ridata al motore vero", () => {
  it.each([
    "banco/lettera.docx", "banco/revisioni.docx", "banco/commenti.docx", "docx/stili-elenchi-tabelle.docx",
    "docx/senza-perdite.docx", "docx/revisioni-testo.docx", "docx/libreoffice.docx", "docx/controlli.docx",
  ])("%s: la carta torna quella di prima del guasto", async (name) => {
    const spots = await (await open(name)).spots();
    expect(spots.length).toBeGreaterThan(0);
    for (const spot of spots) {
      const r = await open(name);
      const kept = await run(r.engine, spot, BEFORE).then(async (at) => ({ at, ...(await r.engine.serialize()) }));
      await run(r.engine, kept.at, AFTER);
      const paper = await r.paper();
      expect(await r.fall(kept)).toEqual({ changed: true, whole: true });
      expect(await r.paper()).toEqual(paper);
      r.engine.dispose();
    }
  }, 120_000);

  it("la prima battitura, prima di ogni clic, torna dov'era", async () => {
    const r = await open("banco/lettera.docx");
    const kept = { bytes: read("banco/lettera.docx"), copy: r.engine.copy };
    const first = (await r.engine.cmd(null, "text.insert", { text: "a" })).outcome.selection;
    await run(r.engine, first, [["text.insert", { text: "b" }]]);
    const paper = await r.paper();
    expect(await r.fall(kept)).toEqual({ changed: true, whole: true });
    expect(await r.paper()).toEqual(paper);
  });

  it("con le revisioni accese le aggiunte ridate hanno lo stesso nome", async () => {
    const r = await open("banco/lettera.docx");
    await r.engine.cmd(null, "file.setAuthor", { name: "Marta Prova" });
    await r.engine.cmd(null, "review.trackChanges", { value: true });
    const start = (await r.engine.cmd(null, "caret.docStart")).outcome.selection;
    const at = await run(r.engine, start, [["text.insert", { text: "a" }]]);
    const kept = await r.engine.serialize();
    await run(r.engine, at, [["text.insert", { text: "bc" }], ["text.delete"]]);
    const changes = (await r.engine.cmd(null, "review.changes")).outcome.result;
    expect(await r.fall(kept)).toEqual({ changed: true, whole: true });
    const again = (await r.engine.cmd(null, "review.changes")).outcome.result;
    expect(JSON.stringify(again)).toContain("Marta Prova");
    expect(again).toEqual(changes);
  });

  it("Annulla dopo la riapertura toglie la battitura ridata e si ferma alla copia", async () => {
    const r = await open("banco/lettera.docx");
    const start = (await r.engine.cmd(null, "caret.docStart")).outcome.selection;
    const at = await run(r.engine, start, [["text.insert", { text: "a" }]]);
    const kept = await r.engine.serialize();
    const paper = await r.paper();
    await run(r.engine, at, [["text.insert", { text: "b" }], ["text.insert", { text: "c" }]]);
    expect(await r.fall(kept)).toEqual({ changed: true, whole: true });
    expect(r.engine.edited).toBe(true);
    await vi.waitFor(async () => {
      await r.engine.cmd(at, "edit.undo").catch(() => {});
      expect(await r.paper()).toEqual(paper);
    });
  });

  it("un grassetto scelto al cursore e non ancora usato non sta nella copia: la lettera dopo non si ridà", async () => {
    const r = await open("banco/lettera.docx");
    const start = (await r.engine.cmd(null, "caret.docStart")).outcome.selection;
    const at = (await r.engine.cmd(start, "format.bold")).outcome.selection;
    const kept = await r.engine.serialize();
    await run(r.engine, at, [["text.insert", { text: "X" }]]);
    expect(await r.fall(kept)).toEqual({ changed: false, whole: false });
  });
});
