// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "../../__fixtures__/xlsx-grid.json";
import {
  GRID_BYTES_PROTOCOL_VERSION,
  GRID_FAMILY,
  type GridBytesSession,
  type GridBytesWindow,
} from "../../host/contract";
import type { GridHost } from "./engine";
import { onWhite, tableLook, themeColors } from "./comandi/palette";
import { clearGridThumbCache, gridThumb } from "./thumb";

const BOOK = (fixture.session as GridBytesSession).book;
const PLAIN = (fixture.windows[0] as GridBytesWindow).styles[0]!;
const VIEW = (fixture.windows[0] as GridBytesWindow).view;

function makeSession(revision: string, sheetsCount = 2): GridBytesSession {
  const sheets = Array.from({ length: sheetsCount }, (_, i) => ({
    id: `s${i + 1}`,
    name: `Foglio${i + 1}`,
    row_count: 100,
    column_count: 26,
  }));
  return {
    instance: `inst-${revision}`,
    revision,
    active: "s1",
    sheets,
    hidden: [],
    notices: [],
    conflicts: [],
    commands: [],
    book: BOOK,
  };
}

function makeWindow(revision: string): GridBytesWindow {
  const rows = Array.from({ length: 18 }, (_, i) => ({
    id: `r${i}`,
    index: i,
    height: null,
    hidden: false,
  }));
  const columns = Array.from({ length: 5 }, (_, i) => ({
    id: `c${i}`,
    index: i,
    width: i === 0 ? 100 : 80,
    hidden: false,
  }));
  return {
    revision,
    sheet: "s1",
    row_start: 0,
    column_start: 0,
    total_rows: 100,
    total_columns: 26,
    rows,
    columns,
    cells: [
      {
        key: { sheet: "s1", row: "r0", column: "c0" },
        input: "Voce",
        style: 0,
        value: { kind: "text", value: "Voce" },
        display: "Voce",
        lock: null,
        stale: false,
        conflict: false,
        data_bar: null,
        icon: null,
        comment: null,
        link: null,
      },
      {
        key: { sheet: "s1", row: "r1", column: "c1" },
        input: "42",
        style: 1,
        value: { kind: "number", value: 42 },
        display: "42",
        lock: null,
        stale: false,
        conflict: false,
        data_bar: null,
        icon: null,
        comment: null,
        link: null,
      },
    ],
    styles: [
      { ...PLAIN, bold: true, horizontal: null },
      { ...PLAIN, bold: false, horizontal: null },
    ],
    merges: [{ row: 0, column: 0, rows: 1, columns: 2 }],
    view: VIEW,
    tables: [],
    objects: [],
  };
}

describe("editors/grid/thumb (Piano 7 T45)", () => {
  beforeEach(() => {
    clearGridThumbCache();
  });

  it("legge una sola finestra 18x5, chiude sempre la sessione, usa cache per revisione e gestisce annullamento e file rotti", async () => {
    let rev = "rev-1";
    const closeGridBytes = vi.fn(async () => {});
    const gridBytesWindow = vi.fn(async () => makeWindow(rev));
    const openGridBytes = vi.fn(async () => makeSession(rev, 2));

    const host = {
      listGridSurfaces: vi.fn(async () => [
        { id: "xlsx", family: GRID_FAMILY, protocol_version: GRID_BYTES_PROTOCOL_VERSION, format: "xlsx" },
      ]),
      openGridBytes,
      gridBytesWindow,
      closeGridBytes,
    } as unknown as GridHost;

    const port = {
      host,
      source: vi.fn(async (p: string) =>
        p === "missing.xlsx" ? null : { format: "xlsx", journal: "", base: "AQ==" },
      ),
    };

    const res1 = await gridThumb("Conti.xlsx", port);
    expect(res1).not.toBeNull();
    expect(res1!.info).toBe("2 fogli");
    expect(res1!.element.className).toBe("xl-th");
    expect(res1!.element.querySelectorAll("tr")).toHaveLength(18);
    expect(res1!.element.querySelectorAll("col")).toHaveLength(5);
    const tds = res1!.element.querySelectorAll("td");
    expect(tds[0]!.textContent).toBe("Voce");
    expect(tds[0]!.style.fontWeight).toBe("600");
    // Unione A1:B1 -> B1 resta vuota
    expect(tds[1]!.textContent).toBe("");
    // B2 numero -> allineato a destra
    expect(tds[6]!.textContent).toBe("42");
    expect(tds[6]!.style.textAlign).toBe("right");
    expect(gridBytesWindow).toHaveBeenCalledTimes(1);
    expect(closeGridBytes).toHaveBeenCalledTimes(1);

    // Seconda lettura stessa revisione -> hit cache, nessuna nuova lettura finestra
    const res2 = await gridThumb("Conti.xlsx", port);
    expect(res2?.info).toBe("2 fogli");
    expect(gridBytesWindow).toHaveBeenCalledTimes(1);
    expect(closeGridBytes).toHaveBeenCalledTimes(2);

    // Cambio revisione -> rilegge finestra
    rev = "rev-2";
    const res3 = await gridThumb("Conti.xlsx", port);
    expect(res3).not.toBeNull();
    expect(gridBytesWindow).toHaveBeenCalledTimes(2);

    // Annullamento durante lettura -> ritorna null e chiude comunque la sessione
    const ac = new AbortController();
    rev = "rev-3";
    gridBytesWindow.mockImplementationOnce(async () => {
      ac.abort();
      return makeWindow(rev);
    });
    const aborted = await gridThumb("Conti.xlsx", port, ac.signal);
    expect(aborted).toBeNull();
    expect(closeGridBytes).toHaveBeenCalledTimes(4);

    // File mancante -> null senza errori
    expect(await gridThumb("missing.xlsx", port)).toBeNull();
  });

  it("l'intestazione di una tabella ha il colore dello stile al 16%, e senza stile resta solo in grassetto", async () => {
    const look = tableLook("TableStyleMedium2", themeColors(BOOK.theme_colors));
    const table = (name: string, column: number, style: string): GridBytesWindow["tables"][number] => ({
      name, row: 1, column, rows: 3, columns: 1, header_row: true, totals_row: false, banded_rows: true,
      banded_columns: false, first_column: false, last_column: false, filter_button: true, style,
    });
    const host = {
      listGridSurfaces: async () => [
        { id: "xlsx", family: GRID_FAMILY, protocol_version: GRID_BYTES_PROTOCOL_VERSION, format: "xlsx" },
      ],
      openGridBytes: async () => makeSession("rev-t"),
      gridBytesWindow: async () => ({
        ...makeWindow("rev-t"),
        tables: [table("con", 1, "TableStyleMedium2"), table("senza", 2, "")],
      }),
      closeGridBytes: async () => {},
    } as unknown as GridHost;
    const thumb = await gridThumb("Conti.xlsx", { host, source: async () => ({ format: "xlsx", journal: "", base: "AQ==" }) });
    const cells = Array.from(thumb!.element.querySelectorAll("tr"), (row) => row.querySelectorAll("td"));
    const header = cells[1]![1]!;
    expect(header.style.fontWeight).toBe("600");
    expect(header.style.background).toBe(onWhite((look.headerFill ?? look.line)!, 0.16));
    expect(header.style.color).toBe("#1d1d1b");
    expect(cells[1]![2]!.style.fontWeight).toBe("600");
    expect(cells[1]![2]!.style.background).toBe("");
    expect(cells[2]![1]!.style.background).toBe("");
  });

  it("le righe e le colonne nascoste non si disegnano", async () => {
    const win = makeWindow("rev-h");
    win.rows[3]!.hidden = true;
    win.columns[1]!.hidden = true;
    const host = {
      listGridSurfaces: async () => [
        { id: "xlsx", family: GRID_FAMILY, protocol_version: GRID_BYTES_PROTOCOL_VERSION, format: "xlsx" },
      ],
      openGridBytes: async () => makeSession("rev-h"),
      gridBytesWindow: async () => win,
      closeGridBytes: async () => {},
    } as unknown as GridHost;
    const thumb = await gridThumb("Conti.xlsx", { host, source: async () => ({ format: "xlsx", journal: "", base: "AQ==" }) });
    expect(thumb!.element.querySelectorAll("tr")).toHaveLength(17);
    expect(thumb!.element.querySelectorAll("col")).toHaveLength(4);
    expect(thumb!.element.querySelectorAll("tr:first-child td")).toHaveLength(4);
    expect(thumb!.element.textContent).not.toContain("42");
  });
});
