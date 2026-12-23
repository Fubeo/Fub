// @vitest-environment happy-dom
// La scelta di un oggetto senza id, che si chiama per percorso, quando il testo
// del disegno cambia senza un gesto nuovo: Annulla, Ripeti, un salto nella
// cronologia, il sorgente, un altro riquadro. Resta sullo stesso oggetto, o si
// svuota: mai su chi ne prende il posto. Editor, motore di scena e cronologia
// sono quelli veri.
import { describe, expect, it, vi } from "vitest";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import type { EditorContext } from "./editor/context";
import { key, mount } from "./editor-test-support";
import { LAYER } from "./test-support";

/// Il contesto dell'editor montato, per il salto che il pannello fa con un clic.
const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("./editor/operations", async (real) => {
  const vero = await real<typeof import("./editor/operations")>();
  return { ...vero, installOperations: (ctx: EditorContext) => {
    vero.installOperations(ctx);
    preso.ctx = ctx;
  } };
});
const contesto = (): EditorContext => preso.ctx as EditorContext;
const allInizio = (): void => {
  const ctx = contesto();
  ctx.goToPoint(ctx.history.start, null);
};

const rect = (fill: string, x: number, id = ""): string => `<rect ${id === "" ? "" : `id="${id}" `}x="${x}" y="60" width="20" height="20" fill="${fill}"/>`;
const NERO = rect("#000000", 0, "oa1a1a1a1");
const ARANCIO = rect("#e69f00", 60);
const BLU = rect("#0072b2", 120);
const VERDE = rect("#009e73", 180);
const con = (...objects: string[]): string => doc(`<title>Prova</title>${LAYER}${objects.join("")}</g>`);
const apri = (...objects: string[]): SceneEngine => SceneEngine.open(con(...objects));

const colori = (editor: { readonly engine: SceneEngine }): string[] => [...editor.engine.text.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((each) => each[1]!);
const annulla = () => key("z", { ctrlKey: true });
const ripeti = () => key("z", { ctrlKey: true, shiftKey: true });
const canc = () => key("Delete");

describe("Annulla e Ripeti", () => {
  it("se il passo tocca un oggetto con un id, la scelta va su di lui come sempre", () => {
    const editor = mount(con(NERO, ARANCIO, BLU));
    editor.select(["oa1a1a1a1"]);
    canc();
    editor.select(["@1.1"]);
    annulla();
    expect(editor.selection).toEqual(["oa1a1a1a1"]);
  });

  it("l'annulla rimette un oggetto senza id prima di lui: Canc toglie quello scelto", () => {
    const editor = mount(con(ARANCIO, BLU, VERDE));
    editor.select(["@1.0"]);
    canc();
    expect(colori(editor)).toEqual(["#0072b2", "#009e73"]);
    editor.select(["@1.0"]);
    annulla();
    expect(editor.selection).toEqual(["@1.1"]);
    canc();
    expect(colori(editor)).toEqual(["#e69f00", "#009e73"]);
  });

  it("il ripeti toglie un oggetto senza id prima di lui: resta scelto lui", () => {
    const editor = mount(con(ARANCIO, BLU, VERDE));
    editor.select(["@1.0"]);
    canc();
    annulla();
    editor.select(["@1.1"]);
    ripeti();
    expect(editor.selection).toEqual(["@1.0"]);
    canc();
    expect(colori(editor)).toEqual(["#009e73"]);
  });

  it("il ripeti toglie proprio lui: la scelta si svuota", () => {
    const editor = mount(con(ARANCIO, BLU, VERDE));
    editor.select(["@1.0"]);
    canc();
    annulla();
    editor.select(["@1.0"]);
    ripeti();
    expect(editor.selection).toEqual([]);
    canc();
    expect(colori(editor)).toEqual(["#0072b2", "#009e73"]);
  });

  it("un oggetto che prende un id nel passo e lo perde annullando resta scelto", () => {
    const editor = mount(con(ARANCIO, BLU));
    editor.select(["@1.1"]);
    key("ArrowRight");
    expect(editor.selection[0]).not.toMatch(/^@/);
    annulla();
    expect(editor.engine.text).toBe(con(ARANCIO, BLU));
    expect(editor.selection).toEqual(["@1.1"]);
    ripeti();
    expect(editor.selection).toHaveLength(1);
    expect(editor.selection[0]).not.toMatch(/^@/);
  });

  it("un salto di più passi nella cronologia", () => {
    const editor = mount(con(ARANCIO, BLU, VERDE, NERO));
    editor.select(["@1.0"]);
    canc();
    editor.select(["@1.0"]);
    canc();
    editor.select(["@1.0"]);
    allInizio();
    expect(colori(editor)).toHaveLength(4);
    expect(editor.selection).toEqual(["@1.2"]);
  });

  it("un passo scritto nel sorgente, annullato e ripetuto, anche con un salto", () => {
    const editor = mount(con(ARANCIO, BLU));
    editor.select(["@1.1"]);
    expect(editor.recordText(apri(VERDE, ARANCIO, BLU))).toBe(true);
    expect(editor.selection).toEqual(["@1.2"]);
    annulla();
    expect(editor.selection).toEqual(["@1.1"]);
    ripeti();
    expect(editor.selection).toEqual(["@1.2"]);
    // Un passo del disegno sopra quello di testo: il salto li passa tutti e due.
    editor.select(["@1.1"]);
    canc();
    editor.select(["@1.1"]);
    allInizio();
    expect(colori(editor)).toEqual(["#e69f00", "#0072b2"]);
    expect(editor.selection).toEqual(["@1.1"]);
  });
});

describe("il titolo e la descrizione, che sono figli della radice", () => {
  const LIVELLO_2 = '<g id="l2" fub:layer="Livello 2">';
  const DUE = doc(`${LAYER}${ARANCIO}</g>${LIVELLO_2}${BLU}${VERDE}</g>`);
  const scrive = (op: { readonly title?: string; readonly desc?: string }) => contesto().commit("draw.action.title", { op: "meta", ...op });

  it.each([{ title: "Nome" }, { desc: "Che cosa mostra" }])("un salto indietro oltre %o: Canc non toglie un altro oggetto", (op) => {
    const editor = mount(DUE);
    scrive(op);
    editor.select(["@1.0"]);
    key("ArrowRight");
    allInizio();
    expect(editor.engine.text).toBe(DUE);
    expect([[], ["@0.0"]]).toContainEqual(editor.selection);
    canc();
    expect(colori(editor)).toEqual(expect.arrayContaining(["#0072b2", "#009e73"]));
  });

  it("e un salto in avanti", () => {
    const editor = mount(DUE);
    scrive({ title: "Nome" });
    editor.select(["@1.0"]);
    key("ArrowRight");
    editor.select(["@2.1"]);
    canc();
    const fine = contesto().history.position;
    allInizio();
    editor.select(["@1.0"]);
    contesto().goToPoint(fine, null);
    expect([[], ["@2.0"]]).toContainEqual(editor.selection);
    canc();
    expect(colori(editor)).toContain("#e69f00");
  });

  it("annullare il titolo da solo lascia scelto lo stesso oggetto", () => {
    const editor = mount(DUE);
    scrive({ title: "Nome" });
    editor.select(["@2.1"]);
    annulla();
    expect(editor.selection).toEqual(["@1.1"]);
    ripeti();
    expect(editor.selection).toEqual(["@2.1"]);
  });
});

describe("il gruppo isolato, che senza id si chiama per percorso", () => {
  const G1 = `<g>${ARANCIO}${rect("#111111", 1)}</g>`;
  const G2 = `<g>${BLU}${rect("#222222", 2)}</g>`;
  const G3 = `<g>${VERDE}${rect("#333333", 3)}</g>`;
  const isola = (chiave: string, ...objects: string[]) => {
    const editor = mount(con(...objects));
    editor.select([chiave]);
    contesto().isolateSelection();
    expect(contesto().isolation?.key).toBe(chiave);
    return editor;
  };
  const tuttoVia = () => {
    key("a", { ctrlKey: true });
    canc();
  };

  it("tolto da fuori il gruppo prima, resta isolato lui", () => {
    const editor = isola("@1.1", G1, G2, G3);
    editor.setEngine(apri(G2, G3));
    expect(contesto().isolation?.key).toBe("@1.0");
    tuttoVia();
    expect(colori(editor)).toEqual(["#009e73", "#333333"]);
  });

  it("tolto da fuori proprio lui, si esce dall'isolamento", () => {
    const editor = isola("@1.1", G1, G2, G3);
    editor.setEngine(apri(G1, G3));
    expect(contesto().isolation).toBeNull();
    expect(editor.selection).toEqual([]);
  });

  it("cambiato da fuori un oggetto dentro di lui, resta isolato", () => {
    const editor = isola("@1.1", G1, G2, G3);
    editor.setEngine(apri(G1, G2.replace("#222222", "#444444"), G3));
    expect(contesto().isolation?.key).toBe("@1.1");
  });

  it("l'annulla, il ripeti e il salto lo seguono", () => {
    const editor = mount(con(G1, G2, G3));
    editor.select(["@1.0"]);
    canc();
    editor.select(["@1.0"]);
    contesto().isolateSelection();
    annulla();
    expect(contesto().isolation?.key).toBe("@1.1");
    ripeti();
    expect(contesto().isolation?.key).toBe("@1.0");
    allInizio();
    expect(contesto().isolation?.key).toBe("@1.1");
    tuttoVia();
    expect(colori(editor)).toEqual(["#e69f00", "#111111", "#009e73", "#333333"]);
  });

  it("il titolo scritto e annullato lo seguono", () => {
    const editor = mount(doc(`${LAYER}${G1}</g><g id="l2" fub:layer="Livello 2">${G2}</g>`));
    editor.select(["@0.0"]);
    contesto().isolateSelection();
    contesto().commit("draw.action.title", { op: "meta", title: "Nome" });
    expect(contesto().isolation?.key).toBe("@1.0");
    annulla();
    expect(contesto().isolation?.key).toBe("@0.0");
  });

  it("un passo di testo annullato, e un salto che lo passa", () => {
    const editor = isola("@1.0", G2, G3);
    expect(editor.recordText(apri(G1, G2, G3))).toBe(true);
    expect(contesto().isolation?.key).toBe("@1.1");
    annulla();
    expect(contesto().isolation?.key).toBe("@1.0");
    ripeti();
    allInizio();
    expect(contesto().isolation?.key).toBe("@1.0");
  });
});

describe("il testo che arriva da fuori", () => {
  const dopo = (prima: string[], scelti: string[], poi: string[]) => {
    const editor = mount(con(...prima));
    editor.select(scelti);
    expect(editor.selection).toEqual(scelti);
    editor.setEngine(apri(...poi));
    return editor;
  };

  it("un oggetto tolto prima di lui: Canc toglie quello scelto", () => {
    const editor = dopo([ARANCIO, BLU, VERDE], ["@1.1"], [BLU, VERDE]);
    expect(editor.selection).toEqual(["@1.0"]);
    canc();
    expect(colori(editor)).toEqual(["#009e73"]);
  });

  it("un oggetto messo prima di lui", () => {
    expect(dopo([ARANCIO, BLU], ["@1.0", "@1.1"], [VERDE, ARANCIO, BLU]).selection).toEqual(["@1.1", "@1.2"]);
  });

  it("due oggetti scambiati di posto: ognuno resta sé stesso", () => {
    expect(dopo([ARANCIO, BLU], ["@1.0"], [BLU, ARANCIO]).selection).toEqual(["@1.1"]);
  });

  it("tolto proprio lui: la scelta si svuota", () => {
    const editor = dopo([ARANCIO, BLU], ["@1.0"], [BLU]);
    expect(editor.selection).toEqual([]);
    canc();
    expect(colori(editor)).toEqual(["#0072b2"]);
  });

  it("un altro al suo posto, diverso da lui: la scelta si svuota", () => {
    expect(dopo([ARANCIO, BLU], ["@1.0"], [VERDE, BLU]).selection).toEqual([]);
  });

  it("due gemelli, uno tolto: non si sa quale resta, e la scelta si svuota", () => {
    expect(dopo([ARANCIO, ARANCIO, BLU], ["@1.1"], [ARANCIO, BLU]).selection).toEqual([]);
  });

  it("i gemelli che ci sono ancora tutti restano al loro posto", () => {
    expect(dopo([ARANCIO, ARANCIO, BLU], ["@1.1"], [VERDE, ARANCIO, ARANCIO, BLU]).selection).toEqual(["@1.2"]);
  });

  it("cambiato in un attributo è ancora lui", () => {
    expect(dopo([ARANCIO, BLU], ["@1.0"], [rect("#cc79a7", 60), BLU]).selection).toEqual(["@1.0"]);
  });

  it("col suo id nuovo, e spostato, è ancora lui", () => {
    // Fub sposta con `transform`, mai cambiando la geometria.
    const spostato = rect("#e69f00", 60, "oc3c3c3c3").replace("/>", ` transform="translate(30 0)"/>`);
    expect(dopo([ARANCIO, BLU], ["@1.0"], [spostato, BLU]).selection).toEqual(["oc3c3c3c3"]);
  });

  it("cambiato insieme a un vicino tolto non è più certo: la scelta si svuota", () => {
    expect(dopo([VERDE, ARANCIO, BLU], ["@1.1"], [rect("#e69f00", 90), BLU]).selection).toEqual([]);
  });

  it("più oggetti cambiati insieme da un altro riquadro: ognuno il suo", () => {
    const sposta = (one: string, id: string) => one.replace("<rect ", `<rect id="${id}" `).replace("/>", ` transform="translate(5 0)"/>`);
    expect(dopo([ARANCIO, BLU, VERDE], ["@1.0", "@1.1"], [sposta(ARANCIO, "oc3c3c3c3"), sposta(BLU, "od4d4d4d4"), VERDE]).selection)
      .toEqual(["oc3c3c3c3", "od4d4d4d4"]);
  });

  it("due tratti diversi solo nella linea non si scambiano", () => {
    const tratto = (d: string) => `<path d="${d}" fill="none" stroke="#000000" stroke-width="2"/>`;
    expect(dopo([tratto("M0 0L50 50"), BLU], ["@1.0"], [tratto("M9 9L80 20"), BLU]).selection).toEqual([]);
  });

  it("un gruppo senza id che cambia posto, e poi perde un figlio", () => {
    const gruppo = `<g>${ARANCIO}${BLU}</g>`;
    const editor = dopo([gruppo, VERDE], ["@1.0"], [VERDE, gruppo]);
    expect(editor.selection).toEqual(["@1.1"]);
    editor.setEngine(apri(NERO, VERDE, `<g>${BLU}</g>`));
    expect(editor.selection).toEqual(["@1.2"]);
  });

  it("gli oggetti con un id restano come sono", () => {
    expect(dopo([ARANCIO, NERO], ["oa1a1a1a1"], [NERO, ARANCIO]).selection).toEqual(["oa1a1a1a1"]);
  });
});
