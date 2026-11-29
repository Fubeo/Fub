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
import { boardLanes, isCheckboxLane, laneDefault, laneLabel, laneWrite } from "./kanban-lanes";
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
    expect([laneDefault("true", true), laneDefault("false", true), laneDefault("", true), laneDefault("", false)]).toEqual([true, false, undefined, ""]);
    expect([laneLabel("", false), laneLabel("Fatto", true)]).toEqual(["∅", "Fatto"]);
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
