// @vitest-environment happy-dom
//
// La misura di un disegno e l'editor dei disegni montato sopra la pagina.
import { describe, expect, it } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { openDrawingEditor } from "./drawing-editor";
import { blankDrawingSvg, drawingSize } from "./drawing-svg";

describe("la misura di un disegno", () => {
  it("legge larghezza e altezza in ogni unità, o la viewBox", () => {
    expect(drawingSize(blankDrawingSvg())).toEqual({ w: 340.5, h: 226.5 });
    expect(drawingSize('<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="80mm"/>')).toEqual({ w: 340.16, h: 226.77 });
    expect(drawingSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"/>')).toEqual({ w: 300, h: 150 });
    expect(drawingSize('<svg xmlns="http://www.w3.org/2000/svg" width="50%" height="10"/>')).toBeNull();
    expect(drawingSize("<html/>")).toBeNull();
    expect(drawingSize("non è xml")).toBeNull();
  });
});

describe("l'editor dei disegni nel documento", () => {
  it("si monta su una tavola nuova e si smonta senza residui, più volte", () => {
    for (let i = 0; i < 3; i++) {
      const host = document.createElement("div");
      document.body.append(host);
      const life = openLifetime();
      const editor = openDrawingEditor(host, blankDrawingSvg(), life);
      expect(editor.text()).toBe(blankDrawingSvg());
      expect(host.childElementCount).toBeGreaterThan(0);
      life.close();
      expect(host.childElementCount).toBe(0);
      host.remove();
    }
  });
});
