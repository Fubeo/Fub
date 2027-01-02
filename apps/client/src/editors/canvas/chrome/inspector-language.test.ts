// @vitest-environment happy-dom
//
// «Scheda» e «Fili» cambiano lingua mentre sono aperti, e i lati del filo
// dicono sempre ciò che c'è nel file. In un file suo perché cattura chi si
// iscrive alla lingua.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listeners = new Set<() => void>();
vi.mock("../../../i18n/strings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
}));

const { createCanvasInspector, CARD_PANEL_ID, EDGE_PANEL_ID } = await import("./inspector");
type Edit = NonNullable<Parameters<typeof createCanvasInspector>[0]["edit"]>;
type Doc = NonNullable<ReturnType<Edit["doc"]>>;

const speak = (language: string): void => {
  vi.stubGlobal("navigator", { language });
  for (const listener of [...listeners]) listener();
};

const teardowns: (() => void)[] = [];
beforeEach(() => vi.stubGlobal("navigator", { language: "it" }));
afterEach(() => {
  for (const each of teardowns.splice(0)) each();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function open(id: string, chosen: { nodes: string[]; edges: string[] }) {
  const card = (name: string, x: number) => ({ id: name, type: "text" as const, text: name, x, y: 0, width: 200, height: 100 });
  let doc: Doc = { nodes: [card("a", 0), card("b", 400)], edges: [{ id: "e", fromNode: "a", toNode: "b", label: "uno" }] };
  let refuse = false;
  const edit: Edit = {
    selection: () => chosen,
    doc: () => doc,
    readOnly: () => false,
    commit(patches) {
      if (refuse) return false;
      for (const patch of patches) {
        if (patch.kind === "upsert-edge") doc = { ...doc, edges: doc.edges.map((each) => (each.id === patch.after.id ? patch.after : each)) };
        if (patch.kind === "upsert-node") doc = { ...doc, nodes: doc.nodes.map((each) => (each.id === patch.after.id ? patch.after : each)) };
      }
      inspector.changed();
      return true;
    },
  };
  const inspector = createCanvasInspector({ source: () => JSON.stringify(doc), reveal: () => true, edit });
  inspector.offer(true);
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = inspector.panels.list().find((each) => each.id === id)!.mount(host);
  teardowns.push(() => {
    unmount();
    inspector.dispose();
  });
  return {
    inspector,
    chosen,
    host,
    doc: () => doc,
    set: (next: Doc) => {
      doc = next;
      inspector.changed();
    },
    refuse: () => void (refuse = true),
    side: () => host.querySelector<HTMLSelectElement>("select")!,
  };
}

describe("la lingua cambia con l'ispettore aperto", () => {
  it("«Fili» si riscrive, e l'etichetta scritta a metà va al filo", () => {
    const { host, doc } = open(EDGE_PANEL_ID, { nodes: [], edges: ["e"] });
    expect(host.textContent).toContain("Inverti la direzione");
    host.querySelector<HTMLInputElement>("input")!.value = "due";
    speak("en");
    expect(host.textContent).not.toContain("Inverti la direzione");
    expect(doc().edges[0]!.label).toBe("due");
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("due");
  });

  it("«Scheda» si riscrive", () => {
    const { host } = open(CARD_PANEL_ID, { nodes: ["a"], edges: [] });
    const before = host.textContent;
    speak("en");
    expect(host.textContent).not.toBe(before);
  });

  it("smontata, la parte non ascolta più", () => {
    open(EDGE_PANEL_ID, { nodes: [], edges: ["e"] });
    expect(listeners.size).toBe(1);
    teardowns.splice(0).forEach((each) => each());
    expect(listeners.size).toBe(0);
  });
});

describe("la lavagna riletta dal disco", () => {
  it("lo stesso filo mostra la sua etichetta, e lasciarlo non la cancella", () => {
    const { inspector, host, doc, set, chosen } = open(EDGE_PANEL_ID, { nodes: [], edges: ["e"] });
    const now = doc();
    inspector.replaced();
    set({ ...now, edges: now.edges.map((edge) => ({ ...edge, label: "dal disco" })) });
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("dal disco");
    chosen.edges = [];
    inspector.selectionChanged();
    expect(doc().edges[0]!.label).toBe("dal disco");
  });
});

describe("i lati del filo", () => {
  it("un annulla col fuoco nella scelta riporta il lato del file", () => {
    const { doc, set, side } = open(EDGE_PANEL_ID, { nodes: [], edges: ["e"] });
    const before = doc();
    side().focus();
    side().value = "top";
    side().dispatchEvent(new Event("change"));
    expect(doc().edges[0]!.fromSide).toBe("top");
    set(before);
    expect(document.activeElement).toBe(side());
    expect(side().value).toBe("auto");
  });

  it("una scelta respinta torna al lato del file", () => {
    const { refuse, side } = open(EDGE_PANEL_ID, { nodes: [], edges: ["e"] });
    refuse();
    side().focus();
    side().value = "left";
    side().dispatchEvent(new Event("change"));
    expect(side().value).toBe("auto");
  });
});
