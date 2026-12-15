// @vitest-environment happy-dom
// Prove di editor per il riempimento Vuoto, Tinta, Pieno (Piano 8 T23):
// fila opzioni (.segm), contagocce sincronizzato, inserimento da tastiera
// (SVG vs PDF), persistenza al cambio strumento, motore non pronto e casi limite.
import { describe, expect, it, vi } from "vitest";
import type { MotoreDelDisegno } from "../motore/gesti";
import { elementChildren, type ContainerNode } from "../scene/model";
import { doc } from "../scene/test-support";
import { destination, NewIds } from "./edit";
import type { DrawSheet } from "./editor";
import type { EditorContext } from "./editor/context";
import { installGestureBegin } from "./editor/gesture-begin";
import { banco, drag, key, mount, SOURCE } from "./editor-test-support";
import { LAYER, open } from "./test-support";

function fillSegmButton(value: "vuoto" | "tinta" | "pieno"): HTMLButtonElement {
  return banco.host.querySelector<HTMLButtonElement>(`.draw-opzioni .segm[aria-label="Riempimento"] button[data-v="${value}"]`)!;
}

function pdfSheet(): DrawSheet {
  return {
    page: () => ({ x: 0, y: 0, width: 200, height: 200 }),
    scope: (model) => elementChildren(model.root).filter((child): child is ContainerNode => child.kind === "container"),
    destination: (_model, index, ids) => destination(index, ids),
    extra: () => [],
    turn: () => {},
    label: () => "Pagina 1",
    background: document.createElement("div"),
    controls: null,
  };
}

describe("riempimento Vuoto, Tinta, Pieno nell'editor (Piano 8 T23)", () => {
  it("disegna rettangoli con Tinta di serie (0.14), Pieno senza fill-opacity e Vuoto con fill=\"none\" dal .segm", () => {
    mount(SOURCE, { workspace: "simple" });
    banco.editor.setTool("rect");
    banco.editor.setColor("#0072b2");

    // Di serie senza toccare niente: Tinta selezionata nel .segm -> fill-opacity="0.14".
    expect(fillSegmButton("tinta").getAttribute("aria-checked")).toBe("true");
    drag([[10, 10], [50, 40]]);
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="10" y="10" width="40" height="30" fill="#0072b2" fill-opacity="0\.14" stroke="#0072b2" stroke-width="4"\/>/,
    );

    // Pieno dal .segm -> fill col colore e nessun fill-opacity.
    fillSegmButton("pieno").click();
    expect(fillSegmButton("pieno").getAttribute("aria-checked")).toBe("true");
    drag([[60, 10], [100, 40]]);
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="60" y="10" width="40" height="30" fill="#0072b2" stroke="#0072b2" stroke-width="4"\/>/,
    );

    // Vuoto dal .segm -> fill="none" e nessun fill-opacity.
    fillSegmButton("vuoto").click();
    expect(fillSegmButton("vuoto").getAttribute("aria-checked")).toBe("true");
    drag([[110, 10], [150, 40]]);
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="110" y="10" width="40" height="30" fill="none" stroke="#0072b2" stroke-width="4"\/>/,
    );
  });

  it("il contagocce chiama syncShapeFill e aggiorna la pastiglia del .segm su Vuoto e Pieno", () => {
    const source = doc(
      `${LAYER}<rect id="vuoto" x="10" y="10" width="40" height="40" fill="none" stroke="#114488" stroke-width="4"/>`
        + `<rect id="pieno" x="80" y="10" width="40" height="40" fill="#dd4422" stroke="#114488" stroke-width="4"/></g>`,
    );

    // 1. Verifica diretta su gesture-begin: syncShapeFill è chiamato subito dopo il contagocce.
    const opened = open(source);
    const syncShapeFill = vi.fn();
    const fakeCtx = {
      has: () => true,
      style: () => ({ color: "#000000", width: 4 }),
      overlay: {},
      editable: () => true,
      newIds: () => new NewIds(() => false),
      cancelGesture: vi.fn(),
      target: () => null,
      folio: undefined,
      rulerStart: () => null,
      motoreTool: null,
      tool: "eyedropper",
      engine: opened.engine,
      downAt: [10, 20],
      camera: { scale: 1, angle: 0, tx: 0, ty: 0 },
      currentIndex: () => opened.index,
      selection: [],
      selectedUnits: () => [],
      setColor: vi.fn(),
      setWidth: vi.fn(),
      announce: vi.fn(),
      shapeFill: "tinta",
      syncShapeFill,
    } as unknown as EditorContext;
    installGestureBegin(fakeCtx);

    fakeCtx.begin({ id: 1, pointerType: "mouse", pressure: false, timeStamp: 10, continued: false, role: "ink" });
    expect(fakeCtx.shapeFill).toBe("vuoto");
    expect(syncShapeFill).toHaveBeenCalledTimes(1);

    fakeCtx.downAt = [95, 25];
    fakeCtx.begin({ id: 2, pointerType: "mouse", pressure: false, timeStamp: 20, continued: false, role: "ink" });
    expect(fakeCtx.shapeFill).toBe("pieno");
    expect(syncShapeFill).toHaveBeenCalledTimes(2);

    // 2. Verifica nell'editor montato: dopo il contagocce la pastiglia del .segm mostra Vuoto e poi Pieno.
    mount(source, { workspace: "simple" });
    banco.editor.setTool("rect");
    expect(fillSegmButton("tinta").getAttribute("aria-checked")).toBe("true");

    banco.editor.setTool("eyedropper");
    drag([[10, 20], [10, 20]]);
    expect(banco.editor.shapeFill).toBe("vuoto");
    banco.editor.setTool("rect");
    expect(fillSegmButton("vuoto").getAttribute("aria-checked")).toBe("true");

    banco.editor.setTool("eyedropper");
    drag([[95, 25], [95, 25]]);
    expect(banco.editor.shapeFill).toBe("pieno");
    banco.editor.setTool("rect");
    expect(fillSegmButton("pieno").getAttribute("aria-checked")).toBe("true");
  });

  it("da tastiera (Spazio, frecce, Spazio) le forme di un disegno SVG nascono con Vuoto/Tinta/Pieno, mentre con Invio sui PDF restano vuote e la copertura resta piena", () => {
    // 1. Disegno SVG da tastiera (Spazio + Frecce + Spazio).
    mount(SOURCE, { workspace: "simple" });
    banco.editor.setTool("rect");
    banco.editor.setColor("#0072b2");
    key(" ");
    key("ArrowRight", { shiftKey: true });
    key("ArrowDown", { shiftKey: true });
    key(" ");
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="0" y="0" width="50" height="50" fill="#0072b2" fill-opacity="0\.14" stroke="#0072b2" stroke-width="4"\/>/,
    );

    fillSegmButton("pieno").click();
    key("ArrowRight", { shiftKey: true });
    key(" ");
    key("ArrowRight", { shiftKey: true });
    key("ArrowDown", { shiftKey: true });
    key(" ");
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="100" y="50" width="50" height="50" fill="#0072b2" stroke="#0072b2" stroke-width="4"\/>/,
    );

    fillSegmButton("vuoto").click();
    key("ArrowDown", { shiftKey: true });
    key("ArrowDown", { shiftKey: true });
    key(" ");
    key("ArrowRight", { shiftKey: true });
    key("ArrowDown", { shiftKey: true });
    key(" ");
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="150" y="200" width="50" height="50" fill="none" stroke="#0072b2" stroke-width="4"\/>/,
    );

    // 2. Annotazioni PDF (`folio !== undefined`): Invio aggiunge forme vuote e copertura opaca.
    banco.editor.dispose();
    mount(doc(`${LAYER}</g>`), { profile: "pdf", sheet: pdfSheet(), workspace: "full" });
    banco.editor.setTool("rect");
    banco.editor.setShapeFill("pieno");
    key("Enter");
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="[^"]+" y="[^"]+" width="96" height="48" fill="none" stroke="#000000" stroke-width="4"\/>/,
    );
    expect(banco.editor.engine.text).not.toContain("fill-opacity");

    banco.editor.select([]);
    banco.editor.setTool("cover");
    key("Enter");
    expect(banco.editor.engine.text).toMatch(
      /<rect id="o[a-z0-9]{8}" x="[^"]+" y="[^"]+" width="96" height="48" fill="#000000"\/>/,
    );
  });

  it("casi limite: scelta conservata al cambio strumento, motore non pronto (client uguale) e oggetti esistenti con fill-opacity invariati", () => {
    const inkscapeDoc = doc(
      `${LAYER}<rect id="ink1" x="10" y="10" width="30" height="30" fill="#aa3300" fill-opacity="0.42" stroke="#000000" stroke-width="2"/></g>`,
    );
    const notReadyEngine: MotoreDelDisegno = {
      adesso: () => null,
      pronta: async () => null,
      assente: () => ({ kind: "assente", perche: "spento" }),
      riapri: () => {},
      perdite: () => null,
      trovate: () => {},
      quandoCambia: () => () => {},
    };

    mount(inkscapeDoc, { workspace: "simple", motore: notReadyEngine });
    banco.editor.setTool("rect");
    banco.editor.setColor("#0072b2");
    fillSegmButton("pieno").click();

    // Cambiare strumento verso uno senza riempimento e poi a ellisse conserva la scelta "pieno".
    banco.editor.setTool("pen");
    banco.editor.setTool("line");
    banco.editor.setTool("ellipse");
    expect(banco.editor.shapeFill).toBe("pieno");
    expect(fillSegmButton("pieno").getAttribute("aria-checked")).toBe("true");

    // Col motore non pronto la strada del client scrive lo stesso stile scelto.
    drag([[60, 10], [100, 30]]);
    expect(banco.editor.engine.text).toMatch(
      /<ellipse id="o[a-z0-9]{8}" cx="80" cy="20" rx="20" ry="10" fill="#0072b2" stroke="#0072b2" stroke-width="4"\/>/,
    );

    // Con Tinta la strada del client scrive fill-opacity="0.14".
    fillSegmButton("tinta").click();
    drag([[60, 40], [100, 60]]);
    expect(banco.editor.engine.text).toMatch(
      /<ellipse id="o[a-z0-9]{8}" cx="80" cy="50" rx="20" ry="10" fill="#0072b2" fill-opacity="0\.14" stroke="#0072b2" stroke-width="4"\/>/,
    );

    // Una forma sotto la soglia minima non nasce.
    const countBefore = banco.changes.length;
    drag([[120, 10], [121, 11]]);
    expect(banco.changes).toHaveLength(countBefore);

    // L'oggetto già presente (da Inkscape) con il proprio fill-opacity non è cambiato.
    expect(banco.editor.engine.text).toContain(
      '<rect id="ink1" x="10" y="10" width="30" height="30" fill="#aa3300" fill-opacity="0.42" stroke="#000000" stroke-width="2"/>',
    );
  });
});
