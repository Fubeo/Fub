// @vitest-environment happy-dom
// La casella del nome (IMP-4807): mostra la cella attiva, ci si scrive un
// riferimento e Invio ci porta con `edit.goTo`, la regola di Ctrl+G; Esc
// torna alla griglia; un riferimento sconosciuto si dice senza perdere il
// fuoco.
import { afterEach, describe, expect, it } from "vitest";
import type { GridCommandOutcome } from "../../host/contract";
import type { GridHost } from "./engine";
import xlsx from "../../__fixtures__/xlsx-grid.json";
import { settle, workbookHost, workbookMounted } from "./test-support";
import { goToReference } from "./go-to";
import { mountGridDialogs, type GridDialogs } from "./dialogs/host";

afterEach(() => {
  document.body.replaceChildren();
});

/// I riferimenti che il provider finto rifiuta col codice di `rifiuti.rs`.
const CODED: Readonly<Record<string, string>> = {
  "Nessuno!A1": "grid.reference.unknown_sheet",
  Inesistente: "grid.reference.unknown_name",
  XFE1: "grid.reference.out_of_bounds",
};

/// Un provider finto che conosce le celle e gli intervalli in A1 e il nome
/// «Totale»; quelli di `CODED` li rifiuta col codice, il resto come
/// GridCraft («Reference isn't valid.»).
function goToHost() {
  const plain = workbookHost();
  const asked: string[] = [];
  const grid = {
    ...plain,
    host: {
      ...plain.host,
      gridBytesCommand: async (...args: Parameters<GridHost["gridBytesCommand"]>) => {
        const [, , request] = args;
        if (request.command.id !== "edit.goTo") return plain.host.gridBytesCommand(...args);
        const { reference } = JSON.parse(request.command.params) as { reference: string };
        asked.push(reference);
        const coded = CODED[reference];
        if (coded) throw { kind: "bad_args", message: coded };
        const range = reference === "Totale" ? "C4" : /^[A-Z]+\d+(:[A-Z]+\d+)?$/.test(reference) ? reference : null;
        if (!range) throw { kind: "bad_args", message: "Reference isn't valid." };
        return {
          commit: { revision: request.revision, edit: { from: 0, to: 0, deleted: "", inserted: "" }, invalidation: { kind: "cells", cells: [] } },
          sheets: structuredClone(xlsx.session.sheets),
          hidden: structuredClone(xlsx.session.hidden),
          selection: { sheet: request.command.sheet, selection: range, active: range.split(":")[0]! },
          result: null,
          dialog: null,
          commands: structuredClone(xlsx.session.commands),
          book: structuredClone(xlsx.session.book),
        } as GridCommandOutcome;
      },
    },
  };
  return { grid, asked };
}

const key = (target: HTMLElement, name: string) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));

describe("la casella del nome", () => {
  it("è un campo con la sua etichetta, e mostra la cella attiva", async () => {
    const { engine, host, go } = await workbookMounted(goToHost().grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    expect(box.tagName).toBe("INPUT");
    expect(box.getAttribute("aria-hidden")).toBeNull();
    expect(box.getAttribute("aria-label")).toBe("Casella del nome");
    expect(box.value).toBe("A1");
    go(2, 1);
    expect(box.value).toBe("B3");
    engine.destroy();
  });

  it("Invio porta alla cella o all'intervallo scritto e rende il fuoco alla griglia", async () => {
    const { grid, asked } = goToHost();
    const { engine, host, viewport } = await workbookMounted(grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    box.value = " =B2:C5 ";
    key(box, "Enter");
    await settle();
    expect(asked).toEqual(["B2:C5"]);
    expect(engine.selectionRefs().range).toBe("B2:C5");
    expect(document.activeElement).toBe(viewport);
    expect(box.value).toBe("B2");

    box.focus();
    box.value = "Totale";
    key(box, "Enter");
    await settle();
    expect(box.value).toBe("C4");
    engine.destroy();
  });

  it("un riferimento sconosciuto si dice sotto la casella, e il fuoco resta lì", async () => {
    const { grid, asked } = goToHost();
    const { engine, host } = await workbookMounted(grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    const error = host.querySelector<HTMLElement>(".grid-cell-name-error")!;
    expect(box.getAttribute("aria-describedby")).toBe(error.id);
    box.focus();
    box.value = "Nessuno";
    key(box, "Enter");
    await settle();
    expect(asked).toEqual(["Nessuno"]);
    expect(document.activeElement).toBe(box);
    expect(error.hidden).toBe(false);
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toBe("«Nessuno» non è una cella, un intervallo o un nome di questa cartella. Scrivi per esempio B12 o B2:C5.");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.value).toBe("Nessuno");
    expect(engine.selectionRefs().range).toBe("A1");
    // Scrivendo di nuovo il rimprovero se ne va.
    box.value = "B1";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    expect(error.hidden).toBe(true);
    expect(box.getAttribute("aria-invalid")).toBeNull();
    engine.destroy();
  });

  it("Esc rimette il nome e torna alla griglia senza chiedere niente", async () => {
    const { grid, asked } = goToHost();
    const { engine, host, viewport } = await workbookMounted(grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    box.value = "Z99";
    key(box, "Escape");
    await settle();
    expect(asked).toEqual([]);
    expect(box.value).toBe("A1");
    expect(document.activeElement).toBe(viewport);
    expect(engine.selectionRefs().range).toBe("A1");
    engine.destroy();
  });

  it("mentre ci si scrive la griglia non riscrive il testo; lasciandola torna il nome", async () => {
    const { engine, host, go } = await workbookMounted(goToHost().grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    go(2, 1);
    expect(box.value).toBe("B3");
    box.focus();
    box.value = "D";
    // La selezione cambia da sé (qui «Seleziona tutto», che porta ad A1).
    engine.selectAll();
    await settle();
    expect(box.value).toBe("D");
    box.blur();
    expect(box.value).toBe("A1");
    engine.destroy();
  });

  it("ciò che si scrive mentre «Vai a» viaggia resta, col fuoco", async () => {
    const { grid } = goToHost();
    const { engine, host } = await workbookMounted(grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    for (const reference of ["C5", "ZZZ"]) {
      box.focus();
      box.value = reference;
      key(box, "Enter");
      box.value = "D";
      box.dispatchEvent(new InputEvent("input", { bubbles: true }));
      box.setSelectionRange(1, 1);
      await settle();
      expect(document.activeElement).toBe(box);
      expect([box.value, box.selectionStart]).toEqual(["D", 1]);
      expect(host.querySelector<HTMLElement>(".grid-cell-name-error")!.hidden).toBe(true);
      box.blur();
    }
    engine.destroy();
  });

  it("dice perché il riferimento non porta a una cella: il foglio, il nome, fuori dal foglio", async () => {
    const { engine, host } = await workbookMounted(goToHost().grid);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    const error = host.querySelector<HTMLElement>(".grid-cell-name-error")!;
    const said = async (reference: string): Promise<string> => {
      box.focus();
      box.value = reference;
      key(box, "Enter");
      await settle();
      return error.textContent ?? "";
    };
    expect(await said("Nessuno!A1")).toBe("In questa cartella non c'è un foglio «Nessuno». Controlla il nome scritto prima del «!».");
    expect(await said("Inesistente")).toMatch(/^In questa cartella non c'è un nome definito né una tabella «Inesistente»/);
    expect(await said("XFE1")).toMatch(/^«XFE1» è fuori dal foglio/);
    engine.destroy();
  });

  it("senza un comando da dare lo dice, non dà la colpa al riferimento", async () => {
    const { engine, host } = await workbookMounted(goToHost().grid);
    engine.setReadOnly(true);
    engine.setCommandEffects(() => "cambia", ["goTo"]);
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    box.value = "B2";
    key(box, "Enter");
    await settle();
    expect(host.querySelector(".grid-cell-name-error")!.textContent).toMatch(/^Adesso non si può andare/);
    expect(document.activeElement).toBe(box);
    engine.destroy();
  });
});

describe("la finestra di «Vai a» (Ctrl+G)", () => {
  /// Scrive `reference` nella finestra, preme OK e rende ciò che la finestra
  /// dice, e ciò che dice la casella del nome per lo stesso testo.
  async function both(reference: string): Promise<{ dialog: string; box: string }> {
    // Le finestre come le monta la shell (`editors/core/bootstrap.ts`).
    let dialogs: GridDialogs | null = null;
    const { engine, host } = await workbookMounted(goToHost().grid, "", undefined, {
      onDialog: (asked) => void dialogs?.open(asked),
    });
    dialogs = mountGridDialogs(engine);
    expect(engine.openDialog("goTo")).toBe(true);
    await settle();
    const dialog = document.querySelector<HTMLElement>(".grid-dialog")!;
    const input = dialog.querySelector<HTMLInputElement>('input[data-key="reference"]')!;
    input.value = reference;
    input.dispatchEvent(new Event("input"));
    document.querySelector<HTMLButtonElement>('[data-action="ok"]')!.click();
    await settle();
    const error = dialog.querySelector<HTMLElement>(".grid-dialog-error")!;
    expect(error.hidden).toBe(false);
    const said = error.textContent ?? "";
    document.querySelector<HTMLButtonElement>('[data-action="cancel"]')!.click();
    await settle();
    const box = host.querySelector<HTMLInputElement>(".grid-cell-name")!;
    box.focus();
    box.value = reference;
    key(box, "Enter");
    await settle();
    const boxSaid = host.querySelector(".grid-cell-name-error")!.textContent ?? "";
    dialogs.destroy();
    engine.destroy();
    return { dialog: said, box: boxSaid };
  }

  it("non dice mai la frase inglese del motore: dice quella della casella del nome", async () => {
    const { dialog, box } = await both("Nessuno");
    expect(dialog).not.toMatch(/Reference isn't valid/);
    expect(dialog).toBe("«Nessuno» non è una cella, un intervallo o un nome di questa cartella. Scrivi per esempio B12 o B2:C5.");
    expect(dialog).toBe(box);
  });

  it("col codice del provider dice lo stesso perché della casella del nome", async () => {
    const { dialog, box } = await both("Nessuno!A1");
    expect(dialog).toBe("In questa cartella non c'è un foglio «Nessuno». Controlla il nome scritto prima del «!».");
    expect(dialog).toBe(box);
  });
});

describe("Trova senza risultati", () => {
  it("dice nella finestra che cosa non ha trovato, in italiano, e non lascia l'elenco di prima", async () => {
    const grid = workbookHost();
    let dialogs: GridDialogs | null = null;
    const { engine } = await workbookMounted(grid, "", undefined, { onDialog: (asked) => void dialogs?.open(asked) });
    dialogs = mountGridDialogs(engine);
    expect(engine.openDialog("find")).toBe(true);
    await settle();
    const dialog = document.querySelector<HTMLElement>(".grid-dialog")!;
    const what = dialog.querySelector<HTMLInputElement>('input[data-key="what"]')!;
    what.value = "zzz";
    what.dispatchEvent(new Event("input"));
    grid.failCommand({ kind: "bad_args", message: "grid.find.nothing_found" });
    document.querySelector<HTMLButtonElement>('[data-action="next"]')!.click();
    await settle();
    const error = dialog.querySelector<HTMLElement>(".grid-dialog-error")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe("Nessuna cella contiene «zzz». Controlla le opzioni: maiuscole, cella intera, in foglio o in cartella.");
    grid.failCommand(null);
    dialogs.destroy();
    engine.destroy();
  });
});

describe("la regola di «Vai a»", () => {
  it("toglie gli spazi e l'uguale davanti; niente scritto, niente da chiedere", () => {
    expect(goToReference(" =B12 ")).toBe("B12");
    expect(goToReference("Foglio2!A1:C3")).toBe("Foglio2!A1:C3");
    expect(goToReference(" = ")).toBeNull();
    expect(goToReference("")).toBeNull();
  });
});
