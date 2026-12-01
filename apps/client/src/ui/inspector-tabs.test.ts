// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInspectorBar, fitTabs, inspectorGroup, orderByGroup, TAB_MIN, type InspectorGroup } from "./inspector-tabs";
import { closeContextMenu } from "./menu";

afterEach(() => {
  closeContextMenu();
  document.body.replaceChildren();
});

describe("quante schede stanno in vista", () => {
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  it("tutte, se ci stanno al minimo", () => {
    expect(fitTabs([0, 1, 2], 0, 3 * 26, 26)).toEqual([0, 1, 2]);
  });

  it("tredici schede in 232 px: sette in vista e un posto per «altre», mai sotto 24 px", () => {
    // Il caso di UX-009: 13 schede in un ispettore di serie scendevano a 16 px.
    const shown = fitTabs(all, 0, 232 + 2, TAB_MIN + 2);
    expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect((shown.length + 1) * (TAB_MIN + 2)).toBeLessThanOrEqual(234);
  });

  it("la scheda accesa resta in vista, nel suo ordine", () => {
    expect(fitTabs(all, 11, 5 * 26, 26)).toEqual([0, 1, 2, 11]);
  });

  it("almeno una scheda, anche in uno spazio minuscolo", () => {
    expect(fitTabs(all, 5, 30, 26)).toEqual([5]);
  });

  it("uno spazio non misurato le mostra tutte", () => {
    expect(fitTabs(all, 0, 0, 26)).toEqual(all);
  });
});

describe("i gruppi", () => {
  const panel = (id: string, follows?: string): HTMLElement => {
    const el = document.createElement("section");
    el.dataset.viewId = id;
    if (follows !== undefined) el.dataset.follows = follows;
    return el;
  };

  it("della nota chi segue il documento, del vault gli altri; prima la nota", () => {
    const panels = [panel("calendar"), panel("outline", "document"), panel("backup"), panel("comments", "layout document")];
    expect(panels.map(inspectorGroup)).toEqual(["vault", "note", "vault", "note"]);
    expect(orderByGroup(panels).map((p) => p.dataset.viewId)).toEqual(["outline", "comments", "calendar", "backup"]);
  });
});

function bar(groups: InspectorGroup[], width: number, options: { note?: boolean; active?: number } = {}) {
  const tray = document.createElement("div");
  const list = document.createElement("div");
  tray.append(list);
  document.body.append(tray);
  Object.defineProperty(tray, "clientWidth", { configurable: true, get: () => width });
  const tabs = groups.map((_, i) => {
    const tab = document.createElement("button");
    tab.className = "inspector-tab";
    tab.dataset.index = String(i);
    list.append(tab);
    return tab;
  });
  const onPick = vi.fn();
  const state = { note: options.note ?? true, active: options.active ?? 0 };
  const handle = createInspectorBar({
    tray,
    list,
    tabs,
    groups,
    names: groups.map((_, i) => `Scheda ${i}`),
    icons: groups.map(() => "view"),
    active: () => state.active,
    hasNote: () => state.note,
    onPick,
  });
  handle.refresh();
  const shown = () => tabs.filter((tab) => !tab.hidden).map((tab) => Number(tab.dataset.index));
  const more = tray.querySelector<HTMLButtonElement>(".inspector-more")!;
  const separator = list.querySelector<HTMLElement>(".inspector-tabs-sep");
  return { handle, tabs, shown, more, separator, onPick, state };
}

describe("la barra dell'ispettore", () => {
  const groups: InspectorGroup[] = ["note", "note", "note", "vault", "vault"];

  it("una riga fra i gruppi, decorativa, e nessun «altre» quando c'è posto", () => {
    const b = bar(groups, 0);
    expect(b.shown()).toEqual([0, 1, 2, 3, 4]);
    expect(b.separator?.hidden).toBe(false);
    expect(b.separator?.getAttribute("aria-hidden")).toBe("true");
    expect(b.separator?.nextElementSibling).toBe(b.tabs[3]);
    expect(b.more.hidden).toBe(true);
  });

  it("senza una nota aperta le schede della nota non si vedono, e nemmeno la riga", () => {
    const b = bar(groups, 0, { note: false, active: 3 });
    expect(b.shown()).toEqual([3, 4]);
    expect(b.handle.available()).toEqual([3, 4]);
    expect(b.separator?.hidden).toBe(true);
    b.state.note = true;
    b.handle.refresh();
    expect(b.shown()).toEqual([0, 1, 2, 3, 4]);
  });

  it("se ci sono solo schede della nota restano, anche senza nota", () => {
    const b = bar(["note", "note"], 0, { note: false });
    expect(b.shown()).toEqual([0, 1]);
    expect(b.separator).toBeNull();
  });

  it("la scheda accesa resta in vista anche fuori dal suo contesto", () => {
    const b = bar(groups, 0, { note: false, active: 1 });
    expect(b.shown()).toEqual([1, 3, 4]);
    expect(b.handle.available()).toEqual([3, 4]);
  });

  it("quelle che non ci stanno vanno nel menu «Altre schede», coi gruppi nominati", () => {
    // Tre passi: due schede e «altre».
    const b = bar(groups, 3 * TAB_MIN, { active: 0 });
    expect(b.shown()).toEqual([0, 1]);
    expect(b.more.hidden).toBe(false);
    expect(b.more.getAttribute("aria-label")).toBe("Altre schede");
    expect(b.more.getAttribute("aria-haspopup")).toBe("menu");
    expect(b.more.hasAttribute("title")).toBe(false);

    b.more.click();
    expect(b.more.getAttribute("aria-expanded")).toBe("true");
    const menu = document.getElementById("context-menu")!;
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((item) => item.textContent?.trim())).toEqual(["Scheda 2", "Scheda 3", "Scheda 4"]);
    expect(menu.textContent).toContain("Di questa nota");
    expect(menu.textContent).toContain("Del vault");
    items[2]!.click();
    expect(b.onPick).toHaveBeenCalledWith(4);
    expect(b.more.getAttribute("aria-expanded")).toBe("false");
  });
});
