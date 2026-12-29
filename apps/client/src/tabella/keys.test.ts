import { describe, expect, it } from "vitest";
import { addRangesKey, documentIntent, editingIntent, fillKey, sheetIntent, structureKey, wholeKey, type KeyLike } from "./keys";

const press = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

describe("i tasti della Tabella", () => {
  it("nel foglio: frecce, bordi, Invio, Tab, carattere", () => {
    expect(sheetIntent(press("ArrowDown", { shiftKey: true }))).toEqual({ kind: "move", rows: 1, columns: 0, extend: true });
    expect(sheetIntent(press("End", { ctrlKey: true }))).toEqual({ kind: "edge", row: "last", column: "last", extend: false });
    expect(sheetIntent(press("Enter"))).toEqual({ kind: "enter", step: 1 });
    expect(sheetIntent(press("F2"))).toEqual({ kind: "edit" });
    expect(sheetIntent(press("ArrowLeft", { ctrlKey: true, shiftKey: true }))).toEqual({ kind: "jump", rows: 0, columns: -1, extend: true });
    expect(sheetIntent(press("Enter", { shiftKey: true }))).toEqual({ kind: "enter", step: -1 });
    expect(sheetIntent(press("Tab", { shiftKey: true }))).toEqual({ kind: "tab", step: -1 });
    expect(sheetIntent(press("é"))).toEqual({ kind: "type", text: "é" });
    expect(sheetIntent(press("F10", { shiftKey: true }))).toEqual({ kind: "menu" });
    expect(sheetIntent(press("b", { metaKey: true }))).toEqual({ kind: "format", which: "bold" });
  });

  it("nel foglio lascia passare gli appunti e i tasti che non sono suoi", () => {
    expect(sheetIntent(press("c", { ctrlKey: true }))).toBeNull();
    expect(sheetIntent(press("v", { ctrlKey: true }))).toBeNull();
    expect(sheetIntent(press("F10"))).toBeNull();
    expect(sheetIntent(press("x", { altKey: true }))).toBeNull();
  });

  it("riga, colonna e tabella intere, riempire, righe e colonne, più intervalli", () => {
    expect(sheetIntent(press(" ", { shiftKey: true }))).toEqual({ kind: "whole", which: "row" });
    expect(sheetIntent(press(" ", { ctrlKey: true }))).toEqual({ kind: "whole", which: "column" });
    expect(sheetIntent(press(" ", { metaKey: true, shiftKey: true }))).toEqual({ kind: "whole", which: "table" });
    expect(sheetIntent(press(" "))).toEqual({ kind: "type", text: " " });
    expect(sheetIntent(press("d", { ctrlKey: true }))).toEqual({ kind: "fill", direction: "down" });
    expect(sheetIntent(press("r", { metaKey: true }))).toEqual({ kind: "fill", direction: "right" });
    // Il tasto fisico vince sulla lettera, come in Excel.
    expect(fillKey(press("ж", { ctrlKey: true, code: "KeyD" }))).toBe("down");
    expect(fillKey(press("d", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(sheetIntent(press("+", { ctrlKey: true, code: "BracketRight" }))).toEqual({ kind: "structure", change: "insert" });
    expect(structureKey(press("=", { ctrlKey: true, shiftKey: true, code: "Equal" }))).toBe("insert");
    expect(structureKey(press("", { ctrlKey: true, code: "NumpadSubtract" }))).toBe("delete");
    expect(sheetIntent(press("-", { ctrlKey: true }))).toEqual({ kind: "structure", change: "delete" });
    // Ctrl+Maiusc+«-» non toglie niente: nei fogli è togliere i bordi.
    expect(structureKey(press("_", { ctrlKey: true, shiftKey: true, code: "Minus" }))).toBeNull();
    expect(sheetIntent(press("F8", { shiftKey: true }))).toEqual({ kind: "add-ranges" });
    expect(wholeKey(press(" ", { altKey: true, shiftKey: true }))).toBeNull();
    expect(addRangesKey(press("F8"))).toBe(false);
  });

  it("nella cella aperta Mod+Maiusc+X fa il barrato, come sulle celle scelte", () => {
    const strike = { kind: "format", which: "strike" };
    expect(editingIntent(press("X", { ctrlKey: true, shiftKey: true }), "edit")).toEqual(strike);
    expect(editingIntent(press("x", { metaKey: true, shiftKey: true }), "replace")).toEqual(strike);
    // Mod+X da solo resta il taglio del campo.
    expect(editingIntent(press("x", { ctrlKey: true }), "edit")).toBeNull();
  });

  it("nella cella aperta le frecce laterali confermano soltanto dopo un carattere", () => {
    expect(editingIntent(press("ArrowLeft"), "replace")).toEqual({ kind: "commit", rows: 0, columns: -1 });
    expect(editingIntent(press("ArrowLeft"), "edit")).toBeNull();
    expect(editingIntent(press("Tab"), "edit")).toEqual({ kind: "commit-tab", step: 1 });
    expect(editingIntent(press("Escape"), "edit")).toEqual({ kind: "cancel" });
  });

  it("nella cella aperta un tasto con Ctrl, Cmd o Alt resta del campo o del sistema, tranne Invio", () => {
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Tab", "Escape"]) {
        expect(editingIntent(press(key, mods), "replace"), `${key} ${JSON.stringify(mods)}`).toBeNull();
      }
      expect(editingIntent(press("Enter", mods), "replace")).toEqual({ kind: "commit", rows: 1, columns: 0 });
    }
    expect(editingIntent(press("b", { ctrlKey: true, altKey: true }), "edit")).toBeNull();
    expect(editingIntent(press("i", { ctrlKey: true, altKey: true }), "edit")).toBeNull();
    expect(editingIntent(press("i", { ctrlKey: true }), "edit")).toEqual({ kind: "format", which: "italic" });
  });

  it("nel documento: Tab fra le celle, Maiusc+freccia oltre il testo sceglie celle", () => {
    const inside = { start: false, end: false };
    expect(documentIntent(press("Tab"), inside)).toEqual({ kind: "tab", step: 1 });
    expect(documentIntent(press("ArrowRight", { shiftKey: true }), inside)).toBeNull();
    expect(documentIntent(press("ArrowRight", { shiftKey: true }), { start: false, end: true }))
      .toEqual({ kind: "move", rows: 0, columns: 1, extend: true });
    expect(documentIntent(press("ArrowUp", { shiftKey: true }), { start: true, end: false }))
      .toEqual({ kind: "move", rows: -1, columns: 0, extend: true });
    expect(documentIntent(press("ArrowDown"), { start: true, end: true })).toBeNull();
  });

  it("nel documento: i gesti del foglio che il testo non usa valgono sempre, gli altri con celle scelte", () => {
    const edge = { start: true, end: true };
    const cells = { cells: true, adding: false };
    expect(documentIntent(press(" ", { ctrlKey: true }), edge)).toEqual({ kind: "whole", which: "column" });
    expect(documentIntent(press(" ", { ctrlKey: true, shiftKey: true }), edge)).toEqual({ kind: "whole", which: "table" });
    expect(documentIntent(press("F8", { shiftKey: true }), edge)).toEqual({ kind: "add-ranges" });
    // Nel testo Maiusc+Spazio scrive, Invio va a capo, Ctrl+R allinea.
    expect(documentIntent(press(" ", { shiftKey: true }), edge)).toBeNull();
    expect(documentIntent(press("Enter"), edge)).toBeNull();
    expect(documentIntent(press("r", { ctrlKey: true, code: "KeyR" }), edge)).toBeNull();
    expect(documentIntent(press("+", { ctrlKey: true, shiftKey: true, code: "Equal" }), edge)).toBeNull();
    expect(documentIntent(press(" ", { shiftKey: true }), edge, cells)).toEqual({ kind: "whole", which: "row" });
    expect(documentIntent(press("Enter", { shiftKey: true }), edge, cells)).toEqual({ kind: "enter", step: -1 });
    expect(documentIntent(press("d", { ctrlKey: true, code: "KeyD" }), edge, cells)).toEqual({ kind: "fill", direction: "down" });
    expect(documentIntent(press("-", { ctrlKey: true, code: "Minus" }), edge, cells)).toEqual({ kind: "structure", change: "delete" });
    // Ctrl con una freccia resta del testo.
    expect(documentIntent(press("ArrowDown", { ctrlKey: true }), edge, cells)).toBeNull();
    expect(documentIntent(press("ArrowRight"), edge, { cells: true, adding: true })).toEqual({ kind: "move", rows: 0, columns: 1, extend: false });
    expect(documentIntent(press("ArrowRight"), edge, cells)).toBeNull();
  });

  it("i gesti nuovi: Alt con le frecce, Alt+=, Ctrl+;", () => {
    expect(sheetIntent(press("ArrowDown", { altKey: true }))).toEqual({ kind: "shift-lines", axis: "rows", by: 1 });
    expect(sheetIntent(press("ArrowLeft", { altKey: true }))).toEqual({ kind: "shift-lines", axis: "columns", by: -1 });
    // Con Maiusc o Ctrl in più non si spostano righe: restano le frecce.
    expect(sheetIntent(press("ArrowDown", { altKey: true, shiftKey: true }))?.kind).not.toBe("shift-lines");
    expect(sheetIntent(press("ArrowDown", { altKey: true, ctrlKey: true }))?.kind).not.toBe("shift-lines");
    // Conta il carattere: sulla tastiera inglese «=» senza Maiusc, su quella
    // italiana Maiusc+0, su macOS Opzione lo cambia in «≠».
    expect(sheetIntent(press("=", { altKey: true, code: "Equal" }))).toEqual({ kind: "sum" });
    expect(sheetIntent(press("=", { altKey: true, shiftKey: true, code: "Digit0" }))).toEqual({ kind: "sum" });
    expect(sheetIntent(press("≠", { altKey: true, code: "Equal" }))).toEqual({ kind: "sum" });
    // Sulla tastiera italiana il tasto «Equal» scrive «ì»: Alt+ì non somma.
    expect(sheetIntent(press("ì", { altKey: true, code: "Equal" }))?.kind).not.toBe("sum");
    expect(sheetIntent(press(";", { ctrlKey: true }))).toEqual({ kind: "today" });
    // Su una tastiera italiana «;» è Maiusc+«,».
    expect(sheetIntent(press(";", { ctrlKey: true, shiftKey: true, code: "Comma" }))).toEqual({ kind: "today" });
    expect(sheetIntent(press(";", { metaKey: true }))).toEqual({ kind: "today" });
  });

  it("nella cella aperta Ctrl+; scrive la data, Alt+Invio conferma come Invio", () => {
    expect(editingIntent(press(";", { ctrlKey: true }), "edit")).toEqual({ kind: "today" });
    expect(editingIntent(press("Enter", { altKey: true }), "edit")).toEqual({ kind: "commit", rows: 1, columns: 0 });
  });

  it("nella cella aperta Alt con le frecce resta del campo: non conferma e non esce", () => {
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
      expect(editingIntent(press(key, { altKey: true }), "edit")).toBeNull();
      expect(editingIntent(press(key, { altKey: true }), "replace")).toBeNull();
    }
    expect(editingIntent(press("ArrowDown"), "edit")).toEqual({ kind: "commit", rows: 1, columns: 0 });
  });

  it("nel documento Ctrl+; vale sempre, Alt con le frecce solo con celle scelte, Alt+= mai", () => {
    const edge = { start: true, end: true };
    const cells = { cells: true, adding: false };
    expect(documentIntent(press(";", { ctrlKey: true }), edge)).toEqual({ kind: "today" });
    expect(documentIntent(press("ArrowDown", { altKey: true }), edge)).toBeNull();
    expect(documentIntent(press("ArrowDown", { altKey: true }), edge, cells)).toEqual({ kind: "shift-lines", axis: "rows", by: 1 });
    expect(documentIntent(press("=", { altKey: true }), edge, cells)).toBeNull();
  });

  it("nel foglio gli accordi con Alt che non sono della Tabella restano nulli", () => {
    expect(sheetIntent(press("Backspace", { altKey: true }))).toBeNull();
    expect(sheetIntent(press("Delete", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(sheetIntent(press("Tab", { altKey: true }))).toBeNull();
    expect(sheetIntent(press("ArrowDown", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("Maiusc+Tab con tasto Unidentified e codice Tab torna indietro in tutti i modi", () => {
    const back = press("Unidentified", { shiftKey: true, code: "Tab" });
    expect(sheetIntent(back)).toEqual({ kind: "tab", step: -1 });
    expect(editingIntent(back, "edit")).toEqual({ kind: "commit-tab", step: -1 });
    expect(documentIntent(back, { start: false, end: false })).toEqual({ kind: "tab", step: -1 });
  });
});
