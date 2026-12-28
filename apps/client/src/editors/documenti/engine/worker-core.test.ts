// Il cuore del worker sopra un modulo finto che parla l'interfaccia C del
// ponte: le regole che col modulo vero non si provocano (una trappola, il
// modulo che non si scarica, una risposta di forma sbagliata). Il giro col
// modulo vero è in `worker-core.motore.test.ts`.

import { describe, expect, it, vi } from "vitest";
import type { DocWorkerReply, DocWorkerRequest } from "./protocol";
import { asDocxExports, createDocWorkerCore, type DocxWasmExports } from "./worker-core";

/** Un oggetto come lo dà il ponte. */
const OBJECT = {
  page: 0, x: 72, y: 60, w: 120, h: 80, deg: 15, flipH: false, flipV: false, pos: { story: "body", path: [2], off: 4 }, wrap: "square", kind: "image",
  movable: true, resizable: true, min: 4, textBox: false, boxes: [[1, 2, 3, 4]], parts: [6], hf: false, svg: "image2.svg", alt: "Una barca",
  ink: { order: 3, tool: "pen", color: "2563C9", width: 1.5, paths: [[[1, 2], [3.5, 4]]] },
};

/** Un ponte finto: ogni funzione scrive la sua uscita in una memoria vera. */
function fakeBridge(answers: Partial<Record<keyof DocxWasmExports, (...args: number[]) => unknown>> = {}) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  let top = 1024;
  let out = { ptr: 0, len: 0 };
  const live = new Map<number, number>();
  const encoder = new TextEncoder();
  const write = (value: unknown): void => {
    const bytes = value instanceof Uint8Array ? value : encoder.encode(JSON.stringify(value));
    new Uint8Array(memory.buffer, 32768, bytes.length).set(bytes);
    out = { ptr: 32768, len: bytes.length };
  };
  /** La risposta di una chiamata: un valore va nell'uscita e dà 0, `{ error }` dà -1. */
  const answer = (name: keyof DocxWasmExports, fallback: unknown) => (...args: number[]) => {
    const value = answers[name] ? answers[name](...args) : fallback;
    if (typeof value === "number") return value;
    write(value);
    return typeof value === "object" && value !== null && "error" in value ? -1 : 0;
  };
  const bridge: DocxWasmExports = {
    memory,
    fub_alloc(len) {
      const ptr = top;
      top += len + 8;
      live.set(ptr, len);
      return ptr;
    },
    fub_free(ptr, len) {
      if (live.get(ptr) !== len) throw new Error(`free of ${ptr} with ${len}`);
      live.delete(ptr);
    },
    fub_add_font: answer("fub_add_font", { faces: 1 }),
    fub_open: (...args) => {
      const value = answers.fub_open ? answers.fub_open(...args) : { handle: 7, pages: 2 };
      write(value);
      return typeof value === "object" && value !== null && "error" in value ? 0 : 7;
    },
    fub_cmd: answer("fub_cmd", {
      result: null,
      pages: 2,
      dirty: [0],
      checked: [[0], [1, 500, 900]],
      sel: { anchor: { story: "body", path: [0], off: 3 }, focus: { story: { part: 2 }, path: [0, 1, 0, 0], off: 4 } },
      caret: { page: 0, x: 80, top: 70, height: 13, width: 1 },
      rects: [[0, 72, 60, 8, 13]],
      revision: "1",
      geometry: "00000000000000a4",
    }),
    fub_objects: answer("fub_objects", { objects: [OBJECT, null], revision: "1" }),
    fub_set_drawing: answer("fub_set_drawing", {
      result: { pos: { story: "body", path: [2], off: 4 } },
      pages: 2,
      dirty: [0],
      sel: { anchor: { story: "body", path: [2], off: 4 }, focus: { story: "body", path: [2], off: 7 } },
      caret: null,
      rects: [],
      revision: "2",
      geometry: "00000000000000a4",
    }),
    fub_display_in: answer("fub_display_in", { w: 595.3, h: 841.9, skip: 0, d: [] }),
    fub_hit: answer("fub_hit", { pos: null }),
    fub_caret: answer("fub_caret", { caret: null, rects: [], sel: { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } } }),
    fub_state: answer("fub_state", STATE),
    fub_selected_text: answer("fub_selected_text", { text: "Perché", revision: "1" }),
    fub_count_words: answer("fub_count_words", { words: 12, revision: "1" }),
    fub_proof_text: answer("fub_proof_text", {
      paras: [{ path: [0], text: "Perché Fubb", lang: "it-IT", list: false, skip: [[0, 6]] }],
      revision: "1",
    }),
    fub_proof_rects: answer("fub_proof_rects", { rects: [[[72, 70, 24, 13]], []], revision: "1" }),
    fub_find: answer("fub_find", {
      hits: [{ start: { story: "body", path: [0], off: 2 }, end: { story: "body", path: [0], off: 4 }, rects: [[0, 72, 70, 12, 13]] }],
      total: 3,
      next: 0,
      revision: "1",
    }),
    fub_page_size: answer("fub_page_size", { w: 595.3, h: 841.9, section: 0, margins: [72, 71, 70, 69], body: [72, 770], header: { story: 4, y: [36, 50] }, footer: { story: null, y: [792, 806] } }),
    fub_serialize: answer("fub_serialize", new Uint8Array([0x50, 0x4b, 3, 4])),
    fub_fonts_needed: answer("fub_fonts_needed", { fonts: [{ font: "Calibri", shown_as: ["Carlito"], metric_compatible: true }] }),
    fub_relayout: answer("fub_relayout", { pages: 3, dirty: [1, 2], revision: "4" }),
    fub_face: answer("fub_face", new Uint8Array([0, 1, 0, 0, 9])),
    fub_media: answer("fub_media", new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
    fub_close: answer("fub_close", new Uint8Array()),
    fub_out_ptr: () => out.ptr,
    fub_out_len: () => out.len,
  };
  return { bridge, live };
}

const STATE = { format: { bold: true }, para: null, undo: false, redo: false, track: false, table: true, cells: { merge: false, up: true, down: false, left: false, right: true, halve: true, split: true }, page: { paper: "A4", landscape: false, margins: "normal", header: { text: "Ditta Rossi" }, footer: null, number: "none", sections: 1 }, changes: 2, change: true, selection: false, selected: null, blank: true, link: { url: "https://fub.app", start: { story: "body", path: [0], off: 2 }, end: { story: "body", path: [0], off: 6 } }, disabled: [], ink: { any: true, hidden: false, auto: true }, revision: "1" };

let nextId = 1;
const call = (request: DocWorkerRequest) => ({ kind: "call" as const, id: nextId++, request });

function failed(reply: DocWorkerReply): { code: string; message: string } {
  if (reply.ok) throw new Error(`expected a failure, got ${reply.result.type}`);
  return reply.error;
}

describe("il cuore del worker", () => {
  it("porta il nome del posto di un riquadro, e da dove un comando è partito", async () => {
    const pos = { story: "body", path: [3], off: 1 };
    const sel = { anchor: pos, focus: pos, place: "9007199254740993" };
    const from = { anchor: pos, focus: pos };
    const answer = { result: null, pages: 1, dirty: [], sel, from, caret: null, rects: [], revision: "1", geometry: "00000000000000a4" };
    const { bridge } = fakeBridge({ fub_cmd: () => answer, fub_caret: () => ({ caret: null, rects: [], sel }) });
    const core = createDocWorkerCore({ instantiate: async () => bridge });
    await core(call({ type: "open", bytes: new Uint8Array([1]), options: {} }));
    const cmd = await core(call({ type: "cmd", docId: 7, selection: null, command: "text.insert", pane: "pane:1" }));
    expect(cmd.reply).toMatchObject({ ok: true, result: { selection: sel, from } });
    const caret = await core(call({ type: "caret", docId: 7, selection: null, pane: "pane:1" }));
    expect(caret.reply).toMatchObject({ ok: true, result: { selection: sel } });
  });

  it("traduce le risposte del ponte nel protocollo e libera ogni ingresso", async () => {
    const { bridge, live } = fakeBridge();
    const core = createDocWorkerCore({ instantiate: async () => bridge, now: (() => { let t = 0; return () => (t += 5); })() });

    const opened = await core(call({ type: "open", bytes: new Uint8Array([1, 2, 3]), options: { nowMs: 1, lang: "it-IT" } }));
    expect(opened.reply).toMatchObject({ ok: true, result: { type: "open", docId: 7, pageCount: 2 } });

    const cmd = await core(call({ type: "cmd", docId: 7, selection: null, command: "text.insert", params: { text: "a" } }));
    expect(cmd.reply).toMatchObject({
      ok: true,
      result: {
        type: "cmd",
        revision: 1,
        dirtyPages: [0],
        checked: [[0], [1, 500, 900]],
        selection: { focus: { story: { part: 2 }, path: [0, 1, 0, 0], off: 4 } },
        caret: { page: 0, x: 80 },
        rects: [{ page: 0, x: 72, y: 60, w: 8, h: 13 }],
        geometry: "00000000000000a4",
      },
    });
    expect(cmd.reply).not.toHaveProperty("result.from");
    expect(cmd.reply).not.toHaveProperty("result.selection.place");
    // La pagina porta la revisione dell'ultimo comando.
    const page = await core(call({ type: "display", docId: 7, page: 0 }));
    expect(page.reply).toMatchObject({ ok: true, result: { type: "display", page: 0, revision: 1 } });

    // Il testo scelto, senza passare dagli appunti.
    const from = { story: "body" as const, path: [0], off: 0 };
    const chosen = await core(call({ type: "selectedText", docId: 7, selection: { anchor: from, focus: { ...from, off: 7 } } }));
    expect(chosen.reply).toMatchObject({ ok: true, result: { type: "selectedText", text: "Perché", revision: 1 } });

    // Il correttore: il testo della pagina e i rettangoli, con la revisione che descrivono.
    const proof = await core(call({ type: "proofText", docId: 7, page: 0 }));
    expect(proof.reply).toMatchObject({
      ok: true,
      result: { type: "proofText", revision: 1, paras: [{ path: [0], text: "Perché Fubb", lang: "it-IT", list: false, skip: [[0, 6]] }] },
    });
    const ranges = [
      { path: [0], start: 8, end: 12 },
      { path: [9], start: 0, end: 1 },
    ];
    const rects = await core(call({ type: "proofRects", docId: 7, page: 0, ranges }));
    expect(rects.reply).toMatchObject({
      ok: true,
      result: { type: "proofRects", revision: 1, rects: [[{ x: 72, y: 70, w: 24, h: 13 }], []] },
    });

    // La ricerca: i risultati coi rettangoli, quanti sono in tutto e da quale si parte.
    const found = await core(call({ type: "find", docId: 7, text: "fu", from: { story: "body", path: [0], off: 1 } }));
    expect(found.reply).toMatchObject({
      ok: true,
      result: { type: "find", total: 3, next: 0, revision: 1, hits: [{ start: { off: 2 }, end: { off: 4 }, rects: [{ page: 0, x: 72, y: 70, w: 12, h: 13 }] }] },
    });

    // Gli oggetti, e un disegno cambiato: risponde come un comando, e le pagine dopo portano la sua revisione.
    const objects = await core(call({ type: "objects", docId: 7, ask: { page: 0 } }));
    expect(objects.reply).toMatchObject({ ok: true, result: { type: "objects", objects: [OBJECT, null], revision: 1 } });
    const drawn = await core(call({ type: "setDrawing", docId: 7, selection: null, drawing: { svg: "<svg/>", png: "AA==" } }));
    expect(drawn.reply).toMatchObject({ ok: true, result: { type: "cmd", result: { pos: { off: 4 } }, also: [], revision: 2 } });
    expect((await core(call({ type: "display", docId: 7, page: 0 }))).reply).toMatchObject({ ok: true, result: { revision: 2 } });

    const state = await core(call({ type: "state", docId: 7, selection: null, ids: [] }));
    expect(state.reply).toMatchObject({ ok: true, result: { type: "state", state: { changes: 2, ink: { any: true, hidden: false, auto: true }, revision: 1 } } });

    const fonts = await core(call({ type: "fontsNeeded", docId: 7 }));
    expect(fonts.reply).toMatchObject({ ok: true, result: { fonts: [{ font: "Calibri", shownAs: ["Carlito"], metricCompatible: true }] } });

    // Dopo nuovi caratteri: la revisione del ponte vale per le pagine dopo.
    const relaid = await core(call({ type: "relayout", docId: 7 }));
    expect(relaid.reply).toMatchObject({ ok: true, result: { type: "relayout", pageCount: 3, dirtyPages: [1, 2], revision: 4 } });
    const after = await core(call({ type: "display", docId: 7, page: 0 }));
    expect(after.reply).toMatchObject({ ok: true, result: { revision: 4 } });

    const face = await core(call({ type: "face", faceId: 3 }));
    expect(face.reply).toMatchObject({ ok: true, result: { type: "face", bytes: new Uint8Array([0, 1, 0, 0, 9]) } });
    expect(face.transfer).toHaveLength(1);

    // L'immagine si chiede per chiave, scritta nell'ingresso, che si libera.
    const image = await core(call({ type: "media", docId: 7, key: "image1.png" }));
    expect(image.reply).toMatchObject({ ok: true, result: { type: "media", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) } });
    expect(image.transfer).toHaveLength(1);

    const saved = await core(call({ type: "serialize", docId: 7 }));
    expect(saved.reply).toMatchObject({ ok: true, result: { type: "serialize", elapsedMs: 5 } });
    expect(saved.transfer).toHaveLength(1);
    expect(live.size).toBe(0);
  });

  it("un errore del ponte passa con la sua parola, e l'ingresso si libera lo stesso", async () => {
    const { bridge, live } = fakeBridge({ fub_cmd: () => ({ error: { code: "command", message: "`x` is not a command of the bridge" } }) });
    const core = createDocWorkerCore({ instantiate: async () => bridge });
    const { reply } = await core(call({ type: "cmd", docId: 1, selection: null, command: "x" }));
    expect(failed(reply)).toEqual({ code: "command", message: "`x` is not a command of the bridge" });
    expect(live.size).toBe(0);
  });

  it("una risposta di forma inattesa è invalid_reply, mai un valore a metà", async () => {
    const cases: [DocWorkerRequest, Partial<Record<keyof DocxWasmExports, () => unknown>>][] = [
      [{ type: "display", docId: 1, page: 0 }, { fub_display_in: () => ({ w: 1, h: 1, skip: 0, d: [{ k: "nuovo" }] }) }],
      [{ type: "cmd", docId: 1, selection: null, command: "a" }, { fub_cmd: () => ({ pages: 1, dirty: [], sel: null, caret: null, revision: "1" }) }],
      [{ type: "cmd", docId: 1, selection: null, command: "a" }, { fub_cmd: () => ({ pages: 1, dirty: [], sel: { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } }, caret: null, revision: 3 }) }],
      // Un rettangolo della selezione senza l'altezza.
      [{ type: "cmd", docId: 1, selection: null, command: "a" }, { fub_cmd: () => ({ pages: 1, dirty: [], sel: { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } }, caret: null, rects: [[0, 1, 2, 3]], revision: "3" }) }],
      // Le liste guardate da un comando: una fascia senza la fine.
      [{ type: "cmd", docId: 1, selection: null, command: "a" }, { fub_cmd: () => ({ result: null, pages: 1, dirty: [], checked: [[0, 100]], sel: { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } }, caret: null, rects: [], revision: "1", geometry: "0" }) }],
      // Le misure della pagina senza i margini, e una parte che non è un numero.
      [{ type: "pageSize", docId: 1, page: 0 }, { fub_page_size: () => ({ w: 1, h: 1 }) }],
      [{ type: "pageSize", docId: 1, page: 0 }, { fub_page_size: () => ({ w: 1, h: 1, section: 0, margins: [1, 1, 1, 1], body: [1, 1], header: { story: "a", y: [1, 1] }, footer: { story: null, y: [1, 1] } }) }],
      // Più voci dell'intestazione di quante ce ne sono nella pagina.
      [{ type: "display", docId: 1, page: 0 }, { fub_display_in: () => ({ w: 1, h: 1, skip: 0, hf: 1, d: [] }) }],
      // Un oggetto di un genere che il client non conosce, e uno senza la sua misura.
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, kind: "nuovo" }], revision: "1" }) }],
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, hf: undefined }], revision: "1" }) }],
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, w: null }], revision: "1" }) }],
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, ink: undefined }], revision: "1" }) }],
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, ink: { ...OBJECT.ink, paths: [[[1]]] } }], revision: "1" }) }],
      [{ type: "objects", docId: 1, ask: { page: 0 } }, { fub_objects: () => ({ objects: [{ ...OBJECT, boxes: [[1, 2]] }], revision: "1" }) }],
      [{ type: "hit", docId: 1, page: 0, x: 1, y: 1 }, { fub_hit: () => ({ pos: { story: "altro", path: [], off: 0 } }) }],
      [{ type: "close", docId: 1 }, { fub_close: () => ({ error: { code: "sconosciuto", message: "?" } }) }],
      [{ type: "selectedText", docId: 1, selection: { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 1 } } }, { fub_selected_text: () => ({ text: 3, revision: "1" }) }],
      [{ type: "countWords", docId: 1, selection: null }, { fub_count_words: () => ({ words: "12", revision: "1" }) }],
      [{ type: "proofText", docId: 1, page: 0 }, { fub_proof_text: () => ({ paras: [{ path: [0], text: "a", lang: 3, list: false, skip: [] }], revision: "1" }) }],
      [{ type: "proofText", docId: 1, page: 0 }, { fub_proof_text: () => ({ paras: [{ path: [0], text: "a", lang: null, list: false, skip: [[1]] }], revision: "1" }) }],
      [{ type: "proofRects", docId: 1, page: 0, ranges: [] }, { fub_proof_rects: () => ({ rects: [[[1, 2, 3]]], revision: "1" }) }],
      // Il primo risultato indicato fuori dall'elenco.
      [{ type: "find", docId: 1, text: "a", from: null }, { fub_find: () => ({ hits: [], total: 0, next: 0, revision: "1" }) }],
      // Il sostituto è una lista: il motore dà anche le famiglie di ripiego.
      [{ type: "fontsNeeded", docId: 1 }, { fub_fonts_needed: () => ({ fonts: [{ font: "Calibri", shown_as: "Carlito", metric_compatible: true }] }) }],
      [{ type: "relayout", docId: 1 }, { fub_relayout: () => ({ pages: 1, dirty: [], revision: 2 }) }],
      // Lo stato senza la parola sull'inchiostro.
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, ink: { any: 1, hidden: false, auto: false } }) }],
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, ink: { any: true, hidden: false } }) }],
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, link: { ...STATE.link, url: 7 } }) }],
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, link: undefined }) }],
      // Un numero di pagina che il vassoio non sa dire, e un piè senza il suo testo.
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, page: { ...STATE.page, number: "pari" } }) }],
      [{ type: "state", docId: 1, selection: null, ids: [] }, { fub_state: () => ({ ...STATE, page: { ...STATE.page, footer: {} } }) }],
    ];
    for (const [request, answers] of cases) {
      const { bridge } = fakeBridge(answers);
      const core = createDocWorkerCore({ instantiate: async () => bridge });
      expect(failed((await core(call(request))).reply).code, request.type).toBe("invalid_reply");
    }
  });

  it("lo stato della pagina porta intestazione, piè, numero e sezioni", async () => {
    const { bridge } = fakeBridge();
    const core = createDocWorkerCore({ instantiate: async () => bridge });
    const reply = (await core(call({ type: "state", docId: 1, selection: null, ids: [] }))).reply;
    expect(reply).toMatchObject({ ok: true, result: { type: "state", state: { page: STATE.page } } });
  });

  it("dopo una trappola ogni chiamata risponde trap senza toccare il modulo", async () => {
    const display = vi.fn(() => ({ w: 1, h: 1, skip: 0, d: [] }));
    const { bridge } = fakeBridge({
      fub_cmd: () => {
        throw new WebAssembly.RuntimeError("unreachable");
      },
      fub_display_in: display,
    });
    const core = createDocWorkerCore({ instantiate: async () => bridge });
    const first = failed((await core(call({ type: "cmd", docId: 1, selection: null, command: "a" }))).reply);
    expect(first).toEqual({ code: "trap", message: "the engine stopped: unreachable" });
    expect(failed((await core(call({ type: "display", docId: 1, page: 0 }))).reply).code).toBe("trap");
    expect(display).not.toHaveBeenCalled();
  });

  it("il modulo che non si carica dà load_failed, e la chiamata dopo riprova", async () => {
    const { bridge } = fakeBridge();
    const instantiate = vi
      .fn<() => Promise<DocxWasmExports>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(bridge);
    const core = createDocWorkerCore({ instantiate });
    const request = { type: "pageSize", docId: 1, page: 0 } as const;
    // Due chiamate che aspettano lo stesso caricamento falliscono insieme.
    const [a, b] = await Promise.all([core(call(request)), core(call(request))]);
    expect(failed(a.reply)).toEqual({ code: "load_failed", message: "Failed to fetch" });
    expect(failed(b.reply).code).toBe("load_failed");
    expect((await core(call(request))).reply).toMatchObject({ ok: true, result: { widthPt: 595.3, margins: [72, 71, 70, 69], header: { story: 4, y: [36, 50] }, footer: { story: null } } });
    expect(instantiate).toHaveBeenCalledTimes(2);
  });

  it("un modulo senza le funzioni del ponte non passa", () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    expect(() => asDocxExports({ memory })).toThrow("fub_alloc");
    expect(() => asDocxExports({})).toThrow("memory");
  });
});
