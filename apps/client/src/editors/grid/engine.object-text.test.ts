// @vitest-environment happy-dom
//
// Il testo di una casella aperta segue la strada della cella aperta: chi chiude
// prima, chi cambia foglio, chi riporta dopo una riapertura, chi guarda se sotto
// è cambiato qualcosa.
import { afterEach, describe, expect, it } from "vitest";
import type { GridBytesWindow, GridCommandOutcome } from "../../host/contract";
import xlsx from "../../__fixtures__/xlsx-grid.json";
import { declareClipboard } from "../../platform/clipboard";
import { gridJournalText, parseGridJournal } from "../../state/grid-journal";
import { openLifetime } from "../../ui/lifetime";
import { mountKeyboard } from "../../ui/keyboard";
import { pressFieldHistory } from "../../ui/field-history-test-support";
import { findTextEditorOrThrow } from "../text/test-support";
import { settle, workbookHost, workbookMounted } from "./test-support";

afterEach(() => { document.body.replaceChildren(); });

const OTHER = xlsx.session.sheets[1]!.id;
const shape = () => structuredClone((xlsx.windows as unknown as GridBytesWindow[])[0]!.objects.find((object) => object.kind === "shape")!);
const objectAt = (host: HTMLElement, key: string) => [...host.querySelectorAll<HTMLElement>(".grid-object")].find((each) => each.dataset.object === key);
const rested = async () => { for (let i = 0; i < 4; i += 1) await settle(); };
type Host = ReturnType<typeof workbookHost>;

/// La casella «Conti di casa» (id 2 del primo foglio) aperta, con `text` battuto.
async function typing(text: string, window?: (window: GridBytesWindow) => void, patch?: (grid: Host) => void) {
  let base = String(xlsx.document_revision);
  const grid = workbookHost({ base: () => base, window });
  patch?.(grid);
  let writing: Promise<void> | null = null;
  const mounted = await workbookMounted(grid, "", () => base, { writing: () => writing });
  const { engine, host, viewport } = mounted;
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 1200 });
  Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 480 });
  viewport.dispatchEvent(new Event("scroll"));
  await settle();
  const refused: (string | null)[] = [];
  engine.watchRefused(({ text }) => refused.push(text));
  objectAt(host, "shape:2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  const field = host.querySelector<HTMLTextAreaElement>(".grid-object-text-editor")!;
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return {
    ...mounted, grid, field, refused,
    given: () => grid.given.map(({ command }) => command.id),
    texts: () => grid.given.filter(({ command }) => command.id === "shape.setText").map(({ command }) => ({ sheet: command.sheet, ...JSON.parse(command.params) as { id: number; text: string } })),
    reopen: (next = "sha256:salvato") => { base = next; engine.syncDoc(engine.getDoc()); },
    /// I byte nuovi li ha scritti un salvataggio di Fub.
    saved: () => { writing = Promise.resolve(); base = "sha256:salvato"; engine.syncDoc(engine.getDoc()); writing = null; },
    /// La scrittura in corso: finisce coi byte nuovi, e la cartella si riapre.
    writing: () => {
      let done = (): void => {};
      writing = new Promise((resolve) => { done = resolve; });
      return () => { base = grid.save(engine.getDoc()); engine.syncDoc(""); writing = null; done(); };
    },
    enter: () => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })),
  };
}

/// Il comando `id` lascia la selezione sull'altro foglio.
const leadsAway = (id: string) => (grid: Host): void => {
  const was = grid.host.gridBytesCommand!;
  (grid.host as { gridBytesCommand: unknown }).gridBytesCommand = async (...args: Parameters<typeof was>) => {
    const outcome = await was(...args) as GridCommandOutcome;
    if (args[2].command.id === id) outcome.selection = { sheet: OTHER, selection: "A1", active: "A1" };
    return outcome;
  };
};
/// La casella tiene il testo che i comandi e il giornale le danno.
function remembering() {
  let text: string | null = null;
  return {
    window: (window: GridBytesWindow): void => { for (const object of window.objects) if (object.kind === "shape" && text !== null) object.shape!.text = text; },
    patch: (grid: Host): void => {
      const { openGridBytes, gridBytesCommand } = grid.host;
      const take = ({ id, params }: { id: string; params: string }): void => { if (id === "shape.setText") text = (JSON.parse(params) as { text: string }).text; };
      Object.assign(grid.host, {
        openGridBytes: async (...args: Parameters<NonNullable<typeof openGridBytes>>) => {
          text = null;
          parseGridJournal(args[2]).commands.forEach(take);
          return openGridBytes!(...args);
        },
        gridBytesCommand: async (...args: Parameters<NonNullable<typeof gridBytesCommand>>) => {
          const outcome = await gridBytesCommand!(...args);
          take(args[2].command);
          return outcome;
        },
      });
    },
  };
}
/// Un altro riquadro ha messo un corsivo.
const ITALIC = gridJournalText({ entries: [], commands: [{ id: "home.italic", params: "{}", sheet: "s1", selection: "A1", active: "A1" }] });
/// L'altro foglio ha una casella con lo stesso numero.
const twin = (window: GridBytesWindow): void => { if (window.sheet === OTHER) window.objects = [{ ...shape(), row: 1, column: 1 }]; };

describe("il testo di una casella aperta", () => {
  it("(1) resta nella sua casella quando la riapertura rinumera gli oggetti", async () => {
    let saved = false;
    const m = await typing("TESTO DI B", (window) => {
      if (window.sheet !== "s1") return;
      const b = shape();
      const c = { ...shape(), row: b.row + 4 };
      b.shape!.text = "io sono B";
      c.shape!.text = "io sono C";
      (b as { id: number }).id = saved ? 1 : 2;
      (c as { id: number }).id = saved ? 2 : 3;
      window.objects = [b, c];
    });
    saved = true;
    m.reopen();
    await rested();
    await m.engine.commitPending();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 1, text: "TESTO DI B" }]);
    m.engine.destroy();
  });

  it("(1) si ridice e non si scrive se dopo la riapertura le caselle uguali sono due", async () => {
    let saved = false;
    const m = await typing("TESTO", (window) => {
      if (window.sheet !== "s1") return;
      window.objects = saved ? [{ ...shape(), id: 1 }, { ...shape(), id: 2 }] : [shape()];
    });
    saved = true;
    m.reopen();
    await rested();
    await m.engine.commitPending();
    expect(m.texts()).toEqual([]);
    expect(m.refused).toEqual(["TESTO"]);
    m.engine.destroy();
  });

  it("(2) resta del suo foglio se un comando porta altrove", async () => {
    const m = await typing("SPESE", twin, leadsAway("home.bold"));
    m.engine.command("home.bold");
    await rested();
    await m.engine.commitPending();
    await rested();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "SPESE" }]);
    expect(m.host.querySelector(".grid-object-text-editor")).toBeNull();
    m.engine.destroy();
  });

  it("(2) si ridice se il suo foglio sparisce, e non va in quello mostrato", async () => {
    let gone = false;
    const m = await typing("PER IL PRIMO", twin, (grid) => {
      const was = grid.host.openGridBytes!;
      (grid.host as { openGridBytes: unknown }).openGridBytes = async (...args: Parameters<typeof was>) => {
        const session = await was(...args);
        if (gone) Object.assign(session, { sheets: session.sheets.filter((sheet) => sheet.id !== "s1"), active: OTHER });
        return session;
      };
    });
    gone = true;
    m.reopen();
    await rested();
    await m.engine.commitPending();
    expect(m.texts()).toEqual([]);
    expect(m.refused).toEqual(["PER IL PRIMO"]);
    m.engine.destroy();
  });

  it("(3) scritto dopo una riapertura non riporta la selezione di prima", async () => {
    const m = await typing("SPESE");
    m.reopen();
    await Promise.resolve();
    m.go(3, 2);
    await rested();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "SPESE" }]);
    expect(m.engine.selection().focus).toEqual({ row: 3, column: 2 });
    m.engine.destroy();
  });

  it("(5) chiuso durante una riapertura viene prima dell'Annulla dato dopo", async () => {
    const m = await typing("SPESE");
    m.reopen();
    await Promise.resolve();
    m.enter();
    m.engine.undo();
    await rested();
    expect(m.given()).toEqual(["shape.setText", "edit.undo"]);
    m.engine.destroy();
  });

  it("(6) Annulla dalla barra lo conferma prima, e toglie lui", async () => {
    const m = await typing("SPESE");
    m.engine.undo();
    await rested();
    expect(m.given()).toEqual(["shape.setText", "edit.undo"]);
    m.engine.destroy();
  });

  it("(7) se il testo è cambiato da fuori si chiede quale tenere, come per una cella", async () => {
    let theirs: string | null = null;
    const m = await typing("IL MIO", (window) => { for (const object of window.objects) if (object.kind === "shape" && theirs !== null) object.shape!.text = theirs; });
    theirs = "SCRITTO DA UN ALTRO";
    m.saved();
    await rested();
    expect(m.engine.openText()).toBe("IL MIO");
    const asks = [...m.host.querySelectorAll<HTMLButtonElement>("button")].filter((each) => !each.closest("[hidden]") && /tieni/iu.test(each.textContent ?? ""));
    expect(asks).toHaveLength(1);
    m.engine.destroy();
  });

  it("(8) confermato e poi riaperto prima che arrivi, si riporta", async () => {
    const m = await typing("SPESE");
    void m.engine.commitPending()?.catch(() => {});
    m.reopen();
    await rested();
    expect(m.engine.getDoc()).toContain("SPESE");
    expect([m.refused, m.engine.openText()]).toEqual([[], null]);
    m.engine.destroy();
  });

  it.each([0, 1, 3, 5, 8])("(8) due riaperture di fila non lo perdono (%i passi)", async (steps) => {
    const m = await typing("SPESE");
    m.reopen("sha256:1");
    for (let i = 0; i < steps; i += 1) await Promise.resolve();
    void m.engine.commitPending()?.catch(() => {});
    m.reopen("sha256:2");
    await rested();
    expect(m.engine.getDoc()).toContain("SPESE");
    expect(m.refused).toEqual([]);
    m.engine.destroy();
  });

  it("(9) scorso fuori vista non si dà per sparito a una riapertura", async () => {
    const m = await typing("SPESE");
    m.viewport.scrollTop = 5000;
    m.viewport.dispatchEvent(new Event("scroll"));
    await settle();
    expect(m.field.isConnected).toBe(true);
    m.reopen();
    await rested();
    expect(m.refused).toEqual([]);
    expect(m.engine.openText()).toBe("SPESE");
    m.engine.destroy();
  });

  it("(10) scorrere e riaprire non staccano il campo: a metà di un accento lo chiuderebbero", async () => {
    const m = await typing("SPESE");
    let moved = 0;
    const watch = new MutationObserver((records) => { for (const record of records) if ([...record.removedNodes].some((node) => node.contains(m.field))) moved += 1; });
    watch.observe(document.body, { childList: true, subtree: true });
    m.viewport.scrollLeft += 20;
    m.viewport.dispatchEvent(new Event("scroll"));
    await settle();
    m.reopen();
    await rested();
    watch.disconnect();
    expect(moved).toBe(0);
    expect(document.activeElement).toBe(m.field);
    m.engine.destroy();
  });

  it("(11) la scrittura rimandata non conta come una nuova per chi chiude", async () => {
    const m = await typing("SPESE");
    m.reopen();
    await Promise.resolve();
    const mark = m.engine.writesMark();
    await m.engine.commitPending();
    expect(m.engine.writesMark()).toBe(mark);
    expect(m.texts()).toHaveLength(1);
    m.engine.destroy();
  });

  const visibleButton = (host: HTMLElement, name: RegExp) =>
    [...host.querySelectorAll<HTMLButtonElement>("button")].find((each) => !each.closest("[hidden]") && name.test(each.textContent ?? ""))!;
  /// Il testo della casella lo dice `theirs()`, dal prossimo giro di letture.
  const changedBy = (theirs: () => string | null) => (window: GridBytesWindow): void => {
    for (const object of window.objects) if (object.kind === "shape" && theirs() !== null) object.shape!.text = theirs()!;
  };

  it("resta del suo foglio se durante una riapertura si preme un'altra linguetta", async () => {
    const m = await typing("SPESE", twin);
    m.saved();
    await Promise.resolve();
    m.host.querySelector<HTMLElement>(`.xl-st[data-sheet-id="${OTHER}"]`)!.click();
    await rested();
    expect([m.texts(), m.refused, m.engine.activeSheetId()]).toEqual([[{ sheet: "s1", id: 2, text: "SPESE" }], [], OTHER]);
    m.engine.destroy();
  });

  it("dalla linguetta di un altro foglio si conferma, non si butta", async () => {
    const m = await typing("SPESE", twin);
    m.host.querySelector<HTMLElement>(`.xl-st[data-sheet-id="${OTHER}"]`)!.click();
    await rested();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "SPESE" }]);
    expect([m.engine.activeSheetId(), m.engine.selectedObject()]).toEqual([OTHER, null]);
    m.engine.destroy();
  });

  it("Annulla toglie il testo appena entrato, non un passo dell'altro foglio", async () => {
    const m = await typing("PER IL PRIMO", twin, leadsAway("edit.undo"));
    m.engine.undo();
    await rested();
    await m.engine.commitPending();
    expect(m.given()).toEqual(["shape.setText", "edit.undo"]);
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "PER IL PRIMO" }]);
    m.engine.destroy();
  });

  it("ciò che si batte dopo una riapertura va nella cella scelta, non dov'era il comando", async () => {
    const m = await typing("SPESE");
    m.reopen();
    await Promise.resolve();
    m.go(3, 2);
    await rested();
    m.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "7", bubbles: true, cancelable: true }));
    await m.engine.commitPending();
    await rested();
    expect(m.refused).toEqual([]);
    expect(m.grid.applied.flatMap(({ patches }) => patches.map(({ cell, after }) => [cell.row, cell.column, after]))).toEqual([["r3", "c2", "7"]]);
    m.engine.destroy();
  });

  it("riaperta e riscritta mentre il testo di prima è in viaggio, entrano tutti e due nell'ordine", async () => {
    const file = remembering();
    const m = await typing("UNO", file.window, file.patch);
    void m.engine.commitPending()?.catch(() => {});
    objectAt(m.host, "shape:2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const field = m.host.querySelector<HTMLTextAreaElement>(".grid-object-text-editor")!;
    expect(field.value).toBe("UNO");
    field.value = "DUE";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    m.reopen();
    await rested();
    expect(m.engine.openText()).toBe("DUE");
    expect(m.host.querySelector<HTMLElement>(".grid-draft-notice")!.hidden).toBe(true);
    await m.engine.commitPending();
    await rested();
    expect(m.texts().map(({ text }) => text).slice(-2)).toEqual(["UNO", "DUE"]);
    expect(m.refused).toEqual([]);
    m.engine.destroy();
  });

  /// Il foglio ha 600 righe, e gli oggetti stanno nella prima finestra.
  const tall = (grid: Host): void => {
    const { openGridBytes, gridBytesWindow } = grid.host;
    Object.assign(grid.host, {
      openGridBytes: async (...args: Parameters<NonNullable<typeof openGridBytes>>) => {
        const session = await openGridBytes!(...args);
        return { ...session, sheets: session.sheets.map((sheet) => ({ ...sheet, row_count: 600 })) };
      },
      gridBytesWindow: async (...args: Parameters<NonNullable<typeof gridBytesWindow>>) => {
        const window = await gridBytesWindow!(...args);
        const { row_start, row_count } = args[2];
        const rows = Array.from({ length: row_count }, (_, at) => ({ ...window.rows[0]!, id: `r${row_start + at}`, index: row_start + at }));
        return { ...window, total_rows: 600, row_start, rows, ...(row_start ? { cells: [], styles: [], merges: [], tables: [], objects: [] } : {}) };
      },
    });
  };

  it("fuori dalle finestre lette la si cerca leggendo la sua", async () => {
    const m = await typing("SPESE", undefined, tall);
    m.viewport.scrollTop = 9000;
    m.viewport.dispatchEvent(new Event("scroll"));
    await rested();
    m.grid.calls.length = 0;
    m.reopen();
    await rested();
    expect(m.grid.calls.filter((call) => call.startsWith("window s1"))).toEqual(["window s1 256 0", "window s1 0 0"]);
    expect([m.engine.openText(), m.refused, m.field.isConnected]).toEqual(["SPESE", [], true]);
    await m.engine.commitPending();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "SPESE" }]);
    m.engine.destroy();
  });

  it("fuori dalle finestre lette, dopo un salvataggio e un file cambiato da fuori è ancora certo che è lei", async () => {
    const m = await typing("SPESE", undefined, tall);
    m.viewport.scrollTop = 9000;
    m.viewport.dispatchEvent(new Event("scroll"));
    await rested();
    m.saved();
    await rested();
    m.reopen("sha256:da fuori");
    await rested();
    expect([m.engine.openText(), m.refused]).toEqual(["SPESE", []]);
    await m.engine.commitPending();
    expect(m.texts()).toEqual([{ sheet: "s1", id: 2, text: "SPESE" }]);
    m.engine.destroy();
  });

  it("un altro riquadro cambia il testo e poi lo annulla: non c'è più niente da scegliere", async () => {
    let theirs: string | null = null;
    const m = await typing("IL MIO", changedBy(() => theirs));
    const notice = m.host.querySelector<HTMLElement>(".grid-draft-notice")!;
    theirs = "LORO";
    m.engine.syncDoc(ITALIC);
    await rested();
    expect(notice.hidden).toBe(false);
    theirs = null;
    m.engine.syncDoc("");
    await rested();
    expect([notice.hidden, m.engine.openText()]).toEqual([true, "IL MIO"]);
    confirm(m);
    m.saved();
    await rested();
    expect([m.texts().map(({ text }) => text), m.refused]).toEqual([["IL MIO"], []]);
    m.engine.destroy();
  });

  it("«Tieni la tua» lo scrive sopra, «Prendi quella nuova» lo lascia", async () => {
    for (const keep of [true, false]) {
      let theirs: string | null = null;
      const m = await typing("IL MIO", changedBy(() => theirs));
      theirs = "IL LORO";
      m.saved();
      await rested();
      visibleButton(m.host, keep ? /tieni/iu : /prendi/iu).click();
      expect(m.host.querySelector<HTMLElement>(".grid-draft-notice")!.hidden).toBe(true);
      await m.engine.commitPending();
      expect(m.texts().map(({ text }) => text)).toEqual(keep ? ["IL MIO"] : []);
      expect(m.refused).toEqual([]);
      m.engine.destroy();
    }
  });

  it("confermato e in viaggio, non passa sopra un testo cambiato da fuori: si ridice", async () => {
    let theirs: string | null = null;
    const m = await typing("IL MIO", changedBy(() => theirs));
    void m.engine.commitPending()?.catch(() => {});
    theirs = "IL LORO";
    m.reopen();
    await rested();
    expect(m.engine.getDoc()).not.toContain("IL MIO");
    expect(m.refused).toEqual(["IL MIO"]);
    expect(m.notice().textContent).toContain("IL MIO");
    expect(objectAt(m.host, "shape:2")!.textContent).toContain("IL LORO");
    m.engine.destroy();
  });

  it("rifiutato dal foglio si ridice, e la casella torna com'era", async () => {
    const m = await typing("SPESE");
    m.grid.failCommand({ code: "failed", message: "no" } as never);
    m.enter();
    await rested();
    expect(m.refused).toEqual(["SPESE"]);
    expect(m.notice().textContent).toContain("SPESE");
    expect(objectAt(m.host, "shape:2")!.textContent).toContain("Conti di casa");
    expect(m.engine.inFlight()).toBe(false);
    m.engine.destroy();
  });

  it("resta in viaggio se la cartella non si riapre, ed entra alla riapertura dopo", async () => {
    let broken = false;
    const m = await typing("SPESE", undefined, (grid) => {
      const was = grid.host.openGridBytes!;
      Object.assign(grid.host, { openGridBytes: async (...args: Parameters<typeof was>) => { if (broken) throw new Error("no"); return was(...args); } });
    });
    broken = true;
    void m.engine.commitPending()?.catch(() => {});
    m.reopen("sha256:1");
    await rested();
    expect([m.engine.inFlight(), m.engine.openText()]).toEqual([true, "SPESE"]);
    broken = false;
    m.reopen("sha256:2");
    await rested();
    expect(m.engine.getDoc()).toContain("SPESE");
    expect([m.engine.inFlight(), m.engine.openText(), m.refused]).toEqual([false, null, []]);
    m.engine.destroy();
  });

  it("aperto quando il foglio passa in sola lettura si ridice", async () => {
    const m = await typing("SPESE");
    m.engine.setReadOnly(true);
    await rested();
    expect([m.refused, m.texts(), m.engine.openText()]).toEqual([["SPESE"], [], null]);
    m.engine.destroy();
  });

  it("riportato con delle celle, entra nell'ordine in cui si è dato", async () => {
    const file = remembering();
    const m = await typing("SPESE", file.window, file.patch);
    m.engine.command("home.bold");
    await rested();
    for (const [row, text] of [[3, "a"], [4, "b"]] as const) {
      m.go(row, 2);
      m.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: text, bubbles: true, cancelable: true }));
      void m.engine.commitPending()?.catch(() => {});
      if (row === 4) break;
      objectAt(m.host, "shape:2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const field = m.host.querySelector<HTMLTextAreaElement>(".grid-object-text-editor")!;
      field.value = "IN MEZZO";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      void m.engine.commitPending()?.catch(() => {});
    }
    m.saved();
    await rested();
    const texts = parseGridJournal(m.engine.getDoc()).commands.map(({ params }) => params).join(" ");
    const at = ["\"a\"", "IN MEZZO", "\"b\""].map((text) => texts.lastIndexOf(text));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((left, right) => left - right));
    expect(m.refused).toEqual([]);
    m.engine.destroy();
  });

  it("un oggetto scelto resta lui dopo una riapertura che rinumera: Canc toglie lui", async () => {
    let saved = false;
    const m = await typing("Conti di casa", (window) => {
      if (window.sheet !== "s1") return;
      window.objects = [{ ...shape(), id: saved ? 1 : 2 }, { ...shape(), id: saved ? 2 : 3, row: shape().row + 4 }];
    });
    m.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    saved = true;
    m.reopen();
    await rested();
    m.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    await rested();
    expect(m.grid.given.filter(({ command }) => command.id === "object.delete").map(({ command }) => JSON.parse(command.params))).toEqual([{ kind: "shape", id: 1 }]);
    m.engine.destroy();
  });

  it("si apre anche mentre la cartella si riapre, e resta aperta", async () => {
    const m = await typing("UNO", twin);
    m.enter();
    await rested();
    m.reopen();
    await Promise.resolve();
    objectAt(m.host, "shape:2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const field = m.host.querySelector<HTMLTextAreaElement>(".grid-object-text-editor")!;
    field.value = "DUE";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await rested();
    expect([m.engine.openText(), field.isConnected, m.refused]).toEqual(["DUE", true, []]);
    m.engine.destroy();
  });

  it("i tasti dell'app passano dal campo, e il foglio non li legge", async () => {
    const m = await typing("SPESE");
    const seen: string[] = [];
    const listen = (event: KeyboardEvent): void => { seen.push(`${event.key} ${event.defaultPrevented}`); };
    window.addEventListener("keydown", listen);
    for (const key of ["s", "Escape"]) m.field.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: key === "s", bubbles: true, cancelable: true }));
    window.removeEventListener("keydown", listen);
    // Esc è della casella: non chiude anche ciò che le sta attorno.
    expect([seen, m.texts(), m.engine.openText()]).toEqual([["s false"], [], null]);
    m.engine.destroy();
  });

  /// Una casella «Nome:» alla riga `row`, più in basso di quella della fixture.
  const box = (id: number, row: number, text = "Nome:") => {
    const made = { ...shape(), id, row: shape().row + row };
    made.shape!.text = text;
    return made;
  };
  const only = (objects: () => GridBytesWindow["objects"]) => (window: GridBytesWindow): void => { if (window.sheet === "s1") window.objects = objects(); };
  const write = (m: Awaited<ReturnType<typeof typing>>, key: string, text: string): void => {
    objectAt(m.host, key)!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const field = m.host.querySelector<HTMLTextAreaElement>(".grid-object-text-editor")!;
    field.value = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const confirm = (m: Awaited<ReturnType<typeof typing>>): void => { void m.engine.commitPending()?.catch(() => {}); };
  const cell = (m: Awaited<ReturnType<typeof typing>>, row: number, text: string): void => {
    m.go(row, 2);
    m.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: text[0], bubbles: true, cancelable: true }));
    if (text.length > 1) findTextEditorOrThrow(m.host.querySelector<HTMLElement>(".grid-cell-editor")!).dispatch({ changes: { from: 1, insert: text.slice(1) } });
    confirm(m);
  };
  const FROM_ANOTHER = gridJournalText({ entries: [], commands: [{ id: "home.insertRows", params: "{}", sheet: "s1", selection: "A1:A3", active: "A1" }] });

  describe.each([["aperto", false], ["confermato e in viaggio", true]] as const)("dopo una riapertura, %s, si scrive solo se è certo che è lei", (_, given) => {
    const after = async (before: () => GridBytesWindow["objects"], then: () => GridBytesWindow["objects"], how: "fuori" | "salvato" | "riquadro") => {
      let moved = false;
      const m = await typing("PER B", only(() => (moved ? then() : before())));
      if (given) confirm(m);
      moved = true;
      if (how === "fuori") m.reopen();
      else if (how === "salvato") m.saved();
      else m.engine.syncDoc(FROM_ANOTHER);
      await rested();
      const asked = !m.host.querySelector<HTMLElement>(".grid-draft-notice")!.hidden;
      await m.engine.commitPending();
      await rested();
      m.engine.destroy();
      return { texts: m.texts(), refused: m.refused, asked };
    };
    const BACK = { texts: [], refused: ["PER B"], asked: false };

    it.each(["fuori", "riquadro"] as const)("righe inserite sopra (%s): un'altra uguale è scesa al suo posto", async (how) => {
      expect(await after(() => [box(3, 0), box(2, 3)], () => [box(3, 3), box(2, 6)], how)).toEqual(BACK);
    });

    it.each(["fuori", "salvato"] as const)("ce n'erano due allo stesso posto, e una è stata tolta (%s)", async (how) => {
      expect(await after(() => [box(3, 0), box(2, 0)], () => [box(2, 0)], how)).toEqual(BACK);
    });

    it("al suo posto ce n'è una diversa: non è il suo testo che è cambiato", async () => {
      expect(await after(() => [box(3, 0, "sotto"), box(2, 0)], () => [box(2, 0, "sotto")], "fuori")).toEqual(BACK);
      expect(await after(() => [box(2, 0)], () => [box(2, 0, "un'altra")], "fuori")).toEqual(BACK);
    });

    it("un file cambiato da fuori con tutto al suo posto la ritrova", async () => {
      expect(await after(() => [box(3, 0), box(2, 3)], () => [box(1, 0), box(4, 3)], "fuori")).toEqual({ texts: [{ sheet: "s1", id: 4, text: "PER B" }], refused: [], asked: false });
    });
  });

  it("scelta e poi il file cambia da fuori: Canc non toglie quella scesa al suo posto", async () => {
    let moved = false;
    const m = await typing("Nome:", only(() => (moved ? [box(3, 3), box(2, 6)] : [box(3, 0), box(2, 3)])));
    m.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    moved = true;
    m.reopen();
    await rested();
    expect(m.engine.selectedObject()).toBeNull();
    m.engine.destroy();
  });

  /// La prima cella dopo `arm` è bloccata per il provider.
  const refusing = () => {
    let armed = false;
    return {
      arm: () => { armed = true; },
      patch: (grid: Host): void => {
        const was = grid.host.applyGridBytes!;
        Object.assign(grid.host, { applyGridBytes: async (...args: Parameters<typeof was>) => {
          if (!armed) return was(...args);
          armed = false;
          throw { kind: "permission_denied", message: "no" };
        } });
      },
    };
  };

  it("fra una cella rifiutata e un'altra, arriva al documento", async () => {
    const first = refusing();
    const m = await typing("Conti di casa", undefined, first.patch);
    m.engine.command("home.bold");
    await rested();
    first.arm();
    cell(m, 3, "a");
    write(m, "shape:2", "SPESE");
    confirm(m);
    cell(m, 4, "b");
    await rested();
    expect(m.grid.journal()).toContain("SPESE");
    expect(m.engine.getDoc()).toBe(m.grid.journal());
    m.engine.destroy();
  });

  it.each([
    ["", false],
    [", anche riportate da una riapertura", true],
  ])("rifiutata l'ultima di più celle, si ridice soltanto lei%s", async (_name, carried) => {
    const m = await typing("Conti di casa", undefined, (grid) => {
      const was = grid.host.applyGridBytes!;
      Object.assign(grid.host, { applyGridBytes: async (...args: Parameters<typeof was>) => {
        if (args[2].patches.some((patch) => patch.after === "b")) throw { kind: "permission_denied", message: "no" };
        return was(...args);
      } });
    });
    m.engine.command("home.bold");
    await rested();
    cell(m, 3, "a");
    if (carried) {
      write(m, "shape:2", "SPESE");
      confirm(m);
    }
    cell(m, 4, "b");
    if (carried) m.saved();
    await rested();
    await rested();
    expect(m.refused).toEqual(["b"]);
    expect(m.engine.getDoc()).toBe(m.grid.journal());
    m.engine.destroy();
  });

  it("un comando fra una cella rifiutata e un'altra: il documento ha ciò che ha il provider", async () => {
    const first = refusing();
    const m = await typing("Conti di casa", undefined, first.patch);
    m.engine.command("home.bold");
    await rested();
    first.arm();
    cell(m, 3, "a");
    m.engine.command("home.italic");
    cell(m, 4, "b");
    await rested();
    expect(m.engine.getDoc()).toBe(m.grid.journal());
    m.engine.destroy();
  });

  it("un Annulla oltre un salvataggio cambia i numeri: non si scrive su quella che ha preso il suo", async () => {
    for (const given of [true, false]) {
      let grid: Host | null = null;
      const m = await typing("Nome:", only(() => (grid?.journal().includes("fub.restore")
        ? [box(1, 0, "A"), box(2, 3, "B"), box(3, 6, "C")]
        : [box(1, 3, "B"), box(2, 6, "C")])), (each) => { grid = each; });
      m.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      m.engine.command("home.bold");
      await rested();
      const done = m.writing();
      m.engine.undo();
      await settle();
      m.grid.hold(true);
      done();
      await rested();
      expect(m.given().slice(-1)[0]).toBe("edit.undo");
      write(m, "shape:2", "PER C");
      if (given) confirm(m);
      m.grid.hold(false);
      m.grid.release();
      await rested();
      expect(m.grid.journal()).toContain("fub.restore");
      await m.engine.commitPending();
      await rested();
      expect([m.texts(), m.refused, m.engine.openText()]).toEqual([[], ["PER C"], null]);
      m.engine.destroy();
    }
  });

  it("già nel documento quando una cella dopo è rifiutata, non si rifà: l'Annulla di un altro riquadro resta", async () => {
    const first = refusing();
    const m = await typing("SPESE", undefined, first.patch);
    first.arm();
    confirm(m);
    cell(m, 3, "a");
    await rested();
    expect(m.engine.getDoc()).toContain("SPESE");
    m.engine.syncDoc("");
    await rested();
    expect(m.texts()).toHaveLength(1);
    expect(m.engine.getDoc()).toBe("");
    m.engine.destroy();
  });

  it("più caselle rifiutate insieme si dicono insieme, e negli appunti vanno tutte", async () => {
    let copied = "";
    const undeclare = declareClipboard(async (text) => { copied = text; });
    let changed = false;
    const long = "a".repeat(1000);
    const m = await typing(long, only(() => [box(2, 0, changed ? "x" : "A"), box(3, 3, changed ? "y" : "B")]));
    confirm(m);
    write(m, "shape:3", "PER B");
    confirm(m);
    changed = true;
    m.saved();
    await rested();
    expect(m.refused).toHaveLength(2);
    expect(copied).toBe(`${long}\nPER B`);
    for (const text of ["aaaaaaaaaa", "PER B"]) expect(m.notice().textContent).toContain(text);
    expect(m.notice().textContent!.match(/appunti/gu)).toHaveLength(1);
    undeclare();
    m.engine.destroy();
  });

  it("una scrittura superata da una successiva nella stessa casella non si ridice", async () => {
    let file: string | null = null;
    const m = await typing("UNO", changedBy(() => file));
    confirm(m);
    write(m, "shape:2", "DUE");
    confirm(m);
    file = "DUE";
    m.saved();
    await rested();
    expect([m.texts(), m.refused, m.engine.inFlight()]).toEqual([[], [], false]);
    m.engine.destroy();
  });

  it("riscritta durante la riapertura e rifiutata, si ridice: la riportata è più vecchia", async () => {
    const file = remembering();
    const m = await typing("UNO", file.window, (grid) => {
      file.patch(grid);
      const { gridBytesCommand } = grid.host;
      Object.assign(grid.host, { gridBytesCommand: async (...args: Parameters<NonNullable<typeof gridBytesCommand>>) => {
        if (args[2].command.params.includes("DUE")) throw { kind: "bad_args", message: "no" };
        return gridBytesCommand!(...args);
      } });
    });
    confirm(m);
    m.saved();
    await Promise.resolve();
    write(m, "shape:2", "DUE");
    confirm(m);
    // Con un'altra scrittura dietro, il rifiuto guarda fra quelle in viaggio.
    cell(m, 3, "a");
    await rested();
    expect(m.engine.getDoc()).toContain("UNO");
    expect(m.refused).toEqual(["DUE"]);
    m.engine.destroy();
  });

  it("un comando dato durante la riapertura e poi una cella: due Annulla tolgono tutti e due", async () => {
    const m = await typing("Conti di casa");
    m.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    // Il grassetto aspetta il provider quando la cella si scrive.
    let bold: (() => void) | null = null;
    const { gridBytesCommand } = m.grid.host;
    Object.assign(m.grid.host, { gridBytesCommand: async (...args: Parameters<NonNullable<typeof gridBytesCommand>>) => {
      if (args[2].command.id === "home.bold") await new Promise<void>((resolve) => { bold = resolve; });
      return gridBytesCommand!(...args);
    } });
    m.reopen();
    m.engine.command("home.bold");
    await rested();
    expect(bold).not.toBeNull();
    const before = m.engine.getDoc();
    cell(m, 3, "a");
    // Il giornale con la sola cella non va al documento: gli manca il grassetto.
    expect(m.engine.getDoc()).toBe(before);
    bold!();
    await rested();
    expect(m.engine.getDoc()).toContain("home.bold");
    m.engine.undo();
    await rested();
    m.engine.undo();
    await rested();
    expect(m.given().slice(-2)).toEqual(["edit.undo", "edit.undo"]);
    expect(m.engine.getDoc()).toBe("");
    m.engine.destroy();
  });

  it("superata, e il file ne ha un terzo: si ridice soltanto l'ultima", async () => {
    let file: string | null = null;
    const m = await typing("UNO", changedBy(() => file));
    confirm(m);
    write(m, "shape:2", "DUE");
    confirm(m);
    file = "TRE";
    m.saved();
    await rested();
    expect([m.texts(), m.refused]).toEqual([[], ["DUE"]]);
    m.engine.destroy();
  });

  it("più lunga di quanto se ne scrive non si apre, e dice perché", async () => {
    const m = await typing("Nome:", only(() => [box(2, 0), box(3, 3, "国".repeat(32_768)), box(4, 6, "😀".repeat(32_767))]));
    m.field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    objectAt(m.host, "shape:3")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(m.host.querySelector(".grid-object-text-editor")).toBeNull();
    expect(m.notice().textContent).toContain("32.767");
    objectAt(m.host, "shape:4")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(m.host.querySelector(".grid-object-text-editor")).not.toBeNull();
    m.engine.destroy();
  });

  it("entrata in una sessione e non nella successiva: una terza riapertura la porta ancora", async () => {
    let stalled: (() => void) | null = null;
    let armed = false;
    let meanwhile = (): void => {};
    const m = await typing("Conti di casa", undefined, (grid) => {
      const { applyGridBytes, gridBytesWindow } = grid.host;
      Object.assign(grid.host, {
        applyGridBytes: async (...args: Parameters<NonNullable<typeof applyGridBytes>>) => {
          const { after } = args[2].patches[0]!;
          if (after === "b" && !armed) await new Promise<void>((resolve) => { stalled = resolve; });
          if (after !== "a" || !armed) return applyGridBytes!(...args);
          meanwhile = () => m.engine.syncDoc(ITALIC);
          throw { kind: "permission_denied", message: "no" };
        },
        gridBytesWindow: async (...args: Parameters<NonNullable<typeof gridBytesWindow>>) => {
          const then = meanwhile;
          meanwhile = () => {};
          then();
          return gridBytesWindow!(...args);
        },
      });
    });
    m.engine.command("home.bold");
    await rested();
    cell(m, 3, "a");
    write(m, "shape:2", "SPESE");
    confirm(m);
    cell(m, 4, "b");
    await rested();
    expect([m.texts().length, m.engine.getDoc().includes("SPESE"), stalled === null]).toEqual([1, false, false]);
    armed = true;
    m.saved();
    stalled!();
    await rested();
    await rested();
    expect(m.refused[0]).toContain("a");
    expect(m.engine.getDoc()).toContain("italic");
    expect(m.engine.getDoc()).toContain("SPESE");
    m.engine.destroy();
  });

  it.each([["fra due caselle", true], ["prima della casella", false]] as const)("una cella rifiutata %s si dice con loro, e va negli appunti", async (_, between) => {
    let copied = "";
    const undeclare = declareClipboard(async (text) => { copied = text; });
    let changed = false;
    const first = refusing();
    const m = await typing("A", only(() => [box(2, 0, changed ? "x" : "A"), box(3, 3, changed ? "y" : "B")]), first.patch);
    m.engine.command("home.bold");
    await rested();
    first.arm();
    if (between) {
      write(m, "shape:2", "PER A");
      confirm(m);
    }
    const long = "sette".repeat(60);
    cell(m, 3, long);
    write(m, "shape:3", "PER B");
    confirm(m);
    changed = true;
    m.saved();
    await rested();
    const all = between ? ["PER A", long, "PER B"] : [long, "PER B"];
    expect(m.refused).toHaveLength(all.length);
    for (const text of all) expect(m.notice().textContent).toContain(text.slice(0, 200));
    expect(copied).toBe(all.join("\n"));
    undeclare();
    m.engine.destroy();
  });

  it("troppo lungo per una volta sola: si ridice intero, e l'avviso dice perché", async () => {
    let copied = "";
    const undeclare = declareClipboard(async (text) => { copied = text; });
    const fits = await typing("国".repeat(20_000));
    confirm(fits);
    await rested();
    expect([fits.texts().length, fits.refused]).toEqual([1, []]);
    fits.engine.destroy();
    const text = "国".repeat(25_000);
    const m = await typing(text);
    confirm(m);
    await rested();
    expect([m.texts().length, m.refused.length, copied === text]).toEqual([0, 1, true]);
    expect(m.notice().textContent).toContain("troppo lungo");
    expect(objectAt(m.host, "shape:2")!.textContent).not.toContain("国");
    undeclare();
    m.engine.destroy();
  });
});

it("Ctrl+Z nella casella aperta arriva alla tastiera dell'app, che muove la pila del campo", async () => {
  const { field, engine } = await typing("Conti nuovi");
  const life = openLifetime();
  mountKeyboard(life, () => {});
  expect(pressFieldHistory(field)).toEqual({ steps: ["undo", "redo"], prevented: [true, true], reached: 2 });
  life.close();
  engine.destroy();
});
