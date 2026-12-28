// Il modello di layout (§1.2), provato senza DOM.
//
// Qui non si prova che i riquadri si disegnino — quello lo si vede aprendo
// l'app — si prova ciò che è **una decisione**: cosa succede all'albero quando
// si chiude un riquadro, quale linguetta prende il posto di quella chiusa, e cosa si
// fa di un file di stato che dice una cosa che non si può disegnare. Sono le
// tre cose che, sbagliate, si manifestano come «la finestra è strana» tre avvii
// dopo, cioè nel modo più difficile da ricondurre alla causa.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyChromePrefs, CHROME_PANES_MAX_KEY } from "./chrome-prefs";
import {
  setLook,
  openIn,
  openViewIn,
  activateTab,
  goToTab,
  recentTabs,
  loadLayout,
  closePane,
  closeTab,
  focusPane,
  mintPaneId,
  split,
  activeDoc,
  documents,
  layout,
  defaultLayout,
  panesWithDoc,
  panes,
  parseLayout,
  rename,
  activeTab,
  removeEverywhere,
  normalizedSizes,
  setSplitSizes,
  setMode,
  setPaneLink,
  setPinnedTab,
  setTabOverride,
  setTabStack,
  splitWithTab,
  sameOverride,
  tabOverride,
  moveTabToPane,
  reopenClosedTab,
  goBack,
  goForward,
  type Layout,
  type Tab,
  type SplitNode,
} from "./layout";
import { on, settleStateWrites, state } from "./store";

const viewState = vi.fn();
const setViewState = vi.fn();

vi.mock("../host/ipc", () => ({
  api: {
    viewState: (...args: unknown[]) => viewState(...args),
    setViewState: (...args: unknown[]) => setViewState(...args),
  },
}));

beforeEach(() => {
  viewState.mockReset();
  setViewState.mockReset();
  setViewState.mockResolvedValue(undefined);
});

/// Un layout di lavoro isolato: le funzioni prendono tutte il layout come
/// ultimo argomento apposta, così una prova non dipende da quella prima.
function newItem(): Layout {
  return defaultLayout();
}

describe("l'albero dei riquadri", () => {
  it("nasce con un riquadro solo, che si chiama main", () => {
    const l = newItem();
    expect(panes(l)).toEqual(["main"]);
    expect(l.focus).toBe("main");
  });

  // `main` resta il primo per sempre: è l'id che finisce nel `ViewContext`
  // pubblicato e nell'esemplare delle view (0037), cioè è già scritto in file
  // di stato esistenti.
  it("i riquadri nuovi prendono il primo nome libero, e main non si tocca", () => {
    const l = newItem();
    expect(split("main", "row", l)).toBe("pane-2");
    expect(split("main", "row", l)).toBe("pane-3");
    expect(panes(l)).toEqual(["main", "pane-3", "pane-2"]);
    closePane("pane-2", l);
    // Il primo libero e non un contatore che sale: un contatore persistito che
    // si disallinea dall'albero conia un id che esiste già.
    expect(mintPaneId(l)).toBe("pane-2");
  });

  // Tre riquadri in fila sono tre figli di un nodo, non due nodi con due figli
  // ciascuno — e la differenza si vede chiudendone uno.
  it("dividere nello stesso verso allarga la fila invece di annidare", () => {
    const l = newItem();
    split("main", "row", l);
    split("main", "row", l);
    expect(l.tree).toEqual({
      k: "split",
      dir: "row",
      children: [
        { k: "leaf", pane: "main" },
        { k: "leaf", pane: "pane-3" },
        { k: "leaf", pane: "pane-2" },
      ],
    });
  });

  // Una divisione con un figlio solo non è una divisione: è quel figlio, con un
  // livello di indirezione che al prossimo split deciderebbe il verso sbagliato.
  it("chiudere un riquadro pota la divisione che non divide più niente", () => {
    const l = newItem();
    split("main", "row", l);
    expect(closePane("pane-2", l)).toBe(true);
    expect(l.tree).toEqual({ k: "leaf", pane: "main" });
    expect(l.focus).toBe("main");
  });

  // «Chiudi l'ultimo riquadro» vorrebbe dire «chiudi la finestra», che è un
  // altro comando e di un altro modulo. Una finestra senza riquadri non è uno
  // stato che si possa disegnare.
  it("l'ultimo riquadro non si chiude", () => {
    const l = newItem();
    expect(closePane("main", l)).toBe(false);
    expect(panes(l)).toEqual(["main"]);
  });

  // Chiudere un riquadro chiude le sue schede: anche la scheda che c'era solo
  // lì deve poter tornare con `Mod-Shift-t`, come quella chiusa con la ×.
  it("le schede di un riquadro chiuso si riaprono, l'attiva per prima (IMP-018)", () => {
    const drain = newItem();
    while (reopenClosedTab(drain));
    const l = newItem();
    openIn("main", "index.md", l);
    const right = split("main", "row", l)!;
    openIn(right, "Nota A.md", l);
    openIn(right, "Nota B.md", l);
    activateTab(right, 0, l);
    expect(closePane(right, l)).toBe(true);
    expect(l.panes.main.tabs.map((tab) => tab.k === "doc" && tab.doc)).toEqual(["index.md"]);

    expect(reopenClosedTab(l)).toBe(true);
    expect(activeDoc("main", l)).toBe("Nota A.md");
    expect(reopenClosedTab(l)).toBe(true);
    expect(activeDoc("main", l)).toBe("Nota B.md");
    expect(documents(l.panes.main).sort()).toEqual(["Nota A.md", "Nota B.md", "index.md"]);
  });

  it("un riquadro nuovo eredita le modalità di chi lo ha generato", () => {
    const l = newItem();
    setMode("main", "text", "reading", l);
    setMode("main", "canvas", "source", l);
    const newItemId = split("main", "col", l)!;
    expect(l.panes[newItemId].modes).toEqual({ text: "reading", canvas: "source" });
    // Una copia, non lo stesso oggetto: cambiare modalità a destra non la
    // cambia a sinistra.
    setMode(newItemId, "text", "source", l);
    expect(l.panes.main.modes.text).toBe("reading");
  });

  // Gli id valgono dentro la famiglia: il `source` della tela non è quello
  // del testo, e sceglierne uno non tocca l'altro.
  it("la modalità si ricorda per famiglia di superfici", () => {
    const l = newItem();
    setMode("main", "text", "source", l);
    setMode("main", "canvas", "canvas", l);
    expect(l.panes.main.modes).toEqual({ text: "source", canvas: "canvas" });
  });
});

describe("le tab di un riquadro", () => {
  it("aprire una nota già aperta ci si sposta sopra, non ne apre una seconda", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openIn("main", "b.md", l);
    openIn("main", "a.md", l);
    expect(documents(l.panes.main)).toEqual(["a.md", "b.md"]);
    expect(activeDoc("main", l)).toBe("a.md");
  });

  // Quella a sinistra, com'è in ogni editor a schede.
  it("chiudendo la tab davanti prende il posto quella a sinistra", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openIn("main", "b.md", l);
    openIn("main", "c.md", l);
    closeTab("main", 2, l);
    expect(activeDoc("main", l)).toBe("b.md");
    closeTab("main", 0, l);
    // L'attivo era in 1 ed è sceso a 0 insieme a lui: senza il ricalcolo si
    // guarderebbe la nota sbagliata, che è il difetto che non lancia mai.
    expect(activeDoc("main", l)).toBe("b.md");
  });

  it("chiudere l'ultima tab lascia il riquadro vuoto, non lo chiude", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    closeTab("main", 0, l);
    expect(panes(l)).toEqual(["main"]);
    expect(activeDoc("main", l)).toBeNull();
  });

  // L'identità è il path (0043), e un rename non guarda chi sta guardando.
  it("un rename segue in tutti i riquadri", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    const secondPane = split("main", "row", l)!;
    openIn(secondPane, "a.md", l);
    rename("a.md", "note/a.md", l);
    expect(panesWithDoc("note/a.md", l).sort()).toEqual(["main", secondPane].sort());
    expect(panesWithDoc("a.md", l)).toEqual([]);
  });

  it("una nota cancellata sparisce da ogni riquadro", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    const secondPane = split("main", "row", l)!;
    openIn(secondPane, "a.md", l);
    removeEverywhere("a.md", l);
    expect(panesWithDoc("a.md", l)).toEqual([]);
  });

  // Il conto è il presidio, e guarda la porta: ogni `cambiato()` è un
  // `set_view_state`, cioè un `fsync` dall'altra parte dell'IPC (§25.6 misura
  // 2,5–5 ms l'uno). Chiudere N linguetta è **un** gesto e deve costare **una**
  // scrittura, non una per riquadro. Rosso con la forma di prima: cinque.
  it("una nota aperta in cinque riquadri se ne va con una scrittura sola", async () => {
    applyChromePrefs([
      {
        spec: {
          key: CHROME_PANES_MAX_KEY,
          label: "",
          description: "",
          group: "Interfaccia",
          scope: "machine",
          kind: { kind: "number", default: 4, min: 2, max: 8 },
          program_writable: false,
        },
        value: 5,
        source: "machine",
      },
    ]);
    try {
      const l = newItem();
      openIn("main", "a.md", l);
      for (let i = 0; i < 4; i++) openIn(split("main", "row", l)!, "a.md", l);
      expect(panesWithDoc("a.md", l)).toHaveLength(5);
      setViewState.mockClear();

      removeEverywhere("a.md", l);

      // Le scritture passano dalla coda di `scriviStato` (che le coalesce per
      // chiave), e il conto si guarda a lavoro partito, non nel momento in cui è
      // stato chiesto. Le cinque aperture di sopra e la chiusura di qui sono
      // comunque **una** scrittura sola: la coda fonde ciò che è ancora in
      // attesa. Quattro giri di microtask, perché la catena della coda si riarma
      // solo a lavoro risolto.
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
      expect(panesWithDoc("a.md", l)).toEqual([]);
      expect(setViewState.mock.calls.map((c) => c[0])).toEqual(["layout"]);
    } finally {
      applyChromePrefs([]);
    }
  });

  // Il verso opposto, perché un conto che va a uno è indistinguibile da un
  // conto che va a zero: se non c'era niente da togliere non si scrive niente.
  it("togliere una nota che nessun riquadro teneva non scrive", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    setViewState.mockClear();
    removeEverywhere("b.md", l);
    expect(setViewState).not.toHaveBeenCalled();
  });

  it("attivare una tab che non c'è non fa niente", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    activateTab("main", 7, l);
    expect(activeDoc("main", l)).toBe("a.md");
  });

  it("una tab si raggiunge per posizione, e l'ultima per nome", () => {
    const l = newItem();
    for (const doc of ["a.md", "b.md", "c.md"]) openIn("main", doc, l);
    expect(goToTab("main", 0, l)).toBe(true);
    expect(activeDoc("main", l)).toBe("a.md");
    expect(goToTab("main", "last", l)).toBe(true);
    expect(activeDoc("main", l)).toBe("c.md");
    // Già lì, o una posizione che non c'è: niente da fare, e lo si dice.
    expect(goToTab("main", "last", l)).toBe(false);
    expect(goToTab("main", 7, l)).toBe(false);
    expect(activeDoc("main", l)).toBe("c.md");
  });

  it("l'ordine d'uso parte dall'attiva e segue le schede lasciate per ultime", () => {
    const l = newItem();
    for (const doc of ["a.md", "b.md", "c.md", "d.md"]) openIn("main", doc, l);
    activateTab("main", 1, l);
    activateTab("main", 0, l);
    // Attiva a, prima b, prima ancora d; c era stata lasciata prima di d.
    expect(recentTabs("main", l)).toEqual([0, 1, 3, 2]);
    expect(recentTabs("nessuno", l)).toEqual([]);
  });
});

// La §3.3: una linguetta può essere una **view** e non un documento. Le prove qui
// sotto guardano la cosa che si romperebbe in silenzio — un path e una view che
// si confondono — più che il fatto che una linguetta in più si apra.
describe("una tab che non è un documento", () => {
  it("una view sta accanto alle note e non è una di loro", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openViewIn("main", "graph", l);
    expect(l.panes.main.tabs).toEqual([
      { k: "doc", doc: "a.md" },
      { k: "view", view: "graph" },
    ]);
    // La domanda «quale nota sta mostrando questo riquadro» ha una risposta
    // sola, e con il grafo davanti è «nessuna». È ciò che rende `doc: null` nel
    // `ViewContext` uno stato già previsto invece di un campo nuovo.
    expect(activeDoc("main", l)).toBeNull();
    expect(documents(l.panes.main)).toEqual(["a.md"]);
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
  });

  it("aprire due volte la stessa view ci si sposta sopra", () => {
    const l = newItem();
    openViewIn("main", "graph", l);
    openIn("main", "a.md", l);
    openViewIn("main", "graph", l);
    expect(l.panes.main.tabs).toHaveLength(2);
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
  });

  // IMP-114: il grafo nel primo riquadro, una nota aperta dal grafo nel
  // riquadro accanto (che prende il fuoco), poi il pulsante Graph della rail.
  // Prima nasceva un secondo grafo nel riquadro col fuoco.
  it("la view aperta in un altro riquadro prende il fuoco invece di raddoppiare", () => {
    const l = newItem();
    openIn("main", "index.md", l);
    openViewIn("main", "graph", l);
    const right = split("main", "row", l)!;
    focusPane(right, l);
    openIn(right, "Alpha CRLF.md", l);
    openIn(right, "index.md", l);
    openViewIn(right, "graph", l);
    const graphs = panes(l).flatMap((id) => l.panes[id]!.tabs).filter((tab) => tab.k === "view");
    expect(graphs).toEqual([{ k: "view", view: "graph" }]);
    expect(l.focus).toBe("main");
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
    expect(l.panes[right]!.tabs).toEqual([
      { k: "doc", doc: "Alpha CRLF.md" },
      { k: "doc", doc: "index.md" },
    ]);
  });

  /// Le view di tutta la finestra, riquadro per riquadro.
  function viewsOf(l: Layout): Tab[] {
    return panes(l).flatMap((id) => l.panes[id]!.tabs).filter((tab) => tab.k === "view");
  }

  // IMP-114, seguito: Indietro passa da `goBack` e non da `openViewIn`. Il
  // grafo è stato trascinato nell'altro riquadro, ma la cronologia di quello
  // da cui veniva lo ricorda ancora: Indietro lo rimetteva lì, accanto al
  // primo.
  it("Indietro verso una view che sta in un altro riquadro porta il fuoco lì", () => {
    const l = newItem();
    openIn("main", "index.md", l);
    const right = split("main", "row", l)!;
    openViewIn(right, "graph", l);
    openIn(right, "Alpha CRLF.md", l);
    const graph = l.panes[right]!.tabs.findIndex((tab) => tab.k === "view");
    expect(moveTabToPane(right, graph, "main", l)).toBe(true);
    focusPane(right, l);

    expect(goBack(right, l)).toBe(true);
    expect(viewsOf(l)).toEqual([{ k: "view", view: "graph" }]);
    expect(l.focus).toBe("main");
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
    expect(activeDoc(right, l)).toBe("Alpha CRLF.md");
  });

  it("Avanti verso una view che sta in un altro riquadro porta il fuoco lì", () => {
    const l = newItem();
    openIn("main", "index.md", l);
    const right = split("main", "row", l)!;
    openIn(right, "Alpha CRLF.md", l);
    openViewIn(right, "graph", l);
    expect(goBack(right, l)).toBe(true);
    // Il grafo resta nel futuro del riquadro di destra, e intanto lo si
    // chiude lì e lo si apre nel primo.
    closeTab(right, l.panes[right]!.tabs.findIndex((tab) => tab.k === "view"), l);
    openViewIn("main", "graph", l);
    activateTab("main", 0, l);
    focusPane(right, l);

    expect(goForward(right, l)).toBe(true);
    expect(viewsOf(l)).toEqual([{ k: "view", view: "graph" }]);
    expect(l.focus).toBe("main");
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
    expect(activeDoc(right, l)).toBe("Alpha CRLF.md");
  });

  it("riaprire la scheda chiusa di una view aperta altrove porta il fuoco lì", () => {
    const drain = newItem();
    while (reopenClosedTab(drain));
    const l = newItem();
    openIn("main", "index.md", l);
    const right = split("main", "row", l)!;
    openIn(right, "Alpha CRLF.md", l);
    openViewIn(right, "graph", l);
    closeTab(right, l.panes[right]!.tabs.findIndex((tab) => tab.k === "view"), l);
    openViewIn("main", "graph", l);
    activateTab("main", 0, l);
    focusPane(right, l);

    expect(reopenClosedTab(l)).toBe(true);
    expect(viewsOf(l)).toEqual([{ k: "view", view: "graph" }]);
    expect(l.focus).toBe("main");
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
    expect(l.panes[right]!.tabs).toEqual([{ k: "doc", doc: "Alpha CRLF.md" }]);
  });

  // Un rename è un fatto dei documenti: una view che si chiamasse come una nota
  // non deve seguirlo. È il caso che un elenco di stringhe avrebbe sbagliato.
  it("un rename non tocca le view", () => {
    const l = newItem();
    openViewIn("main", "a.md", l);
    openIn("main", "a.md", l);
    rename("a.md", "b.md", l);
    expect(l.panes.main.tabs).toEqual([
      { k: "view", view: "a.md" },
      { k: "doc", doc: "b.md" },
    ]);
  });

  it("una nota cancellata non porta via la view omonima", () => {
    const l = newItem();
    openViewIn("main", "a.md", l);
    openIn("main", "a.md", l);
    removeEverywhere("a.md", l);
    expect(l.panes.main.tabs).toEqual([{ k: "view", view: "a.md" }]);
  });

  // `OpenView` porta gli argomenti dell'istanza: stanno sulla linguetta, così
  // il riquadro li ridà al kernel a ogni disegno e dopo un riavvio.
  it("una view aperta con argomenti li tiene sulla linguetta", () => {
    const l = newItem();
    openViewIn("main", "links", l, { doc: "a.md" });
    expect(activeTab("main", l)).toEqual({ k: "view", view: "links", params: { doc: "a.md" } });
    // Senza argomenti (o con `null`) la linguetta non ne ha.
    openViewIn("main", "graph", l, null);
    expect(activeTab("main", l)).toEqual({ k: "view", view: "graph" });
  });

  it("riaprire la view con altri argomenti la riporta su quelli, senza una seconda linguetta", () => {
    const l = newItem();
    openViewIn("main", "links", l, { doc: "a.md" });
    openIn("main", "b.md", l);
    openViewIn("main", "links", l, { doc: "b.md" });
    expect(l.panes.main.tabs).toEqual([
      { k: "view", view: "links", params: { doc: "b.md" } },
      { k: "doc", doc: "b.md" },
    ]);
    expect(l.panes.main.active).toBe(0);
    // Riaprirla senza argomenti ci si sposta sopra e tiene i suoi.
    openIn("main", "b.md", l);
    openViewIn("main", "links", l);
    expect(activeTab("main", l)).toEqual({ k: "view", view: "links", params: { doc: "b.md" } });
  });

  it("appuntare, raggruppare e rileggere non perdono gli argomenti", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openViewIn("main", "links", l, { doc: "a.md" });
    setPinnedTab("main", 1, true, l);
    expect(l.panes.main.tabs[0]).toEqual({ k: "view", view: "links", params: { doc: "a.md" }, pinned: true });
    setTabStack("main", 0, "ricerca", l);
    expect(l.panes.main.tabs[0]).toEqual({
      k: "view",
      view: "links",
      params: { doc: "a.md" },
      pinned: true,
      stack: "ricerca",
    });
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it("un riquadro collegato segue anche gli argomenti nuovi", () => {
    const l = newItem();
    split("main", "row", l);
    const [left, right] = panes(l);
    setPaneLink(left!, "coppia", l);
    setPaneLink(right!, "coppia", l);
    openViewIn(left!, "links", l, { doc: "a.md" });
    openViewIn(left!, "links", l, { doc: "b.md" });
    expect(activeTab(right!, l)).toEqual({ k: "view", view: "links", params: { doc: "b.md" } });
  });

  it("all'annuncio il riquadro collegato ha già la linguetta nuova", () => {
    const l = newItem();
    split("main", "row", l);
    const [left, right] = panes(l);
    setPaneLink(left!, "coppia", l);
    setPaneLink(right!, "coppia", l);
    const seen: (string | null)[] = [];
    const off = on("layout", () => seen.push(activeDoc(right!, l)));
    openIn(left!, "a.md", l);
    off();
    expect(seen).toEqual(["a.md"]);
  });
});

// La superficie scelta per una linguetta (ADR 0203): un disegno guardato come
// sorgente. È una vista e non un'identità, e ogni gesto che copia, sposta o
// ricostruisce una linguetta la tiene o la lascia **apposta**: queste prove
// dicono quale delle due, gesto per gesto.
describe("la superficie scelta per una linguetta", () => {
  const SVG = { family: "text", profile: "svg" } as const;

  it("si sceglie e si toglie sostituendo la linguetta, senza cronologia", async () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    openIn("main", "b.svg", l);
    const before = l.panes.main.tabs[1];
    const history = structuredClone(l.panes.main.history);
    setViewState.mockClear();

    setTabOverride("main", 1, SVG, l);

    expect(l.panes.main.tabs[1]).toEqual({ k: "doc", doc: "b.svg", override: SVG });
    // Un oggetto nuovo: è così che il riquadro si accorge del cambio.
    expect(l.panes.main.tabs[1]).not.toBe(before);
    expect(l.panes.main.history).toEqual(history);
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(setViewState.mock.calls.map((c) => c[0])).toEqual(["layout"]);

    setTabOverride("main", 1, null, l);
    expect(l.panes.main.tabs[1]).toEqual({ k: "doc", doc: "b.svg" });
  });

  it("scegliere quella che c'è già, o scegliere su una view, non scrive", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    openViewIn("main", "graph", l);
    setTabOverride("main", 0, SVG, l);
    setViewState.mockClear();
    setTabOverride("main", 0, { family: "text", profile: "svg" }, l);
    setTabOverride("main", 1, SVG, l);
    setTabOverride("main", 9, SVG, l);
    expect(setViewState).not.toHaveBeenCalled();
    expect(l.panes.main.tabs[1]).toEqual({ k: "view", view: "graph" });
  });

  it("non fa parte dell'identità: riaprire il documento torna sulla stessa linguetta", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    setTabOverride("main", 0, SVG, l);
    openIn("main", "b.md", l);
    openIn("main", "a.svg", l);
    expect(l.panes.main.tabs).toHaveLength(2);
    expect(activeTab("main", l)).toEqual({ k: "doc", doc: "a.svg", override: SVG });
  });

  it("appuntare, raggruppare e rinominare la tengono, in una copia", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    setTabOverride("main", 0, SVG, l);
    setPinnedTab("main", 0, true, l);
    setTabStack("main", 0, "disegni", l);
    expect(l.panes.main.tabs[0]).toEqual({ k: "doc", doc: "a.svg", pinned: true, stack: "disegni", override: SVG });
    rename("a.svg", "arte/a.svg", l);
    const renamed = l.panes.main.tabs[0];
    expect(renamed).toEqual({ k: "doc", doc: "arte/a.svg", pinned: true, stack: "disegni", override: SVG });
    expect(tabOverride(renamed)).not.toBe(SVG);
  });

  it("spostarla in un altro riquadro, chiuderla e riaprirla la tengono", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    const right = split("main", "row", l)!;
    openIn("main", "b.md", l);
    setTabOverride("main", 0, SVG, l);
    expect(moveTabToPane("main", 0, right, l)).toBe(true);
    expect(activeTab(right, l)).toEqual({ k: "doc", doc: "a.svg", override: SVG });

    closeTab(right, l.panes[right].active, l);
    expect(reopenClosedTab(l)).toBe(true);
    expect(activeTab(right, l)).toEqual({ k: "doc", doc: "a.svg", override: SVG });
  });

  it("portata su una linguetta di un altro riquadro cade al posto detto e lì diventa l'attiva (UX-044)", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openIn("main", "b.md", l);
    const right = split("main", "row", l)!;
    openIn(right, "c.md", l);
    openIn(right, "d.md", l);
    const docs = (pane: string) => l.panes[pane]!.tabs.map((tab) => (tab.k === "doc" ? tab.doc : tab.k));
    const before = docs(right);
    expect(moveTabToPane("main", 0, right, l, 0)).toBe(true);
    expect(docs(right)).toEqual(["a.md", ...before]);
    expect(activeTab(right, l)).toMatchObject({ k: "doc", doc: "a.md" });
    // Un posto che non regge vale «in fondo», come senza posto.
    expect(moveTabToPane("main", 0, right, l, 99)).toBe(true);
    expect(docs(right)).toEqual(["a.md", ...before, "b.md"]);
    expect(l.panes[right]!.active).toBe(docs(right).length - 1);
  });

  it("la cronologia ricorda la linguetta com'era, anche dopo averla chiusa", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    setTabOverride("main", 0, SVG, l);
    openIn("main", "b.md", l);
    closeTab("main", 0, l);
    expect(goBack("main", l)).toBe(true);
    expect(activeTab("main", l)).toEqual({ k: "doc", doc: "a.svg", override: SVG });
  });

  // Il disegno a sinistra col suo sorgente a destra è la disposizione per cui
  // si divide e ci si collega: la linguetta che nasce lì si apre sulla
  // superficie del registro.
  it("dividere e i riquadri collegati aprono senza", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    setTabOverride("main", 0, SVG, l);
    const right = split("main", "row", l)!;
    openIn(right, activeDoc("main", l)!, l);
    expect(activeTab(right, l)).toEqual({ k: "doc", doc: "a.svg" });

    setPaneLink("main", "coppia", l);
    setPaneLink(right, "coppia", l);
    openIn("main", "c.svg", l);
    setTabOverride("main", l.panes.main.active, SVG, l);
    expect(activeTab(right, l)).toEqual({ k: "doc", doc: "c.svg" });
  });

  it("si rilegge, e una scelta rovinata cade da sola senza costare la linguetta", () => {
    const l = newItem();
    openIn("main", "a.svg", l);
    setTabOverride("main", 0, SVG, l);
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);

    const withOverride = (override: unknown) =>
      parseLayout({
        tree: { k: "leaf", pane: "main" },
        panes: { main: { tabs: [{ k: "doc", doc: "a.svg", pinned: true, override }], active: 0 } },
        focus: "main",
      })?.panes.main.tabs[0];
    for (const broken of [null, "text", 42, [], {}, { family: "" }, { family: " " }, { family: 3 },
      { family: "text", profile: "" }, { family: "text", profile: 7 }, { profile: "svg" }]) {
      expect(withOverride(broken)).toEqual({ k: "doc", doc: "a.svg", pinned: true });
    }
    expect(withOverride({ family: " text ", profile: " svg " })).toEqual({
      k: "doc", doc: "a.svg", pinned: true, override: SVG,
    });
    // Una chiave che una shell successiva aggiungesse non rovina la scelta.
    expect(withOverride({ family: "text", future: true })).toEqual({
      k: "doc", doc: "a.svg", pinned: true, override: { family: "text" },
    });
    // Una view non ne ha: la chiave si ignora.
    expect(parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { tabs: [{ k: "view", view: "graph", override: SVG }], active: 0 } },
      focus: "main",
    })?.panes.main.tabs[0]).toEqual({ k: "view", view: "graph" });
  });

  it("due scelte sono la stessa per famiglia e profilo", () => {
    expect(sameOverride(null, null)).toBe(true);
    expect(sameOverride(SVG, null)).toBe(false);
    expect(sameOverride({ family: "text" }, { family: "text" })).toBe(true);
    // Assente non vale come la predefinita: quale sia lo sa il registro.
    expect(sameOverride({ family: "text" }, { family: "text", profile: "plain-text" })).toBe(false);
    expect(sameOverride(SVG, { family: "text", profile: "svg" })).toBe(true);
  });
});

// Il file si apre con un editor di testo — è la promessa fatta alle
// impostazioni nella 0036 — quindi ci si può trovare dentro qualunque cosa. La
// regola di `store.ts`: assente non è un errore, e un valore che non regge la
// forma vale come nessun valore. Si riparte dal default invece di aprire una
// finestra in uno stato che non esiste.
describe("rileggere la finestra com'era", () => {
  it("assente non è un errore", () => {
    expect(parseLayout(null)).toBeNull();
    expect(parseLayout("un layout")).toBeNull();
  });

  it("ritrova ciò che aveva salvato", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    openViewIn("main", "graph", l);
    split("main", "col", l);
    const reread = parseLayout(JSON.parse(JSON.stringify(l)));
    expect(reread).toEqual(l);
  });

  // IMP-114: le versioni di prima salvavano due grafi affiancati. È un layout
  // già sul disco: si legge senza il doppione, e il resto resta com'era.
  it("un grafo salvato due volte si rilegge una volta sola, con le altre linguette intatte", () => {
    const saved = {
      tree: { k: "split", dir: "row", children: [{ k: "leaf", pane: "main" }, { k: "leaf", pane: "p2" }] },
      panes: {
        main: { tabs: [{ k: "doc", doc: "index.md" }, { k: "view", view: "graph" }], active: 1, modes: {} },
        p2: {
          tabs: [
            { k: "doc", doc: "Alpha CRLF.md" },
            { k: "doc", doc: "index.md" },
            { k: "view", view: "graph", pinned: true },
            { k: "view", view: "links", params: { doc: "index.md" } },
          ],
          active: 2,
          modes: { text: "source" },
        },
      },
      focus: "p2",
    };
    const reread = parseLayout(saved)!;
    expect(reread).not.toBeNull();
    expect(reread.panes.main).toEqual(saved.panes.main);
    expect(reread.panes.p2!.tabs).toEqual([
      { k: "doc", doc: "Alpha CRLF.md" },
      { k: "doc", doc: "index.md" },
      { k: "view", view: "links", params: { doc: "index.md" } },
    ]);
    // Il doppione era davanti: davanti va la linguetta che gli stava prima.
    expect(reread.panes.p2!.active).toBe(1);
    expect(reread.panes.p2!.modes).toEqual({ text: "source" });
    expect(reread.focus).toBe("p2");
  });

  it("un riquadro con il solo doppione resta, vuoto", () => {
    const reread = parseLayout({
      tree: { k: "split", dir: "row", children: [{ k: "leaf", pane: "main" }, { k: "leaf", pane: "p2" }] },
      panes: {
        main: { tabs: [{ k: "view", view: "graph" }], active: 0, modes: {} },
        p2: { tabs: [{ k: "view", view: "graph" }], active: 0, modes: {} },
      },
      focus: "main",
    })!;
    expect(reread.panes.main!.tabs).toEqual([{ k: "view", view: "graph" }]);
    expect(reread.panes.p2).toEqual({ tabs: [], active: -1, modes: {} });
  });

  it("lo specchio di un riquadro collegato non è un doppione", () => {
    const l = newItem();
    split("main", "row", l);
    const [left, right] = panes(l);
    setPaneLink(left!, "coppia", l);
    setPaneLink(right!, "coppia", l);
    openViewIn(left!, "graph", l);
    expect(activeTab(right!, l)).toEqual({ k: "view", view: "graph" });
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it("ritrova l'aspetto scelto per famiglia, e scarta quello che non è un aspetto", () => {
    const l = newItem();
    openIn("main", "a.md", l);
    setLook("main", "rich", "adattato", l);
    expect(parseLayout(JSON.parse(JSON.stringify(l)))?.panes.main.looks).toEqual({ rich: "adattato" });
    const split_ = split("main", "row", l)!;
    expect(l.panes[split_]!.looks, "il riquadro accanto nasce con le stesse scelte").toEqual({ rich: "adattato" });
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { tabs: [], active: -1, modes: {}, looks: { rich: "pastello", sheet: "file", "": "tema" } } },
      focus: "main",
    });
    expect(reread?.panes.main.looks).toEqual({ sheet: "file" });
    expect(parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { tabs: [], active: -1, modes: {}, looks: "file" } },
      focus: "main",
    })?.panes.main.looks).toBeUndefined();
  });

  // **La migrazione della §3.3.** Fino a ieri un riquadro teneva `docs:
  // string[]`, e quel file è già sul disco di chiunque abbia aperto questa
  // shell: una stringa nell'elenco è una linguetta di documento, quindi si legge
  // ancora e nessuno perde le note che aveva aperte.
  it("legge la forma di prima, in cui una tab era un path", () => {
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { docs: ["a.md", "b.md"], active: 1, mode: "reading" } },
      focus: "main",
    });
    expect(reread?.panes.main.tabs).toEqual([
      { k: "doc", doc: "a.md" },
      { k: "doc", doc: "b.md" },
    ]);
    expect(activeDoc("main", reread!)).toBe("b.md");
  });

  it("una tab che non è né un documento né una view vale come file rovinato", () => {
    const withLayout = (t: unknown) =>
      parseLayout({
        tree: { k: "leaf", pane: "main" },
        panes: { main: { tabs: [t], active: 0, mode: "live_preview" } },
        focus: "main",
      });
    expect(withLayout({ k: "grafo", id: "x" })).toBeNull();
    expect(withLayout({ k: "doc" })).toBeNull();
    expect(withLayout({ k: "view", view: "" })).toBeNull();
    expect(withLayout(42)).toBeNull();
    // …e la stringa vuota non è un path: era l'unico modo in cui la clemenza
    // verso la forma di prima poteva far entrare una linguetta senza documento.
    expect(withLayout("")).toBeNull();
  });

  // Le tre forme di file rovinato che si possono davvero disegnare male: un
  // albero che nomina un riquadro che non sta nella mappa, una mappa con un
  // riquadro che non sta nell'albero, un fuoco che nomina il nulla.
  it("un albero e una mappa che non si corrispondono valgono come niente", () => {
    const base = {
      tree: { k: "leaf", pane: "main" },
      panes: { main: { docs: [], active: -1, mode: "live_preview" } },
      focus: "main",
    };
    expect(parseLayout({ ...base, panes: {} })).toBeNull();
    expect(
      parseLayout({
        ...base,
        panes: { ...base.panes, ghost: { docs: [], active: -1, mode: "live_preview" } },
      }),
    ).toBeNull();
    expect(parseLayout({ ...base, focus: "pane-9" })).toBeNull();
    // Una divisione con un figlio solo non è una divisione: è già potata da
    // `appiattisci` quando la produciamo noi, quindi da un file è un segno che
    // quel file non l'abbiamo scritto noi.
    expect(
      parseLayout({
        ...base,
        tree: { k: "split", dir: "row", children: [{ k: "leaf", pane: "main" }] },
      }),
    ).toBeNull();
    // Due foglie sullo stesso riquadro: lo stesso editor in due posti.
    expect(
      parseLayout({
        tree: {
          k: "split",
          dir: "row",
          children: [
            { k: "leaf", pane: "main" },
            { k: "leaf", pane: "main" },
          ],
        },
        panes: base.panes,
        focus: "main",
      }),
    ).toBeNull();
  });

  // Un indice fuori dalle linguetta è l'unica forma di file rovinato che si può
  // riparare invece di buttare: il riquadro c'è, le linguetta ci sono, non si sa quale
  // era davanti.
  it("un indice attivo impossibile si ripara, non butta tutto", () => {
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { docs: ["a.md", "b.md"], active: 9, mode: "live_preview" } },
      focus: "main",
    });
    expect(activeDoc("main", reread!)).toBe("a.md");
  });

  it("conserva una modalità non vuota dichiarata da una superficie", () => {
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { tabs: [], active: -1, modes: { grid: "grid.navigate", text: "reading" } } },
      focus: "main",
    });
    expect(reread!.panes.main.modes).toEqual({ grid: "grid.navigate", text: "reading" });
  });

  // Una voce rovinata costa soltanto sé stessa: quella famiglia torna alla
  // modalità predefinita della sua superficie, il resto del riquadro resta.
  it("una modalità vuota o non testuale torna al default della superficie", () => {
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { tabs: [], active: -1, modes: { text: "   ", canvas: 3, grid: "sheet", " ": "x" } } },
      focus: "main",
    });
    expect(reread!.panes.main.modes).toEqual({ grid: "sheet" });
  });

  // La forma di prima: una `mode` sola per riquadro. Era la modalità delle
  // note — l'unica famiglia che ne aveva più d'una — e resta quella.
  it("la `mode` di un riquadro di prima diventa la modalità delle note", () => {
    const reread = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { docs: [], active: -1, mode: "reading" } },
      focus: "main",
    });
    expect(reread!.panes.main.modes).toEqual({ text: "reading" });
    const blank = parseLayout({
      tree: { k: "leaf", pane: "main" },
      panes: { main: { docs: [], active: -1, mode: "   " } },
      focus: "main",
    });
    expect(blank!.panes.main.modes).toEqual({});
  });

  // La migrazione, che è piccola ma vera: fino a ieri la modalità era la chiave
  // `mode`, una per vault. Chi apre la prima volta dopo l'aggiornamento non ha
  // un `layout` da leggere ma ha un `mode`, e quello diventa la modalità del
  // primo riquadro — o riaprirebbe in Live Preview chi stava leggendo.
  it("senza layout, la vecchia chiave `mode` diventa la modalità del primo riquadro", async () => {
    viewState.mockImplementation((key: string) =>
      Promise.resolve(key === "mode" ? "reading" : null),
    );
    await loadLayout();
    expect(panes()).toEqual(["main"]);
    expect(layout.panes.main.modes).toEqual({ text: "reading" });
  });

  // `editor.default-mode` nomina una modalità delle note: vale per il testo e
  // basta, o una tela aperta nel riquadro nuovo partirebbe dal suo `source`.
  it("senza niente da ricordare, la modalità preferita vale per le note", async () => {
    viewState.mockResolvedValue(null);
    await loadLayout(Promise.resolve("source"));
    expect(layout.panes.main.modes).toEqual({ text: "source" });
  });

  it("un errore dell'IPC non impedisce di partire", async () => {
    viewState.mockRejectedValue(new Error("nessun vault aperto"));
    await loadLayout();
    expect(panes()).toEqual(["main"]);
    expect(layout.panes.main.modes).toEqual({});
  });

  // Le due chiavi si chiedono **insieme**. Il conto delle chiamate non lo
  // vedrebbe — sono due in tutti e due i casi — quindi il predicato è
  // l'*attesa*: si tiene in volo la risposta della prima e si guarda se la
  // seconda è già partita. È la stessa forma del freno dell'host finto.
  // Rosso con la forma di prima: `mode` non veniva chiesta.
  it("le due chiavi partono insieme, non una dietro l'altra", async () => {
    viewState.mockImplementation((key: string) =>
      key === "layout" ? new Promise(() => {}) : Promise.resolve(null),
    );
    void loadLayout();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(viewState.mock.calls.map((c) => c[0])).toEqual(["layout", "mode"]);
  });
});

describe("le proporzioni di una divisione", () => {
  const splitOf = (l: Layout): SplitNode => {
    if (l.tree.k !== "split") throw new Error("la radice non è una divisione");
    return l.tree;
  };

  it("si ricordano, e una forma che non regge vale parti uguali", () => {
    const l = defaultLayout();
    split("main", "row", l);
    const saved = JSON.parse(JSON.stringify(l)) as { tree: { sizes?: unknown } };
    saved.tree.sizes = [0.7, 0.3];
    expect(splitOf(parseLayout(saved)!).sizes).toEqual([0.7, 0.3]);
    for (const wrong of [[0.5], [1, -1], ["a", "b"], [0.5, Number.NaN]]) {
      saved.tree.sizes = wrong;
      expect(splitOf(parseLayout(saved)!).sizes).toBeUndefined();
    }
  });

  it("un riquadro in più o in meno nella stessa fila riparte da parti uguali", () => {
    const l = defaultLayout();
    const second = split("main", "row", l)!;
    splitOf(l).sizes = [0.8, 0.2];
    split(second, "row", l);
    expect(splitOf(l).children).toHaveLength(3);
    expect(splitOf(l).sizes).toBeUndefined();
    splitOf(l).sizes = [0.5, 0.25, 0.25];
    closePane(second, l);
    expect(splitOf(l).sizes).toBeUndefined();
  });

  it("dividere dentro un figlio in verso diverso lascia le proporzioni della fila", () => {
    const l = defaultLayout();
    const second = split("main", "row", l)!;
    splitOf(l).sizes = [0.8, 0.2];
    split(second, "col", l);
    expect(splitOf(l).sizes).toEqual([0.8, 0.2]);
  });

  it("normalizza a somma uno e non lascia un riquadro sotto il minimo", () => {
    expect(normalizedSizes([2, 2], 2)).toEqual([0.5, 0.5]);
    const clamped = normalizedSizes([0.99, 0.01], 2)!;
    expect(clamped[1]).toBeGreaterThan(0.08);
    expect(clamped[0]! + clamped[1]!).toBeCloseTo(1);
    const l = defaultLayout();
    split("main", "col", l);
    setSplitSizes(splitOf(l), [3, 1]);
    expect(splitOf(l).sizes).toEqual([0.75, 0.25]);
  });
});

describe("una linguetta rilasciata sul bordo di un foglio", () => {
  function twoTabs(): Layout {
    const l = newItem();
    openIn("main", "a.md", l);
    openIn("main", "b.md", l);
    return l;
  }

  it("a destra o sotto nasce un riquadro dopo, a sinistra o sopra prima", () => {
    const l = twoTabs();
    expect(splitWithTab("main", 1, "main", "left", l)).toBe("pane-2");
    expect(l.tree).toEqual({
      k: "split",
      dir: "row",
      children: [
        { k: "leaf", pane: "pane-2" },
        { k: "leaf", pane: "main" },
      ],
    });
    expect(documents(l.panes["main"]!)).toEqual(["a.md"]);
    expect(documents(l.panes["pane-2"]!)).toEqual(["b.md"]);
    expect(l.focus).toBe("pane-2");

    const k = twoTabs();
    splitWithTab("main", 0, "main", "bottom", k);
    expect(k.tree).toMatchObject({ k: "split", dir: "col" });
    expect((k.tree as SplitNode).children[1]).toEqual({ k: "leaf", pane: "pane-2" });
  });

  it("il riquadro nuovo eredita le modalità e la linguetta è la sua attiva", () => {
    const l = twoTabs();
    setMode("main", "text", "source", l);
    splitWithTab("main", 0, "main", "right", l);
    expect(l.panes["pane-2"]!.modes).toEqual(l.panes["main"]!.modes);
    expect(l.panes["pane-2"]!.active).toBe(0);
    expect(l.panes["main"]!.active).toBe(0);
  });

  it("l'unica linguetta di un foglio non si separa da sé, e un'appuntata non si muove", () => {
    const l = newItem();
    openIn("main", "solo.md", l);
    expect(splitWithTab("main", 0, "main", "right", l)).toBeNull();
    const k = twoTabs();
    setPinnedTab("main", 0, true, k);
    expect(splitWithTab("main", 0, "main", "right", k)).toBeNull();
    expect(splitWithTab("main", 7, "main", "right", k)).toBeNull();
    expect(splitWithTab("main", 1, "assente", "right", k)).toBeNull();
    expect(panes(k)).toEqual(["main"]);
  });

  it("da un altro riquadro si può anche lasciare quello vuoto: mostra la scrivania", () => {
    const l = twoTabs();
    const other = split("main", "row", l)!;
    openIn(other, "c.md", l);
    expect(splitWithTab(other, 0, "main", "top", l)).not.toBeNull();
    expect(documents(l.panes[other]!)).toEqual([]);
    expect(panes(l)).toHaveLength(3);
  });
});

describe("la finestra di un vault che si sta ancora leggendo", () => {
  const saved = (doc: string): Layout => {
    const l = defaultLayout();
    openIn(l.focus, doc, l);
    return l;
  };
  afterEach(() => { state.vaultRoot = ""; });

  it("la disposizione del vault di prima non si scrive in questo", async () => {
    let answer = (_: unknown) => {};
    let mode = (_: unknown) => {};
    state.vaultRoot = "/B";
    viewState.mockImplementation((key: string) => new Promise((done) => { if (key === "layout") answer = done; else mode = done; }));
    const loading = loadLayout();
    openIn(layout.focus, "di-a.md");
    answer(saved("di-b.md"));
    await new Promise((done) => setTimeout(done, 0));
    mode(null);
    await loading;
    await settleStateWrites("/B");
    expect(setViewState).not.toHaveBeenCalled();
    expect(documents(layout.panes[layout.focus]!)).toEqual(["di-b.md"]);
    openIn(layout.focus, "nuova.md");
    await settleStateWrites("/B");
    expect(setViewState).toHaveBeenCalledTimes(1);
  });

  it("una disposizione che non si è letta non si copre", async () => {
    state.vaultRoot = "/B";
    viewState.mockRejectedValue(new Error("illeggibile"));
    await loadLayout();
    expect(documents(layout.panes[layout.focus]!)).toEqual([]);
    openIn(layout.focus, "nuova.md");
    await settleStateWrites("/B");
    expect(setViewState).not.toHaveBeenCalled();
  });
});
