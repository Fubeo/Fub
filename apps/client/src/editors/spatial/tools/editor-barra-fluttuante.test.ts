// @vitest-environment happy-dom
// La barra fluttuante dentro l'editor del disegno (`editor/chrome/barra-fluttuante.ts`):
// sostituisce colonna e fila di sinistra, toglie «Esporta» dalla testata (sta nel menu ≡),
// lascia alla testata un solo punto di Tab, e solo il disegno da scrivania la chiede.
import { describe, expect, it } from "vitest";
import { SOURCE, banco, key, mount } from "./editor-test-support";

const header = (): HTMLElement => banco.host.querySelector<HTMLElement>('.draw-header[role="toolbar"]')!;
const shown = (selector: string): boolean => {
  const el = banco.host.querySelector<HTMLElement>(selector);
  return el !== null && el.closest("[hidden]") === null;
};
const stops = (): HTMLElement[] => [...header().querySelectorAll<HTMLElement>("button, input, select")].filter((control) => control.tabIndex === 0);

describe("la barra fluttuante del disegno", () => {
  it("sostituisce colonna e fila di sinistra; «Esporta» esce dal Tab, non solo dalla vista", async () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    expect(banco.host.querySelector<HTMLElement>(".draw-editor")!.dataset.fb).toBe("on");
    expect(shown(".draw-rail")).toBe(false);
    expect(shown(".pdk")).toBe(true);
    const esporta = header().querySelector<HTMLElement>('[aria-label="Esporta"]');
    expect(esporta === null || esporta.closest("[hidden]") !== null).toBe(true);
    // Un solo punto di Tab, la prima scheda; le frecce passano alle altre.
    expect(stops().map((control) => control.textContent)).toEqual(["Disegna"]);
    const first = stops()[0]!;
    first.focus();
    key("ArrowRight", {}, first);
    expect(document.activeElement).not.toBe(first);
    expect(header().contains(document.activeElement)).toBe(true);
    // La scheda aperta porta i suoi pulsanti nella testata: il giro si rinfresca appena dopo.
    await Promise.resolve();
    expect(stops()).toEqual([document.activeElement]);
    // Un giro di `syncControls` (lo stile, la storia) non rimette «Esporta» né un secondo punto.
    banco.editor.setReadOnly(true);
    banco.editor.setReadOnly(false);
    expect(esporta === null || esporta.closest("[hidden]") !== null).toBe(true);
    expect(stops()).toHaveLength(1);
  });

  it("chiuso l'editor, i preferiti a lato se ne vanno con lui", () => {
    mount(SOURCE, { barra: "fluttuante", onExport: () => {} });
    banco.owner.close();
    expect(banco.host.querySelector(".pdk")).toBeNull();
  });

  it("senza la richiesta resta la colonna", () => {
    mount(SOURCE, { onExport: () => {} });
    expect(shown(".draw-rail")).toBe(true);
    expect(banco.host.querySelector(".pdk")).toBeNull();
  });

  it("in una scheda resta la sua fila, anche se la barra è chiesta", () => {
    mount(SOURCE, { barra: "fluttuante", compact: true, onExport: () => {} });
    expect(banco.host.querySelector(".pdk")).toBeNull();
    expect(banco.host.querySelector<HTMLElement>(".draw-editor")!.dataset.fb).toBeUndefined();
  });
});
