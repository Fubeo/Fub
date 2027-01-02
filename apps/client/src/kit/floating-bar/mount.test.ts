// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BAR_STATE_PREFIX, FAV_STATE_PREFIX, createFloatingBarStoreHub } from "./store";
import { attachFloatingBarDebugApi, LIVE_FLOATING_BARS, mountFloatingBar } from "./index";
import { openLifetime } from "../../ui/lifetime";
import type { FloatingBarAdapter, FloatingBarItem, FloatingBarModule } from "./types";

function buildHost(key: "svg-full" | "docx") {
  const el = document.createElement("div");
  const bar = document.createElement("div");
  const ribAfter = document.createElement("div");
  const dock = document.createElement("div");
  const stage = document.createElement("div");
  el.append(bar, ribAfter, dock, stage);
  document.body.append(el);

  const items: FloatingBarItem[] = ["pen", "rect", "oval", "star"].map((id) => ({
    id,
    group: "tool",
    label: `Strumento ${id}`,
    icon: "<svg></svg>",
    run: vi.fn(),
  }));
  const modDraw: FloatingBarModule = {
    id: "draw",
    title: "Disegno",
    icon: "pen",
    defaultView: "tiles",
    defaultItems: ["pen", "rect"],
  };
  const modShapes: FloatingBarModule = {
    id: "shapes",
    title: "Forme",
    icon: "star",
    defaultView: "rows",
    defaultItems: ["oval", "star"],
  };
  let isActive = true;
  const adapter: FloatingBarAdapter = {
    key,
    favKey: key === "svg-full" ? "svg" : "docx",
    el,
    bar,
    ribAfter,
    dock,
    stage,
    defaults: ["pen"],
    custTabs: [],
    active: () => isActive,
    modules: () => [modDraw, modShapes],
    defaultTabs: () => [
      {
        id: "home",
        name: "Principale",
        icon: "home",
        boxes: [{ id: "draw", w: "fit", size: "auto", view: null, order: null, extra: [] }],
      },
      {
        id: "insert",
        name: "Inserisci",
        icon: "plus",
        boxes: [{ id: "shapes", w: "fit", size: "auto", view: null, order: null, extra: [] }],
      },
    ],
    resolve: (id) => items.find((i) => i.id === id) ?? null,
    catalog: () => items,
    dockStyle: () => ({
      swatchKind: "dot",
      html: "<span class='dot'></span>",
      label: "Stile",
      run: vi.fn(),
    }),
  };

  return { el, adapter, setActive: (next: boolean) => { isActive = next; } };
}

describe("kit/floating-bar/mount + debug API (T13)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("monta la barra, isola due istanze in split, gestisce active()=false, cambio lingua, API __fub.barre e teardown", () => {
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const langListeners = new Set<() => void>();
    const onLanguage = (cb: () => void) => {
      langListeners.add(cb);
      return () => {
        langListeners.delete(cb);
      };
    };

    const svgHost = buildHost("svg-full");
    const docxHost = buildHost("docx");
    const fbSvg = mountFloatingBar(svgHost.adapter, { hub, onLanguage });
    const fbDocx = mountFloatingBar(docxHost.adapter, { hub, onLanguage });

    expect(svgHost.adapter.bar.dataset.v61).toBe("on");
    expect(fbSvg.snapshot().openTab).toBe("home");
    expect(fbDocx.snapshot().openTab).toBe("home");

    // Isolamento preferiti tra svg e docx in split
    expect(fbSvg.addFav("rect")).toEqual({ ok: true });
    expect(fbDocx.state.items).toEqual(["pen"]);

    // Debug API window.__fub.barre
    const debug = attachFloatingBarDebugApi();
    expect(debug.get("svg-full")).toBe(fbSvg);
    expect(debug.setLibraryOpen("svg-full", true)).toBe(true);
    expect(fbSvg.isLibraryOpen()).toBe(true);
    expect(fbDocx.isLibraryOpen()).toBe(false);
    expect(debug.setCustomizing("svg-full", true)).toBe(true);
    expect(fbSvg.isCustomizing()).toBe(true);
    expect(debug.addBox("svg-full", "shapes", "home")).toBe(true);
    expect(debug.bringBox("svg-full", "shapes")).toBe(true);
    expect(fbSvg.state.tabs[0]!.boxes[0]!.id).toBe("shapes");

    // Cambio lingua live non chiude Libreria né schede
    for (const fn of langListeners) fn();
    expect(fbSvg.isLibraryOpen()).toBe(true);

    // active()=false nasconde ripiano, Libreria e personalizzazione senza perdere stato
    svgHost.setActive(false);
    fbSvg.sync();
    expect(fbSvg.ribEl.hidden).toBe(true);
    expect(fbSvg.isLibraryOpen()).toBe(false);
    expect(fbSvg.isCustomizing()).toBe(false);

    // Teardown pulito
    fbSvg.destroy();
    fbDocx.destroy();
    expect(debug.get("svg-full")).toBeNull();
    expect(svgHost.el.querySelector(".svb-rib")).toBeNull();
  });

  it("chiusa la vita dell'editor, la barra esce dall'elenco globale (niente editor chiusi trattenuti)", () => {
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const lifetime = openLifetime();
    const fb = mountFloatingBar(buildHost("svg-full").adapter, { hub, lifetime });
    expect(LIVE_FLOATING_BARS.has(fb)).toBe(true);
    lifetime.close();
    expect(LIVE_FLOATING_BARS.has(fb)).toBe(false);
  });

  it("ridisegna schede, ripiano nascosto e preferiti dopo l'idratazione asincrona", async () => {
    const saved = new Map<string, unknown>([
      [
        `${BAR_STATE_PREFIX}svg-full`,
        {
          v: 1,
          pinned: false,
          ribLabels: true,
          lastTab: "home",
          seq: 1,
          tabs: [
            {
              id: "home",
              name: "Mia",
              icon: "home",
              boxes: [{ id: "draw", w: "fit", size: "auto", view: null, order: null, extra: [] }],
            },
          ],
        },
      ],
      [
        `${FAV_STATE_PREFIX}svg`,
        { v: 1, favOn: true, favLabels: false, items: ["rect"] },
      ],
    ]);
    const hub = createFloatingBarStoreHub({
      read: <T>(key: string) => Promise.resolve((saved.get(key) as T | undefined) ?? null),
      write: (key, value) => {
        saved.set(key, value);
        return Promise.resolve();
      },
    });
    const host = buildHost("svg-full");
    const fb = mountFloatingBar(host.adapter, { hub });

    await new Promise<void>((r) => setTimeout(r, 0));
    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    const head = host.adapter.bar.querySelector<HTMLElement>('.svb-head[data-tab-id="home"]');
    expect(head?.querySelector(".svb-lbl")?.textContent).toBe("Mia");
    expect(fb.ribEl.hidden).toBe(true);
    expect(host.adapter.dock?.querySelector('.fav-btn[data-fb-id="rect"]')).not.toBeNull();
    expect(host.adapter.dock?.querySelector('.fav-btn[data-fb-id="pen"]')).toBeNull();

    fb.destroy();
  });

  it("sincronizza due barre sullo stesso hub e chiave al frame successivo", async () => {
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const host1 = buildHost("svg-full");
    const host2 = buildHost("svg-full");
    const fb1 = mountFloatingBar(host1.adapter, { hub });
    const fb2 = mountFloatingBar(host2.adapter, { hub });

    fb1.setRibLabels(false);
    fb1.addFav("rect");

    await new Promise<void>((r) => requestAnimationFrame(() => r()));

    expect(fb2.ribEl.dataset.ribLabels).toBe("off");
    expect(host2.adapter.dock?.querySelector('.fav-btn[data-fb-id="rect"]')).not.toBeNull();
    expect(fb2.ribEl.querySelector<HTMLElement>('[data-svb-pin="rect"]')?.getAttribute("aria-pressed")).toBe("true");

    fb1.destroy();
    fb2.destroy();
  });

  it("mutateBox aggiorna il riquadro della scheda aperta quando il modulo è in due schede", () => {
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const host = buildHost("svg-full");
    const adapter: FloatingBarAdapter = {
      ...host.adapter,
      defaultTabs: () => [
        {
          id: "home",
          name: "Principale",
          icon: "home",
          boxes: [{ id: "draw", w: "fit", size: "auto", view: null, order: null, extra: [] }],
        },
        {
          id: "insert",
          name: "Inserisci",
          icon: "plus",
          boxes: [{ id: "draw", w: "fit", size: "auto", view: null, order: null, extra: [] }],
        },
      ],
    };
    const fb = mountFloatingBar(adapter, { hub });

    fb.openTab("insert");
    fb.setBoxView("draw", "rows");

    const homeBox = fb.state.tabs.find((tb) => tb.id === "home")?.boxes.find((b) => b.id === "draw");
    const insertBox = fb.state.tabs.find((tb) => tb.id === "insert")?.boxes.find((b) => b.id === "draw");
    expect(insertBox?.view).toBe("rows");
    expect(homeBox?.view).toBeNull();

    fb.destroy();
  });

  it("addFav e removeFav non lasciano passi vuoti su Annulla e passano da normId", () => {
    const hub = createFloatingBarStoreHub({
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    });
    const host = buildHost("svg-full");
    const adapter: FloatingBarAdapter = {
      ...host.adapter,
      normId: (id) => (id === "tool:rect" ? "rect" : id),
    };
    const fb = mountFloatingBar(adapter, { hub });

    expect(fb.addFav("pen")).toEqual({ ok: false, reason: "duplicate" });
    expect(fb.undo()).toBe(false);
    expect(fb.removeFav("inesistente")).toEqual({ ok: false, reason: "missing" });
    expect(fb.undo()).toBe(false);

    expect(fb.addFav("tool:rect")).toEqual({ ok: true });
    expect(fb.state.items).toContain("rect");
    expect(fb.state.items).not.toContain("tool:rect");
    expect(fb.removeFav("tool:rect")).toEqual({ ok: true });
    expect(fb.state.items).not.toContain("rect");

    fb.destroy();
  });
});
