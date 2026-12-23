// @vitest-environment happy-dom
// La barra della formula del foglio (Piano 7 T39): «Inserisci funzione»,
// «Annulla» e «Conferma», la formula provata prima di confermarla, i tasti
// battuti mentre la prova viaggia.
import { afterEach, describe, expect, it, vi } from "vitest";
import { findTextEditorOrThrow } from "../text/test-support";
import { cellA1 } from "./merges";
import { settle, typeInActiveCell, workbookHost, workbookMounted } from "./test-support";

// Ogni foglio montato si smonta alla fine della prova, anche quello che la
// prova non smonta da sé (smontare due volte non fa niente): un CodeMirror rimasto vivo fa partire un suo
// timer dopo che l'ambiente se n'è andato («window is not defined»).
const alive = new Set<{ destroy(): void }>();

afterEach(() => {
  for (const engine of alive) engine.destroy();
  alive.clear();
  document.body.replaceChildren();
});

const refusal = () => {
  throw { kind: "bad_args", message: "Formula parse error" };
};

async function mounted(options: Parameters<typeof workbookHost>[0] = {}, extra: Parameters<typeof workbookMounted>[3] = {}) {
  const grid = workbookHost(options);
  const foglio = await workbookMounted(grid, "", undefined, extra);
  alive.add(foglio.engine);
  const button = (name: string) => foglio.host.querySelector<HTMLButtonElement>(`.grid-formula-bar [data-fx="${name}"]`)!;
  const editing = () => foglio.host.querySelector<HTMLElement>(".xl-fxe")!;
  const cellEditor = () => findTextEditorOrThrow(foglio.host.querySelector<HTMLElement>(".grid-cell-editor")!);
  const type = (text: string) => {
    foglio.viewport.dispatchEvent(new KeyboardEvent("keydown", { key: text[0], bubbles: true }));
    if (text.length > 1) {
      const view = cellEditor();
      view.dispatch({ changes: { from: view.state.doc.length, insert: text.slice(1) }, userEvent: "input" });
    }
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
    (foglio.host.querySelector(".grid-cell-editor .cm-content") ?? foglio.viewport).dispatchEvent(event);
    return event;
  };
  const written = () => grid.applied
    .flatMap((request) => request.patches)
    .map(({ cell, after }) => [cellA1({ row: Number(cell.row.slice(1)), column: Number(cell.column.slice(1)) }), after]);
  /// La cella attiva, come la dice la casella del nome.
  const active = () => foglio.host.querySelector<HTMLInputElement>(".grid-name-box")!.value;
  const error = () => foglio.host.querySelector(".xl-hint .xl-err")?.textContent ?? null;
  return { ...foglio, grid, button, editing, cellEditor, type, press, written, error, active };
}

/// Una prova che risponde quando lo decide il test.
function held() {
  const waiting: Array<{ ok: () => void; no: () => void }> = [];
  return {
    waiting,
    evaluate: () => new Promise<void>((resolve, reject) => {
      waiting.push({ ok: resolve, no: () => reject({ kind: "bad_args", message: "Formula parse error" }) });
    }),
  };
}

describe("la formula provata prima di confermarla", () => {
  it("una formula che si legge si scrive con le parentesi chiuse, e la selezione va avanti", async () => {
    const evaluate = vi.fn();
    const foglio = await mounted({ evaluate });
    foglio.go(1, 1);
    foglio.type("=SUM(A1:A2");
    foglio.press("Enter");
    await settle();
    expect(evaluate).toHaveBeenCalledWith("=SUM(A1:A2)", "B2");
    expect(foglio.written()).toEqual([["B2", "=SUM(A1:A2)"]]);
    expect(foglio.active()).toBe("B3");
    foglio.engine.destroy();
  });

  it("una formula che non si legge resta aperta, dice perché e non scrive", async () => {
    const foglio = await mounted({ evaluate: refusal });
    foglio.go(1, 1);
    foglio.type("=1+");
    foglio.press("Enter");
    await settle();
    expect(foglio.written()).toEqual([]);
    expect(foglio.cellEditor().state.doc.toString()).toBe("=1+");
    // Il testo è di Fub, non quello inglese del motore.
    expect(foglio.error()).toContain("La formula non si legge");
    foglio.press("Escape");
    expect(foglio.error()).toBeNull();
    expect(foglio.active()).toBe("B2");
    foglio.engine.destroy();
  });

  it("i tasti battuti durante la prova sono della cella dopo", async () => {
    const probe = held();
    const foglio = await mounted({ evaluate: probe.evaluate });
    foglio.go(1, 1);
    foglio.type("=1+1");
    foglio.press("Enter");
    for (const key of ["4", "2", "7"]) expect(foglio.press(key).defaultPrevented).toBe(true);
    foglio.press("Tab");
    expect(foglio.cellEditor().state.doc.toString()).toBe("=1+1");
    await settle();
    probe.waiting[0]!.ok();
    await settle();
    expect(foglio.written()).toEqual([["B2", "=1+1"], ["B3", "427"]]);
    expect(foglio.active()).toBe("C3");
    foglio.engine.destroy();
  });

  it("i tasti battuti prima di un rifiuto non finiscono nella formula", async () => {
    const probe = held();
    const foglio = await mounted({ evaluate: probe.evaluate });
    foglio.go(1, 1);
    foglio.type("=1+");
    foglio.press("Enter");
    foglio.press("9");
    await settle();
    probe.waiting[0]!.no();
    await settle();
    expect(foglio.cellEditor().state.doc.toString()).toBe("=1+");
    expect(foglio.written()).toEqual([]);
    foglio.engine.destroy();
  });

  it("Esc durante la prova aspetta il suo turno: la formula già confermata si scrive", async () => {
    const probe = held();
    const foglio = await mounted({ evaluate: probe.evaluate });
    foglio.go(1, 1);
    foglio.type("=1+1");
    foglio.press("Enter");
    foglio.press("Escape");
    await settle();
    probe.waiting[0]!.ok();
    await settle();
    expect(foglio.written()).toEqual([["B2", "=1+1"]]);
    expect(foglio.active()).toBe("B3");
    foglio.engine.destroy();
  });

  it("se il motore non sa dirlo la formula si scrive lo stesso, e un testo non si prova", async () => {
    const evaluate = vi.fn(() => { throw { kind: "internal", message: "giù" }; });
    const foglio = await mounted({ evaluate });
    foglio.go(1, 1);
    foglio.type("=1+");
    foglio.press("Enter");
    await settle();
    foglio.type("ciao");
    foglio.press("Enter");
    await settle();
    expect(foglio.written()).toEqual([["B2", "=1+"], ["B3", "ciao"]]);
    expect(evaluate).toHaveBeenCalledTimes(1);
    foglio.engine.destroy();
  });

  it("senza la prova nel catalogo si conferma subito", async () => {
    const foglio = await mounted({ drop: ["formulas.evaluate"] });
    foglio.go(1, 1);
    typeInActiveCell(foglio.host, foglio.viewport, "=1+1");
    expect(foglio.active()).toBe("B2");
    await settle();
    expect(foglio.written()).toEqual([["B2", "=1+1"]]);
    foglio.engine.destroy();
  });
});

describe("i pulsanti della barra della formula", () => {
  it("«Annulla» e «Conferma» tengono il loro posto, e si accendono mentre si scrive", async () => {
    const foglio = await mounted();
    foglio.go(1, 1);
    // Comparendo sposterebbero il testo della barra sotto il clic che la apre.
    expect(foglio.editing().hidden).toBe(false);
    expect([foglio.button("no").disabled, foglio.button("ok").disabled]).toEqual([true, true]);
    foglio.type("=1+1");
    expect([foglio.button("no").disabled, foglio.button("ok").disabled]).toEqual([false, false]);
    // Il fuoco resta alla cella: perdendolo si confermerebbe da sola.
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    foglio.button("no").dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    foglio.button("no").click();
    expect(foglio.button("no").disabled).toBe(true);
    foglio.type("=2+2");
    foglio.button("ok").click();
    await settle();
    expect(foglio.written()).toEqual([["B2", "=2+2"]]);
    expect(foglio.active()).toBe("B2");
    expect(foglio.button("fn").getAttribute("aria-label")).toBe("Inserisci funzione");
    expect(foglio.button("fn").dataset.tip).toBe("Inserisci funzione|Maiusc F3");
    foglio.engine.destroy();
  });

  it("«Inserisci funzione» e Maiusc F3 aprono l'elenco di chi ospita, senza chiudere la cella", async () => {
    const onInsertFunction = vi.fn(() => true);
    const onDialog = vi.fn();
    const foglio = await mounted({}, { onInsertFunction, onDialog });
    foglio.go(1, 1);
    foglio.button("fn").click();
    foglio.press("F3", { code: "F3", shiftKey: true });
    foglio.type("=1+");
    foglio.press("F3", { code: "F3", shiftKey: true });
    expect(onInsertFunction.mock.calls).toEqual([[foglio.button("fn")], [foglio.button("fn")], [foglio.button("fn")]]);
    expect(foglio.cellEditor().state.doc.toString()).toBe("=1+");
    expect(onDialog).not.toHaveBeenCalled();
    foglio.engine.destroy();
  });

  it("senza un elenco si apre la finestra, e in sola lettura niente", async () => {
    const onDialog = vi.fn();
    const foglio = await mounted({}, { onDialog });
    foglio.go(1, 1);
    foglio.button("fn").click();
    expect(onDialog).toHaveBeenCalledWith({ id: "insertFunction", params: "{}" });
    foglio.engine.setReadOnly(true);
    expect(foglio.button("fn").disabled).toBe(true);
    foglio.engine.destroy();
    const bare = await mounted();
    expect(bare.button("fn").hidden).toBe(true);
    bare.engine.destroy();
  });
});

describe("i suggerimenti mentre si scrive", () => {
  const SUM = { name: "SUM", category: "MathTrig", signature: "SUM(number1, [number2], ...)", description: "Adds all the numbers in the arguments." };
  afterEach(() => vi.unstubAllGlobals());

  /// Ciò che l'elenco dice di ogni funzione dopo `=SU`, e la firma dopo la
  /// parentesi, scritti nella barra.
  async function suggested(name: string) {
    const { host } = await mounted({ functions: [SUM] });
    const bar = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!);
    const write = (text: string) => bar.dispatch({
      changes: { from: 0, to: bar.state.doc.length, insert: text }, selection: { anchor: text.length }, userEvent: "input.type",
    });
    bar.focus();
    write(`=${name}(`);
    await vi.waitFor(() => expect(host.querySelector(".xl-hint .xl-sig")).not.toBeNull());
    const signature = host.querySelector(".xl-hint .xl-sig")!.textContent;
    write("=SU");
    await vi.waitFor(() => expect(host.querySelector(".xl-ac .xl-aco")).not.toBeNull());
    const entries = [...host.querySelectorAll(".xl-ac .xl-aco")]
      .map((entry) => [entry.querySelector("code")!.textContent, entry.querySelector("small")!.textContent]);
    return { entries, signature };
  }

  it("in italiano spiegano la funzione in italiano, col nome italiano e con quello del file", async () => {
    vi.stubGlobal("navigator", { language: "it-IT" });
    const { entries, signature } = await suggested("SOMMA");
    expect(entries).toEqual([["SUM", "Somma i numeri indicati."]]);
    expect(signature).toContain("SOMMA(numero1; [numero2]; ...)");
  });

  it("in inglese restano quelli del motore", async () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    const { entries, signature } = await suggested("SUM");
    expect(entries).toEqual([["SUM", SUM.description]]);
    expect(signature).toContain(SUM.signature);
  });
});

describe("la bozza nei due campi", () => {
  it("la barra ripete ciò che si scrive nella cella, e annullando torna com'era", async () => {
    const { host, type, press } = await mounted();
    const bar = () => findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!).state.doc.toString();
    const before = bar();
    type("=1+2");
    expect(bar()).toBe("=1+2");
    press("Escape");
    expect(bar()).toBe(before);
  });

  it("la cella mostra ciò che si scrive nella barra, e annullando torna com'era", async () => {
    const { host } = await mounted();
    const bar = findTextEditorOrThrow(host.querySelector<HTMLElement>(".grid-formula-editor")!);
    const cell = () => host.querySelector('.grid-cell[data-row="0"][data-column="0"] .grid-cell-text')!.textContent;
    const before = cell();
    bar.focus();
    bar.dispatch({ changes: { from: 0, to: bar.state.doc.length, insert: "prova" }, userEvent: "input" });
    await vi.waitFor(() => expect(cell()).toBe("prova"));
    bar.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await vi.waitFor(() => expect(cell()).toBe(before));
  });
});
