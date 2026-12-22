// @vitest-environment happy-dom
// Ciò che si preme dopo un Ctrl+Fine o un Ctrl+freccia che aspetta il motore
// è della cella dove il salto arriva, come quando il salto era immediato.
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { declareClipboard } from "../../platform/clipboard";
import { at, held, life } from "./leap-test-support";
import { settle } from "./test-support";

describe("i tasti premuti mentre un salto aspetta", () => {
  it("«12» e Invio vanno nella cella dove si arriva, e quella di prima resta com'era", async () => {
    const { engine, ctrl, type, key, release, shown, before, written } = await held();
    ctrl("End");
    type("12");
    key("Enter");
    expect(engine.editMode()).toBe("ready");
    await release();
    expect(shown(3, 1)).toBe("12");
    expect(shown(0, 0)).toBe(before);
    expect(written()).toEqual(["12"]);
    expect(engine.selection()).toEqual(at(4, 1));
  });

  it("il testo senza Invio resta nella cella aperta, dove si arriva", async () => {
    const { engine, ctrl, type, release, written } = await held();
    ctrl("End");
    type("12");
    await release();
    expect(engine.editMode()).toBe("insert");
    expect(engine.editingDraft()).toBe("12");
    expect(engine.selection()).toEqual(at(3, 1));
    expect(written()).toEqual([]);
  });

  it("Canc svuota la cella dove si arriva", async () => {
    const { ctrl, key, release, shown, before } = await held({ landing: () => ({ selection: "A2", active: "A2" }) });
    expect(shown(1, 0)).not.toBe("");
    ctrl("End");
    key("Delete");
    await release();
    expect(shown(1, 0)).toBe("");
    expect(shown(0, 0)).toBe(before);
  });

  it("F2 apre la cella dove si arriva, in Modifica", async () => {
    const { engine, ctrl, key, release } = await held();
    ctrl("End");
    key("F2");
    expect(engine.editMode()).toBe("ready");
    await release();
    expect(engine.editMode()).toBe("edit");
    expect(engine.selection()).toEqual(at(3, 1));
  });

  it("frecce e Tab partono da dove si arriva, in ordine", async () => {
    const { engine, ctrl, key, release } = await held();
    ctrl("End");
    key("ArrowUp");
    key("Tab");
    await release();
    expect(engine.selection()).toEqual(at(2, 2));
  });

  it("Annulla dopo il testo annulla il testo", async () => {
    const { engine, ctrl, type, key, release, shown } = await held();
    const empty = shown(3, 1);
    ctrl("End");
    type("12");
    key("Enter");
    engine.undo();
    await release();
    expect(shown(3, 1)).toBe(empty);
  });

  it("un rifiuto: il testo va dove la griglia arriva da sé", async () => {
    const { engine, ctrl, type, release, grid, written } = await held();
    grid.failCommand({ kind: "bad_args", message: "no" });
    ctrl("End");
    const from = engine.selection();
    type("7");
    await release();
    expect(engine.selection()).not.toEqual(from);
    expect(engine.editingDraft()).toBe("7");
    expect(written()).toEqual([]);
  });

  it("la cartella riaperta: i tasti aspettano la sessione nuova", async () => {
    const { engine, ctrl, type, release, grid } = await held();
    ctrl("End");
    type("12");
    grid.save(grid.journal());
    engine.syncDoc(grid.journal());
    await release();
    expect(engine.selection()).toEqual(at(3, 1));
    expect(engine.editingDraft()).toBe("12");
  });

  it("due Ctrl+Giù svelti e poi il testo: va dove arriva il secondo", async () => {
    const { engine, ctrl, type, release } = await held({
      rows: 4,
      landing: (command) => command.active === "A1" ? { selection: "A3", active: "A3" } : { selection: "A4", active: "A4" },
    });
    ctrl("ArrowDown");
    ctrl("ArrowDown");
    type("1234");
    await release();
    expect(engine.selection()).toEqual(at(3, 0));
    expect(engine.editingDraft()).toBe("1234");
  });

  it("la cella dove si arriva non è ancora letta: il testo aspetta la lettura", async () => {
    const { ctrl, type, key, release, cells, notice, unreadSheet } = await held();
    await unreadSheet();
    ctrl("End");
    type("12");
    key("Enter");
    await release();
    expect(cells()).toEqual(["s2!B4=12"]);
    expect(notice().textContent).not.toContain(t("grid.workbook.not_loaded"));
  });

  it("i tasti che non sono della griglia passano", async () => {
    const { ctrl, key } = await held();
    ctrl("End");
    expect(key("s", { ctrlKey: true, code: "KeyS" }).defaultPrevented).toBe(false);
    expect(key("Shift").defaultPrevented).toBe(false);
    expect(key("1").defaultPrevented).toBe(true);
  });

  it("chi salva aspetta il testo tenuto", async () => {
    const { engine, ctrl, type, release, shown } = await held();
    const said: boolean[] = [];
    engine.watchPending((pending) => said.push(pending));
    ctrl("End");
    type("12");
    expect(said).toContain(true);
    const settled = engine.commitPending();
    expect(settled).toBeInstanceOf(Promise);
    await release();
    await settled;
    expect(shown(3, 1)).toBe("12");
    expect(said[said.length - 1]).toBe(false);
  });
});

describe("i comandi dati mentre un salto aspetta", () => {
  it("un formato del vassoio va sulla cella dove si arriva", async () => {
    const { engine, ctrl, release, grid } = await held();
    ctrl("End");
    expect(engine.command("home.bold")).toBe(true);
    await release();
    expect(grid.given[grid.given.length - 1]?.command).toMatchObject({ id: "home.bold", active: "B4", selection: "B4" });
  });

  it("anche `run`, che dice com'è andata, e le finestre, che si aprono all'arrivo", async () => {
    const { engine, ctrl, release, grid, dialogs } = await held();
    ctrl("End");
    const run = engine.run("home.bold");
    expect(engine.openDialog("formatCells")).toBe(true);
    expect(dialogs).toEqual([]);
    await release();
    expect(await run).toMatchObject({ ok: true });
    expect(grid.given[grid.given.length - 1]?.command.active).toBe("B4");
    expect(dialogs.map((dialog) => dialog.id)).toEqual(["formatCells"]);
  });

  it("un comando nell'ordine dei tasti: il testo prima, il formato dopo", async () => {
    const { engine, ctrl, type, key, release, shown, grid } = await held();
    ctrl("End");
    type("12");
    key("Enter");
    engine.command("home.bold");
    await release();
    expect(shown(3, 1)).toBe("12");
    expect(grid.given[grid.given.length - 1]?.command.active).toBe("B5");
  });
});

describe("chi va altrove lascia i tasti tenuti", () => {
  it("un clic: niente si scrive, e un comando tenuto dice che non è arrivato", async () => {
    const { engine, ctrl, type, key, go, release, written, grid } = await held();
    ctrl("End");
    type("12");
    key("Enter");
    const run = engine.run("home.bold");
    go(1, 0);
    expect(await run).toEqual({ ok: false, error: null });
    await release();
    expect(engine.selection()).toEqual(at(1, 0));
    expect(engine.editMode()).toBe("ready");
    expect(written()).toEqual([]);
    expect(grid.given.map((request) => request.command.id)).not.toContain("home.bold");
  });

  it("Esc annulla il salto e i tasti", async () => {
    const { engine, ctrl, type, key, release, written } = await held();
    ctrl("End");
    type("12");
    expect(key("Escape").defaultPrevented).toBe(true);
    await release();
    expect(engine.selection()).toEqual(at(0, 0));
    expect(engine.editMode()).toBe("ready");
    expect(written()).toEqual([]);
  });

  it("Trova e la casella del nome", async () => {
    const found = await held();
    found.ctrl("End");
    found.type("12");
    found.engine.selectCell("A2");
    await found.release();
    expect(found.engine.selection()).toEqual(at(1, 0));
    expect(found.engine.editMode()).toBe("ready");
    const named = await held();
    named.ctrl("End");
    named.type("12");
    named.engine.command("selection.set", JSON.stringify({ range: "A3" }));
    await named.release();
    expect(named.engine.selectionRefs().active).toBe("A3");
    expect(named.engine.editMode()).toBe("ready");
    expect(named.written()).toEqual([]);
  });

  it("la griglia smontata lascia tutto", async () => {
    const { engine, ctrl, type, release, written } = await held();
    ctrl("End");
    type("12");
    const run = engine.run("home.bold");
    engine.destroy();
    expect(await run).toEqual({ ok: false, error: null });
    await release();
    expect(written()).toEqual([]);
  });
});

describe("gli appunti e la composizione", () => {
  it("l'incolla porta i dati che c'erano al gesto, dove si arriva", async () => {
    const { ctrl, clipboard, release, shown, before } = await held();
    ctrl("End");
    clipboard("paste", "incollato");
    await release();
    expect(shown(3, 1)).toBe("incollato");
    expect(shown(0, 0)).toBe(before);
  });

  it("Copia prende la cella dove si arriva, e un incolla dopo la copia porta quella", async () => {
    const writes: Promise<string>[] = [];
    life.push(declareClipboard(async () => {}, {
      write: async (content) => {
        const text = Promise.resolve(content["text/plain"]!).then((blob) => blob.text());
        writes.push(text);
        await text;
      },
      read: async () => [],
      supports: () => true,
    }));
    const { ctrl, clipboard, key, release, shown } = await held({ landing: () => ({ selection: "A2", active: "A2" }) });
    const value = shown(1, 0).trim();
    ctrl("End");
    clipboard("copy");
    key("ArrowDown");
    clipboard("paste", "vecchio");
    await release();
    expect(writes).toHaveLength(1);
    expect((await writes[0])?.trim()).toBe(value);
    expect(shown(2, 0)).not.toBe("vecchio");
  });

  it("Esc prima della risposta: gli appunti restano com'erano", async () => {
    const refused = vi.fn();
    life.push(declareClipboard(async () => {}, {
      write: async (content) => { await Promise.resolve(content["text/plain"]!).catch((error) => { refused(); throw error; }); },
      read: async () => [],
      supports: () => true,
    }));
    const { ctrl, clipboard, key, release, notice } = await held();
    const said = notice().textContent;
    ctrl("End");
    clipboard("copy");
    key("Escape");
    await release();
    expect(refused).toHaveBeenCalledOnce();
    expect(notice().textContent).toBe(said);
  });

  it("una composizione si scrive in un campo suo, e arriva intera al suo posto", async () => {
    const { engine, viewport, ctrl, type, press, release } = await held();
    ctrl("End");
    type("a");
    expect(press(viewport, "Dead").defaultPrevented).toBe(false);
    const field = viewport.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(document.activeElement).toBe(field);
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    await release();
    // Il salto è arrivato, ma la parola non è finita: niente si scrive.
    expect(engine.editMode()).toBe("ready");
    field.value = "é";
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    press(field, "b");
    for (let turn = 0; turn < 4; turn += 1) await settle();
    expect(engine.editingDraft()).toBe("aéb");
    expect(engine.selection()).toEqual(at(3, 1));
    expect(viewport.contains(field)).toBe(false);
  });
});
