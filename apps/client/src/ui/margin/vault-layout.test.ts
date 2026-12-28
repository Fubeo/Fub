// @vitest-environment happy-dom
// La disposizione del margine appartiene al vault e non alla barra, che si
// rifà a ogni cambio dei pannelli del documento: qui la barra è quella vera, e
// si rifà davvero.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../host/ipc";
import { t } from "../../i18n/strings";
import * as layoutState from "../../state/layout";
import { fieldsHold } from "../../state/open-fields";
import { state } from "../../state/store";
import { closeContextMenu } from "../menu";
import { notify } from "../notify";
import { defaultLayout, MARGIN_KEY, picked, withBox, withTab, type MarginLayout } from "./model";
import { buildMargin, type MarginContext, type MarginHandle } from "./render";
import { flushMarginLayouts, waitingMarginLayouts } from "./vault-layout";

vi.mock("../notify", async (original) => ({ ...(await original<typeof import("../notify")>()), notify: vi.fn() }));

const NOTE = ["outline", "history", "backlinks", "properties", "graph.local"];
const VAULT = ["calendar", "tasks"];
const TITLES: Record<string, string> = { outline: "Struttura", properties: "Proprietà", backlinks: "Collegamenti" };

let count = 0;
let pane: HTMLElement;
let stack: HTMLElement;
let bar: MarginHandle | null = null;
let root = "";
/// Ciò che sta sul disco, per vault; `wait` tiene ferme le letture, `fail` le fa fallire.
let disk: Map<string, unknown>;
let wait: Promise<void> | null;
let fail: boolean;

function panelOf(viewId: string): HTMLElement {
  const panel = document.createElement("section");
  panel.dataset.viewId = viewId;
  panel.dataset.follows = VAULT.includes(viewId) ? "" : "document";
  const title = document.createElement("h2");
  title.className = "panel-title";
  title.textContent = TITLES[viewId] ?? viewId;
  const body = document.createElement("div");
  body.className = "declared-view";
  panel.append(title, body);
  return panel;
}

/// Costruisce la barra, o la rifà come fa `ui/views.ts`: la vecchia si chiude.
function build(): MarginHandle {
  bar?.teardown();
  const panels = [...NOTE, ...VAULT].map((id) => {
    const old = stack.querySelector<HTMLElement>(`:scope > [data-view-id="${id}"]`);
    if (old) return old;
    const fresh = panelOf(id);
    stack.append(fresh);
    return fresh;
  });
  const ctx: MarginContext = { pane, stack, panels, surfacePanels: [], onShown: () => {} };
  bar = buildMargin(ctx);
  return bar;
}

const focusOn = (doc: string | null) => vi.mocked(layoutState.activeDoc).mockReturnValue(doc);
const settle = () => new Promise((r) => setTimeout(r, 0));
const later = () => new Promise((r) => setTimeout(r, 300));
const visible = () =>
  [...stack.querySelectorAll<HTMLElement>(":scope > .box:not([hidden])")].map((el) => el.dataset.box);
const tab = (id: string) => pane.querySelector<HTMLElement>(`.mtab[data-mtab="${id}"]`)!;
const saved = () => disk.get(root) as MarginLayout;
const savedTab = (id: string) => saved().tabs.find((x) => x.id === id);
const savedViews = (id: string) => savedTab(id)?.boxes.map((b) => b.view);

function choose(label: string): void {
  const item = [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")].find((el) =>
    el.textContent?.includes(label),
  );
  if (!item) throw new Error(`il menu non ha «${label}»`);
  item.click();
}
function boxMenu(viewId: string, label: string): void {
  stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"] .box-more`)!.click();
  choose(label);
}
function tabMenu(id: string, label: string): void {
  tab(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  choose(label);
}
function rename(name: string): void {
  const input = pane.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
  input.value = name;
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
}
const notice = () => {
  const [text, , action] = vi.mocked(notify).mock.lastCall!;
  return { text: String(text), run: (action as { run: () => void }).run };
};
/// Una lettura che risponde quando lo si dice.
function hold(): () => Promise<void> {
  let go!: () => void;
  wait = new Promise((r) => (go = r));
  return async () => {
    go();
    await settle();
  };
}

beforeEach(() => {
  disk = new Map();
  wait = null;
  fail = false;
  bar = null;
  root = `/vault-${(count += 1)}`;
  vi.mocked(notify).mockClear();
  vi.spyOn(state, "vaultRoot", "get").mockImplementation(() => root);
  vi.spyOn(layoutState, "activeDoc").mockReturnValue("Nota.md");
  vi.spyOn(api, "viewState").mockImplementation((async (key: string, vault?: string) => {
    const broken = fail;
    await wait;
    if (broken) throw new Error("disco");
    return key === MARGIN_KEY ? (disk.get(vault ?? "") ?? null) : null;
  }) as typeof api.viewState);
  vi.spyOn(api, "setViewState").mockImplementation(async (key, value, vault) => {
    if (key === MARGIN_KEY) disk.set(vault ?? "", value);
  });
  pane = document.createElement("aside");
  pane.id = "right-pane";
  stack = document.createElement("div");
  stack.id = "views-right";
  pane.append(stack);
  document.body.append(pane);
});
afterEach(() => {
  closeContextMenu();
  bar?.teardown();
  pane.remove();
  vi.restoreAllMocks();
});

describe("un avviso premuto dopo che la barra si è rifatta", () => {
  it("«Annulla» si vede e tiene la scheda scelta dopo", async () => {
    build();
    await settle();
    boxMenu("outline", "Togli");
    focusOn("Disegno.svg");
    build();
    focusOn("Nota.md");
    build();
    tab("n2").click();
    notice().run();
    expect(visible()).toEqual(["backlinks", "properties"]);
    tab("n1").click();
    expect(visible()).toEqual(["outline", "history"]);
    tab("n2").click();
    await later();
    expect(saved().last.nota).toBe("n2");
    expect(savedViews("n1")).toEqual(["outline", "history"]);
  });

  it("«Mostra» apre la scheda nella barra di adesso", async () => {
    build();
    await settle();
    boxMenu("outline", "Legami");
    build();
    notice().run();
    expect(visible()).toEqual(["backlinks", "properties", "outline"]);
  });

  it("in un altro vault cambia il suo, non quello aperto", async () => {
    const first = root;
    build();
    await settle();
    boxMenu("outline", "Togli");
    const undo = notice().run;
    await later();
    root = `${first}-altro`;
    build();
    await settle();
    boxMenu("history", "Togli");
    undo();
    await later();
    expect(visible()).toEqual(["outline"]);
    expect(savedViews("n1")).toEqual(["outline"]);
    root = first;
    expect(savedViews("n1")).toEqual(["outline", "history"]);
  });
});

it("eliminata dal menu, la scheda che «Annulla» rimette è quella di quel momento", async () => {
  build();
  await settle();
  tab("n2").click();
  boxMenu("properties", "Togli");
  tabMenu("n2", "Elimina");
  expect(notice().text).toMatch(/col suo riquadro/);
  notice().run();
  expect(visible()).toEqual(["backlinks"]);
});

describe("mentre la disposizione salvata sta arrivando", () => {
  const base = defaultLayout();
  const mine = withTab(
    { ...base, tabs: base.tabs.map((x) => (x.id === "n3" ? { ...x, name: "Rete" } : x)) },
    "nota",
    "Bozze",
    "flag",
  );

  it("ogni modifica si rifà su di lei: riquadri, altezze, nomi, ordine, schede", async () => {
    disk.set(root, mine.layout);
    const arrive = hold();
    build();
    boxMenu("history", "Quanto il contenuto");
    boxMenu("outline", "Togli");
    tabMenu("n1", "Sposta a destra");
    tab("n1").click();
    rename("Mia");
    tabMenu("n2", "Elimina");
    await arrive();
    await later();
    expect(savedTab("n1")).toMatchObject({ name: "Mia", boxes: [{ view: "history", h: "fit" }] });
    expect(saved().tabs.filter((x) => x.group === "nota").map((x) => x.id)).toEqual(["n1", "n3", mine.id]);
    expect(savedTab("n3")?.name).toBe("Rete");
    expect(savedTab(mine.id)?.name).toBe("Bozze");
  });

  it("una scheda nuova non prende l'id di una salvata", async () => {
    disk.set(root, mine.layout);
    const arrive = hold();
    build();
    pane.querySelector<HTMLElement>('[data-act="box-add"]')!.click();
    choose("Nuova scheda per le note");
    rename("Subito");
    await arrive();
    await later();
    expect(savedTab(mine.id)).toMatchObject({ name: "Bozze", icon: "flag" });
    expect(saved().tabs.filter((x) => x.name === "Subito")).toHaveLength(1);
  });

  it("«Annulla» delle schede di serie torna a quelle salvate, non a quelle viste prima", async () => {
    disk.set(root, mine.layout);
    const arrive = hold();
    build();
    tabMenu("n1", "Rimetti");
    await arrive();
    notice().run();
    await later();
    expect(savedTab(mine.id)?.name).toBe("Bozze");
    expect(savedTab("n3")?.name).toBe("Rete");
  });

  it("la scelta resta anche se la barra si rifà prima della risposta, e si legge una volta sola", async () => {
    disk.set(root, mine.layout);
    const arrive = hold();
    build();
    tab("n2").click();
    build();
    expect(visible()).toEqual(["backlinks", "properties"]);
    await arrive();
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect(tab(mine.id)).not.toBeNull();
    await later();
    expect(saved().last.nota).toBe("n2");
    expect(savedTab(mine.id)?.name).toBe("Bozze");
    expect(vi.mocked(api.viewState).mock.calls.filter(([key]) => key === MARGIN_KEY)).toHaveLength(1);
  });

  it("una lettura fallita non scrive niente; le scelte valgono in memoria e si rifanno alla lettura dopo", async () => {
    disk.set(root, mine.layout);
    fail = true;
    build();
    await settle();
    tab("n2").click();
    await later();
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect(api.setViewState).not.toHaveBeenCalled();
    fail = false;
    build();
    await settle();
    expect(visible()).toEqual(["backlinks", "properties"]);
    await later();
    expect(savedTab(mine.id)?.name).toBe("Bozze");
    expect(saved().last.nota).toBe("n2");
  });

  it("dopo una lettura fallita riprova alla prossima scelta", async () => {
    disk.set(root, mine.layout);
    fail = true;
    build();
    await settle();
    fail = false;
    tab("n2").click();
    await settle();
    expect(tab(mine.id)).not.toBeNull();
    expect(visible()).toEqual(["backlinks", "properties"]);
  });
});

it("«Annulla» delle schede di serie unisce riquadro per riquadro, altezze comprese", async () => {
  const backlinks = { id: "backlinks", kind: "document" as const };
  disk.set(root, withBox(defaultLayout(), "n1", backlinks, 300));
  build();
  await settle();
  tabMenu("n1", "Rimetti");
  pane.querySelector<HTMLElement>('[data-act="box-add"]')!.click();
  choose("Proprietà");
  notice().run();
  await later();
  expect(savedTab("n1")?.boxes).toEqual([
    { view: "outline", h: "fit" },
    { view: "history", h: "fill" },
    { view: "backlinks", h: 300 },
    { view: "properties", h: "fit" },
  ]);
});

it("un riquadro che adesso non si può vedere: `false`, e resta la scheda di prima", async () => {
  disk.set(root, picked(defaultLayout(), "v1"));
  focusOn(null);
  const handle = build();
  await settle();
  expect(visible()).toEqual(VAULT);
  expect(handle.open("outline")).toBe(false);
  expect(visible()).toEqual(VAULT);
  expect(handle.open("tasks")).toBe(true);
});

describe("il fuoco e il bordo", () => {
  it("Canc porta il fuoco alla scheda che resta scelta", async () => {
    build();
    await settle();
    tab("n2").click();
    tab("n2").focus();
    tab("n2").dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tab("n1"));
    expect(tab("n1").getAttribute("aria-selected")).toBe("true");
  });

  it("un clic sul bordo in basso, senza muovere, non fissa l'altezza", async () => {
    build();
    await settle();
    const size = stack.querySelector<HTMLElement>('.box[data-box="outline"] .box-size')!;
    size.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 200 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientY: 200 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientY: 200 }));
    const box = stack.querySelector<HTMLElement>('.box[data-box="outline"]')!;
    expect(box.dataset.h).toBe("fit");
    expect(box.dataset.sizing).toBeUndefined();
    await later();
    expect(api.setViewState).not.toHaveBeenCalledWith(MARGIN_KEY, expect.anything(), root);
  });
});

describe("una disposizione scritta da un Fub più nuovo", () => {
  const tabs = () => [...pane.querySelectorAll<HTMLElement>(".mtab[data-mtab]")].map((el) => el.dataset.mtab);

  it("usa le schede di serie in memoria, non sovrascrive il disco, avvisa una volta sola e lascia chiudere", async () => {
    const newer = { v: 2, something: 1 };
    disk.set(root, newer);
    build();
    await settle();
    expect(tabs()).toEqual(["n1", "n2", "n3", "v1", "v2"]);
    expect(visible()).toEqual(["outline", "history"]);
    expect(notify).not.toHaveBeenCalled();

    tab("n2").click();
    expect(visible()).toEqual(["backlinks", "properties"]);
    await later();
    expect(disk.get(root)).toBe(newer);
    expect(api.setViewState).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(t("margine.newer_version"), "guasto");

    tab("n3").click();
    expect(visible()).toEqual(["graph.local"]);
    await settle();
    expect(disk.get(root)).toBe(newer);
    expect(api.setViewState).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(waitingMarginLayouts()).toEqual([]);
    expect(fieldsHold()).toBe(false);
    expect(await flushMarginLayouts()).toBe(true);
  });

  it("una scelta fatta prima che la lettura arrivi vale in memoria, non scrive e libera la chiusura", async () => {
    const newer = { v: 2, something: 1 };
    disk.set(root, newer);
    const arrive = hold();
    build();
    tab("n2").click();
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect(waitingMarginLayouts()).toHaveLength(1);
    expect(fieldsHold()).toBe(true);

    await arrive();
    await later();
    expect(tabs()).toEqual(["n1", "n2", "n3", "v1", "v2"]);
    expect(visible()).toEqual(["backlinks", "properties"]);
    expect(disk.get(root)).toBe(newer);
    expect(api.setViewState).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(t("margine.newer_version"), "guasto");

    tab("n3").click();
    expect(visible()).toEqual(["graph.local"]);
    await settle();
    expect(disk.get(root)).toBe(newer);
    expect(api.setViewState).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(waitingMarginLayouts()).toEqual([]);
    expect(fieldsHold()).toBe(false);
    expect(await flushMarginLayouts()).toBe(true);
  });
});
