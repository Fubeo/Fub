// @vitest-environment happy-dom
// I tasti del Completo che WebKitGTK dà a modo suo, e quelli di un elenco a discesa
// o di un cursore a scorrimento: lì le frecce cambiano il valore, non spostano la scelta.
import { expect, it, vi } from "vitest";
import { doc } from "../scene/test-support";
import { banco, key, mount } from "../tools/editor-test-support";
import { LAYER } from "../tools/test-support";

vi.mock("../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../host/query")>()),
  settings: () => Promise.resolve([]),
}));

vi.mock("../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../state/components")>()),
  components: () => ({ on: (id: string) => id === "fub.disegno-completo" }),
  onComponents: () => () => undefined,
}));

const apri = vi.hoisted(() => vi.fn());
const eseguiComando = vi.hoisted(() => vi.fn());
vi.mock("./index", () => ({ apri }));
apri.mockImplementation(() => ({
  sezioni: { registra: () => false, di: () => [], ascolta: () => () => undefined, chiudi: () => undefined },
  spazio: () => undefined,
  colonna: () => [],
  strumentoMotore: () => null,
  ascoltaColonna: () => () => undefined,
  conMotore: () => true,
  strumentoDelTasto: () => null,
  eseguiComando,
  gemello: () => null,
  cassetto: () => undefined,
  preparaStrumento: () => Promise.resolve(true),
  fila: () => null,
}));

const SCELTO = "oc3c3c3c3";
const ALTRO = "od4d4d4d4";
const SET = doc(`<title>Prova</title>${LAYER}<rect id="${SCELTO}" x="10" y="60" width="20" height="20" fill="#d55e00"/><rect id="${ALTRO}" x="40" y="60" width="20" height="20" fill="#d55e00"/></g>`);
/// Maiusc+Tab come arriva su WebKitGTK (`ISO_Left_Tab`).
const INDIETRO = { code: "Tab", shiftKey: true };

async function completo(): Promise<void> {
  mount(SET, { workspace: "full" });
  await vi.waitFor(() => expect(apri).toHaveBeenCalled());
  await new Promise((ok) => setTimeout(ok, 0));
  banco.editor.setTool("select");
  banco.editor.select([SCELTO]);
}

/// Un controllo della riga delle opzioni o di una fila del Completo.
function controllo(tag: "select" | "range"): HTMLElement {
  const uno = document.createElement(tag === "select" ? "select" : "input");
  if (uno instanceof HTMLInputElement) uno.type = "range";
  banco.host.querySelector(".draw-editor")!.append(uno);
  return uno;
}

it("Maiusc+Tab di WebKitGTK nasconde i soli pannelli, come l'altro", async () => {
  await completo();
  expect(key("Unidentified", INDIETRO).defaultPrevented).toBe(true);
  // Dopo Fine esce dal foglio.
  key("End");
  expect(key("Unidentified", INDIETRO).defaultPrevented).toBe(false);
});

it("Maiusc+Tab di WebKitGTK torna all'oggetto prima nello Standard", () => {
  mount(SET, { workspace: "full" });
  banco.editor.setTool("select");
  banco.editor.select([ALTRO]);
  expect(key("Unidentified", INDIETRO).defaultPrevented).toBe(true);
  expect(banco.editor.selection).toEqual([SCELTO]);
});

it("le frecce in un elenco o in un cursore ne cambiano il valore", async () => {
  await completo();
  eseguiComando.mockClear();
  for (const tag of ["select", "range"] as const) {
    const dentro = controllo(tag);
    expect(key("ArrowDown", {}, dentro).defaultPrevented, tag).toBe(false);
    expect(key("ArrowRight", { shiftKey: true }, dentro).defaultPrevented, tag).toBe(false);
  }
  expect(eseguiComando).not.toHaveBeenCalled();
  // Dal foglio spostano la scelta, come prima.
  expect(key("ArrowDown").defaultPrevented).toBe(true);
  expect(eseguiComando).toHaveBeenCalledWith("object.nudge", expect.anything(), false);
});

it("una lettera in un elenco a discesa non sceglie uno strumento, nemmeno nello Standard", () => {
  mount(SET, { workspace: "full" });
  banco.editor.setTool("select");
  const prima = banco.editor.tool;
  expect(key("r", { code: "KeyR" }, controllo("select")).defaultPrevented).toBe(false);
  expect(banco.editor.tool).toBe(prima);
});
