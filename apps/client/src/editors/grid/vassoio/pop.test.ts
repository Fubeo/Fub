// @vitest-environment happy-dom
//
// I riquadri del vassoio del foglio (`pop-*.ts`) su un motore finto: il
// comando e i parametri di ogni scelta, la tastiera, il fuoco che torna alla
// griglia, la vita del vassoio che li chiude.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GridCommandState, GridTable } from "../../../host/contract";
import { officePopNow, officePopOff } from "../../../kit/office-bar";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { t as dialogT } from "../dialogs/strings";
import { TABLE_FAMILIES } from "../comandi/palette";
import type { TrayEngine } from "../comandi/engine";
import { t as ribbonT } from "../comandi/strings";
import type { RibbonView } from "../comandi/tabs/base";
import type { GridRun } from "../engine-host";
import { commentPop } from "./pop-commento";
import { BARS, conditionalPop, SCALES } from "./pop-condizionale";
import { functionsPop } from "./pop-funzioni";
import { symbolsPop, SYMBOLS } from "./pop-simboli";
import { tableStylesPop } from "./pop-stili";
import type { TrayContext } from "./sezioni";
import { t } from "./strings";

const SERVED = [
  "home.conditionalFormat",
  "home.clearRules",
  "home.formatAsTable",
  "table.style",
  "formulas.functions",
  "insert.symbol",
  "review.newComment",
  "review.replyComment",
  "review.deleteComment",
];

const THEME = ["#ffffff", "#000000", "#eeece1", "#1f497d", "#4f81bd", "#c0504d", "#9bbb59", "#8064a2", "#4bacc6", "#f79646"];

const TABLE = { name: "Conti", style: "TableStyleMedium3" } as GridTable;

interface Fake {
  ctx: TrayContext;
  life: Lifetime;
  given: [string, unknown][];
  /** Come risponde il motore a un comando dato con `run`. */
  answer: () => GridRun | Promise<GridRun>;
  written: string[];
  focused: number;
  commands: GridCommandState[];
  queries: Record<string, unknown>;
  asked: [string, unknown][];
  mode: "ready" | "insert" | "edit";
  writable: boolean;
  at: { row: number; column: number };
  /** Da dove è partita la selezione, se non è di una cella sola. */
  from: { row: number; column: number } | null;
  table: GridTable | null;
}

function fake(): Fake {
  const f: Fake = {
    ctx: null as unknown as TrayContext,
    life: openLifetime(),
    given: [],
    answer: () => ({ ok: true, result: null }),
    written: [],
    focused: 0,
    commands: SERVED.map((id) => ({ id, enabled: true, reason: null })),
    queries: {},
    asked: [],
    mode: "ready",
    writable: true,
    at: { row: 1, column: 1 },
    from: null,
    table: null,
  };
  const engine = {
    commands: () => f.commands,
    writable: () => f.writable,
    editMode: () => f.mode,
    activeCellBox: () => ({ left: 100, top: 40, right: 164, bottom: 60 }),
    activeSheetId: () => "s1",
    selection: () => ({ focus: f.at, anchor: f.from ?? f.at }),
    query: async (id: string, params = "{}") => {
      f.asked.push([id, JSON.parse(params)]);
      return id in f.queries ? JSON.stringify(f.queries[id]) : null;
    },
    run: async (id: string, params = "{}") => {
      f.given.push([id, JSON.parse(params)]);
      return f.answer();
    },
    writeFormula: (text: string) => {
      f.written.push(text);
      return true;
    },
    focus: () => {
      f.focused++;
    },
  } as unknown as TrayEngine;
  f.ctx = {
    engine,
    life: f.life,
    view: () => ({ table: f.table, theme: THEME }) as unknown as RibbonView,
    refresh: () => {},
    give: (id, params = "{}") => {
      f.given.push([id, JSON.parse(params)]);
      return true;
    },
  };
  return f;
}

function anchor(): HTMLButtonElement {
  const b = document.createElement("button");
  document.body.append(b);
  return b;
}

const key = (el: Element, k: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...extra });
  el.dispatchEvent(e);
  return e;
};

let f: Fake;

beforeEach(() => {
  f = fake();
});

afterEach(() => {
  officePopOff();
  f.life.close();
  document.body.replaceChildren();
});

describe("formattazione condizionale", () => {
  it("le barre, le scale e le due cancellazioni danno il comando con i loro parametri", () => {
    const pick = (selector: string, at = 0): void => {
      const el = conditionalPop(f.ctx, anchor())!;
      el.querySelectorAll<HTMLElement>(selector)[at]!.click();
    };
    pick(".xl-gb", 0);
    pick(".xl-gs", 2);
    pick(".of-opt", 0);
    pick(".of-opt", 1);
    expect(f.given).toEqual([
      ["home.conditionalFormat", { rule: { type: "dataBar", color: BARS[0] } }],
      ["home.conditionalFormat", { rule: { type: "colorScale", colors: SCALES[2] } }],
      ["home.clearRules", {}],
      ["home.clearRules", { sheet: true }],
    ]);
  });

  it("ha il markup del simulatore e chiudendosi riporta il fuoco alla griglia", () => {
    const el = conditionalPop(f.ctx, anchor())!;
    expect(el.classList.contains("xl-gal")).toBe(true);
    expect(el.getAttribute("aria-label")).toBe(t("cond"));
    const bar = el.querySelector<HTMLElement>(".xl-gg .xl-gi.xl-gb")!;
    expect(bar.getAttribute("aria-label")).toBe(t("bar.0"));
    expect(bar.dataset.tip).toBe(t("bar.0"));
    expect(bar.querySelectorAll("i")).toHaveLength(3);
    expect(bar.style.getPropertyValue("--c")).toBe(BARS[0]);
    expect(el.querySelector<HTMLElement>(".xl-gs")!.style.getPropertyValue("--g")).toContain("linear-gradient(");
    key(el, "Escape");
    expect(officePopNow()).toBeNull();
    expect(f.focused).toBeGreaterThan(0);
  });

  it("non mostra le parti che la cartella non serve", () => {
    f.commands = f.commands.filter((each) => each.id !== "home.clearRules");
    const el = conditionalPop(f.ctx, anchor())!;
    expect(el.querySelectorAll(".of-opt")).toHaveLength(0);
    expect(el.querySelector("hr")).toBeNull();
    officePopOff();
    f.commands = f.commands.filter((each) => each.id !== "home.conditionalFormat");
    expect(conditionalPop(f.ctx, anchor())).toBeNull();
  });
});

describe("stili di tabella", () => {
  it("fuori da una tabella ne fa una con lo stile scelto, Medi per primi", () => {
    const el = tableStylesPop(f.ctx, anchor())!;
    expect(el.querySelector(".xl-gh")!.textContent).toBe(t("tstyle"));
    const all = TABLE_FAMILIES.reduce((sum, { count }) => sum + count, 0);
    expect(el.querySelectorAll(".xl-gt")).toHaveLength(all);
    el.querySelector<HTMLElement>(".xl-gt")!.click();
    expect(f.given).toEqual([["home.formatAsTable", { style: "TableStyleMedium1", header: true }]]);
  });

  it("gli stili Scuri si distinguono dal corpo, e ogni campione sta sulla carta del foglio", () => {
    const el = tableStylesPop(f.ctx, anchor())!;
    const tiles = [...el.querySelectorAll<HTMLElement>(".xl-gt")];
    const dark = tiles.slice(-TABLE_FAMILIES.find(({ family }) => family === "Dark")!.count);
    const bodies = dark.slice(0, 7).map((tile) => tile.querySelectorAll("i")[1]!.style.background);
    expect(new Set(bodies).size).toBe(7);
    expect(bodies).not.toContain("");
    for (const tile of tiles) expect(tile.style.getPropertyValue("--carta")).toBe(THEME[0]);
  });

  it("dentro una tabella cambia il suo stile, e quello di adesso è premuto e col fuoco", () => {
    f.table = TABLE;
    const el = tableStylesPop(f.ctx, anchor())!;
    expect(el.querySelector(".xl-gh")!.textContent).toBe(t("t-style"));
    const pressed = el.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    expect(el.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
    expect(pressed.getAttribute("aria-label")).toBe(ribbonT("ribbon.gallery.table_style", { family: ribbonT("ribbon.gallery.medium"), n: 3 }));
    expect(document.activeElement).toBe(pressed);
    el.querySelectorAll<HTMLElement>(".xl-gt")[4]!.click();
    expect(f.given).toEqual([["table.style", { table: "Conti", style: "TableStyleMedium5" }]]);
    expect(f.focused).toBeGreaterThan(0);
  });
});

describe("il fuoco che va altrove", () => {
  it("chiude il riquadro e resta dov'è andato: non torna alla griglia", async () => {
    f.queries["cell.get"] = { cell: "B2", text: "12", comment: null };
    const opens = [conditionalPop, tableStylesPop, symbolsPop, commentPop];
    for (const open of opens) {
      const elsewhere = document.createElement("input");
      document.body.append(elsewhere);
      expect(await open(f.ctx, anchor())).not.toBeNull();
      elsewhere.focus();
      expect(officePopNow()).toBeNull();
      expect(document.activeElement).toBe(elsewhere);
    }
    expect(f.focused).toBe(0);
  });
});

describe("funzioni", () => {
  const LIST = [
    { name: "SUM", category: "MathTrig", description: "Adds all the numbers in the arguments." },
    { name: "IF", category: "Logical", description: "Se" },
    { name: "ABS", category: "MathTrig", description: "Valore assoluto" },
  ];

  it.each([
    ["si comincia a scrivere", () => { f.mode = "insert"; }],
    ["si va su un'altra cella", () => { f.at = { row: 8, column: 5 }; }],
  ])("se %s mentre l'elenco arriva, il riquadro non si apre", async (_name, turn) => {
    f.queries["formulas.functions"] = LIST;
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const opening = functionsPop()(f.ctx, anchor());
    turn();
    expect(await opening).toBeNull();
    expect(officePopNow()).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("allargare la selezione dalla stessa cella non ferma il riquadro", async () => {
    f.queries["formulas.functions"] = LIST;
    const opening = functionsPop()(f.ctx, anchor());
    f.from = { ...f.at };
    f.at = { row: 8, column: 3 };
    expect(await opening).not.toBeNull();
  });

  it("senza categoria le raggruppa sotto i titoletti, e una voce comincia la formula", async () => {
    f.queries["formulas.functions"] = LIST;
    const el = (await functionsPop()(f.ctx, anchor()))!;
    expect(f.asked).toEqual([["formulas.functions", {}]]);
    expect(el.classList.contains("xl-fnl")).toBe(true);
    const lines = [...el.querySelectorAll(".of-lh, .of-opt code")].map((each) => each.textContent);
    expect(lines).toEqual([dialogT("grid.dialog.function.mathtrig"), "ASS", "SOMMA", dialogT("grid.dialog.function.logical"), "SE"]);
    const sum = [...el.querySelectorAll<HTMLElement>(".of-opt")].find((b) => b.textContent?.startsWith("SOMMA"))!;
    // La spiegazione è quella italiana, non quella del motore.
    expect(sum.querySelector("small")!.textContent).toBe("Somma i numeri indicati.");
    sum.click();
    expect(f.written).toEqual(["SOMMA("]);
  });

  it("con una categoria chiede soltanto quella, senza titoletti", async () => {
    f.queries["formulas.functions"] = LIST.filter((each) => each.category === "MathTrig");
    const el = (await functionsPop("MathTrig", "Matematiche")(f.ctx, anchor()))!;
    expect(f.asked).toEqual([["formulas.functions", { category: "MathTrig" }]]);
    expect(el.getAttribute("aria-label")).toBe("Matematiche");
    expect(el.querySelectorAll(".of-lh")).toHaveLength(0);
    expect(el.querySelectorAll(".of-opt")).toHaveLength(2);
  });

  it("dice se la lettura non è riuscita o se non ci sono funzioni", async () => {
    let el = (await functionsPop()(f.ctx, anchor()))!;
    expect(el.textContent).toContain(t("fn.failed"));
    officePopOff();
    f.queries["formulas.functions"] = [];
    el = (await functionsPop()(f.ctx, anchor()))!;
    expect(el.textContent).toContain(t("fn.empty"));
  });

  it("mentre si scrive una cella non prende il fuoco e il clic non lo sposta", async () => {
    f.queries["formulas.functions"] = LIST;
    f.mode = "edit";
    const editor = document.createElement("input");
    document.body.append(editor);
    editor.focus();
    const el = (await functionsPop()(f.ctx, anchor()))!;
    expect(document.activeElement).toBe(editor);
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    el.querySelector(".of-opt")!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    el.querySelector<HTMLElement>(".of-opt")!.click();
    expect(f.written).toEqual(["ASS("]);
  });
});

describe("simboli", () => {
  it("il clic scrive il simbolo col comando e torna alla griglia", () => {
    const el = symbolsPop(f.ctx, anchor())!;
    expect(el.querySelectorAll(".xl-sym .xl-sy")).toHaveLength(SYMBOLS.length);
    el.querySelector<HTMLElement>(".xl-sy")!.click();
    expect(f.given).toEqual([["insert.symbol", { char: "€" }]]);
    expect(officePopNow()).toBeNull();
    expect(f.focused).toBeGreaterThan(0);
  });

  it("le frecce si muovono di uno a lato e di nove in su e in giù, senza uscire", () => {
    const el = symbolsPop(f.ctx, anchor())!;
    const all = [...el.querySelectorAll<HTMLElement>(".xl-sy")];
    all[0]!.focus();
    key(all[0]!, "ArrowRight");
    expect(document.activeElement).toBe(all[1]);
    key(all[1]!, "ArrowDown");
    expect(document.activeElement).toBe(all[10]);
    key(all[10]!, "ArrowUp");
    key(all[1]!, "ArrowUp");
    expect(document.activeElement).toBe(all[0]);
    key(all[0]!, "ArrowLeft");
    expect(document.activeElement).toBe(all[0]);
  });

  it("mentre si scrive una cella il simbolo entra nell'editor", () => {
    f.mode = "insert";
    const el = symbolsPop(f.ctx, anchor())!;
    el.querySelectorAll<HTMLElement>(".xl-sy")[2]!.click();
    expect(f.written).toEqual(["$"]);
    expect(f.given).toEqual([]);
  });
});

describe("commento", () => {
  it("senza commento: Invio manda il nuovo, Maiusc+Invio no", async () => {
    f.queries["cell.get"] = { cell: "B2", text: "12", comment: null };
    const el = (await commentPop(f.ctx, anchor()))!;
    expect(el.getAttribute("aria-label")).toBe(t("i-cm"));
    expect(el.querySelector("label")!.textContent).toContain(t("cm.new.on", { cell: "B2" }));
    const area = el.querySelector("textarea")!;
    expect(document.activeElement).toBe(area);
    area.value = "Da rivedere";
    key(area, "Enter", { shiftKey: true });
    expect(f.given).toEqual([]);
    key(area, "Enter", { isComposing: true });
    expect(f.given).toEqual([]);
    key(area, "Enter");
    expect(f.given).toEqual([["review.newComment", { cell: "B2", text: "Da rivedere" }]]);
    await vi.waitFor(() => expect(officePopNow()).toBeNull());
    expect(f.focused).toBeGreaterThan(0);
  });

  it.each([
    ["un commento nuovo", undefined, "review.newComment"],
    ["una risposta", { author: "Anna", text: "Controlla", replies: [], threaded: true, resolved: false }, "review.replyComment"],
  ])("%s: due Invio mandano una volta, e un rifiuto lascia il testo", async (_name, comment, id) => {
    f.queries["cell.get"] = { cell: "B2", text: "12", comment };
    const el = (await commentPop(f.ctx, anchor()))!;
    let answer = (_run: GridRun): void => {};
    f.answer = () => new Promise((resolve) => { answer = resolve; });
    const area = el.querySelector("textarea")!;
    area.value = "Da rivedere";
    key(area, "Enter");
    key(area, "Enter");
    expect(f.given).toEqual([[id, { cell: "B2", text: "Da rivedere" }]]);
    answer({ ok: false, error: "Foglio protetto.", refusal: "grid.reference.protected" });
    await vi.waitFor(() => expect(el.querySelector('[role="alert"]')?.textContent).toBe("Foglio protetto."));
    expect(officePopNow()).toBe(el);
    expect(el.querySelector("textarea")!.value).toBe("Da rivedere");
    expect(document.activeElement).toBe(el.querySelector("textarea"));
    // Si riprova con lo stesso testo.
    f.answer = () => ({ ok: true, result: null });
    key(el.querySelector("textarea")!, "Enter");
    expect(f.given).toHaveLength(2);
  });

  it.each([
    ["il riquadro chiuso", () => officePopOff()],
    ["la scheda chiusa", () => f.life.close()],
  ])("con %s prima della risposta, un rifiuto ridice il testo", async (_name, close) => {
    f.queries["cell.get"] = { cell: "B2", text: "12", comment: null };
    const el = (await commentPop(f.ctx, anchor()))!;
    let answer = (_run: GridRun): void => {};
    f.answer = () => new Promise((resolve) => { answer = resolve; });
    el.querySelector("textarea")!.value = "Da rivedere";
    key(el.querySelector("textarea")!, "Enter");
    close();
    answer({ ok: false, error: "Foglio protetto.", refusal: "grid.reference.protected" });
    await vi.waitFor(() => expect(document.body.textContent).toContain("Foglio protetto. Non è entrato: «Da rivedere»."));
  });

  it("dopo una risposta resta sulla sua cella, anche se la selezione è andata altrove", async () => {
    const thread = (cell: string) => ({ cell, text: "", comment: { author: "Anna", text: cell, replies: [], threaded: true, resolved: false } });
    let active = "B2";
    f.ctx.engine.query = async (_id: string, params = "{}") => JSON.stringify(thread((JSON.parse(params) as { cell?: string }).cell ?? active));
    const el = (await commentPop(f.ctx, anchor()))!;
    active = "F9";
    for (const text of ["uno", "due"]) {
      el.querySelector("textarea")!.value = text;
      key(el.querySelector("textarea")!, "Enter");
      await vi.waitFor(() => expect(el.querySelector("textarea")!.value).toBe(""));
      expect(el.querySelector("q")!.textContent).toBe("B2");
    }
    expect(f.given).toEqual(["uno", "due"].map((text) => ["review.replyComment", { cell: "B2", text }]));
  });

  it("con un filo mostra le risposte, risponde e rilegge, ed Elimina lo toglie", async () => {
    f.queries["cell.get"] = {
      cell: "B2",
      text: "12",
      comment: { author: "Anna", text: "<b>Controlla</b>", replies: [["Bruno", "Fatto"]], threaded: true, resolved: false },
    };
    const el = (await commentPop(f.ctx, anchor()))!;
    expect(el.getAttribute("aria-label")).toBe(t("cm.on", { cell: "B2" }));
    expect(el.querySelector("q")!.textContent).toBe("B2 · 12");
    const says = [...el.querySelectorAll(".dx-say p")].map((p) => p.textContent);
    expect(says).toEqual(["<b>Controlla</b>", "Fatto"]);
    expect(el.querySelector(".dx-say b")!.textContent).toBe("Anna");
    const area = el.querySelector("textarea")!;
    area.value = "Grazie";
    f.queries["cell.get"] = {
      cell: "B2",
      text: "12",
      comment: { author: "Anna", text: "<b>Controlla</b>", replies: [["Bruno", "Fatto"], ["Tu", "Grazie"]], threaded: true, resolved: false },
    };
    el.querySelector<HTMLElement>(".of-btn.of-btn-pri")!.click();
    await vi.waitFor(() => expect(el.querySelectorAll(".dx-say")).toHaveLength(3));
    expect(f.given).toEqual([["review.replyComment", { cell: "B2", text: "Grazie" }]]);
    expect(document.activeElement).toBe(el.querySelector("textarea"));
    el.querySelector<HTMLElement>(".of-btn:not(.of-btn-pri)")!.click();
    expect(f.given[f.given.length - 1]).toEqual(["review.deleteComment", { cell: "B2" }]);
    expect(officePopNow()).toBeNull();
  });

  it("una nota (non un filo) non ha il campo per rispondere", async () => {
    f.queries["cell.get"] = { value: { cell: "C3", text: "", comment: { author: "Anna", text: "Nota", replies: [], threaded: false } } };
    const el = (await commentPop(f.ctx, anchor()))!;
    expect(el.querySelector("textarea")).toBeNull();
    expect(el.querySelector("q")!.textContent).toBe("C3");
  });

  it("non si apre mentre si scrive una cella, né in sola lettura senza commento", async () => {
    f.queries["cell.get"] = { cell: "B2", text: "", comment: null };
    f.mode = "edit";
    expect(await commentPop(f.ctx, anchor())).toBeNull();
    f.mode = "ready";
    f.writable = false;
    expect(await commentPop(f.ctx, anchor())).toBeNull();
  });
});

describe("il commento che arriva tardi", () => {
  it.each([
    ["ci si è spostati su un'altra cella", (): void => { f.at = { row: 5, column: 3 }; }],
    ["si è cominciato a scrivere", (): void => { f.mode = "insert"; }],
  ])("non apre il riquadro se intanto %s", async (_name, turn) => {
    f.queries["cell.get"] = { cell: "B2", text: "12", comment: null };
    const opening = commentPop(f.ctx, anchor());
    turn();
    expect(await opening).toBeNull();
    expect(officePopNow()).toBeNull();
  });
});

describe("la vita del vassoio", () => {
  it("finita la vita il riquadro si chiude, e uno che arriva dopo non si apre", async () => {
    const el = conditionalPop(f.ctx, anchor())!;
    expect(el.isConnected).toBe(true);
    f.life.close();
    expect(officePopNow()).toBeNull();
    expect(el.isConnected).toBe(false);
    f.queries["formulas.functions"] = [];
    expect(await functionsPop()(f.ctx, anchor())).toBeNull();
    expect(symbolsPop(f.ctx, anchor())).toBeNull();
  });
});
