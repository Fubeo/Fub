// @vitest-environment happy-dom
//
// La mini-barra del foglio col vassoio: i controlli di `MINI_CONTROLS`, il
// loro stato, l'elenco di un campo, il menu che si chiude, lo smontaggio.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fixture from "../../../__fixtures__/xlsx-grid.json";
import type { GridCellStyle, GridCommandState } from "../../../host/contract";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { RibbonEngine } from "../ribbon/ribbon";
import { readView } from "../vista";
import type { TrayContext } from "./sezioni";
import { closeContextMenu, showContextMenu } from "../../../ui/menu";
import { officePopNow, officePopOff } from "../../../kit/office-bar";
import { MINI_CONTROLS } from "../ribbon/context";
import { mountTrayMini } from "./mini";

interface Fake {
  ctx: TrayContext;
  life: Lifetime;
  calls: [string, unknown][];
  dialogs: string[];
  commands: GridCommandState[];
  style: Partial<GridCellStyle> | undefined;
  selection: { anchor?: { row: number; column: number }; focus: { row: number; column: number } };
  writable: boolean;
  commandable: boolean;
  commented: boolean;
}

function fake(): Fake {
  const life = openLifetime();
  const state: Fake = {
    ctx: null as unknown as TrayContext,
    life,
    calls: [],
    dialogs: [],
    commands: fixture.session.commands.map((command) => ({ ...command })),
    style: undefined,
    selection: { focus: { row: 2, column: 1 } },
    writable: true,
    commandable: true,
    commented: false,
  };
  const engine = {
    commands: () => state.commands,
    commandable: () => state.commandable,
    writable: () => state.writable,
    activeStyle: () => state.style as GridCellStyle | undefined,
    activeComment: () => state.commented,
    sheetView: () => undefined,
    tables: () => [],
    book: () => fixture.session.book as never,
    hiddenSheets: () => [],
    viewportSize: () => ({ width: 800, height: 600 }),
    selection: () => state.selection,
    selectedObject: () => null,
    openDialog: (id: string) => {
      state.dialogs.push(id);
      return true;
    },
  } as unknown as RibbonEngine;
  state.ctx = {
    engine,
    life,
    view: () => readView(engine),
    refresh: () => {},
    give: (id, params = "{}") => {
      state.calls.push([id, JSON.parse(params)]);
      return true;
    },
  };
  return state;
}

let f: Fake;
let host: HTMLElement;
let off: () => void = () => {};

beforeEach(() => {
  f = fake();
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  off();
  officePopOff();
  closeContextMenu();
  document.body.replaceChildren();
});

const button = (id: string): HTMLButtonElement => host.querySelector<HTMLButtonElement>(`[data-c="${id}"]`)!;
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe("la mini-barra del foglio col vassoio", () => {
  it("ha i controlli di sempre, nell'ordine, con lo stacco prima del numero", () => {
    off = mountTrayMini(f.ctx, host);
    const bar = host.querySelector(".of-mini")!;
    expect(bar.getAttribute("role")).toBe("toolbar");
    expect([...bar.querySelectorAll<HTMLElement>("[data-c]")].map((el) => el.dataset.c)).toEqual([...MINI_CONTROLS]);
    expect(button("home.percent").previousElementSibling?.className).toBe("gsep");
    for (const el of bar.querySelectorAll("button")) {
      expect(el.getAttribute("aria-label")).toBeTruthy();
      expect(el.childElementCount, el.dataset.c).toBeGreaterThan(0);
    }
  });

  it("mostra lo stato della cella e la percentuale premuta torna a Generale", () => {
    f.style = { bold: true, italic: false, number_format: "0%", font: "Arial", font_size: 14 } as Partial<GridCellStyle>;
    off = mountTrayMini(f.ctx, host);
    expect(button("home.bold").getAttribute("aria-pressed")).toBe("true");
    expect(button("home.italic").getAttribute("aria-pressed")).toBe("false");
    expect(button("home.percent").getAttribute("aria-pressed")).toBe("true");
    expect(button("home.fontName").textContent).toBe("Arial");
    expect(button("home.fontSize").textContent).toBe("14");
    button("home.percent").click();
    expect(f.calls).toEqual([["home.numberFormat", { format: "General" }]]);
  });

  it("un campo apre il suo elenco, e la scelta dà il comando", () => {
    off = mountTrayMini(f.ctx, host);
    button("home.fontSize").click();
    const list = officePopNow()!;
    expect(list.dataset.menuKeep).toBe("");
    [...list.querySelectorAll("button")].find((el) => el.textContent === "20")!.click();
    expect(f.calls).toEqual([["home.fontSize", { size: 20 }]]);
    expect(officePopNow()).toBeNull();
  });

  it("Esc chiude prima l'elenco e poi il menu; un gesto chiude il menu", async () => {
    showContextMenu({ x: 10, y: 10 }, [{ label: "Voce", run: () => {} }], { strip: (strip) => mountTrayMini(f.ctx, strip) });
    host = document.querySelector<HTMLElement>(".context-strip")!;
    expect(host.classList.contains("context-strip-mini")).toBe(true);
    button("home.fontName").click();
    const esc = (): boolean =>
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    esc();
    expect(officePopNow()).toBeNull();
    expect(document.getElementById("context-menu")).not.toBeNull();
    button("home.bold").click();
    expect(f.calls.map(([id]) => id)).toEqual(["home.bold"]);
    await tick();
    expect(document.querySelector(".context-menu:not([aria-hidden=true])")).toBeNull();
  });

  it("un controllo spento dice il perché e non dà niente, uno non servito non c'è", () => {
    f.commands = f.commands
      .filter(({ id }) => id !== "home.comma")
      .map((state) => (state.id === "home.bold" ? { ...state, enabled: false, reason: "La cella è protetta." } : state));
    off = mountTrayMini(f.ctx, host);
    expect(button("home.bold").getAttribute("aria-disabled")).toBe("true");
    expect(button("home.bold").dataset.tip).toMatch(/: .*La cella è protetta»$/);
    button("home.bold").click();
    expect(f.calls).toEqual([]);
    expect(button("home.comma")).toBeNull();
  });

  it("montata due volte resta una, e chi la toglie non lascia niente", () => {
    const first = mountTrayMini(f.ctx, host);
    off = mountTrayMini(f.ctx, host);
    expect(host.querySelectorAll(".of-mini")).toHaveLength(1);
    first();
    expect(host.classList.contains("context-strip-mini")).toBe(true);
    button("home.fontName").click();
    expect(officePopNow()).not.toBeNull();
    off();
    expect(officePopNow()).toBeNull();
    expect(host.childElementCount).toBe(0);
    expect(host.classList.contains("context-strip-mini")).toBe(false);
  });

  it("se ne va col vassoio, e senza comandi non nasce", () => {
    off = mountTrayMini(f.ctx, host);
    f.life.close();
    expect(host.childElementCount).toBe(0);
    f = fake();
    f.commandable = false;
    off = mountTrayMini(f.ctx, host);
    expect(host.childElementCount).toBe(0);
  });
});
