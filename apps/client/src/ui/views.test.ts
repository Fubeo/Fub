// @vitest-environment happy-dom
// **Un pannello non è una view**, e per nove superfici su dieci le due cose si
// chiamano uguale.
//
// Diceva «sette su otto», e le superfici erano dieci da prima che questa riga
// fosse scritto. Nessuno se n'era accorto perché il numero era **dedotto**: non
// c'era niente che confrontasse il conto di questo commento con l'enum del
// contratto. Adesso c'è, in fondo al file, e legge il mirror generato invece di
// ricordarselo — la §23.2 ha chiuso su questo, che è la stessa forma del §16.7
// («esaustivo a memoria, non per costruzione») vista dal lato della shell.
//
// È la trappola che la §3.3 ha aperto e in cui questo repo è caduto subito: fino
// all'area principale un pannello *era* una view — stesso id, uno per uno —
// quindi passare l'uno dove andava l'altro non si vedeva. Con un riquadro il
// pannello si chiama `graph@main` e la view si chiama `graph`, e chiedere al
// kernel di disegnare «graph@main» significa nominare una view che non esiste:
// `refreshPanel` cattura l'errore, lo scrive in console, e a schermo resta un
// riquadro vuoto. Nessun test era rosso, perché nessun test montava una view in
// un riquadro.
//
// Queste prove guardano **cosa si chiede al kernel**, che è l'unica cosa che
// questo modulo faccia di irreversibile. Il disegno è di `ui/node.ts` e ha i
// suoi.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../../index.html?raw";
import generatedEnums from "../host/enums.generated?raw";
import type { ActionRef, UiNode, ViewSpec, ViewUpdate } from "../host/contract";
import { openLifetime } from "./lifetime";

function emptyTree(title: string): UiNode {
  return { node: "empty_state", title, detail: null, action: null };
}

const renderView = vi.fn(async (_view?: string): Promise<UiNode> => emptyTree("vuoto"));
const viewAction = vi.fn(async () => ({ kind: "none" }));
const viewState = vi.fn(async (_key: string): Promise<unknown> => null);
const setViewState = vi.fn(async (_key: string, _value: unknown): Promise<void> => {});
const listViews = vi.fn(async (): Promise<ViewSpec[]> => []);

vi.mock("../host/ipc", () => ({
  api: {
    get listViews() {
      return listViews;
    },
    get renderView() {
      return renderView;
    },
    get viewAction() {
      return viewAction;
    },
    get viewState() {
      return viewState;
    },
    get setViewState() {
      return setViewState;
    },
  },
}));
// `state/document-session` possiede il flush senza trascinare qui CodeMirror
// e il pannello del documento.
const writeWithdrawn = vi.fn();
const expectDocumentWrite = vi.fn((_doc: string) => writeWithdrawn);
vi.mock("../state/document-session", () => ({
  flushPendingSave: async () => {},
  get expectDocumentWrite() {
    return expectDocumentWrite;
  },
}));
// La nota a fuoco: la decide il test che la scrive, gli altri leggono il layout.
let focusedDoc: string | null | undefined;
vi.mock("../state/layout", async (original) => {
  const layout = await original<typeof import("../state/layout")>();
  return {
    ...layout,
    activeDoc: (...args: Parameters<typeof layout.activeDoc>) =>
      focusedDoc === undefined ? layout.activeDoc(...args) : focusedDoc,
  };
});

function spec(id: string, surface: ViewSpec["surface"]): ViewSpec {
  return {
    id,
    title: id,
    surface,
    icon: null,
    order: 0,
    open_by_default: true,
    closable: false,
    preferred_size: null,
    refresh: { kinds: [], topics: [], subjects: [], changes: [] },
    follows: { kinds: [] },
  } as unknown as ViewSpec;
}

/// Il DOM di partenza è **`index.html` vero**, non sette `<div>` scritti qui.
///
/// Non è pignoleria: `ui/views` cerca i suoi contenitori al caricamento del
/// modulo, e con lui si carica mezza shell — l'esploratore, la ricerca, la
/// sidebar — che i propri elementi li cerca allo stesso modo. Una fixture
/// scritto a mano andrebbe tenuta d'accordo con `index.html`, cioè sarebbe una
/// seconda copia di ciò che questo test dovrebbe verificare. Presa così, se
/// qualcuno toglie un `id` dal documento il rosso arriva qui.
const BODY = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)![1];

function prepareDom(): void {
  // Via gli `<script>`: qui i moduli li carica vitest, e un `type="module"`
  // dentro `innerHTML` non parte comunque.
  document.body.innerHTML = BODY.replace(/<script[\s\S]*?<\/script>/gi, "");
  // La pagina com'è ad avvio finito: l'app non è più inerte sotto lo strato
  // d'avvio (lo toglie `avvio/consegna.ts`, che qui non gira).
  document.querySelector(".avvio")?.remove();
  for (const el of document.querySelectorAll("[inert]")) el.removeAttribute("inert");
}

async function loadViews(mode: "mobile" | "desktop" = "mobile") {
  const cap = await import("../platform/capabilities");
  cap.declareShell(
    mode === "desktop"
      ? { id: "desktop", capabilities: cap.DESKTOP_CAPABILITIES }
      : { id: "mobile", capabilities: cap.MOBILE_CAPABILITIES },
  );
  return await import("./views");
}

beforeEach(() => {
  vi.resetModules();
  renderView.mockClear();
  viewAction.mockClear();
  prepareDom();
});

describe("una view dell'area principale", () => {
  it("non si monta all'avvio: aspetta un riquadro", async () => {
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    // Nessun contenitore della shell l'ha presa, e nessuno l'ha chiesta al
    // kernel: un riquadro non è un posto che si riempie da solo.
    expect(renderView).not.toHaveBeenCalled();
    expect(document.getElementById("views-left")!.children).toHaveLength(0);
    // …ma è **disponibile**, col titolo che finirà sulla linguetta.
    expect(views.primaryViews().map((s) => s.id)).toEqual(["graph"]);
    expect(views.primaryView("graph")?.title).toBe("graph");
  });

  // La prova che mancava, ed è quella che il grafo vuoto ha fatto scoprire a
  // mano: al kernel si nomina la **view**, non il pannello.
  it("montata in un riquadro, chiede al kernel la view e non il pannello", async () => {
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("graph", "main", pane);

    expect(renderView).toHaveBeenCalledWith("graph", "main", null);
  });

  // L'esemplare **è** il riquadro: è la stessa identità che il `ViewContext`
  // porta di là dal confine, quindi lo stato di vista si separa esattamente
  // dove l'utente vede due cose.
  it("due riquadri sono due esemplari della stessa view", async () => {
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const firstPane = document.createElement("div");
    const secondPane = document.createElement("div");
    document.body.append(firstPane, secondPane);
    await views.mountViewInPane("graph", "main", firstPane);
    await views.mountViewInPane("graph", "pane-2", secondPane);

    expect(renderView.mock.calls).toEqual([
      ["graph", "main", null],
      ["graph", "pane-2", null],
    ]);
  });

  it("keeps per-document inline parameters separate and replaces a reused instance", async () => {
    listViews.mockResolvedValueOnce([spec("document_links", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const first = document.createElement("div");
    const second = document.createElement("div");
    document.body.append(first, second);
    renderView.mockResolvedValueOnce(emptyTree("Links for Alpha"));
    renderView.mockResolvedValueOnce(emptyTree("Links for Beta"));
    const alpha = { doc: "Alpha.md" };
    const beta = { doc: "Beta.md" };
    await views.mountViewInPane("document_links", "main:inline:Alpha.md", first, alpha);
    await views.mountViewInPane("document_links", "pane-2:inline:Beta.md", second, beta);
    expect(first.textContent).toContain("Links for Alpha");
    expect(second.textContent).toContain("Links for Beta");
    expect(renderView.mock.calls.slice(-2)).toEqual([
      ["document_links", "main:inline:Alpha.md", alpha],
      ["document_links", "pane-2:inline:Beta.md", beta],
    ]);
    renderView.mockResolvedValueOnce(emptyTree("Links after replacement"));
    const changed = { doc: "Gamma.md" };
    await views.mountViewInPane("document_links", "main:inline:Alpha.md", first, changed);
    expect(first.textContent).toContain("Links after replacement");
    expect(renderView).toHaveBeenLastCalledWith("document_links", "main:inline:Alpha.md", changed);
    views.unmountViewFromPane("document_links", "main:inline:Alpha.md");
    expect(first.childElementCount).toBe(0);
    expect(second.textContent).toContain("Links for Beta");
  });

  it("una view che nessuno dichiara non si monta", async () => {
    listViews.mockResolvedValueOnce([]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("graph", "main", pane);
    expect(renderView).not.toHaveBeenCalled();
  });
});

describe("le superfici che questa shell ospita da sé", () => {
  it("una view di sidebar si monta all'avvio, e pannello e view si chiamano uguale", async () => {
    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar")]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    expect(renderView).toHaveBeenCalledWith("tags", "tags", null);
    expect(document.getElementById("views-left")!.children).toHaveLength(1);
    expect(
      document.querySelector<HTMLElement>("#views-left .declared-view-panel")!.dataset.viewId,
    ).toBe("tags");
  });
});
describe("le righe che nominano un posto di un documento (T2b)", () => {
  function item(label: string, action: ActionRef | null, children: UiNode[] = []): UiNode {
    return { node: "tree_item", label, expanded: true, action, selected: false, children };
  }
  const reveal = (doc: string, start: number, end: number) => ({ action: "reveal", payload: { doc, base: "x", start, end } });
  // Le view del test si montano senza un vault aperto.
  const NOTE = { documentId: "nota.md", vault: undefined };

  it("le offre come posti dove far cadere un blocco, con la parte che si vede e l'acceso", async () => {
    renderView.mockResolvedValueOnce({
      node: "tree",
      roots: [
        item("Primo", reveal("nota.md", 0, 8), [item("Dentro", reveal("nota.md", 10, 20))]),
        item("Senza posto", null),
        item("Altrove", reveal("altra.md", 0, 5)),
      ],
    } as UiNode);
    listViews.mockResolvedValueOnce([spec("outline", "left_sidebar")]);
    const views = await loadViews();
    const registry = await import("../editors/core/registry");
    const changed = vi.fn();
    const unwatch = registry.watchDropOffers(changed);
    await views.mountDeclaredViews();
    unwatch();
    expect(changed, "le righe disegnate lo dicono: chi tiene posti di prima li rimisura").toHaveBeenCalled();
    const rows = Array.from(document.querySelectorAll<HTMLElement>("#views-left .ui-tree-label"));
    expect(rows.map((row) => row.dataset.placeDoc ?? null)).toEqual(["nota.md", "nota.md", null, "altra.md"]);
    expect(rows[1]!.dataset.placeStart).toBe("10");
    expect(rows[1]!.dataset.placeEnd).toBe("20");

    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const i = rows.indexOf(this);
      const top = i * 28;
      return (i < 0 ? { left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000 } : { left: 10, top, right: 200, bottom: top + 28, width: 190, height: 28 }) as DOMRect;
    });
    try {
      const { dropOffers } = await import("../editors/core/registry");
      const offers = dropOffers(NOTE);
      expect(offers.map((offer) => [offer.title, offer.kind === "place" ? offer.span.start : -1, offer.kind === "place" ? offer.span.end : -1, offer.rect.top])).toEqual([
        ["Primo", 0, 8, 0],
        ["Dentro", 10, 20, 28],
      ]);
      offers[1]!.hover(true);
      expect(rows[1]!.dataset.dropHot).toBe("true");
      offers[1]!.hover(false);
      expect(rows[1]!.dataset.dropHot).toBeUndefined();
      expect(dropOffers({ documentId: "nessuna.md", vault: undefined })).toEqual([]);
      // Lo stesso percorso in un altro vault è un'altra nota.
      expect(dropOffers({ documentId: "nota.md", vault: "/altro-vault" })).toEqual([]);
    } finally {
      rect.mockRestore();
    }
  });

  it("una riga nascosta non è un posto", async () => {
    renderView.mockResolvedValueOnce({ node: "tree", roots: [item("Primo", reveal("nota.md", 0, 8))] } as UiNode);
    listViews.mockResolvedValueOnce([spec("outline", "left_sidebar")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const { dropOffers } = await import("../editors/core/registry");
    // Senza un layout ogni rettangolo è vuoto: niente si vede.
    expect(dropOffers(NOTE)).toEqual([]);
  });
});

describe("l'inspector a tab", () => {
  it("lega tab e pannelli e muove il fuoco con frecce/Home/Fine", async () => {
    listViews.mockResolvedValueOnce([
      spec("outline", "right_sidebar"),
      spec("backlinks", "right_sidebar"),
    ]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const right = document.getElementById("views-right")!;
    const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
    const panels = [...right.querySelectorAll<HTMLElement>(".declared-view-panel")];
    expect(tabs).toHaveLength(2);
    expect(new Set(tabs.map((tab) => tab.id)).size).toBe(tabs.length);

    tabs.forEach((tab, i) => {
      const panel = panels[i]!;
      expect(tab.id).not.toBe("");
      expect(tab.getAttribute("role")).toBe("tab");
      expect(tab.getAttribute("aria-controls")).toBe(panel.id);
      expect(panel.getAttribute("role")).toBe("tabpanel");
      expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
    });
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1]);
    expect(panels.map((panel) => panel.hidden)).toEqual([false, true]);

    tabs[0]!.focus();
    tabs[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0]);
    expect(panels.map((panel) => panel.hidden)).toEqual([true, false]);

    tabs[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[0]);
    tabs[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[1]);
    tabs[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[0]);
    // Un tasto che non è di una barra orizzontale non sposta e non si consuma.
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    tabs[0]!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(tabs[0]);
    expect(panels.map((panel) => panel.hidden)).toEqual([false, true]);
  });

  it("una view che segue il documento dice che cosa segue, e quando non c'è niente", async () => {
    listViews.mockResolvedValueOnce([
      { ...spec("outline", "right_sidebar"), follows: ["document"] },
      { ...spec("tags", "right_sidebar"), follows: [] },
    ]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const right = document.getElementById("views-right")!;
    const follows = right.querySelector<HTMLElement>(".inspector-follows")!;
    // Senza una nota la scheda della nota non si vede (UX-008): resta quella
    // del vault, che non segue niente e non ne parla.
    const outlineTab = right.querySelector<HTMLButtonElement>('.inspector-tab[data-view-id="outline"]')!;
    expect(outlineTab.hidden).toBe(true);
    expect(right.querySelector('.inspector-tab[aria-selected="true"]')?.getAttribute("data-view-id")).toBe("tags");
    expect(follows.hidden).toBe(true);
    // Con una nota davanti la scheda della nota torna e si accende: nessuna
    // scelta di chi guarda la tiene chiusa, ed è la prima che nasce aperta.
    // La riga dice «Segue la nota», a voce bassa: il nome
    // della nota sta nel suggerimento, così un nome lungo non spinge il titolo.
    const layout = await import("../state/layout");
    const store = await import("../state/store");
    layout.openIn(layout.layout.focus, "Cartella/Una nota dal nome lungo.md");
    store.emit("active-doc", "Cartella/Una nota dal nome lungo.md");
    expect(outlineTab.hidden).toBe(false);
    expect(outlineTab.getAttribute("aria-selected")).toBe("true");
    expect(follows.hidden).toBe(false);
    expect(follows.dataset.state).toBe("doc");
    expect(follows.textContent).toBe("Segue la nota");
    follows.dispatchEvent(new FocusEvent("focus"));
    const tip = document.getElementById(follows.getAttribute("aria-describedby") ?? "");
    expect(tip?.textContent).toBe("Segue: Una nota dal nome lungo");
    follows.dispatchEvent(new FocusEvent("blur"));
    // Una view che non dipende dal documento non ne parla.
    right.querySelectorAll<HTMLButtonElement>(".inspector-tab")[1]!.click();
    expect(follows.hidden).toBe(true);
  });

  it("se tutte le schede seguono la nota, senza nota restano e dicono che non c'è", async () => {
    focusedDoc = null;
    listViews.mockResolvedValueOnce([{ ...spec("outline", "right_sidebar"), follows: ["document"] }]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const right = document.getElementById("views-right")!;
    const follows = right.querySelector<HTMLElement>(".inspector-follows")!;
    expect(right.querySelector<HTMLButtonElement>(".inspector-tab")!.hidden).toBe(false);
    expect(follows.hidden).toBe(false);
    expect(follows.dataset.state).toBe("none");
    expect(follows.textContent).toBe("Nessuna nota in primo piano");
    focusedDoc = undefined;
  });

  /// #518: le sette view dell'ispettore ricevono un invito a ogni salvataggio
  /// automatico. Una scheda chiusa non chiede niente al kernel — né al
  /// montaggio né agli inviti — e chiede l'albero una volta sola quando si apre.
  it("una scheda chiusa non chiede l'albero finché non si apre, e poi una volta sola", async () => {
    const rows = (count: number): UiNode => ({
      node: "list",
      items: Array.from({ length: count }, (_, i) => ({
        node: "list_item" as const,
        title: `Nota ${i}`,
        subtitle: null,
        action: null,
        selected: false,
        drag: { kind: "document" as const, doc: `Cartella/Nota ${i}.md` },
      })),
    });
    renderView.mockImplementation(async (view) => (view === "backlinks" ? rows(300) : emptyTree("vuoto")));
    try {
      listViews.mockResolvedValueOnce([
        spec("outline", "right_sidebar"),
        spec("backlinks", "right_sidebar"),
      ]);
      const views = await loadViews();
      const panelHost = await import("./panel-host");
      await views.mountDeclaredViews();

      const right = document.getElementById("views-right")!;
      const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
      const content = right.querySelector<HTMLElement>('.declared-view[data-view-id="backlinks"]')!;
      const asked = () => renderView.mock.calls.filter((call) => call[0] === "backlinks").length;
      // La scheda è chiusa: il provider non è stato interrogato.
      expect(asked()).toBe(0);
      expect(content.querySelectorAll(".ui-list-item")).toHaveLength(0);

      // N inviti a scheda chiusa: ancora nessuna richiesta.
      renderView.mockImplementation(async (view) => (view === "backlinks" ? rows(5) : emptyTree("vuoto")));
      for (let i = 0; i < 4; i++) await panelHost.refreshPanel("backlinks");
      expect(asked()).toBe(0);

      // Aperta: una richiesta, e l'albero di adesso.
      tabs[1]!.click();
      await vi.waitFor(() => expect(content.querySelectorAll(".ui-list-item")).toHaveLength(5));
      expect(asked()).toBe(1);
      // Richiusa e riaperta senza inviti in mezzo: niente da chiedere.
      tabs[0]!.click();
      tabs[1]!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(asked()).toBe(1);

      // Aperta, un giro si disegna subito.
      renderView.mockImplementation(async (view) => (view === "backlinks" ? rows(7) : emptyTree("vuoto")));
      await panelHost.refreshPanel("backlinks");
      expect(content.querySelectorAll(".ui-list-item")).toHaveLength(7);
    } finally {
      renderView.mockImplementation(async () => emptyTree("vuoto"));
    }
  });

  it("un'azione che risponde a scheda chiusa non lascia un albero vecchio per la riapertura", async () => {
    // L'azione parte a scheda aperta; la risposta arriva dopo che la scheda si
    // è chiusa. Un `patch` si applicherebbe al DOM e lascerebbe in attesa
    // l'albero precedente: la riapertura mostrerebbe quello, non la verità.
    const rows = (count: number): UiNode => ({
      node: "list",
      items: Array.from({ length: count }, (_, i) => ({
        node: "list_item" as const,
        title: `Nota ${i}`,
        subtitle: null,
        action: { action: "open", payload: i },
        selected: false,
        key: `n${i}`,
        drag: { kind: "document" as const, doc: `Cartella/Nota ${i}.md` },
      })),
    });
    let count = 3;
    renderView.mockImplementation(async (view) => (view === "backlinks" ? rows(count) : emptyTree("vuoto")));
    try {
      listViews.mockResolvedValueOnce([
        spec("outline", "right_sidebar"),
        spec("backlinks", "right_sidebar"),
      ]);
      const views = await loadViews();
      const panelHost = await import("./panel-host");
      await views.mountDeclaredViews();

      const right = document.getElementById("views-right")!;
      const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
      const content = right.querySelector<HTMLElement>('.declared-view[data-view-id="backlinks"]')!;
      const shownRows = () => content.querySelectorAll<HTMLElement>(".ui-list-item");
      tabs[1]!.click();
      await vi.waitFor(() => expect(shownRows()).toHaveLength(3));

      let answer!: (update: ViewUpdate) => void;
      viewAction.mockImplementationOnce(() => new Promise<ViewUpdate>((resolve) => (answer = resolve)));
      shownRows()[0]!.click();
      tabs[0]!.click();

      count = 4;
      await panelHost.refreshPanel("backlinks");
      count = 6;
      answer({
        kind: "patch",
        key: "n0",
        node: { node: "list_item", title: "Ritoccata", subtitle: null, action: null, selected: false, key: "n0" },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));

      tabs[1]!.click();
      await vi.waitFor(() => expect(shownRows()).toHaveLength(6));
      expect([...shownRows()].some((row) => row.textContent?.includes("Ritoccata"))).toBe(false);
    } finally {
      renderView.mockImplementation(async () => emptyTree("vuoto"));
    }
  });

  it("una risposta arrivata a scheda chiusa non copre l'albero di un invito venuto dopo", async () => {
    // La richiesta parte a scheda aperta; la scheda si chiude; un invito la
    // invecchia; poi la vecchia risposta arriva. All'apertura si vede l'albero
    // dell'invito, non quello della risposta tardiva.
    let label = "primo";
    renderView.mockImplementation(async (view) => (view === "backlinks" ? emptyTree(label) : emptyTree("vuoto")));
    try {
      listViews.mockResolvedValueOnce([spec("outline", "right_sidebar"), spec("backlinks", "right_sidebar")]);
      const views = await loadViews();
      const panelHost = await import("./panel-host");
      await views.mountDeclaredViews();
      const right = document.getElementById("views-right")!;
      const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
      const content = right.querySelector<HTMLElement>('.declared-view[data-view-id="backlinks"]')!;
      tabs[1]!.click();
      await vi.waitFor(() => expect(content.textContent).toContain("primo"));

      let answer!: (tree: UiNode) => void;
      renderView.mockImplementationOnce(() => new Promise<UiNode>((resolve) => (answer = resolve)));
      const late = panelHost.refreshPanel("backlinks");
      tabs[0]!.click();
      label = "nuovo";
      await panelHost.refreshPanel("backlinks");
      answer(emptyTree("tardivo"));
      await late;

      renderView.mockClear();
      tabs[1]!.click();
      await vi.waitFor(() => expect(content.textContent).toContain("nuovo"));
      expect(content.textContent).not.toContain("tardivo");
      expect(renderView).toHaveBeenCalledTimes(1);
    } finally {
      renderView.mockImplementation(async () => emptyTree("vuoto"));
    }
  });

  it("a ispettore chiuso nessuna scheda chiede l'albero; riaperto, chiede quella accesa", async () => {
    let label = "primo";
    renderView.mockImplementation(async (view) => (view === "backlinks" ? emptyTree(label) : emptyTree("vuoto")));
    try {
      listViews.mockResolvedValueOnce([spec("backlinks", "right_sidebar"), spec("outline", "right_sidebar")]);
      const views = await loadViews();
      const panelHost = await import("./panel-host");
      await views.mountDeclaredViews();
      const pane = document.getElementById("right-pane")!;
      const layout = document.getElementById("layout")!;
      const app = document.getElementById("app")!;
      const content = document.querySelector<HTMLElement>('.declared-view[data-view-id="backlinks"]')!;
      await vi.waitFor(() => expect(content.textContent).toContain("primo"));
      const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

      // Chiuso: gli inviti non chiedono niente.
      pane.hidden = true;
      await settle();
      renderView.mockClear();
      label = "chiuso";
      for (let i = 0; i < 3; i++) await panelHost.refreshPanel("backlinks");
      expect(renderView).not.toHaveBeenCalled();

      // Affacciato dal bordo si vede: una richiesta.
      layout.classList.add("peek-inspector");
      await vi.waitFor(() => expect(content.textContent).toContain("chiuso"));
      expect(renderView).toHaveBeenCalledTimes(1);
      layout.classList.remove("peek-inspector");
      await settle();

      // Riaperto dopo altri inviti: una richiesta sola, per la scheda accesa.
      renderView.mockClear();
      label = "riaperto";
      for (let i = 0; i < 3; i++) await panelHost.refreshPanel("backlinks");
      await panelHost.refreshPanel("outline");
      expect(renderView).not.toHaveBeenCalled();
      pane.hidden = false;
      await vi.waitFor(() => expect(content.textContent).toContain("riaperto"));
      expect(renderView.mock.calls.map((call) => call[0])).toEqual(["backlinks"]);

      // La concentrazione ritira l'ispettore anche aperto.
      app.toggleAttribute("data-focus-mode", true);
      await settle();
      renderView.mockClear();
      await panelHost.refreshPanel("backlinks");
      expect(renderView).not.toHaveBeenCalled();
      label = "uscito";
      app.toggleAttribute("data-focus-mode", false);
      await vi.waitFor(() => expect(content.textContent).toContain("uscito"));
      expect(renderView).toHaveBeenCalledTimes(1);
    } finally {
      renderView.mockImplementation(async () => emptyTree("vuoto"));
    }
  });

  it("la scheda di una view nata chiusa ne mostra il contenuto", async () => {
    // `open_by_default: false` sceglie solo la scheda di partenza: era la
    // Cronologia, che si selezionava e restava vuota.
    listViews.mockResolvedValueOnce([
      spec("outline", "right_sidebar"),
      { ...spec("history", "right_sidebar"), open_by_default: false },
    ]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const right = document.getElementById("views-right")!;
    const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
    const content = right.querySelector<HTMLElement>('.declared-view[data-view-id="history"]')!;
    tabs[1]!.click();

    expect(content.closest<HTMLElement>(".declared-view-panel")!.hidden).toBe(false);
    expect(content.hidden).toBe(false);
    // Le schede sono la sola icona: il nome sta in aria-label e nel titolo.
    expect(tabs.every((tab) => tab.textContent === "" && tab.getAttribute("aria-label"))).toBe(true);
    expect(right.querySelector(".inspector-title")?.textContent).toBe("history");
  });
});

describe("le schede del documento nell'ispettore", () => {
  function docPanel(id: string): HTMLElement {
    const el = document.createElement("div");
    el.className = "declared-view-panel surface-panel";
    el.dataset.viewId = id;
    el.dataset.follows = "document";
    const title = document.createElement("div");
    title.className = "panel-title";
    title.textContent = id;
    const body = document.createElement("div");
    body.className = "declared-view";
    el.append(title, body);
    return el;
  }

  it("stanno dopo le view, anche rimontate, e la scheda scelta torna col documento", async () => {
    // Come nell'app, la Struttura segue la nota: sta nel gruppo della nota,
    // prima delle schede del documento.
    listViews.mockResolvedValue([{ ...spec("outline", "right_sidebar"), follows: ["document"] }]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const right = document.getElementById("views-right")!;
    const comments = docPanel("doc.comments");
    views.showSurfacePanels([comments]);
    const ids = () => [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")].map((tab) => tab.dataset.viewId);
    expect(ids()).toEqual(["outline", "doc.comments"]);
    right.querySelectorAll<HTMLButtonElement>(".inspector-tab")[1]!.click();
    expect(comments.hidden).toBe(false);

    // Le view si rimontano: le schede del documento restano dopo di loro.
    await views.mountDeclaredViews();
    expect(ids()).toEqual(["outline", "doc.comments"]);
    expect(comments.hidden).toBe(false);

    // Una nota senza schede: si torna alla Struttura, ma la scelta resta.
    views.showSurfacePanels([]);
    expect(ids()).toEqual(["outline"]);
    expect(comments.isConnected).toBe(false);
    const again = docPanel("doc.comments");
    views.showSurfacePanels([again]);
    expect(again.hidden).toBe(false);
    listViews.mockReset();
    listViews.mockResolvedValue([]);
  });

  it("un pannello che cambia posto tiene lo scorrimento di ciò che ha dentro (#587)", async () => {
    listViews.mockResolvedValue([]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const design = docPanel("draw.design");
    const layers = docPanel("draw.layers");
    // Come il browser: ciò che scorre, staccato, torna in cima.
    if (!customElements.get("x-scorre")) {
      customElements.define("x-scorre", class extends HTMLElement {
        top = 0;
        get scrollTop(): number { return this.top; }
        set scrollTop(value: number) { this.top = value; }
        disconnectedCallback(): void { this.top = 0; }
      });
    }
    const list = document.createElement("x-scorre");
    layers.querySelector(".declared-view")!.append(list);
    views.showSurfacePanels([layers, design]);
    list.scrollTop = 480;
    // L'altro ordine: il pannello dei livelli si sposta dopo quello del documento.
    views.showSurfacePanels([design, layers]);
    expect(layers.compareDocumentPosition(design) & Node.DOCUMENT_POSITION_PRECEDING).not.toBe(0);
    expect(list.scrollTop).toBe(480);
    views.showSurfacePanels([]);
  });

  it("le view che il documento lascia fuori non hanno scheda finché è a fuoco, e tornano dopo", async () => {
    listViews.mockResolvedValue([
      { ...spec("outline", "right_sidebar"), follows: ["document"] },
      { ...spec("backlinks", "right_sidebar"), follows: ["document"] },
    ]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const right = document.getElementById("views-right")!;
    const ids = () => [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")].map((tab) => tab.dataset.viewId);
    const outline = right.querySelector<HTMLElement>('.declared-view-panel[data-view-id="outline"]')!;
    const design = docPanel("draw.design");
    views.showSurfacePanels([design], ["outline"]);
    expect(ids()).toEqual(["backlinks", "draw.design"]);
    expect(outline.hidden).toBe(true);
    expect(outline.hasAttribute("role"), "senza scheda non è un pannello di scheda").toBe(false);
    // Rimontate, le view lasciate fuori restano fuori.
    await views.mountDeclaredViews();
    expect(ids()).toEqual(["backlinks", "draw.design"]);
    views.showSurfacePanels([]);
    expect(ids()).toEqual(["outline", "backlinks"]);
    listViews.mockReset();
    listViews.mockResolvedValue([]);
  });
  it("gli stessi pannelli di nuovo (un'altra nota) non rifanno l'ispettore, se non lo si chiede", async () => {
    listViews.mockResolvedValue([{ ...spec("outline", "right_sidebar"), follows: ["document"] }]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const right = document.getElementById("views-right")!;
    const tabs = () => [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
    const comments = docPanel("doc.comments");
    views.showSurfacePanels([comments]);
    const before = tabs();
    views.showSurfacePanels([comments]);
    expect(tabs()).toEqual(before);
    expect(tabs().every((tab, i) => tab === before[i]), "le stesse schede, non ricostruite").toBe(true);
    // Un titolo cambiato (la lingua) le rifà apposta.
    views.showSurfacePanels([comments], [], { rebuild: true });
    expect(tabs().map((tab) => tab.dataset.viewId)).toEqual(["outline", "doc.comments"]);
    expect(tabs()[1] === before[1], "rifatte su richiesta").toBe(false);
    views.showSurfacePanels([]);
    listViews.mockReset();
    listViews.mockResolvedValue([]);
  });
});

/// Ogni superficie che il contratto nomina è **classificata** da questa shell:
/// ospitata in un contenitore, aperta in un riquadro, o non ospitata con una
/// ragione da dire a chi ha scritto la view.
///
/// L'elenco non è scritto qui: si estrae dal mirror generato
/// (`host/enums.generated.ts`, decisione 0053), che viene dall'`enum` di
/// `fub-abi`. È la differenza che la §23.2 ha misurato — un presidio esaustivo
/// **per costruzione** invece che a memoria — ed è la ragione per cui questo
/// blocco esiste: il `switch` di `surfaceContainer` lo tiene già onesto il
/// compilatore, ma il compilatore non vede che tre superfici tornano `null` e
/// solo due hanno una ragione scritto. Quella terza è `main`, che è ospitata da
/// un riquadro e non da un contenitore, e la differenza fra «non ancora» e «non
/// si può» è tutta lì.
///
/// Chi aggiunge una superficie al contratto trova questo rosso prima di M5.
describe("il margine a riquadri, sul computer", () => {
  const RIGHT = ["outline", "history", "backlinks", "properties", "calendar", "tasks"].map((id) => ({
    ...spec(id, "right_sidebar"),
    follows: id === "calendar" || id === "tasks" ? [] : ["document"],
  })) as unknown as ViewSpec[];
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("#views-right > .box:not([hidden])")].map((el) => el.dataset.box);
  const drawn = (id: string) => renderView.mock.calls.filter(([view]) => view === id).length;

  async function mountRight() {
    focusedDoc = "Nota.md";
    listViews.mockResolvedValue(RIGHT);
    const views = await loadViews("desktop");
    await views.mountDeclaredViews();
    document.getElementById("right-pane")!.hidden = false;
    return views;
  }
  beforeEach(() => {
    setViewState.mockClear();
  });
  afterEach(() => {
    focusedDoc = undefined;
    listViews.mockReset();
    listViews.mockResolvedValue([]);
    viewState.mockReset();
    viewState.mockResolvedValue(null);
  });

  it("mostra più riquadri insieme, e `selectInspectorTab` apre la scheda di quello chiesto", async () => {
    const views = await mountRight();
    expect(document.getElementById("right-pane")!.dataset.margin).toBe("pila");
    expect(document.querySelector(".inspector-tab")).toBeNull();
    expect(shown()).toEqual(["outline", "history"]);
    expect(views.selectInspectorTab("backlinks")).toBe(true);
    expect(shown()).toEqual(["backlinks", "properties"]);
    expect(views.selectInspectorTab("calendar")).toBe(true);
    expect(shown()).toEqual(["calendar", "tasks"]);
    expect(views.selectInspectorTab("nessuna")).toBe(false);
    expect(shown()).toEqual(["calendar", "tasks"]);
  });

  it("la scheda scelta nel vecchio ispettore si converte e si scrive", async () => {
    viewState.mockImplementation(async (key) => (key === "inspector.tab" ? "backlinks" : null));
    await mountRight();
    await vi.waitFor(() => expect(shown()).toEqual(["backlinks", "properties"]));
    expect(setViewState.mock.calls.some(([key]) => key === "margin.layout")).toBe(true);
  });

  it("una view invecchiata da nascosta si ridisegna quando la sua scheda si vede", async () => {
    const views = await mountRight();
    const { refreshPanel } = await import("./panel-host");
    renderView.mockClear();
    await refreshPanel("backlinks");
    expect(drawn("backlinks")).toBe(0);
    views.selectInspectorTab("backlinks");
    await vi.waitFor(() => expect(drawn("backlinks")).toBe(1));
  });

  it("la colonna si chiama «Margine» solo sul computer", async () => {
    await mountRight();
    const pane = document.getElementById("right-pane")!;
    expect(pane.getAttribute("aria-label")).toBe("Margine");
    listViews.mockResolvedValue(RIGHT);
    const phone = await loadViews();
    await phone.mountDeclaredViews();
    expect(document.querySelector(".inspector-tab")).not.toBeNull();
    expect(document.getElementById("right-pane")!.getAttribute("aria-label")).not.toBe("Margine");
  });

  it("una view coperta dal documento lascia la scheda, e torna al suo posto dopo", async () => {
    const views = await mountRight();
    views.showSurfacePanels([], ["outline"]);
    expect(shown()).toEqual(["history"]);
    views.showSurfacePanels([]);
    expect(shown()).toEqual(["outline", "history"]);
  });
});

describe("ogni superficie del contratto è classificata", () => {
  /// Le superfici lette dal mirror, nell'ordine in cui il contratto le dichiara.
  const FROM_CONTRACT = [
    .../export type ViewSurface =([\s\S]*?);/.exec(generatedEnums)![1].matchAll(/"([a-z_]+)"/g),
  ].map((m) => m[1]);

  /// Dove finisce una view che dichiara quella superficie. `null` vuol dire che
  /// la shell non la ospita e lo **dice**, invece di perderla in silenzio.
  const EXPECTED: Record<string, string | null> = {
    left_sidebar: "views-left",
    right_sidebar: "views-right",
    bottom: "views-bottom",
    status_bar: "views-status",
    ribbon: "views-ribbon",
    modal: "views-modal",
    settings_tab: "views-settings",
    main: "riquadro",
    menu: "app-menu-extra",
    context_menu: null,
  };

  it("il mirror generato e questo banco parlano delle stesse superfici", () => {
    expect(FROM_CONTRACT.length).toBeGreaterThan(0);
    expect([...FROM_CONTRACT].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const surface of Object.keys(EXPECTED)) {
    const where = EXPECTED[surface];

    it(`\`${surface}\` finisce ${where === null ? "in un avviso con la sua ragione" : `in \`${where}\``}`, async () => {
      if (where === "views-status" && !document.getElementById("views-status")) {
        // Sul computer `#views-status` nasce a runtime dentro `footer.pane-status` (T11).
        const footer = document.createElement("footer");
        footer.className = "pane-status";
        const host = document.createElement("span");
        host.id = "views-status";
        host.className = "status-words";
        footer.append(host);
        document.getElementById("panes")?.append(footer);
      }
      listViews.mockResolvedValueOnce([spec("prova", surface as ViewSpec["surface"])]);
      const views = await loadViews();
      await views.mountDeclaredViews();

      if (where === "riquadro") {
        // L'area principale si dichiara e aspetta: non è montata, è
        // **disponibile**. È la strada che la 0079 ha aperto e che la §23.2 ha
        // verificato esistere davvero — un riquadro tiene una view, non per
        // forza un documento.
        expect(views.primaryViews().map((s) => s.id)).toEqual(["prova"]);
        return;
      }

      expect(views.primaryViews()).toHaveLength(0);
      if (where === null) {
        // Non ospitata: nessun contenitore la prende, e nessuno la monta di
        // nascosto altrove.
        expect(renderView).not.toHaveBeenCalled();
        return;
      }
      // `#views-ribbon` ha un figlio permanente (`#rail-shell`, §Fase 2):
      // la view si aggiunge dopo, non lo sostituisce. `#views-right` ha titolo
      // + tablist dell'inspector sopra il pannello (U38: titolo testuale preso
      // dal registro, tab come selettore).
      const expectedChildren = where === "views-ribbon" ? 2 : where === "views-right" ? 3 : 1;
      expect(document.getElementById(where)!.children).toHaveLength(expectedChildren);
    });
  }
});

describe("un rimontaggio che non riesce", () => {
  it("non svuota la shell: si chiede prima e si smonta dopo", async () => {
    // Il difetto 0088, e il caso che lo rende grave è quello **senza nessuna
    // concorrenza**: un solo rigetto. Prima, `mountDeclaredViews` buttava giù
    // pannelli, alberi, mappe e i sette contenitori, e *poi* chiedeva l'elenco;
    // se la domanda falliva non c'era nessun `catch` da nessuna parte, e la
    // shell restava vuota per sempre — nemmeno un riquadro poteva più riaprire
    // una view principale, perché `primaryViews()` era diventata vuota.
    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar"), spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    const beforeSidebar = document.querySelector("#views-left")!.childElementCount;
    expect(beforeSidebar).toBeGreaterThan(0);
    expect(views.primaryViews().map((s) => s.id)).toEqual(["graph"]);

    listViews.mockRejectedValueOnce(new Error("kernel in riavvio"));
    await expect(views.mountDeclaredViews()).rejects.toThrow("kernel in riavvio");

    // Vecchio, ma vivo: è la peggiore delle due cose che si possono avere e la
    // migliore delle due che si possono scegliere.
    expect(document.querySelector("#views-left")!.childElementCount).toBe(beforeSidebar);
    expect(views.primaryViews().map((s) => s.id)).toEqual(["graph"]);
  });

  it("due rimontaggi insieme: il vecchio non smonta ciò che il nuovo ha montato", async () => {
    // L'altra metà del 0088, quella che un token chiude. L'ordine di arrivo lo
    // decide il banco, non due latenze sperate.
    const views = await loadViews();
    let resolveOld!: (v: ViewSpec[]) => void;
    listViews.mockImplementationOnce(
      () =>
        new Promise<ViewSpec[]>((res) => {
          resolveOld = res;
        }),
    );
    const old = views.mountDeclaredViews();

    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar")]);
    await views.mountDeclaredViews();
    const afterTheNewItem = document.querySelector("#views-left")!.innerHTML;

    // Il vecchio risponde adesso, con un elenco diverso: se arrivasse a montare,
    // smonterebbe prima tutto ciò che il nuovo ha appena messo.
    resolveOld([spec("backlinks", "left_sidebar"), spec("stats", "right_sidebar")]);
    await old;

    expect(document.querySelector("#views-left")!.innerHTML).toBe(afterTheNewItem);
    // U42: a destra non c'è nessuna vista, e l'ispettore lo dice con una
    // tablist di stato vuoto — un figlio, non zero.
    expect(document.querySelector("#views-right")!.childElementCount).toBe(1);
  });
});
describe("lifecycle delle view dichiarate", () => {
  it("un render vecchio non riscrive il contenitore dopo un rimontaggio", async () => {
    const views = await loadViews();
    let resolveOld!: (tree: UiNode) => void;
    renderView.mockImplementationOnce(
      () =>
        new Promise<UiNode>((resolve) => {
          resolveOld = resolve;
        }),
    );
    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar")]);
    const oldMount = views.mountDeclaredViews();

    // Lascia che la prima discovery arrivi fino alla chiamata lenta al provider,
    // ma non aspettare `oldMount`: il suo render è deliberatamente in volo.
    for (let i = 0; i < 12 && renderView.mock.calls.length === 0; i += 1) {
      await Promise.resolve();
    }
    expect(renderView).toHaveBeenCalledTimes(1);

    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar")]);
    renderView.mockResolvedValueOnce(emptyTree("nuovo"));
    await views.mountDeclaredViews();
    const host = document.querySelector("#views-left .declared-view")!;
    expect(host.textContent).toContain("nuovo");

    resolveOld(emptyTree("vecchio"));
    await oldMount;
    expect(host.textContent).toContain("nuovo");
    expect(host.textContent).not.toContain("vecchio");
  });

  it("chiudere il parent invalida un render differito e svuota il pannello", async () => {
    listViews.mockResolvedValueOnce([spec("tags", "left_sidebar")]);
    let resolveRender!: (tree: UiNode) => void;
    renderView.mockImplementationOnce(
      () =>
        new Promise<UiNode>((resolve) => {
          resolveRender = resolve;
        }),
    );
    const views = await loadViews();
    const parent = openLifetime();
    const mounting = views.mountDeclaredViews(parent);
    const host = document.getElementById("views-left")!;

    for (let i = 0; i < 12 && renderView.mock.calls.length === 0; i += 1) {
      await Promise.resolve();
    }
    expect(renderView).toHaveBeenCalledTimes(1);

    parent.close();
    expect(host.childElementCount).toBe(0);
    expect(views.primaryViews()).toEqual([]);
    const { registeredPanels } = await import("./panel-host");
    expect(registeredPanels()).toEqual([]);

    resolveRender(emptyTree("arrivato dopo la chiusura"));
    await mounting;
    expect(host.childElementCount).toBe(0);
    expect(host.textContent).not.toContain("arrivato dopo la chiusura");
    expect(registeredPanels()).toEqual([]);
  });

  it("un'azione tardiva non riscrive un riquadro chiuso e rimontato", async () => {
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();

    const oldTree: UiNode = {
      node: "list_item",
      title: "prima",
      subtitle: null,
      action: { action: "tardi", payload: null },
      selected: false,
    };
    const newTree = emptyTree("nuovo");
    const lateTree = emptyTree("tardivo");
    let resolveAction!: (update: ViewUpdate) => void;
    const actionResponse = new Promise<ViewUpdate>((resolve) => {
      resolveAction = resolve;
    });
    const pane = document.createElement("div");
    document.body.appendChild(pane);
    renderView.mockImplementationOnce(async () => oldTree);
    viewAction.mockImplementationOnce(() => actionResponse);
    await views.mountViewInPane("graph", "same", pane);

    pane.querySelector<HTMLElement>(".ui-list-item")!.click();
    await Promise.resolve();
    expect(viewAction).toHaveBeenCalledTimes(1);
    views.unmountViewFromPane("graph", "same");

    renderView.mockImplementationOnce(async () => newTree);
    await views.mountViewInPane("graph", "same", pane);
    expect(pane.textContent).toContain("nuovo");

    resolveAction({ kind: "replace", root: lateTree });
    await Promise.resolve();
    await Promise.resolve();
    expect(pane.textContent).toContain("nuovo");
    expect(pane.textContent).not.toContain("tardivo");
  });

  it("la trappola modale appartiene al parent e si stacca a chiusura pagina", async () => {
    listViews.mockResolvedValueOnce([spec("confirm", "modal")]);
    const views = await loadViews();
    const parent = openLifetime();
    await views.mountDeclaredViews(parent);

    const modal = document.getElementById("views-modal")!;
    expect(modal.hidden).toBe(false);
    expect(modal.querySelector(".declared-view")).not.toBeNull();
    parent.close();

    expect(modal.hidden).toBe(true);
    expect(modal.childElementCount).toBe(0);
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(modal.hidden).toBe(true);
  });
});

describe("la scrittura di un'azione di view (IMP-109)", () => {
  /// Una proprietà cambiata dall'ispettore riscrive la nota aperta: è un gesto
  /// di chi la guarda, e la sessione non deve dirlo con «è cambiato su disco ed
  /// è stato ricaricato». L'annuncio parte **prima** della chiamata (l'evento
  /// arriva mentre il comando scrive) e si ritira poco dopo la risposta.
  it("annuncia la scrittura della nota a fuoco prima dell'azione, e dopo la risposta ne accorcia la scadenza", async () => {
    try {
      expectDocumentWrite.mockClear();
      writeWithdrawn.mockClear();
      focusedDoc = "index.md";
      listViews.mockResolvedValueOnce([spec("graph", "main")]);
      const views = await loadViews();
      await views.mountDeclaredViews();
      renderView.mockImplementationOnce(async () => ({
        node: "list_item", title: "voce", subtitle: null, action: { action: "set", payload: null }, selected: false,
      }));
      const pane = document.createElement("div");
      document.body.appendChild(pane);
      await views.mountViewInPane("graph", "main", pane);

      let answer!: (update: ViewUpdate) => void;
      let calledAfterAnnouncement = false;
      viewAction.mockImplementationOnce(() => {
        calledAfterAnnouncement = expectDocumentWrite.mock.calls.length === 1;
        return new Promise<ViewUpdate>((resolve) => (answer = resolve));
      });
      pane.querySelector<HTMLElement>(".ui-list-item")!.click();
      await vi.waitFor(() => expect(viewAction).toHaveBeenCalledTimes(1));
      expect(expectDocumentWrite).toHaveBeenCalledWith("index.md");
      expect(calledAfterAnnouncement, "annunciata prima della chiamata").toBe(true);
      expect(writeWithdrawn, "mentre il comando scrive l'annuncio resta").not.toHaveBeenCalled();
      answer({ kind: "none" });
      // Non ritirato del tutto: l'evento può arrivare dopo la risposta.
      await vi.waitFor(() => expect(writeWithdrawn).toHaveBeenCalledWith(1500));
      expect(writeWithdrawn).toHaveBeenCalledTimes(1);
    } finally {
      focusedDoc = undefined;
    }
  });

  it("senza una nota a fuoco non annuncia niente", async () => {
    expectDocumentWrite.mockClear();
    focusedDoc = null;
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    renderView.mockImplementationOnce(async () => ({
      node: "list_item", title: "voce", subtitle: null, action: { action: "set", payload: null }, selected: false,
    }));
    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("graph", "main", pane);
    pane.querySelector<HTMLElement>(".ui-list-item")!.click();
    await vi.waitFor(() => expect(viewAction).toHaveBeenCalledTimes(1));
    expect(expectDocumentWrite).not.toHaveBeenCalled();
    focusedDoc = undefined;
  });
});

describe("il vault di una view (FUB-001)", () => {
  /// Senza il nome l'host risponde col vault **corrente**, e «corrente» cambia
  /// aprendone un altro mentre una view è ancora sullo schermo: un'azione che
  /// scrive (la cronologia che ripristina una versione, il cestino che
  /// ripristina una nota) finirebbe nel vault sbagliato. La view nomina quello
  /// in cui è stata montata, per l'elenco, per il disegno e per l'azione.
  it("elenco, disegno e azione nominano il vault in cui la view è montata", async () => {
    listViews.mockClear();
    const { state } = await import("../state/store");
    state.vaultRoot = "/a";
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    expect(listViews).toHaveBeenLastCalledWith("/a");

    const tree: UiNode = {
      node: "list_item",
      title: "voce",
      subtitle: null,
      action: { action: "ripristina", payload: null },
      selected: false,
    };
    renderView.mockImplementationOnce(async () => tree);
    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("graph", "main", pane);
    expect(renderView).toHaveBeenLastCalledWith("graph", "main", null, "/a");

    // Fra il disegno e il click l'utente apre un altro vault.
    state.vaultRoot = "/b";
    pane.querySelector<HTMLElement>(".ui-list-item")!.click();
    await vi.waitFor(() => expect(viewAction).toHaveBeenCalledTimes(1));
    const args = viewAction.mock.calls[0] as unknown as unknown[];
    expect(args[0]).toBe("graph");
    expect(args[args.length - 1], "l'azione va al vault della view, non al corrente").toBe("/a");
    expect(args).not.toContain("/b");
  });

  it("senza un vault aperto le chiamate restano com'erano", async () => {
    listViews.mockClear();
    const { state } = await import("../state/store");
    state.vaultRoot = "";
    listViews.mockResolvedValueOnce([spec("graph", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    expect(listViews).toHaveBeenLastCalledWith();

    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("graph", "main", pane);
    expect(renderView).toHaveBeenLastCalledWith("graph", "main", null);
  });
});

describe("la Cronologia con un testo conservato", () => {
  /// La forma è quella che disegna `fub_features::versioning::view` (le
  /// stringhe come le scrive il catalogo italiano): la nota del testo
  /// conservato al posto della variazione, la riga «Conservata: …» in
  /// anteprima, e dopo un ripristino la riga con «Annulla».
  const tree: UiNode = {
    node: "stack",
    dir: "column",
    gap: 1,
    children: [
      { node: "text", content: "Versioni: 3" },
      {
        node: "stack",
        dir: "row",
        gap: 4,
        key: "restore-undo",
        children: [
          { node: "text", content: "Ripristinata la versione del 18 novembre 2026, 10:12." },
          { node: "button", label: "Annulla", intent: "neutral", action: { action: "undo_restore", payload: { doc: "Nota.md" } } },
        ],
      },
      {
        node: "list",
        items: [
          { node: "list_item", key: "3", title: "18 novembre 2026, 10:40", subtitle: "Testo scartato nel conflitto del 18 novembre 2026, 10:40", action: { action: "preview", payload: { doc: "Nota.md", ts: 3 } }, selected: true },
          { node: "list_item", key: "2", title: "18 novembre 2026, 10:12", subtitle: "Versione attuale", action: { action: "preview", payload: { doc: "Nota.md", ts: 2 } }, selected: false },
        ],
      },
      {
        node: "section",
        title: "Versione del 18 novembre 2026, 10:40",
        collapsed: false,
        key: "preview:3",
        children: [
          { node: "text", content: "Conservata: Testo scartato nel conflitto del 18 novembre 2026, 10:40" },
          { node: "stack", dir: "row", gap: 4, children: [
            { node: "button", label: "Ripristina", intent: "primary", action: { action: "restore", payload: { doc: "Nota.md", ts: 3 } } },
          ] },
        ],
      },
    ],
  };

  /// IMP-136: conservare un testo non scrive la nota, quindi nessun
  /// `document_changed` invecchia il pannello. Lo invita il kernel, con un
  /// `view_invalidated` della Cronologia: la scheda già aperta si ridisegna, e
  /// quella chiusa mostra la voce nuova appena si apre — non «Nessuna
  /// versione.», l'albero che aveva prima del conflitto.
  it("un invito del kernel porta la voce conservata nella scheda aperta e in quella chiusa", async () => {
    let current: UiNode = emptyTree("Nessuna versione.");
    renderView.mockImplementation(async (view) => (view === "history" ? current : emptyTree("vuoto")));
    try {
      listViews.mockResolvedValueOnce([spec("outline", "right_sidebar"), spec("history", "right_sidebar")]);
      const views = await loadViews();
      const { forwardNotice } = await import("../state/kernel");
      const panelHost = await import("./panel-host");
      await views.mountDeclaredViews();
      const lifetime = openLifetime();
      views.mountViewInvalidation(lifetime);
      const invite = async (): Promise<void> => {
        forwardNotice({
          event: { type: "view_invalidated", view: "history", instance: null },
          origin: { actor: { kind: "kernel" }, batch: null },
        });
        await vi.waitFor(() => expect(renderView.mock.calls[renderView.mock.calls.length - 1]?.[0]).toBe("history"));
        await new Promise((resolve) => setTimeout(resolve, 0));
      };

      const right = document.getElementById("views-right")!;
      const tabs = [...right.querySelectorAll<HTMLButtonElement>(".inspector-tab")];
      const content = right.querySelector<HTMLElement>('.declared-view[data-view-id="history"]')!;
      tabs[1]!.click();
      await vi.waitFor(() => expect(content.textContent).toContain("Nessuna versione."));

      // Aperta durante il conflitto: si ridisegna all'invito.
      current = tree;
      renderView.mockClear();
      await invite();
      expect(content.textContent).toContain("Testo scartato nel conflitto del 18 novembre 2026");

      // Chiusa durante il conflitto: alla riapertura c'è l'albero dell'invito.
      current = emptyTree("Nessuna versione.");
      await panelHost.refreshPanel("history");
      expect(content.textContent).toContain("Nessuna versione.");
      tabs[0]!.click();
      current = tree;
      renderView.mockClear();
      forwardNotice({
        event: { type: "view_invalidated", view: "history", instance: null },
        origin: { actor: { kind: "kernel" }, batch: null },
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(renderView, "chiusa, non si chiede").not.toHaveBeenCalled();
      expect(content.textContent, "chiusa, non si disegna").toContain("Nessuna versione.");
      tabs[1]!.click();
      await vi.waitFor(() => expect(content.textContent).toContain("Testo scartato nel conflitto del 18 novembre 2026"));
      expect(renderView).toHaveBeenCalledTimes(1);
      lifetime.close();
    } finally {
      renderView.mockImplementation(async () => emptyTree("vuoto"));
    }
  });

  it("mostra la nota sulla versione e «Annulla» manda l'annullamento del ripristino", async () => {
    viewAction.mockClear();
    const { state } = await import("../state/store");
    state.vaultRoot = "";
    listViews.mockResolvedValueOnce([spec("history", "main")]);
    const views = await loadViews();
    await views.mountDeclaredViews();
    renderView.mockImplementationOnce(async () => tree);
    const pane = document.createElement("div");
    document.body.appendChild(pane);
    await views.mountViewInPane("history", "main", pane);

    const kept = [...pane.querySelectorAll<HTMLElement>(".ui-list-item")][0]!;
    expect(kept.textContent).toContain("Testo scartato nel conflitto del 18 novembre 2026");
    expect(pane.textContent).toContain("Conservata: Testo scartato nel conflitto");
    expect(pane.textContent).toContain("Ripristinata la versione del 18 novembre 2026");
    const undo = [...pane.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Annulla");
    expect(undo, "«Annulla» dopo il ripristino").toBeDefined();

    undo!.click();
    await vi.waitFor(() => expect(viewAction).toHaveBeenCalledTimes(1));
    const args = viewAction.mock.calls[0] as unknown as unknown[];
    expect(args[0]).toBe("history");
    expect(args[3]).toBe("undo_restore");
    expect(args[4]).toEqual({ doc: "Nota.md" });
  });
});
