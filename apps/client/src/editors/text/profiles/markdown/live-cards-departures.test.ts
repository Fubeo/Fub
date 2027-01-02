// @vitest-environment happy-dom
// Le schede senza la vista di una specie (una riga, un passo di PDF, un
// formato che nessuno mostra) si accorgono da sé che il loro file se n'è
// andato; un file perso o un indice muto non si confondono; «Scegli di nuovo» e
// «Ritrova…» dicono quando un nome non si scrive; e la nota che si blocca e si
// sblocca cambia ciò che le sue schede possono fare.
import { afterEach, describe, expect, it, vi } from "vitest";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import type { CardContext, CardKind } from "../../../core/cards/contract";
import { LiveCards, type LiveCardKit } from "./live-cards";
import { notify } from "../../../../ui/notify";
import { mountMarkdownSurface } from "./surface";

vi.mock("../../../../ui/notify", async (actual) => ({ ...(await actual<object>()), notify: vi.fn() }));

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
  vi.mocked(notify).mockClear();
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

/// `pick`: il file che la persona sceglie con «Ritrova…». Un foglio la cui
/// parte comincia per «Perso» si mostra come parte che non c'è più.
function rig(text: string, pick: string | null = null, readOnly = false) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const contexts: CardContext[] = [];
  const entered: string[] = [];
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
        mount: (_node: unknown, host: HTMLElement, _mode: unknown, context: CardContext) => {
          contexts.push(context);
          const box = document.createElement("div");
          const lost = context.subpath?.startsWith("#Perso") === true;
          box.dataset.cardState = lost ? "lost" : "content";
          // Come la scheda di foglio: il pulsante c'è se la nota si scrive.
          if (lost && context.choosePart) box.append(document.createElement("button"));
          host.append(box);
          return {
            setMode: () => {},
            destroy: () => {},
            enter: () => { entered.push("entra"); },
            edit: () => { entered.push("scrive"); return true; },
            leave: () => { entered.push("esce"); },
          };
        },
      },
    } as unknown as LiveCardKit["registry"],
    snapshots: {} as LiveCardKit["snapshots"],
    editors: { open: async () => null },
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
      pick: async () => pick,
    },
  });
  if (readOnly) surface.setReadOnly(true);
  surface.buffer.setDoc(text);
  closers.push(() => {
    surface.destroy();
    parent.remove();
  });
  return {
    surface,
    contexts,
    entered,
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

describe("un file perso e un indice che non risponde", () => {
  it("aprendo la nota un errore dell'indice non dice «File mancante», e la scheda riprova", async () => {
    const { view, cards, arrive, breakIndex } = rig("Prima\n\nDopo\n");
    breakIndex(true);
    view.dispatch({ changes: { from: 7, insert: "![[Conti.xlsx]]\n\n" } });
    await settle();
    expect(cards()[0]!.dataset.cardState).not.toBe("missing");
    expect(cards()[0]!.textContent).toContain("l'indice non risponde");
    expect(cards()[0]!.querySelector("[data-live-card-action]")).toBeNull();

    breakIndex(false);
    arrive();
    await settle();
    expect(cards()[0]!.dataset.cardState).toBe("view");
  });

  it("la scheda di un file che se n'è andato non apre e non annota il percorso di prima", async () => {
    const opened: string[] = [];
    let context: CardContext | null = null;
    let found: string | null = "Archivio/Conti.xlsx";
    const kit = {
      registry: { rendererFor: () => ({ kind: "sheet", mount: (_n: unknown, _h: unknown, _m: unknown, given: CardContext) => {
        context = given;
        return { setMode: () => {}, destroy: () => {} };
      } }) },
      snapshots: {},
      kindOf: () => "sheet",
      maxLive: 40,
    } as unknown as LiveCardKit;
    const cards = new LiveCards({
      port: {
        load: async () => kit,
        resolve: async () => found,
        arrivals: () => () => {},
        departures: () => () => {},
        open: (path) => opened.push(path),
      },
      hostDoc: () => "Note.md",
      editable: () => true,
      boards: { taken: async () => false, create: async () => {} },
    });
    closers.push(() => cards.destroy());
    const card = cards.mount({ page: "Conti.xlsx", subpath: null, alias: null });
    await settle();
    expect(cards.canAnnotate(card)).toBe(true);

    found = null;
    context!.missing();
    expect(card.state).toBe("missing");
    expect(cards.canAnnotate(card)).toBe(false);
    card.open();
    await settle();
    expect(opened).toEqual(["Conti.xlsx"]);
  });
});

describe("un nome che un collegamento non sa scrivere", () => {
  it("«Ritrova…» su un file col «#» lo dice e lascia la nota com'era", async () => {
    const text = "Prima\n\n![[Conti.xlsx#Budget|640x300]]\n\nDopo\n";
    const { view, places, cards } = rig("Prima\n\nDopo\n", "Archivio/Conti #2.xlsx");
    places.set("Conti.xlsx", null);
    view.dispatch({ changes: { from: 7, insert: "![[Conti.xlsx#Budget|640x300]]\n\n" } });
    await settle();
    cards()[0]!.querySelector<HTMLElement>('[data-live-card-action="relink"]')!.click();
    await settle();
    expect(view.state.doc.toString()).toBe(text);
    expect(vi.mocked(notify).mock.calls).toEqual([[expect.stringContaining("Archivio/Conti #2.xlsx"), "guasto"]]);
  });

  it("«Scegli di nuovo» su una parte col «#» lo dice e lascia la nota com'era", async () => {
    const text = "Prima\n\n![[Conti.xlsx#Perso]]\n\nDopo\n";
    const { view, contexts } = rig(text);
    await settle();
    contexts[0]!.choosePart!("'Conti #2'");
    expect(view.state.doc.toString()).toBe(text);
    expect(vi.mocked(notify).mock.calls).toEqual([[expect.stringContaining("'Conti #2'"), "guasto"]]);
  });
});

describe("la nota si blocca e si sblocca con le schede già a schermo", () => {
  it("bloccata: la scheda attiva esce dalla scrittura, e da lì non si scrive", async () => {
    const { surface, contexts, entered, cards } = rig("Prima\n\n![[Conti.xlsx]]\n\nDopo\n");
    await settle();
    expect(contexts[0]!.editors).toBeDefined();
    cards()[0]!.querySelector<HTMLElement>(".live-card-body")!.click();
    expect(entered).toEqual(["entra", "scrive"]);

    surface.setReadOnly(true);
    expect(entered).toEqual(["entra", "scrive", "esce"]);
    expect(cards()[0]!.dataset.cardActive).toBeUndefined();
    expect(contexts[0]!.editors).toBeUndefined();
    expect(contexts[0]!.choosePart).toBeUndefined();
    expect(cards()[0]!.dataset.cardResizable).toBeUndefined();

    // Si guarda ancora: attiva, ma senza scrivere.
    cards()[0]!.querySelector<HTMLElement>(".live-card-body")!.click();
    expect(entered.slice(3)).toEqual(["entra"]);
  });

  it("sbloccata: la stessa scheda torna a scrivere, senza rimontarsi", async () => {
    const { surface, contexts, entered, cards } = rig("Prima\n\n![[Conti.xlsx]]\n\nDopo\n", null, true);
    await settle();
    expect(contexts[0]!.editors).toBeUndefined();
    surface.setReadOnly(false);
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.editors).toBeDefined();
    expect(cards()[0]!.dataset.cardResizable).toBe("true");
    cards()[0]!.querySelector<HTMLElement>(".live-card-body")!.click();
    expect(entered).toEqual(["entra", "scrive"]);
  });

  it("«File mancante» e la parte persa prendono e perdono i loro gesti", async () => {
    const { surface, places, view, cards } = rig("Prima\n\nDopo\n", null, true);
    places.set("Via.xlsx", null);
    view.dispatch({ changes: { from: 7, insert: "![[Via.xlsx]]\n\n![[Conti.xlsx#Perso]]\n\n" } });
    await settle();
    const buttons = (): number[] => cards().map((card) => card.querySelectorAll(".live-card-body button").length);
    expect(buttons()).toEqual([0, 0]);
    surface.setReadOnly(false);
    await settle();
    expect(buttons()).toEqual([2, 1]);
    surface.setReadOnly(true);
    await settle();
    expect(buttons()).toEqual([0, 0]);
  });
});

describe("la testata e il menu dicono ciò che la scheda fa", () => {
  it("a tutta pagina segue l'altezza della nota finché è a tutta pagina", async () => {
    const { view, cards } = rig("Prima\n\n![[Conti.xlsx]]\n\nDopo\n");
    await settle();
    const watched = new Map<Element, () => void>();
    vi.stubGlobal("ResizeObserver", class {
      readonly #on: Element[] = [];
      readonly #call: () => void;
      constructor(call: () => void) { this.#call = call; }
      observe(element: Element): void { this.#on.push(element); watched.set(element, this.#call); }
      unobserve(): void {}
      disconnect(): void { for (const element of this.#on) watched.delete(element); }
    });
    try {
      let height = 600;
      Object.defineProperty(view.scrollDOM, "clientHeight", { configurable: true, get: () => height });
      const card = cards()[0]!;
      const button = card.querySelector<HTMLButtonElement>(".live-card-full")!;
      const shown = (): string => card.style.getPropertyValue("--live-card-full");
      button.click();
      expect(shown()).toBe("600px");
      height = 400;
      watched.get(view.scrollDOM)!();
      expect(shown()).toBe("400px");
      button.click();
      expect([shown(), card.dataset.cardFull, watched.has(view.scrollDOM)]).toEqual(["", undefined, false]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["![[Conti.xlsx]]", true],
    ["![[Conti.xlsx|row]]", false],
    ["![[dati.zip]]", false],
  ])("il menu del blocco di %s offre «Attiva»: %s", async (embed, offered) => {
    const { surface, view } = rig(`Prima\n\n${embed}\n\nDopo\n`);
    await settle();
    // happy-dom non impagina: il punto del clic destro cade sull'embed.
    vi.spyOn(view, "posAtCoords").mockReturnValue(8);
    const items = surface.blockGroup!({ x: 1, y: 1 })!.items;
    expect(items.some((entry) => typeof entry !== "string" && entry.id === "markdown.card.activate")).toBe(offered);
  });
});
