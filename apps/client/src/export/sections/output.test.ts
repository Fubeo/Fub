// @vitest-environment happy-dom
// La sezione Uscita dello spazio «Esporta in PDF» (E37), nello spazio vero:
// le pagine da esportare si spengono mentre si scrivono e restano fuori dalla
// stampa; immagini, PDF accessibile e PDF/A finiscono nel profilo.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderedDocument } from "../../host/contract";
import { pageRangeOf } from "../page-range";
import { printBlocks } from "../paginate/measure";
import type { BlockSource, Scheduler } from "../paginate/slices";
import { openExportSpace, type ExportSpace } from "../space";

const NOW: Scheduler = {
  now: () => 0,
  soon(task) {
    queueMicrotask(task);
    return () => {};
  },
  idle(task) {
    queueMicrotask(task);
    return () => {};
  },
};

function fakeMeasure(page: HTMLElement): BlockSource {
  const blocks = printBlocks(page);
  return {
    count: blocks.length,
    measure(index) {
      const top = index * 230;
      return { box: { kind: "paragraph", id: `blocco:${index}`, lines: Array.from({ length: 10 }, () => 22) }, top, bottom: top + 220, exact: true };
    },
  };
}

// Abbastanza blocchi per più pagine.
const NOTE = { html: Array.from({ length: 16 }, (_, i) => `<p>Paragrafo ${i + 1}</p>`).join(""), parts: [] } as unknown as RenderedDocument;

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

let app: HTMLElement;
let space: ExportSpace;

beforeEach(async () => {
  app = document.createElement("div");
  app.id = "app";
  document.body.append(app);
  space = openExportSpace({ doc: "nota.md", title: "Nota", render: async () => NOTE, container: app, behind: [], scheduler: NOW, measure: fakeMeasure, waitMs: 10 });
  await settle();
  space.openSection("uscita");
  await settle();
});

afterEach(() => {
  space.close();
  app.remove();
  document.querySelectorAll(".print-host, .export-measure").forEach((node) => node.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => space.element.querySelector<T>(selector)!;
const summary = () => $('.export-section[data-section="uscita"] .export-section-summary').textContent;
const out = () => [...space.element.querySelectorAll<HTMLElement>(".export-slot")].filter((slot) => slot.classList.contains("is-out")).map((slot) => Number(slot.dataset["page"]));
const type = (value: string, event: "input" | "change") => {
  const input = $<HTMLInputElement>("#export-output-range");
  input.value = value;
  input.dispatchEvent(new Event(event));
};

describe("l'intervallo delle pagine", () => {
  it("legge le parti come il prototipo, e ignora quelle che non si leggono", () => {
    expect(pageRangeOf("")).toBeNull();
    expect(pageRangeOf("tutte")).toBeNull();
    expect([...pageRangeOf("1-3, 5")!]).toEqual([1, 2, 3, 5]);
    expect([...pageRangeOf("4 - 2,x,0")!]).toEqual([2, 3, 4]);
    expect(pageRangeOf("1-999999999", 50)!.size).toBe(50);
  });
});

describe("la sezione Uscita", () => {
  it("ha i controlli del prototipo, non più la frase «in arrivo»", () => {
    const body = $("#export-section-body-uscita");
    expect(body.querySelector("#export-output-range")).not.toBeNull();
    expect(body.querySelector("#export-output-images-piene")).not.toBeNull();
    expect(body.querySelector("#export-output-accessible")).not.toBeNull();
    expect(body.querySelector("#export-output-pdfa")).not.toBeNull();
    expect(body.textContent).toContain("Il testo resta testo");
  });

  it("le pagine fuori dall'intervallo si spengono mentre si scrive, senza ridisegnare il pannello", () => {
    const slots = space.element.querySelectorAll(".export-slot").length;
    expect(slots).toBeGreaterThan(2);
    const input = $<HTMLInputElement>("#export-output-range");
    type("1, 3", "input");
    expect(out()).toEqual(Array.from({ length: slots }, (_, i) => i).filter((i) => i !== 0 && i !== 2));
    expect($("#export-output-range")).toBe(input);
    type("", "input");
    expect(out()).toEqual([]);
    type("2", "change");
    expect(space.profile.uscita.pagine).toBe("2");
    expect(summary()).toBe("pp. 2");
  });

  it("«Stampa…» manda solo le pagine dell'intervallo", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    type("1-2", "change");
    await settle();
    await space.print();
    expect(print).toHaveBeenCalledOnce();
    expect(document.querySelectorAll(".print-host .print-sheet")).toHaveLength(2);
    window.dispatchEvent(new Event("afterprint"));
  });

  it("immagini, PDF accessibile e PDF/A finiscono nel profilo, e la testa dice il PDF/A", () => {
    $("#export-output-images-alleggerite").click();
    $("#export-output-accessible").click();
    $("#export-output-pdfa").click();
    expect(space.profile.uscita).toMatchObject({ immagini: "alleggerite", accessibile: false, pdfa: true });
    expect(summary()).toBe("Tutte le pagine · PDF/A");
    expect($("#export-output-pdfa").getAttribute("aria-checked")).toBe("true");
  });
});
