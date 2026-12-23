// @vitest-environment happy-dom
// La coda di ciò che si preme mentre un salto aspetta: un gesto alla volta,
// ciascuno quando la griglia è pronta (la formula provata, la cella letta, la
// cartella riaperta, la parola composta).
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { declareClipboard } from "../../platform/clipboard";
import { gridContextMenu } from "./menu";
import { HELD_WAIT } from "./engine-leap";
import { findTextEditorOrThrow } from "../text/test-support";
import { at, held, life } from "./leap-test-support";
import { settle } from "./test-support";

// Ogni prova monta e ridisegna il foglio intero in happy-dom: due o tre decimi di secondo da sola, più di cinque secondi a macchina carica.
vi.setConfig({ testTimeout: 20_000 });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const A2 = () => ({ selection: "A2", active: "A2" });
/// Una cella vuota: sotto, la riga 6 è nascosta e si va alla 7.
const A5 = () => ({ selection: "A5", active: "A5" });

/// Gli appunti di sistema della prova.
function systemClipboard(initial = "") {
  const board = { text: initial };
  life.push(declareClipboard(async (text) => { board.text = text; }, {
    write: async (content) => { board.text = await (await content["text/plain"]!).text(); },
    read: async () => [{ types: ["text/plain"], getType: async () => new Blob([board.text], { type: "text/plain" }) }],
    supports: (type) => type === "text/plain",
  }));
  return board;
}

describe("la formula provata viene prima del gesto dopo", () => {
  it("«=1+1», Invio e Incolla: la formula nella sua cella, l'incolla in quella dopo", async () => {
    const { ctrl, type, key, clipboard, release, cells } = await held({ landing: A5, evaluate: slow });
    ctrl("End");
    type("=1+1");
    key("Enter");
    clipboard("paste", "XY");
    await release();
    expect(cells()).toEqual(["s1!A5==1+1", "s1!A7=XY"]);
  });

  it("«5», Invio e un comando del vassoio dopo la formula", async () => {
    const { engine, ctrl, type, key, release, cells, grid } = await held({ landing: A5, evaluate: slow });
    ctrl("End");
    type("=1+1");
    key("Enter");
    type("5");
    key("Enter");
    engine.command("home.bold");
    await release();
    expect(cells()).toEqual(["s1!A5==1+1", "s1!A7=5"]);
    expect(grid.given[grid.given.length - 1]?.command).toMatchObject({ id: "home.bold", active: "A8" });
  });

  it("«5», Invio e Ctrl+Z dopo la formula: si annulla il 5", async () => {
    const { ctrl, type, key, release, shown } = await held({ landing: A5, evaluate: slow });
    ctrl("End");
    type("=1+1");
    key("Enter");
    type("5");
    key("Enter");
    key("z", { ctrlKey: true });
    await release();
    expect(shown(4, 0)).toBe("=1+1");
    expect(shown(6, 0)).toBe("");
  });

  it("i tasti battuti nella cella aperta durante la prova vanno in fondo alla coda", async () => {
    let answer = (): void => {};
    const { host, ctrl, type, key, press, release, turns, cells, engine } = await held({
      landing: A5, evaluate: () => new Promise<void>((resolve) => { answer = resolve; }),
    });
    ctrl("End");
    type("=1+1");
    key("Enter");
    type("5");
    await release();
    const field = host.querySelector(".grid-cell-editor .cm-content")!;
    press(field, "6");
    press(field, "Enter");
    answer();
    await turns();
    expect(cells()).toEqual(["s1!A5==1+1", "s1!A7=56"]);
    expect(engine.selection()).toEqual(at(7, 0));
  });

  it("una formula rifiutata resta aperta, e i tasti dopo non ci finiscono dentro", async () => {
    const { ctrl, type, key, release, cells, engine } = await held({
      landing: A5, evaluate: () => { throw { kind: "bad_args", message: "Formula parse error" }; },
    });
    ctrl("End");
    type("=1+");
    key("Enter");
    type("9");
    await release();
    expect(engine.editingDraft()).toBe("=1+");
    expect(cells()).toEqual([]);
  });
});

describe("chi salva o chiude aspetta la scrittura", () => {
  it("in una sessione a comandi la promessa arriva col testo nel giornale", async () => {
    const { engine, grid, ctrl, type, key, release, turns } = await held({ landing: A5 });
    grid.hold(false);
    engine.command("home.bold");
    await turns();
    grid.hold(true);
    ctrl("End");
    type("12");
    key("Enter");
    let done = false;
    const settled = engine.commitPending()!.then(() => { done = true; });
    const answer = grid.host.applyGridBytes;
    let arrived = false;
    const slowApply: typeof answer = async (surface, instance, request) => {
      const commit = await answer(surface, instance, request);
      await slow();
      expect(done).toBe(false);
      arrived = true;
      return commit;
    };
    Object.assign(grid.host, { applyGridBytes: slowApply });
    const releasing = release();
    await settled;
    expect(arrived).toBe(true);
    expect(engine.getDoc()).toContain("12");
    await releasing;
  });

  it("una composizione da sola conta come testo tenuto, e la sua cella si legge", async () => {
    const { engine, viewport, ctrl, press, release, turns, cells, unreadSheet } = await held({ landing: A5 });
    await unreadSheet();
    const said: boolean[] = [];
    engine.watchPending((pending) => said.push(pending));
    ctrl("End");
    press(viewport, "Dead");
    const field = viewport.querySelector<HTMLTextAreaElement>("textarea")!;
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    expect(said).toEqual([true]);
    const settled = engine.commitPending();
    expect(settled).toBeInstanceOf(Promise);
    await release();
    field.value = "é";
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    await turns();
    await settled;
    expect(cells()).toEqual(["s2!A5=é"]);
    expect(said[said.length - 1]).toBe(false);
  });
});

describe("gli appunti nella cella aperta", () => {
  it("F2 e Incolla: il testo entra in quello che c'è", async () => {
    const { ctrl, key, clipboard, release, cells } = await held({ landing: A2 });
    ctrl("End");
    key("F2");
    clipboard("paste", "XY");
    key("Enter");
    await release();
    expect(cells()).toEqual(["s1!A2=AffittoXY"]);
  });

  it("«12», Incolla e ancora testo", async () => {
    const { ctrl, type, key, clipboard, release, cells } = await held({ landing: A5 });
    ctrl("End");
    type("12");
    clipboard("paste", "34");
    type("5");
    key("Enter");
    await release();
    expect(cells()).toEqual(["s1!A5=12345"]);
  });

  it.each(["copy", "cut"] as const)("F2, Ctrl+A e «%s» prendono il testo della cella aperta", async (kind) => {
    const board = systemClipboard("prima");
    const { engine, ctrl, key, clipboard, release } = await held({ landing: A2 });
    ctrl("End");
    key("F2");
    key("a", { ctrlKey: true });
    clipboard(kind);
    await release();
    expect(board.text).toBe("Affitto");
    expect(engine.editingDraft()).toBe(kind === "cut" ? "" : "Affitto");
  });

  it("F2, Ctrl+A e una lettera: il testo scelto si sostituisce", async () => {
    const { engine, ctrl, key, release } = await held({ landing: A2 });
    ctrl("End");
    key("F2");
    key("a", { ctrlKey: true });
    key("5");
    await release();
    expect(engine.editingDraft()).toBe("5");
  });
});

describe("il menu mentre un salto aspetta", () => {
  const menuOf = (engine: Awaited<ReturnType<typeof held>>["engine"]) =>
    gridContextMenu({ engine, tray: () => null }, null)!.clipboard!;

  it("Taglia prende e svuota la cella dove si arriva", async () => {
    const board = systemClipboard();
    const { engine, ctrl, release, shown, before } = await held({ landing: A2 });
    ctrl("End");
    menuOf(engine).run("cut");
    await release();
    expect(board.text.trim()).toBe("Affitto");
    expect(shown(1, 0)).toBe("");
    expect(shown(0, 0)).toBe(before);
  });

  it("Taglia con più intervalli non copia e non svuota niente, e lo dice", async () => {
    const board = systemClipboard("prima");
    const { engine, viewport, cell, go, release, turns, cells, notice } = await held();
    await release();
    go(1, 0);
    const other = cell(2, 0)!;
    other.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, ctrlKey: true, button: 0 }));
    viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, ctrlKey: true }));
    expect(engine.rangeCount()).toBe(2);
    menuOf(engine).run("cut");
    await turns();
    expect(board.text).toBe("prima");
    expect(cells()).toEqual([]);
    expect(notice().textContent).toContain(t("grid.multi.refused"));
  });

  it("Taglia svuota ciò che ha copiato, anche se intanto ci si sposta", async () => {
    let written = (): void => {};
    life.push(declareClipboard(() => new Promise<void>((resolve) => { written = resolve; })));
    const { engine, go, release, turns, shown } = await held();
    await release();
    go(1, 0);
    menuOf(engine).run("cut");
    go(2, 0);
    written();
    await turns();
    expect(shown(1, 0)).toBe("");
    expect(shown(2, 0)).toBe("Spesa");
  });

  it("Incolla va dove si arriva, prima di ciò che si preme dopo", async () => {
    systemClipboard("XY");
    const { engine, ctrl, key, type, release, cells } = await held({ landing: A5 });
    ctrl("End");
    menuOf(engine).run("paste");
    key("ArrowDown");
    type("7");
    key("Enter");
    await release();
    expect(cells()).toEqual(["s1!A5=XY", "s1!A7=7"]);
  });
});

describe("la cella dove si scrive si legge prima", () => {
  it("Ctrl+PagGiù su un foglio mai letto, «12» e Invio", async () => {
    const { ctrl, type, key, release, cells } = await held();
    ctrl("End");
    ctrl("PageDown");
    type("12");
    key("Enter");
    await release();
    expect(cells()).toEqual(["s2!A1=12"]);
  });

  it.each([["PageUp", {}, "A1"], ["Home", { ctrlKey: true }, "A1"]] as const)("«%s» verso una cella non letta", async (name, init, cell) => {
    const { key, ctrl, type, release, cells, unreadSheet, failReads } = await held({ landing: A5 });
    await unreadSheet();
    // Le prime letture mancano: il tasto si fa, la cella dove porta si legge.
    failReads(3);
    ctrl("End");
    key(name, init);
    type("12");
    key("Enter");
    await release();
    expect(cells()).toEqual([`s2!${cell}=12`]);
  });

  it("un salvataggio riapre la cartella fra l'arrivo e la lettura", async () => {
    let save = (): void => {};
    let landed = false;
    // I byte nuovi li scrive Fub: la sessione avvisa mentre ancora scrive.
    let writing: Promise<void> | null = null;
    const mounted = await held({
      landing: () => { landed = true; return A5(); },
      window: () => { if (landed) { landed = false; save(); } },
      extra: { writing: () => writing },
    });
    await mounted.unreadSheet();
    // La cartella ci mette più delle letture che la coda riprova.
    const open = mounted.grid.host.openGridBytes;
    const slowOpen: typeof open = async (...args) => {
      for (let turn = 0; turn < 5; turn += 1) await slow();
      return open(...args);
    };
    Object.assign(mounted.grid.host, { openGridBytes: slowOpen });
    save = () => {
      writing = Promise.resolve();
      mounted.grid.save(mounted.grid.journal());
      mounted.engine.syncDoc(mounted.grid.journal());
      writing = null;
    };
    mounted.ctrl("End");
    mounted.type("12");
    mounted.key("Enter");
    await mounted.release();
    expect(landed).toBe(false);
    expect(mounted.shown(4, 0)).toBe("12");
    expect(mounted.engine.activeSheetId()).toBe("s2");
  });
});

describe("chi scrive altrove, e chi ci ripensa", () => {
  it("il testo va nella cella dove si arriva, il fuoco resta nel campo", async () => {
    const field = document.createElement("input");
    document.body.append(field);
    const { ctrl, type, release, cells, engine } = await held({ landing: A5 });
    ctrl("End");
    type("12");
    field.focus();
    await release();
    expect(cells()).toEqual(["s1!A5=12"]);
    expect(engine.editMode()).toBe("ready");
    expect(document.activeElement).toBe(field);
  });

  it("Esc a metà della coda: la formula in prova resta, e si toglie solo la cella aperta dopo", async () => {
    let answer = (): void => {};
    const { host, ctrl, type, key, press, release, turns, cells, engine } = await held({
      landing: A5, evaluate: () => new Promise((resolve) => { answer = resolve; }),
    });
    ctrl("End");
    type("=1+1");
    key("Enter");
    type("5");
    await release();
    press(host.querySelector(".grid-cell-editor .cm-content")!, "Escape");
    await turns();
    expect(engine.editingDraft()).toBe("=1+1");
    answer();
    await turns();
    expect(cells()).toEqual(["s1!A5==1+1"]);
    expect(engine.editMode()).toBe("ready");
    expect(engine.holding()).toBe(false);
  });
});

describe("un gesto che si rompe", () => {
  it("gli altri si fanno, e chi salva non resta appeso", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { engine, ctrl, type, key, release, cells } = await held({
      landing: A5, extra: { onDialog: () => { throw new Error("rotto"); } },
    });
    ctrl("End");
    engine.openDialog("formatCells");
    type("12");
    key("Enter");
    const settled = engine.commitPending();
    await release();
    await settled;
    expect(cells()).toEqual(["s1!A5=12"]);
    expect(error).toHaveBeenCalled();
  });

  it("un arrivo che si rompe non ferma ciò che si è premuto, e non resta appeso", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    const { engine, ctrl, type, key, release, cells } = await held({
      landing: A5,
      extra: { onSelectionChange: () => {
        if (!broken) return;
        broken = false;
        throw new Error("rotto");
      } },
    });
    ctrl("End");
    type("12");
    key("Enter");
    const settled = engine.commitPending();
    await release();
    await settled;
    expect(broken).toBe(false);
    expect(error).toHaveBeenCalled();
    expect(cells()).toEqual(["s1!A5=12"]);
    expect(engine.holding()).toBe(false);
  });
});

describe("ciò che si dà col foglio che risponde dopo", () => {
  it("l'ordinamento svelto: chi si sposta resta dov'è, e si ordina la zona di prima", async () => {
    const { engine, grid, go, release, turns } = await held({ region: "A1:C4" });
    await release();
    grid.hold(true);
    go(1, 0);
    engine.command("data.sortAscending");
    await settle();
    go(3, 1);
    await release();
    await turns();
    expect(engine.selection()).toEqual(at(3, 1));
    expect(grid.given[grid.given.length - 1]?.command).toMatchObject({ id: "data.sortAscending", selection: "A1:C4", active: "A2" });
  });

  it("il pennello prende il formato della cella dove si arriva", async () => {
    const { engine, viewport, grid, ctrl, go, release, turns } = await held({ landing: A2 });
    ctrl("End");
    expect(engine.startPaint()).toBe(true);
    expect(engine.painting()).toBe(false);
    await release();
    expect(engine.painting()).toBe(true);
    go(3, 1);
    viewport.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    await turns();
    const given = grid.given[grid.given.length - 1]!.command;
    expect(given).toMatchObject({ id: "fub.pasteFrom", active: "B4" });
    expect(JSON.parse(given.params)).toMatchObject({ source: "A2", what: "formats" });
  });

  it("la risposta di un comando che cambia foglio conferma la cella aperta", async () => {
    const { engine, host, grid, type, release, cells, go } = await held();
    await release();
    const command = grid.host.gridBytesCommand;
    const elsewhere: typeof command = async (surface, instance, request) => {
      const outcome = await command(surface, instance, request);
      return request.command.id === "home.bold" ? { ...outcome, selection: { sheet: "s2", selection: "A1", active: "A1" } } : outcome;
    };
    Object.assign(grid.host, { gridBytesCommand: elsewhere });
    go(4, 0);
    grid.hold(true);
    engine.command("home.bold");
    type("1");
    const editor = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-cell-editor")!);
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: "2" }, userEvent: "input" });
    expect(engine.editingDraft()).toBe("12");
    await release();
    expect(engine.activeSheetId()).toBe("s2");
    expect(cells()).toEqual(["s1!A5=12"]);
  });
});

describe("una composizione mentre la formula si prova", () => {
  const compose = (field: HTMLTextAreaElement, text: string) => {
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    field.value = text;
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  };
  const pending = async () => {
    let answer = (): void => {};
    const mounted = await held({ landing: A5, evaluate: () => new Promise<void>((resolve) => { answer = resolve; }) });
    mounted.viewport.focus();
    mounted.ctrl("End");
    mounted.type("=1+1");
    mounted.key("Enter");
    const dead = () => {
      mounted.press(document.activeElement!, "Dead");
      return mounted.viewport.querySelector<HTMLTextAreaElement>("textarea")!;
    };
    return { ...mounted, dead, answer: () => answer() };
  };

  it("ciò che si preme dopo resta in ordine", async () => {
    const { press, type, key, release, turns, cells, answer, dead } = await pending();
    type("5");
    key("Enter");
    await release();
    const field = dead();
    expect(document.activeElement).toBe(field);
    compose(field, "è");
    for (const name of ["Enter", "7", "Enter"]) press(field, name);
    answer();
    await turns();
    expect(cells()).toEqual(["s1!A5==1+1", "s1!A7=5", "s1!A8=è", "s1!A9=7"]);
  });

  it("la seconda composizione ritrova il suo campo", async () => {
    const { engine, viewport, dead } = await pending();
    const field = dead();
    compose(field, "è");
    viewport.focus();
    expect(dead()).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(engine.editMode()).toBe("ready");
  });
});

describe("il fuoco di chi scrive altrove", () => {
  const elsewhere = () => {
    const field = document.createElement("input");
    document.body.append(field);
    const blurred = vi.fn();
    field.addEventListener("blur", blurred);
    return { field, blurred };
  };

  it.each([["12", "12"], ["=1+1", "=1+1"]])("«%s» e Invio: il campo non perde mai il fuoco", async (text, written) => {
    const { field, blurred } = elsewhere();
    const { viewport, ctrl, type, key, release, cells } = await held({ landing: A5, evaluate: slow });
    viewport.focus();
    ctrl("End");
    type(text);
    key("Enter");
    type("8");
    field.focus();
    await release();
    expect(cells()).toEqual([`s1!A5=${written}`, "s1!A7=8"]);
    expect(blurred).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });

  it("la cella che la coda ha lasciato aperta si conferma da sé: per chi salva è lo stesso testo", async () => {
    const { field } = elsewhere();
    const { engine, viewport, ctrl, type, release, cells } = await held({ landing: A5 });
    viewport.focus();
    ctrl("End");
    type("12");
    field.focus();
    const mark = engine.writesMark();
    await release();
    expect(cells()).toEqual(["s1!A5=12"]);
    expect(engine.writesMark()).toBe(mark);
  });

  it("entrare nella casella del nome annulla il salto, e ciò che ci si scrive resta", async () => {
    const { host, engine, viewport, ctrl, type, key, release, cells } = await held({ landing: A5 });
    viewport.focus();
    ctrl("End");
    type("12");
    key("Enter");
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    box.value = "C5";
    await release();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("C5");
    expect(cells()).toEqual([]);
    expect(engine.selection()).toEqual(at(0, 0));
  });

  it("senza un altro campo la cella aperta dalla coda prende il fuoco alla fine", async () => {
    const { host, viewport, ctrl, type, release } = await held({ landing: A5 });
    viewport.focus();
    ctrl("End");
    type("12");
    await release();
    expect(host.querySelector(".grid-cell-editor")!.contains(document.activeElement)).toBe(true);
  });
});

describe("ciò che non entra si dice, e chi salva lo sa", () => {
  /// Fa passare il tempo delle attese; i giri della prova restano veri.
  const wait = async (turns: () => Promise<void>) => {
    await vi.advanceTimersByTimeAsync(HELD_WAIT);
    await turns();
  };
  const clock = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1 });
  /// Come finisce la promessa di chi salva: `null` finché aspetta.
  const outcome = (engine: Awaited<ReturnType<typeof held>>["engine"]) => {
    const end: { now: "scritto" | "rifiutato" | null } = { now: null };
    engine.commitPending()!.then(() => { end.now = "scritto"; }, () => { end.now = "rifiutato"; });
    return end;
  };

  it("una formula rifiutata: il testo dopo è perso, l'avviso resta, la formula pure", async () => {
    const { engine, ctrl, type, key, release, cells, notice } = await held({
      landing: A5, evaluate: () => { throw { kind: "bad_args", message: "Formula parse error" }; },
    });
    ctrl("End");
    type("=1+");
    key("Enter");
    type("5");
    key("Enter");
    const end = outcome(engine);
    await release();
    expect(end.now).toBe("rifiutato");
    expect(engine.editingDraft()).toBe("=1+");
    expect(cells()).toEqual([]);
    expect(notice().textContent).toContain(t("grid.leap.lost"));
    // Si ricomincia: l'avviso non serve più.
    key("Escape");
    engine.selectCell("A2");
    type("1");
    expect(notice().textContent).not.toContain(t("grid.leap.lost"));
  });

  it("la cartella non si riapre: si dice che il testo non è entrato", async () => {
    const { engine, grid, ctrl, type, key, release, cells, notice } = await held({ landing: A5 });
    Object.assign(grid.host, { openGridBytes: async () => { throw new Error("rotta"); } });
    ctrl("End");
    type("12");
    key("Enter");
    const end = outcome(engine);
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await release();
    expect(end.now).toBe("rifiutato");
    expect(cells()).toEqual([]);
    expect(notice().textContent).toContain("rotta");
    expect(notice().textContent).toContain(t("grid.leap.lost"));
  });

  it("gli appunti che non rispondono: l'incolla si salta, il resto si fa", async () => {
    const { engine, ctrl, type, key, release, turns, cells, notice } = await held({ landing: A5 });
    clock();
    ctrl("End");
    let answer = (_text: string): void => {};
    void engine.pasteCells(new Promise((resolve) => { answer = resolve; }));
    key("ArrowDown");
    type("7");
    key("Enter");
    const end = outcome(engine);
    await release();
    expect(end.now).toBe(null);
    await wait(turns);
    expect(end.now).toBe("scritto");
    expect(notice().textContent).toContain(t("grid.leap.clipboard_late"));
    answer("XY");
    await turns();
    expect(cells()).toEqual(["s1!A7=7"]);
  });

  it("la prova della formula che non risponde: la formula si conferma lo stesso, e chi salva sa che non è scritta", async () => {
    const { engine, ctrl, type, key, release, turns, cells, shown } = await held({ landing: A5, evaluate: () => new Promise(() => {}) });
    clock();
    ctrl("End");
    type("=1+1");
    key("Enter");
    type("5");
    const end = outcome(engine);
    await release();
    expect(end.now).toBe(null);
    // La coda del foglio è ferma dietro la prova: niente è scritto, niente è
    // perso. La formula aspetta nella sua cella, il testo in quella aperta.
    await wait(turns);
    await wait(turns);
    expect(end.now).toBe("rifiutato");
    expect(cells()).toEqual([]);
    expect(shown(4, 0)).toBe("=1+1");
    expect(engine.editingDraft()).toBe("5");
    // Anche chi salva di nuovo.
    const again = outcome(engine);
    await wait(turns);
    expect(again.now).toBe("rifiutato");
  });

  it("il salto che non risponde: chi salva non resta appeso, e il testo si scrive quando arriva", async () => {
    const { engine, ctrl, type, key, release, turns, cells } = await held({ landing: A5 });
    clock();
    ctrl("End");
    type("12");
    key("Enter");
    const end = outcome(engine);
    await wait(turns);
    await wait(turns);
    expect(end.now).toBe("rifiutato");
    expect(engine.holding()).toBe(true);
    await release();
    expect(cells()).toEqual(["s1!A5=12"]);
  });

  it("un'apertura che si rompe subito non lascia la coda a girare", async () => {
    const { engine, grid, ctrl, type, release, notice } = await held({ landing: A5 });
    Object.assign(grid.host, { closeGridBytes: () => { throw new Error("chiusura"); } });
    ctrl("End");
    type("12");
    const end = outcome(engine);
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await release();
    expect(end.now).toBe("rifiutato");
    expect(notice().textContent).toContain(t("grid.leap.lost"));
  });
});
