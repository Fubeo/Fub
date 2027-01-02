// @vitest-environment happy-dom
// Il Contagocce del motore, nel Completo e senza una scelta: la forma che si disegna dopo
// nasce con lo stile preso. Il gesto passa per intero dall'editor; il motore è finto, e del
// gesto dopo si guarda lo stile che gli arriva.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingGesture, DrawingOutcome } from "../../../../../host/contract";
import { createFakeHost, type DrawingFake, type FakeHost } from "../../../../../host/fake";
import { DocumentSessionCollection } from "../../../../../state/document-session";
import { fakeApi } from "../../../../../state/document-session-test-support";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { motoreDa, type MotoreAperto } from "../../../motore/gesti";
import { apriSessione } from "../../../motore/sessione";
import { SceneEngine } from "../../../scene/engine";
import { doc } from "../../../scene/test-support";
import { toScreen } from "../../../view";
import { createDrawEditor, type DrawEditor } from "../../editor";
import { DEFAULT_GRID } from "../../grid";
import { LAYER } from "../../test-support";

vi.mock("../../../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../../../host/query")>()),
  settings: () => Promise.resolve([]),
}));
vi.mock("../../../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../../../state/components")>()),
  components: () => ({ on: (id: string) => id === "fub.disegno-completo" }),
  onComponents: () => () => undefined,
}));
const finto = vi.hoisted(() => ({ apri: vi.fn(), copia: vi.fn(), clic: vi.fn() }));
vi.mock("../../../completo", () => ({ apri: finto.apri }));

const PIENA = "oa1a1a1a1";
const SVG = doc(
  `<title>Prova</title>${LAYER}` +
    `<rect id="${PIENA}" x="10" y="10" width="40" height="40" fill="#d55e00" stroke="#0072b2" stroke-width="5"/>` +
    `<rect id="ob2b2b2b2" x="60" y="10" width="40" height="40" fill="none" stroke="#009e73" stroke-width="3"/>` +
    `<rect id="oc3c3c3c3" x="110" y="10" width="40" height="40" fill="#cc79a7" stroke="none"/></g>`,
);

let host: HTMLElement;
let owner: Lifetime;
let sessions: DocumentSessionCollection;
let motore: MotoreAperto;
let fake: FakeHost;
let editor: DrawEditor;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(16);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  finto.copia.mockResolvedValue({ riempimento: true, contorno: true, opacita: true, testo: true });
  finto.apri.mockImplementation(() => ({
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
    clicStrumento: finto.clic,
    gestoFinito: () => undefined,
    copiaDelContagocce: finto.copia,
  }));
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  const stato = { busy: false, transforming: false, wants_text: false, composing: false, cursor: "arrow", options: null };
  const esito: Omit<DrawingOutcome, "revision" | "selection"> = { preview: null, ops: null, losses: [], refused: null, frame: null, state: stato, reading: null };
  fake = createFakeHost({
    drawing: {
      comando: () => ({ ...esito, revision: "rev-1", selection: [] }),
      gesto: (gesture) => ({ ...esito, revision: gesture.revision, selection: gesture.selection }),
    } as DrawingFake,
  });
  const api = fakeApi();
  api.readDocument = async () => ({ text: SVG, revision: "rev-1", format_id: "svg", source_kind: "text", text_kind: "source" });
  sessions = new DocumentSessionCollection(api, () => "/vault");
  await sessions.read("prova.svg");
  motore = motoreDa(() => apriSessione(fake.module.api, "prova.svg", SVG, sessions.get("prova.svg")!, { vault: "/vault" }));
  await settle();
  editor = createDrawEditor(host, SceneEngine.open(SVG), owner, { motore, workspace: "full", grid: DEFAULT_GRID });
  await vi.waitFor(() => expect(finto.apri).toHaveBeenCalled());
  await settle();
});

afterEach(async () => {
  owner.close();
  host.remove();
  await motore.chiudi();
  sessions.closeAll();
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function clic(strumento: string, x: number, y: number): Promise<void> {
  editor.setEngineTool(strumento);
  await settle();
  const surface = host.querySelector<HTMLElement>(".draw-surface")!;
  const box = surface.getBoundingClientRect();
  const [sx, sy] = toScreen(editor.stage.camera, [x, y]);
  for (const type of ["pointerdown", "pointerup"]) {
    surface.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: 1, pointerType: "mouse",
        button: 0, buttons: type === "pointerdown" ? 1 : 0, pressure: 0.5, clientX: box.left + sx, clientY: box.top + sy,
      }),
    );
    await settle();
  }
}

/// Lo stile con cui nasce un rettangolo disegnato adesso.
async function stileDopo(): Promise<DrawingGesture["style"]> {
  await clic("rectangle", 180, 180);
  const gesti = fake.atGate("drawingGesture").map((call) => call.args[1] as DrawingGesture);
  return gesti[gesti.length - 1]!.style;
}

const detto = (): string => (host.querySelector('.draw-editor > .sr-only[role="status"]')?.textContent ?? "").trim();

describe("il Contagocce del Completo senza una scelta", () => {
  it("dà alla forma dopo riempimento, contorno e spessore, e lo dice", async () => {
    await clic("eyedropper", 30, 30);
    expect(detto()).toContain("#0072b2");
    expect(await stileDopo()).toEqual({ stroke: "#0072b2", width: 5, fill: "#d55e00" });
  });

  it("una forma vuota porta su Vuoto, una senza contorno dà il suo colore anche alle linee", async () => {
    await clic("eyedropper", 60, 30);
    expect(await stileDopo()).toEqual({ stroke: "#009e73", width: 3, fill: null });
    await clic("eyedropper", 130, 30);
    expect(await stileDopo()).toMatchObject({ stroke: "#cc79a7", fill: "#cc79a7" });
  });

  it("copia solo ciò che le sue caselle dicono", async () => {
    const prima = await stileDopo();
    finto.copia.mockResolvedValue({ riempimento: true, contorno: false });
    await clic("eyedropper", 30, 30);
    expect(await stileDopo()).toEqual({ stroke: prima!.stroke, width: prima!.width, fill: "#d55e00" });
    finto.copia.mockResolvedValue({ riempimento: false, contorno: true });
    await clic("eyedropper", 130, 30);
    expect(await stileDopo()).toMatchObject({ stroke: "#cc79a7", fill: "#d55e00" });
  });

  it("con una scelta, o sul vuoto, lo stile di chi disegna resta", async () => {
    const prima = await stileDopo();
    await clic("eyedropper", 190, 100);
    expect(await stileDopo()).toEqual(prima);
    editor.setEngineTool("eyedropper");
    editor.select([PIENA]);
    await clic("eyedropper", 130, 30);
    editor.select([]);
    expect(await stileDopo()).toEqual(prima);
    expect(finto.copia).not.toHaveBeenCalled();
  });
});
