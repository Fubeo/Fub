// @vitest-environment happy-dom
//
// I menu del tasto destro sulle cose dentro il testo (C8–C11, C21, C22 del
// prototipo): il commento, la persona, la scadenza, il valore di una cella e
// le schede di un PDF e di un documento. Ogni voce fa il gesto che la
// superficie ha già; qui si guarda che lo faccia sul file giusto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import type { SurfaceMenu, SurfaceMenuEntry, SurfaceMenuItem } from "../../../core/editor-menu";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { markdownComments } from "./comments/discussions";
import { forgetSigner } from "./comments/author";
import { linkAt } from "./menu";
import { elementMenu, pointMenu, propertiesMenu, type PlaceMenuHost } from "./place-menus";
import type { CellReading, CellRef, CellValues } from "./cell-value";
import type { LiveCard, LiveCards } from "./live-cards";
import { mountMarkdownSurface } from "./surface";
import { state as store } from "../../../../state/store";
import { parsedView } from "./test-support";

const notices = vi.hoisted(() => ({ calls: [] as { message: string; action?: { label: string; run: () => void } }[] }));
vi.mock("../../../../ui/notify", () => ({
  notify: (message: string, _tone: string, action?: { label: string; run: () => void }) => notices.calls.push({ message, action }),
}));
vi.mock("../../../../host/query", () => ({
  settings: async () => [{ spec: { key: "profile.name" }, value: "Anna Bianchi" }, { spec: { key: "comments.author" }, value: "nome" }],
}));
vi.mock("../../../../host/ipc", () => ({ api: { setSetting: async () => {} } }));

const views: EditorView[] = [];
const destroyers: (() => void)[] = [];

beforeEach(() => {
  notices.calls.length = 0;
  forgetSigner();
});
afterEach(() => {
  for (const destroy of destroyers.splice(0)) destroy();
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/// Ciò che il menu ha fatto: i link aperti, le azioni, le copie, le sbirciate.
interface Calls {
  opened: [string, string | null, string | null][];
  actions: string[];
  copied: string[];
  peeked: string[];
}

function mount(doc: string, extra: Partial<PlaceMenuHost> = {}, extensions = [] as never[]) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: EditorSelection.single(0),
      extensions: [history(), markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} }), ...extensions],
    }),
  });
  parsedView(view);
  views.push(view);
  const calls: Calls = { opened: [], actions: [], copied: [], peeked: [] };
  let editable = true;
  const host: PlaceMenuHost = {
    read: (read) => read(view.state),
    write: (change) => {
      if (!editable) return false;
      const spec = change(view.state);
      if (!spec) return false;
      view.dispatch(spec);
      return true;
    },
    view: (gesture) => gesture(view),
    editable: () => editable,
    copy: (text) => void calls.copied.push(text),
    openLink: (page, heading, block) => void calls.opened.push([page, heading, block]),
    editHere: () => false,
    docId: () => "notes/current.md",
    isPerson: (page) => page.startsWith("Persone/"),
    peek: (page) => void calls.peeked.push(page),
    comments: { at: () => null, open: () => {}, resolve: () => {} },
    runAction: (id) => (calls.actions.push(id), true),
    cellValues: null,
    liveCards: null,
    ...extra,
  };
  return { view, host, calls, lock: () => { editable = false; } };
}

const items = (menu: SurfaceMenu | null): SurfaceMenuItem[] =>
  (menu?.context ?? []).filter((entry): entry is SurfaceMenuItem => typeof entry !== "string");
const labels = (menu: SurfaceMenu | null): string[] =>
  (menu?.context ?? []).map((entry: SurfaceMenuEntry) => (typeof entry === "string" ? "—" : entry.label));
const item = (menu: SurfaceMenu | null, id: string): SurfaceMenuItem => {
  const found = items(menu).find((each) => each.id === id);
  if (!found) throw new Error(`nessuna voce ${id} in ${labels(menu).join(", ")}`);
  return found;
};
const point = (host: PlaceMenuHost, view: EditorView, pos: number) =>
  pointMenu(host, pos, linkAt(view.state, pos));

describe("C9 · la persona", () => {
  const DOC = "Chiedi a [[Persone/Anna Rossi]] domani.\n";
  const AT = DOC.indexOf("Anna");

  it("ha il suo nome, apre la sua nota, sbircia e toglie la menzione lasciando il nome", () => {
    const { view, host, calls } = mount(DOC);
    const menu = point(host, view, AT);
    expect(menu?.target).toMatchObject({ kind: "person", name: "Anna Rossi" });
    expect(labels(menu)).toEqual(["Apri la nota di Anna", "Sbircia", "—", "Togli la menzione"]);
    item(menu, "markdown.person.open").run!();
    item(menu, "markdown.link.peek").run!();
    expect(calls.opened).toEqual([["Persone/Anna Rossi", null, null]]);
    expect(calls.peeked).toEqual(["Persone/Anna Rossi"]);
    item(menu, "markdown.person.remove").run!();
    expect(view.state.doc.toString()).toBe("Chiedi a Anna Rossi domani.\n");
  });

  it("non toglie un altro link arrivato allo stesso posto", () => {
    const { view, host } = mount(DOC);
    const menu = point(host, view, AT);
    const other = "Chiedi a [[Progetti/Tetto nuovo della casa]].\n";
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: other } });
    item(menu, "markdown.person.remove").run!();
    expect(view.state.doc.toString()).toBe(other);
  });

  it("con l'alias il nome è l'alias; un link che non è una persona ha il menu del link", () => {
    const { view, host } = mount("Con [[Persone/Anna Rossi|Anna R.]] e [[Ricette]].\n");
    expect(point(host, view, 8)?.target.name).toBe("Anna R.");
    expect(point(host, view, 40)).toBeNull();
  });

  it("in sola lettura si apre e si sbircia, non si toglie", () => {
    const { view, host, lock } = mount(DOC);
    lock();
    expect(labels(point(host, view, AT))).toEqual(["Apri la nota di Anna", "Sbircia"]);
  });
});

describe("C10 · la scadenza", () => {
  const DOC = "- [ ] Manda il preventivo 📅 2026-11-16 #lavoro\n";
  const AT = DOC.indexOf("2026");

  it("dice la data per esteso; Cambia la data e il promemoria sono le azioni del compito", () => {
    const { view, host, calls } = mount(DOC);
    const menu = point(host, view, AT);
    expect(menu?.target).toMatchObject({ kind: "due", name: "16 novembre 2026" });
    expect(labels(menu)).toEqual(["Cambia la data…", "Aggiungi un promemoria…", "—", "Togli la scadenza"]);
    item(menu, "markdown.due").run!();
    item(menu, "markdown.reminder").run!();
    expect(calls.actions).toEqual(["markdown.due", "markdown.reminder"]);
  });

  it("«Togli la scadenza» toglie soltanto la data, e fuori dalla data il menu è un altro", () => {
    const { view, host } = mount(DOC);
    item(point(host, view, AT), "markdown.due.remove").run!();
    expect(view.state.doc.toString()).toBe("- [ ] Manda il preventivo #lavoro\n");
    expect(point(host, view, DOC.indexOf("preventivo"))).toBeNull();
  });

  it("una data che non esiste si legge com'è scritta", () => {
    const { view, host } = mount("- [ ] Pane 📅 2026-02-31\n");
    expect(point(host, view, 16)?.target.name).toBe("📅 2026-02-31");
  });
});

describe("C8 · il commento", () => {
  const NOTE = "Il {==passo==}{>>@Anna Bianchi 2026-11-08 17:40: Va riscritto.<<} poi.\n";
  const AT = NOTE.indexOf("passo") + 2;

  function withComments(doc: string) {
    let view: EditorView | null = null;
    const comments = markdownComments({
      forms: () => undefined,
      mode: () => "live_preview",
      readOnly: () => false,
      withView: (run) => (view ? run(view) : null),
      reading: () => document.createElement("div"),
      focus: () => view?.focus(),
    });
    destroyers.push(() => comments.destroy());
    const mounted = mount(doc, { comments }, [comments.extension()] as never[]);
    view = mounted.view;
    return mounted;
  }

  it("apre la discussione, copia il testo commentato e risolve con l'avviso e «Annulla»", async () => {
    const { view, host, calls } = withComments(NOTE);
    const menu = point(host, view, AT);
    expect(menu?.target).toMatchObject({ kind: "comment", name: "passo" });
    expect(labels(menu)).toEqual(["Apri la discussione", "Risolvi", "Copia il testo commentato"]);
    item(menu, "markdown.comment.copy").run!();
    expect(calls.copied).toEqual(["passo"]);
    item(menu, "markdown.comment.resolve").run!();
    expect(view.state.doc.toString()).toContain("%%fub:risolto");
    expect(view.state.doc.toString()).not.toContain("{==");
    const notice = notices.calls[notices.calls.length - 1]!;
    notice.action!.run();
    expect(view.state.doc.toString()).toBe(NOTE);
  });

  it("fuori dal commento non c'è", () => {
    const { view, host } = withComments(NOTE);
    expect(point(host, view, NOTE.indexOf("poi"))).toBeNull();
  });
});

describe("C11 · il valore dal foglio", () => {
  const DOC = "Il totale è ![[Conti.xlsx#Budget!C7|value]] euro.\n";

  function withValue(reading: CellReading | null) {
    const opened: CellRef[] = [];
    const values = {
      watch: () => ({ current: () => reading, stop: () => {} }),
      open: (ref: CellRef) => void opened.push(ref),
    } as unknown as CellValues;
    const mounted = mount(DOC, { cellValues: values });
    const widget = document.createElement("span");
    widget.className = "cm-fub-cell-value";
    widget.textContent = "1.250";
    // Il valore reso sta dove sta l'embed nel testo.
    vi.spyOn(mounted.view, "posAtDOM").mockReturnValue(DOC.indexOf("!"));
    return { ...mounted, opened, widget };
  }

  it("apre il foglio sulla cella, copia il valore e lo ferma come testo", () => {
    const { view, host, calls, opened, widget } = withValue({ state: "value", text: "1.250", error: false, stale: false });
    const menu = elementMenu(host, widget);
    expect(menu?.target).toMatchObject({ kind: "value", name: "Conti.xlsx · Budget!C7" });
    expect(labels(menu)).toEqual(["Apri il foglio su questa cella", "Copia il valore", "Ferma il valore com'è adesso"]);
    item(menu, "markdown.value.open").run!();
    expect(opened).toEqual([{ page: "Conti.xlsx", part: "Budget!C7", sheet: "Budget", cell: "C7" }]);
    item(menu, "markdown.value.copy").run!();
    expect(calls.copied).toEqual(["1.250"]);
    item(menu, "markdown.value.freeze").run!();
    expect(view.state.doc.toString()).toBe("Il totale è 1.250 euro.\n");
  });

  it("senza un valore da leggere non copia e non ferma, e lo dice", () => {
    const { host, widget } = withValue({ state: "lost" });
    const menu = elementMenu(host, widget);
    expect(labels(menu)).toEqual(["Apri il foglio su questa cella", "Ferma il valore com'è adesso"]);
    expect(item(menu, "markdown.value.freeze")).toMatchObject({ enabled: false });
    expect(item(menu, "markdown.value.freeze").description).toMatch(/non si legge/);
  });

  it("l'embed cambiato nel frattempo non si sovrascrive", () => {
    const { view, host, widget } = withValue({ state: "value", text: "1.250", error: false, stale: false });
    const menu = elementMenu(host, widget);
    view.dispatch({ changes: { from: DOC.indexOf("C7"), to: DOC.indexOf("C7") + 2, insert: "C8" } });
    item(menu, "markdown.value.freeze").run!();
    expect(view.state.doc.toString()).toContain("![[Conti.xlsx#Budget!C8|value]]");
  });
});

describe("C21 e C22 · le schede di un PDF e di un documento", () => {
  function withCard(doc: string, kind: "pdf" | "document", page: string, subpath: string | null, chosen = false) {
    const root = document.createElement("div");
    root.className = "cm-fub-live-card";
    root.textContent = "Il passo scelto della pagina.";
    const extracted: unknown[] = [];
    const card = {
      root,
      embed: { page, subpath, alias: null },
      kind,
      path: page,
      inColumn: false,
      range: () => ({ from: 0, to: doc.trimEnd().length }),
      extractBlocked: () => (kind === "pdf" ? "Gli estratti di PDF arrivano col motore dei PDF." : null),
    } as unknown as LiveCard;
    const cards = {
      at: (target: Element | null) => (target && root.contains(target) ? card : null),
      pageOf: () => 4,
      extract: (each: LiveCard) => (extracted.push(each), true),
    } as unknown as LiveCards;
    const activated: number[] = [];
    const annotated: number[] = [];
    const mounted = mount(doc, {
      liveCards: cards,
      activateCard: (start) => (activated.push(start), true),
      annotateCard: (start) => (annotated.push(start), true),
    });
    document.body.append(root);
    if (chosen) {
      const range = document.createRange();
      range.setStart(root.firstChild!, 3);
      range.setEnd(root.firstChild!, 15);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
    }
    return { ...mounted, root, activated, annotated };
  }

  it("il PDF: la pagina in testa, le voci del prototipo, «Estrai» spento con la ragione", () => {
    const { view, host, calls, root, annotated } = withCard("![[Contratto.pdf#page=2]]\n", "pdf", "Contratto.pdf", "#page=2");
    const menu = elementMenu(host, root);
    expect(menu?.target).toMatchObject({ kind: "pdf", name: "Contratto.pdf · p. 4" });
    expect(labels(menu)).toEqual([
      "Estrai il passo nella nota", "Annota", "Copia il link alla pagina", "—", "Apri in una linguetta", "Mostra come", "—", "Togli dalla nota",
    ]);
    expect(item(menu, "markdown.card.extract")).toMatchObject({ enabled: false, description: expect.stringMatching(/motore dei PDF/) });
    item(menu, "markdown.card.page_link").run!();
    expect(calls.copied).toEqual(["[[Contratto.pdf#page=4]]"]);
    item(menu, "markdown.card.annotate").run!();
    expect(annotated).toEqual([0]);
    item(menu, "markdown.link.open").run!();
    expect(calls.opened).toEqual([["Contratto.pdf", "page=2", null]]);
    expect(item(menu, "markdown.card.remove").danger).toBe(true);
    item(menu, "markdown.card.remove").run!();
    expect(view.state.doc.toString().trim()).toBe("");
  });

  it("il PDF con un passo scelto: Copia e Copia con la citazione vengono prima", () => {
    const { host, calls, root } = withCard("![[Contratto.pdf]]\n", "pdf", "Contratto.pdf", null, true);
    const menu = elementMenu(host, root);
    expect(labels(menu).slice(0, 3)).toEqual(["Copia", "Copia con la citazione", "—"]);
    item(menu, "markdown.card.copy").run!();
    item(menu, "markdown.card.copy_cited").run!();
    expect(calls.copied).toEqual(["passo scelto", "passo scelto [[Contratto.pdf#page=4]]"]);
  });

  it("il documento: Modifica qui attiva la scheda, Copia il link copia l'embed", () => {
    const { host, calls, root, activated } = withCard("![[Relazione.docx]]\n", "document", "Relazione.docx", null);
    const menu = elementMenu(host, root);
    expect(menu?.target).toMatchObject({ kind: "document", name: "Relazione.docx" });
    expect(labels(menu)).toEqual(["Modifica qui", "Apri in una linguetta", "Mostra come", "Copia il link", "—", "Togli dalla nota"]);
    expect(items(menu).find((each) => each.id === "markdown.card.show")!.items!.map((each) => (each as SurfaceMenuItem).label))
      .toEqual(["Scheda", "Link", "Riga"]);
    item(menu, "markdown.card.activate").run!();
    expect(activated).toEqual([0]);
    item(menu, "markdown.card.copy_link").run!();
    expect(calls.copied).toEqual(["![[Relazione.docx]]"]);
  });

  it("una scheda che adesso non si attiva non offre «Modifica qui»", () => {
    const { host, root } = withCard("![[Relazione.docx]]\n", "document", "Relazione.docx", null);
    const menu = elementMenu({ ...host, cardActivates: () => false }, root);
    expect(labels(menu)).not.toContain("Modifica qui");
    expect(labels(menu)).toContain("Apri in una linguetta");
  });
});

describe("le proprietà", () => {
  it("in una nota di Windows si copiano coi suoi a capo", () => {
    const { host, calls } = mount("---\r\ntitolo: Prova\r\n---\r\nTesto\r\n", {}, [EditorState.lineSeparator.of("\r\n")] as never[]);
    item(propertiesMenu(host), "markdown.property.copy").run!();
    expect(calls.copied).toEqual(["---\r\ntitolo: Prova\r\n---\r\n"]);
  });

  it("copiano il blocco in testa e lo svuotano", () => {
    const { view, host, calls } = mount("---\ntitolo: Prova\n---\nTesto\n");
    const menu = propertiesMenu(host);
    item(menu, "markdown.property.copy").run!();
    expect(calls.copied[0]).toContain("titolo: Prova");
    item(menu, "markdown.property.clear").run!();
    expect(view.state.doc.toString()).not.toContain("titolo");
  });
});

describe("dalla superficie", () => {
  it("il tasto destro su una persona dà il menu della persona, su un link quello del link", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const previous = store.currentDoc;
    store.currentDoc = "notes/current.md";
    const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
      onChange: () => {},
      onSelectionChange: () => {},
      onOpenWikilink: () => {},
      onOpenPath: () => {},
      onSearchTag: () => {},
      pageIcons: { icon: () => null, isPerson: (page) => page.startsWith("Persone/"), watch: () => () => {} },
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const view = EditorView.findFromDOM(parent)!;
    try {
      ed.setMode("source");
      ed.buffer.setDoc("Con [[Persone/Anna Rossi]] e [[Ricette]].\n");
      view.dispatch({ selection: { anchor: 8 } });
      expect(ed.contextMenu!(null)?.target.kind).toBe("person");
      view.dispatch({ selection: { anchor: 34 } });
      expect(ed.contextMenu!(null)?.target.kind).toBe("wikilink");
      ed.buffer.setDoc("- [ ] Pane 📅 2026-11-16\n");
      view.dispatch({ selection: { anchor: 17 } });
      expect(ed.contextMenu!(null)?.target.kind).toBe("due");
    } finally {
      ed.destroy();
      parent.remove();
      store.currentDoc = previous;
    }
  });
});
