// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../host/ipc";
import * as layoutState from "../../state/layout";
import { state } from "../../state/store";
import { defaultLayout, MARGIN_KEY, picked, type MarginLayout } from "./model";
import { buildMargin, type MarginHandle } from "./render";

function makePanel(viewId: string, title: string, icon = "outline", group: "note" | "vault" = "note"): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "declared-view-panel";
  panel.dataset.viewId = viewId;
  panel.dataset.follows = group === "vault" ? "" : "document";
  const h = document.createElement("h2");
  h.className = "panel-title";
  h.dataset.icon = icon;
  h.textContent = title;
  const body = document.createElement("div");
  body.className = "declared-view";
  panel.append(h, body);
  return panel;
}

describe("ui/margin/render (T7)", () => {
  let pane: HTMLElement;
  let stack: HTMLElement;

  beforeEach(() => {
    vi.spyOn(api, "viewState").mockResolvedValue(null);
    vi.spyOn(api, "setViewState").mockResolvedValue(undefined);
    pane = document.createElement("aside");
    pane.id = "right-pane";
    stack = document.createElement("div");
    stack.id = "views-right";
    pane.append(stack);
    document.body.append(pane);
  });

  afterEach(() => {
    pane.remove();
    vi.restoreAllMocks();
  });

  it("un nuovo giro non stacca i riquadri già al loro posto: il fuoco dentro resta", async () => {
    const calendar = makePanel("calendar", "Calendario", "calendar", "vault");
    const tasks = makePanel("tasks", "Compiti", "task", "vault");
    stack.append(calendar, tasks);
    const handle = buildMargin({
      pane,
      stack,
      panels: [calendar, tasks],
      surfacePanels: [],
      onShown: () => {},
    });
    expect(handle.open("calendar")).toBe(true);
    const field = document.createElement("input");
    tasks.querySelector(".declared-view")!.append(field);
    field.focus();

    const removed: Node[] = [];
    const watch = new MutationObserver((ms) => ms.forEach((m) => removed.push(...m.removedNodes)));
    watch.observe(stack, { childList: true });
    expect(handle.open("tasks")).toBe(true);
    await Promise.resolve();
    watch.disconnect();

    expect(removed).toEqual([]);
    expect(document.activeElement).toBe(field);
    const visible = [...stack.children].filter((el) => !(el as HTMLElement).hidden && el.classList.contains("box"));
    expect(visible).toEqual([calendar, tasks]);
    handle.teardown();
  });

  it("builds insp-head, mtabs, stack-box, mguide, and decorates panels as .box with grip and size separator", () => {
    const outline = makePanel("outline", "Struttura", "outline", "note");
    const history = makePanel("history", "Cronologia", "history", "note");
    const calendar = makePanel("calendar", "Calendario", "calendar", "vault");
    const tasks = makePanel("tasks", "Compiti", "task", "vault");
    stack.append(outline, history, calendar, tasks);

    const shown: string[] = [];
    const handle = buildMargin({
      pane,
      stack,
      panels: [outline, history, calendar, tasks],
      surfacePanels: [],
      onShown: (p) => shown.push(p.dataset.viewId ?? ""),
    });

    expect(pane.dataset.margin).toBe("pila");
    expect(pane.querySelector(".insp-head #mtabs[role='tablist']")).not.toBeNull();
    expect(pane.querySelector("#stack-box > #views-right.mstack")).not.toBeNull();
    expect(pane.querySelector("#mguide[hidden]")).not.toBeNull();
    expect(outline.classList.contains("box")).toBe(true);
    expect(outline.querySelector("header.box-h .box-grip .grip-eyes")).not.toBeNull();
    expect(outline.querySelector("i.box-size[role='separator']")).not.toBeNull();

    // Apre una view del Vault -> mostra la scheda v1 (calendar + tasks).
    expect(handle.open("calendar")).toBe(true);
    expect(calendar.hidden).toBe(false);
    expect(tasks.hidden).toBe(false);
    expect(outline.hidden).toBe(true);
    expect(shown).toContain("calendar");
    expect(shown).toContain("tasks");

    // focus() porta il fuoco su una scheda .mtab.
    expect(handle.focus()).toBe(true);
    expect(document.activeElement?.classList.contains("mtab")).toBe(true);

    handle.teardown();
  });
  it("accanto a «Struttura» il numero dei titoli, che segue l'albero", async () => {
    const outline = makePanel("outline", "Struttura", "outline", "note");
    stack.append(outline);
    const handle = buildMargin({ pane, stack, panels: [outline], surfacePanels: [], onShown: () => {} });
    const badge = outline.querySelector<HTMLElement>("header.box-h > .box-n")!;
    expect(badge.textContent).toBe("");
    const body = outline.querySelector<HTMLElement>(".declared-view")!;
    body.innerHTML = '<div class="ui-tree" role="tree"><div role="treeitem"><div role="group"><div role="treeitem"></div><div role="treeitem"></div></div></div></div>';
    await new Promise((r) => setTimeout(r, 0));
    expect(badge.textContent).toBe("3");
    handle.teardown();
  });

  // ——— i casi limite di T7 ———

  const NOTE_VIEWS = ["outline", "history", "backlinks", "properties"];
  function mount(surface: string[] = []): { handle: MarginHandle; panel: (id: string) => HTMLElement } {
    const ids = [...NOTE_VIEWS, "calendar", "tasks", ...surface];
    const panels = ids.map((id) => {
      const old = stack.querySelector<HTMLElement>(`[data-view-id="${id}"]`);
      return old ?? makePanel(id, id, "outline", id === "calendar" || id === "tasks" ? "vault" : "note");
    });
    for (const p of panels) if (!p.isConnected) stack.append(p);
    const handle = buildMargin({
      pane,
      stack,
      panels,
      surfacePanels: panels.filter((p) => surface.includes(p.dataset.viewId!)),
      onShown: () => {},
    });
    return { handle, panel: (id) => stack.querySelector<HTMLElement>(`[data-box="${id}"]`)! };
  }
  const focusOn = (doc: string | null) => vi.spyOn(layoutState, "activeDoc").mockReturnValue(doc);
  const visible = () =>
    [...stack.querySelectorAll<HTMLElement>(":scope > .box:not([hidden])")].map((el) => el.dataset.box);
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("con una nota a fuoco: Struttura quanto il contenuto e Cronologia a filo, il resto nascosto", async () => {
    focusOn("Nota.md");
    const { handle, panel } = mount();
    await settle();
    expect(visible()).toEqual(["outline", "history"]);
    expect(panel("outline").dataset.h).toBe("fit");
    expect(panel("history").dataset.h).toBe("fill");
    handle.teardown();
  });

  it("una lettura che arriva dopo la scelta non la annulla, e tiene la disposizione salvata", async () => {
    focusOn("Nota.md");
    const base = defaultLayout();
    const saved: MarginLayout = {
      ...picked(base, "n1"),
      tabs: base.tabs.map((tab) =>
        tab.id === "n2" ? { ...tab, name: "Mia", boxes: [{ view: "backlinks", h: 300 as const }] } : tab,
      ),
    };
    let arrive!: (v: unknown) => void;
    vi.mocked(api.viewState).mockImplementation(((key: string) =>
      key === MARGIN_KEY ? new Promise<unknown>((r) => (arrive = r)) : Promise.resolve(null)) as typeof api.viewState);
    const { handle, panel } = mount();
    expect(handle.open("backlinks")).toBe(true);
    expect(visible()).toContain("backlinks");
    arrive(saved);
    await settle();
    expect(visible()).toEqual(["backlinks"]);
    expect(panel("backlinks").style.getPropertyValue("--h")).toBe("300px");
    handle.teardown();
  });

  it("la scelta fatta subito prima di rifare la barra non si perde", async () => {
    focusOn("Nota.md");
    vi.spyOn(state, "vaultRoot", "get").mockReturnValue("/vault-prova");
    let disk: unknown = null;
    vi.mocked(api.viewState).mockImplementation((async (key: string) => (key === MARGIN_KEY ? disk : null)) as typeof api.viewState);
    vi.mocked(api.setViewState).mockImplementation(async (key, value) => {
      if (key === MARGIN_KEY) disk = value;
    });
    const first = mount();
    await settle();
    first.handle.open("backlinks");
    first.handle.teardown();
    const second = mount();
    await settle();
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect((disk as MarginLayout).last.nota).toBe("n2");
    second.handle.teardown();
  });

  it("una vista del documento, con un disegno a fuoco, si vede nella scheda del disegno", async () => {
    focusOn("Disegno.svg");
    const { handle } = mount(["draw.layers"]);
    await settle();
    expect(visible()).toEqual(["draw.layers"]);
    expect(handle.open("history")).toBe(true);
    expect(visible()).toEqual(["draw.layers", "history"]);
    handle.teardown();
  });

  it("un riquadro già in vista non cambia scheda: si porta in vista e basta", async () => {
    focusOn("Nota.md");
    const base = defaultLayout();
    const mine = { id: "m1", group: "nota" as const, name: "Mia", icon: "note", boxes: [{ view: "outline", h: "fit" as const }] };
    const saved = picked({ ...base, seq: 1, tabs: [...base.tabs, mine] }, "m1");
    vi.mocked(api.viewState).mockImplementation((async (key: string) => (key === MARGIN_KEY ? saved : null)) as typeof api.viewState);
    const { handle, panel } = mount();
    await settle();
    expect(visible()).toEqual(["outline"]);
    const seen = vi.fn();
    panel("outline").scrollIntoView = seen;
    expect(handle.open("outline")).toBe(true);
    expect(visible()).toEqual(["outline"]);
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));
    expect(handle.open("nessuna")).toBe(false);
    handle.teardown();
  });

  it("un vecchio `inspector.tab` si converte una volta e si scrive subito", async () => {
    focusOn("Nota.md");
    vi.mocked(api.viewState).mockImplementation((async (key: string) => (key === "inspector.tab" ? "backlinks" : null)) as typeof api.viewState);
    const { handle } = mount();
    await settle();
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect(api.setViewState).toHaveBeenCalledWith(
      MARGIN_KEY,
      expect.objectContaining({ v: 1, last: expect.objectContaining({ nota: "n2" }) }),
    );
    handle.teardown();
  });

  it("con la disposizione salvata `inspector.tab` non si legge", async () => {
    vi.mocked(api.viewState).mockImplementation((async (key: string) => (key === MARGIN_KEY ? defaultLayout() : null)) as typeof api.viewState);
    const { handle } = mount();
    await settle();
    expect(vi.mocked(api.viewState).mock.calls.map(([key]) => key)).toEqual([MARGIN_KEY]);
    handle.teardown();
  });

  it("un file senza schede non si chiama «nessun file»", async () => {
    const doc = focusOn("Dati/appunti.xyz");
    const { handle } = mount();
    await settle();
    const empty = stack.querySelector<HTMLElement>("#stack-empty")!;
    expect(empty.hidden).toBe(false);
    expect(empty.querySelector("b")!.textContent).toBe("Nessuna scheda per questo file.");
    expect(pane.querySelector(".mnone")!.textContent).not.toBe("Nessun file");
    handle.teardown();
    doc.mockReturnValue(null);
    const again = mount();
    await settle();
    expect(empty.querySelector("b")!.textContent).toBe("Nessun file a fuoco.");
    again.handle.teardown();
  });

  it("chiusa la barra non resta un osservatore delle misure", async () => {
    const live = new Set<object>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void { live.add(this); }
        unobserve(): void {}
        disconnect(): void { live.delete(this); }
      },
    );
    const first = mount();
    expect(live.size).toBeGreaterThan(0);
    first.handle.teardown();
    const second = mount();
    second.handle.teardown();
    expect(live.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it("senza un file a fuoco il «+» resta acceso e offre una scheda nuova del Vault", async () => {
    vi.spyOn(layoutState, "activeDoc").mockReturnValue(null);
    const outline = makePanel("outline", "Struttura");
    stack.append(outline);
    const handle = buildMargin({ pane, stack, panels: [outline], surfacePanels: [], onShown: () => {} });
    const add = pane.querySelector<HTMLButtonElement>('[data-act="box-add"]')!;
    expect(add.disabled).toBe(false);
    add.click();
    const fresh = [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")].find((el) =>
      el.textContent?.includes("Nuova scheda del Vault"),
    )!;
    fresh.click();
    expect(pane.querySelector('.mgroup[data-g="vault"] .mtab.editing')).not.toBeNull();
    handle.teardown();
  });

  it("tolto un riquadro dal suo menu da tastiera, il fuoco passa al vicino e poi al «+»", async () => {
    vi.spyOn(layoutState, "activeDoc").mockReturnValue("Nota.md");
    const outline = makePanel("outline", "Struttura");
    const history = makePanel("history", "Cronologia", "clock");
    stack.append(outline, history);
    const handle = buildMargin({ pane, stack, panels: [outline, history], surfacePanels: [], onShown: () => {} });
    await vi.waitFor(() => expect(outline.hidden).toBe(false));
    const remove = (panel: HTMLElement): void => {
      const more = panel.querySelector<HTMLButtonElement>(".box-more")!;
      more.focus();
      more.click();
      [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")].pop()!.click();
      expect(panel.hidden).toBe(true);
    };
    remove(outline);
    expect(document.activeElement).toBe(history.querySelector(".box-grip"));
    remove(history);
    expect(document.activeElement).toBe(pane.querySelector('[data-act="box-add"]'));
    handle.teardown();
  });

  it("rifatta col titolo di un'altra lingua, la testata di un pannello rimasto lo segue", () => {
    const comments = makePanel("outline", "Struttura");
    stack.append(comments);
    const build = () => buildMargin({ pane, stack, panels: [comments], surfacePanels: [comments], onShown: () => {} });
    build().teardown();
    comments.querySelector(".panel-title")!.textContent = "Outline";
    const handle = build();
    expect(comments.querySelector(".box-t")?.textContent).toBe("Outline");
    for (const part of [".box-grip", ".box-more", ".box-size"]) {
      expect(comments.querySelector(part)?.getAttribute("aria-label")).toContain("Outline");
    }
    expect(comments.querySelectorAll(".box-h, .box-size")).toHaveLength(2);
    handle.teardown();
  });
});
