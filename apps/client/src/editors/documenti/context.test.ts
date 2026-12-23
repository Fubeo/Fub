import { describe, expect, it, vi } from "vitest";
import { MENU_RULE, type SurfaceMenu } from "../core/editor-menu";
import {
  composeMenu,
  createPartContext,
  MENU_MAX_GROUPS,
  MENU_MAX_ITEMS,
  POINTER_PRIORITY,
  type DxMenuPart,
  type DxStateValue,
  type PartContextDeps,
} from "./context";

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  broken: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
};

function deps(dev = true): PartContextDeps {
  return {
    doc: {} as PartContextDeps["doc"],
    file: {} as PartContextDeps["file"],
    pane: {} as PartContextDeps["pane"],
    painter: {} as PartContextDeps["painter"],
    layers: {} as PartContextDeps["layers"],
    shell: { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() },
    initial: INITIAL,
    dev,
  };
}

const pointer = {} as PointerEvent;
const key = (k: string): KeyboardEvent => ({ key: k }) as KeyboardEvent;
const menuPart = (priority: number, menu: SurfaceMenu | null): DxMenuPart => ({ priority, menu: () => menu });

describe("il puntatore", () => {
  it("va prima a chi ha la priorità più alta, a pari priorità a chi l'ha chiesto prima", () => {
    const { context } = createPartContext(deps());
    const seen: string[] = [];
    context.pointer.claim(POINTER_PRIORITY.text, () => (seen.push("testo"), true));
    context.pointer.claim(POINTER_PRIORITY.ink, () => (seen.push("inchiostro"), false));
    context.pointer.claim(POINTER_PRIORITY.objects, () => (seen.push("oggetto 1"), false));
    context.pointer.claim(POINTER_PRIORITY.objects, () => (seen.push("oggetto 2"), true));
    expect(context.pointer.dispatch(pointer)).toBe(true);
    expect(seen).toEqual(["inchiostro", "oggetto 1", "oggetto 2"]);
  });

  it("chi smonta non riceve più niente, e senza nessuno il gesto non è preso", () => {
    const { context } = createPartContext(deps());
    const handler = vi.fn(() => true);
    const off = context.pointer.claim(POINTER_PRIORITY.text, handler);
    off();
    off();
    expect(context.pointer.dispatch(pointer)).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("la tastiera", () => {
  it("Esc chiude soltanto lo strato in cima", () => {
    const { context } = createPartContext(deps());
    const below = vi.fn();
    const top = vi.fn();
    context.keys.push({ close: below });
    context.keys.push({ close: top });
    expect(context.keys.dispatch(key("Escape"))).toBe(true);
    expect(top).toHaveBeenCalledTimes(1);
    expect(below).not.toHaveBeenCalled();
    expect(context.keys.depth()).toBe(1);
    expect(context.keys.dispatch(key("Escape"))).toBe(true);
    expect(below).toHaveBeenCalledTimes(1);
    expect(context.keys.dispatch(key("Escape"))).toBe(false);
  });

  it("gli altri tasti provano gli strati dall'alto, finché uno li prende", () => {
    const { context } = createPartContext(deps());
    const seen: string[] = [];
    context.keys.push({ close: () => {}, key: () => (seen.push("sotto"), true) });
    const off = context.keys.push({ close: () => {}, key: () => (seen.push("sopra"), false) });
    expect(context.keys.dispatch(key("a"))).toBe(true);
    expect(seen).toEqual(["sopra", "sotto"]);
    off();
    expect(context.keys.depth()).toBe(1);
  });
});

describe("un posto dove si scrive", () => {
  it("prende Esc, e non conta fra le cose aperte", () => {
    const { context } = createPartContext(deps());
    const place = vi.fn();
    context.keys.push({ place: true, close: place });
    expect(context.keys.depth()).toBe(0);
    const off = context.keys.push({ close: () => {} });
    expect(context.keys.depth()).toBe(1);
    off();
    expect(context.keys.dispatch(key("b"))).toBe(false);
    expect(context.keys.dispatch(key("Escape"))).toBe(true);
    expect(place).toHaveBeenCalledTimes(1);
  });
});

describe("il bus", () => {
  it("porta gli eventi dell'elenco a chi li ascolta", () => {
    const { context } = createPartContext(deps());
    const open = vi.fn();
    const off = context.bus.on("drawing:open", open);
    context.bus.emit("drawing:open", { id: "d1" });
    off();
    context.bus.emit("drawing:open", { id: "d2" });
    expect(open.mock.calls).toEqual([[{ id: "d1" }]]);
  });

  it("un evento fuori dall'elenco è un errore in sviluppo e un avviso in produzione", () => {
    const unknown = "inventato" as never;
    expect(() => createPartContext(deps(true)).context.bus.emit(unknown)).toThrow(/sconosciuto/);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { context } = createPartContext(deps(false));
    context.bus.on(unknown, () => {});
    context.bus.emit(unknown);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("lo stato", () => {
  it("avvisa solo di un cambio vero, con lo stato di prima", () => {
    const { context } = createPartContext(deps());
    const listener = vi.fn();
    context.state.subscribe(listener);
    context.state.set({ mode: "pagina", zoom: undefined });
    expect(listener).not.toHaveBeenCalled();
    context.state.set({ mode: "lettura" });
    expect(listener).toHaveBeenCalledTimes(1);
    const [now, before] = listener.mock.calls[0]!;
    expect(now.mode).toBe("lettura");
    expect(before.mode).toBe("pagina");
    expect(context.state.get().zoom).toBe(1);
  });
});

describe("il menu composto", () => {
  it("nessuna parte risponde: nessun menu", () => {
    expect(composeMenu([menuPart(10, null)], null)).toBeNull();
  });

  it("il bersaglio è della parte più alta, e le voci restano nei tetti", () => {
    const text = menuPart(10, {
      target: { kind: "text" },
      context: ["a", "b", MENU_RULE, "c", "d", "x"],
      edit: ["incolla"],
    });
    const object = menuPart(30, {
      target: { kind: "image", label: "Foto" },
      context: ["f", "g", "h", MENU_RULE, "i", "j"],
      clipboard: { offers: { copy: true }, run: () => {} },
    });
    const menu = composeMenu([text, object], { x: 1, y: 2 })!;
    expect(menu.target).toEqual({ kind: "image", label: "Foto" });
    const groups = menu.context!.join(",").split(MENU_RULE);
    const items = menu.context!.filter((entry) => entry !== MENU_RULE);
    expect(groups.length).toBeLessThanOrEqual(MENU_MAX_GROUPS);
    expect(items.length).toBeLessThanOrEqual(MENU_MAX_ITEMS);
    expect(items).toEqual(["f", "g", "h", "i", "j", "a", "b"]);
    // Il gruppo che non ci sta non si perde: si trova scrivendo.
    expect(menu.searchable).toEqual(["c", "d", "x"]);
    expect(menu.clipboard?.offers).toEqual({ copy: true });
    expect(menu.edit).toEqual(["incolla"]);
    expect(menu.miniBar).toBe(false);
  });
});

describe("le offerte e lo smontaggio", () => {
  it("una seconda offerta delle azioni, finché c'è la prima, è rifiutata", () => {
    const { context, offers } = createPartContext(deps());
    const first = {} as never;
    const off = context.offer.actions(first);
    expect(() => context.offer.actions({} as never)).toThrow(/seconda offerta/);
    expect(offers.actions()).toBe(first);
    off();
    expect(offers.actions()).toBeNull();
    const second = {} as never;
    context.offer.actions(second);
    expect(offers.actions()).toBe(second);
  });

  it("le offerte avvisano la shell, e le zone vanno in ordine", () => {
    const { context, offers } = createPartContext(deps());
    const changed = vi.fn();
    offers.subscribe(changed);
    const later = {} as HTMLElement;
    const sooner = {} as HTMLElement;
    context.offer.zone(later, 2);
    context.offer.zone(sooner, 1);
    context.offer.status(() => [{ id: "pagina", text: "Pagina 1 di 2" }]);
    expect(offers.zones()).toEqual([sooner, later]);
    expect(offers.status().map((item) => item.id)).toEqual(["pagina"]);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("una parte che si rompe non ferma le altre, e la chiusura smonta tutto all'indietro, una volta", () => {
    const handle = createPartContext(deps());
    const order: string[] = [];
    const errors = handle.mountParts([
      {
        name: "prima",
        mount: (ctx) => {
          ctx.offer.menu(menuPart(10, { target: { kind: "text" } }));
          return () => order.push("prima");
        },
      },
      {
        name: "rotta",
        mount: () => {
          throw new Error("no");
        },
      },
      {
        name: "terza",
        mount: (ctx) => {
          ctx.pointer.claim(POINTER_PRIORITY.text, () => true);
          ctx.keys.push({ close: () => {} });
          ctx.offer.status(() => [{ id: "parole", text: "3 parole" }]);
          return () => {
            order.push("terza");
            throw new Error("smontaggio rotto");
          };
        },
      },
    ]);
    expect(errors.map((each) => each.part)).toEqual(["rotta"]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const changed = vi.fn();
    handle.offers.subscribe(changed);
    handle.close();
    handle.close();
    expect(order).toEqual(["terza", "prima"]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    const { context, offers } = handle;
    expect(context.signal.aborted).toBe(true);
    expect(context.pointer.dispatch(pointer)).toBe(false);
    expect(context.keys.depth()).toBe(0);
    expect(offers.menu(null)).toBeNull();
    expect(offers.status()).toEqual([]);
    // Chiuso, nessuno si iscrive più e nessuno avvisa più la shell.
    context.offer.panel({} as never);
    expect(offers.panels()).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });
});
