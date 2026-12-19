// @vitest-environment happy-dom
//
// Il menu del tasto destro del foglio col vassoio: voci, ordine e separatori
// di `xlCtx`, il testo col numero, la voce spenta col perché, la sola lettura.
import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../../__fixtures__/xlsx-grid.json";
import type { GridCellStyle, GridCommandState } from "../../../host/contract";
import { officePopNow, officePopOff } from "../../../kit/office-bar";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { RibbonEngine } from "../ribbon/ribbon";
import { readView } from "../vista";
import type { TrayContext } from "./sezioni";
import { MENU_RULE, type SurfaceMenuItem } from "../../core/editor-menu";
import { trayContextMenu } from "./menu";
import { t } from "./strings-menu";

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
  const host = document.body.appendChild(document.createElement("div"));
  const comment = { author: "Anna", text: "Nota", replies: [], threaded: false };
  const engine = {
    ribbonHost: () => host,
    focus: () => {},
    query: async () => JSON.stringify({ cell: "B2", text: "12", comment }),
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
beforeEach(() => {
  f = fake();
});

type Target = Parameters<typeof trayContextMenu>[1];
const ids = (target: Target): string[] =>
  trayContextMenu(f.ctx, target).map((entry) => (entry === MENU_RULE ? "-" : (entry as SurfaceMenuItem).id));
const item = (target: Target, id: string): SurfaceMenuItem =>
  trayContextMenu(f.ctx, target).find((entry) => entry !== MENU_RULE && (entry as SurfaceMenuItem).id === id) as SurfaceMenuItem;

describe("il menu del foglio col vassoio", () => {
  it("su una cella ha le voci del simulatore, nel suo ordine", () => {
    expect(ids("cell")).toEqual([
      "home.insertRows",
      "home.insertColumns",
      "home.deleteRows",
      "home.deleteColumns",
      "edit.clearContents",
      "-",
      "review.newComment",
      "-",
      "data.sortAscending",
      "data.sortDescending",
      "data.filter",
    ]);
  });

  it("su una colonna e su una riga ha le loro", () => {
    expect(ids("column")).toEqual([
      "home.insertColumns",
      "home.deleteColumns",
      "edit.clearContents",
      "-",
      "home.autofitColumnWidth",
      "home.hideColumns",
      "home.unhideColumns",
    ]);
    expect(ids("row")).toEqual([
      "home.insertRows",
      "home.deleteRows",
      "edit.clearContents",
      "-",
      "home.autofitRowHeight",
      "home.hideRows",
      "home.unhideRows",
    ]);
  });

  it("dice quante colonne e righe tocca la selezione, in qualunque verso", () => {
    f.selection = { anchor: { row: 0, column: 4 }, focus: { row: 99, column: 2 } };
    expect(item("column", "home.deleteColumns").label).toContain("3");
    f.selection = { anchor: { row: 5, column: 0 }, focus: { row: 2, column: 9 } };
    expect(item("row", "home.insertRows").label).toContain("4");
    f.selection = { focus: { row: 5, column: 0 } };
    expect(item("row", "home.insertRows").label).toBe(t("row.insert.one"));
  });

  it("una voce dà il suo comando, il commento apre il suo riquadro accanto alla cella", async () => {
    item("cell", "data.sortAscending").run?.();
    expect(f.calls).toEqual([["data.sortAscending", {}]]);
    expect(item("cell", "review.newComment").label).toBe(t("comment.new"));
    f.commented = true;
    const open = item("cell", "review.newComment");
    expect(open.label).toBe(t("comment.open"));
    open.run?.();
    await vi.waitFor(() => expect(officePopNow()?.querySelector("q")?.textContent).toBe("B2 · 12"));
    expect(f.dialogs).toEqual([]);
    officePopOff();
  });

  it("una voce spenta resta e dice il perché, una non servita non c'è", () => {
    f.commands = f.commands
      .filter(({ id }) => id !== "data.filter")
      .map((state) => (state.id === "home.deleteRows" ? { ...state, enabled: false, reason: "Il foglio è protetto." } : state));
    const off = item("cell", "home.deleteRows");
    expect(off.enabled).toBe(false);
    expect(off.description).toMatch(/Il foglio è protetto»$/);
    expect(ids("cell")).not.toContain("data.filter");
  });

  it("in sola lettura le voci che scrivono sono spente", () => {
    f.writable = false;
    for (const id of ["home.insertRows", "edit.clearContents", "data.sortAscending"]) expect(item("cell", id).enabled, id).toBe(false);
  });

  it("senza comandi, o dopo lo smontaggio, è vuoto e non dà niente", () => {
    const late = item("cell", "home.insertRows");
    f.life.close();
    late.run?.();
    expect(f.calls).toEqual([]);
    expect(ids("cell")).toEqual([]);
    f = fake();
    f.commandable = false;
    expect(ids("cell")).toEqual([]);
  });

  it("per la linguetta e un oggetto tiene le voci di sempre, senza separatori ai capi", () => {
    for (const target of ["sheet", "object"] as const) {
      const list = ids(target);
      expect(list.length, target).toBeGreaterThan(0);
      expect(list[0]).not.toBe("-");
      expect(list[list.length - 1]).not.toBe("-");
    }
  });
});
