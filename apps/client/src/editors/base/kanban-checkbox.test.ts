// @vitest-environment happy-dom
//
// La Bacheca su una casella sì/no e il titolo delle schede (UX-1808,
// UX-6400): le corsie si chiamano «Sì», «No», «Vuoto» e non «true», «false»,
// «∅»; posare una scheda in «Sì» scrive `true` (non il testo "true"), in
// «Vuoto» toglie la proprietà; la scheda mostra il titolo della nota come la
// Tabella, non il percorso.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { mountBaseSurface, noteTitle } from "./surface";
import { boardLanes, isCheckboxLane, laneDefault, laneLabel, laneRename, laneWrite } from "./kanban-lanes";
import { closeContextMenu } from "../../ui/menu";
import { NO_TYPES, parsePropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import type { BaseRow } from "./data";

vi.mock("../../ui/notify", () => ({ notify: () => {} }));
vi.mock("../../i18n/strings", async (real) => ({ ...await real<typeof import("../../i18n/strings")>(), resolvedLanguage: () => "it" }));

const bool = (value: boolean) => ({ kind: "bool" as const, value });
const row = (doc: string, value: unknown): BaseRow => ({ doc, values: value === undefined ? {} : { approvato: value as never }, properties: {} });

describe("le corsie di una casella", () => {
  it("una casella: i valori tutti sì/no, o il tipo Casella dichiarato; un altro tipo o un testo no", () => {
    expect(isCheckboxLane(null, [bool(true), undefined, bool(false)])).toBe(true);
    expect(isCheckboxLane(null, [bool(true), { kind: "text", value: "forse" }])).toBe(false);
    expect(isCheckboxLane(null, [undefined])).toBe(false);
    expect(isCheckboxLane("checkbox", [])).toBe(true);
    expect(isCheckboxLane("select", [bool(true)])).toBe(false);
  });

  it("«Sì», «No» sempre, «Vuoto» solo se qualche nota non la dice; le altre corsie restano testo", () => {
    const rows = [row("a.md", bool(true)), row("b.md", bool(true))];
    const only = boardLanes({ types: NO_TYPES, key: "approvato", property: "approvato", page: rows, rows, remembered: [] });
    expect(only.checkbox).toBe(true);
    expect(only.lanes.map((lane) => [lane.name, lane.label, lane.members.length, lane.fixed])).toEqual([["true", "Sì", 2, true], ["false", "No", 0, true]]);
    const withEmpty = [...rows, row("c.md", undefined)];
    expect(boardLanes({ types: NO_TYPES, key: "approvato", property: "approvato", page: withEmpty, rows: withEmpty, remembered: [] }).lanes.map((lane) => lane.label)).toEqual(["Sì", "No", "Vuoto"]);
    const text = [row("a.md", { kind: "text", value: "true" }), row("b.md", { kind: "empty" })];
    expect(boardLanes({ types: NO_TYPES, key: "approvato", property: "approvato", page: text, rows: text, remembered: [] }).lanes.map((lane) => lane.label)).toEqual(["true", "∅"]);
    const declared = parsePropertyTypes(JSON.stringify({ version: 1, types: { approvato: "checkbox" } }));
    expect(boardLanes({ types: declared, key: "approvato", property: "approvato", page: [], rows: [], remembered: [] }).lanes.map((lane) => lane.label)).toEqual(["Sì", "No"]);
  });

  it("il valore scritto e quello di una nota nuova: sì/no veri, «Vuoto» toglie; il testo resta testo", () => {
    expect([laneWrite("true", true), laneWrite("false", true), laneWrite("", true), laneWrite("true", false)]).toEqual(["true", "false", null, JSON.stringify("true")]);
    expect([laneDefault("true", true), laneDefault("false", true), laneDefault("", true), laneDefault("", false)]).toEqual([true, false, undefined, undefined]);
    expect(laneWrite("", false)).toBeNull();
    expect([laneLabel("", false), laneLabel("Fatto", true)]).toEqual(["∅", "Fatto"]);
  });
});

describe("le corsie che non sono testo", () => {
  const kept = (doc: string, value: BaseRow["values"][string], property: unknown): BaseRow => ({ doc, values: { voce: value }, properties: { voce: property } });
  const board = (rows: BaseRow[], remembered: string[] = []) => boardLanes({ types: NO_TYPES, key: "prop.voce", property: "voce", page: [], rows: rows.map((each) => ({ ...each, values: { "prop.voce": each.values.voce! } })), remembered });

  it("una scheda e una nota nuova ricevono il valore delle schede della corsia, non il suo nome", () => {
    const link = { kind: "link", value: { kind: "wiki", value: { page: "Libri/Dune", heading: null, block: null } } };
    const { written, fresh } = board([
      kept("a.md", { kind: "number", value: 3 }, { kind: "number", value: 3 }),
      kept("b.md", { kind: "text", value: "007" }, { kind: "text", value: "007" }),
      kept("c.md", { kind: "list", value: [{ kind: "text", value: "a" }, { kind: "text", value: "b" }] }, { kind: "list", value: [{ kind: "text", value: "a" }, { kind: "text", value: "b" }] }),
      kept("d.md", { kind: "link", value: { target: "Dune" } } as never, link),
    ]);
    expect([written("3"), written("007"), written("a, b"), written("Dune"), written("")]).toEqual(["3", '"007"', '["a","b"]', '"[[Libri/Dune]]"', null]);
    expect([fresh("3"), fresh("007"), fresh("")]).toEqual([3, "007", undefined]);
  });

  const dated = (doc: string, day: number, time: Record<string, number | null> | null) => {
    const at = Date.UTC(2026, 7, day, time?.hour ?? 0, (time?.minute ?? 0) - (time?.offset_minutes ?? 0));
    return kept(doc, { kind: "date", value: at }, { kind: "date", value: { year: 2026, month: 8, day, time } });
  };

  it("una data portata in un'altra corsia tiene l'ora, e finisce nella corsia che si è scelta", () => {
    const morning = dated("a.md", 10, { hour: 10, minute: 30, second: 0, offset_minutes: null });
    // All'una di notte a +02:00: la corsia, in UTC, dice il giorno prima.
    const night = dated("b.md", 10, { hour: 1, minute: 0, second: 0, offset_minutes: 120 });
    const plain = dated("c.md", 12, null);
    const { written, fresh } = board([morning, night, plain]);
    expect(written("2026-08-12", morning)).toBe('"2026-08-12T10:30"');
    expect(written("2026-08-12", night)).toBe('"2026-08-13T01:00+02:00"');
    expect(written("2026-08-10", plain)).toBe('"2026-08-10"');
    // Chi non ha una data prende il giorno, non l'ora di un'altra nota.
    expect(written("2026-08-10", kept("d.md", { kind: "empty" }, null))).toBe('"2026-08-10"');
    expect(written("", morning)).toBeNull();
    expect(fresh("2026-08-10")).toBe("2026-08-10");
  });

  it("le voci di un elenco restano voci: le date com'erano, e «a, c» in una corsia ancora vuota", () => {
    const list = (...items: unknown[]) => ({ kind: "list", value: items }) as never;
    const text = (value: string) => ({ kind: "text", value });
    const day = (n: number) => ({ kind: "date", value: { year: 2026, month: 8, day: n, time: null } });
    const shown = (n: number) => ({ kind: "date", value: Date.UTC(2026, 7, n) });
    expect(board([kept("a.md", list(shown(10), shown(11)), list(day(10), day(11)))]).written("2026-08-10, 2026-08-11")).toBe('["2026-08-10","2026-08-11"]');
    const tags = board([kept("a.md", list(text("a"), text("b")), list(text("a"), text("b")))], ["a, c"]);
    expect([tags.written("a, c"), tags.fresh("a, c")]).toEqual(['["a","c"]', ["a", "c"]]);
    // Con un testo fra i valori la virgola è solo una virgola.
    expect(board([kept("a.md", { kind: "text", value: "x" }, text("x"))], ["a, c"]).written("a, c")).toBe('"a, c"');
  });

  it("il nome nuovo di una corsia tiene la specie del valore; dove non può, niente", () => {
    const text = (value: string) => ({ kind: "text", value });
    const list = (...items: unknown[]) => ({ kind: "list", value: items });
    const link = { kind: "link", value: { kind: "wiki", value: { page: "Libri/Dune", heading: null, block: null } } };
    const day = { kind: "date", value: { year: 2026, month: 8, day: 12, time: null } };
    const renamed = (value: unknown, next: string) => laneRename({ kind: "value", value }, next);
    expect([
      renamed(text("Arrivata"), "a, b"), renamed(list(text("a"), text("b")), "a, c"), renamed(list(text("a")), "x"),
      renamed({ kind: "number", value: 3 }, "4"), renamed(day, "2026-08-20"), renamed({ kind: "unknown", value: 3 }, "tre"),
    ]).toEqual(['"a, b"', '["a","c"]', '["x"]', "4", '"2026-08-20"', '"tre"']);
    expect([
      renamed(link, "Arrakis"), renamed(list(link), "Arrakis"), renamed(list(text("a"), link), "a, b"),
      renamed(list(text("Rossi, Mario")), "Rossi"), renamed(list(text("a"), text("b")), "a,c"), renamed(list(text("a"), text("b")), "a, "),
      renamed({ kind: "number", value: 3 }, "tre"), renamed({ kind: "number", value: 3 }, "007"), renamed(day, "domani"), renamed(day, "2026-02-31"),
      renamed({ kind: "unknown", value: { x: 1 } }, "x"), renamed(list({ kind: "unknown", value: { a: 1 } }), "x"),
    ]).toEqual(Array.from({ length: 12 }, () => null));
  });

  it("una corsia vuota di una bacheca di numeri è un numero, di testi resta testo", () => {
    expect(board([kept("a.md", { kind: "number", value: 3 }, { kind: "number", value: 3 })], ["4"]).fresh("4")).toBe(4);
    expect(board([kept("a.md", { kind: "text", value: "3" }, { kind: "text", value: "3" })], ["4"]).fresh("4")).toBe("4");
  });
});

// ---- La superficie con un core finto ----------------------------------------

const frontmatter = (text: string): Record<string, string> => Object.fromEntries(
  (text.split("---")[1] ?? "").split("\n").filter((line) => line.includes(":")).map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]),
);
const valueOf = (text: string) => text === "true" || text === "false" ? bool(text === "true") : { kind: "text", value: text };

const mount = (notes: Record<string, string>, view: "kanban" | "table") => {
  const files = new Map<string, string>(Object.entries(notes));
  const host = document.createElement("div");
  document.body.append(host);
  const docs = () => [...files].map(([doc, text]) => ({ doc, properties: Object.entries(frontmatter(text)).map(([key, value]) => ({ key, value: valueOf(value) })) }));
  const queryIndex = vi.fn(async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") { const items = docs(); return { kind: "documents", value: { offset: 0, total: items.length, items } }; }
    const query = request.kind === "custom" ? request.query as { op: string; edits?: { doc: string; key: string; expected: unknown; value?: string | null }[] } : null;
    if (!query) throw new Error("unexpected query");
    if (query.op === "parse") return { kind: "custom", value: { views: ["Vista"], types: [view] } };
    if (query.op === "plan") return { kind: "custom", value: {
      view: "Vista", view_type: view, columns: ["approvato"], column_labels: {}, required_props: [], all_properties: true,
      group: view === "kanban" ? "approvato" : null, limit: null, map: null, create_defaults: {}, filters: "all", sort: [], order: [],
    } };
    if (query.op === "derive") return { kind: "custom", value: { summaries: {}, rows: docs().map(({ doc, properties }) => ({
      doc, values: Object.fromEntries(properties.map(({ key, value }) => [key, value])),
    })) } };
    if (query.op === "mutate") return { kind: "custom", value: { mutations: query.edits!.map((edit) => ({
      doc: edit.doc, key: edit.key, command: edit.value == null ? "note.property.remove" : "note.property.set",
      args: { doc: edit.doc, key: edit.key, expected: JSON.stringify(edit.expected), ...(edit.value == null ? {} : { value: edit.value }) },
    })) } };
    throw new Error(`unexpected Base operation ${query.op}`);
  });
  const invokeCommand = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    const doc = args.doc as string;
    const key = args.key as string;
    const text = files.get(doc);
    if (text === undefined) return {};
    if (command === "note.property.set") files.set(doc, text.replace(new RegExp(`^${key}:.*$`, "m"), `${key}: ${args.value as string}`));
    if (command === "note.property.remove") files.set(doc, text.replace(new RegExp(`^${key}:.*\\n`, "m"), ""));
    return {};
  });
  const surface = mountBaseSurface("base", { paneId: `base-casella-${view}`, documentId: "Progetti.base", parent: host }, {
    queryIndex, invokeCommand,
    viewState: async () => null as never, setViewState: async () => {},
    onOpenDocument: () => {}, revision: () => "r1",
    propertyTypes: async () => undefined,
  });
  surface.buffer.setDoc(`views:\n  - name: Vista\n    type: ${view}\n`);
  return { host, files, invokeCommand, done: () => { surface.destroy(); host.remove(); } };
};

const NOTES = {
  "Progetti/Cabina di verniciatura.md": "---\napprovato: true\n---\n",
  "Progetti/Fiera Agritech.md": "---\napprovato: false\n---\n",
  "Progetti/Rinnovo ISO 9001.md": "---\napprovato: false\n---\n",
};
const drag = (from: HTMLElement, to: HTMLElement) => {
  const data = new Map<string, string>();
  const transfer = { setData: (type: string, value: string) => { data.set(type, value); }, getData: (type: string) => data.get(type) ?? "" };
  for (const [target, type] of [[from, "dragstart"], [to, "dragover"], [to, "drop"]] as const) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    target.dispatchEvent(event);
  }
};

afterEach(() => { closeContextMenu(); document.body.replaceChildren(); });

describe("la Bacheca su una casella sì/no", () => {
  it("le corsie si chiamano «Sì» e «No», senza «Rinomina» né corsie nuove", async () => {
    const { host, done } = mount(NOTES, "kanban");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-card")).toHaveLength(3));
      const lanes = [...host.querySelectorAll<HTMLElement>(".base-kanban-column")];
      expect(lanes.map((lane) => [lane.dataset.group, lane.querySelector("h3")!.textContent])).toEqual([["true", "Sì (1)"], ["false", "No (2)"]]);
      expect([...host.querySelectorAll(".base-kanban-column button")].map((button) => button.textContent)).not.toContain("Rinomina la colonna");
      expect(host.querySelector(".base-kanban > input")).toBeNull();
    } finally { done(); }
  });

  it("posare una scheda in «Sì» scrive true, non il testo \"true\"", async () => {
    const { host, files, invokeCommand, done } = mount(NOTES, "kanban");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-card")).toHaveLength(3));
      drag(host.querySelector<HTMLElement>('.base-kanban-card[data-doc="Progetti/Fiera Agritech.md"]')!, host.querySelector<HTMLElement>('.base-kanban-column[data-group="true"]')!);
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Progetti/Fiera Agritech.md", key: "approvato", value: "true" })));
      expect(files.get("Progetti/Fiera Agritech.md")).toBe("---\napprovato: true\n---\n");
    } finally { done(); }
  });

  it("la scheda mostra il titolo della nota come la Tabella, col percorso nel suggerimento", async () => {
    const board = mount(NOTES, "kanban");
    let cards: string[];
    try {
      await vi.waitFor(() => expect(board.host.querySelectorAll(".base-kanban-card")).toHaveLength(3));
      const opener = board.host.querySelector<HTMLButtonElement>('.base-kanban-card[data-doc="Progetti/Cabina di verniciatura.md"] button')!;
      expect(opener.textContent).toBe("Cabina di verniciatura");
      expect(opener.title).toBe("Progetti/Cabina di verniciatura.md");
      cards = [...board.host.querySelectorAll<HTMLElement>(".base-kanban-card")].map((card) => card.querySelector("button")!.textContent!).sort();
    } finally { board.done(); }
    const table = mount(NOTES, "table");
    try {
      await vi.waitFor(() => expect(table.host.querySelectorAll(".base-title")).toHaveLength(3));
      const titles = [...table.host.querySelectorAll<HTMLElement>(".base-title")].map((title) => title.textContent!).sort();
      expect(cards).toEqual(titles);
      expect(titles).toEqual(Object.keys(NOTES).map(noteTitle).sort());
    } finally { table.done(); }
  });
});
