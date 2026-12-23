// @vitest-environment happy-dom
// Le due modalità del foglio di calcolo, come nel simulatore: Modifica e
// Visualizzazione (la stessa griglia in sola lettura), e la sola lettura
// della shell che resta anche tornando in Modifica.

import { currentHints, resetHintSources } from "./hints";
import { GRID_HINTS } from "../grid/suggerimenti";
import { afterEach, describe, expect, it, vi } from "vitest";
import { offersModeToggle } from "./surface-modes";

const said = vi.hoisted(() => [] as string[]);
vi.mock("../../ui/notify", async (original) => ({
  ...(await original<typeof import("../../ui/notify")>()),
  notify: (message: string) => {
    said.push(message);
    return { withdraw: () => {}, rewrite: () => {} };
  },
}));
// La tastiera dell'app, ridotta a un accordo: Ctrl+Shift+P è suo.
vi.mock("../../ui/commands", async (original) => ({
  ...(await original<typeof import("../../ui/commands")>()),
  advance: (_commands: unknown, _waiting: unknown, event: KeyboardEvent) =>
    event.shiftKey && event.key.toLowerCase() === "p" ? { type: "esegue" } : { type: "passa" },
}));
import fixture from "../../__fixtures__/xlsx-grid.json";
import { t } from "../../i18n/strings";
import { declareClipboard } from "../../platform/clipboard";
import { settle, workbookHost } from "../grid/test-support";
import { findTextEditorOrThrow } from "../text/test-support";
import { COMPONENT_EDITORS, type SurfaceBootstrapOptions } from "./bootstrap";
import { GRID_PROFILE, UI_GRID } from "./component-surfaces";
import { cellsOrigin, FUB_CELLS_TYPE } from "../text/profiles/markdown/cells-clipboard";
import type { EditorSurface, LazySurfaceFactory } from "./registry";

const surfaces: EditorSurface[] = [];

afterEach(() => {
  for (const surface of surfaces.splice(0)) surface.destroy();
  said.splice(0);
  document.body.replaceChildren();
});

async function mountSheet(compact = false, options: Parameters<typeof workbookHost>[0] = {}) {
  const grid = workbookHost(options);
  const changes: unknown[] = [];
  const registration = COMPONENT_EDITORS[UI_GRID]![0]!.registration({
    gridHost: grid.host,
    onChange: (_pane: string, change: unknown) => changes.push(change),
    onSelectionChange: () => {},
  } as unknown as SurfaceBootstrapOptions);
  const factory = await (registration.factory as LazySurfaceFactory).load();
  const host = document.createElement("div");
  document.body.append(host);
  const surface = factory.mount(GRID_PROFILE, {
    paneId: "pane:1",
    documentId: "conti.xlsx",
    parent: host,
    formatId: "xlsx",
    revision: fixture.document_revision,
    compact,
  });
  surfaces.push(surface);
  const viewport = host.querySelector<HTMLElement>(".grid-viewport")!;
  Object.defineProperties(viewport, {
    clientWidth: { configurable: true, value: 900 },
    clientHeight: { configurable: true, value: 400 },
  });
  surface.buffer!.setDoc("");
  await settle();
  const root = host.querySelector<HTMLElement>(".grid-surface")!;
  const key = (init: KeyboardEventInit) => viewport.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  const notice = () => host.querySelector<HTMLElement>(".grid-notice")!;
  return { surface, host, root, viewport, key, notice, changes, grid };
}

describe("le modalità del foglio di calcolo", () => {
  it("ha Modifica e Visualizzazione, con le parole e le figure del simulatore", async () => {
    const { surface } = await mountSheet();
    expect(surface.status!.unreadable!()).toBe(false);
    expect(surface.modes.map((mode) => mode.id)).toEqual(["sheet", "view"]);
    expect(surface.modes.map((mode) => mode.label())).toEqual([t("grid.surface.edit"), t("grid.surface.view")]);
    expect(surface.modes.map((mode) => mode.icon)).toEqual(["pencil", "owl"]);
    expect(surface.modes.map((mode) => mode.contextMode)).toEqual(["live_preview", "reading"]);
    expect(surface.modes[1]!.description?.()).toBe("Si guarda, si seleziona, si copia: niente cambia");
    expect(surface.defaultMode).toBe("sheet");
  });

  it("non ha Ctrl E, come il foglio del simulatore (`MODES.xlsx` senza scorciatoia)", async () => {
    const { surface } = await mountSheet();
    expect(offersModeToggle(surface.modes, surface.defaultMode)).toBe(false);
  });

  it("dentro una scheda della lavagna resta soltanto Modifica", async () => {
    const { surface } = await mountSheet(true);
    expect(surface.modes.map((mode) => mode.id)).toEqual(["sheet"]);
  });

  it("in Visualizzazione un tasto non apre la cella e dice perché", async () => {
    const { surface, root, key, notice, host } = await mountSheet();
    surface.setMode("view");
    expect(root.dataset.readOnly).toBe("true");
    // La radice porta il modo, come `.xl[data-mode]` del simulatore.
    expect(root.dataset.mode).toBe("visualizzazione");
    key({ key: "x" });
    expect(host.querySelector(".grid-cell-editor")?.closest("[hidden]") ?? null).not.toBeNull();
    // Un avviso che passa, come il `toast` del simulatore: non quello della
    // griglia, che resterebbe tornando in Modifica.
    expect(said).toEqual([t("grid.view.refused")]);
    expect(notice().textContent ?? "").not.toContain(t("grid.view.refused"));
    expect(host.querySelector(".grid-viewport")!.getAttribute("aria-readonly")).toBe("true");
    // La parola nella banda è la modalità, non il modo della cella.
    expect(surface.status!.items()[0]!.text).toBe(t("grid.surface.view"));

    surface.setMode("sheet");
    expect(root.dataset.readOnly).toBe("false");
    expect(root.dataset.mode).toBeUndefined();
    expect(host.querySelector(".grid-viewport")!.getAttribute("aria-readonly")).toBe("false");
    expect(surface.status!.items()[0]!.text).toBe(t("grid.mode.ready"));
  });

  it("in Visualizzazione il vassoio tace: resta la riga del gufo, la sua", async () => {
    const { surface, host } = await mountSheet();
    const trayHost = host.querySelector<HTMLElement>(".grid-tray-host")!;
    // Il vassoio arriva con un import dinamico; arrivato, la riga di riserva se ne va: il gufo è nella sua barra.
    await vi.waitFor(() => expect(trayHost.querySelector(".of-bar")).not.toBeNull());
    expect(trayHost.querySelector(".grid-view-say")).toBeNull();
    expect(trayHost.hasAttribute("data-quiet")).toBe(false);
    surface.setMode("view");
    expect(trayHost.hasAttribute("data-quiet")).toBe(true);
    const say = trayHost.querySelector<HTMLElement>(".of-say")!;
    expect(say.textContent).toBe(t("grid.view.banner"));
    expect(say.querySelector("svg[data-icon=owl]")).not.toBeNull();
    surface.setMode("sheet");
    expect(trayHost.hasAttribute("data-quiet")).toBe(false);
  });

  it("in Visualizzazione l'avviso del rifiuto si ripete al più ogni 1,6 secondi", async () => {
    const { surface, key } = await mountSheet();
    let now = 10_000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      surface.setMode("view");
      key({ key: "x" });
      key({ key: "Delete" });
      key({ key: "F2" });
      expect(said).toEqual([t("grid.view.refused")]);
      now += 1_000;
      key({ key: "x" });
      expect(said).toHaveLength(1);
      now += 700;
      key({ key: "x" });
      expect(said).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("i suggerimenti dei tasti seguono il modo e la cella, solo col fuoco nel foglio", async () => {
    resetHintSources();
    const { surface, viewport, key, host } = await mountSheet();
    expect(currentHints()).toBeNull();
    viewport.focus();
    viewport.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(currentHints()?.id).toBe(GRID_HINTS.ready);
    key({ key: "a" });
    expect(currentHints()?.id).toBe(GRID_HINTS.cell);
    host.querySelector(".grid-cell-editor .cm-content")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    // happy-dom non rimette il fuoco dove lo rimette il motore.
    viewport.focus();
    expect(currentHints()?.id).toBe(GRID_HINTS.ready);
    surface.setMode("view");
    expect(currentHints()?.id).toBe(GRID_HINTS.view);
    surface.destroy();
    expect(currentHints()).toBeNull();
  });

  it("in Visualizzazione Annulla e la scorciatoia di un comando dicono perché", async () => {
    const { surface, key } = await mountSheet();
    surface.setMode("view");
    key({ key: "z", ctrlKey: true });
    expect(said.length).toBeGreaterThan(0);
    expect(said.every((message) => message === t("grid.view.refused"))).toBe(true);
  });

  it("in Visualizzazione un accordo che è anche dell'app passa alla shell, senza avviso", async () => {
    const { surface, viewport } = await mountSheet();
    surface.setMode("view");
    const palette = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "P", code: "KeyP", shiftKey: true, ctrlKey: true });
    viewport.dispatchEvent(palette);
    expect(palette.defaultPrevented).toBe(false);
    expect(said).toEqual([]);
    const bold = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "b", code: "KeyB", ctrlKey: true });
    viewport.dispatchEvent(bold);
    expect(bold.defaultPrevented).toBe(true);
    expect(said).toEqual([t("grid.view.refused")]);
  });

  it("con la sola lettura della shell una scorciatoia rifiutata non si ferma in silenzio", async () => {
    const { surface, viewport } = await mountSheet();
    surface.setReadOnly!(true);
    const bold = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "b", code: "KeyB", ctrlKey: true });
    viewport.dispatchEvent(bold);
    expect(bold.defaultPrevented).toBe(false);
    expect(said).toEqual([]);
  });

  it("in Visualizzazione la barra della formula si apre senza dire niente", async () => {
    const { surface, host } = await mountSheet();
    surface.setMode("view");
    host.querySelector<HTMLElement>(".grid-formula-editor")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(said).toEqual([]);
  });

  it("in Visualizzazione Alt+Invio e F4 non cambiano la barra della formula, e dicono perché", async () => {
    for (const init of [{ key: "Enter", altKey: true }, { key: "F4" }]) {
      const { surface, host, key } = await mountSheet();
      surface.setMode("view");
      // C3 ha `=B3/B4`, e il cursore della barra sta su B3.
      for (const arrow of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight"]) key({ key: arrow });
      const bar = host.querySelector<HTMLElement>(".grid-formula-editor")!;
      const formula = findTextEditorOrThrow(bar);
      expect(formula.state.doc.toString()).toBe("=B3/B4");
      bar.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      formula.dispatch({ selection: { anchor: 2 } });
      formula.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
      expect(formula.state.doc.toString()).toBe("=B3/B4");
      expect(said).toEqual([t("grid.view.refused")]);
      said.splice(0);
    }
  });

  it("in Visualizzazione Tab e Maiusc+Tab escono dalla barra della formula", async () => {
    const { surface, host } = await mountSheet();
    surface.setMode("view");
    const bar = host.querySelector<HTMLElement>(".grid-formula-editor")!;
    const formula = findTextEditorOrThrow(bar);
    bar.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    for (const shiftKey of [false, true]) {
      const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      formula.contentDOM.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    }
    expect(said).toEqual([]);
  });

  it("ricorda la modalità per foglio, non per tutti i fogli del riquadro", async () => {
    const { surface } = await mountSheet();
    expect(surface.modePerDocument).toBe(true);
  });

  it("la sola lettura della shell resta tornando in Modifica, e non ha l'avviso della Visualizzazione", async () => {
    const { surface, root, key, notice } = await mountSheet();
    surface.setReadOnly!(true);
    surface.setMode("view");
    surface.setMode("sheet");
    expect(root.dataset.readOnly).toBe("true");
    key({ key: "x" });
    expect(notice().textContent ?? "").not.toContain(t("grid.view.refused"));
    surface.setReadOnly!(false);
    expect(root.dataset.readOnly).toBe("false");
  });

  it("passando in Visualizzazione la cella aperta si conferma, non si perde", async () => {
    const { surface, host, key, changes } = await mountSheet();
    key({ key: "7" });
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: "42" }, userEvent: "input" });
    expect(surface.buffer!.pendingText?.()).not.toBeNull();
    surface.setMode("view");
    await settle();
    expect(surface.buffer!.pendingText?.() ?? null).toBeNull();
    expect(changes.length).toBeGreaterThan(0);
    expect(surface.buffer!.getDoc()).toContain("742");
  });

  /// Ctrl+Fine che il motore non ha ancora risposto, poi «12» e Invio.
  const heldText = async () => {
    const mounted = await mountSheet(false, { landing: () => ({ selection: "A5", active: "A5" }) });
    const { grid, key } = mounted;
    grid.hold(true);
    key({ key: "End", ctrlKey: true });
    for (const name of ["1", "2", "Enter"]) key({ key: name });
    const release = async () => {
      grid.hold(false);
      grid.release();
      for (let turn = 0; turn < 12; turn += 1) await settle();
    };
    return { ...mounted, release };
  };

  it("passando in Visualizzazione il testo premuto dopo un salto si scrive, poi il foglio si chiude", async () => {
    const { surface, root, release } = await heldText();
    surface.setMode("view");
    expect(root.dataset.mode).toBe("visualizzazione");
    await release();
    expect(surface.buffer!.getDoc()).toContain("12");
    expect(root.dataset.readOnly).toBe("true");
  });

  it("ciò che si preme dopo il passaggio in Visualizzazione è rifiutato", async () => {
    const { surface, viewport, release } = await heldText();
    surface.setMode("view");
    for (const key of ["ArrowUp", "Delete", "9", "Enter"]) {
      viewport.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
    await release();
    const journal = surface.buffer!.getDoc();
    expect(journal).toContain("12");
    expect(journal.match(/after/gu)).toHaveLength(1);
  });

  it("una formula rifiutata tiene il foglio in Modifica, con la cella aperta", async () => {
    let refuse = (): void => {};
    const { surface, host, root, key } = await mountSheet(false, {
      evaluate: () => new Promise((_resolve, reject) => { refuse = () => reject({ kind: "bad_args", message: "Formula parse error" }); }),
    });
    key({ key: "=" });
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 1, insert: "1+" }, userEvent: "input" });
    editor.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    key({ key: "5" });
    // Avanti e indietro mentre aspetta: vale l'ultima scelta, una volta.
    const first = vi.fn();
    const last = vi.fn();
    surface.setMode("view", first);
    surface.setMode("sheet", vi.fn());
    surface.setMode("view", last);
    for (let turn = 0; turn < 12; turn += 1) await settle();
    refuse();
    for (let turn = 0; turn < 12; turn += 1) await settle();
    expect(root.dataset.readOnly).not.toBe("true");
    expect(host.dataset.surfaceMode).toBe("sheet");
    expect(first).not.toHaveBeenCalled();
    expect(last.mock.calls).toEqual([["sheet"]]);
    expect(host.querySelector(".grid-tray-host")!.hasAttribute("data-quiet")).toBe(false);
    expect(editor.state.doc.toString()).toBe("=1+");
    expect(surface.buffer!.getDoc()).not.toContain("=1+");
    // Chiesta di nuovo, senza una formula che aspetta, vale.
    editor.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    surface.setMode("view");
    expect(root.dataset.readOnly).toBe("true");
  });

  it("tornando subito in Modifica il foglio non si chiude dopo", async () => {
    const { surface, root, release } = await heldText();
    surface.setMode("view");
    surface.setMode("sheet");
    await release();
    expect(surface.buffer!.getDoc()).toContain("12");
    expect(root.dataset.readOnly).toBe("false");
  });
});

describe("da dove vengono le celle copiate", () => {
  const copy = (viewport: HTMLElement) => {
    const data = new Map<string, string>();
    const event = new Event("copy", { bubbles: true, cancelable: true });
    const board = {
      getData: (type: string) => data.get(type) ?? "",
      setData: (type: string, value: string) => { data.set(type, value); },
    };
    Object.defineProperty(event, "clipboardData", { value: board });
    viewport.dispatchEvent(event);
    return { data, board };
  };

  it("una copia lo dice nei suoi appunti", async () => {
    const { viewport } = await mountSheet();
    const { data } = copy(viewport);
    expect(JSON.parse(data.get(FUB_CELLS_TYPE)!)).toEqual({ doc: "conti.xlsx", sheet: "Conti", range: "A1" });
  });

  it("una copia dopo un salto che aspetta dice la cella dove si arriva", async () => {
    const written: string[] = [];
    const close = declareClipboard(async (text) => { written.push(text); });
    const { viewport, grid, key } = await mountSheet(false, { landing: () => ({ selection: "A2", active: "A2" }) });
    grid.hold(true);
    key({ key: "End", ctrlKey: true });
    const { data } = copy(viewport);
    expect(data.size).toBe(0);
    grid.hold(false);
    grid.release();
    for (let turn = 0; turn < 12; turn += 1) await settle();
    close();
    expect(written).toHaveLength(1);
    expect(cellsOrigin({ getData: (type) => type === "text/plain" ? written[0]! : "" }))
      .toEqual({ doc: "conti.xlsx", sheet: "Conti", range: "A2" });
  });
});

describe("la sola lettura della shell con una cella aperta", () => {
  /// Il foglio con `text` battuta e non confermata nella prima cella.
  async function writing(text: string) {
    const mounted = await mountSheet(false, {
      evaluate: (formula) => {
        if (formula.endsWith("/)")) throw { kind: "bad_args", message: "Formula parse error" };
      },
    });
    mounted.viewport.focus();
    mounted.key({ key: text[0]! });
    const editor = findTextEditorOrThrow(mounted.host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: text.slice(1) }, userEvent: "input" });
    const turns = async () => { for (let turn = 0; turn < 12; turn += 1) await settle(); };
    return { ...mounted, turns };
  }

  it.each(["9", "=(1+1)"])("%s: si scrive, e poi il foglio si chiude", async (text) => {
    const { surface, root, grid, notice, turns } = await writing(text);
    surface.setReadOnly!(true);
    await turns();
    expect(grid.applied.flatMap(({ patches }) => patches.map(({ after }) => after))).toEqual([text]);
    expect(root.dataset.readOnly).toBe("true");
    expect(notice().textContent).not.toContain(t("grid.draft.locked"));
  });

  it("una formula rifiutata: il foglio si chiude lo stesso, e l'avviso la riporta", async () => {
    const { surface, root, grid, notice, turns } = await writing("=(1/)");
    surface.setReadOnly!(true);
    await turns();
    expect(grid.applied).toEqual([]);
    expect(root.dataset.readOnly).toBe("true");
    expect(notice().textContent).toContain(t("grid.workbook.refused_text", { text: "=(1/)" }));
  });

  it("la shell che ci ripensa mentre la formula si prova: rifiutata resta aperta", async () => {
    const { surface, root, host, turns } = await writing("=(1/)");
    surface.setReadOnly!(true);
    surface.setReadOnly!(false);
    await turns();
    expect(root.dataset.readOnly).toBe("false");
    expect(findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!).state.doc.toString()).toBe("=(1/)");
    expect(surface.buffer!.openText!()).toBe("=(1/)");
  });
});
