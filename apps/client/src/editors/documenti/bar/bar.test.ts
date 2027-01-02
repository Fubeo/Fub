// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPartContext, type DocumentHandle, type DxCommandExtra, type DxStateValue, type PaneState, type PartContextHandle } from "../context";
import type { DocCommandState, DocPageState, DocPos } from "../engine/protocol";
import { DocCommandSkipped, DocWorkerCallError, type DocCommandOutcome } from "../engine/client";
import type { DocShellPorts } from "../ports";
import { mount } from "./index";
import { drawingBox } from "./media";
import { BAR_COMMANDS, styleLabel } from "./spec";
import { barText } from "./strings";
import { declareClipboard, type RichClipboard } from "../../../platform/clipboard";
import type { SurfaceMenuEntry, SurfaceMenuItem } from "../../core/editor-menu";
import { mountClipboard } from "../input/clipboard";
import { commitFields, fieldsHold } from "../../../state/open-fields";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../../ui/notify", () => ({ notify }));

const heard = vi.hoisted(() => new Set<() => void>());
vi.mock("../../../i18n/strings", async (real) => ({
  ...(await real<typeof import("../../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    heard.add(listener);
    return () => heard.delete(listener);
  },
}));
const speak = (language: string): void => {
  vi.stubGlobal("navigator", { language });
  for (const listener of [...heard]) listener();
};

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
  broken: false,
};

const SEL = { anchor: { story: "body", path: [0], off: 0 }, focus: { story: "body", path: [0], off: 0 } } as unknown as DocCommandOutcome["selection"];

const PAGE: DocPageState = { paper: "A4", landscape: false, margins: "normal", header: null, footer: null, number: "none", sections: 1 };

function engineState(over: Partial<DocCommandState> = {}): DocCommandState {
  return {
    format: { bold: false, italic: false, font: "Calibri", size: 11 },
    para: { align: "left", list: null, level: 0, indent: 0, lineSpacing: 1.15 } as DocCommandState["para"],
    undo: true,
    redo: false,
    track: false,
    table: false,
    cells: null,
    page: PAGE,
    changes: 0,
    change: false,
    selection: true,
    selected: null,
    blank: false,
    link: null,
    disabled: [],
    ink: { any: false, hidden: false, auto: false },
    revision: 1,
    ...over,
  };
}

/** Una parte montata sopra un documento finto: i comandi dati, lo stato che il motore risponde. */
function setup(initial: Partial<DxStateValue> = {}, ports: DocShellPorts = {}) {
  let now = engineState();
  const look = { font: "Calibri Light", size: 16, bold: false, italic: false, caps: false, color: "2F5496", spaceBefore: 12, spaceAfter: 0, lineSpacing:1.08 as number | null };
  const sent: { command: string; params?: unknown; extra?: unknown }[] = [];
  const paneListeners = new Set<() => void>();
  const doc = {
    cmd: vi.fn(async (command: string, params?: unknown, extra?: unknown): Promise<DocCommandOutcome> => {
      // L'incolla decide al suo turno che cosa mettere, o niente.
      const decide = /^(edit\.paste|layout\.\w+|insert\.(picture|pageNumber|editHeader|editFooter)|styles\.modify)$/.test(command) ? (extra as DxCommandExtra | undefined)?.decide : undefined;
      if (decide) {
        const { onlyIf, stay } = extra as DxCommandExtra & { readonly stay?: boolean };
        if (onlyIf && !(await onlyIf)) throw new DocCommandSkipped(command);
        const decided = await decide({ state: async () => now } as never);
        if (decided === null) throw new DocCommandSkipped(command);
        sent.push({ command, params: decided, ...(command === "insert.pageNumber" ? { extra: { stay } } : {}) });
      } else sent.push({ command, ...(params === undefined ? {} : { params }), ...(extra === undefined ? {} : { extra }) });
      const result = command === "styles.list"
        ? [
            { id: "Normal", name: "Normal", kind: "paragraph", quick: true, next: null, look: { font: "Calibri", size: 11, bold: false, italic: false, caps: false, color: null, spaceBefore: 0, spaceAfter: 8, lineSpacing: 1.08 } },
            { id: "Heading1", name: "heading 1", kind: "paragraph", quick: true, next: "Normal", look },
            { id: "Strong", name: "Strong", kind: "character", quick: true, look: { font: "Calibri", size: 11, bold: true, italic: false, caps: false, color: null } },
          ]
        : command === "styles.create"
          ? { id: "StileNuovo" }
          : command === "equation.get"
            ? { latex: "x^2", display: false }
            : null;
      return { result, pageCount: 1, dirtyPages: [], selection: SEL, also: [], caret: null, rects: [], revision: 2, geometry: "a" };
    }),
    state: vi.fn(async (_ids: readonly string[]) => now),
    undo: vi.fn(async () => ({ result: null, pageCount: 1, dirtyPages: [], selection: SEL, also: [], caret: null, rects: [], revision: 2, geometry: "a" })),
    display: vi.fn(),
    hit: vi.fn(),
    caret: vi.fn(async () => ({ caret: { page: 1, x: 0, top: 0, height: 13, width: 1 }, rects: [], selection: SEL })),
    pageCount: () => 1,
    busy: () => false,
    subscribe: () => () => {},
  } as unknown as DocumentHandle & { cmd: ReturnType<typeof vi.fn>; state: ReturnType<typeof vi.fn>; undo: ReturnType<typeof vi.fn> };
  const root = document.createElement("div");
  const scroller = document.createElement("div");
  scroller.tabIndex = -1;
  const ime = document.createElement("textarea");
  root.append(scroller, ime);
  document.body.append(root);
  const pane: PaneState = {
    selection: () => SEL,
    also: () => [],
    setSelection: () => {
      for (const listener of paneListeners) listener();
    },
    seek: async (find) => (await find()) !== null,
    scroller,
    focused: () => false,
    caret: () => null,
    view: () => ({ u: 1, tops: [0], widths: [595], heights: [800] }),
    subscribe(listener) {
      paneListeners.add(listener);
      return () => paneListeners.delete(listener);
    },
  };
  const handle: PartContextHandle = createPartContext({
    doc,
    file: { id: () => "Documenti/Lettera.docx" } as never,
    pane,
    painter: {} as never,
    layers: { root, content: scroller, marks: scroller, chrome: root, stage: scroller, ime } as never,
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: { ...INITIAL, ...initial },
    dev: true,
  });
  const failures = handle.mountParts([{ name: "bar", mount: (ctx) => mount(ctx, ports) }]);
  expect(failures).toEqual([]);
  const bar = root.querySelector<HTMLElement>(".dx-bar")!;
  const btn = (id: string) => bar.querySelector<HTMLElement>(`[data-c="${id}"]`)!;
  return {
    doc,
    sent,
    look,
    root,
    scroller,
    ime,
    bar,
    btn,
    handle,
    ctx: handle.context,
    setEngine(over: Partial<DocCommandState>) {
      now = engineState(over);
    },
    select: () => pane.setSelection(SEL),
  };
}

/** Aspetta che l'elemento ci sia. */
const found = (sel: string): Promise<HTMLElement> =>
  vi.waitFor(() => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`manca ${sel}`);
    return el;
  });

const loaded = (t: ReturnType<typeof setup>) => vi.waitFor(() => expect(t.btn("undo").getAttribute("aria-disabled")).toBe("false"));

const press = (target: EventTarget, key: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean } = {}) => {
  const event = new KeyboardEvent("keydown", { key, ctrlKey: mods.ctrl ?? false, altKey: mods.alt ?? false, shiftKey: mods.shift ?? false, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const item = (entries: readonly SurfaceMenuEntry[] | undefined, id: string): SurfaceMenuItem => {
  const found = (entries ?? []).find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === id);
  expect(found, id).toBeDefined();
  return found!;
};

describe("il vassoio del documento (T27)", () => {
  it("con il cursore in una casella le scorciatoie del documento valgono; con una cosa aperta sopra no", async () => {
    const t = setup();
    await loaded(t);
    const bold = () => press(t.ime, "b", { ctrl: true });
    t.ctx.keys.push({ place: true, close: () => {} });
    expect(bold().defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(t.sent.map(({ command }) => command)).toContain("format.bold"));
    t.ctx.keys.push({ close: () => {} });
    expect(bold().defaultPrevented).toBe(false);
  });

  it("si monta in cima al riquadro e chiede al motore lo stato dei suoi comandi", async () => {
    const t = setup();
    expect(t.root.firstElementChild).toBe(t.bar);
    await loaded(t);
    expect(t.doc.state).toHaveBeenCalledWith(BAR_COMMANDS);
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("false");
    expect(t.handle.offers.zones()).toContain(t.bar);
  });

  it("ogni voce dà il suo comando alla selezione, e dopo lo stato si rilegge", async () => {
    const t = setup();
    await loaded(t);
    const asked = t.doc.state.mock.calls.length;
    t.setEngine({ format: { bold: true } });
    t.btn("b").click();
    t.btn("al-c").click();
    expect(t.sent).toEqual([{ command: "format.bold" }, { command: "para.align", params: { value: "center" } }]);
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-pressed")).toBe("true"));
    expect(t.doc.state.mock.calls.length).toBeGreaterThan(asked);
  });

  it("lo stato segue la selezione del riquadro", async () => {
    const t = setup();
    await loaded(t);
    t.setEngine({ para: { align: "right", list: null, level: 0, indent: 0, lineSpacing: 1 } as DocCommandState["para"] });
    t.select();
    await vi.waitFor(() => expect(t.btn("al-r").getAttribute("aria-pressed")).toBe("true"));
    expect(t.btn("al-l").getAttribute("aria-pressed")).toBe("false");
  });

  it("un comando che il motore non farebbe partire è spento", async () => {
    const t = setup({ tab: "insert" });
    t.setEngine({ disabled: ["references.footnote"] });
    await loaded(t);
    expect(t.btn("fn").getAttribute("aria-disabled")).toBe("true");
    t.btn("fn").click();
    expect(t.sent).toEqual([]);
  });

  it("in sola lettura e con il file rotto le voci sono spente, e col file rotto il motore non si interroga", async () => {
    const t = setup();
    await loaded(t);
    t.ctx.state.set({ readonly: true });
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-disabled")).toBe("true"));
    t.btn("b").click();
    expect(t.sent).toEqual([]);
    // Annulla e Ripeti lo cambierebbero come le altre voci.
    expect(t.btn("undo").getAttribute("aria-disabled")).toBe("true");
    t.btn("undo").click();
    expect(t.doc.undo).not.toHaveBeenCalled();
    t.ctx.state.set({ readonly: false, broken: true });
    const asked = t.doc.state.mock.calls.length;
    t.select();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.doc.state.mock.calls.length).toBe(asked);
    expect(t.btn("b").getAttribute("aria-disabled")).toBe("true");
  });

  it("una risposta vecchia non copre quella nuova", async () => {
    const t = setup();
    await loaded(t);
    let late: (s: DocCommandState) => void = () => {};
    t.doc.state.mockImplementationOnce(() => new Promise<DocCommandState>((r) => (late = r)));
    t.select();
    await vi.waitFor(() => expect(t.doc.state).toHaveBeenCalledTimes(2));
    t.setEngine({ format: { bold: true } });
    t.select();
    await vi.waitFor(() => expect(t.btn("b").getAttribute("aria-pressed")).toBe("true"));
    late(engineState({ format: { bold: false } }));
    await new Promise((r) => setTimeout(r, 20));
    expect(t.btn("b").getAttribute("aria-pressed")).toBe("true");
  });

  it("gli stili del menu vengono dal documento, solo quelli di paragrafo della galleria", async () => {
    const t = setup();
    await loaded(t);
    t.btn("style").click();
    await vi.waitFor(() => expect(t.sent.map((s) => s.command)).toContain("styles.list"));
  });

  it("ogni stile del menu si mostra nel suo aspetto, con «Modifica» e «Nuovo» in fondo", async () => {
    const t = setup();
    t.setEngine({ format: { bold: false, italic: false, font: "Calibri", size: 11, style: "Heading1" } });
    await loaded(t);
    t.btn("style").click();
    const pop = await found(".of-pop.dx-stl");
    const opts = [...pop.querySelectorAll<HTMLElement>(".of-opt")];
    expect(opts.map((o) => o.textContent?.trim())).toEqual([
      styleLabel("Normal"),
      styleLabel("heading 1"),
      barText("stl.edit", { name: styleLabel("heading 1") }),
      barText("stl.new"),
    ]);
    const heading = opts[1]!.querySelector<HTMLElement>(".of-ot")!;
    expect(heading.style.fontSize).toBe("17.6px");
    expect(heading.style.color).toBeTruthy();
    expect(opts.slice(2).every((o) => o.classList.contains("dx-stl-x"))).toBe(true);
  });

  it("il modulo cambia lo stile senza rinominare quelli di serie", async () => {
    const t = setup();
    t.setEngine({ format: { bold: false, italic: false, font: "Calibri", size: 11, style: "Heading1" } });
    await loaded(t);
    t.btn("style").click();
    const edit = await found(".dx-stl .dx-stl-x");
    edit.click();
    const form = await found(".of-pop.dx-stf");
    expect(form.querySelector<HTMLInputElement>('[data-v="name"]')!.value).toBe(styleLabel("heading 1"));
    expect(form.querySelector<HTMLSelectElement>('[data-v="next"]')!.value).toBe("Normal");
    const size = form.querySelector<HTMLInputElement>('[data-v="z"]')!;
    size.value = "18";
    size.dispatchEvent(new Event("input", { bubbles: true }));
    form.querySelector<HTMLElement>('[data-t="b"]')!.click();
    form.querySelector<HTMLElement>('[data-c=""]')!.click();
    form.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    await vi.waitFor(() => expect(t.sent.map((s) => s.command)).toContain("styles.modify"));
    expect(t.sent.find((s) => s.command === "styles.modify")!.params).toEqual({
      style: "Heading1",
      chr: { size: 18, bold: true, color: "auto" },
    });
    expect(document.querySelector(".of-pop.dx-stf")).toBeNull();
  });

  it("un'interlinea in punti si vede, e resta se non la si cambia", async () => {
    const t = setup();
    t.look.lineSpacing = null;
    t.setEngine({ format: { bold: false, italic: false, font: "Calibri", size: 11, style: "Heading1" } });
    await loaded(t);
    const open = async (): Promise<HTMLElement> => {
      t.btn("style").click();
      (await found(".dx-stl .dx-stl-x")).click();
      return found(".of-pop.dx-stf");
    };
    const modified = () => t.sent.filter((s) => s.command === "styles.modify").map((s) => s.params);
    // Salvato com'è, non manda niente.
    let form = await open();
    const line = form.querySelector<HTMLSelectElement>('[data-v="ls"]')!;
    expect(line.selectedOptions[0]!.textContent).toBe(barText("stl.linePoints"));
    form.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    expect(document.querySelector(".of-pop.dx-stf")).toBeNull();
    expect(modified()).toEqual([]);
    form = await open();
    form.querySelector<HTMLElement>('[data-t="b"]')!.click();
    form.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    await vi.waitFor(() => expect(modified()).toEqual([{ style: "Heading1", chr: { bold: true } }]));
    form = await open();
    const again = form.querySelector<HTMLSelectElement>('[data-v="ls"]')!;
    again.value = "1.5";
    again.dispatchEvent(new Event("change", { bubbles: true }));
    form.querySelector<HTMLElement>('[data-x="ok"]')!.click();
    await vi.waitFor(() => expect(modified()[1]).toEqual({ style: "Heading1", para: { lineSpacing: { rule: "multiple", value: 1.5 } } }));
  });

  it("«Nuovo stile» lo crea dal testo scelto in un passo solo, con un nome libero", async () => {
    const t = setup();
    t.setEngine({ format: { bold: true, italic: false, font: "Georgia", size: 13, color: "AA0000", style: "Normal" } });
    await loaded(t);
    t.btn("style").click();
    const add = await found(".dx-stl .dx-stl-x + .dx-stl-x");
    add.click();
    const form = await found(".of-pop.dx-stf");
    expect(form.querySelector('[data-x="pick"]')).toBeNull();
    const name = form.querySelector<HTMLInputElement>('[data-v="name"]')!;
    name.value = styleLabel("heading 1");
    name.dispatchEvent(new Event("input", { bubbles: true }));
    name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(t.sent.filter((s) => s.command.startsWith("styles.") && s.command !== "styles.list").map((s) => s.command)).toEqual(["styles.create", "styles.modify"]));
    expect(t.sent.find((s) => s.command === "styles.create")!.params).toEqual({ name: `${styleLabel("heading 1")} 2` });
    const modify = t.doc.cmd.mock.calls.find((c) => c[0] === "styles.modify")!;
    expect(t.sent.find((s) => s.command === "styles.modify")!.params).toMatchObject({ style: "StileNuovo", chr: { font: "Georgia", size: 13, bold: true, color: "AA0000" }, next: "StileNuovo" });
    expect(modify[2]).toMatchObject({ join: true });
  });

  it("cambiando lingua il vassoio dice le parole nuove, sulla stessa sezione e con l'attrezzo in mano", async () => {
    heard.clear();
    vi.stubGlobal("navigator", { language: "it-IT" });
    const t = setup({ tab: "draw", tool: "pen" });
    await loaded(t);
    t.ctx.state.set({ tool: "pen" });
    const tabs: (string | null)[] = [];
    t.ctx.state.subscribe((state) => tabs.push(state.tab));
    const name = () => t.root.querySelector(".dx-bar")!.getAttribute("aria-label");
    const undoName = () => t.root.querySelector('.dx-bar [data-c="undo"]')!.getAttribute("aria-label");
    const italian = [name(), undoName()];
    t.btn("undo").focus();

    speak("en-US");
    expect(t.root.querySelectorAll(".dx-bar")).toHaveLength(1);
    expect(t.root.firstElementChild?.classList.contains("dx-bar")).toBe(true);
    expect(name()).not.toBe(italian[0]);
    expect(undoName()).not.toBe(italian[1]);
    expect(t.ctx.state.get()).toMatchObject({ tab: "draw", tool: "pen" });
    expect(tabs.every((tab) => tab === "draw")).toBe(true);
    const undo = t.root.querySelector<HTMLElement>('.dx-bar [data-c="undo"]')!;
    expect(document.activeElement).toBe(undo);
    expect(undo.getAttribute("aria-disabled")).toBe("false");
    press(undo, "z", { ctrl: true });
    expect(t.doc.undo).toHaveBeenCalledTimes(1);

    t.handle.close();
    expect(heard.size).toBe(0);
    expect(t.root.querySelector(".dx-bar")).toBeNull();
  });

  it("in Lettura il vassoio lo dice al posto dei comandi", async () => {
    const t = setup();
    await loaded(t);
    t.ctx.state.set({ mode: "lettura" });
    await vi.waitFor(() => expect(t.bar.querySelector(".of-say")?.textContent).toContain(barText("reading")));
    t.ctx.state.set({ mode: "pagina" });
    await vi.waitFor(() => expect(t.bar.querySelector(".of-say")?.textContent ?? "").toBe(""));
  });

  it("Layout segna la carta di adesso e cambia solo ciò che si sceglie", async () => {
    const t = setup({ tab: "layout" });
    t.setEngine({ page: { ...PAGE, paper: "A5", margins: null } });
    await loaded(t);
    const choose = (id: string, label: string): Record<string, string | null> => {
      t.btn(id).click();
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      const checked = Object.fromEntries(items.map((el) => [el.textContent ?? "", el.getAttribute("aria-checked")]));
      items.find((el) => el.textContent?.includes(label))!.click();
      return checked;
    };
    // Margini di misura libera: nessuna voce è segnata.
    expect(Object.values(choose("marg", barText("marg.narrow")))).toEqual(["false", "false", "false", "false"]);
    expect(Object.values(choose("orient", barText("orient.landscape")))).toEqual(["true", "false"]);
    expect(Object.values(choose("paper", barText("paper.a4")))).toEqual(["false", "true", "false"]);
    // La carta che c'è già non si ridà: non farebbe che un passo di Annulla vuoto.
    choose("paper", barText("paper.a5"));
    await new Promise((done) => setTimeout(done));
    expect(t.sent).toEqual([
      { command: "layout.margins", params: { preset: "narrow" } },
      { command: "layout.orientation", params: { value: "landscape" } },
      { command: "layout.size", params: { name: "A4" } },
    ]);
  });

  it("una scelta del menu conta anche se la spunta è ancora quella di prima", async () => {
    const t = setup({ tab: "layout" });
    await loaded(t);
    // «Orizzontale» è appena passata, e il vassoio non l'ha ancora riletta.
    t.setEngine({ page: { ...PAGE, landscape: true } });
    t.btn("orient").click();
    const portrait = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')][0]!;
    expect(portrait.getAttribute("aria-checked")).toBe("true");
    portrait.click();
    await vi.waitFor(() => expect(t.sent).toEqual([{ command: "layout.orientation", params: { value: "portrait" } }]));
  });

  it("i passi vogliono una revisione nel documento, Accetta e Rifiuta il cursore sopra", async () => {
    const t = setup({ tab: "review" });
    await loaded(t);
    const off = () => ["rv-p", "rv-n", "rv-a", "rv-r", "rv-all"].filter((id) => t.btn(id).getAttribute("aria-disabled") === "true");
    expect(off()).toEqual(["rv-p", "rv-n", "rv-a", "rv-r", "rv-all"]);
    t.setEngine({ changes: 3 });
    t.select();
    await vi.waitFor(() => expect(off()).toEqual(["rv-a", "rv-r"]));
    t.setEngine({ changes: 3, change: true });
    t.select();
    await vi.waitFor(() => expect(off()).toEqual([]));
    for (const id of ["rv-p", "rv-n", "rv-a", "rv-r"]) t.btn(id).click();
    expect(t.sent.map((s) => s.command)).toEqual(["review.previousChange", "review.nextChange", "review.accept", "review.reject"]);
  });

  it("la sezione Tabella c'è solo col cursore in una cella", async () => {
    const t = setup();
    await loaded(t);
    const tab = () => t.bar.querySelector<HTMLElement>('.of-tab[data-sec="table"]');
    const seen = () => tab() !== null && !tab()!.hidden;
    expect(seen()).toBe(false);
    t.setEngine({ table: true });
    t.select();
    await vi.waitFor(() => expect(seen()).toBe(true));
    tab()!.click();
    await vi.waitFor(() => expect(t.btn("tr-b")).not.toBeNull());
    t.btn("tr-b").click();
    expect(t.sent).toEqual([{ command: "table.insertRowBelow" }]);
    t.setEngine({ table: false });
    t.select();
    await vi.waitFor(() => expect(seen()).toBe(false));
  });

  const CELLS = { merge: false, up: false, down: true, left: false, right: true, halve: true, split: true };

  it("righe e colonne si spostano dove il motore dice che c'è posto, dal vassoio, dal menu e dalla tastiera", async () => {
    const t = setup();
    t.setEngine({ table: true, cells: CELLS });
    await loaded(t);
    t.bar.querySelector<HTMLElement>('.of-tab[data-sec="table"]')!.click();
    await vi.waitFor(() => expect(t.btn("t-mv")).not.toBeNull());
    t.btn("t-mv").click();
    const entry = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.includes(name))!;
    await vi.waitFor(() => expect(entry(barText("row.down"))).toBeTruthy());
    expect(entry(barText("row.up")).getAttribute("aria-disabled")).toBe("true");
    entry(barText("row.down")).click();
    expect(t.sent).toEqual([{ command: "table.moveRow", params: { by: 1 } }]);

    const table = item(t.handle.offers.menu(null)!.context, "documenti.table");
    expect(item(table.items, "documenti.table.move.left").enabled).toBe(false);
    item(table.items, "documenti.table.move.right").run?.();
    expect(t.sent.slice(-1)[0]).toEqual({ command: "table.moveColumn", params: { by: 1 } });

    const press = (key: string) =>
      t.ime.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
    press("ArrowUp");
    expect(t.sent).toHaveLength(2);
    press("ArrowDown");
    expect(t.sent.slice(-1)[0]).toEqual({ command: "table.moveRow", params: { by: 1 } });
  });

  it("tenendo giù la freccia fino al bordo il rifiuto non si dice; un guasto e una divisione che non ci sta sì", async () => {
    const t = setup();
    t.setEngine({ table: true, cells: { ...CELLS, merge: true } });
    await loaded(t);
    notify.mockClear();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const refuse = (code: "disabled" | "params" | "failed" | "cells") => t.doc.cmd.mockRejectedValueOnce(new DocWorkerCallError({ code, message: "no" }));
    const told = async (act: () => void): Promise<unknown[]> => {
      const asked = t.doc.state.mock.calls.length;
      act();
      await vi.waitFor(() => expect(t.doc.state.mock.calls.length).toBeGreaterThan(asked));
      return notify.mock.calls.splice(0).map(([text]) => text);
    };
    const actions = t.handle.offers.actions()!;
    const move = () => void t.ime.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
    refuse("disabled");
    expect(await told(move)).toEqual([]);
    refuse("failed");
    expect(await told(move)).toEqual([barText("failed")]);
    refuse("disabled");
    expect(await told(() => actions.run("rich.table.merge"))).toEqual([barText("failed")]);
    // Le celle perse le dice la superficie, una volta per tutti.
    refuse("cells");
    expect(await told(() => actions.run("rich.table.merge"))).toEqual([]);
    refuse("params");
    expect(await told(() => actions.run("rich.table.split"))).toEqual([barText("cells.full")]);
    refuse("failed");
    expect(await told(() => actions.run("rich.table.split"))).toEqual([barText("failed")]);
  });

  it("Ctrl+Maiusc+Invio interrompe la colonna, come nell'editor di prima", async () => {
    const t = setup();
    await loaded(t);
    t.ime.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(t.sent).toEqual([{ command: "text.columnBreak" }]);
  });

  it("Ctrl+] e Ctrl+[ mandano al motore il passo e l'elenco delle misure, come azioni e da tastiera", async () => {
    const t = setup();
    await loaded(t);
    // Con lo stato ancora da rileggere i parametri arrivano al turno del comando.
    const steps = (): Promise<unknown[]> =>
      Promise.all(t.sent.splice(0).map(async ({ command, params, extra }) => {
        const { decide } = (extra ?? {}) as DxCommandExtra;
        return [command, ((decide ? await decide(t.ctx.doc) : params) as { sizes: number[] }).sizes];
      }));
    const sizes = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72, 96];
    // Una misura sola o tante: il passo lo fa sempre il motore, da quella vera.
    for (const now of [20, null]) {
      t.setEngine({ format: { size: now } });
      t.select();
      await vi.waitFor(() => expect(t.handle.offers.actions()!.state("rich.font.grow").enabled).toBe(true));
      expect(press(t.ime, "]", { ctrl: true }).defaultPrevented).toBe(true);
      press(t.ime, "[", { ctrl: true });
      t.handle.offers.actions()!.run("rich.font.shrink");
      expect(await steps()).toEqual([["format.growFont", sizes], ["format.shrinkFont", sizes], ["format.shrinkFont", sizes]]);
    }
    // Sulla tastiera italiana la quadra aperta sta sul tasto «è».
    t.ime.dispatchEvent(new KeyboardEvent("keydown", { key: "è", code: "BracketLeft", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(await steps()).toEqual([["format.shrinkFont", sizes]]);
    t.ctx.state.set({ mode: "lettura" });
    expect(press(t.ime, "]", { ctrl: true }).defaultPrevented).toBe(false);
    t.ctx.state.set({ mode: "pagina", readonly: true });
    expect(press(t.ime, "[", { ctrl: true }).defaultPrevented).toBe(false);
    expect(t.handle.offers.actions()!.state("rich.font.grow").enabled).toBe(false);
    expect(await steps()).toEqual([]);
  });

  it("le celle si uniscono da due in su e si dividono senza mischiarne il testo", async () => {
    const t = setup();
    t.setEngine({ table: true, cells: CELLS });
    await loaded(t);
    t.bar.querySelector<HTMLElement>('.of-tab[data-sec="table"]')!.click();
    await vi.waitFor(() => expect(t.btn("t-mg")).not.toBeNull());
    expect(t.btn("t-mg").getAttribute("aria-disabled")).toBe("true");
    t.setEngine({ table: true, cells: { ...CELLS, merge: true, halve: false } });
    t.select();
    await vi.waitFor(() => expect(t.btn("t-mg").getAttribute("aria-disabled")).not.toBe("true"));
    t.btn("t-mg").click();
    expect(t.sent).toEqual([{ command: "table.merge" }]);
    const actions = t.handle.offers.actions()!;
    actions.run("rich.table.split");
    expect(t.sent.slice(-1)[0]).toEqual({ command: "table.split", params: { columns: 2, rows: 1, mergeFirst: false } });
    // Una scelta che esce dalla tabella non si unisce né si divide, da nessuna parte.
    t.setEngine({ table: true, cells: { merge: false, up: false, down: false, left: false, right: false, halve: false, split: false } });
    t.select();
    await vi.waitFor(() => expect(t.btn("t-sp").getAttribute("aria-disabled")).toBe("true"));
    expect(actions.state("rich.table.split").enabled).toBe(false);
    const table = item(t.handle.offers.menu(null)!.context, "documenti.table");
    expect(item(table.items, "documenti.table.split").enabled).toBe(false);
  });

  it("la sezione Oggetto c'è con un oggetto scelto, con le voci del suo tipo", async () => {
    const t = setup();
    await loaded(t);
    const tab = () => t.bar.querySelector<HTMLElement>('.of-tab[data-sec="obj"]');
    const seen = () => tab() !== null && !tab()!.hidden;
    const shown = (id: string) => {
      const b = t.btn(id);
      return b !== null && !b.hidden && b.closest("[data-gone]") === null && !b.hasAttribute("data-gone");
    };
    expect(seen()).toBe(false);
    t.ctx.state.set({ selectedObject: "x", chosen: { kind: "image", wrap: "square", drawing: false, count: 1 } });
    await vi.waitFor(() => expect(seen()).toBe(true));
    tab()!.click();
    await vi.waitFor(() => expect(t.btn("ow-square")).not.toBeNull());
    // Un'immagine: il testo intorno e il testo alternativo, non i colori né il disegno.
    expect(t.btn("ow-square").getAttribute("aria-pressed")).toBe("true");
    expect(shown("o-alt")).toBe(true);
    expect(shown("o-fill")).toBe(false);
    expect(shown("o-ed")).toBe(false);
    t.btn("ow-square").click();
    t.btn("ow-front").click();
    expect(t.sent).toEqual([{ command: "arrange.wrap", params: { wrap: "inFrontOfText" } }]);
    const asked: string[] = [];
    t.ctx.bus.on("object:alt", () => asked.push("alt"));
    t.ctx.bus.on("object:remove", () => asked.push("remove"));
    t.ctx.bus.on("drawing:open", ({ id }) => asked.push(`drawing ${id}`));
    t.btn("o-alt").click();
    t.btn("o-x").click();
    // Un disegno di Fub si modifica accanto; una forma ha riempimento e contorno.
    t.ctx.state.set({ chosen: { kind: "shape", wrap: "inline", drawing: true, count: 1 } });
    await vi.waitFor(() => expect(shown("o-fill")).toBe(true));
    expect(shown("o-line")).toBe(true);
    t.btn("o-ed").click();
    expect(asked).toEqual(["alt", "remove", "drawing x"]);
    t.ctx.state.set({ selectedObject: null, chosen: null });
    await vi.waitFor(() => expect(seen()).toBe(false));
  });

  it("il pulsante dello zoom dice il numero del riquadro e lo apre, anche in sola lettura", async () => {
    const t = setup({ readonly: true, zoomShown: 0.8 });
    await vi.waitFor(() => expect(t.doc.state).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 40));
    const opened: HTMLElement[] = [];
    t.ctx.bus.on("zoom:open", ({ anchor }) => opened.push(anchor));
    expect(t.btn("zoom").textContent).toContain("80%");
    const asked = t.doc.state.mock.calls.length;
    t.ctx.state.set({ zoomShown: 1.25 });
    expect(t.btn("zoom").textContent).toContain("125%");
    await new Promise((r) => setTimeout(r, 40));
    expect(t.doc.state.mock.calls.length).toBe(asked);
    t.btn("zoom").click();
    expect(opened).toEqual([t.btn("zoom")]);
    t.ctx.state.set({ broken: true });
    expect(t.btn("zoom").getAttribute("aria-disabled")).toBe("true");
    expect(t.btn("zoom").textContent).not.toContain("%");
  });

  it("le azioni per la shell hanno gli id dell'editor ricco e lo stesso stato", async () => {
    const t = setup();
    t.setEngine({ format: { bold: true } });
    await loaded(t);
    const actions = t.handle.offers.actions()!;
    expect(actions.state("markdown.bold")).toEqual({ enabled: true, active: true });
    expect(actions.state("rich.align.left")).toEqual({ enabled: true, active: true });
    expect(actions.state("text.undo")).toEqual({ enabled: true, active: null });
    expect(actions.chord("markdown.bold")).toBe("Mod-b");
    expect(actions.has("rich.table")).toBe(false);
    expect(actions.run("rich.line.2")).toBe(true);
    expect(t.sent).toEqual([{ command: "para.lineSpacing", params: { value: 2 } }]);
    expect(actions.run("text.undo")).toBe(true);
    expect(t.doc.undo).toHaveBeenCalledWith(-1);
    t.ctx.state.set({ readonly: true });
    expect(actions.state("markdown.bold").enabled).toBe(false);
    expect(actions.run("markdown.bold")).toBe(false);
  });

  it("le scorciatoie col fuoco nel documento, non nei campi né nel vassoio né in sola lettura", async () => {
    const t = setup();
    await loaded(t);
    expect(press(t.scroller, "b", { ctrl: true }).defaultPrevented).toBe(true);
    expect(press(t.scroller, "f", { ctrl: true, alt: true }).defaultPrevented).toBe(true);
    expect(t.sent).toEqual([{ command: "format.bold" }, { command: "references.footnote", params: {} }]);
    const field = document.createElement("input");
    t.root.append(field);
    expect(press(field, "b", { ctrl: true }).defaultPrevented).toBe(false);
    expect(press(t.btn("i"), "i", { ctrl: true }).defaultPrevented).toBe(false);
    // Chi scrive ha il fuoco nel campo nascosto: lì valgono come nel documento.
    expect(press(t.ime, "b", { ctrl: true }).defaultPrevented).toBe(true);
    expect(t.sent.splice(2)).toEqual([{ command: "format.bold" }]);
    t.ctx.state.set({ readonly: true });
    expect(press(t.scroller, "b", { ctrl: true }).defaultPrevented).toBe(false);
    expect(t.sent).toHaveLength(2);
  });

  it("Ctrl+Z col fuoco nel vassoio annulla nel documento", async () => {
    const t = setup();
    await loaded(t);
    expect(press(t.btn("b"), "z", { ctrl: true }).defaultPrevented).toBe(true);
    expect(t.doc.undo).toHaveBeenCalledWith(-1);
  });

  it("Registra acceso si vede nella banda di stato", async () => {
    const t = setup();
    await loaded(t);
    expect(t.handle.offers.status()).toEqual([]);
    t.setEngine({ track: true });
    t.select();
    await vi.waitFor(() => expect(t.handle.offers.status().map((s) => s.id)).toEqual(["tracking"]));
  });

  it("Disegna: «Nascondi l'inchiostro» vuole dei segni, si accende quando sono nascosti e lo chiede alla parte «ink»", async () => {
    const t = setup({ tab: "draw" });
    const asked: number[] = [];
    t.ctx.bus.on("ink:hide", () => asked.push(1));
    await loaded(t);
    expect(t.btn("k-hide").getAttribute("aria-disabled")).toBe("true");
    t.setEngine({ ink: { any: true, hidden: false, auto: false } });
    t.select();
    await vi.waitFor(() => expect(t.btn("k-hide").getAttribute("aria-disabled")).toBe("false"));
    expect(t.btn("k-hide").getAttribute("aria-pressed")).toBe("false");
    t.btn("k-hide").click();
    expect(asked).toEqual([1]);
    expect(t.sent.filter((each) => each.command === "review.hideInk")).toEqual([]);
    // Nascosto, si riaccende anche se il motore non ne vede più (l'inchiostro nascosto non si tocca).
    t.setEngine({ ink: { any: false, hidden: true, auto: false } });
    t.select();
    await vi.waitFor(() => expect(t.btn("k-hide").getAttribute("aria-pressed")).toBe("true"));
    expect(t.btn("k-hide").getAttribute("aria-disabled")).toBe("false");
  });

  it("Disegna: Riproduci, Trasforma in forma e Forma automatica vanno alla parte «ink»; Riproduci si accende mentre suona", async () => {
    const t = setup({ tab: "draw" });
    const asked: string[] = [];
    for (const type of ["ink:replay", "ink:shapes", "ink:auto"] as const) t.ctx.bus.on(type, () => asked.push(type));
    await loaded(t);
    expect(t.btn("k-play").getAttribute("aria-disabled")).toBe("true");
    expect(t.btn("k-shape").getAttribute("aria-disabled")).toBe("true");
    expect(t.btn("k-auto").getAttribute("aria-disabled")).toBe("false");
    t.setEngine({ ink: { any: true, hidden: false, auto: true } });
    t.select();
    await vi.waitFor(() => expect(t.btn("k-play").getAttribute("aria-disabled")).toBe("false"));
    expect(t.btn("k-shape").getAttribute("aria-disabled")).toBe("false");
    expect(t.btn("k-auto").getAttribute("aria-pressed")).toBe("true");
    t.btn("k-play").click();
    t.btn("k-shape").click();
    t.btn("k-auto").click();
    expect(asked).toEqual(["ink:replay", "ink:shapes", "ink:auto"]);
    expect(t.sent.filter((each) => each.command.startsWith("draw."))).toEqual([]);
    t.ctx.state.set({ inkPlay: true });
    await vi.waitFor(() => expect(t.btn("k-play").getAttribute("aria-pressed")).toBe("true"));
  });

  it("Registra non manda il comando da sé: lo chiede al pannello delle revisioni, che chiede chi firma", async () => {
    const t = setup({ tab: "review" });
    const asked: boolean[] = [];
    t.ctx.bus.on("track:set", ({ on }) => asked.push(on));
    await loaded(t);
    t.btn("track").click();
    t.setEngine({ track: true });
    t.select();
    await vi.waitFor(() => expect(t.btn("track").getAttribute("aria-pressed")).toBe("true"));
    t.btn("track").click();
    expect(asked).toEqual([true, false]);
    expect(t.sent.filter((each) => each.command === "review.trackChanges")).toEqual([]);
  });

  it("Inserisci: la griglia mette la tabella della misura scelta, anche con le frecce e Invio", async () => {
    const t = setup({ tab: "insert" });
    await loaded(t);
    t.btn("table").click();
    const cells = [...document.querySelectorAll<HTMLElement>(".of-tgg i")];
    expect(cells).toHaveLength(48);
    // Si parte da 3×3, come nel simulatore; il passaggio del puntatore misura.
    expect(document.querySelector(".of-tgs")?.textContent).toBe(barText("table.size.n.n", { r: 3, c: 3 }));
    cells[8 + 4]!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    expect(document.querySelectorAll(".of-tgg i[data-on]")).toHaveLength(10);
    cells[8 + 4]!.click();
    expect(t.sent).toEqual([{ command: "insert.table", params: { rows: 2, cols: 5 } }]);
    expect(document.querySelector(".of-tgg")).toBeNull();
    t.btn("table").click();
    const pop = document.querySelector<HTMLElement>(".of-tg")!;
    // Le frecce arrivano alla griglia: il fuoco è lì, non rimasto nel testo.
    expect(document.activeElement).toBe(pop);
    press(pop, "ArrowUp");
    press(pop, "ArrowLeft");
    press(pop, "ArrowLeft");
    expect(pop.querySelector(".of-tgs")?.textContent).toBe(barText("table.size.n.1", { r: 2, c: 1 }));
    press(pop, "Enter");
    expect(t.sent[1]).toEqual({ command: "insert.table", params: { rows: 2, cols: 1 } });
  });

  it("Inserisci: una forma dal suo menu, una casella di testo, coi colori e le misure del simulatore", async () => {
    const t = setup({ tab: "insert" });
    await loaded(t);
    t.btn("shape").click();
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((el) => el.textContent?.trim())).toEqual(
      ["sh.rect", "sh.round", "sh.ellipse", "sh.line", "sh.arrow", "sh.star"].map((k) => barText(k as never)),
    );
    items[1]!.click();
    t.btn("shape").click();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')][3]!.click();
    t.btn("shape").click();
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')][4]!.click();
    t.btn("box").click();
    expect(t.sent).toEqual([
      { command: "insert.shape", params: { kind: "roundedRectangle", width: 120, height: 80, fill: "DCE8F8", stroke: "2563C9" } },
      { command: "insert.shape", params: { kind: "line", width: 140, height: 36, stroke: "2563C9" } },
      // La freccia del simulatore è una linea con la punta: `arrow` nel motore è la freccia piena.
      { command: "insert.shape", params: { kind: "line", width: 140, height: 36, stroke: "2563C9", arrow: "end" } },
      { command: "insert.textBox", params: { width: 160 } },
    ]);
  });

  it("Inserisci: l'equazione si mette e il suo modulo la cambia mentre si scrive, un passo per volta", async () => {
    const t = setup({ tab: "insert" });
    await loaded(t);
    t.btn("eq").click();
    await vi.waitFor(() => expect(document.querySelector(".dx-eqf textarea")).not.toBeNull());
    expect(t.sent[0]).toEqual({ command: "insert.equation", params: { latex: "a^2 + b^2 = c^2", edit: false } });
    const area = document.querySelector<HTMLTextAreaElement>(".dx-eqf textarea")!;
    area.value = "x^2";
    area.dispatchEvent(new Event("input"));
    area.value = "x^2 + 1";
    area.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(t.sent[t.sent.length - 1]).toEqual({ command: "equation.set", params: { latex: "x^2 + 1" }, extra: { join: true } }));
    // Gli aggiornamenti della formula si uniscono in un passo di Annulla.
    const sets = t.doc.cmd.mock.calls.filter(([command]) => command === "equation.set");
    expect(sets.every(([, , opts]) => (opts as { join?: boolean } | undefined)?.join === true)).toBe(true);
    // Un tasto con segnaposto mette la parte scelta nel primo.
    area.setSelectionRange(0, 3);
    document.querySelector<HTMLElement>('.dx-eqf [data-ins*="frac"]')!.click();
    expect(area.value.startsWith("\\frac{x^2}{")).toBe(true);
    press(area, "Enter");
    expect(document.querySelector(".dx-eqf")).toBeNull();
  });

  const linkInput = () => document.querySelector<HTMLInputElement>(".of-pop.of-form .of-in")!;
  const pop = (x: string) => document.querySelector<HTMLElement>(`.of-pop [data-x="${x}"]`)!;

  it("Inserisci: il link senza testo scelto entra col suo indirizzo per testo; uno schema che Fub non segue no", async () => {
    const t = setup({ tab: "insert" });
    await loaded(t);
    expect(t.btn("img")).toBeNull();
    expect(t.btn("draw")).toBeNull();
    t.btn("link").click();
    await found(".of-pop.of-form .of-in");
    expect(pop("rm")).toBeNull();
    expect(pop("ok").textContent).toBe(barText("link.set"));
    pop("ok").click();
    expect(t.sent).toEqual([]);
    linkInput().value = "javascript:alert(1)";
    pop("ok").click();
    expect(t.sent).toEqual([]);
    expect(document.querySelector('.of-pop [role="alert"]')!.textContent).toBe(barText("link.wrong"));
    linkInput().value = "Mostra di primavera";
    press(linkInput(), "Enter");
    expect(t.sent).toEqual([{ command: "insert.link", params: { url: "Mostra di primavera", text: "Mostra di primavera" } }]);
    expect(document.querySelector(".of-pop")).toBeNull();
  });

  it("chi chiude Fub si ferma su un indirizzo non confermato; Esc lo lascia", async () => {
    const t = setup({ tab: "insert" });
    await loaded(t);
    t.btn("link").click();
    await found(".of-pop.of-form .of-in");
    expect(fieldsHold()).toBe(false);
    linkInput().value = "www.example.org";
    expect(await commitFields()).toEqual([{ doc: barText("link"), reason: expect.stringContaining("non è ancora confermato") }]);
    expect(linkInput().value).toBe("www.example.org");
    expect(document.activeElement).toBe(linkInput());
    press(linkInput(), "Escape");
    expect(document.querySelector(".of-pop")).toBeNull();
    expect(fieldsHold()).toBe(false);
    expect(t.sent).toEqual([]);
  });

  it("il link sotto il cursore si cambia o si toglie intero, da Ctrl+K come dal pulsante", async () => {
    const t = setup({ tab: "insert" });
    const start: DocPos = { story: "body", path: [0], off: 3 };
    const end: DocPos = { story: "body", path: [0], off: 9 };
    const selection = { anchor: start, focus: end };
    t.setEngine({ link: { url: "https://fub.app/", start, end } });
    await loaded(t);
    expect(t.btn("link").getAttribute("aria-pressed")).toBe("true");
    expect(t.handle.offers.actions()!.state("rich.link")).toEqual({ enabled: true, active: true });
    expect(press(t.scroller, "k", { ctrl: true }).defaultPrevented).toBe(true);
    await found(".of-pop.of-form .of-in");
    expect(linkInput().value).toBe("https://fub.app/");
    linkInput().value = "www.example.org";
    pop("ok").click();
    t.btn("link").click();
    await found('.of-pop [data-x="rm"]');
    pop("rm").click();
    expect(t.sent).toEqual([
      { command: "insert.link", params: { url: "https://www.example.org" }, extra: { selection, stay: true } },
      { command: "insert.removeLink", extra: { selection, stay: true } },
    ]);
  });

  it("Inserisci: un'immagine del vault entra e il testo le gira attorno, nello stesso passo di Annulla", async () => {
    const read = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
    const pick = vi.fn(async (): Promise<string | null> => "Foto/barche.png");
    const t = setup({ tab: "insert" }, { images: { pick, read } });
    await loaded(t);
    const after = { story: "body", path: [0], off: 3 };
    const plain = t.doc.cmd.getMockImplementation() as (command: string, params?: unknown, extra?: unknown) => Promise<DocCommandOutcome>;
    t.doc.cmd.mockImplementation(async (command: string, params?: unknown, extra?: unknown) => ({ ...(await plain(command, params, extra)), selection: { anchor: after, focus: after } }));
    t.btn("img").click();
    await vi.waitFor(() => expect(t.sent).toHaveLength(2));
    expect(read).toHaveBeenCalledWith("../Foto/barche.png", "Documenti/Lettera.docx", expect.any(Number));
    expect(t.sent).toEqual([
      { command: "insert.picture", params: { data: "AQID" } },
      { command: "arrange.wrap", params: { wrap: "square" }, extra: { join: true, onlyIf: expect.any(Promise), selection: expect.any(Function) } },
    ]);
    // Dove sta l'immagine si sa quando è entrata: il testo prima del cursore.
    const wrap = t.sent[1]!.extra as { onlyIf: Promise<boolean>; selection: () => unknown };
    expect(await wrap.onlyIf).toBe(true);
    expect(wrap.selection()).toEqual({ anchor: { ...after, off: 0 }, focus: after });
    // Chi chiude l'elenco senza scegliere non cambia niente.
    pick.mockResolvedValueOnce(null);
    t.btn("img").click();
    await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(t.sent).toHaveLength(2);
  });

  it("Inserisci: in una cella l'immagine sta nella riga, e l'avviso non dice di trascinarla", async () => {
    const t = setup({ tab: "insert" }, { images: { pick: async () => "Foto/barche.png", read: async () => new Blob([new Uint8Array([1])]) } });
    await loaded(t);
    const plain = t.doc.cmd.getMockImplementation() as (command: string, params?: unknown, extra?: unknown) => Promise<DocCommandOutcome>;
    for (const [path, said] of [[[0], "trascinala per spostarla"], [[1, 0, 0, 0], "si sposta col testo"]] as const) {
      const after = { story: "body", path: [...path], off: 3 };
      // Come il motore: un comando senza più la sua selezione si salta.
      t.doc.cmd.mockImplementation(async (command: string, params?: unknown, extra?: unknown) => {
        const { onlyIf, selection } = (extra ?? {}) as { onlyIf?: Promise<boolean>; selection?: () => unknown };
        await onlyIf;
        if (command === "arrange.wrap" && selection?.() === null) throw new DocCommandSkipped(command);
        return { ...(await plain(command, params, extra)), selection: { anchor: after, focus: after } } as DocCommandOutcome;
      });
      notify.mockClear();
      t.btn("img").click();
      await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce());
      expect(notify.mock.calls[0]![0]).toContain(said);
    }
  });

  it("Oggetto: fuori dal corpo il testo intorno non si cambia, col motivo del menu del tasto destro", async () => {
    const t = setup();
    await loaded(t);
    const pos = { story: { part: 7 }, path: [0], off: 0 } as unknown as DocPos;
    const where = vi.spyOn(t.ctx.pane, "selection").mockReturnValue({ anchor: pos, focus: { ...pos, off: 3 } });
    t.ctx.state.set({ selectedObject: "x", chosen: { kind: "image", wrap: "inline", drawing: false, count: 1 } });
    await vi.waitFor(() => expect(t.bar.querySelector<HTMLElement>('.of-tab[data-sec="obj"]')?.hidden).toBe(false));
    t.bar.querySelector<HTMLElement>('.of-tab[data-sec="obj"]')!.click();
    await vi.waitFor(() => expect(t.btn("ow-square")).not.toBeNull());
    notify.mockClear();
    t.btn("ow-square").click();
    expect(t.sent).toEqual([]);
    expect(notify.mock.calls).toEqual([["Fuori dal testo della pagina un oggetto sta in linea col testo."]]);
    // Anche se fuori dal corpo è uno solo degli scelti; tornare nella riga si può sempre.
    where.mockReturnValue(SEL);
    const also = vi.spyOn(t.ctx.pane, "also").mockReturnValue([pos]);
    t.btn("ow-front").click();
    expect(t.sent).toEqual([]);
    also.mockReturnValue([]);
    t.btn("ow-front").click();
    where.mockReturnValue({ anchor: pos, focus: pos });
    t.ctx.state.set({ chosen: { kind: "image", wrap: "square", drawing: false, count: 1 } });
    t.btn("ow-inline").click();
    expect(t.sent.map(({ params }) => params)).toEqual([{ wrap: "inFrontOfText" }, { wrap: "inline" }]);
  });

  it("Inserisci: il disegno si prende dal vault o si fa nuovo sulla pagina", async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"></svg>';
    const list = async () => Array.from({ length: 10 }, (_, i) => ({ id: `Disegni/d${i}.svg`, name: `d${i}` }));
    const pick = vi.fn(async () => null);
    const t = setup({ tab: "insert" }, { images: { pick: async () => null, read: async () => new Blob([svg]) }, drawings: { list, pick } });
    const setDrawing = vi.fn(async (what: Promise<unknown>) => void (await what));
    (t.doc as unknown as { setDrawing: unknown }).setDrawing = setDrawing;
    await loaded(t);
    const born = vi.fn();
    t.ctx.bus.on("drawing:new", born);
    const items = () => [...document.querySelectorAll<HTMLElement>(".of-pop button")];
    t.btn("draw").click();
    await vi.waitFor(() => expect(items()).toHaveLength(10));
    items()[0]!.click();
    await vi.waitFor(() => expect(setDrawing).toHaveBeenCalledOnce());
    expect(await setDrawing.mock.calls[0]![0]).toMatchObject({ svg, w: 220, h: 110, alt: "d0" });
    t.btn("draw").click();
    await vi.waitFor(() => expect(items()).toHaveLength(10));
    items()[8]!.click();
    expect(pick).toHaveBeenCalledOnce();
    t.btn("draw").click();
    await vi.waitFor(() => expect(items()).toHaveLength(10));
    items()[9]!.click();
    expect(born).toHaveBeenCalledOnce();
  });

  it("la misura di un disegno: 220 di larghezza, al più 320 di altezza", () => {
    expect(drawingBox({ w: 400, h: 200 })).toEqual({ w: 220, h: 110 });
    expect(drawingBox({ w: 100, h: 400 })).toEqual({ w: 80, h: 320 });
    expect(drawingBox(null)).toEqual({ w: 220, h: 165 });
  });

  it("«Modifica l'equazione» apre la formula di adesso: il primo cambiamento è un passo suo, i seguenti gli si uniscono", async () => {
    const t = setup();
    await loaded(t);
    t.ctx.state.set({ selectedObject: "e", chosen: { kind: "equation", wrap: "inline", drawing: false, count: 1 } });
    await vi.waitFor(() => expect(t.bar.querySelector<HTMLElement>('.of-tab[data-sec="obj"]')?.hidden).toBe(false));
    // Dall'oggetto (Invio o doppio clic) come dal pulsante.
    t.ctx.bus.emit("equation:open");
    const area = (await found(".dx-eqf textarea")) as HTMLTextAreaElement;
    expect(area.value).toBe("x^2");
    for (const latex of ["x^3", "x^4"]) {
      area.value = latex;
      area.dispatchEvent(new Event("input"));
      await vi.waitFor(() => expect(t.sent[t.sent.length - 1]!.params).toEqual({ latex }));
    }
    expect(t.sent).toEqual([
      { command: "equation.get", extra: { stay: true } },
      { command: "equation.set", params: { latex: "x^3" }, extra: { stay: true } },
      { command: "equation.set", params: { latex: "x^4" }, extra: { join: true, stay: true } },
    ]);
  });

  it("smontato, il vassoio se ne va e non chiede più niente", async () => {
    const t = setup();
    await loaded(t);
    t.handle.close();
    expect(t.root.querySelector(".dx-bar")).toBeNull();
    const asked = t.doc.state.mock.calls.length;
    t.select();
    await new Promise((r) => setTimeout(r, 40));
    expect(t.doc.state.mock.calls.length).toBe(asked);
    expect(t.handle.offers.actions()).toBeNull();
  });
});

describe("il menu del tasto destro (T27)", () => {
  it("dà gli appunti, il formato, lo stile, il paragrafo, cosa inserire e trova", async () => {
    const t = setup();
    await loaded(t);
    const menu = t.handle.offers.menu({ x: 10, y: 10 })!;
    expect(menu.target.kind).toBe("selection");
    expect(menu.clipboard?.offers).toEqual({ cut: true, copy: true, paste: true, "paste-plain": true, "select-all": true });
    expect(menu.format).toContain("markdown.bold");
    expect(menu.edit?.map((entry) => (typeof entry === "string" ? entry : entry.id))).toEqual(["documenti.style", "rich.align.menu", "rich.indent.menu"]);
    expect(menu.insert).toContain("rich.comment");
    item(menu.insert, "documenti.footnote").run?.();
    item(menu.tail, "documenti.find").run?.();
    expect(t.sent.slice(-1)[0]).toEqual({ command: "references.footnote", params: {} });
    expect(menu.context).toBeUndefined();
    expect(menu.miniBar).toBe(false);
  });

  it("lo stile viene dal documento, solo quelli di paragrafo della galleria", async () => {
    const t = setup();
    await loaded(t);
    const styles = await item(t.handle.offers.menu(null)!.edit, "documenti.style").load!();
    expect(styles.map((entry) => (typeof entry === "string" ? entry : entry.label))).toEqual([styleLabel("Normal"), styleLabel("heading 1")]);
    (styles[1] as SurfaceMenuItem).run?.();
    expect(t.sent.slice(-1)[0]).toEqual({ command: "para.style", params: { style: "Heading1" } });
  });

  it("su una revisione e in una cella le voci di ciò che sta al cursore, spente dove il motore non le fa", async () => {
    const t = setup();
    t.setEngine({ change: true, table: true, disabled: ["table.deleteColumn"] });
    await loaded(t);
    const menu = t.handle.offers.menu(null)!;
    expect(menu.target.kind).toBe("table");
    item(menu.context, "documenti.review.accept").run?.();
    expect(t.sent.slice(-1)[0]).toEqual({ command: "review.accept" });
    const table = item(menu.context, "documenti.table");
    expect(item(table.items, "documenti.table.column.delete").enabled).toBe(false);
    item(table.items, "documenti.table.row.below").run?.();
    expect(t.sent.slice(-1)[0]).toEqual({ command: "table.insertRowBelow" });
  });

  it("in sola lettura si copia e si cerca, senza scrivere; senza selezione non si copia", async () => {
    const t = setup({ readonly: true });
    t.setEngine({ selection: false, change: true });
    await vi.waitFor(() => expect(t.doc.state).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    const menu = t.handle.offers.menu(null)!;
    expect(menu.target.kind).toBe("text");
    expect(menu.clipboard?.offers).toEqual({ cut: false, copy: false, paste: false, "paste-plain": false, "select-all": true });
    expect(menu.format).toBeUndefined();
    expect(menu.insert).toBeUndefined();
    expect(item(menu.context, "documenti.review.accept").enabled).toBe(false);
    expect(menu.tail).toHaveLength(1);
  });

  it("col file che non si apre non c'è menu", async () => {
    const t = setup({ broken: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.handle.offers.menu(null)).toBeNull();
  });

  it("gli appunti del menu li fa la parte che scrive: copia, incolla e seleziona tutto", async () => {
    const t = setup();
    t.handle.mountParts([{ name: "clipboard", mount: (ctx) => mountClipboard(ctx, () => {}) }]);
    const written: string[][] = [];
    const rich: RichClipboard = {
      write: async (content) => {
        written.push(Object.keys(content));
      },
      read: async () => [{ types: ["text/plain", "text/html"], getType: async (type) => new Blob([type === "text/html" ? "<b>ciao</b>" : "ciao"], { type }) }],
      supports: () => true,
    };
    const undeclare = declareClipboard(async () => {}, rich);
    try {
      await loaded(t);
      const clipboard = t.handle.offers.menu(null)!.clipboard!;
      clipboard.run("copy");
      await vi.waitFor(() => expect(written).toEqual([["text/plain", "text/html"]]));
      expect(t.sent.slice(-1)[0]).toMatchObject({ command: "edit.copy" });
      // La copia è arrivata negli appunti: da qui si incolla ciò che c'è lì.
      await new Promise((r) => setTimeout(r, 0));
      clipboard.run("paste");
      await vi.waitFor(() => expect(t.sent.slice(-1)[0]).toEqual({ command: "edit.paste", params: { text: "ciao", html: "<b>ciao</b>", privateClipboard: false } }));
      clipboard.run("paste-plain");
      await vi.waitFor(() => expect(t.sent.slice(-1)[0]).toEqual({ command: "edit.paste", params: { text: "ciao", privateClipboard: false } }));
      clipboard.run("select-all");
      expect(t.sent.slice(-1)[0]).toEqual({ command: "select.all" });
      expect(document.activeElement).toBe(t.ime);
    } finally {
      undeclare();
    }
  });

  it("in sola lettura l'incolla del menu non scrive", async () => {
    const t = setup({ readonly: true });
    t.handle.mountParts([{ name: "clipboard", mount: (ctx) => mountClipboard(ctx, () => {}) }]);
    const read = vi.fn(async () => []);
    const undeclare = declareClipboard(async () => {}, { write: async () => {}, read, supports: () => true });
    try {
      t.ctx.bus.emit("clipboard:run", { op: "paste" });
      await new Promise((r) => setTimeout(r, 0));
      expect(read).not.toHaveBeenCalled();
      expect(t.sent.filter((each) => each.command === "edit.paste")).toEqual([]);
    } finally {
      undeclare();
    }
  });
});

describe("i nomi degli stili di Word", () => {
  it("si leggono nella lingua della shell, anche intestazione e piè di pagina", () => {
    expect(styleLabel("Normal")).toBe(barText("style.Normal"));
    expect(styleLabel("Header")).toBe(barText("style.Header"));
    expect(styleLabel("Footer")).toBe(barText("style.Footer"));
    expect(styleLabel("Lettera")).toBe("Lettera");
  });

  it("intestazione e piè: accesi se ci sono, il modulo li accende e ci scrive senza portarci il cursore", async () => {
    const t = setup({ tab: "layout" });
    t.setEngine({ page: { ...PAGE, footer: { text: null } } });
    await loaded(t);
    expect(t.btn("head").getAttribute("aria-pressed")).toBe("false");
    expect(t.btn("foot").getAttribute("aria-pressed")).toBe("true");

    t.btn("head").click();
    const form = document.querySelector<HTMLElement>(".of-pop.of-form")!;
    const tog = form.querySelector<HTMLElement>('.tog[role="switch"]')!;
    const input = form.querySelector<HTMLInputElement>("input.of-in")!;
    expect(tog.getAttribute("aria-checked")).toBe("false");
    expect(form.querySelector(".of-note")?.textContent).toBe(barText("band.note.head"));
    tog.click();
    expect(t.sent[t.sent.length - 1]).toEqual({ command: "insert.header", params: { text: "" }, extra: { stay: true } });

    // Ciò che si scrive va al motore dopo una pausa, i tasti dopo il primo nello stesso passo di Annulla.
    input.value = "Rel";
    input.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(t.sent[t.sent.length - 1]).toEqual({ command: "insert.header", params: { text: "Rel" }, extra: { stay: true, join: false } }));
    input.value = "Relazione";
    input.dispatchEvent(new Event("input"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(document.querySelector(".of-pop")).toBeNull();
    expect(t.sent[t.sent.length - 1]).toEqual({ command: "insert.header", params: { text: "Relazione" }, extra: { stay: true, join: true } });

    // Un piè col formato suo non ha il campo: si modifica sulla pagina, quella del cursore.
    t.btn("foot").click();
    const own = document.querySelector<HTMLElement>(".of-pop.of-form")!;
    expect(own.querySelector("input")).toBeNull();
    expect(own.querySelector(".of-note")?.textContent).toBe(barText("band.note.foot") + barText("band.own"));
    own.querySelector<HTMLElement>('[data-x="page"]')!.click();
    await vi.waitFor(() => expect(t.ctx.state.get().hf).toBe(true));
    expect(t.sent[t.sent.length - 1]).toEqual({ command: "insert.editFooter", params: { page: 1 } });
    // La pagina è quella del cursore al turno, anche per il motore.
    expect(await (t.doc.cmd.mock.calls.slice(-1)[0]![2] as { page: () => Promise<number> }).page()).toBe(1);

    t.btn("foot").click();
    document.querySelector<HTMLElement>('.of-pop .tog[role="switch"]')!.click();
    expect(t.sent[t.sent.length - 1]).toEqual({ command: "insert.removeFooter", extra: { stay: true } });
  });

  it("fuori dal modo Pagina «Modifica sulla pagina» è spento, e la nota dice perché", async () => {
    const t = setup({ tab: "layout", mode: "scrittura" });
    t.setEngine({ page: { ...PAGE, sections: 2 } });
    await loaded(t);
    t.btn("head").click();
    const form = document.querySelector<HTMLElement>(".of-pop.of-form")!;
    expect(form.querySelector("label")?.firstChild?.textContent).toBe(barText("band.text.section"));
    expect(form.querySelector<HTMLButtonElement>('[data-x="page"]')!.disabled).toBe(true);
    expect(form.querySelector(".of-note")?.textContent).toBe(barText("band.note.head") + barText("band.page.off"));
  });

  it("il numero di pagina segna com'è e manda le parole nella lingua di Fub", async () => {
    const t = setup({ tab: "layout" });
    t.setEngine({ page: { ...PAGE, footer: { text: null }, number: "center" } });
    await loaded(t);
    const words = [barText("pnum.before"), barText("pnum.between")];
    const choose = (label: string): string[] => {
      t.btn("pnum").click();
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      const checked = items.map((el) => el.getAttribute("aria-checked") ?? "");
      items.find((el) => el.textContent?.includes(label))!.click();
      return checked;
    };
    expect(choose(barText("pnum.of"))).toEqual(["false", "true", "false", "false"]);
    choose(barText("pnum.center"));
    choose(barText("pnum.none"));
    await new Promise((done) => setTimeout(done));
    expect(t.sent).toEqual([
      { command: "insert.pageNumber", params: { format: "x of y", words }, extra: { stay: true } },
      { command: "insert.pageNumber", params: { remove: true, words }, extra: { stay: true } },
    ]);
  });
});
