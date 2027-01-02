// @vitest-environment happy-dom
//
// Il commutatore dei file aperti (T16): tocco breve (< 170 ms), tenere giù,
// rilascio del modificatore e perdita del fuoco della finestra.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";

const world = vi.hoisted(() => ({
  opened: [] as string[],
  aside: [] as string[],
  synced: 0,
  /// Una scheda che tiene del testo non confermato: non si chiude.
  held: false,
}));

vi.mock("../../../i18n/strings", () => ({
  t: (key: string) => key,
}));

vi.mock("../../../state/document-controller", async () => {
  const { closeTab } = await import("../../../state/layout");
  return {
    closeTabAt: async (pane: string, index: number) => {
      if (!world.held) closeTab(pane, index);
    },
    openDocument: async (doc: string) => {
      world.opened.push(doc);
      return true;
    },
    openDocumentAside: async (doc: string) => {
      world.aside.push(doc);
      return true;
    },
    synchronize: async () => {
      world.synced++;
    },
  };
});

vi.mock("../../../state/document-controller-draw", () => ({
  nameTab: (tab: { k: string; doc?: string; view?: string; shell?: string }) =>
    tab.k === "doc" ? (tab.doc?.split("/").pop()?.replace(/\.md$/, "") ?? "") : (tab.view ?? tab.shell ?? ""),
}));

vi.mock("../../../state/document-session", () => ({
  documentSessions: { get: () => null },
}));

vi.mock("../../../ui/icons", () => ({
  iconEl: () => null,
}));

vi.mock("../../../ui/menu", () => ({
  closeContextMenu: () => {},
}));

import { defaultLayout, layout, openIn } from "../../../state/layout";
import { recordOpenEntry, resetOpenOrder } from "../../../state/open-order";
import { closeTabSwitcher, isTabSwitcherOpen, mountTabSwitcher, openTabSwitcher, SW_TAP } from "./tab-switcher";

let life: Lifetime;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<div id="app"></div>`;
  Object.assign(layout, defaultLayout());
  resetOpenOrder();
  openIn(layout.focus, "Uno.md");
  recordOpenEntry(layout.focus, { k: "doc", doc: "Uno.md" });
  openIn(layout.focus, "Due.md");
  recordOpenEntry(layout.focus, { k: "doc", doc: "Due.md" });
  openIn(layout.focus, "Tre.md");
  recordOpenEntry(layout.focus, { k: "doc", doc: "Tre.md" });
  world.opened = [];
  world.aside = [];
  world.synced = 0;
  life = openLifetime();
  mountTabSwitcher(life);
});

afterEach(() => {
  closeTabSwitcher(false);
  life.close();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("tab-switcher (T16)", () => {
  it("un tocco breve (< 170 ms) passa subito al file precedente senza aprire la tavola", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(SW_TAP - 40);
    expect(isTabSwitcherOpen()).toBe(false);

    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true }));
    expect(isTabSwitcherOpen()).toBe(false);
    expect(world.opened).toEqual(["Due.md"]);
  });

  it("tenendo giù Ctrl oltre 170 ms apre la tavola e al rilascio apre il file scelto", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(SW_TAP + 10);
    expect(isTabSwitcherOpen()).toBe(true);
    expect(document.querySelector(".sw-card")).not.toBeNull();

    // Un altro Tab scende di una riga (da Due.md a Uno.md).
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, bubbles: true, cancelable: true }));
    // Rilascio di Control -> apre Uno.md e chiude la tavola.
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true }));
    expect(isTabSwitcherOpen()).toBe(false);
    expect(world.opened).toEqual(["Uno.md"]);
  });

  it("la perdita del fuoco in modalità hold chiude la tavola senza cambiare file", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(SW_TAP + 10);
    expect(isTabSwitcherOpen()).toBe(true);

    window.dispatchEvent(new Event("blur"));
    expect(isTabSwitcherOpen()).toBe(false);
    expect(world.opened).toEqual([]);
  });

  it("Ctrl+Invio nella tavola apre accanto con openDocumentAside", () => {
    openTabSwitcher();
    expect(isTabSwitcherOpen()).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(isTabSwitcherOpen()).toBe(false);
    expect(world.aside).toEqual(["Due.md"]);
  });

  it("il secondo colpo sopra chi l'ha aperta la chiude e fa il suo doppio clic", () => {
    const over = document.createElement("span");
    document.body.append(over);
    over.getBoundingClientRect = () => new DOMRect(10, 10, 100, 20);
    const run = vi.fn();
    const hit = (clientX: number, detail: number): void => {
      document.querySelector(".sw-card")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY: 15, detail }));
    };
    openTabSwitcher({ second: { over, run } });
    hit(20, 1);
    hit(300, 2);
    expect(isTabSwitcherOpen()).toBe(true);
    expect(run).not.toHaveBeenCalled();
    hit(20, 2);
    expect(isTabSwitcherOpen()).toBe(false);
    expect(run).toHaveBeenCalledOnce();
    over.remove();
  });

  it("la riga scelta la dice chi ha il fuoco: il campo, o l'elenco tenendo giù Ctrl", () => {
    openTabSwitcher();
    const field = document.querySelector<HTMLElement>(".sw-q")!;
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-activedescendant")).toBe("sw-o-1");
    expect(document.querySelector(".sw-card")!.hasAttribute("aria-activedescendant")).toBe(false);
    closeTabSwitcher(false);

    openTabSwitcher({ hold: true });
    const list = document.querySelector<HTMLElement>(".sw-list")!;
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute("aria-activedescendant")).toBe("sw-o-1");
  });

  it("le righe non contengono controlli: la crocetta chiude col mouse, Canc dalla tastiera", () => {
    openTabSwitcher();
    expect(document.querySelector(".sw-row button, .sw-row [tabindex]")).toBeNull();
    document.querySelectorAll<HTMLElement>(".sw-x")[2]!.click();
    expect(document.querySelectorAll(".sw-row")).toHaveLength(2);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    expect(document.querySelectorAll(".sw-row")).toHaveLength(1);
  });

  it("una scheda che tiene del testo non si chiude, e la tavola se ne va da davanti al suo campo", async () => {
    world.held = true;
    openTabSwitcher();
    document.querySelectorAll<HTMLElement>(".sw-x")[1]!.click();
    await vi.advanceTimersByTimeAsync(0);
    world.held = false;
    expect(Object.values(layout.panes).flatMap((pane) => pane.tabs)).toHaveLength(3);
    expect(isTabSwitcherOpen()).toBe(false);
  });

  it("Tab riporta nella tavola il fuoco finito fuori, senza cambiare la scelta", () => {
    openTabSwitcher();
    const tab = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    (document.activeElement as HTMLElement).blur();
    tab();
    const field = document.querySelector<HTMLElement>(".sw-q")!;
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-activedescendant")).toBe("sw-o-1");
    tab();
    expect(field.getAttribute("aria-activedescendant")).toBe("sw-o-2");
  });
});
