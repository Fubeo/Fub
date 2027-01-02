// @vitest-environment happy-dom
// Esc dentro un gruppo isolato, col Disegno completo e il suo motore: esce dal
// gruppo prima di togliere la selezione, come dicono la barra «Gruppo isolato»
// e la voce «Esci dal gruppo». L'isolamento è di Fub anche col motore.
import { expect, it, vi } from "vitest";
import { doc } from "../scene/test-support";
import { banco, key, mount, spoken } from "../tools/editor-test-support";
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
vi.mock("./index", () => ({ apri }));
apri.mockImplementation(() => ({
  sezioni: { registra: () => false, di: () => [], ascolta: () => () => undefined, chiudi: () => undefined },
  spazio: () => undefined,
  colonna: () => [],
  strumentoMotore: () => null,
  ascoltaColonna: () => () => undefined,
  conMotore: () => true,
  gemello: () => null,
  cassetto: () => undefined,
  preparaStrumento: () => Promise.resolve(true),
  fila: () => null,
}));

const DENTRO = "oc3c3c3c3";
const GRUPPO = "og1g1g1g1";
const SET = doc(`<title>Prova</title>${LAYER}<g id="${GRUPPO}"><rect id="${DENTRO}" x="10" y="60" width="20" height="20" fill="#d55e00"/></g></g>`);

it("Esc esce dal gruppo isolato, poi toglie la selezione", async () => {
  mount(SET, { workspace: "full" });
  // Il gruppo si isola mentre il Completo arriva: da qui in poi i tasti sono quelli del motore.
  banco.editor.setTool("select");
  banco.editor.select([GRUPPO]);
  key("Enter", { ctrlKey: true });
  const barra = banco.host.querySelector<HTMLElement>(".draw-isolation")!;
  expect(barra.hidden).toBe(false);
  await vi.waitFor(() => expect(apri).toHaveBeenCalled());
  await new Promise((ok) => setTimeout(ok, 0));
  // Col motore il tasto di Fub per isolare non vale: il motore ha preso i tasti.
  expect(key("Enter", { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(barra.hidden).toBe(false);

  expect(key("Escape").defaultPrevented).toBe(true);
  expect(barra.hidden).toBe(true);
  expect(banco.editor.selection).toEqual([GRUPPO]);
  expect(spoken()).toBe("Fuori dal gruppo: si sceglie in tutto il disegno.");
  key("Escape");
  expect(banco.editor.selection).toEqual([]);
  expect(banco.changes).toEqual([]);
});
