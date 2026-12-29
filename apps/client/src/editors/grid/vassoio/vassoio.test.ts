// @vitest-environment happy-dom
//
// Il vassoio del foglio su un motore finto: le voci contro `vassoio.tsv`, i
// comandi che danno, lo stato premuto e spento, la sezione Tabella, Ctrl Z
// col fuoco nel vassoio, lo smontaggio, e che ogni comando delle schede di
// «Comandi» (`comandi/tabs.ts`, il nastro di prima) abbia ancora un posto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../__fixtures__/xlsx-grid.json";
import type { GridCellStyle, GridCommandState, GridSheetView, GridTable } from "../../../host/contract";
import { officePopNow, officePopOff, type OfficeControlSpec, type OfficeItemSpec } from "../../../kit/office-bar";
import { openLifetime } from "../../../ui/lifetime";
import { closeContextMenu, type MenuItem } from "../../../ui/menu";
import { CATALOG_COMMANDS, OWN_DIALOGS, mountGridPalette } from "../palette/commands";
import { commandMenuItems, type CommandMenuHost } from "../menu-comandi";
import { MINI_CONTROLS, contextEntries } from "../comandi/context";
import { RIBBON_TABS, controlIds, groupControls, type MenuEntry, type RibbonControl } from "../comandi/tabs";
import type { TrayEngine } from "../comandi/engine";
import type { RibbonView } from "../comandi/tabs/base";
import { readView } from "../vista";
import { traySpec } from "./sezioni";
import VASSOIO_TSV from "../../../../../../crates/fub-format-xlsx/tests/fixtures/vassoio.tsv?raw";
import { mountTray, type GridTray } from "./vassoio";

const SHEET: GridSheetView = {
  frozen_rows: 0,
  frozen_columns: 0,
  gridlines: true,
  headings: true,
  zoom: 100,
  right_to_left: false,
  mode: "normal",
  formulas: false,
  protected: false,
  print_gridlines: false,
  print_headings: false,
};

const TABLE: GridTable = {
  name: "Conti",
  row: 0,
  column: 0,
  rows: 4,
  columns: 3,
  header_row: true,
  totals_row: false,
  banded_rows: true,
  banded_columns: false,
  first_column: false,
  last_column: false,
  filter_button: true,
  style: "TableStyleMedium2",
};

/// Le righe di `vassoio.tsv`: voce → i comandi che può dare. Le righe
/// `menu-*` sono del menu contestuale (T38) e qui si saltano.
const TSV = (() => {
  const rows = new Map<string, Set<string>>();
  for (const line of VASSOIO_TSV.split("\n")) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    const [voce, comando] = line.split("\t");
    if (!voce || voce.startsWith("menu-")) continue;
    const set = rows.get(voce) ?? new Set<string>();
    if (comando && comando !== "-") set.add(comando);
    rows.set(voce, set);
  }
  return rows;
})();

/// Il comando di ogni finestra propria, per riconoscere una finestra aperta;
/// `cfQuick` è la finestra rapida delle regole del nastro (`comandi/tabs/home.ts`).
const DIALOG_COMMAND = new Map<string, string>([
  ...Object.entries(OWN_DIALOGS).flatMap(([id, own]) => (typeof own === "function" ? [] : [[typeof own === "string" ? own : own[0], id] as const])),
  ["cfQuick", "home.conditionalFormat"],
]);

interface Fake {
  engine: TrayEngine;
  calls: [string, unknown][];
  dialogs: [string, unknown][];
  commands: GridCommandState[];
  style: Partial<GridCellStyle> | undefined;
  tables: GridTable[];
  focus: { row: number; column: number };
  /** Da dove è partita la selezione, se non è di una cella sola. */
  anchor?: { row: number; column: number };
  writable: boolean;
  serves: boolean;
  refs: { sheet: string; range: string; active: string };
}

function fake(): Fake {
  const host = document.createElement("div");
  document.body.append(host);
  const state: Fake = {
    engine: null as unknown as TrayEngine,
    calls: [],
    dialogs: [],
    commands: fixture.session.commands.map((command) => ({ ...command })),
    style: undefined,
    tables: [],
    focus: { row: 5, column: 5 },
    writable: true,
    serves: true,
    refs: { sheet: "Foglio1", range: "B2", active: "B2" },
  };
  state.engine = {
    trayHost: () => host,
    commands: () => state.commands,
    commandable: () => true,
    servesCommands: () => state.serves,
    writable: () => state.writable,
    activeStyle: () => state.style as GridCellStyle | undefined,
    sheetView: () => SHEET,
    tables: () => state.tables,
    book: () => fixture.session.book as never,
    hiddenSheets: () => [],
    viewportSize: () => ({ width: 800, height: 600 }),
    selection: () => ({ focus: state.focus, anchor: state.anchor }),
    selectedObject: () => null,
    selectionRefs: () => state.refs,
    command: (id, params = "{}") => {
      state.calls.push([id, JSON.parse(params)]);
      return true;
    },
    openDialog: (id, params = "{}") => {
      state.dialogs.push([id, JSON.parse(params)]);
      return true;
    },
    // Le letture dei riquadri: un commento con il filo, una funzione.
    query: async (id) =>
      id === "cell.get"
        ? JSON.stringify({ cell: "F6", text: "", comment: { author: "Anna", text: "Base", replies: [], threaded: true } })
        : id === "formulas.functions"
          ? JSON.stringify([{ name: "SUM", category: "MathTrig", description: "" }])
          : null,
    writeFormula: () => true,
    focus: () => {},
  };
  return state;
}

/// Le voci dello spec, senza i separatori.
function controls(items: readonly OfficeItemSpec<RibbonView>[] | undefined): OfficeControlSpec<RibbonView>[] {
  return (items ?? []).filter((item): item is OfficeControlSpec<RibbonView> => item !== "|");
}

function specOf(f: Fake) {
  const life = openLifetime();
  const spec = traySpec({
    engine: f.engine,
    life,
    view: () => readView(f.engine),
    refresh: () => {},
    give: (id, params) => f.engine.command(id, params),
  });
  const all = [...controls(spec.left), ...spec.sections.flatMap((section) => controls(section.items)), ...controls(spec.right)];
  return { spec, all, life };
}

/// Le voci di un menu, scese nei sottomenu.
async function leaves(items: readonly MenuItem[]): Promise<MenuItem[]> {
  const out: MenuItem[] = [];
  for (const item of items) {
    if (item.items) out.push(...(await leaves(typeof item.items === "function" ? await item.items() : item.items)));
    else out.push(item);
  }
  return out;
}

let f: Fake;
let tray: GridTray | null = null;

beforeEach(() => {
  f = fake();
});

afterEach(() => {
  officePopOff();
  tray?.destroy();
  tray = null;
  closeContextMenu();
  document.body.replaceChildren();
});

const button = (id: string): HTMLElement => {
  const el = tray!.element.querySelector<HTMLElement>(`[data-c="${id}"]`);
  if (!el) throw new Error(`nessuna voce ${id}`);
  return el;
};

describe("il vassoio stretto", () => {
  /// Un vassoio largo 360 px: `ResizeObserver` dà la misura, ogni voce ne prende 30.
  function narrow(): () => void {
    const seen: (() => void)[] = [];
    const observed = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(private readonly run: ResizeObserverCallback) {}
      observe(el: Element) {
        if (el.classList.contains("of-bar")) seen.push(() => this.run([], this as unknown as ResizeObserver));
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const zone = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("of-bar") ? 360 : 150;
    });
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return [...this.querySelectorAll<HTMLElement>(":scope > [data-pri]")].filter((n) => !n.hidden && !n.hasAttribute("data-gone")).length * 30;
    });
    tray = mountTray(f.engine);
    seen.forEach((run) => run());
    return () => {
      globalThis.ResizeObserver = observed;
      zone.mockRestore();
      width.mockRestore();
    };
  }
  const menuRows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.context-menu [role^="menuitem"]')];
  const selected = (): HTMLElement => tray!.element.querySelector<HTMLElement>('.of-tab[aria-selected="true"]')!;

  it("a 360 px ogni voce di ogni sezione si raggiunge dal menu delle sezioni o da «Altri comandi»", () => {
    f.tables = [TABLE];
    f.focus = { row: 1, column: 1 };
    const { spec } = specOf(f);
    const view = readView(f.engine);
    const restore = narrow();
    try {
      expect(tray!.element.hasAttribute("data-tight")).toBe(true);
      expect(tray!.element.hasAttribute("data-slim")).toBe(true);
      selected().click();
      expect(menuRows()).toHaveLength(spec.sections.length);
      closeContextMenu();
      let folded = 0;
      for (const [at, section] of spec.sections.entries()) {
        selected().click();
        menuRows()[at]!.click();
        expect(selected().dataset.sec).toBe(section.id);
        const group = tray!.element.querySelector<HTMLElement>(`.of-sec[data-sec="${section.id}"]:not(.is-out)`)!;
        const inBar = [...group.querySelectorAll<HTMLElement>(":scope > [data-pri]:not([data-gone])")].filter((n) => !n.hidden).map((n) => n.dataset.c ?? n.querySelector<HTMLElement>("[data-c]")!.dataset.c);
        const more = tray!.element.querySelector<HTMLElement>("[data-more]")!;
        let inMenu: string[] = [];
        if (!more.hidden) {
          more.click();
          inMenu = menuRows().map((row) => row.textContent ?? "");
          closeContextMenu();
        }
        folded += inMenu.length;
        const wanted = controls(section.items).filter((item) => !item.when || item.when(view));
        for (const item of wanted) {
          const there = inBar.includes(item.id) || inMenu.some((text) => text.includes(item.name));
          expect(there, `${section.id}: ${item.id}`).toBe(true);
        }
        expect(inBar.length + inMenu.length, section.id).toBe(wanted.length);
      }
      expect(folded).toBeGreaterThan(0);
    } finally {
      restore();
    }
  });
});

describe("le voci del vassoio", () => {
  it("il pennello è l'unica modalità in mano: piegato, lo dice «Altri comandi»", () => {
    const { all } = specOf(f);
    expect(all.filter((item) => item.inHand).map((item) => item.id)).toEqual(["paint"]);
  });

  it("sono quelle di vassoio.tsv: nessuna voce senza riga, nessuna riga senza voce", () => {
    const { all } = specOf(f);
    const ids = all.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...TSV.keys()].sort());
  });

  it("la tabella della vista è quella della cella attiva, non di dove arriva la selezione", () => {
    f.tables = [TABLE];
    f.anchor = { row: 1, column: 1 };
    f.focus = { row: 90, column: 40 };
    expect(readView(f.engine).table).toBe(TABLE);
    f.anchor = { row: 90, column: 40 };
    f.focus = { row: 1, column: 1 };
    expect(readView(f.engine).table).toBeNull();
  });

  it("ogni voce dà soltanto i comandi che vassoio.tsv le assegna", async () => {
    const { spec, all } = specOf(f);
    spec.state?.();
    const view = readView(f.engine);
    for (const item of all) {
      const allowed = TSV.get(item.id)!;
      // Le voci della sezione Tabella si vedono soltanto dentro una tabella.
      f.tables = item.id.startsWith("t-") ? [TABLE] : [];
      f.focus = item.id.startsWith("t-") ? { row: 1, column: 1 } : { row: 5, column: 5 };
      const given = (): string[] => [
        ...f.calls.map(([id]) => id),
        ...f.dialogs.map(([dialog]) => DIALOG_COMMAND.get(dialog) ?? `finestra ${dialog}`),
      ];
      f.calls = [];
      f.dialogs = [];
      if (item.menu) {
        for (const leaf of await leaves(item.menu(view))) leaf.run?.();
      } else if (item.open || item.run) {
        // Un riquadro (`pop-*.ts`): ogni suo pulsante, uno per apertura.
        for (let at = 0; at < 80; at++) {
          officePopOff();
          const anchor = document.createElement("button");
          document.body.append(anchor);
          if (item.open) item.open(anchor);
          else item.run!(anchor);
          await new Promise((done) => setTimeout(done, 0));
          const pop = officePopNow();
          const buttons = pop ? [...pop.querySelectorAll<HTMLElement>("button")] : [];
          if (at >= buttons.length) break;
          const area = pop!.querySelector("textarea");
          if (area) area.value = "Risposta";
          buttons[at]!.click();
          await new Promise((done) => setTimeout(done, 0));
        }
      }
      for (const id of given()) expect(allowed, `${item.id} → ${id}`).toContain(id);
    }
  });
});

describe("il vassoio montato", () => {
  it("si monta sopra la barra della formula e il clic dà il comando con i suoi parametri", () => {
    tray = mountTray(f.engine);
    expect(f.engine.trayHost().contains(tray.element)).toBe(true);
    button("b").click();
    expect(f.calls).toContainEqual(["home.bold", { on: true }]);
    button("al-c").click();
    expect(f.calls).toContainEqual(["home.alignCenter", {}]);
  });

  it("lo stato premuto segue lo stile della cella", () => {
    tray = mountTray(f.engine);
    expect(button("b").getAttribute("aria-pressed")).toBe("false");
    f.style = { bold: true, horizontal: "center", wrap: true } as Partial<GridCellStyle>;
    tray.refresh();
    expect(button("b").getAttribute("aria-pressed")).toBe("true");
    expect(button("al-c").getAttribute("aria-pressed")).toBe("true");
    expect(button("al-l").getAttribute("aria-pressed")).toBe("false");
    expect(button("wrap").getAttribute("aria-pressed")).toBe("true");
    // Premuto, il clic toglie.
    button("b").click();
    expect(f.calls).toContainEqual(["home.bold", { on: false }]);
  });

  it("una voce spenta dice il perché del motore e non dà niente", () => {
    f.commands = f.commands.map((state) => (state.id === "home.bold" ? { ...state, enabled: false, reason: "La cella è protetta." } : state));
    tray = mountTray(f.engine);
    expect(button("b").getAttribute("aria-disabled")).toBe("true");
    expect(button("b").dataset.tip).toContain("protetta");
    expect(button("b").dataset.tip).not.toMatch(/\.\s*$/);
    button("b").click();
    expect(f.calls.some(([id]) => id === "home.bold")).toBe(false);
  });

  it("in sola lettura si spengono soltanto le voci che cambiano la cartella", () => {
    f.writable = false;
    tray = mountTray(f.engine);
    expect(button("b").getAttribute("aria-disabled")).toBe("true");
    expect(button("find").getAttribute("aria-disabled")).not.toBe("true");
  });

  it("una voce il cui comando la cartella non serve non si vede", () => {
    f.commands = f.commands.filter((state) => state.id !== "home.strikethrough");
    tray = mountTray(f.engine);
    expect(button("s").hasAttribute("data-gone")).toBe(true);
  });

  it("un riquadro aperto resta col fuoco sulla stessa cella e si chiude se la cella cambia", async () => {
    tray = mountTray(f.engine);
    button("cond").click();
    await new Promise((done) => setTimeout(done, 0));
    const pop = officePopNow();
    expect(pop?.querySelector(".xl-gb")).not.toBeNull();
    tray.refresh();
    expect(officePopNow()).toBe(pop);
    f.focus = { row: 6, column: 5 };
    tray.refresh();
    expect(officePopNow()).toBeNull();
  });

  it("la sezione Tabella compare con la cella in una tabella e sparisce fuori", () => {
    f.tables = [TABLE];
    tray = mountTray(f.engine);
    const tab = tray.element.querySelector<HTMLElement>('.of-tab[data-sec="table"]')!;
    expect(tab.hidden).toBe(true);
    f.focus = { row: 1, column: 1 };
    tray.refresh();
    expect(tab.hidden).toBe(false);
    tab.click();
    button("t-total").click();
    expect(f.calls).toContainEqual(["table.totalRow", { table: "Conti", on: true }]);
    f.focus = { row: 9, column: 9 };
    tray.refresh();
    expect(tab.hidden).toBe(true);
  });

  it("tace in Visualizzazione e quando la cartella non serve i comandi", () => {
    tray = mountTray(f.engine);
    expect(tray.element.hidden).toBe(false);
    // In Visualizzazione la barra resta, ma al posto delle sezioni dice che
    // cosa si può fare (come `x.bar.say` del simulatore).
    f.engine.trayHost().setAttribute("data-quiet", "");
    tray.refresh();
    expect(tray.element.hidden).toBe(false);
    expect(tray.element.hasAttribute("data-quiet")).toBe(true);
    f.engine.trayHost().removeAttribute("data-quiet");
    tray.refresh();
    expect(tray.element.hasAttribute("data-quiet")).toBe(false);
    f.serves = false;
    tray.refresh();
    expect(tray.element.hidden).toBe(true);
  });

  it("il pennello accende quello del motore, ne mostra lo stato e ridà il fuoco alla griglia", () => {
    let on = false;
    let focused = 0;
    Object.assign(f.engine, { startPaint: () => (on = !on), painting: () => on, focus: () => focused++ });
    tray = mountTray(f.engine);
    button("paint").click();
    tray.refresh();
    expect(button("paint").getAttribute("aria-pressed")).toBe("true");
    expect(focused).toBe(1);
    // Posato o spento dal motore, la voce lo segue.
    on = false;
    tray.refresh();
    expect(button("paint").getAttribute("aria-pressed")).toBe("false");
  });

  it("lo zoom apre il riquadro, che con la voce segue lo zoom del motore; chiuso il vassoio si chiude", () => {
    let zoom = 100;
    const asked: unknown[] = [];
    Object.assign(f.engine, {
      zoomPercent: () => zoom,
      previewZoom: () => {},
      commitZoom: () => {},
      zoomTo: (percent: number) => asked.push(percent),
      zoom100: () => asked.push("100"),
      zoomSelection: () => asked.push("sel"),
    });
    tray = mountTray(f.engine);
    expect(button("zoom").textContent).toBe("100%");
    button("zoom").click();
    const box = officePopNow()!;
    expect(box.querySelector('[data-zto="100"]')!.hasAttribute("data-on")).toBe(true);
    zoom = 150;
    tray.refresh();
    expect(button("zoom").textContent).toBe("150%");
    expect(box.querySelector('[data-zto="150"]')!.hasAttribute("data-on")).toBe(true);
    box.querySelector<HTMLElement>('[data-zx="sel"]')!.click();
    tray.element.querySelector<HTMLElement>('.of-tab[data-sec="view"]')!.click();
    button("v-zsel").click();
    expect(asked).toEqual(["sel", "sel"]);
    tray.destroy();
    tray = null;
    expect(box.isConnected).toBe(false);
  });

  it("Trova apre la finestra se il motore non sa servire la riga", () => {
    tray = mountTray(f.engine);
    button("find").click();
    expect(f.dialogs).toEqual([["find", {}]]);
  });

  it("Ctrl Z e Ctrl Y col fuoco nel vassoio annullano e ripetono la cartella", () => {
    tray = mountTray(f.engine);
    button("b").dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    button("b").dispatchEvent(new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true }));
    expect(f.calls.slice(-2)).toEqual([
      ["edit.undo", {}],
      ["edit.redo", {}],
    ]);
  });

  it("Annulla si accende col testo battuto in una cella, anche su una cartella senza passi", () => {
    f.commands = f.commands.map((command) => (command.id === "edit.undo" ? { ...command, enabled: false } : command));
    let typed = false;
    (f.engine as { hasPending?: () => boolean }).hasPending = () => typed;
    tray = mountTray(f.engine);
    const off = () => button("undo").matches(":disabled, [aria-disabled='true']");
    expect(off()).toBe(true);
    typed = true;
    tray.refresh();
    expect(off()).toBe(false);
    f.writable = false;
    tray.refresh();
    expect(off()).toBe(true);
  });

  it("smontato non lascia niente: né l'elemento né gli ascolti", () => {
    tray = mountTray(f.engine);
    const el = tray.element;
    const b = button("b");
    tray.destroy();
    tray = null;
    expect(el.isConnected).toBe(false);
    b.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
    expect(f.calls).toEqual([]);
  });

  it("porta il menu del tasto destro e la mini-barra, e tace dove tace il vassoio", () => {
    tray = mountTray(f.engine);
    expect(tray.contextMenu("cell").length).toBeGreaterThan(0);
    const host = document.createElement("div");
    document.body.append(host);
    const off = tray.mountMini(host);
    host.querySelector<HTMLElement>('[data-c="home.italic"]')!.click();
    expect(f.calls.map(([id]) => id)).toEqual(["home.italic"]);
    off();
    expect(host.childElementCount).toBe(0);
    // In Visualizzazione niente menu e niente mini-barra.
    f.engine.trayHost().setAttribute("data-quiet", "");
    expect(tray.contextMenu("cell")).toEqual([]);
    tray.mountMini(host);
    expect(host.childElementCount).toBe(0);
  });
});

describe("ciò che dava il nastro", () => {
  it("ogni comando delle schede si trova ancora: vassoio, tasto destro, mini-barra, «Comandi» o tavolozza", async () => {
    // Le schede del nastro sono rimaste come dati (`comandi/tabs.ts`): ogni
    // comando che un loro controllo dava deve avere ancora un posto.
    const view: RibbonView = { ...readView(f.engine), hidden: [{ id: "s2", name: "Nascosto" }] } as RibbonView;
    const flat = (entries: readonly MenuEntry[]): MenuEntry[] =>
      entries.flatMap((entry) => {
        const inner = entry.submenu?.();
        return [entry, ...(inner && !(inner instanceof Promise) ? flat(inner) : [])];
      });
    const ribbon = new Set<string>();
    for (const tab of RIBBON_TABS) {
      for (const group of tab.groups) {
        for (const control of groupControls(group) as RibbonControl[]) {
          for (const id of controlIds(control, view)) ribbon.add(id);
          const any = control as unknown as { kind: string; menu?: (v: RibbonView) => unknown; items?: (v: RibbonView) => unknown };
          const items = any.kind === "split" ? any.menu?.(view) : any.kind === "menu" ? any.items?.(view) : [];
          if (Array.isArray(items)) for (const entry of flat(items as MenuEntry[])) if (entry.id) ribbon.add(entry.id);
        }
      }
    }
    const given = new Set<string>([...TSV.values()].flatMap((set) => [...set]));
    for (const id of MINI_CONTROLS) given.add(id);
    const views = [view, { ...view, object: { kind: "chart", id: "c1" } } as unknown as RibbonView];
    for (const target of ["cell", "row", "column", "corner", "sheet", "object"] as const) {
      for (const one of views) {
        let entries: readonly MenuEntry[] = [];
        try {
          entries = contextEntries(target, one);
        } catch {
          entries = [];
        }
        for (const entry of flat(entries)) if (entry.id) given.add(entry.id);
      }
    }
    const allOn: GridCommandState[] = CATALOG_COMMANDS.map((command) => ({ id: command.motore, enabled: true, reason: null }));
    const paletteEngine = { ...f.engine, commands: () => allOn, run: async () => ({ ok: true, result: null }), sheetNames: () => ["Foglio1"], book: () => null };
    const palette = mountGridPalette(paletteEngine as never);
    for (const entry of palette.commands()) given.add(entry.id.replace(/^fogli\./, ""));
    const seen = new Set<string>();
    const host: CommandMenuHost = {
      engine: { ...f.engine, commands: () => allOn },
      palette: () => palette.commands(),
      contextShown: () => true,
      cellStyleName: (name) => name,
    };
    const walk = async (items: readonly MenuItem[]): Promise<void> => {
      for (const item of items) if (item.items) await walk(typeof item.items === "function" ? await item.items() : item.items);
    };
    await walk(commandMenuItems(view, host, document.createElement("button"), seen));
    closeContextMenu();
    for (const id of seen) given.add(id);
    expect(ribbon.size).toBeGreaterThan(100);
    const lost = [...ribbon].filter((id) => !given.has(id)).sort();
    expect(lost, "comandi del nastro che nessuno dà più").toEqual([]);
  });
});
