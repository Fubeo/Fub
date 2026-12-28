// @vitest-environment happy-dom
// Il correttore del documento (T31) su un documento e un correttore finti: quando chiede, che cosa segna,
// che cosa dà il menu. Il giro col riquadro vero lo fa la scena `documenti-correttore` del banco.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceMenuItem } from "../../core/editor-menu";
import { PLACEHOLDER, type ProofResult } from "../../core/proof";
import type { DxMenuPart, DxPartContext, DxStateValue } from "../context";
import { DocCommandSkipped } from "../engine/client";
import type { DocProofPara, DocProofRange, DocSelection } from "../engine/protocol";
import { mountProof } from "./index";
import { QUIET_MS, type ProofChecker } from "./proof";

type Para = Partial<DocProofPara> & { text: string };

/** Ogni byte è largo 10 punti e ogni paragrafo è una riga di 20: i conti si fanno a mente. */
function bench(paras: Para[], state: Partial<DxStateValue> = {}) {
  const doc = { paras, revision: 1 };
  const docListeners = new Set<(opened: boolean) => void>();
  const stateListeners = new Set<(now: DxStateValue, was: DxStateValue) => void>();
  let value = { mode: "pagina", readonly: false, ...state } as DxStateValue;
  let part: DxMenuPart | null = null;
  const layers = { stage: document.createElement("div"), marks: document.createElement("div"), ime: document.createElement("textarea") };
  document.body.append(layers.stage, layers.marks, layers.ime);
  const wrote = vi.fn();
  const cmd = vi.fn(async (command: string, params: unknown, extra?: { selection?: () => Promise<DocSelection | null> }) => {
    const selection = await extra?.selection?.();
    if (selection === null) throw new DocCommandSkipped("spostata");
    wrote(command, params, selection);
    return {};
  });
  const setSelection = vi.fn();
  const proofText = vi.fn(async () => ({
    paras: doc.paras.map((para, i) => ({ path: [i], lang: "it-IT", list: false, skip: [], ...para })),
    revision: doc.revision,
  }));
  const proofRects = vi.fn(async (_page: number, ranges: readonly DocProofRange[]) => ({
    rects: ranges.map((r) => [{ x: r.start * 10, y: (r.path[0] ?? 0) * 20, w: (r.end - r.start) * 10, h: 12 }]),
    revision: doc.revision,
  }));
  const ctx = {
    layers,
    doc: {
      cmd, proofText, proofRects, pageCount: () => 1,
      subscribe: (f: (opened: boolean) => void) => (docListeners.add(f), () => docListeners.delete(f)),
    },
    pane: {
      scroller: document.createElement("div"),
      view: () => ({ u: 1, tops: [0], heights: [800] }),
      selection: () => null,
      caret: () => null,
      setSelection,
      subscribe: () => () => {},
    },
    state: {
      get: () => value,
      subscribe: (f: (now: DxStateValue, was: DxStateValue) => void) => (stateListeners.add(f), () => stateListeners.delete(f)),
    },
    offer: { menu: (offered: DxMenuPart) => ((part = offered), () => (part = null)) },
  } as unknown as DxPartContext;

  const changeListeners = new Set<() => void>();
  /** Segna `bancho`, con gli scarti della finestra (UTF-16) come li dà `ProofClient`. */
  const answer = (segments: readonly string[]): ProofResult => ({
    language: { code: "it", spelling: true, grammar: true, missing_dictionary: null },
    segments: segments.map((text) => [...text.matchAll(/bancho/g)].map((m) => ({
      start: m.index, end: m.index + 6, kind: "spelling", message: "Parola sconosciuta", suggestions: ["banco", "banchi"],
    }))),
  } as unknown as ProofResult);
  const check = vi.fn<ProofChecker["check"]>(async (segments) => answer(segments));
  const addWord = vi.fn(async (word: string): Promise<string | null> => `Aggiunta: ${word}`);
  const notify = vi.fn();
  const stop = mountProof(ctx, { check, addWord, onChange: (f) => (changeListeners.add(f), () => changeListeners.delete(f)) }, notify);

  return {
    doc, wrote, setSelection, proofText, proofRects, check, answer, addWord, notify, stop, layers,
    listeners: () => docListeners.size + stateListeners.size + changeListeners.size,
    hasMenu: () => part !== null,
    emit: (opened: boolean) => docListeners.forEach((f) => f(opened)),
    edit(next: Para[]) {
      doc.paras = next;
      doc.revision++;
      docListeners.forEach((f) => f(false));
    },
    setState(patch: Partial<DxStateValue>) {
      const was = value;
      value = { ...value, ...patch };
      stateListeners.forEach((f) => f(value, was));
    },
    marks: () => [...layers.marks.querySelectorAll<HTMLElement>(".dx-proof")].map((el) => el.style.getPropertyValue("--x")),
    menuAt: (x: number, y: number) => part?.menu({ x, y }) ?? null,
  };
}

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const ids = (menu: { context?: readonly unknown[] } | null) => (menu?.context ?? []).flatMap((e) => ((e as SurfaceMenuItem).id ? [(e as SurfaceMenuItem).id] : []));
const run = (menu: { context?: readonly unknown[] } | null, id: string) =>
  (menu!.context as SurfaceMenuItem[]).find((e) => e.id === id)!.run!();

async function ready(paras: Para[], state?: Partial<DxStateValue>) {
  const b = bench(paras, state);
  b.emit(true);
  await settle();
  return b;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("il controllo del documento (T31)", () => {
  it("segna le parole all'apertura, agli scarti in byte del motore", async () => {
    const b = await ready([{ text: "Già al bancho" }]);
    // «Già al » sono 7 caratteri e 8 byte.
    expect(b.proofRects).toHaveBeenLastCalledWith(0, [{ path: [0], start: 8, end: 14 }]);
    expect(b.marks()).toEqual(["80.00"]);
    expect(b.layers.marks.querySelector(".dx-proof")?.getAttribute("data-kind")).toBe("spelling");
    // Sotto soli spazi Chromium non disegna l'ondina: in fondo ci vuole una lettera.
    expect(b.layers.marks.querySelector(".dx-proof")?.textContent).toMatch(/^\u00a0+x$/);
  });

  it("una richiesta per lingua; un oggetto è un segnaposto; i pezzi da saltare non si segnano", async () => {
    const b = await ready([
      { text: "Un \u0001 bancho", list: true },
      { text: "The bancho", lang: "en-US" },
      { text: "bancho", skip: [[0, 6]] },
    ]);
    expect(b.check).toHaveBeenCalledTimes(2);
    expect(b.check).toHaveBeenCalledWith([`Un ${PLACEHOLDER} bancho`, "bancho"], "it-IT", [true, false]);
    expect(b.check).toHaveBeenCalledWith(["The bancho"], "en-US", [false]);
    expect(b.marks()).toHaveLength(2);
  });

  it("scrivendo, i segni seguono il testo subito e il correttore si chiede una volta sola, a riposo", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    b.check.mockClear();
    for (const text of ["O Il bancho", "Og Il bancho", "Oggi Il bancho"]) {
      b.edit([{ text }]);
      await settle(QUIET_MS / 2);
    }
    expect(b.check).not.toHaveBeenCalled();
    expect(b.marks()).toEqual(["80.00"]);
    await settle(QUIET_MS);
    expect(b.check).toHaveBeenCalledTimes(1);
  });

  it("una risposta su una revisione passata si scarta", async () => {
    const b = await ready([{ text: "Il banco" }]);
    let late!: (result: ProofResult) => void;
    b.check.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    b.edit([{ text: "Il bancho" }]);
    await settle(QUIET_MS);
    b.edit([{ text: "Il banco" }]);
    late(b.answer(["Il bancho"]));
    await settle();
    expect(b.marks()).toEqual([]);
    await settle(QUIET_MS);
    expect(b.marks()).toEqual([]);
  });

  it("in Lettura non si chiede niente e il menu tace", async () => {
    const b = await ready([{ text: "Il bancho" }], { mode: "lettura" });
    await settle(QUIET_MS);
    expect(b.check).not.toHaveBeenCalled();
    expect(b.menuAt(40, 5)).toBeNull();
    b.setState({ mode: "pagina" });
    await settle();
    expect(b.marks()).toHaveLength(1);
  });

  it("un guasto del correttore non lancia: i segni di prima restano e si riprova", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const b = await ready([{ text: "Il bancho" }]);
    b.check.mockRejectedValueOnce(new Error("canale chiuso"));
    b.edit([{ text: "Il bancho," }]);
    await settle(QUIET_MS);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(b.marks()).toEqual(["30.00"]);
    b.edit([{ text: "Il bancho, il bancho" }]);
    await settle(QUIET_MS);
    expect(b.marks()).toHaveLength(2);
  });
});

describe("il menu del correttore (T31)", () => {
  it("sul segno dà i suggerimenti, il dizionario e «Ignora»; altrove niente", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    expect(ids(b.menuAt(40, 5))).toEqual(["proof.suggestion.0", "proof.suggestion.1", "proof.add_word", "proof.ignore"]);
    expect(b.menuAt(5, 5)).toBeNull();
  });

  it("un suggerimento scrive al posto della parola, senza correzioni automatiche", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    run(b.menuAt(40, 5), "proof.suggestion.0");
    await settle();
    expect(b.wrote).toHaveBeenCalledWith("text.insert", { text: "banco", raw: true }, { anchor: { story: "body", path: [0], off: 3 }, focus: { story: "body", path: [0], off: 9 } });
    expect(document.activeElement).toBe(b.layers.ime);
  });

  it("un menu rimasto aperto su un testo cambiato non scrive", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    const menu = b.menuAt(40, 5);
    b.edit([{ text: "Un altro testo" }]);
    run(menu, "proof.suggestion.0");
    await settle();
    expect(b.wrote).not.toHaveBeenCalled();
    expect(b.setSelection).not.toHaveBeenCalled();
  });

  it("in sola lettura i segni restano, i suggerimenti no", async () => {
    const b = await ready([{ text: "Il bancho" }], { readonly: true });
    expect(b.marks()).toHaveLength(1);
    expect(ids(b.menuAt(40, 5))).toEqual(["proof.message", "proof.add_word", "proof.ignore"]);
  });

  it("«Ignora» toglie la parola dappertutto, anche dopo un altro controllo", async () => {
    const b = await ready([{ text: "Il bancho" }, { text: "Un Bancho, un bancho" }]);
    expect(b.marks()).toHaveLength(2);
    run(b.menuAt(40, 5), "proof.ignore");
    expect(b.marks()).toEqual([]);
    b.edit([{ text: "Il bancho nuovo" }]);
    await settle(QUIET_MS);
    expect(b.marks()).toEqual([]);
  });

  it("«Aggiungi al dizionario» toglie il segno e dice com'è andata", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    run(b.menuAt(40, 5), "proof.add_word");
    expect(b.marks()).toEqual([]);
    await settle();
    expect(b.addWord).toHaveBeenCalledWith("bancho");
    expect(b.notify).toHaveBeenCalledWith("Aggiunta: bancho");
  });

  it("se il dizionario non si scrive, l'avviso lo dice", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    b.addWord.mockRejectedValueOnce(new Error("disco pieno"));
    run(b.menuAt(40, 5), "proof.add_word");
    await settle();
    expect(b.notify).toHaveBeenCalledTimes(1);
    expect(b.notify.mock.calls[0]![0]).toContain("bancho");
  });

  it("se il dizionario non si scrive, la parola torna segnata e si può riprovare", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    const before = b.marks();
    b.addWord.mockRejectedValueOnce(new Error("disco pieno"));
    run(b.menuAt(40, 5), "proof.add_word");
    expect(b.marks()).toEqual([]);
    await settle();
    expect(b.marks()).toEqual(before);
    expect(ids(b.menuAt(40, 5))).toContain("proof.add_word");
  });
});

describe("lo smontaggio (T31)", () => {
  it("chiude ascolti, menu e segni, e un controllo in volo non ridipinge", async () => {
    const b = await ready([{ text: "Il bancho" }]);
    b.edit([{ text: "Il bancho e il bancho" }]);
    b.stop();
    await settle(QUIET_MS * 2);
    expect(b.listeners()).toBe(0);
    expect(b.hasMenu()).toBe(false);
    expect(b.layers.marks.childElementCount).toBe(0);
    expect(b.check).toHaveBeenCalledTimes(1);
  });
});
