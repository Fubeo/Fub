// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../host/ipc";
import { buildMargin } from "./render";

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
      round: 1,
      isCurrentRound: () => true,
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
      round: 1,
      isCurrentRound: () => true,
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
    const handle = buildMargin({ pane, stack, panels: [outline], surfacePanels: [], round: 1, isCurrentRound: () => true, onShown: () => {} });
    const badge = outline.querySelector<HTMLElement>("header.box-h > .box-n")!;
    expect(badge.textContent).toBe("");
    const body = outline.querySelector<HTMLElement>(".declared-view")!;
    body.innerHTML = '<div class="ui-tree" role="tree"><div role="treeitem"><div role="group"><div role="treeitem"></div><div role="treeitem"></div></div></div></div>';
    await new Promise((r) => setTimeout(r, 0));
    expect(badge.textContent).toBe("3");
    handle.teardown();
  });
});
