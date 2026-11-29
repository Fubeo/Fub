// @vitest-environment happy-dom
// Il «/» fa nascere la Base con `base.create`, la strada della palette e dei
// menu «Nuovo» (UX-046): stessa cartella, stesso nome libero, stesso testo,
// e l'annullamento del comando. Prima scriveva il file da sé, con un nome e
// un testo suoi: questa prova lo vieta sull'host finto, che ha il comando.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { FakeHost } from "../../../../host/fake";

const box = vi.hoisted(() => ({ host: null as FakeHost | null, answers: [] as (string | null)[] }));

vi.mock("../../../../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy({}, {
      get: (_t, name: string) => (...args: unknown[]) =>
        (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
    }),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
  };
});

// La domanda del nome: accetta la proposta, o scrive la risposta data.
vi.mock("../../../../ui/dialogs", () => ({
  promptText: async ({ value }: { value: string }) => {
    const answer = box.answers.shift();
    return answer === undefined ? value : answer;
  },
}));

const { createFakeHost } = await import("../../../../host/fake");
const { baseCreateSpec, fakeBaseText } = await import("../../../../host/fake-base");
const { newFilePort } = await import("./new-file-port");
const { createBaseHere } = await import("./slash");

describe("la Base del «/» passa da `base.create`", () => {
  const views: EditorView[] = [];
  beforeEach(() => {
    box.answers = [];
  });
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    box.host = null;
  });

  function editor(doc: string): EditorView {
    const view = new EditorView({
      state: EditorState.create({ doc, selection: EditorSelection.cursor(doc.length) }),
      parent: document.body.appendChild(document.createElement("div")),
    });
    views.push(view);
    return view;
  }

  function mount(files: Record<string, string>) {
    const fake = createFakeHost({ file: files, commands: [baseCreateSpec()] });
    box.host = fake;
    const notes: string[] = [];
    const port = newFilePort("base", { note: () => "Libri/Letture.md", writable: () => true, notify: (m) => notes.push(m) });
    return { fake, port, notes };
  }

  it("il file è quello del comando, nella cartella della nota, e l'embed lo trova", async () => {
    const { fake, port, notes } = mount({ "Libri/Letture.md": "/base", "Base.base": "views: []\n" });
    const view = editor("/base");
    expect(await createBaseHere(view, 0, 5, port)).toBe(true);
    expect(notes).toEqual([]);
    // Lo stesso nome e lo stesso testo della palette con la cartella della nota.
    expect(fake.files()["Libri/Base.base"]).toBe(fakeBaseText("Libri/Base.base", "Tabella"));
    const calls = fake.atGate("invokeCommand").map((call) => call.args.slice(0, 3));
    expect(calls).toEqual([
      ["base.create", { folder: "Libri" }, "dry_run"],
      ["base.create", { view: "Tabella", folder: "Libri", name: "Base.base" }, "apply"],
    ]);
    // Nessuna scrittura del client: il file nasce soltanto dal comando.
    expect(fake.atGate("resourceWrite")).toEqual([]);
    // «Base.base» nella radice è un omonimo più vicino: l'embed usa il percorso.
    expect(view.state.doc.toString()).toBe("![[Libri/Base.base#Tabella]]\n\n");
  });

  it("un nome scritto e già preso nella cartella: il comando rifiuta, la domanda torna col nome libero", async () => {
    const { fake, port } = mount({ "Libri/Letture.md": "", "Libri/Spesa.base": "views: []\n" });
    box.answers = ["Spesa", null];
    const view = editor("/base");
    expect(await createBaseHere(view, 0, 5, port)).toBe(false);
    expect(fake.files()["Libri/Spesa.base"]).toBe("views: []\n");
    expect(view.state.doc.toString()).toBe("/base");
  });
});
