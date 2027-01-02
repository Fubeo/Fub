// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { computeFreeBounds, type RectBox } from "./collision";
import { createDockStyleSwatch } from "./dock-swatch";
import { createFavoritesDock } from "./favorites";
import { MAX_FAV_ITEMS, createFloatingBarStoreHub } from "./store";
import type { DockSide, FloatingBarAdapter, FloatingBarDockStyleSpec, FloatingBarItem } from "./types";

function rect(l: number, t: number, w: number, h: number): RectBox {
  return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
}

function makeItem(id: string): FloatingBarItem {
  return {
    id,
    group: "tool",
    label: `Strumento ${id}`,
    icon: "<svg viewBox='0 0 16 16'></svg>",
    cssVars: { "--item-accent": "#006e46" },
    run: vi.fn(),
  };
}

function makeAdapter(items: readonly FloatingBarItem[], dockEl: HTMLElement): FloatingBarAdapter {
  const map = new Map(items.map((it) => [it.id, it]));
  const el = document.createElement("div");
  return {
    key: "svg-full",
    favKey: "svg",
    el,
    bar: el,
    ribAfter: el,
    dock: dockEl,
    stage: el,
    defaults: items.slice(0, 2).map((i) => i.id),
    custTabs: [],
    active: () => true,
    modules: () => [],
    defaultTabs: () => [{ id: "home", name: "Principale", icon: "home", boxes: [] }],
    resolve: (id) => map.get(id) ?? null,
    catalog: () => items,
  };
}

describe("kit/floating-bar/favorites + dock-swatch (T7)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("gestisce fino a 32 preferiti, sincronizza favKey e non emette style inline HTML", async () => {
    const life = openLifetime();
    const map = new Map<string, unknown>();
    const hub = createFloatingBarStoreHub({
      read: <T>(k: string) => Promise.resolve((map.get(k) as T | undefined) ?? null),
      write: (k, v) => {
        map.set(k, v);
        return Promise.resolve();
      },
    });
    const allItems = Array.from({ length: 35 }, (_, i) => makeItem(`it-${i}`));
    const dock1 = document.createElement("div");
    const dock2 = document.createElement("div");
    document.body.append(dock1, dock2);

    const adapter1 = makeAdapter(allItems, dock1);
    const adapter2 = { ...makeAdapter(allItems, dock2), key: "svg-simple" as const };
    const st1 = hub.getStore("svg-full", "svg", ["it-0", "it-1"], () => adapter1.defaultTabs());
    const st2 = hub.getStore("svg-simple", "svg", ["it-0", "it-1"], () => adapter2.defaultTabs());

    const fav1 = createFavoritesDock({
      dockEl: dock1,
      adapter: adapter1,
      store: st1,
      hub,
      onMutate: vi.fn(),
      onRunItem: vi.fn(),
      onOpenCustomize: vi.fn(),
      onSideChange: (side) => void hub.setDockSide(side),
      lifetime: life,
    });
    const fav2 = createFavoritesDock({
      dockEl: dock2,
      adapter: adapter2,
      store: st2,
      hub,
      onMutate: vi.fn(),
      onRunItem: vi.fn(),
      onOpenCustomize: vi.fn(),
      onSideChange: (side) => void hub.setDockSide(side),
      lifetime: life,
    });

    for (let i = 2; i < MAX_FAV_ITEMS; i++) {
      expect(fav1.toggleFavorite(`it-${i}`)).toEqual({ added: true });
    }
    expect(fav1.toggleFavorite("it-32")).toEqual({ added: false, limitReached: true });
    expect(fav2.isFavorite("it-31")).toBe(true);
    expect(dock1.querySelectorAll(".fav-btn")).toHaveLength(MAX_FAV_ITEMS);
    expect(dock2.querySelectorAll(".fav-btn")).toHaveLength(MAX_FAV_ITEMS);

    await hub.setDockSide("sinistra");
    expect(dock1.dataset.side).toBe("sinistra");
    expect(dock2.dataset.side).toBe("sinistra");

    // Zero style="..." dentro il markup generato (le variabili usano style.setProperty)
    expect(dock1.querySelector(".fav-btn")?.getAttribute("style")).toContain("--item-accent");
    life.close();
  });

  it("il bottone del preferito ha il markup del simulatore: figura in .svb-ic, nome in .fav-btn-lbl, tip «nome|tasto», spento ma suggeribile", () => {
    const life = openLifetime();
    const hub = createFloatingBarStoreHub({ read: () => Promise.resolve(null), write: () => Promise.resolve() });
    const on: FloatingBarItem = { ...makeItem("on"), short: "Su", key: "Ctrl Z", on: true };
    const off: FloatingBarItem = { ...makeItem("off"), disabled: true, disabledReason: "niente da annullare" };
    const val: FloatingBarItem = { ...makeItem("val"), val: "3 pt" };
    const dock = document.createElement("div");
    document.body.append(dock);
    const adapter = makeAdapter([on, off, val], dock);
    const st = hub.getStore("svg-full", "svg", ["on", "off", "val"], () => adapter.defaultTabs());
    const onRunItem = vi.fn();
    createFavoritesDock({
      dockEl: dock, adapter, store: st, hub, onMutate: vi.fn(), onRunItem,
      onOpenCustomize: vi.fn(), onSideChange: vi.fn(), lifetime: life,
    });
    const b = (id: string) => dock.querySelector<HTMLButtonElement>(`.fav-btn[data-fb-id="${id}"]`)!;
    expect(b("on").querySelector(":scope > .svb-ic > svg")).not.toBeNull();
    expect(b("on").querySelector(":scope > .fav-btn-lbl")?.textContent).toBe("Su");
    expect(b("on").getAttribute("aria-pressed")).toBe("true");
    expect(b("on").dataset.tip).toBe("Strumento on|Ctrl Z");
    expect(b("off").disabled).toBe(false);
    expect(b("off").getAttribute("aria-disabled")).toBe("true");
    expect(b("off").dataset.tip).toBe("Strumento off: niente da annullare");
    b("off").click();
    expect(onRunItem).not.toHaveBeenCalled();
    // Spenta, Invio e Spazio non diventano un clic del browser (il banco di accessibilità lo conta).
    for (const key of ["Enter", " "]) {
      for (const type of ["keydown", "keyup"]) {
        const ev = new KeyboardEvent(type, { key, bubbles: true, cancelable: true });
        b("off").dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
      }
    }
    const tasto = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    b("on").dispatchEvent(tasto);
    expect(tasto.defaultPrevented).toBe(false);
    expect(b("val").classList.contains("fav-val")).toBe(true);
    expect(b("val").textContent).toBe("3 pt");
    expect(dock.querySelector(".fav-ic, .fav-lb, .fav-v")).toBeNull();
    life.close();
  });

  it("mostra .fb7-fav-style sul dock acceso, passa al ripiego .svb-util-swatch a dock spento e posiziona il popover dentro i limiti", () => {
    const life = openLifetime();
    const host = document.createElement("div");
    const dockEl = document.createElement("div");
    const utilEl = document.createElement("div");
    host.append(dockEl, utilEl);
    document.body.append(host);

    let side: DockSide = "basso";
    const editorRect = rect(0, 0, 1280, 760);
    const onSelectSide = vi.fn((next: DockSide) => {
      side = next;
    });

    const swatch = createDockStyleSwatch({
      dockEl,
      utilEl,
      getEditorRect: () => editorRect,
      getFreeBounds: () =>
        computeFreeBounds({
          editorRect,
          libOpen: true,
          dockVisible: true,
          dockSide: side,
        }),
      getDockSide: () => side,
      onSelectSide,
      lifetime: life,
    });

    const spec: FloatingBarDockStyleSpec = {
      swatchKind: "dual",
      html: "<span class='sw'></span>",
      vars: { "--sw-fill": "#006e46" },
      label: "Stile attivo",
      run: vi.fn(),
    };

    swatch.sync(spec, true, side);
    expect(dockEl.querySelector<HTMLElement>(".fb7-fav-style")?.hidden).toBe(false);
    expect(utilEl.querySelector<HTMLElement>(".svb-util-swatch")?.hidden).toBe(true);

    // Dock spento -> attiva il ripiego nella barra alta
    swatch.sync(spec, false, side);
    expect(dockEl.querySelector<HTMLElement>(".fb7-fav-style")?.hidden).toBe(true);
    expect(utilEl.querySelector<HTMLElement>(".svb-util-swatch")?.hidden).toBe(false);

    // Popover cambio lato da dock in basso -> ribaltato verso l'alto dentro FreeStageBounds
    swatch.sync(spec, true, "basso");
    const btn = dockEl.querySelector<HTMLElement>(".fb7-fav-style")!;
    vi.spyOn(btn, "getBoundingClientRect").mockReturnValue(new DOMRect(600, 700, 40, 40));
    swatch.openSidePopover(btn);

    const pop = host.querySelector<HTMLElement>(".pdk-pop")!;
    expect(pop).not.toBeNull();
    expect(pop.dataset.flippedY).toBe("true");
    pop.querySelector<HTMLButtonElement>('button[data-side-choice="destra"]')?.click();
    expect(onSelectSide).toHaveBeenCalledWith("destra");

    // Un clic dentro il riquadro lo lascia aperto, uno fuori lo chiude
    swatch.openSidePopover(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    host.querySelector(".pdk-pop")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(btn.hasAttribute("aria-expanded")).toBe(false);

    // Adattatore senza dockStyle -> nasconde entrambi
    swatch.sync(null, true, "destra");
    expect(dockEl.querySelector<HTMLElement>(".fb7-fav-style")?.hidden).toBe(true);
    expect(dockEl.querySelector<HTMLElement>(".fb7-fav-sep")?.hidden).toBe(true);
    expect(utilEl.querySelector<HTMLElement>(".svb-util-swatch")?.hidden).toBe(true);
    life.close();
  });

  it("chiama onMutate prima di aggiungere il preferito e tace quando l'elenco è pieno", () => {
    const life = openLifetime();
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const allItems = Array.from({ length: MAX_FAV_ITEMS + 1 }, (_, i) => makeItem(`it-${i}`));
    const dock = document.createElement("div");
    document.body.append(dock);
    const adapter = makeAdapter(allItems, dock);
    const st = hub.getStore("svg-full", "svg", ["it-0", "it-1"], () => adapter.defaultTabs());

    const seenBefore: string[][] = [];
    const onMutate = vi.fn(() => {
      seenBefore.push(st.items.slice());
    });
    const fav = createFavoritesDock({
      dockEl: dock,
      adapter,
      store: st,
      hub,
      onMutate,
      onRunItem: vi.fn(),
      onOpenCustomize: vi.fn(),
      onSideChange: vi.fn(),
      lifetime: life,
    });

    expect(fav.toggleFavorite("it-2")).toEqual({ added: true });
    expect(onMutate).toHaveBeenCalledWith("add-fav");
    expect(seenBefore[0]).toEqual(["it-0", "it-1"]);
    expect(st.items).toEqual(["it-0", "it-1", "it-2"]);

    for (let i = 3; i < MAX_FAV_ITEMS; i++) {
      expect(fav.toggleFavorite(`it-${i}`)).toEqual({ added: true });
    }
    onMutate.mockClear();
    expect(fav.toggleFavorite(`it-${MAX_FAV_ITEMS}`)).toEqual({ added: false, limitReached: true });
    expect(onMutate).not.toHaveBeenCalled();

    life.close();
  });
});
