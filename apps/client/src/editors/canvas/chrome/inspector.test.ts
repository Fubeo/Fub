// @vitest-environment happy-dom
// L'ispettore della lavagna (T58): la lettura delle schede dal testo, l'elenco
// in ordine di lettura, il filtro, il clic che porta la vista sulla scheda e
// la sceglie, l'elenco virtuale, e la superficie che lo offre e lo spegne.
// Poi «Scheda» e «Fili» (T59): la porta di modifica è finta, applica le toppe
// come la tela, e i controlli sono quelli veri del kit.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { EditorSurface, SurfacePanel } from "../../core/registry";
import type { CanvasDocument, CanvasEdge, CanvasNode } from "../model";
import type { CanvasPatch } from "../operation";
import { DROP_MIN_SIZE } from "../drop-layout";
import { canvasCoreReady } from "../wasm/core";
import { mountCanvasSurface } from "../surface";
import {
  boardCards,
  CARD_PANEL_ID,
  cardName,
  CARDS_PANEL_ID,
  colorOf,
  commonValue,
  createCanvasInspector,
  EDGE_PANEL_ID,
  edgePatches,
  filterEntries,
  nodePatches,
  SOURCES_PANEL_ID,
  SOURCES_VIRTUAL_AFTER,
  tipsOf,
  VIRTUAL_AFTER,
  withColor,
  withLabel,
  withSide,
  withTips,
  type CanvasEditPort,
  type CanvasInspector,
  type CanvasSourcesPort,
} from "./inspector";
import { reversedEdge } from "../model";
import { readingOrder } from "../reading-order";
import { t } from "../../../i18n/strings";

beforeAll(async () => {
  await canvasCoreReady();
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const node = (id: string, x: number, y: number, extra: Partial<CanvasNode> = {}): CanvasNode => ({ id, type: "text", x, y, width: 200, height: 80, text: id, ...extra });

/** La lavagna dell'impianto, in piccolo: un gruppo con due note e un testo, e due schede fuori. */
const BOARD: CanvasNode[] = [
  node("pendolo", 700, 20, { type: "file", file: "Fisica/Pendolo semplice.md", text: undefined }),
  node("statistica", 0, 0, { type: "group", label: "Statistica", width: 600, height: 400, text: undefined }),
  node("varianza", 20, 60, { type: "file", file: "Statistica/Varianza.md", text: undefined }),
  node("domande", 300, 60, { text: "# Domande per giovedì\nPerché n − 1?" }),
  node("bessel", 20, 250, { type: "file", file: "Statistica/Correzione di Bessel.pdf", text: undefined }),
  node("esercizi", 0, 500, { text: "Esercizi sulla varianza" }),
];
const source = (nodes: readonly CanvasNode[] = BOARD): string => JSON.stringify({ nodes, edges: [] }, null, 2);

const names = (host: HTMLElement): string[] => [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row .canvas-inspector-name")].map((row) => row.textContent ?? "");

function mountPanel(panel: SurfacePanel): { host: HTMLElement; unmount: () => void } {
  const host = document.createElement("div");
  document.body.append(host);
  return { host, unmount: panel.mount(host) };
}

describe("boardCards", () => {
  it("trova ogni scheda e il byte dove comincia il suo oggetto, BOM e lettere accentate compresi", () => {
    const text = `﻿{"edges":[],"extra":{"nodes":[1]},"nodes":[{"id":"è","type":"text","x":0,"y":0,"width":10,"height":10,"text":"città \\"€\\" 😀"},\n {"id":"b","type":"group","x":5,"y":5,"width":1,"height":1}]}`;
    const read = boardCards(text)!;
    expect(read.nodes.map((each) => each.id)).toEqual(["è", "b"]);
    const bytes = new TextEncoder().encode(text);
    const decoder = new TextDecoder();
    for (const start of read.starts) expect(decoder.decode(bytes.slice(start, start + 6))).toMatch(/^\{"id":/);
    expect(read.starts[0]).toBe(new TextEncoder().encode(text.slice(0, text.indexOf("[{") + 1)).length);
  });

  it("salta ciò che non è una scheda e non legge ciò che non è una lavagna", () => {
    expect(boardCards(`{"nodes":[{"id":"a"},{"id":"b","type":"text","x":0,"y":0,"width":1,"height":1}]}`)!.nodes.map((each) => each.id)).toEqual(["b"]);
    expect(boardCards(`{"edges":[]}`)).toEqual({ nodes: [], starts: [] });
    expect(boardCards(`{"nodes":[`)).toBeNull();
    expect(boardCards(`[]`)).toBeNull();
    expect(boardCards(``)).toBeNull();
  });

  it("una chiave o un valore con una stringa malformata danno null, non un SyntaxError", () => {
    const card = `{"id":"b","type":"text","x":0,"y":0,"width":1,"height":1}`;
    for (const text of [
      `{"\\x":1,"nodes":[${card}]}`,
      `{"a\u0001b":1,"nodes":[${card}]}`,
      `{"\\u12":1,"nodes":[]}`,
      `{"nodes":[{"id":"\\x","type":"text","x":0,"y":0,"width":1,"height":1}]}`,
      `{"nodes":[{"id":"a\u0002","type":"text","x":0,"y":0,"width":1,"height":1}]}`,
    ]) {
      expect(() => boardCards(text), text).not.toThrow();
      expect(boardCards(text), text).toBeNull();
    }
  });
});

describe("i nomi e il filtro", () => {
  it("chiama le schede come le legge chi guarda", () => {
    expect(BOARD.map(cardName)).toEqual(["Pendolo semplice", "Statistica", "Varianza", "Domande per giovedì", "Correzione di Bessel.pdf", "Esercizi sulla varianza"]);
    expect(cardName(node("w", 0, 0, { type: "link", url: "https://example.org/a" }))).toBe("example.org");
    // Il nome di un testo è quello del menu e della penna: senza i segni del Markdown.
    expect(cardName(node("x", 0, 0, { text: "# **Idee** *nuova*" }))).toBe("Idee nuova");
  });

  it("tiene ciò che il nome e la specie dicono, coi gruppi che lo contengono", () => {
    const entries = readingOrder(BOARD);
    expect(filterEntries(entries, "VARIANZA", "all").map((entry) => entry.node.id)).toEqual(["statistica", "varianza", "esercizi"]);
    expect(filterEntries(entries, "giovedi", "all").map((entry) => entry.node.id)).toEqual(["statistica", "domande"]);
    expect(filterEntries(entries, "", "note").map((entry) => entry.node.id)).toEqual(["statistica", "varianza", "pendolo"]);
    expect(filterEntries(entries, "", "pdf").map((entry) => entry.node.id)).toEqual(["statistica", "bessel"]);
    expect(filterEntries(entries, "", "group").map((entry) => entry.node.id)).toEqual(["statistica"]);
    expect(filterEntries(entries, "nessuna", "all")).toEqual([]);
  });
});

describe("la parte «Schede»", () => {
  function inspectorOn(text: string | null, reveal = vi.fn((_byte: number) => true)) {
    let current = text;
    const inspector = createCanvasInspector({ source: () => current, reveal });
    inspector.offer(true);
    return { inspector, reveal, set: (next: string) => (current = next) };
  }

  it("elenca le schede in ordine di lettura, coi gruppi come cartelle", () => {
    const { inspector } = inspectorOn(source());
    const [panel] = inspector.panels.list();
    expect(panel!.id).toBe(CARDS_PANEL_ID);
    const { host } = mountPanel(panel!);
    expect(names(host)).toEqual(["Statistica", "Varianza", "Domande per giovedì", "Correzione di Bessel.pdf", "Pendolo semplice", "Esercizi sulla varianza"]);
    const rows = [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")];
    expect(rows.map((row) => row.dataset.depth)).toEqual(["0", "1", "1", "1", "0", "0"]);
    expect(rows[0]!.hasAttribute("data-group")).toBe(true);
    expect(rows[1]!.querySelector(".canvas-inspector-kind")!.textContent).toBe("nota");
    expect(rows[0]!.querySelector(".canvas-inspector-kind")).toBeNull();
    expect(host.querySelector(".canvas-inspector-list")!.getAttribute("role")).toBe("listbox");
    expect(rows.every((row) => row.getAttribute("role") === "option")).toBe(true);
    expect(rows.filter((row) => row.tabIndex === 0)).toHaveLength(1);
  });

  it("filtra per nome e per specie, e dice quando non resta niente", () => {
    const { inspector } = inspectorOn(source());
    const { host } = mountPanel(inspector.panels.list()[0]!);
    const search = host.querySelector<HTMLInputElement>(".canvas-inspector-filter > input")!;
    const kind = host.querySelector<HTMLSelectElement>(".canvas-inspector-filter > select")!;
    expect(search.getAttribute("aria-label")).toBe("Filtra per nome");
    expect([...kind.options].map((option) => option.textContent)).toEqual(["Tutte le specie", "Note", "Testi", "Gruppi", "PDF"]);
    search.value = "bessel";
    search.dispatchEvent(new Event("input"));
    expect(names(host)).toEqual(["Statistica", "Correzione di Bessel.pdf"]);
    search.value = "";
    search.dispatchEvent(new Event("input"));
    kind.value = "text";
    kind.dispatchEvent(new Event("change"));
    expect(names(host)).toEqual(["Statistica", "Domande per giovedì", "Esercizi sulla varianza"]);
    search.value = "zzz";
    search.dispatchEvent(new Event("input"));
    expect(names(host)).toEqual([]);
    const note = host.querySelector<HTMLElement>(".canvas-inspector-note")!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("Nessuna scheda col filtro di adesso.");
  });

  it("un clic chiede il salto al byte della scheda e la segna scelta, finché la scelta non cambia altrove", () => {
    const text = source();
    const { inspector, reveal } = inspectorOn(text);
    const { host } = mountPanel(inspector.panels.list()[0]!);
    const row = [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "varianza")!;
    row.click();
    expect(reveal).toHaveBeenCalledTimes(1);
    const start = reveal.mock.calls[0]![0];
    expect(text.slice(start)).toMatch(/^\{\s*"id": "varianza"/);
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(row.tabIndex).toBe(0);
    inspector.selectionChanged();
    expect(row.getAttribute("aria-selected")).toBe("false");
  });

  it("Invio e le frecce: il fuoco scende sulle righe, Invio salta", () => {
    const { inspector, reveal } = inspectorOn(source());
    const { host } = mountPanel(inspector.panels.list()[0]!);
    const rows = () => [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")];
    rows()[0]!.focus();
    rows()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(rows()[1]);
    rows()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(rows()[5]);
    rows()[5]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(rows()[5]!.getAttribute("aria-selected")).toBe("true");
  });

  it("si rilegge quando la lavagna cambia, e smontato non lascia niente", () => {
    const { inspector, set } = inspectorOn(source());
    const { host, unmount } = mountPanel(inspector.panels.list()[0]!);
    set(source([...BOARD, node("nuova", 0, 900, { text: "Nuova" })]));
    expect(names(host)).toHaveLength(6);
    host.querySelector<HTMLElement>(".canvas-inspector-row[tabindex='0']")!.focus();
    inspector.changed();
    expect(names(host)).toHaveLength(7);
    // Il fuoco che stava nell'elenco resta sulla sua riga, rifatta.
    expect((document.activeElement as HTMLElement).dataset.node).toBe("statistica");
    unmount();
    expect(host.childElementCount).toBe(0);
    // Smontato, un avviso non tocca più niente.
    inspector.changed();
    expect(host.childElementCount).toBe(0);
  });

  it("dice che la lavagna è vuota", () => {
    const { inspector } = inspectorOn(source([]));
    const { host } = mountPanel(inspector.panels.list()[0]!);
    expect(names(host)).toEqual([]);
    expect(host.querySelector<HTMLElement>(".canvas-inspector-note")!.textContent).toBe("La lavagna non ha ancora schede.");
  });

  it("con 2000 schede disegna solo una finestra dell'elenco, e il filtro arriva alla fine", () => {
    const many = Array.from({ length: 2000 }, (_, i) => node(`c${i}`, (i % 20) * 220, Math.floor(i / 20) * 100, { text: `Scheda ${i}` }));
    const { inspector, reveal } = inspectorOn(source(many));
    const { host } = mountPanel(inspector.panels.list()[0]!);
    const list = host.querySelector<HTMLElement>(".canvas-inspector-list")!;
    expect(list.hasAttribute("data-virtual")).toBe(true);
    const drawn = host.querySelectorAll(".canvas-inspector-row");
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(200);
    expect(drawn[0]!.getAttribute("aria-setsize")).toBe("2000");
    // Scorso a metà: si disegnano le righe che si vedono, e la fermata del
    // Tab (la prima riga) resta, se no da tastiera non ci si arriva più.
    host.style.overflowY = "auto";
    const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 300, width: 300, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    host.getBoundingClientRect = () => box(0, 290);
    list.getBoundingClientRect = () => box(-29 * 1000, 29 * 2000);
    document.dispatchEvent(new Event("scroll"));
    const nodes = [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")].map((row) => row.dataset.node);
    expect(nodes).toContain("c1000");
    expect(nodes).not.toContain("c500");
    expect(host.querySelector<HTMLElement>(".canvas-inspector-row[tabindex='0']")!.dataset.node).toBe("c0");
    const search = host.querySelector<HTMLInputElement>(".canvas-inspector-filter > input")!;
    search.value = "Scheda 1999";
    search.dispatchEvent(new Event("input"));
    expect(names(host)).toEqual(["Scheda 1999"]);
    expect(list.hasAttribute("data-virtual")).toBe(false);
    host.querySelector<HTMLElement>(".canvas-inspector-row")!.click();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(VIRTUAL_AFTER).toBeLessThan(2000);
  });

  it("si offre solo quando la superficie lo dice, e chiuso non si offre più", () => {
    const inspector = createCanvasInspector({ source: () => source(), reveal: () => true });
    const changed = vi.fn();
    inspector.panels.subscribe(changed);
    expect(inspector.panels.list()).toEqual([]);
    inspector.offer(true);
    expect(inspector.panels.list().map((panel) => panel.id)).toEqual([CARDS_PANEL_ID, SOURCES_PANEL_ID]);
    inspector.offer(true);
    expect(changed).toHaveBeenCalledTimes(1);
    inspector.dispose();
    expect(inspector.panels.list()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});

describe("la superficie della lavagna con l'ispettore", () => {
  function mountBoard(text: string, onPickFile?: () => Promise<string | null>): { surface: EditorSurface; parent: HTMLElement } {
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountCanvasSurface("canvas", { paneId: "p", documentId: "board.canvas", parent }, {
      onChange: () => {},
      onSelectionChange: () => {},
      ...(onPickFile ? { onPickFile } : {}),
    });
    surface.buffer!.setDoc(text);
    return { surface, parent };
  }

  it("offre «Schede» e «Fonti» con la tela, e un clic sceglie la scheda sulla lavagna", () => {
    const { surface, parent } = mountBoard(source());
    const panels = surface.panels!;
    expect(panels.list().map((panel) => panel.id)).toEqual([CARDS_PANEL_ID, SOURCES_PANEL_ID]);
    expect(panels.covers).toContain("outline");
    const { host } = mountPanel(panels.list()[0]!);
    const row = [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "domande")!;
    row.click();
    expect(parent.querySelector('.canvas-node[data-node="domande"]')!.classList.contains("selected")).toBe(true);
    expect(parent.querySelectorAll(".canvas-node.selected")).toHaveLength(1);
    expect(row.getAttribute("aria-selected")).toBe("true");
    // Esc sulla lavagna toglie la scelta, e il segno dall'elenco.
    parent.querySelector<HTMLElement>(".canvas-viewport")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(parent.querySelectorAll(".canvas-node.selected")).toHaveLength(0);
    expect(row.getAttribute("aria-selected")).toBe("false");
    surface.destroy();
    expect(panels.list()).toEqual([]);
  });

  it("il salto da «Schede» entra in Indietro, e «Sostituisci il file…» passa dal selettore della tela (T99)", async () => {
    const onPickFile = vi.fn(async () => "foto/gita.png");
    const { surface, parent } = mountBoard(source(), onPickFile);
    const panels = surface.panels!;
    const { host } = mountPanel(panels.list()[0]!);
    expect(surface.jumps!.back()).toBe(false);
    const row = [...host.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "varianza")!;
    row.click();
    expect(parent.querySelector('.canvas-node[data-node="varianza"]')!.classList.contains("selected")).toBe(true);
    expect(surface.jumps!.back()).toBe(true);
    const card = mountPanel(panels.list().find((panel) => panel.id === CARD_PANEL_ID)!).host;
    card.querySelector<HTMLButtonElement>('[data-action="replace-file"]')!.click();
    expect(onPickFile).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(surface.buffer!.getDoc()).toContain('"file": "foto/gita.png"'));
    // In sola lettura il pulsante se ne va.
    surface.setReadOnly!(true);
    expect(card.querySelector('[data-action="replace-file"]')).toBeNull();
    surface.destroy();
  });

  it("su una lavagna che il nucleo non riscrive i campi di «Scheda» si spengono", () => {
    const text = source();
    const { surface, parent } = mountBoard(text);
    const panels = surface.panels!;
    const { host: list } = mountPanel(panels.list()[0]!);
    [...list.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "domande")!.click();
    const { host } = mountPanel(panels.list().find((panel) => panel.id === CARD_PANEL_ID)!);
    host.querySelector<HTMLButtonElement>(".canvas-inspector-disclosure")!.click();
    const x = (): HTMLInputElement => [...host.querySelectorAll<HTMLTableRowElement>(".canvas-inspector-raw tr")]
      .find((row) => row.querySelector("th")?.textContent === "x")!
      .querySelector<HTMLInputElement>("input")!;
    expect(x().readOnly).toBe(false);
    // Una chiave doppia in un campo sconosciuto, scritta altrove: la lavagna
    // si guarda, ma nessun commit passa.
    surface.buffer!.syncDoc(text.replace("{", '{"estraneo":{"k":1,"k":2},'));
    expect(parent.querySelector("[data-read-only='true']")).not.toBeNull();
    expect(x().readOnly).toBe(true);
    // Il testo aggiustato li riaccende.
    surface.buffer!.syncDoc(text);
    expect(x().readOnly).toBe(false);
    surface.destroy();
  });

  it("nel sorgente non offre niente, e l'elenco segue il testo che arriva", () => {
    const { surface } = mountBoard(source());
    const panels = surface.panels!;
    const { host, unmount } = mountPanel(panels.list()[0]!);
    surface.buffer!.syncDoc(source(BOARD.slice(0, 2)));
    expect(names(host)).toEqual(["Statistica", "Pendolo semplice"]);
    surface.setMode("source");
    expect(panels.list()).toEqual([]);
    surface.setMode("canvas");
    expect(panels.list()).toHaveLength(2);
    // Aprire e chiudere l'elenco più volte non lascia righe né ascoltatori.
    unmount();
    for (let i = 0; i < 3; i++) mountPanel(panels.list()[0]!).unmount();
    expect(document.querySelectorAll(".canvas-inspector")).toHaveLength(0);
    surface.destroy();
  });

  it("due campi di «Avanzate» in sospeso tornano com'erano con un annulla solo", () => {
    const { surface, parent } = mountBoard(source());
    const panels = surface.panels!;
    const { host: list } = mountPanel(panels.list()[0]!);
    [...list.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "domande")!.click();
    const { host } = mountPanel(panels.list().find((panel) => panel.id === CARD_PANEL_ID)!);
    const field = (key: string) => host.querySelector<HTMLInputElement>(`.canvas-inspector-raw tr[data-key="${key}"] input`)!;
    const before = surface.buffer!.getDoc();
    const [x, width] = [field("x").value, field("width").value];
    field("x").value = "1234";
    field("width").value = "777";
    surface.buffer!.commitPending!();
    expect(surface.buffer!.getDoc()).toMatch(/1234[^]*777|777[^]*1234/);
    parent.querySelector<HTMLElement>(".canvas-viewport")!.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(surface.buffer!.getDoc()).toBe(before);
    expect([field("x").value, field("width").value]).toEqual([x, width]);
    surface.destroy();
  });

  it("«Fonti» vede il file mancante dal segnaposto della scheda", async () => {
    const { surface, parent } = mountBoard(source());
    const panels = surface.panels!;
    const { host } = mountPanel(panels.list().find((panel) => panel.id === SOURCES_PANEL_ID)!);
    const row = (): HTMLElement => [...host.querySelectorAll<HTMLElement>(".canvas-sources-file")].find((each) => each.dataset.path === "Statistica/Varianza.md")!;
    expect(row().hasAttribute("data-missing")).toBe(false);
    // Il segno che la tela mette sulla scheda (`docs/reference/canvas-cards.md`).
    parent.querySelector<HTMLElement>('.canvas-node[data-node="varianza"]')!.dataset.cardMissing = "true";
    await new Promise((done) => setTimeout(done, 0));
    expect(row().hasAttribute("data-missing")).toBe(true);
    surface.destroy();
  });
});

// --- «Scheda» e «Fili» (T59) --------------------------------------------------------

/** Un modello che applica le toppe come la tela, e ricorda le toppe chieste. */
/** La shell, in piccolo: monta le linguette che l'ispettore offre e smonta subito quelle che toglie. */
function framed(inspector: CanvasInspector): (id: string) => HTMLElement | null {
  const shown = new Map<SurfacePanel, { host: HTMLElement; unmount: () => void }>();
  const draw = (): void => {
    const list = inspector.panels.list();
    const gone = [...shown].filter(([panel]) => !list.includes(panel));
    for (const [panel] of gone) shown.delete(panel);
    for (const panel of list) if (!shown.has(panel)) shown.set(panel, mountPanel(panel));
    for (const [, each] of gone) {
      each.unmount();
      each.host.remove();
    }
  };
  inspector.panels.subscribe(draw);
  draw();
  return (id) => [...shown].find(([panel]) => panel.id === id)?.[1].host ?? null;
}

function fakeEdit(nodes: CanvasNode[], edges: CanvasEdge[], sel: { nodes: string[]; edges: string[] }, readOnly = false) {
  let doc: CanvasDocument = { nodes: structuredClone(nodes), edges: structuredClone(edges) };
  const commits: CanvasPatch[][] = [];
  const hooks = { changed: (): void => {}, refuse: false as boolean | ((patches: readonly CanvasPatch[]) => boolean) };
  const notices: string[] = [];
  const port: CanvasEditPort = {
    selection: () => ({ nodes: [...sel.nodes], edges: [...sel.edges] }),
    doc: () => doc,
    notice: (text) => void notices.push(text),
    commit(patches) {
      if (typeof hooks.refuse === "function" ? hooks.refuse(patches) : hooks.refuse) return false;
      commits.push([...patches]);
      for (const patch of patches) {
        if (patch.kind === "upsert-node") doc = { ...doc, nodes: doc.nodes.map((each) => (each.id === patch.after.id ? structuredClone(patch.after) : each)) };
        if (patch.kind === "upsert-edge") doc = { ...doc, edges: doc.edges.map((each) => (each.id === patch.after.id ? structuredClone(patch.after) : each)) };
      }
      hooks.changed();
      return true;
    },
    readOnly: () => readOnly,
  };
  return { port, commits, doc: () => doc, hooks, notices };
}

/** Una lavagna offerta con la scelta `sel` e la sua porta di modifica. */
function editing(nodes: CanvasNode[], edges: CanvasEdge[] = [], sel = { nodes: [] as string[], edges: [] as string[] }, readOnly = false) {
  const edit = fakeEdit(nodes, edges, sel, readOnly);
  const inspector = createCanvasInspector({ source: () => source(nodes), reveal: () => true, edit: edit.port });
  edit.hooks.changed = () => inspector.changed();
  inspector.offer(true);
  return { ...edit, inspector, sel };
}

/** L'elemento della linguetta `id`, montato in un contenitore nuovo. */
function partOf(inspector: CanvasInspector, id: string): HTMLElement {
  const panel = inspector.panels.list().find((each) => each.id === id);
  if (!panel) throw new Error(`nessuna linguetta ${id}`);
  return mountPanel(panel).host;
}

/** I numeri della scheda, nell'ordine x, y, larghezza, altezza. */
const numberInputs = (host: HTMLElement): HTMLInputElement[] => [...host.querySelectorAll<HTMLInputElement>(".canvas-inspector-numbers input")];

/** Invio sul campo: così si conferma un numero o un JSON. */
const enter = (input: HTMLInputElement): void => {
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
};

describe("un tratto non rilegge le schede (T20e)", () => {
  it("inkChanged non rilegge «Schede» e «Fonti», rinfresca «Scheda», e il salto dopo usa le posizioni del testo nuovo", () => {
    let text = source();
    const reads = vi.fn(() => text);
    const reveal = vi.fn((_byte: number) => true);
    const edit = fakeEdit(BOARD, [], { nodes: ["pendolo"], edges: [] });
    const inspector = createCanvasInspector({ source: reads, reveal, edit: edit.port });
    inspector.offer(true);
    const cards = partOf(inspector, CARDS_PANEL_ID);
    const sources = partOf(inspector, SOURCES_PANEL_ID);
    const card = partOf(inspector, CARD_PANEL_ID);
    const listed = names(cards);
    const shownSources = sources.textContent;
    expect(card.textContent).not.toContain("fub:ink");

    // Il primo tratto sul PDF: il suo livello nasce nella scheda, e il testo
    // delle schede dopo di lui si sposta.
    const inked = BOARD.map((each, k) => (k === 0 ? { ...each, "fub:ink": { v: 1, strokes: [{ id: "s", ink: "1 s100 cxy 0,0" }] } } : each));
    text = source(inked);
    edit.port.commit([{ kind: "upsert-node", before: BOARD[0]!, after: inked[0]! }]);
    reads.mockClear();
    inspector.inkChanged();
    expect(reads).not.toHaveBeenCalled();
    expect(names(cards)).toEqual(listed);
    expect(sources.textContent).toBe(shownSources);
    expect(card.textContent).toContain("fub:ink");

    // Il salto chiede il testo una volta, e va al byte nuovo della scheda.
    const row = [...cards.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "esercizi")!;
    row.click();
    expect(reads).toHaveBeenCalledTimes(1);
    const start = reveal.mock.calls[0]![0];
    expect(start).toBe(boardCards(text)!.starts[5]);
    expect(start).not.toBe(boardCards(source())!.starts[5]);

    // Ogni altro cambio rilegge gli elenchi.
    reads.mockClear();
    inspector.changed();
    expect(reads).toHaveBeenCalled();
  });
});

describe("le parti «Scheda» e «Fili» (T59)", () => {
  const card = (id: string, extra: Partial<CanvasNode> = {}): CanvasNode => node(id, 40, 60, { width: 240, height: 120, text: id, ...extra });

  it("le punte, il lato, l'inversione e l'etichetta del filo, come scritture pure", () => {
    const plain: CanvasEdge = { id: "e", fromNode: "a", toNode: "b", toEnd: "arrow" };
    expect(tipsOf(plain)).toBe("end");
    expect(tipsOf({ ...plain, fromEnd: "arrow", toEnd: "arrow" })).toBeNull();
    expect(tipsOf({ ...plain, toEnd: "none" })).toBe("none");
    const start = withTips(plain, "start");
    expect(start).toMatchObject({ fromEnd: "arrow", toEnd: "none" });
    expect(tipsOf(start)).toBe("start");
    const reversed = reversedEdge({ ...plain, fromSide: "right" });
    expect(reversed).toMatchObject({ fromNode: "b", toNode: "a", fromEnd: "arrow", toEnd: "none", toSide: "right" });
    expect("fromSide" in reversed).toBe(false);
    expect(withSide(plain, "to", "top")).toMatchObject({ toSide: "top" });
    expect("toSide" in withSide({ ...plain, toSide: "top" }, "to", "auto")).toBe(false);
    expect(withLabel(plain, "uso").label).toBe("uso");
    expect("label" in withLabel({ ...plain, label: "uso" }, "")).toBe(false);
  });

  it("le toppe solo per ciò che cambia davvero, e i valori comuni", () => {
    const doc: CanvasDocument = { nodes: [card("a"), card("b", { color: "2" })], edges: [{ id: "e", fromNode: "a", toNode: "b" }] };
    expect(nodePatches(doc, ["a"], (each) => withColor(each, undefined))).toEqual([]);
    const painted = nodePatches(doc, ["a", "b"], (each) => withColor(each, "3"));
    expect(painted).toHaveLength(2);
    expect(painted.every((patch) => patch.kind === "upsert-node")).toBe(true);
    expect(edgePatches(doc, ["e"], (edge) => withLabel(edge, ""))).toEqual([]);
    expect(commonValue([40, 40])).toBe(40);
    expect(commonValue([40, 41])).toBeNull();
    expect(commonValue<number>([])).toBeNull();
    expect(colorOf([card("a"), card("b")])).toBeUndefined();
    expect(colorOf([card("a", { color: "1" }), card("b", { color: "1" })])).toBe("1");
    expect(colorOf([card("a", { color: "1" }), card("b")])).toBeNull();
  });

  it("le linguette: «Scheda» con una scheda scelta, «Fili» con un filo", () => {
    const { inspector, sel } = editing([card("a")], [{ id: "e", fromNode: "a", toNode: "a", toEnd: "arrow" }]);
    const ids = (): string[] => inspector.panels.list().map((panel) => panel.id);
    expect(ids()).toEqual([CARDS_PANEL_ID, SOURCES_PANEL_ID]);
    sel.nodes = ["a"];
    inspector.selectionChanged();
    expect(ids()).toEqual([CARDS_PANEL_ID, CARD_PANEL_ID, SOURCES_PANEL_ID]);
    sel.nodes = [];
    sel.edges = ["e"];
    inspector.selectionChanged();
    expect(ids()).toEqual([CARDS_PANEL_ID, EDGE_PANEL_ID, SOURCES_PANEL_ID]);
  });

  it("i numeri: 120+15 si prende su Invio, e il valore va alla scheda scelta", () => {
    const { inspector, doc, commits } = editing([card("a", { x: 40 })], [], { nodes: ["a"], edges: [] });
    const [x] = numberInputs(partOf(inspector, CARD_PANEL_ID));
    x!.value = "120+15";
    enter(x!);
    expect(doc().nodes[0]!.x).toBe(135);
    expect(commits).toHaveLength(1);
  });

  it("più schede: il valore misto è vuoto e dice «—», e un valore nuovo va a tutte", () => {
    const { inspector, doc } = editing([card("a", { x: 10 }), card("b", { x: 20 })], [], { nodes: ["a", "b"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const [x] = numberInputs(host);
    expect(x!.value).toBe("");
    expect(x!.placeholder).toBe("—");
    expect(host.querySelector(".canvas-inspector-note")!.textContent).toContain("2");
    x!.value = "5";
    enter(x!);
    expect(doc().nodes.map((each) => each.x)).toEqual([5, 5]);
  });

  it("una larghezza sotto il minimo non scende: si prende il minimo", () => {
    const { inspector, doc } = editing([card("a")], [], { nodes: ["a"], edges: [] });
    const [, , width] = numberInputs(partOf(inspector, CARD_PANEL_ID));
    width!.value = "10";
    enter(width!);
    expect(doc().nodes[0]!.width).toBe(DROP_MIN_SIZE);
  });

  it("il colore: una nota si scrive col suo esadecimale, «Nessuno» lo toglie", () => {
    const { inspector, doc } = editing([card("a")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const well = host.querySelector<HTMLButtonElement>(".kit-color-well-button")!;
    const choose = (label: string): void => {
      const item = [...document.querySelectorAll<HTMLButtonElement>(".canvas-inspector-popover [role='radio']")].find((each) => each.textContent === label);
      if (!item) throw new Error(`nessuna scelta «${label}»`);
      item.click();
    };
    well.click();
    choose("Blu");
    expect(doc().nodes[0]!.color).toBe("#0064b0");
    expect(host.querySelector<HTMLElement>(".kit-color-chip")!.dataset.canvasColor).toBe("blue");
    well.click();
    choose("Nessuno");
    expect("color" in doc().nodes[0]!).toBe(false);
  });

  it("«Avanzate»: un JSON che non si legge non si prende, quello buono sì", () => {
    const { inspector, doc, commits } = editing([card("a", { owner: { n: 1 } })], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const toggle = host.querySelector<HTMLButtonElement>(".canvas-inspector-disclosure")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    toggle.click();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const rowOf = (key: string): HTMLTableRowElement => [...host.querySelectorAll<HTMLTableRowElement>(".canvas-inspector-raw tr")].find((row) => row.querySelector("th")?.textContent === key)!;
    const x = rowOf("x").querySelector<HTMLInputElement>("input")!;
    x.value = "12 ore";
    enter(x);
    expect(x.getAttribute("aria-invalid")).toBe("true");
    expect(host.querySelector("[aria-live='polite']")!.textContent).toContain("Non è JSON");
    expect(commits).toHaveLength(0);
    expect(doc().nodes[0]!.x).toBe(40);
    x.value = "300";
    enter(x);
    expect(doc().nodes[0]!.x).toBe(300);
    expect(x.hasAttribute("aria-invalid")).toBe(false);
  });

  it("«Avanzate»: id e type non si scrivono, i tratti di penna sono bloccati", () => {
    const { inspector } = editing([card("a", { "fub:ink": { strokes: [] } })], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    host.querySelector<HTMLButtonElement>(".canvas-inspector-disclosure")!.click();
    const rowOf = (key: string): HTMLTableRowElement => [...host.querySelectorAll<HTMLTableRowElement>(".canvas-inspector-raw tr")].find((row) => row.querySelector("th")?.textContent === key)!;
    expect(rowOf("id").querySelector<HTMLInputElement>("input")!.readOnly).toBe(true);
    expect(rowOf("type").querySelector<HTMLInputElement>("input")!.readOnly).toBe(true);
    expect(rowOf("fub:ink").hasAttribute("data-locked")).toBe(true);
    expect(rowOf("fub:ink").querySelector("input")).toBeNull();
  });

  it("un file scelto mostra il suo percorso; senza il selettore dei file non ha «Sostituisci»", () => {
    const { inspector } = editing([card("v", { type: "file", file: "Statistica/Varianza.md", text: undefined })], [], { nodes: ["v"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    expect(host.querySelector(".canvas-inspector-path")!.textContent).toBe("Statistica/Varianza.md");
    expect(host.querySelector('[data-action="replace-file"]')).toBeNull();
  });

  it("«Sostituisci il file…» (T99): sotto il file, chiama l'azione della tela; non per un testo, e non in sola lettura", () => {
    const nodes = [card("v", { type: "file", file: "Statistica/Varianza.md", text: undefined }), card("t")];
    const sel = { nodes: ["v"], edges: [] as string[] };
    let readOnly = false;
    const edit = fakeEdit(nodes, [], sel);
    const replaceFile = vi.fn();
    const inspector = createCanvasInspector({
      source: () => source(nodes),
      reveal: () => true,
      edit: { ...edit.port, readOnly: () => readOnly, replaceFile },
    });
    inspector.offer(true);
    const host = partOf(inspector, CARD_PANEL_ID);
    const button = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('[data-action="replace-file"]');
    expect(button()!.textContent).toBe(t("canvas.replace_file"));
    // Subito sotto la riga del file.
    expect(button()!.parentElement!.previousElementSibling!.querySelector(".canvas-inspector-path")).not.toBeNull();
    button()!.click();
    expect(replaceFile).toHaveBeenCalledTimes(1);
    // In sola lettura non c'è; torna quando la lavagna si scrive di nuovo.
    readOnly = true;
    inspector.changed();
    expect(button()).toBeNull();
    readOnly = false;
    inspector.changed();
    expect(button()).not.toBeNull();
    // Una scheda di testo non ha un file da sostituire.
    sel.nodes = ["t"];
    inspector.selectionChanged();
    expect(button()).toBeNull();
    expect(replaceFile).toHaveBeenCalledTimes(1);
  });

  it("sola lettura: numeri, colore e nodo grezzo sono spenti, e niente si scrive", () => {
    const { inspector, commits } = editing([card("a")], [], { nodes: ["a"], edges: [] }, true);
    const host = partOf(inspector, CARD_PANEL_ID);
    const [x] = numberInputs(host);
    expect(x!.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>(".kit-color-well-button")!.disabled).toBe(true);
    x!.value = "9";
    enter(x!);
    expect(commits).toHaveLength(0);
  });

  it("un filo: le punte, il lato, l'etichetta e l'inversione scrivono il filo", () => {
    const edges: CanvasEdge[] = [{ id: "e1", fromNode: "a", toNode: "b", toEnd: "arrow" }];
    const { inspector, doc, commits } = editing([card("a"), card("b")], edges, { nodes: [], edges: ["e1"] });
    const host = partOf(inspector, EDGE_PANEL_ID);
    const tips = [...host.querySelectorAll<HTMLButtonElement>(".segmented-option")];
    const checked = (): (string | null)[] => tips.map((button) => button.getAttribute("aria-checked"));
    expect(checked()).toEqual(["false", "false", "true"]);
    tips[1]!.click();
    expect(doc().edges[0]).toMatchObject({ fromEnd: "arrow", toEnd: "none" });
    expect(checked()).toEqual(["false", "true", "false"]);
    const reverse = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Inverti la direzione")!;
    reverse.click();
    expect(doc().edges[0]).toMatchObject({ fromNode: "b", toNode: "a" });
    const label = host.querySelector<HTMLInputElement>(".canvas-inspector-field > input")!;
    label.value = "uso";
    label.dispatchEvent(new Event("change"));
    expect(doc().edges[0]!.label).toBe("uso");
    const [from] = host.querySelectorAll<HTMLSelectElement>("select");
    from!.value = "top";
    from!.dispatchEvent(new Event("change"));
    expect(doc().edges[0]!.fromSide).toBe("top");
    expect(commits).toHaveLength(4);
  });
});

describe("il testo scritto e non confermato (T59)", () => {
  const card = (id: string, extra: Partial<CanvasNode> = {}): CanvasNode => ({ ...node(id, 40, 40), ...extra });
  const EDGES: CanvasEdge[] = [{ id: "e1", fromNode: "a", toNode: "b", label: "uno" }, { id: "e2", fromNode: "b", toNode: "a", label: "due" }];
  const labelIn = (host: HTMLElement) => host.querySelector<HTMLInputElement>(".canvas-inspector-field > input");
  const rawIn = (host: HTMLElement, key: string) => [...host.querySelectorAll<HTMLTableRowElement>(".canvas-inspector-raw tr")]
    .find((row) => row.querySelector("th")?.textContent === key)?.querySelector("input") ?? null;

  it("scegliere un altro filo, o nessuno, scrive l'etichetta sul filo di prima", () => {
    const { inspector, doc, commits, sel } = editing([card("a"), card("b")], EDGES, { nodes: [], edges: ["e1"] });
    const host = partOf(inspector, EDGE_PANEL_ID);
    labelIn(host)!.focus();
    labelIn(host)!.value = "nuova";
    sel.edges = ["e2"];
    inspector.selectionChanged();
    expect(doc().edges.map((edge) => edge.label)).toEqual(["nuova", "due"]);
    expect(labelIn(host)!.value).toBe("due");
    labelIn(host)!.value = "altra";
    sel.edges = [];
    inspector.selectionChanged();
    expect(doc().edges.map((edge) => edge.label)).toEqual(["nuova", "altra"]);
    // Una volta per testo: rileggere non riscrive.
    inspector.selectionChanged();
    expect(commits).toHaveLength(2);
  });

  it("un'etichetta su più righe si legge su una e, se nessuno la scrive, resta com'è", () => {
    const [first, ...others] = EDGES;
    const { inspector, doc, commits, sel } = editing([card("a"), card("b")], [{ ...first!, label: "uno\ndue" }, ...others], { nodes: [], edges: ["e1"] });
    const host = partOf(inspector, EDGE_PANEL_ID);
    expect(labelIn(host)!.value).toBe("uno due");
    labelIn(host)!.dispatchEvent(new Event("change"));
    sel.edges = ["e2"];
    inspector.selectionChanged();
    expect(doc().edges[0]!.label).toBe("uno\ndue");
    expect(commits).toHaveLength(0);
  });

  it("un'etichetta non toccata, cambiata altrove o già confermata, non si riscrive", () => {
    const { inspector, doc, commits, port, sel } = editing([card("a"), card("b")], EDGES, { nodes: [], edges: ["e1"] });
    const host = partOf(inspector, EDGE_PANEL_ID);
    labelIn(host)!.value = "mia";
    labelIn(host)!.dispatchEvent(new Event("change"));
    labelIn(host)!.focus();
    const e1 = port.doc()!.edges[0]!;
    port.commit([{ kind: "upsert-edge", before: e1, after: { ...e1, label: "altrove" } } as CanvasPatch]);
    commits.length = 0;
    sel.edges = ["e2"];
    inspector.selectionChanged();
    expect(commits).toHaveLength(0);
    expect(doc().edges[0]!.label).toBe("altrove");
  });

  it("scegliere un'altra scheda scrive i campi di «Avanzate» su quella di prima; un JSON che non si legge no", () => {
    const { inspector, doc, commits, sel } = editing([card("a"), card("b")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    rawIn(host, "x")!.value = "300";
    rawIn(host, "y")!.value = "12 ore";
    sel.nodes = ["b"];
    inspector.selectionChanged();
    expect(doc().nodes.map((each) => [each.x, each.y])).toEqual([[300, 40], [40, 40]]);
    expect(rawIn(host, "x")!.value).toBe("40");
    expect(commits).toHaveLength(1);
  });

  it("più campi di «Avanzate» in sospeso sono un commit solo, e quello che la lavagna rifiuta non trattiene gli altri", () => {
    const { inspector, doc, commits, hooks } = editing([card("a")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    rawIn(host, "x")!.value = "300";
    rawIn(host, "width")!.value = "500";
    rawIn(host, "text")!.value = "senza virgolette";
    inspector.commitPending();
    expect(doc().nodes[0]).toMatchObject({ x: 300, width: 500 });
    expect(commits).toHaveLength(1);
    expect(rawIn(host, "text")!.value).toBe("senza virgolette");
    expect(rawIn(host, "text")!.getAttribute("aria-invalid")).toBe("true");
    expect(host.querySelector(".canvas-inspector-raw + .canvas-inspector-note")!.textContent).toContain("text: ");
    // Rifiutata dalla lavagna, non dalla tabella.
    hooks.refuse = (patches) => patches.some((patch) => patch.kind === "upsert-node" && patch.after.y === 999);
    rawIn(host, "x")!.value = "320";
    rawIn(host, "y")!.value = "999";
    inspector.commitPending();
    expect(doc().nodes[0]).toMatchObject({ x: 320, y: 40, width: 500 });
    expect(commits).toHaveLength(2);
    expect(rawIn(host, "y")!.value).toBe("999");
  });

  it("in sola lettura, anche se lo diventa dopo, i campi di «Avanzate» si leggono e basta", () => {
    let readOnly = true;
    const nodes = [card("a"), card("b")];
    const sel = { nodes: ["a"], edges: [] as string[] };
    const edit = fakeEdit(nodes, [], sel);
    const inspector = createCanvasInspector({ source: () => source(nodes), reveal: () => true, edit: { ...edit.port, readOnly: () => readOnly } });
    inspector.offer(true);
    const host = partOf(inspector, CARD_PANEL_ID);
    expect(rawIn(host, "x")!.readOnly).toBe(true);
    readOnly = false;
    inspector.changed();
    expect(rawIn(host, "x")!.readOnly).toBe(false);
    expect(rawIn(host, "id")!.readOnly).toBe(true);
    readOnly = true;
    inspector.changed();
    expect(rawIn(host, "x")!.readOnly).toBe(true);
    // Il testo rimasto nel campo non si scrive.
    rawIn(host, "x")!.value = "300";
    sel.nodes = ["b"];
    inspector.selectionChanged();
    expect(edit.commits).toHaveLength(0);
  });

  it("se la scelta cambia genere la linguetta si smonta, e il testo va al suo elemento, una volta", () => {
    const { inspector, doc, commits, sel } = editing([card("a"), card("b")], EDGES, { nodes: [], edges: ["e1"] });
    const part = framed(inspector);
    labelIn(part(EDGE_PANEL_ID)!)!.focus();
    labelIn(part(EDGE_PANEL_ID)!)!.value = "nuova";
    sel.edges = [];
    sel.nodes = ["a"];
    inspector.selectionChanged();
    expect(part(EDGE_PANEL_ID)).toBeNull();
    expect(doc().edges.map((edge) => edge.label)).toEqual(["nuova", "due"]);
    rawIn(part(CARD_PANEL_ID)!, "x")!.focus();
    rawIn(part(CARD_PANEL_ID)!, "x")!.value = "300";
    sel.nodes = [];
    sel.edges = ["e2"];
    inspector.selectionChanged();
    expect(part(CARD_PANEL_ID)).toBeNull();
    expect(doc().nodes.map((each) => each.x)).toEqual([300, 40]);
    sel.edges = [];
    sel.nodes = ["a"];
    inspector.selectionChanged();
    numberInputs(part(CARD_PANEL_ID)!)[1]!.focus();
    numberInputs(part(CARD_PANEL_ID)!)[1]!.value = "70";
    sel.nodes = [];
    inspector.selectionChanged();
    expect(doc().nodes.map((each) => each.y)).toEqual([70, 40]);
    expect(commits).toHaveLength(3);
  });

  it("X, Y, Larghezza e Altezza vanno alle schede di prima; ciò che non si legge si dice", () => {
    const { inspector, doc, commits, notices, sel } = editing([card("a"), card("b"), card("c")], [], { nodes: ["a", "b"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    numberInputs(host)[0]!.focus();
    numberInputs(host)[0]!.value = "300";
    sel.nodes = ["c"];
    inspector.selectionChanged();
    expect(doc().nodes.map((each) => each.x)).toEqual([300, 300, 40]);
    expect(numberInputs(host)[0]!.value).toBe("40");
    expect(commits).toHaveLength(1);
    expect(notices).toEqual([]);
    numberInputs(host)[2]!.focus();
    numberInputs(host)[2]!.value = "dieci";
    sel.nodes = ["a"];
    inspector.selectionChanged();
    expect(commits).toHaveLength(1);
    expect(notices).toEqual(["Larghezza: Non è un'espressione che si legge."]);
    // Un campo svuotato non ha testo da perdere.
    numberInputs(host)[2]!.value = "";
    sel.nodes = ["c"];
    inspector.selectionChanged();
    expect(notices).toHaveLength(1);
    // Un JSON che non si legge.
    rawIn(host, "text")!.value = "senza virgolette";
    sel.nodes = ["a"];
    inspector.selectionChanged();
    expect(commits).toHaveLength(1);
    expect(notices[1]).toContain("text: ");
  });

  it("una chiave che arriva o se ne va altrove non prende il campo che si sta scrivendo", () => {
    const { inspector, doc, commits, port } = editing([card("a", { color: "1" })], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const input = rawIn(host, "x")!;
    input.focus();
    input.value = "3";
    input.setSelectionRange(1, 1);
    const elsewhere = (change: (now: CanvasNode) => CanvasNode): void => {
      const now = port.doc()!.nodes[0]!;
      port.commit([{ kind: "upsert-node", before: now, after: change(now) } as CanvasPatch]);
    };
    elsewhere((now) => ({ ...now, background: "foto.png" }) as CanvasNode);
    expect(rawIn(host, "background")!.value).toBe('"foto.png"');
    elsewhere(({ color: _gone, ...now }) => now as CanvasNode);
    expect(rawIn(host, "color")).toBeNull();
    // Un ordine diverso muove le righe: il fuoco resta.
    elsewhere(({ x, ...now }) => ({ ...now, x }) as CanvasNode);
    expect(commits).toHaveLength(3);
    expect(doc().nodes[0]!.x).toBe(40);
    expect(rawIn(host, "x")).toBe(input);
    expect([input.value, input.selectionStart, document.activeElement === input]).toEqual(["3", 1, true]);
    expect([...host.querySelectorAll(".canvas-inspector-raw th")].map((each) => each.textContent)).toEqual(Object.keys(doc().nodes[0]!));
    input.value = "300";
    enter(input);
    expect(doc().nodes[0]!.x).toBe(300);
  });

  it("il campo di una chiave tolta altrove resta finché vi si scrive", () => {
    const { inspector, port } = editing([card("a", { color: "1" })], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const input = rawIn(host, "color")!;
    input.focus();
    input.value = '"4"';
    const { color: _gone, ...bare } = port.doc()!.nodes[0]!;
    port.commit([{ kind: "upsert-node", before: port.doc()!.nodes[0]!, after: bare } as CanvasPatch]);
    expect(rawIn(host, "color")!.value).toBe('"4"');
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(rawIn(host, "color")).toBeNull();
  });

  it("un testo che la lavagna rifiuta non vale come confermato: resta scritto e si riprova", () => {
    const { inspector, doc, hooks, sel } = editing([card("a"), card("b")], EDGES, { nodes: [], edges: ["e1"] });
    const part = framed(inspector);
    hooks.refuse = true;
    labelIn(part(EDGE_PANEL_ID)!)!.value = "nuova";
    labelIn(part(EDGE_PANEL_ID)!)!.dispatchEvent(new Event("change"));
    inspector.changed();
    expect(labelIn(part(EDGE_PANEL_ID)!)!.value).toBe("nuova");
    hooks.refuse = false;
    sel.edges = [];
    sel.nodes = ["a"];
    inspector.selectionChanged();
    expect(doc().edges[0]!.label).toBe("nuova");
    hooks.refuse = true;
    const input = rawIn(part(CARD_PANEL_ID)!, "x")!;
    input.value = "300";
    enter(input);
    inspector.changed();
    expect(rawIn(part(CARD_PANEL_ID)!, "x")!.value).toBe("300");
    hooks.refuse = false;
    enter(input);
    expect(doc().nodes[0]!.x).toBe(300);
  });

  it("chi porta via la superficie fa scrivere ciò che i campi tengono (`commitPending`)", () => {
    const { inspector, doc, commits } = editing([card("a")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    numberInputs(host)[0]!.focus();
    numberInputs(host)[0]!.value = "300";
    inspector.commitPending();
    inspector.commitPending();
    expect(doc().nodes[0]!.x).toBe(300);
    expect(commits).toHaveLength(1);
  });

  it("un numero che non si legge, o rifiutato, resta nel suo campo con l'errore", () => {
    const { inspector, doc, hooks, sel } = editing([card("a"), card("b", { x: 9 })], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const [x, y] = numberInputs(host) as [HTMLInputElement, HTMLInputElement];
    x.focus();
    x.value = "300 e qualcosa";
    x.blur();
    y.focus();
    y.value = "70";
    y.blur();
    expect(doc().nodes[0]!.y).toBe(70);
    expect([x.value, x.getAttribute("aria-invalid")]).toEqual(["300 e qualcosa", "true"]);
    hooks.refuse = true;
    x.focus();
    x.value = "310";
    x.blur();
    inspector.changed();
    expect([x.value, x.getAttribute("aria-invalid")]).toEqual(["310", "true"]);
    // Un'altra scheda mostra il suo valore, senza l'errore di prima.
    sel.nodes = ["b"];
    inspector.selectionChanged();
    expect([numberInputs(host)[0]!.value, numberInputs(host)[0]!.getAttribute("aria-invalid")]).toEqual(["9", null]);
  });

  it("l'avviso di «Avanzate» resta finché una riga è da correggere", () => {
    const { inspector } = editing([card("a")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    const note = host.querySelector<HTMLElement>(".canvas-inspector-raw + .canvas-inspector-note")!;
    const text = rawIn(host, "text")!;
    const change = (input: HTMLInputElement, value: string): void => {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    change(text, "senza");
    const said = note.textContent;
    change(rawIn(host, "x")!, "300");
    expect([text.getAttribute("aria-invalid"), note.hidden, note.textContent]).toEqual(["true", false, said]);
    const y = rawIn(host, "y")!;
    change(y, "no");
    expect(note.textContent).not.toBe(said);
    y.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect([note.hidden, note.textContent]).toEqual([false, said]);
    change(text, '"buono"');
    expect([text.hasAttribute("aria-invalid"), note.hidden]).toEqual([false, true]);
  });

  it("Esc nell'etichetta di un filo lascia il testo di prima", () => {
    const { inspector, doc, commits } = editing([card("a"), card("b")], EDGES, { nodes: [], edges: ["e1"] });
    const label = labelIn(partOf(inspector, EDGE_PANEL_ID))!;
    label.value = "nuova";
    expect(inspector.holding()).toBe(true);
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect([label.value, inspector.holding(), commits.length]).toEqual(["uno", false, 0]);
    expect(doc().edges[0]!.label).toBe("uno");
  });

  it("la superficie dice se un testo fuso si legge ancora come lavagna", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountCanvasSurface("canvas", { paneId: "p", documentId: "board.canvas", parent }, { onChange: () => {}, onSelectionChange: () => {} });
    surface.buffer!.setDoc(source());
    expect(surface.buffer!.reads!(source())).toBe(true);
    expect(surface.buffer!.reads!('{"nodes":[,{}],"edges":[]}')).toBe(false);
    surface.destroy();
  });

  it("la scheda scelta tolta da fuori: ciò che si scriveva si dice perso", async () => {
    const { inspector, notices, doc } = editing([card("a"), card("b")], [], { nodes: ["a"], edges: [] });
    const host = partOf(inspector, CARD_PANEL_ID);
    rawIn(host, "text")!.value = '"lungo testo"';
    doc().nodes.splice(0, 1);
    inspector.changed();
    expect(inspector.holding()).toBe(true);
    await Promise.resolve();
    expect(notices).toEqual([t("canvas.inspector.typed_gone")]);
    expect(inspector.holding()).toBe(false);
  });

  /** «Scheda» di `domande` sulla superficie vera. */
  function onSurface(): { surface: EditorSurface; host: HTMLElement; parent: HTMLElement } {
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountCanvasSurface("canvas", { paneId: "p", documentId: "board.canvas", parent }, { onChange: () => {}, onSelectionChange: () => {} });
    surface.buffer!.setDoc(source());
    const { host: list } = mountPanel(surface.panels!.list()[0]!);
    [...list.querySelectorAll<HTMLElement>(".canvas-inspector-row")].find((each) => each.dataset.node === "domande")!.click();
    return { surface, parent, host: mountPanel(surface.panels!.list().find((panel) => panel.id === CARD_PANEL_ID)!).host };
  }
  const input = (field: HTMLInputElement, value: string): void => {
    field.focus();
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };

  it("fermarsi in sola lettura registra prima ciò che si è scritto, e lascia in vista ciò che non si legge", () => {
    const { surface, host } = onSurface();
    input(rawIn(host, "x")!, "1234");
    input(rawIn(host, "text")!, "senza virgolette");
    input(numberInputs(host)[2]!, "777");
    surface.setReadOnly!(true);
    const board = JSON.parse(surface.buffer!.getDoc()) as CanvasDocument;
    expect(board.nodes.find((each) => each.id === "domande")).toMatchObject({ x: 1234, width: 777 });
    expect(rawIn(host, "text")!.value).toBe("senza virgolette");
    surface.setReadOnly!(false);
    expect(rawIn(host, "text")!.value).toBe("senza virgolette");
    surface.destroy();
  });

  it("un avviso solo per la superficie: chi scrive, chi conferma, chi lascia", () => {
    const { surface, host } = onSurface();
    const told: boolean[] = [];
    surface.buffer!.watchPending!((pending) => told.push(pending));
    const x = rawIn(host, "x")!;
    input(x, "12");
    input(x, "1234");
    expect(told).toEqual([true, true]);
    expect(surface.buffer!.pendingText!()).toContain("1234");
    expect(surface.buffer!.getDoc()).not.toContain("1234");
    x.dispatchEvent(new Event("change", { bubbles: true }));
    expect(told).toEqual([true, true, false]);
    expect(surface.buffer!.pendingText!()).toBeNull();
    const width = numberInputs(host)[2]!;
    input(width, "555");
    width.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    width.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
    expect(told).toEqual([true, true, false, true, false]);
    surface.destroy();
  });

  it("un testo sostituito intero non riceve ciò che si era scritto per quello di prima", async () => {
    const { surface, host } = onSurface();
    input(rawIn(host, "x")!, "1234");
    const other = source();
    surface.buffer!.setDoc(other);
    await Promise.resolve();
    expect(surface.buffer!.getDoc()).toBe(other);
    surface.destroy();
  });

  it("il testo a sola lettura mostra anche le modifiche fatte qui", () => {
    const { surface, host, parent } = onSurface();
    input(rawIn(host, "x")!, "1234");
    enter(rawIn(host, "x")!);
    surface.setMode!("source");
    expect(parent.querySelector(".canvas-source")!.textContent).toBe(surface.buffer!.getDoc());
    expect(surface.buffer!.getDoc()).toContain("1234");
    surface.destroy();
  });
});

describe("la parte «Fonti» (T77)", () => {
  const file = (id: string, path: string, extra: Partial<CanvasNode> = {}): CanvasNode => node(id, 0, 0, { type: "file", file: path, text: undefined, ...extra });
  /** La lavagna del prototipo, in piccolo. */
  const SOURCES: CanvasNode[] = [
    file("rel-a", "Fisica/Relazione.md", { subpath: "#Misure" }),
    file("lez-3", "Corsi/Lezione 4.pdf", { subpath: "#page=3" }),
    file("varianza", "Statistica/Varianza.md"),
    node("testo", 0, 0, { text: "Domande" }),
    file("form", "Formulario.pdf", { subpath: "#page=2" }),
    file("lez-7", "Corsi/Lezione 4.pdf", { subpath: "#page=7" }),
    file("libro", "Libro.pdf", { subpath: "#page=2" }),
  ];

  function sourcesOn(nodes: readonly CanvasNode[], ports: Partial<CanvasSourcesPort> = {}) {
    const text = source(nodes);
    const reveal = vi.fn((_byte: number) => true);
    const take = vi.fn((_byte: number) => true);
    const missing = new Set<string>();
    const inspector = createCanvasInspector({ source: () => text, reveal, sources: { missing: () => missing, take, ...ports } });
    inspector.offer(true);
    const panel = inspector.panels.list().find((each) => each.id === SOURCES_PANEL_ID)!;
    const { host, unmount } = mountPanel(panel);
    return { text, inspector, reveal, take, missing, host, unmount };
  }
  const rows = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".canvas-sources-file")];
  const rowOf = (host: HTMLElement, name: string): HTMLElement => rows(host).find((row) => row.querySelector(".canvas-sources-name")!.textContent === name)!;
  const pieces = (row: HTMLElement): HTMLButtonElement[] => [...row.querySelectorAll<HTMLButtonElement>(".canvas-sources-piece")];
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };

  it("una riga per file in ordine di nome, col numero delle schede; le pagine a parole finché non si sa quante sono", () => {
    const { host } = sourcesOn(SOURCES);
    const box = host.querySelector<HTMLElement>(".canvas-inspector[data-part='sources']")!;
    expect(box.querySelector(".canvas-inspector-heading")!.textContent).toBe("Fonti su questa lavagna");
    expect(box.querySelector<HTMLElement>(".canvas-sources-empty")!.hidden).toBe(true);
    expect(rows(host).map((row) => row.querySelector(".canvas-sources-name")!.textContent)).toEqual(["Formulario.pdf", "Lezione 4.pdf", "Libro.pdf", "Relazione.md", "Varianza.md"]);
    const lesson = rowOf(host, "Lezione 4.pdf");
    expect(lesson.querySelector(".canvas-sources-count")!.textContent).toBe("2 schede");
    expect(lesson.querySelector(".canvas-sources-loose")!.textContent).toBe("pp. 3, 7");
    expect(pieces(lesson)).toHaveLength(0);
    expect(rowOf(host, "Formulario.pdf").querySelector(".canvas-sources-loose")!.textContent).toBe("p. 2");
    // La nota intera: un pezzo solo, d'accento.
    const whole = pieces(rowOf(host, "Varianza.md"));
    expect(whole).toHaveLength(1);
    expect(whole[0]!.hasAttribute("data-whole")).toBe(true);
    expect(whole[0]!.hasAttribute("data-used")).toBe(true);
    expect(whole[0]!.getAttribute("aria-label")).toBe("Il file intero, sulla lavagna");
    expect(rowOf(host, "Varianza.md").querySelector(".canvas-sources-count")!.textContent).toBe("Una scheda");
    expect(rowOf(host, "Varianza.md").querySelector(".canvas-sources-name")!.getAttribute("title")).toBe("Statistica/Varianza.md");
  });

  it("la barra arriva con le pagine del PDF e il sommario della nota, chiesti una volta per file", async () => {
    const pageCount = vi.fn(async (path: string) => (path === "Corsi/Lezione 4.pdf" ? 8 : null));
    const outline = vi.fn(async () => [
      { level: 1, text: "Ipotesi" },
      { level: 1, text: "Misure" },
      { level: 1, text: "Conclusioni" },
    ]);
    const { host, inspector } = sourcesOn(SOURCES, { pageCount, outline });
    await flush();
    const lesson = rowOf(host, "Lezione 4.pdf");
    expect(lesson.querySelector(".canvas-sources-loose")).toBeNull();
    expect(pieces(lesson).map((piece) => piece.hasAttribute("data-used"))).toEqual([false, false, true, false, false, false, true, false]);
    expect(pieces(lesson)[2]!.getAttribute("aria-label")).toBe("Pagina 3, sulla lavagna");
    expect(pieces(lesson)[3]!.getAttribute("aria-label")).toBe("Pagina 4");
    // Un PDF che non si apre resta a parole.
    expect(rowOf(host, "Libro.pdf").querySelector(".canvas-sources-loose")!.textContent).toBe("p. 2");
    const report = pieces(rowOf(host, "Relazione.md"));
    expect(report.map((piece) => piece.getAttribute("aria-label"))).toEqual(["Sezione Ipotesi", "Sezione Misure, sulla lavagna", "Sezione Conclusioni"]);
    // Ogni file una volta, anche dopo una modifica della lavagna; la nota intera non chiede niente.
    inspector.changed();
    await flush();
    expect(pageCount.mock.calls.map(([path]) => path).sort()).toEqual(["Corsi/Lezione 4.pdf", "Formulario.pdf", "Libro.pdf"]);
    expect(outline).toHaveBeenCalledTimes(1);
  });

  it("un file che cambia si chiede di nuovo, e chiuso l'ispettore non si guarda più", async () => {
    const watchers = new Map<string, () => void>();
    const stops: string[] = [];
    let pages = 4;
    const pageCount = vi.fn(async () => pages);
    const watch = vi.fn((path: string, changed: () => void) => {
      watchers.set(path, changed);
      return () => {
        stops.push(path);
      };
    });
    const { host, inspector } = sourcesOn([file("a", "Libro.pdf", { subpath: "#page=2" })], { pageCount, watch });
    await flush();
    expect(pieces(rowOf(host, "Libro.pdf"))).toHaveLength(4);
    pages = 6;
    watchers.get("Libro.pdf")!();
    expect(stops).toEqual(["Libro.pdf"]);
    await flush();
    expect(pieces(rowOf(host, "Libro.pdf"))).toHaveLength(6);
    expect(pageCount).toHaveBeenCalledTimes(2);
    inspector.dispose();
    expect(stops).toEqual(["Libro.pdf", "Libro.pdf"]);
  });

  it("un clic su un pezzo d'accento porta alla scheda che lo mostra", async () => {
    const { host, text, reveal, take } = sourcesOn(SOURCES, { pageCount: async () => 8 });
    await flush();
    pieces(rowOf(host, "Lezione 4.pdf"))[6]!.click();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(text.slice(reveal.mock.calls[0]![0])).toMatch(/^\{\s*"id": "lez-7"/);
    expect(take).not.toHaveBeenCalled();
  });

  it("un clic su un pezzo grigio apre il selettore sulla scheda del file", async () => {
    const outline = async () => [
      { level: 1, text: "Ipotesi" },
      { level: 1, text: "Misure" },
    ];
    const { host, text, reveal, take } = sourcesOn(SOURCES, { outline });
    await flush();
    pieces(rowOf(host, "Relazione.md"))[0]!.click();
    expect(take).toHaveBeenCalledTimes(1);
    expect(text.slice(take.mock.calls[0]![0])).toMatch(/^\{\s*"id": "rel-a"/);
    expect(reveal).not.toHaveBeenCalled();
  });

  it("le frecce si muovono fra i pezzi e fra i file, con una sola fermata del Tab", async () => {
    const { host, reveal, text } = sourcesOn(SOURCES, { pageCount: async (path) => (path === "Corsi/Lezione 4.pdf" ? 8 : null) });
    await flush();
    const stops = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>("[tabindex='0']")];
    expect(stops()).toHaveLength(1);
    const lesson = pieces(rowOf(host, "Lezione 4.pdf"));
    lesson[0]!.focus();
    lesson[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(pieces(rowOf(host, "Lezione 4.pdf"))[7]);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    // «Libro.pdf» non ha barra: il fuoco va sulla riga, e Invio porta alla sua scheda.
    expect(document.activeElement).toBe(rowOf(host, "Libro.pdf"));
    expect(stops()).toEqual([rowOf(host, "Libro.pdf")]);
    rowOf(host, "Libro.pdf").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(text.slice(reveal.mock.calls[0]![0])).toMatch(/^\{\s*"id": "libro"/);
  });

  it("un file mancante è grigio, dice che manca e non si prende", async () => {
    const { host, inspector, missing, take, reveal } = sourcesOn(SOURCES, { outline: async () => [{ level: 1, text: "Misure" }, { level: 1, text: "Metodo" }] });
    await flush();
    expect(rowOf(host, "Relazione.md").hasAttribute("data-missing")).toBe(false);
    missing.add("rel-a");
    inspector.filesChanged();
    await flush();
    const row = rowOf(host, "Relazione.md");
    expect(row.hasAttribute("data-missing")).toBe(true);
    expect(row.querySelector(".canvas-sources-state")!.textContent).toBe("File mancante");
    expect(pieces(row).every((piece) => piece.getAttribute("aria-disabled") === "true")).toBe(true);
    pieces(row)[0]!.click();
    expect(take).not.toHaveBeenCalled();
    expect(reveal).not.toHaveBeenCalled();
  });

  it("una lavagna senza file lo dice, senza il titoletto", () => {
    const { host } = sourcesOn([node("a", 0, 0)]);
    const empty = host.querySelector<HTMLElement>(".canvas-sources-empty")!;
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toBe("Su questa lavagna non ci sono file.");
    expect(host.querySelector<HTMLElement>(".canvas-inspector-heading")!.hidden).toBe(true);
    expect(rows(host)).toHaveLength(0);
  });

  it("80 file: la lista è virtuale, e chi legge con la voce sente quanti sono", () => {
    const many = Array.from({ length: 80 }, (_, at) => file(`f${at}`, `Cartella/File ${String(at).padStart(2, "0")}.md`));
    expect(many.length).toBeGreaterThan(SOURCES_VIRTUAL_AFTER);
    const { host, unmount } = sourcesOn(many);
    const list = host.querySelector<HTMLElement>(".canvas-sources-list")!;
    expect(list.hasAttribute("data-virtual")).toBe(true);
    const drawn = rows(host);
    expect(drawn.length).toBeLessThan(80);
    expect(drawn[0]!.getAttribute("aria-setsize")).toBe("80");
    expect(drawn[0]!.getAttribute("aria-posinset")).toBe("1");
    unmount();
    expect(host.childElementCount).toBe(0);
  });
});
