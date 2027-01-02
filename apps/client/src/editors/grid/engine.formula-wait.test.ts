// @vitest-environment happy-dom
// Ciò che si fa mentre una formula confermata si prova: va dove andrebbe se la
// risposta fosse stata immediata, nello stesso ordine, dalla stessa coda dei
// salti (`engine-leap.ts`). Se la formula è rifiutata resta aperta, e il resto
// non entra da nessuna parte.
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { declareClipboard } from "../../platform/clipboard";
import { findTextEditorOrThrow } from "../text/test-support";
import { HELD_WAIT } from "./engine-leap";
import type { ColumnFilterRequest } from "./engine-filtro";
import { at, held, life } from "./leap-test-support";
import { gridContextMenu } from "./menu";

// Ogni prova monta e ridisegna il foglio intero in happy-dom: due o tre decimi di secondo da sola, più di cinque secondi a macchina carica.
vi.setConfig({ testTimeout: 20_000 });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Options = NonNullable<Parameters<typeof held>[0]>;

/// Il foglio con la cella B4 scelta e il motore che prova una formula quando lo
/// dice la prova: `ok` e `no` rispondono alla più vecchia. Sotto B4 ci sono B5,
/// B7 (la riga 6 è nascosta) e B8.
async function waiting(options: Options = {}) {
  const probes: Array<{ ok: () => void; no: () => void }> = [];
  const mounted = await held({
    evaluate: () => new Promise<void>((resolve, reject) => {
      probes.push({ ok: resolve, no: () => reject({ kind: "bad_args", message: "Formula parse error" }) });
    }),
    ...options,
  });
  mounted.grid.hold(false);
  mounted.viewport.focus();
  mounted.go(3, 1);
  mounted.viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await mounted.turns();
  /// Un tasto dato a chi ha il fuoco, come fa il browser.
  const press = (name: string, init: KeyboardEventInit = {}) => mounted.press(document.activeElement!, name, init);
  const write = (text: string) => { for (const letter of text) press(letter); };
  const ok = async () => { await mounted.turns(); probes.shift()!.ok(); await mounted.turns(); };
  const no = async () => { await mounted.turns(); probes.shift()!.no(); await mounted.turns(); };
  const paste = (text: string) => mounted.clipboard("paste", text, document.activeElement!);
  /// Un clic col mouse, con tutti i suoi eventi.
  const click = (row: number, column: number, init: PointerEventInit = {}) => {
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7, ...init };
    mounted.cell(row, column)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    mounted.viewport.dispatchEvent(new PointerEvent("pointerup", point));
  };
  const last = () => mounted.grid.given[mounted.grid.given.length - 1]?.command;
  const lost = () => mounted.notice().textContent!.split(t("grid.leap.lost")).length - 1;
  return { ...mounted, probes, press, write, ok, no, paste, click, last, lost };
}

/// Come finisce la promessa di chi salva: `null` finché aspetta.
function saving(engine: Awaited<ReturnType<typeof waiting>>["engine"]) {
  const end: { now: "scritto" | "rifiutato" | null } = { now: null };
  const done = engine.commitPending();
  if (done) done.then(() => { end.now = "scritto"; }, () => { end.now = "rifiutato"; });
  else end.now = "scritto";
  return end;
}

describe("ciò che si fa dopo Invio, mentre la formula si prova", () => {
  it("«5», Invio e grassetto: il 5 nella cella sotto, il formato dopo", async () => {
    const { engine, formula, write, press, ok, cells, last } = await waiting();
    formula();
    write("5");
    press("Enter");
    engine.command("home.bold");
    expect(cells()).toEqual([]);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(last()).toMatchObject({ id: "home.bold", active: "B7" });
  });

  it("il grassetto da solo va sulla cella dove Invio porta", async () => {
    const { engine, formula, ok, cells, last } = await waiting();
    formula();
    engine.command("home.bold");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    expect(last()).toMatchObject({ id: "home.bold", active: "B5" });
  });

  it("chi salva aspetta la formula e il 5", async () => {
    const { engine, formula, write, press, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    const end = saving(engine);
    expect(end.now).toBe(null);
    await ok();
    expect(end.now).toBe("scritto");
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.getDoc()).toContain("=1+1");
  });

  it("chi salva con la sola formula in prova aspetta anche lei", async () => {
    const { engine, formula, ok, cells } = await waiting();
    formula();
    expect(engine.holding()).toBe(true);
    const end = saving(engine);
    expect(cells()).toEqual([]);
    await ok();
    expect(end.now).toBe("scritto");
    expect(engine.getDoc()).toContain("=1+1");
    expect(engine.holding()).toBe(false);
  });

  it("un clic altrove: il 5 resta nella sua cella, la selezione va al clic", async () => {
    const { engine, formula, write, press, click, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    click(1, 0);
    expect(engine.selection()).toEqual(at(3, 1));
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selection()).toEqual(at(1, 0));
  });

  it("ciò che si batte dopo il clic va dove si è cliccato", async () => {
    const { formula, write, press, click, ok, cells } = await waiting();
    formula();
    click(6, 0);
    write("7");
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!A7=7"]);
  });

  it("Ctrl+V: il testo nella cella sotto, non nella formula", async () => {
    const { engine, formula, paste, ok, cells } = await waiting();
    formula();
    paste("XY");
    expect(engine.editingDraft()).toBe("=1+1");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=XY"]);
  });

  it("Ctrl+Z annulla la formula appena entrata", async () => {
    const { formula, press, ok, shown, cells, last } = await waiting();
    const empty = shown(3, 1);
    formula();
    press("z", { ctrlKey: true });
    expect(cells()).toEqual([]);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    expect(last()?.id).toBe("edit.undo");
    expect(shown(3, 1)).toBe(empty);
  });

  it("tasti in fretta e più formule di fila", async () => {
    const { formula, write, press, ok, cells, engine, probes } = await waiting();
    formula();
    write("=2+2");
    press("Enter");
    write("3");
    press("Enter");
    await ok();
    expect(probes).toHaveLength(1);
    expect(cells()).toEqual(["s1!B4==1+1"]);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5==2+2", "s1!B7=3"]);
    expect(engine.selection()).toEqual(at(7, 1));
  });

  it("Tab, e un Ctrl+Fine a metà", async () => {
    const { press, write, ok, cells, host } = await waiting({ landing: () => ({ selection: "A8", active: "A8" }) });
    press("=");
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 1, insert: "1+1" }, userEvent: "input" });
    press("Tab");
    write("5");
    press("Enter");
    press("End", { ctrlKey: true });
    write("9");
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!C4=5", "s1!A8=9"]);
  });

  it("«5» senza Invio resta aperto nella cella sotto, col fuoco", async () => {
    const { engine, host, formula, write, ok } = await waiting();
    formula();
    write("5");
    await ok();
    expect(engine.editingDraft()).toBe("5");
    expect(engine.selection()).toEqual(at(4, 1));
    expect(host.querySelector(".grid-cell-editor")!.contains(document.activeElement)).toBe(true);
  });

  it("i tasti della cella aperta (F4) non toccano la formula in prova", async () => {
    const { formula, press, ok, cells, viewport } = await waiting();
    formula("=A2");
    expect(document.activeElement).toBe(viewport);
    press("F4");
    await ok();
    expect(cells()).toEqual(["s1!B4==A2"]);
  });

  it("una composizione arriva nella cella sotto", async () => {
    const { engine, viewport, formula, press, ok } = await waiting();
    formula();
    press("Dead");
    const field = viewport.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(document.activeElement).toBe(field);
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    field.value = "è";
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    await ok();
    expect(engine.editingDraft()).toBe("è");
    expect(engine.selection()).toEqual(at(4, 1));
  });
});

describe("la formula rifiutata", () => {
  const rows: Record<string, (sheet: Awaited<ReturnType<typeof waiting>>) => void> = {
    "«5» e Invio": ({ write, press }) => { write("5"); press("Enter"); },
    "Ctrl+V": ({ paste }) => paste("XY"),
    "Ctrl+Z": ({ press }) => { press("z", { ctrlKey: true }); },
    "il grassetto": ({ engine }) => { engine.command("home.bold"); },
    "un clic": ({ click }) => click(1, 0),
    "tutto insieme": ({ write, press, paste, engine, click }) => {
      write("5");
      press("Enter");
      paste("XY");
      engine.command("home.bold");
      click(1, 0);
    },
  };
  it.each(Object.entries(rows))("%s: la cella resta aperta col suo testo, e si dice una volta se c'è da rifare", async (name, act) => {
    const sheet = await waiting();
    const { engine, host, formula, no, cells, last, lost } = sheet;
    formula("=1+");
    act(sheet);
    const end = saving(engine);
    await no();
    expect(engine.editingDraft()).toBe("=1+");
    expect(engine.selection()).toEqual(at(3, 1));
    expect(host.querySelector(".xl-hint .xl-err")?.textContent).toContain("La formula non si legge");
    expect(cells()).toEqual([]);
    expect(last()?.id).not.toBe("home.bold");
    expect(lost()).toBe(name === "un clic" ? 0 : 1);
    expect(end.now).toBe("rifiutato");
    expect(host.querySelector(".grid-cell-editor")!.contains(document.activeElement)).toBe(true);
  });

  it("senza niente premuto dopo non si dice niente in più, e corretta entra", async () => {
    const { engine, host, formula, press, no, ok, cells, lost } = await waiting();
    formula("=1+");
    await no();
    expect(lost()).toBe(0);
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 3, insert: "1" }, userEvent: "input" });
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    expect(engine.editMode()).toBe("ready");
  });

  it("l'avviso di prima se ne va quando si conferma di nuovo", async () => {
    const { host, formula, write, press, no, ok, lost } = await waiting();
    formula("=1+");
    write("5");
    await no();
    expect(lost()).toBe(1);
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 3, insert: "1" }, userEvent: "input" });
    press("Enter");
    await ok();
    expect(lost()).toBe(0);
  });

  it("la seconda di due formule: la prima resta scritta, il resto no", async () => {
    const { engine, formula, write, press, ok, no, cells, lost } = await waiting();
    formula();
    write("=2+");
    press("Enter");
    write("3");
    press("Enter");
    const end = saving(engine);
    await ok();
    await no();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    expect(engine.editingDraft()).toBe("=2+");
    expect(engine.selection()).toEqual(at(4, 1));
    expect(lost()).toBe(1);
    expect(end.now).toBe("rifiutato");
  });
});

describe("le altre strade che chiudono la cella aperta", () => {
  it("la linguetta di un altro foglio", async () => {
    const { engine, host, formula, write, press, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s2"]')!.click();
    expect(engine.activeSheetId()).toBe("s1");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.activeSheetId()).toBe("s2");
  });

  it("la casella del nome: il fuoco resta lì, e porta dove si è scritto", async () => {
    const { engine, host, formula, write, press, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    // Ciò che si batte nella casella è suo.
    expect(press("A").defaultPrevented).toBe(false);
    const gone = engine.run("selection.set", JSON.stringify({ range: "A2" }));
    await ok();
    expect(document.activeElement).toBe(box);
    expect(await gone).toMatchObject({ ok: true });
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selectionRefs().active).toBe("A2");
  });

  it("Trova", async () => {
    const { engine, formula, write, press, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    engine.selectCell("A2");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selection()).toEqual(at(1, 0));
  });

  it("la barra della formula si apre sulla cella dopo, e prende ciò che si batte", async () => {
    const { host, formula, write, press, ok, cells, viewport, turns } = await waiting();
    formula();
    const bar = host.querySelector<HTMLElement>(".grid-formula-editor .cm-content")!;
    bar.focus();
    expect(document.activeElement).toBe(viewport);
    write("8");
    await ok();
    expect(bar.contains(document.activeElement)).toBe(true);
    press("Enter");
    await turns();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=8"]);
  });

  it("una formula confermata dalla barra", async () => {
    const { host, press, write, paste, ok, cells, engine } = await waiting();
    const bar = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!);
    bar.focus();
    bar.dispatch({ changes: { from: 0, to: bar.state.doc.length, insert: "=1+1" }, userEvent: "input" });
    press("Enter");
    write("5");
    press("Enter");
    paste("XY");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5", "s1!B7=XY"]);
    expect(engine.editMode()).toBe("ready");
  });

  /// Una formula scritta nella cella e lasciata senza Invio, rifiutata.
  const abandoned = async (leave: (sheet: Awaited<ReturnType<typeof waiting>>) => void) => {
    const sheet = await waiting();
    sheet.write("=");
    const editor = findTextEditorOrThrow(sheet.host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 1, insert: "1+" }, selection: { anchor: 3 }, userEvent: "input" });
    leave(sheet);
    await sheet.no();
    expect(sheet.engine.editingDraft()).toBe("=1+");
    expect(sheet.host.querySelector(".xl-hint .xl-err")?.textContent).toContain("La formula non si legge");
    expect(sheet.cells()).toEqual([]);
    return { ...sheet, inCell: () => editor.contentDOM.contains(document.activeElement) };
  };
  const blur = () => (document.activeElement as HTMLElement).blur();

  it("lasciata senza Invio resta aperta, e il fuoco non torna da solo", async () => {
    await abandoned(blur);
    expect(document.activeElement).toBe(document.body);
  });

  it("lasciata per un pulsante della griglia, il fuoco resta al pulsante", async () => {
    const button = document.createElement("button");
    await abandoned(({ host }) => {
      host.firstElementChild!.append(button);
      button.focus();
    });
    expect(document.activeElement).toBe(button);
  });

  it("lasciata per le celle, il fuoco torna alla formula: un tasto lì la perderebbe", async () => {
    const { inCell } = await abandoned(({ viewport }) => viewport.focus());
    expect(inCell()).toBe(true);
  });

  it("chi torna alle celle dopo averla lasciata continua la formula, non ne apre un'altra", async () => {
    const { viewport, write, press, engine, cells, inCell, turns } = await abandoned(blur);
    viewport.focus();
    press("Tab");
    expect(engine.editingDraft()).toBe("=1+");
    viewport.focus();
    write("5");
    expect(engine.editingDraft()).toBe("=1+5");
    expect(inCell()).toBe(true);
    blur();
    await turns();
    expect(cells()).toEqual([]);
  });

  it("anche Maiusc+Tab passa oltre, scritto come lo dà WebKitGTK", async () => {
    const mosse: string[] = [];
    for (const tasto of ["Tab", "Unidentified"]) {
      const { viewport, press, engine } = await abandoned(blur);
      viewport.focus();
      const evento = press(tasto, { code: "Tab", shiftKey: true });
      expect(engine.editingDraft()).toBe("=1+");
      mosse.push(`${evento.defaultPrevented} ${viewport.getAttribute("aria-activedescendant")}`);
    }
    expect(mosse[1]).toBe(mosse[0]);
  });

  it("dalle celle Ctrl+Z e Backspace sono della formula lasciata, Esc la lascia", async () => {
    const { viewport, press, engine, cells, inCell } = await abandoned(blur);
    viewport.focus();
    press("z", { ctrlKey: true });
    expect(engine.editingDraft()).not.toBe("=1+");
    expect(inCell()).toBe(true);
    press("Escape");
    expect(engine.editMode()).toBe("ready");
    expect(cells()).toEqual([]);
  });

  it.each(["s", "f", "b"])("«%s» con Ctrl passa a chi ascolta sopra, e la formula lasciata resta", async (key) => {
    const { viewport, press, engine, host, grid } = await abandoned(blur);
    const above = vi.fn((event: Event) => event.defaultPrevented);
    host.addEventListener("keydown", above);
    viewport.focus();
    const given = grid.given.length;
    press(key, { ctrlKey: true });
    expect(above).toHaveReturnedWith(false);
    expect(document.activeElement).toBe(viewport);
    expect(engine.editingDraft()).toBe("=1+");
    expect(grid.given).toHaveLength(given);
  });

  it("dalle celle Ctrl+Fine e Tab portano oltre la formula lasciata, senza toccarla", async () => {
    const { viewport, ctrl, turns, engine, cells } = await abandoned(blur);
    viewport.focus();
    ctrl("Home");
    expect(engine.selection()).toEqual(at(0, 0));
    ctrl("End");
    await turns();
    expect(engine.selection()).toEqual(at(3, 1));
    expect(document.activeElement).toBe(viewport);
    expect(engine.editingDraft()).toBe("=1+");
    expect(cells()).toEqual([]);
  });

  // La barra col fuoco tiene aperta la cella di prima, che un clic conferma
  // solo dopo: la cifra è della cella nuova, anche data nello stesso istante e
  // con la pressione ancora giù.
  it.each([["nello stesso istante", false], ["con la pressione ancora giù", true]])("dalla barra, un clic e una cifra %s aprono la cella nuova", async (_name, later) => {
    const { host, cell, press, viewport, engine, turns, cells } = await waiting();
    findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!).focus();
    expect(engine.editMode()).not.toBe("ready");
    cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 7 }));
    if (later) await turns(1);
    expect(document.activeElement).toBe(viewport);
    press("9");
    await turns();
    expect(engine.editingDraft()).toBe("9");
    expect(engine.selection()).toEqual(at(1, 0));
    expect(host.querySelector<HTMLElement>(".grid-cell-editor")!.hidden).toBe(false);
    expect(cells()).toEqual([]);
  });

  it("un clic che punta una cella ridà il fuoco alla formula lasciata", async () => {
    const { click, engine, inCell } = await abandoned(blur);
    click(1, 0);
    expect(engine.editingDraft()).toBe("=1+A2");
    expect(inCell()).toBe(true);
  });

  it("una formula della barra rifiutata resta nella barra, col fuoco", async () => {
    const { host, press, write, no, cells, engine, lost } = await waiting();
    const bar = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!);
    bar.focus();
    bar.dispatch({ changes: { from: 0, to: bar.state.doc.length, insert: "=1+" }, userEvent: "input" });
    press("Enter");
    write("5");
    await no();
    expect(engine.editingDraft()).toBe("=1+");
    expect(bar.state.doc.toString()).toBe("=1+");
    expect(cells()).toEqual([]);
    expect(lost()).toBe(1);
    expect(bar.contentDOM.contains(document.activeElement)).toBe(true);
  });

  it("✗ toglie solo ciò che si è aperto dopo la formula; ✓ lo conferma", async () => {
    const button = (sheet: Awaited<ReturnType<typeof waiting>>, name: string) =>
      sheet.host.querySelector<HTMLButtonElement>(`.grid-formula-bar [data-fx="${name}"]`)!.click();
    const no = await waiting();
    no.formula();
    no.write("5");
    button(no, "no");
    await no.ok();
    expect(no.cells()).toEqual(["s1!B4==1+1"]);
    expect(no.engine.editMode()).toBe("ready");
    expect(no.engine.selection()).toEqual(at(4, 1));
    const yes = await waiting();
    yes.formula();
    yes.write("5");
    button(yes, "ok");
    await yes.ok();
    expect(yes.cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(yes.engine.selection()).toEqual(at(4, 1));
  });

  it("Esc toglie solo la cella aperta dopo, e subito dopo Invio la formula resta", async () => {
    for (const typed of ["5", ""]) {
      const { engine, formula, write, press, ok, cells, shown } = await waiting();
      const before = shown(4, 1);
      formula();
      write(typed);
      expect(press("Escape").defaultPrevented).toBe(true);
      expect(engine.editingDraft()).toBe("=1+1");
      await ok();
      expect(cells()).toEqual(["s1!B4==1+1"]);
      expect(shown(4, 1)).toBe(before);
      expect(engine.editMode()).toBe("ready");
      expect(engine.selection()).toEqual(at(4, 1));
    }
  });

  it("Esc dietro una formula rifiutata cade con la coda: la cella resta aperta", async () => {
    const { engine, formula, write, press, no, cells } = await waiting();
    formula("=1+");
    write("5");
    press("Escape");
    await no();
    expect(engine.editingDraft()).toBe("=1+");
    expect(cells()).toEqual([]);
  });

  it("copia e incolla dal menu", async () => {
    const board = { text: "" };
    life.push(declareClipboard(async (text) => { board.text = text; }, {
      write: async (content) => { board.text = await (await content["text/plain"]!).text(); },
      read: async () => [],
      supports: (type) => type === "text/plain",
    }));
    const { engine, click, formula, ok, cells } = await waiting();
    formula();
    click(1, 0);
    void engine.copyCells("copy");
    click(6, 0);
    void engine.pasteCells(Promise.resolve("vecchio"));
    await ok();
    expect(board.text.trim()).toBe("Affitto");
    expect(cells()).toEqual(["s1!B4==1+1", "s1!A7=Affitto"]);
  });

  it("un trascinamento, anche se la risposta arriva a metà", async () => {
    for (const early of [true, false]) {
      const { engine, cell, viewport, formula, write, press, ok, cells } = await waiting();
      formula();
      write("5");
      press("Enter");
      const hit = vi.spyOn(engine, "_hit").mockReturnValue({ row: 2, column: 1 });
      const point = { bubbles: true, button: 0, buttons: 1, pointerId: 7 };
      cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", point));
      if (early) await ok();
      viewport.dispatchEvent(new PointerEvent("pointermove", { ...point, clientX: 40, clientY: 40 }));
      viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, buttons: 0, clientX: 40, clientY: 40 }));
      if (!early) await ok();
      hit.mockRestore();
      expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
      expect(engine.selection()).toEqual({ anchor: { row: 1, column: 0 }, focus: { row: 2, column: 1 } });
    }
  });

  it.each(["mouse", "touch"])("un oggetto trascinato (%s) si sposta dopo che tutto è entrato", async (pointerType) => {
    const { engine, grid, host, viewport, formula, write, press, ok, cells, turns } = await waiting();
    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 1_200 });
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 480 });
    viewport.dispatchEvent(new Event("scroll"));
    await turns();
    formula();
    write("5");
    press("Enter");
    const chart = [...host.querySelectorAll<HTMLElement>(".grid-object")].find((element) => element.dataset.object === "chart:3")!;
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType };
    chart.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1, clientX: 700, clientY: 200 }));
    viewport.dispatchEvent(new PointerEvent("pointermove", { ...point, buttons: 1, clientX: 730, clientY: 220 }));
    viewport.dispatchEvent(new PointerEvent("pointerup", { ...point, clientX: 730, clientY: 220 }));
    expect(engine.selectedObject()).toBe(null);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selectedObject()?.kind).toBe("chart");
    expect(grid.given.map(({ command }) => command.id)).toContain("object.move");
  });

  it("col dito: un tocco sceglie al suo turno, due tocchi lenti non aprono la cella", async () => {
    const { engine, formula, write, press, click, ok, cells } = await waiting();
    const now = vi.spyOn(performance, "now");
    formula();
    write("5");
    press("Enter");
    now.mockReturnValue(1_000);
    click(1, 0, { pointerType: "touch" });
    now.mockReturnValue(5_000);
    click(1, 0, { pointerType: "touch" });
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selection()).toEqual(at(1, 0));
    expect(engine.editMode()).toBe("ready");
  });

  it("il doppio clic apre la cella dopo che tutto è entrato", async () => {
    const { engine, cell, formula, write, press, click, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    click(1, 0);
    click(1, 0);
    cell(1, 0)!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.editingDraft()).toBe("Affitto");
  });

  it("un altro riquadro prende il fuoco, e lo tiene", async () => {
    const other = document.createElement("div");
    other.tabIndex = 0;
    document.body.append(other);
    const { formula, write, ok, cells } = await waiting();
    formula();
    write("5");
    other.focus();
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(document.activeElement).toBe(other);
  });

  it("la Visualizzazione arriva dopo ciò che si è premuto prima", async () => {
    const { engine, formula, write, press, ok, cells } = await waiting();
    formula();
    write("5");
    press("Enter");
    void engine.commitPending();
    engine.afterHeld(() => engine.setReadOnly(true));
    write("9");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.readOnly()).toBe(true);
    expect(engine.editMode()).toBe("ready");
  });

  it("la Visualizzazione non arriva se la formula è rifiutata: la cella resta aperta", async () => {
    const { engine, host, formula, write, no, cells, lost } = await waiting();
    formula("=1+");
    write("5");
    const end = saving(engine);
    const refused = vi.fn();
    engine.afterHeld(() => engine.setReadOnly(true), refused);
    await no();
    expect(refused).toHaveBeenCalledOnce();
    expect(engine.readOnly()).toBe(false);
    expect(engine.editingDraft()).toBe("=1+");
    expect(host.querySelector(".xl-hint .xl-err")?.textContent).toContain("La formula non si legge");
    expect(cells()).toEqual([]);
    expect(lost()).toBe(1);
    expect(end.now).toBe("rifiutato");
  });

  it("la sola lettura data di colpo: chi salva sa che il testo è rimasto fuori", async () => {
    const { engine, formula, write, press, ok, cells, lost } = await waiting();
    formula();
    write("5");
    press("Enter");
    const end = saving(engine);
    engine.setReadOnly(true);
    await ok();
    expect(end.now).toBe("rifiutato");
    expect(cells()).toEqual([]);
    expect(lost()).toBe(1);
  });
});

describe("la risposta che tarda, che non arriva, o che non serve più", () => {
  const clock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1 });

  it("tardi, ma prima del tempo massimo: niente si muove fino ad allora", async () => {
    const { engine, formula, write, press, ok, cells, turns } = await waiting();
    clock();
    formula();
    write("5");
    press("Enter");
    await vi.advanceTimersByTimeAsync(500);
    await turns();
    expect(engine.editingDraft()).toBe("=1+1");
    expect(cells()).toEqual([]);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
  });

  it("mai: chi salva non sente dire riuscito, e niente si è perso", async () => {
    const { engine, formula, write, press, cells, turns, ok, shown } = await waiting();
    clock();
    formula();
    write("5");
    press("Enter");
    const end = saving(engine);
    for (let round = 0; round < 4; round += 1) {
      await vi.advanceTimersByTimeAsync(HELD_WAIT);
      await turns();
    }
    expect(end.now).toBe("rifiutato");
    expect(cells()).toEqual([]);
    expect([shown(3, 1), shown(4, 1)]).toEqual(["=1+1", "5"]);
    // Se poi il motore risponde, tutto si scrive.
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
  });

  it("il foglio smontato: niente si scrive, e chi salvava lo sa", async () => {
    const { engine, formula, write, press, ok, cells, turns } = await waiting();
    formula();
    write("5");
    press("Enter");
    await turns();
    const run = engine.run("home.bold");
    const end = saving(engine);
    engine.destroy();
    await ok();
    expect(await run).toEqual({ ok: false, error: null });
    expect(end.now).toBe("rifiutato");
    expect(cells()).toEqual([]);
  });

  it("il testo cambiato sotto la prova: ciò che si è premuto dopo non ci finisce dentro", async () => {
    const { engine, host, formula, write, press, ok, cells, lost } = await waiting();
    formula();
    write("5");
    press("Enter");
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: 4, insert: "+3" }, userEvent: "input" });
    const end = saving(engine);
    await ok();
    expect(engine.editingDraft()).toBe("=1+1+3");
    expect(cells()).toEqual([]);
    expect(lost()).toBe(1);
    expect(end.now).toBe("rifiutato");
  });

  it("un salvataggio riapre la cartella durante la prova: tutto entra nella sessione nuova", async () => {
    const { engine, grid, formula, write, press, ok, cells, turns } = await waiting();
    formula();
    write("5");
    press("Enter");
    await turns();
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
  });

  it("la cartella non si riapre: la formula resta nella sua cella, e si dice", async () => {
    const { engine, grid, formula, write, press, ok, cells, lost, turns } = await waiting();
    formula();
    write("5");
    press("Enter");
    const end = saving(engine);
    Object.assign(grid.host, { openGridBytes: async () => { throw new Error("rotta"); } });
    await turns();
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await ok();
    expect(end.now).toBe("rifiutato");
    expect(engine.editingDraft()).toBe("=1+1");
    expect(cells()).toEqual([]);
    expect(lost()).toBe(1);
  });
});

describe("senza una formula in prova", () => {
  it("un testo e un numero si confermano subito, senza coda", async () => {
    const { engine, write, press, probes } = await waiting();
    write("5");
    press("Enter");
    expect(engine.selection()).toEqual(at(4, 1));
    expect(engine.holding()).toBe(false);
    expect(probes).toHaveLength(0);
  });
});

/// Il menu come lo apre la shell: chi ascolta sopra la griglia riceve l'evento
/// e chiede le voci in quel momento. `selectAll` e gli altri comandi partono
/// dalle voci che ha dato.
async function withMenu(options: Options = {}) {
  const sheet = await waiting(options);
  const { engine, host } = sheet;
  const seen: { kind: string; ref: string | undefined; range: string; object: string | null; miniBar: boolean }[] = [];
  host.addEventListener("contextmenu", (event) => {
    if (event.defaultPrevented) return;
    const at = event.button === 2 ? { x: event.clientX, y: event.clientY } : null;
    const menu = gridContextMenu({ engine, tray: () => null }, at);
    if (!menu) return;
    event.preventDefault();
    const [copy] = menu.tail ?? [];
    seen.push({
      kind: menu.target.kind,
      ref: menu.target.ref,
      range: typeof copy === "object" ? copy.description ?? "" : "",
      object: engine.selectedObject()?.kind ?? null,
      miniBar: menu.miniBar ?? false,
    });
  });
  /// Il tasto destro su `element`, nel punto dove sta.
  const right = (element: Element, init: MouseEventInit = {}) => {
    // Un oggetto si ridisegna quando la formula entra: vale quello di adesso.
    const object = element instanceof HTMLElement ? element.dataset.object : undefined;
    const under = () => object ? host.querySelector(`.grid-object[data-object="${object}"]`) : element;
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: under });
    life.push(() => { Reflect.deleteProperty(document, "elementFromPoint"); });
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 30, clientY: 30, ...init });
    element.dispatchEvent(event);
    return event;
  };
  return { ...sheet, seen, right };
}

describe("l'avviso di ciò che non è entrato, quando la formula è rifiutata", () => {
  type Sheet = Awaited<ReturnType<typeof withMenu>>;
  const said = async (act: (sheet: Sheet) => void): Promise<number> => {
    const sheet = await withMenu();
    sheet.formula("=1+");
    act(sheet);
    await sheet.no();
    expect(sheet.engine.editingDraft()).toBe("=1+");
    expect(sheet.host.querySelector(".xl-hint .xl-err")?.textContent).toContain("La formula non si legge");
    return sheet.lost();
  };
  const still: Record<string, (sheet: Sheet) => void> = {
    "Esc": ({ press }) => { press("Escape"); },
    "Invio, Tab e le frecce": ({ press }) => { for (const key of ["Enter", "Tab", "ArrowDown", "PageDown"]) press(key); },
    "un clic": ({ click }) => click(1, 0),
    "un tocco": ({ click }) => click(1, 0, { pointerType: "touch" }),
    "il tasto destro": ({ right, cell }) => { right(cell(1, 0)!); },
    "un'altra linguetta": ({ host }) => host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s2"]')!.click(),
    "Seleziona tutto e Trova": ({ engine }) => { engine.selectAll(); engine.selectCell("A1"); },
    "✗ e ✓": ({ host }) => {
      for (const name of ["no", "ok"]) host.querySelector<HTMLButtonElement>(`.grid-formula-bar [data-fx="${name}"]`)!.click();
    },
    "la Visualizzazione": ({ engine }) => engine.afterHeld(() => {}),
  };
  it.each(Object.entries(still))("%s: niente da rifare, niente avviso", async (_name, act) => {
    expect(await said(act)).toBe(0);
  });
  const writes: Record<string, (sheet: Sheet) => void> = {
    "del testo": ({ write }) => write("5"),
    "del testo fra gli spostamenti": ({ press, write }) => { press("ArrowDown"); write("5"); press("Escape"); },
    "Canc": ({ press }) => { press("Delete"); },
    "Ctrl+Z": ({ press }) => { press("z", { ctrlKey: true, code: "KeyZ" }); },
    "Ctrl+V": ({ paste }) => { paste("XY"); },
    "il grassetto": ({ engine }) => { engine.command("home.bold"); },
    "il pennello": ({ engine, click }) => { engine.startPaint(); click(1, 0); },
  };
  it.each(Object.entries(writes))("%s: si dice, una volta", async (_name, act) => {
    expect(await said(act)).toBe(1);
  });
});

describe("il menu del tasto destro", () => {
  it("si apre al suo turno, sulla cella scelta e con la sua riga di riferimento", async () => {
    const { engine, cell, formula, write, ok, cells, seen, right } = await withMenu();
    formula();
    write("5");
    // Quello del sistema non si apre al suo posto.
    expect(right(cell(1, 0)!).defaultPrevented).toBe(true);
    expect(seen).toEqual([]);
    expect(engine.selection()).toEqual(at(3, 1));
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: "cell", range: "A2", miniBar: true });
    expect(seen[0]!.ref).toMatch(/!A2$/u);
    expect(engine.selection()).toEqual(at(1, 0));
  });

  it("sulla linguetta di un altro foglio, e su un oggetto", async () => {
    const tab = await withMenu();
    tab.formula();
    tab.right(tab.host.querySelector('.xl-st[data-sheet-id="s2"]')!);
    expect(tab.engine.activeSheetId()).toBe("s1");
    await tab.ok();
    expect(tab.seen.map(({ kind }) => kind)).toEqual(["sheet"]);
    expect(tab.engine.activeSheetId()).toBe("s2");
    expect(tab.cells()).toEqual(["s1!B4==1+1"]);

    const drawn = await withMenu();
    Object.defineProperty(drawn.viewport, "clientWidth", { configurable: true, value: 1_200 });
    Object.defineProperty(drawn.viewport, "clientHeight", { configurable: true, value: 480 });
    drawn.viewport.dispatchEvent(new Event("scroll"));
    await drawn.turns();
    drawn.formula();
    drawn.right([...drawn.host.querySelectorAll<HTMLElement>(".grid-object")].find((element) => element.dataset.object === "chart:3")!);
    await drawn.ok();
    expect(drawn.seen).toMatchObject([{ kind: "object", object: "chart" }]);
  });

  it("dalla tastiera, sulla cella dove la formula ha portato", async () => {
    const { viewport, formula, write, ok, cells, seen, right } = await withMenu();
    formula();
    write("5");
    right(viewport, { button: 0, clientX: 0, clientY: 0 });
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(seen).toMatchObject([{ kind: "cell", range: "B5" }]);
  });

  it.each(["una cella", "una linguetta"])("rifiutata la formula non si apre su %s, e un comando dopo non tocca altro", async (where) => {
    const { engine, host, cell, formula, no, cells, last, lost, seen, right } = await withMenu();
    formula("=1+");
    right(where === "una cella" ? cell(1, 0)! : host.querySelector('.xl-st[data-sheet-id="s2"]')!);
    // Ciò che una voce del menu farebbe: è dietro anche lei.
    engine.command("home.bold");
    await no();
    expect(seen).toEqual([]);
    expect(engine.editingDraft()).toBe("=1+");
    expect(engine.activeSheetId()).toBe("s1");
    expect(engine.selection()).toEqual(at(3, 1));
    expect(cells()).toEqual([]);
    expect(last()?.id).not.toBe("home.bold");
    expect(lost()).toBe(1);
  });

  it("ciò che si fa dopo lo chiuderebbe: la scelta vale, il menu non si apre", async () => {
    const { engine, cell, formula, click, write, press, ok, cells, seen, right } = await withMenu();
    formula();
    right(cell(1, 0)!);
    click(6, 0);
    write("7");
    press("Enter");
    await ok();
    expect(seen).toEqual([]);
    expect(cells()).toEqual(["s1!B4==1+1", "s1!A7=7"]);
    expect(engine.selection()).toEqual(at(7, 0));
  });

  it("senza una formula in prova si apre subito", async () => {
    const { cell, seen, right } = await withMenu();
    right(cell(1, 0)!);
    expect(seen).toMatchObject([{ kind: "cell", range: "A2" }]);
  });
});

describe("la cella lasciata aperta dietro la formula si chiude come se la risposta fosse stata immediata", () => {
  const touch = { pointerType: "touch" } as const;

  it("un tocco: il 5 resta sotto la formula, il 7 va dove si è toccato", async () => {
    const { formula, write, press, click, ok, cells } = await waiting();
    formula();
    write("5");
    click(1, 0, touch);
    write("7");
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5", "s1!A2=7"]);
  });

  it("un tocco dietro due formule: anche la seconda si prova prima di entrare", async () => {
    const { engine, formula, write, click, ok, no, cells } = await waiting();
    formula();
    write("=(1");
    click(1, 0, touch);
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    await no();
    expect(cells()).toEqual(["s1!B4==1+1"]);
    expect(engine.editingDraft()).toBe("=(1");
  });

  it("un tocco lungo", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1 });
    const { cell, viewport, formula, write, press, ok, cells, engine } = await waiting();
    formula();
    write("5");
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7, ...touch };
    cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    await vi.advanceTimersByTimeAsync(460);
    viewport.dispatchEvent(new PointerEvent("pointerup", point));
    write("7");
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5", "s1!A2=7"]);
    expect(engine.selection()).toEqual(at(2, 0));
  });

  it("un tocco su un oggetto", async () => {
    const { engine, host, viewport, formula, write, ok, cells, turns } = await waiting();
    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 1_200 });
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 480 });
    viewport.dispatchEvent(new Event("scroll"));
    await turns();
    formula();
    write("5");
    const chart = [...host.querySelectorAll<HTMLElement>(".grid-object")].find((element) => element.dataset.object === "chart:3")!;
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: 700, clientY: 200, ...touch };
    chart.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    viewport.dispatchEvent(new PointerEvent("pointerup", point));
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.selectedObject()?.kind).toBe("chart");
  });

  it.each(["mouse", "touch"])("«=» e poi A2 (%s) scrive il riferimento, e si continua a scrivere", async (pointerType) => {
    const { engine, formula, write, press, click, ok, cells } = await waiting();
    formula();
    write("=");
    click(1, 0, { pointerType });
    write("+1");
    press("Enter");
    await ok();
    expect(engine.editingDraft()).toBe("=A2+1");
    expect(engine.selection()).toEqual(at(4, 1));
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5==A2+1"]);
  });

  it("la linguetta premuta dietro una formula rifiutata torna quella del foglio", async () => {
    const { engine, host, formula, no } = await waiting();
    const marked = () => host.querySelector<HTMLElement>('.xl-st[aria-selected="true"]')?.dataset.sheetId;
    formula("=1+");
    host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s2"]')!.click();
    await no();
    expect(engine.activeSheetId()).toBe("s1");
    expect(marked()).toBe("s1");
  });

  it("un tocco ancora giù quando la risposta arriva scrive il riferimento una volta", async () => {
    const { engine, cell, viewport, formula, write, ok } = await waiting();
    formula();
    write("=");
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7, ...touch };
    cell(1, 0)!.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    await ok();
    viewport.dispatchEvent(new PointerEvent("pointerup", point));
    expect(engine.editingDraft()).toBe("=A2");
    expect(engine.selection()).toEqual(at(4, 1));
  });

  const FILTERED = { range: "A1:C10", active: ["B"], rows: { shown: 3, total: 9 } };
  it.each(["mouse", "touch"])("il pulsante del filtro (%s)", async (pointerType) => {
    const asked: ColumnFilterRequest[] = [];
    const { cell, viewport, engine, formula, write, ok, cells, turns } = await waiting({
      filter: () => FILTERED, extra: { onColumnFilter: (request) => { asked.push(request); } },
    });
    await turns();
    formula();
    write("5");
    const button = cell(0, 1)!.querySelector<HTMLElement>(":scope > .grid-filter-button")!;
    const point = { bubbles: true, cancelable: true, button: 0, pointerId: 7, pointerType };
    button.dispatchEvent(new PointerEvent("pointerdown", { ...point, buttons: 1 }));
    viewport.dispatchEvent(new PointerEvent("pointerup", point));
    write("7");
    expect(asked).toEqual([]);
    await ok();
    expect(asked.map(({ column }) => column)).toEqual(["B"]);
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(engine.editingDraft()).toBe("7");
    expect(engine.selection()).toEqual(at(0, 1));
  });

  type Sheet = Awaited<ReturnType<typeof waiting>>;
  const away: Record<string, (sheet: Sheet) => void> = {
    "Seleziona tutto": ({ engine }) => engine.selectAll(),
    "Trova": ({ engine }) => engine.selectCell("A1"),
    "Trova sulla stessa cella": ({ engine }) => engine.selectCell("B5"),
    "l'adattamento alla selezione": ({ engine }) => engine.zoomSelection(),
    "la linguetta del foglio di adesso": ({ host }) => host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s1"]')!.click(),
  };
  it.each(Object.entries(away))("%s", async (_name, act) => {
    const sheet = await waiting();
    const { engine, formula, write, press, ok, cells } = sheet;
    formula();
    write("5");
    act(sheet);
    write("7");
    press("Enter");
    await ok();
    expect(cells().slice(0, 2)).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(cells()).toHaveLength(3);
    expect(cells()[2]).toMatch(/=7$/u);
    expect(engine.editMode()).toBe("ready");
  });

  it("Annulla della barra toglie il 5, non la formula", async () => {
    const { engine, formula, write, ok, cells, last, shown } = await waiting();
    formula();
    write("5");
    engine.undo();
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=5"]);
    expect(last()?.id).toBe("edit.undo");
    expect(shown(3, 1)).not.toBe("");
    expect(engine.editMode()).toBe("ready");
  });

  it("un clic dopo aver scritto nella barra della formula", async () => {
    const { host, formula, write, press, click, ok, cells } = await waiting();
    formula();
    host.querySelector<HTMLElement>(".grid-formula-editor .cm-content")!.focus();
    write("8");
    click(1, 0);
    write("7");
    press("Enter");
    await ok();
    expect(cells()).toEqual(["s1!B4==1+1", "s1!B5=8", "s1!A2=7"]);
  });
});
