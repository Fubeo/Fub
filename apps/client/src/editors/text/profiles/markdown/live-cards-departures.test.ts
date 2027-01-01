// @vitest-environment happy-dom
// Le schede senza la vista di una specie (una riga, un passo di PDF, un
// formato che nessuno mostra) si accorgono da sé che il loro file se n'è
// andato; e «Scegli di nuovo» vale anche dentro una colonna.
import { afterEach, describe, expect, it } from "vitest";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import type { CardContext, CardKind } from "../../../core/cards/contract";
import type { LiveCardKit } from "./live-cards";
import { mountMarkdownSurface } from "./surface";

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

function rig(text: string) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const contexts: CardContext[] = [];
  /// Dove porta ogni nome; ciò che non c'è si risolve col nome stesso.
  const places = new Map<string, string | null>();
  const arrivals = new Set<() => void>();
  const departures = new Set<() => void>();
  let broken = false;
  const listen = (set: Set<() => void>) => (told: () => void) => {
    set.add(told);
    return () => set.delete(told);
  };
  const kit: LiveCardKit = {
    registry: {
      rendererFor: (kind: CardKind) => kind !== "sheet" ? null : {
        kind,
        mount: (_node: unknown, _host: HTMLElement, _mode: unknown, context: CardContext) => {
          contexts.push(context);
          return { setMode: () => {}, destroy: () => {} };
        },
      },
    } as unknown as LiveCardKit["registry"],
    snapshots: {} as LiveCardKit["snapshots"],
    kindOf: (path) => path.endsWith(".pdf") ? "pdf" : path.endsWith(".xlsx") ? "sheet" : "file",
    maxLive: 40,
  };
  const surface = mountMarkdownSurface({ paneId: "riquadro", documentId: "Note.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
    liveCards: {
      load: async () => kit,
      resolve: async (page) => {
        if (broken) throw new Error("l'indice non risponde");
        return places.has(page) ? places.get(page)! : page;
      },
      arrivals: listen(arrivals),
      departures: listen(departures),
      open: () => {},
    },
  });
  surface.buffer.setDoc(text);
  closers.push(() => {
    surface.destroy();
    parent.remove();
  });
  return {
    contexts,
    places,
    departures,
    view: EditorView.findFromDOM(parent.querySelector<HTMLElement>(".cm-editor")!)!,
    cards: () => [...parent.querySelectorAll<HTMLElement>(".live-card")],
    arrive: () => [...arrivals].forEach((told) => told()),
    leave: () => [...departures].forEach((told) => told()),
    breakIndex: (yes: boolean) => { broken = yes; },
  };
}

describe("una scheda senza vista, quando il suo file se ne va", () => {
  it.each([
    ["una riga", "Conti.xlsx", "![[Conti.xlsx|row]]", "row"],
    ["un passo di PDF", "Patto.pdf", "![[Patto.pdf#page=2&selection=1,0,1,8]]", "passage"],
    ["un formato che nessuno mostra", "Patto.pdf", "![[Patto.pdf]]", "unsupported"],
  ])("%s dice «File mancante», e torna col file", async (_name, file, embed, state) => {
    const { places, cards, leave, arrive, departures } = rig(`Prima\n\n${embed}\n\nDopo\n`);
    await settle();
    expect(cards().map((card) => card.dataset.cardState)).toEqual([state]);
    // Se n'è andato un altro file: la scheda non si muove.
    const body = cards()[0]!.querySelector(".live-card-body");
    leave();
    await settle();
    expect(cards()[0]!.querySelector(".live-card-body")).toBe(body);

    places.set(file, null);
    leave();
    await settle();
    expect(cards()[0]!.dataset.cardState).toBe("missing");
    expect(departures.size).toBe(0);

    places.delete(file);
    arrive();
    await settle();
    expect(cards()[0]!.dataset.cardState).toBe(state);
    expect(departures.size).toBe(1);
  });

  it("se il nome ora porta a un altro file, la scheda è di quello", async () => {
    const { places, cards, leave } = rig("Prima\n\n![[Conti.xlsx|row]]\n\nDopo\n");
    await settle();
    places.set("Conti.xlsx", "Archivio/Conti.xlsx");
    leave();
    await settle();
    expect(cards()[0]!.dataset.cardState).toBe("row");
    expect(cards()[0]!.querySelector<HTMLElement>(".live-card-name")!.title).toBe("Archivio/Conti.xlsx");
  });

  it("se l'indice non risponde non si dice mancante un file che c'è", async () => {
    const { cards, leave, breakIndex } = rig("Prima\n\n![[Conti.xlsx|row]]\n\nDopo\n");
    await settle();
    breakIndex(true);
    leave();
    await settle();
    expect(cards()[0]!.dataset.cardState).toBe("row");
  });
});

describe("«Scegli di nuovo» dentro una colonna", () => {
  it("riscrive la parte nell'embed di quella scheda, in un passo d'annullamento", async () => {
    const text = "Prima\n\n> [!columns]\n> > [!column]\n> > ![[Uno.xlsx#A1:B2]]\n>\n> > [!column]\n> > ![[Due.xlsx#A1:B2|due]]\n\nDopo\n";
    const { contexts, view } = rig(text);
    await settle();
    const second = contexts.find((context) => context.path === "Due.xlsx")!;
    second.choosePart!("Totali");
    const after = text.replace("Due.xlsx#A1:B2", "Due.xlsx#Totali");
    expect(view.state.doc.toString()).toBe(after);
    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(text);
  });
});
