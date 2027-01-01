// @vitest-environment happy-dom
// Eliminare un pezzo di un gruppo ritagliato che il motore ha riscritto, col
// Disegno completo: lo toglie il motore, anche dai pulsanti che chiamano
// «Elimina» dell'editor, e il file non lo cambia l'editor da sé.
import { expect, it, vi } from "vitest";
import { doc } from "../scene/test-support";
import { banco, mount } from "../tools/editor-test-support";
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

const { apri, eseguiComando } = vi.hoisted(() => ({ apri: vi.fn(), eseguiComando: vi.fn() }));
vi.mock("./index", () => ({ apri }));
apri.mockImplementation(() => ({
  sezioni: { registra: () => false, di: () => [], ascolta: () => () => undefined, chiudi: () => undefined },
  spazio: () => undefined,
  colonna: () => [],
  strumentoMotore: () => null,
  ascoltaColonna: () => () => undefined,
  conMotore: () => true,
  eseguiComando,
  gemello: () => null,
  cassetto: () => undefined,
  preparaStrumento: () => Promise.resolve(true),
  fila: () => null,
}));

const PEZZO = "oa1a1a1a1";
const FUORI = "ob2b2b2b2";
const SET = doc(
  '<title>Prova</title><metadata><vectorcraft:recipe xmlns:vectorcraft="urn:vectorcraft:editing" for="g1a2b3c4d" hash="d1a28125d58e22cb" v="1">x</vectorcraft:recipe></metadata>' +
    `${LAYER}<g id="g1a2b3c4d"><defs><clipPath id="rjq1ew48l"><path d="M0 0 L90 0 L90 90 L0 90 Z"/></clipPath></defs><g id="oo2l4lvwv" clip-path="url(#rjq1ew48l)"><rect id="${PEZZO}" x="20" y="20" width="40" height="30" fill="#ff0000"/></g></g><rect id="${FUORI}" x="10" y="60" width="20" height="20" fill="#d55e00"/></g>`,
);

it("Elimina su un pezzo passa dal motore, su un altro oggetto no", async () => {
  mount(SET, { workspace: "full" });
  await vi.waitFor(() => expect(apri).toHaveBeenCalled());
  await new Promise((ok) => setTimeout(ok, 0));
  banco.editor.select([PEZZO]);
  expect(banco.editor.selection).toEqual([PEZZO]);
  banco.editor.deleteSelection();
  expect(eseguiComando.mock.calls).toEqual([["edit.clear"]]);
  expect(banco.changes).toEqual([]);

  banco.editor.select([FUORI]);
  banco.editor.deleteSelection();
  expect(eseguiComando).toHaveBeenCalledTimes(1);
  expect(banco.editor.engine.text).not.toContain(FUORI);
});
