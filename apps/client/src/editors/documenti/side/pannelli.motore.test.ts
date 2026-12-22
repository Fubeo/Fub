// @vitest-environment happy-dom
// I pannelli laterali col motore vero (Piano 7 T29): le revisioni e i
// commenti dei documenti del banco arrivano nelle schede, accettare e
// rispondere passano dal motore e cambiano ciò che le schede rileggono. Il
// worker gira nello stesso processo, col modulo compilato dal plugin: questo
// file gira solo con `FUB_DOCX_WASM=1`, come `../sessione.motore.test.ts`.

import { loadDocxWasm } from "virtual:fub-docx-wasm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({ settings: vi.fn(), setSetting: vi.fn(), notify: vi.fn() }));
vi.mock("../../../host/query", () => ({ settings: host.settings }));
vi.mock("../../../host/ipc", () => ({ api: { setSetting: host.setSetting } }));
vi.mock("../../../ui/notify", () => ({ notify: host.notify }));

import type { ReadPackage } from "../../../host/contract-documents";
import { resolvedLanguage } from "../../../i18n/strings";
import { officePopNow, officePopOff } from "../../../kit/office-bar/popover";
import { createPartContext, type DxCommandExtra, type DxSought, type DxStateValue, type PartContextDeps } from "../context";
import { DocCommandSkipped } from "../engine/client";
import type { DocSelection, DocWorkerPort, DocWorkerReply } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { asDocxExports, createDocWorkerCore } from "../engine/worker-core";
import type { PageDisplay } from "../engine/display";
import { createDocFontRegistry, type FontFaceLike } from "../fonts/faces";
import { readDirectory } from "../../../ui/zip-parts";
import { forgetDocSigner } from "./author";
import { commentsOf, readChanges, readComments, readInfo } from "./data";
import { DX_SIDE_PANELS, mount } from "./index";

interface NodeModules {
  readonly fs: { readFileSync(path: string): Uint8Array };
  readonly url: { fileURLToPath(url: string): string };
}

const corpus = new Map<string, Uint8Array>();
let module: WebAssembly.Module;

beforeAll(async () => {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  const root = url.fileURLToPath(import.meta.url).replace(/[\\/]apps[\\/]client[\\/]src[\\/].*$/, "");
  for (const name of ["revisioni.docx", "commenti.docx", "lettera.docx"]) {
    corpus.set(name, new Uint8Array(fs.readFileSync(`${root}/crates/fub-format-rich/tests/corpus/banco/${name}`)));
  }
  module = await WebAssembly.compile(await loadDocxWasm());
});

afterEach(() => {
  officePopOff();
  forgetDocSigner();
  document.body.textContent = "";
  vi.clearAllMocks();
});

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

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  broken: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
};

/** Il testo di una pagina: le lettere della lista, nell'ordine del ponte. */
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

/** Il testo di una parte del pacchetto (salvata o compressa con deflate). */
async function partText(bytes: Uint8Array, name: string): Promise<string | null> {
  const entry = (await readDirectory(new Blob([new Uint8Array(bytes)]))).find((item) => item.name === name);
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
  const data = bytes.slice(start, start + entry.compressed);
  if (entry.method === 0) return new TextDecoder().decode(data);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new TextDecoder().decode(await new Response(stream).arrayBuffer());
}

function newEngine(): DocEngine {
  return new DocEngine({ port: inProcessWorker, crashed: () => {}, fonts: { twins: async () => [], registry: registry() }, system: async () => [] });
}

/** La parte «side» sopra il motore vero, come la monta la superficie. */
async function open(name: string) {
  const engine = newEngine();
  await engine.open(corpus.get(name)!, META);
  let selection: DocSelection | null = null;
  const listeners = new Set<(opened: boolean) => void>();
  let edits = 0;
  const tell = (changed: boolean) => {
    if (!changed) return;
    edits++;
    for (const listener of [...listeners]) listener(false);
  };
  const timers: (() => void)[] = [];
  const layer = (tag = "div"): HTMLElement => document.body.appendChild(document.createElement(tag));
  const layers = { content: layer(), marks: layer(), stage: layer(), ime: layer("textarea") } as unknown as PartContextDeps["layers"];
  const deps: PartContextDeps = {
    doc: {
      busy: () => false,
      async cmd(command: string, params?: unknown, extra?: DxCommandExtra) {
        if (extra?.onlyIf && !(await extra.onlyIf)) throw new DocCommandSkipped("prima");
        const chosen = typeof extra?.selection === "function" ? await extra.selection() : extra?.selection;
        if (chosen === null) throw new DocCommandSkipped("spostata");
        const { outcome, changed } = await engine.cmd(chosen ?? selection, command, params);
        tell(changed);
        return outcome;
      },
      caret: async (of?: DocSelection) => engine.client.caret(engine.docId!, of ?? selection),
      async query(command: string, params?: unknown) {
        const { outcome, changed } = await engine.cmd(null, command, params);
        tell(changed);
        return outcome.result;
      },
      subscribe(listener: (opened: boolean) => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as PartContextDeps["doc"],
    file: {} as PartContextDeps["file"],
    pane: {
      selection: () => selection,
      setSelection: (next: DocSelection | null | ((now: DocSelection | null) => DocSelection | null)) => {
        selection = typeof next === "function" ? next(selection) : next;
      },
      seek: async (find: () => Promise<DxSought | null>) => {
        const found = await find();
        if (found) selection = found.selection;
        return found !== null;
      },
      view: () => ({ u: 1, tops: [0, 850, 1700, 2550], widths: [595], heights: [842] }),
      scroller: document.createElement("div"),
      subscribe: () => () => {},
    } as unknown as PartContextDeps["pane"],
    painter: {} as PartContextDeps["painter"],
    layers,
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: INITIAL,
    dev: true,
  };
  const handle = createPartContext(deps);
  expect(handle.mountParts([{ name: "side", mount: (ctx) => mount(ctx, { later: (run) => (timers.push(run), () => {}) }) }])).toEqual([]);
  /** Le risposte del motore arrivano: si aspetta finché la coda si svuota. */
  const settle = async () => {
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      while (timers.length) timers.shift()!();
    }
  };
  // L'apertura: il motore riceve il nome di chi scrive.
  for (const listener of [...listeners]) listener(true);
  await settle();
  const panel = (id: string) => {
    const el = document.createElement("div");
    document.body.append(el);
    handle.offers.panels().find((item) => item.id === id)!.mount(el);
    return el;
  };
  return { engine, handle, panel, settle, edits: () => edits, dispose: () => (handle.close(), engine.dispose()) };
}

describe("i pannelli laterali col motore vero", () => {
  it("le revisioni del banco arrivano nella scheda; accettarne una la toglie dal documento", async () => {
    host.settings.mockResolvedValue([{ spec: { key: "profile.name" }, value: "Carla Rossi" }]);
    const doc = await open("revisioni.docx");
    // Dare il nome al motore non cambia il documento.
    expect(doc.edits()).toBe(0);
    expect(doc.engine.edited).toBe(false);
    const el = doc.panel(DX_SIDE_PANELS.revisions);
    await doc.settle();
    const before = el.querySelectorAll("[data-dx-rev]").length;
    expect(before).toBeGreaterThan(0);
    // Ogni voce ha un autore e un testo.
    for (const item of el.querySelectorAll("[data-dx-rev]")) expect(item.textContent!.trim()).not.toBe("");
    const changes = (await doc.engine.cmd(null, "review.changes")).outcome.result as unknown[];

    el.querySelector<HTMLButtonElement>("[data-dx-acc]")!.click();
    await doc.settle();
    expect(doc.edits()).toBeGreaterThan(0);
    const after = (await doc.engine.cmd(null, "review.changes")).outcome.result as unknown[];
    expect(after.length).toBeLessThan(changes.length);
    expect(el.querySelectorAll("[data-dx-rev]").length).toBeLessThan(before);

    // «Accetta tutte» svuota l'elenco, se ne restano almeno due.
    if (el.querySelector("[data-dx-all]")) {
      el.querySelector<HTMLButtonElement>("[data-dx-all]")!.click();
      await doc.settle();
      const rest = (await doc.engine.cmd(null, "review.changes")).outcome.result as unknown[];
      expect(rest.length === 0 || el.querySelectorAll("[data-dx-rev]").length < before - 1).toBe(true);
    }
    doc.dispose();
  });

  it("i commenti arrivano in fili; una risposta porta il nome del profilo", async () => {
    host.settings.mockResolvedValue([{ spec: { key: "profile.name" }, value: "Carla Rossi" }]);
    const doc = await open("commenti.docx");
    const el = doc.panel(DX_SIDE_PANELS.comments);
    await doc.settle();
    const raw = readComments((await doc.engine.cmd(null, "review.comments")).outcome.result);
    const threads = commentsOf(raw);
    expect(threads.length).toBeGreaterThan(0);
    expect(el.querySelectorAll("[data-dx-cm]")).toHaveLength(threads.length);

    // La citazione e il posto arrivano dal ponte: ogni filo ha la sua bolla.
    expect(threads.map((thread) => thread.quote)).toEqual(["La mostra apre il 21 marzo 2027", "il sabato alle 16", "le schede delle tre opere"]);
    expect([...document.querySelectorAll<HTMLElement>(".dx-bub")].map((bubble) => bubble.dataset.cmOpen)).toEqual(threads.map((thread) => thread.id));

    const first = threads[0]!;
    el.querySelector<HTMLElement>(`[data-dx-cm="${first.id}"]`)!.click();
    await doc.settle();
    const pop = officePopNow()!;
    expect(pop).not.toBeNull();
    pop.querySelector("textarea")!.value = "Visto, grazie";
    pop.querySelector<HTMLButtonElement>('[data-x="re"]')!.click();
    await doc.settle();

    const again = commentsOf(readComments((await doc.engine.cmd(null, "review.comments")).outcome.result));
    const replies = again.find((thread) => thread.id === first.id)!.replies;
    expect(replies[replies.length - 1]).toMatchObject({ author: "Carla Rossi", text: "Visto, grazie" });
    // Il filo aperto si è riscritto con la risposta.
    expect(officePopNow()?.textContent).toContain("Visto, grazie");

    // Risolto dal pannello, il commento lo è nel motore.
    el.querySelector<HTMLButtonElement>(`[data-dx-done="${first.id}"]`)!.click();
    await doc.settle();
    const resolved = readComments((await doc.engine.cmd(null, "review.comments")).outcome.result).find((comment) => String(comment.id) === first.id);
    expect(resolved?.resolved).toBe(true);
    doc.dispose();
  });

  it("il giro: accetta, rifiuta, rispondi e risolvi dai pannelli, poi salva e riapri", async () => {
    host.settings.mockResolvedValue([{ spec: { key: "profile.name" }, value: "Carla Rossi" }]);
    const doc = await open("lettera.docx");
    const revisions = doc.panel(DX_SIDE_PANELS.revisions);
    const comments = doc.panel(DX_SIDE_PANELS.comments);
    await doc.settle();

    // La lettera ha due revisioni nella scheda: l'aggiunta di Biblioteca
    // civica e il cambio «duecento» → «centocinquanta» di Elena Ferri.
    const cards = [...revisions.querySelectorAll<HTMLElement>("[data-dx-rev]")];
    expect(cards).toHaveLength(2);
    expect(cards[0]!.textContent).toContain("con assicurazione chiodo a chiodo a nostro carico");
    expect(cards[1]!.textContent).toContain("centocinquanta");
    cards[0]!.querySelector<HTMLButtonElement>("[data-dx-acc]")!.click();
    await doc.settle();
    const left = [...revisions.querySelectorAll<HTMLElement>("[data-dx-rev]")];
    expect(left).toHaveLength(1);
    left[0]!.querySelector<HTMLButtonElement>("[data-dx-rej]")!.click();
    await doc.settle();
    expect(readChanges((await doc.engine.cmd(null, "review.changes")).outcome.result)).toEqual([]);

    // Una risposta al primo commento, poi risolto.
    const first = commentsOf(readComments((await doc.engine.cmd(null, "review.comments")).outcome.result))[0]!;
    comments.querySelector<HTMLElement>(`[data-dx-cm="${first.id}"]`)!.click();
    await doc.settle();
    const pop = officePopNow()!;
    pop.querySelector("textarea")!.value = "Va bene giovedì";
    pop.querySelector<HTMLButtonElement>('[data-x="re"]')!.click();
    await doc.settle();
    officePopOff();
    comments.querySelector<HTMLButtonElement>(`[data-dx-done="${first.id}"]`)!.click();
    await doc.settle();

    // Serializzato e riaperto con un motore nuovo.
    const { bytes } = await doc.engine.serialize();
    doc.dispose();
    const again = newEngine();
    await again.open(bytes, META);
    expect(readChanges((await again.cmd(null, "review.changes")).outcome.result)).toEqual([]);
    const page = textOf((await again.client.display(again.docId!, 0)).list);
    expect(page).toContain("con assicurazione chiodo a chiodo a nostro carico");
    expect(page).toContain("i duecento lux");
    expect(page).not.toContain("centocinquanta");
    const thread = commentsOf(readComments((await again.cmd(null, "review.comments")).outcome.result)).find((item) => item.text === first.text)!;
    expect(thread.replies[thread.replies.length - 1]).toMatchObject({ author: "Carla Rossi", text: "Va bene giovedì" });
    expect(thread.done).toBe(true);
    // Risolto nel file com'è scritto da Word: `w15:done` in `commentsExtended.xml`.
    expect(await partText(bytes, "word/commentsExtended.xml")).toMatch(/w15:done="1"/);
    // L'immagine, che la modifica non tocca, resta la stessa.
    const before = new Map((await readDirectory(new Blob([new Uint8Array(corpus.get("lettera.docx")!)]))).map((entry) => [entry.name, entry.crc]));
    const after = new Map((await readDirectory(new Blob([new Uint8Array(bytes)]))).map((entry) => [entry.name, entry.crc]));
    expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
    expect(after.get("word/media/barche.png")).toBe(before.get("word/media/barche.png"));
    again.dispose();
  });

  it("un commento nuovo lascia il cursore dopo il testo commentato: le lettere non ci finiscono in mezzo", async () => {
    host.settings.mockResolvedValue([{ spec: { key: "profile.name" }, value: "Carla Rossi" }]);
    const doc = await open("lettera.docx");
    const { pane, doc: own, bus } = doc.handle.context;
    const cmd = async (command: string, params?: unknown) => pane.setSelection((await own.cmd(command, params)).selection);
    const page = async () => textOf((await doc.engine.client.display(doc.engine.docId!, 0)).list);
    const first = (await doc.engine.client.caret(doc.engine.docId!, { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } })).selection;
    pane.setSelection(first);
    await cmd("caret.wordRight", { extend: true });
    const { text: word } = (await own.cmd("edit.copy")).result as { text: string };
    expect(word.length).toBeGreaterThan(3);
    const before = await page();
    expect(before.split(word)).toHaveLength(2);
    bus.emit("comment:new");
    await doc.settle();
    officePopNow()!.querySelector("textarea")!.value = "nota";
    officePopNow()!.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    await doc.settle();
    await cmd("text.insert", { text: "XYZ" });
    expect(await page()).toBe(before.replace(word, `${word}XYZ`));
    // Fuori dal commento, che resta sul testo scelto.
    const made = commentsOf(readComments((await doc.engine.cmd(null, "review.comments")).outcome.result)).find((item) => item.text === "nota")!;
    expect(made.quote).toBe(word);
    doc.dispose();
  });

  it("Proprietà legge i conti del file", async () => {
    host.settings.mockResolvedValue([]);
    const doc = await open("commenti.docx");
    const el = doc.panel(DX_SIDE_PANELS.properties);
    await doc.settle();
    const info = readInfo((await doc.engine.cmd(null, "file.info")).outcome.result)!;
    expect(info.words).toBeGreaterThan(0);
    expect(el.querySelectorAll(".tree-row")).toHaveLength(10);
    expect(el.textContent).toContain(new Intl.NumberFormat(resolvedLanguage()).format(info.words));
    doc.dispose();
  });
});
