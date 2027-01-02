// @vitest-environment happy-dom
//
// «+», il menu della colonna e il piede nella superficie vera, con un core
// finto che tiene le viste del file come le tiene `fub-features`: ogni gesto
// passa dai comandi che esistono (`base.view.set`, `base.view.add`,
// `base.view.remove`, `property.key.rename`) con la revisione, e il piede
// mostra i riepiloghi che dà `derive`.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { forwardNotice } from "../../state/kernel";
import { closeContextMenu } from "../../ui/menu";
import { Closing } from "../../state/document-session-held";
import { commitFields, fieldsHold } from "../../state/open-fields";
import { mountBaseSurface } from "./surface";

type BaseSurfaceOptions = NonNullable<Parameters<typeof mountBaseSurface>[3]>;

const notified = vi.hoisted(() => [] as { message: string; tone?: string; action?: { label: string; run: () => void } }[]);
vi.mock("../../ui/notify", () => ({
  notify: (message: string, tone?: string, action?: { label: string; run: () => void }) => { notified.push({ message, tone, action }); },
}));

interface View { name: string; type: string; keys: Record<string, unknown> }
const NOTES = [
  { doc: "Opere/Nebbia.md", properties: [{ key: "stato", value: "Arrivata" }, { key: "valore", value: 1200 }] },
  { doc: "Opere/Campo.md", properties: [{ key: "stato", value: "In prestito" }, { key: "valore", value: 800.5 }] },
];

/// Il valore come lo manda l'host, con la sua specie (`PropertyValue`): la nota di prova lo scrive nudo.
const tagged = (value: unknown): unknown => typeof value === "string" ? { kind: "text", value } : typeof value === "number" ? { kind: "number", value } : value;

const mount = (views: View[], options: BaseSurfaceOptions = {}, seed: typeof NOTES = NOTES, documentId = "Opere.base") => {
  let revision = 1;
  let notes = seed.map((note) => ({ ...note, properties: note.properties.map((each) => ({ ...each })) }));
  const stored = new Map<string, unknown>();
  const host = document.createElement("div");
  document.body.append(host);
  const text = () => ["views:", ...views.flatMap((view) => [`  - name: ${view.name}`, `    type: ${view.type}`, ...Object.entries(view.keys).map(([key, value]) => `    ${key}: ${JSON.stringify(value)}`)]), ""].join("\n");
  const viewOf = (name: unknown) => views.find((view) => view.name === name) ?? views[0]!;
  const queryIndex = async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") return { kind: "documents", value: { offset: 0, total: notes.length, items: notes.map(({ doc, properties }) => ({ doc, properties: properties.map(({ key, value }) => ({ key, value: tagged(value) })) })) } };
    const query = request.kind === "custom" ? request.query as { op: string; view?: string | null; edits?: { doc: string; key: string; expected: unknown; value: string }[] } : null;
    if (!query) throw new Error("unexpected query");
    if (query.op === "parse") return { kind: "custom", value: { views: views.map((view) => view.name), types: views.map((view) => view.type) } };
    if (query.op === "plan") {
      const view = viewOf(query.view);
      const columns = (view.keys.order as string[] | undefined) ?? ["stato", "valore"];
      const summaries = ((view.keys.summaries as { key: string; aggregate: string }[] | undefined) ?? [])
        .map((each) => ({ key: each.key, aggregate: each.aggregate, expression: null, name: null, label: `${each.key}:${each.aggregate.replace(/_/g, "")}` }));
      return { kind: "custom", value: {
        view: view.name, view_type: view.type, columns, column_labels: {}, required_props: [], all_properties: true,
        group: (view.keys.group as { key: string } | undefined)?.key ?? null, limit: null, map: null, create_defaults: {},
        // La cartella che il filtro chiede (`create_folder` del core): qui la
        // dice la vista finta.
        ...(typeof view.keys.create_folder === "string" ? { create_folder: view.keys.create_folder } : {}),
        filters: view.keys.filters ?? "all", sort: view.keys.sort ?? [], order: view.keys.order ?? [], summaries,
        ...(view.type === "calendar" ? { date_key: view.keys.date ?? null } : {}),
      } };
    }
    if (query.op === "derive") {
      const view = viewOf(query.view);
      // I riepiloghi come li calcola il core: qui solo la somma, per la prova.
      const sums = Object.fromEntries(((view.keys.summaries as { key: string; aggregate: string }[] | undefined) ?? []).map((each) => [
        `${each.key}:${each.aggregate.replace(/_/g, "")}`,
        { kind: "number", value: notes.reduce((total, note) => total + Number(note.properties.find(({ key }) => key === each.key)?.value ?? 0), 0) },
      ]));
      // `not_dates` del core: quante note il filtro non ha letto come date.
      return { kind: "custom", value: { summaries: sums, ...(view.keys.not_dates ? { not_dates: view.keys.not_dates } : {}), rows: notes.map(({ doc, properties }) => ({
        doc, values: Object.fromEntries(properties.map(({ key, value }) => [key, typeof value === "number" ? { kind: "number", value } : { kind: "text", value: String(value) }])),
      })) } };
    }
    if (query.op === "mutate") return { kind: "custom", value: { mutations: query.edits!.map((edit) => ({
      doc: edit.doc, key: edit.key, command: "note.property.set",
      args: { doc: edit.doc, key: edit.key, expected: JSON.stringify(edit.expected), value: edit.value },
    })) } };
    throw new Error("unexpected Base operation");
  };
  const written = () => {
    revision++;
    // L'host rimanda il testo del file dopo il comando, come la sessione.
    setTimeout(() => surface.buffer.syncDoc(text()), 0);
    return { effect: { kind: "custom", ns: "fub.base", payload: { revision: `r${revision}` } }, undo: { label: "Rimetti" } };
  };
  const invokeCommand = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    if (command === "base.view.set") {
      const view = viewOf(args.view);
      if (args.value === undefined) delete view.keys[args.key as string];
      else view.keys[args.key as string] = JSON.parse(args.value as string);
      return { notify: `${String(args.key)} scritto`, ...written() };
    }
    if (command === "base.view.add") { views.push({ name: args.name as string, type: args.type as string, keys: {} }); return { notify: "Vista aggiunta", ...written() }; }
    if (command === "base.view.remove") { views.splice(views.findIndex((view) => view.name === args.view), 1); return { notify: "Vista tolta", ...written() }; }
    if (command === "property.key.rename") {
      notes = notes.map((note) => ({ ...note, properties: note.properties.map((each) => each.key === args.old_key ? { ...each, key: args.new_key as string } : each) }));
      return { notify: "Proprietà rinominata" };
    }
    return {};
  });
  const surface = mountBaseSurface("base", { paneId: "base-colonne", documentId, parent: host }, {
    queryIndex, invokeCommand,
    viewState: async (key: string) => (stored.get(key) ?? null) as never,
    setViewState: async (key: string, value: unknown) => { if (value === null) stored.delete(key); else stored.set(key, value); },
    onOpenDocument: () => {}, revision: () => `r${revision}`,
  }, options);
  surface.buffer.setDoc(text());
  return {
    host, surface, invokeCommand, stored, views,
    // Il file cambiato da un'altra finestra.
    changeElsewhere: (change: () => void) => { change(); revision++; surface.buffer.syncDoc(text()); },
    done: () => { surface.destroy(); host.remove(); },
  };
};

const ready = (host: HTMLElement) => vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
const settled = (host: HTMLElement) => vi.waitFor(() => expect(host.querySelector(".base-bar")!.getAttribute("aria-busy")).toBe("false"));
// Una voce del menu aperto, per nome.
const pick = (label: string): void => {
  const button = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((each) => each.querySelector(".menu-label")?.textContent === label);
  if (!button) throw new Error(`nessuna voce «${label}»: ${[...document.querySelectorAll("#context-menu .menu-label")].map((each) => each.textContent).join(", ")}`);
  button.click();
};
const sets = (invokeCommand: ReturnType<typeof vi.fn>) => invokeCommand.mock.calls.filter(([command]) => command !== "property.type.set").map(([command, args]) => [command, args]);

const typeIn = (field: HTMLInputElement, text: string): void => {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

afterEach(() => { closeContextMenu(); notified.length = 0; });

describe("il menu della colonna nella superficie", () => {
  it("il clic sull'intestazione apre il menu col nome della colonna, e «Ordina decrescente» scrive `sort` con la revisione", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    try {
      await ready(host);
      const head = host.querySelector<HTMLButtonElement>('th[data-column="valore"] .base-head')!;
      expect(head.getAttribute("aria-haspopup")).toBe("menu");
      head.click();
      expect(head.getAttribute("aria-expanded")).toBe("true");
      expect(document.querySelector("#context-menu .menu-head-name")!.textContent).toBe("valore");
      pick("Ordina decrescente");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalled());
      expect(invokeCommand).toHaveBeenCalledWith("base.view.set", { doc: "Opere.base", view: "Tabella", key: "sort", value: JSON.stringify([{ key: "valore", descending: true }]), base: "r1" });
      await settled(host);
      // L'intestazione dice il verso.
      await vi.waitFor(() => expect(host.querySelector('th[data-column="valore"] .base-head-sort')?.textContent).toBe("↓"));
    } finally { done(); }
  });

  it("una cella con un numero col fuoco ha il valore com'è: da Tab tutto scelto, con un clic il cursore sulla cifra", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      const field = [...host.querySelectorAll<HTMLInputElement>(".base-table tbody input")].find((each) => each.value.replace(/\D/gu, "") === "1200")!;
      const shown = field.value;
      expect(shown).toMatch(/^1\D200$/u);
      field.focus();
      expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["1200", 0, 4]);
      field.blur();
      expect(field.value).toBe(shown);
      // Senza misure il clic vale in fondo al numero: la fine del valore.
      field.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      field.focus();
      field.setSelectionRange(2, 2);
      field.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["1200", 4, 4]);
      // Una scelta trascinata resta quella.
      field.blur();
      field.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
      field.focus();
      field.setSelectionRange(1, 3);
      field.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      expect([field.selectionStart, field.selectionEnd]).toEqual([1, 3]);
    } finally { done(); }
  });

  it("dopo un ridisegno il cursore torna dov'era nel numero, e una scelta resta quella", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      const find = () => [...host.querySelectorAll<HTMLInputElement>(".base-table tbody input")].find((each) => each.value.replace(/\D/gu, "") === "1200")!;
      for (const [start, end] of [[2, 2], [1, 3], [0, 4]] as const) {
        const field = find();
        field.focus();
        field.setSelectionRange(start, end);
        forwardNotice({ event: { type: "document_changed", id: "Opere/Campo.md", changes: { aspects: ["frontmatter"], properties: ["stato"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
        await vi.waitFor(() => expect(field.isConnected).toBe(false));
        await settled(host);
        const again = find();
        expect(document.activeElement).toBe(again);
        expect([again.value, again.selectionStart, again.selectionEnd]).toEqual(["1200", start, end]);
      }
    } finally { done(); }
  });

  it("il numero ridisegnato mentre si modifica riprende i separatori quando torna al valore", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      const field = [...host.querySelectorAll<HTMLInputElement>(".base-table tbody input")].find((each) => each.value === "1.200")!;
      const label = field.getAttribute("aria-label")!;
      field.focus();
      field.value = "12005";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      forwardNotice({ event: { type: "document_changed", id: "Opere/Campo.md", changes: { aspects: ["frontmatter"], properties: ["stato"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      await vi.waitFor(() => expect(field.isConnected).toBe(false));
      await settled(host);
      const again = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      expect([again.value, document.activeElement === again]).toEqual(["12005", true]);
      again.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      again.blur();
      expect(again.value).toBe("1.200");
    } finally { done(); }
  });

  it("Invio in una scheda o nell'elenco conferma, e il fuoco resta nella Base", async () => {
    for (const type of ["cards", "list"]) {
      const { host, invokeCommand, done } = mount([{ name: "Vista", type, keys: { order: ["stato"] } }]);
      try {
        await vi.waitFor(() => expect(host.querySelectorAll(".base-card input").length).toBe(2));
        const field = host.querySelector<HTMLInputElement>(".base-card input")!;
        field.focus();
        field.value = "Esposta";
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ value: JSON.stringify("Esposta") })));
        await settled(host);
        expect(document.activeElement).not.toBe(document.body);
        expect(host.contains(document.activeElement)).toBe(true);
      } finally { done(); }
    }
  });

  it("un numero battuto uguale a quello coi separatori è ciò che si è battuto, non il valore di prima", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      const field = [...host.querySelectorAll<HTMLInputElement>(".base-table tbody input")].find((each) => each.value === "1.200")!;
      field.focus();
      field.value = "1.200";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("focus"));
      expect(field.value).toBe("1.200");
      field.dispatchEvent(new Event("change", { bubbles: true }));
      await vi.waitFor(() => expect(invokeCommand.mock.calls.some(([, args]) => JSON.stringify(args).includes("1.200"))).toBe(true));
    } finally { done(); }
  });

  it("«Nascondi» scrive `order` senza la colonna", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Nascondi");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "order", value: JSON.stringify(["valore"]) })));
      await vi.waitFor(() => expect(host.querySelector('th[data-column="stato"]')).toBeNull());
    } finally { done(); }
  });

  it("«Raggruppa» scrive `group` e toglie prima la scelta di questa finestra", async () => {
    const { host, invokeCommand, stored, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    stored.set("base.group:Opere.base:Tabella", "valore");
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Raggruppa");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "group", value: JSON.stringify({ key: "stato" }) })));
      expect(stored.has("base.group:Opere.base:Tabella")).toBe(false);
      await settled(host);
      // Le righe si raggruppano per stato, non più per valore.
      await vi.waitFor(() => expect([...host.querySelectorAll("tr.base-group-row")].map((row) => row.textContent)).toEqual([expect.stringContaining("Arrivata"), expect.stringContaining("In prestito")]));
    } finally { done(); }
  });

  it("«Rinomina la proprietà» cambia le note col comando che esiste e poi le viste del file che la nominano", async () => {
    const { host, invokeCommand, views, done } = mount([
      { name: "Tabella", type: "table", keys: { order: ["stato", "valore"], sort: [{ key: "stato", descending: false }] } },
      { name: "Schede", type: "cards", keys: { order: ["valore"] } },
    ]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Rinomina la proprietà…");
      const field = document.querySelector<HTMLInputElement>(".base-rename-field")!;
      expect(field.value).toBe("stato");
      field.value = "fase";
      field.dispatchEvent(new Event("input"));
      document.querySelector<HTMLFormElement>(".base-rename")!.requestSubmit();
      await vi.waitFor(() => expect(views[0]!.keys.sort).toEqual([{ key: "fase", descending: false }]));
      await settled(host);
      expect(sets(invokeCommand)).toEqual([
        ["property.key.rename", { old_key: "stato", new_key: "fase" }],
        ["base.view.set", { doc: "Opere.base", view: "Tabella", key: "sort", value: JSON.stringify([{ key: "fase", descending: false }]), base: "r1" }],
        ["base.view.set", { doc: "Opere.base", view: "Tabella", key: "order", value: JSON.stringify(["fase", "valore"]), base: "r2" }],
      ]);
      // La vista che non la nomina resta com'era.
      expect(views[1]!.keys).toEqual({ order: ["valore"] });
      await vi.waitFor(() => expect(host.querySelector('th[data-column="fase"]')).not.toBeNull());
    } finally { done(); }
  });
});

describe("il piede coi riepiloghi del core", () => {
  it("mostra il riepilogo scritto nel file sotto la sua colonna, nel formato della lingua", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"], summaries: [{ key: "valore", aggregate: "sum" }] } }]);
    try {
      await ready(host);
      const foot = host.querySelector(".base-table tfoot.base-foot")!;
      expect(foot.querySelector(".base-foot-count")!.textContent).toBe("2 note");
      const cell = foot.querySelector('td[data-column="valore"]')!;
      expect(cell.querySelector(".base-foot-name")!.textContent).toBe("Somma");
      expect(cell.querySelector(".base-foot-value")!.textContent).toBe("2.000,5");
      expect(foot.querySelector('td[data-column="stato"]')!.textContent).toBe("");
    } finally { done(); }
  });

  // #445: lo scorrimento di lato della tabella lo decide chi guarda. Il
  // riepilogo scelto dal menu ridisegna la tabella: quella nuova riparte da
  // dove era scorsa la vecchia, e nessuno la porta in vista da sé. (Nel banco
  // la tabella a 700 px restava scorsa di 11 px per il `page.click` di
  // Playwright, che porta in vista l'intestazione prima di premerla; col
  // puntatore vero, in Chromium e in WebKitGTK, non scorre niente.)
  it("il riepilogo scelto dal menu della colonna lascia la tabella scorsa di lato dov'era", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    try {
      await ready(host);
      const before = host.querySelector<HTMLElement>(".base-table-viewport")!;
      before.scrollLeft = 37;
      const head = host.querySelector<HTMLButtonElement>('th[data-column="valore"] .base-head')!;
      head.click();
      pick("Riepilogo");
      await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
      const sum = [...document.querySelectorAll<HTMLButtonElement>(".context-submenu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Somma")!;
      reveal.mockClear();
      sum.click();
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "summaries" })));
      await vi.waitFor(() => expect(host.querySelector('tfoot td[data-column="valore"] .base-foot-value')).not.toBeNull());
      await settled(host);
      const after = host.querySelector<HTMLElement>(".base-table-viewport")!;
      expect(after).not.toBe(before);
      expect(after.scrollLeft).toBe(37);
      expect(reveal.mock.contexts.filter((element) => host.contains(element as Node))).toEqual([]);
    } finally { reveal.mockRestore(); done(); }
  });

  it("le schede hanno il piede in fila", async () => {
    const { host, done } = mount([{ name: "Schede", type: "cards", keys: { summaries: [{ key: "valore", aggregate: "sum" }] } }]);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-summaries")).not.toBeNull());
      expect(host.querySelector(".base-summaries")!.textContent).toBe("2 notevalore · Somma2.000,5");
    } finally { done(); }
  });
});

describe("«+»: una vista nuova", () => {
  it("aggiunge la vista, le scrive filtro e colonne di quella aperta, la apre, e «Annulla» la toglie", async () => {
    const filter = { condition: { property: "valore", op: "greater_than", value: 1000 } };
    const { host, invokeCommand, views, done } = mount([{ name: "Tabella", type: "table", keys: { filters: filter, order: ["valore", "stato"] } }]);
    try {
      await ready(host);
      const plus = host.querySelector<HTMLButtonElement>(".base-tool-new-view")!;
      expect(plus.disabled).toBe(false);
      plus.click();
      expect(document.querySelector("#context-menu .menu-head-kind")!.textContent).toBe("Nuova vista");
      expect([...document.querySelectorAll("#context-menu .menu-label")].map((each) => each.textContent)).toEqual(["Tabella", "Schede", "Elenco", "Bacheca", "Mappa", "Calendario", "Linea del tempo"]);
      pick("Bacheca");
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Bacheca"));
      await settled(host);
      expect(sets(invokeCommand)).toEqual([
        ["base.view.add", { doc: "Opere.base", name: "Bacheca", type: "kanban", base: "r1" }],
        ["base.view.set", { doc: "Opere.base", view: "Bacheca", key: "filters", value: JSON.stringify(filter), base: "r2" }],
        ["base.view.set", { doc: "Opere.base", view: "Bacheca", key: "order", value: JSON.stringify(["valore", "stato"]), base: "r3" }],
        // Le corsie non sono mai un numero o una data: «stato» è il testo.
        ["base.view.set", { doc: "Opere.base", view: "Bacheca", key: "group", value: JSON.stringify({ key: "stato" }), base: "r4" }],
      ]);
      // Una frase sola per il gesto, con l'annulla che toglie la vista.
      expect(notified.map((each) => each.message)).toEqual(["Vista aggiunta"]);
      notified[0]!.action!.run();
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenLastCalledWith("base.view.remove", { doc: "Opere.base", view: "Bacheca", base: "r5" }));
      await vi.waitFor(() => expect(views.map((view) => view.name)).toEqual(["Tabella"]));
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Tabella"));
    } finally { done(); }
  });

  it("un nome già preso diventa «Tabella 2»; la mappa senza coordinate è spenta col perché", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      const map = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Mappa")!;
      expect(map.getAttribute("aria-disabled") === "true" || map.disabled).toBe(true);
      expect(map.querySelector(".menu-description")!.textContent).toContain("lat");
      // Le note di prova non hanno date: anche il calendario è spento col perché.
      const calendar = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Calendario")!;
      expect(calendar.getAttribute("aria-disabled") === "true" || calendar.disabled).toBe(true);
      expect(calendar.querySelector(".menu-description")!.textContent).toBe("Serve una proprietà data nelle note.");
      const timeline = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Linea del tempo")!;
      expect(timeline.getAttribute("aria-disabled") === "true" || timeline.disabled).toBe(true);
      expect(timeline.querySelector(".menu-description")!.textContent).toBe("Serve una proprietà data nelle note.");
      pick("Tabella");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.add", expect.objectContaining({ name: "Tabella 2", type: "table" })));
      await settled(host);
    } finally { done(); }
  });

  // IMP-3809, IMP-3810: le pratiche di uno studio, con la scadenza in tutte,
  // la chiusura solo in una, il cliente diverso in ognuna e tre stati.
  const day = (d: number) => ({ kind: "date", value: { year: 2026, month: 11, day: d, time: null } });
  const PRATICHE = [
    { doc: "Pratiche/A.md", properties: [{ key: "scadenza", value: day(10) }, { key: "cliente", value: "Rossi" }, { key: "stato", value: "da fare" }] },
    { doc: "Pratiche/B.md", properties: [{ key: "scadenza", value: day(14) }, { key: "cliente", value: "Bianchi" }, { key: "stato", value: "in corso" }] },
    { doc: "Pratiche/C.md", properties: [{ key: "scadenza", value: day(17) }, { key: "cliente", value: "Verdi" }, { key: "stato", value: "da fare" }] },
    { doc: "Pratiche/D.md", properties: [{ key: "chiusa il", value: day(2) }, { key: "scadenza", value: day(19) }, { key: "cliente", value: "Neri" }, { key: "stato", value: "fatta" }] },
  ] as unknown as typeof NOTES;
  const readyRows = (host: HTMLElement, count: number) => vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(count));

  it("una bacheca nuova fa le corsie sulla prima proprietà di testo con pochi valori, mai su una data", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["scadenza", "cliente", "stato"] } }], {}, PRATICHE);
    try {
      await readyRows(host, 4);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Bacheca");
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Bacheca"));
      await settled(host);
      expect(sets(invokeCommand).slice(-1)[0]).toEqual(["base.view.set", { doc: "Opere.base", view: "Bacheca", key: "group", value: JSON.stringify({ key: "stato" }), base: "r3" }]);
    } finally { done(); }
  });

  it("la bacheca dice nella testa la proprietà delle corsie, e sceglierne un'altra scrive `group`", async () => {
    const { host, invokeCommand, views, done } = mount([{ name: "Bacheca", type: "kanban", keys: { group: { key: "stato" }, order: ["stato", "cliente", "scadenza"] } }], {}, PRATICHE);
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-column").length).toBe(3));
      const picker = host.querySelector<HTMLSelectElement>(".base-kanban-head .base-view-key-select")!;
      expect(host.querySelector(".base-kanban-head label")!.textContent).toBe("Corsie per");
      expect(picker.value).toBe("stato");
      // Le date non fanno corsie: la scadenza e la chiusura non ci sono.
      expect([...picker.options].map((each) => each.value)).toEqual(["stato", "cliente"]);
      picker.value = "cliente";
      picker.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", { doc: "Opere.base", view: "Bacheca", key: "group", value: JSON.stringify({ key: "cliente" }), base: "r1" }));
      expect(views[0]!.keys.group).toEqual({ key: "cliente" });
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-column").length).toBe(4));
    } finally { done(); }
  });

  it("le corsie aggiunte a mano restano se il file rifiuta la proprietà nuova, e se ne vanno quando la prende", async () => {
    const lanes = "base.kanban-lanes:Opere.base:Bacheca";
    const { host, invokeCommand, stored, done } = mount([{ name: "Bacheca", type: "kanban", keys: { group: { key: "stato" }, order: ["stato", "cliente"] } }], {}, PRATICHE);
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-column").length).toBe(3));
      const add = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Crea una colonna"]')!;
      add.value = "In attesa";
      add.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(stored.get(lanes)).toEqual(["In attesa"]));
      const choose = (key: string) => {
        const picker = host.querySelector<HTMLSelectElement>(".base-kanban-head .base-view-key-select")!;
        picker.value = key;
        picker.dispatchEvent(new Event("change"));
      };
      invokeCommand.mockImplementationOnce(async () => { throw { kind: "conflict", message: "Il file è cambiato." }; });
      choose("cliente");
      await vi.waitFor(() => expect(sets(invokeCommand)).toHaveLength(1));
      await settled(host);
      await vi.waitFor(() => expect(host.querySelector('.base-kanban-column[data-group="In attesa"]')).not.toBeNull());
      await vi.waitFor(() => expect(stored.get(lanes)).toEqual(["In attesa"]));
      choose("cliente");
      await vi.waitFor(() => expect(sets(invokeCommand)).toHaveLength(2));
      await vi.waitFor(() => expect(stored.get(lanes)).toEqual([]));
      await vi.waitFor(() => expect(host.querySelector('.base-kanban-column[data-group="In attesa"]')).toBeNull());
    } finally { done(); }
  });

  it("le corsie aggiunte a mano seguono il file anche se la Base si chiude prima della risposta", async () => {
    const lanes = "base.kanban-lanes:Opere.base:Bacheca";
    for (const refused of [true, false]) {
      const { host, invokeCommand, stored, done } = mount([{ name: "Bacheca", type: "kanban", keys: { group: { key: "stato" }, order: ["stato", "cliente"] } }], {}, PRATICHE);
      try {
        stored.set(lanes, ["In attesa"]);
        await vi.waitFor(() => expect(host.querySelector(".base-kanban-head .base-view-key-select")).not.toBeNull());
        let answer: () => void = () => {};
        invokeCommand.mockImplementationOnce(() => new Promise((resolve, reject) => {
          answer = () => refused ? reject({ kind: "conflict", message: "Il file è cambiato." }) : resolve({ effect: { kind: "custom", ns: "fub.base", payload: { revision: "r2" } }, undo: { label: "Rimetti" } } as never);
        }));
        const picker = host.querySelector<HTMLSelectElement>(".base-kanban-head .base-view-key-select")!;
        picker.value = "cliente";
        picker.dispatchEvent(new Event("change"));
        await vi.waitFor(() => expect(sets(invokeCommand)).toHaveLength(1));
        done();
        answer();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(stored.get(lanes)).toEqual(refused ? ["In attesa"] : []);
      } finally { done(); }
    }
  });

  it("una bacheca senza corsie nel file lo dice e offre la scelta", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Bacheca", type: "kanban", keys: {} }], {}, PRATICHE);
    try {
      await vi.waitFor(() => expect(host.querySelector(".base-kanban-empty")).not.toBeNull());
      expect(host.querySelector(".base-error")).toBeNull();
      const picker = host.querySelector<HTMLSelectElement>(".base-kanban-head .base-view-key-select")!;
      expect(picker.value).toBe("");
      picker.value = "stato";
      picker.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "group", value: JSON.stringify({ key: "stato" }) })));
    } finally { done(); }
  });

  it("un calendario nuovo prende la data che più note hanno, e la testa la cambia scrivendo `date`", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["cliente"] } }], {}, PRATICHE);
    try {
      await readyRows(host, 4);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Calendario");
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Calendario"));
      await settled(host);
      // «chiusa il» viene prima nella nota D ma c'è in una sola: vince la scadenza.
      expect(sets(invokeCommand).slice(-1)[0]).toEqual(["base.view.set", { doc: "Opere.base", view: "Calendario", key: "date", value: JSON.stringify("scadenza"), base: "r3" }]);
      await vi.waitFor(() => expect(host.querySelector<HTMLSelectElement>(".base-cal-head .base-view-key-select")?.value).toBe("scadenza"));
      const picker = host.querySelector<HTMLSelectElement>(".base-cal-head .base-view-key-select")!;
      expect(host.querySelector(".base-cal-head label")!.textContent).toBe("Data");
      expect([...picker.options].map((each) => each.value)).toEqual(["scadenza", "chiusa il"]);
      picker.value = "chiusa il";
      picker.dispatchEvent(new Event("change"));
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenLastCalledWith("base.view.set", { doc: "Opere.base", view: "Calendario", key: "date", value: JSON.stringify("chiusa il"), base: "r4" }));
    } finally { done(); }
  });

  it("in una Base dentro una nota la testa della bacheca mostra le corsie ma non le cambia", async () => {
    const { host, done } = mount([{ name: "Bacheca", type: "kanban", keys: { group: { key: "stato" } } }], { sourceInNote: true }, PRATICHE);
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban-column").length).toBe(3));
      const picker = host.querySelector<HTMLSelectElement>(".base-kanban-head .base-view-key-select")!;
      expect(picker.value).toBe("stato");
      expect(picker.disabled).toBe(true);
    } finally { done(); }
  });

  it("in una Base dentro una nota «+» è spento col perché", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }], { sourceInNote: true });
    try {
      await ready(host);
      const plus = host.querySelector<HTMLButtonElement>(".base-tool-new-view")!;
      expect(plus.disabled).toBe(true);
      expect(plus.title).toContain("blocco dentro la nota");
    } finally { done(); }
  });

  it("una vista tolta da un'altra finestra mentre è aperta lascia il posto alla prima", async () => {
    const { host, surface, views, changeElsewhere, done } = mount([{ name: "Tabella", type: "table", keys: {} }, { name: "Schede", type: "cards", keys: {} }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Schede"));
      changeElsewhere(() => views.splice(1, 1));
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Tabella"));
      expect(host.querySelector(".base-error")).toBeNull();
      void surface;
    } finally { done(); }
  });
});

describe("venti viste", () => {
  it("le linguette che non stanno restano figure, poi le ultime vanno in «Altre N viste»; la scelta resta in barra", async () => {
    // happy-dom non misura: la barra dice di essere stretta finché le
    // linguette mostrano il nome, e da figure ne entrano sei (cinque viste e
    // «Altre N viste»).
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get(this: HTMLElement) {
      if (!this.classList.contains("base-tabs")) return 0;
      if (!this.classList.contains("compact")) return 2000;
      return [...this.querySelectorAll<HTMLElement>(".base-tab")].filter((tab) => !tab.hidden).length > 6 ? 2000 : 0;
    } });
    const views = Array.from({ length: 20 }, (_, index) => ({ name: `Vista ${index + 1}`, type: index % 2 ? "cards" : "table", keys: {} }));
    const { host, done } = mount(views);
    try {
      await ready(host);
      const tabs = host.querySelector(".base-tabs")!;
      expect(tabs.querySelectorAll(".base-tab[data-view]")).toHaveLength(20);
      await vi.waitFor(() => expect(tabs.classList.contains("compact")).toBe(true));
      for (const tab of tabs.querySelectorAll<HTMLElement>(".base-tab[data-view]")) expect(tab.title).toMatch(/^Vista \d+$/);
      const shown = () => [...tabs.querySelectorAll<HTMLElement>(".base-tab[data-view]")].filter((tab) => !tab.hidden).map((tab) => tab.dataset.view);
      expect(shown()).toEqual(["Vista 1", "Vista 2", "Vista 3", "Vista 4", "Vista 5"]);
      const more = tabs.querySelector<HTMLButtonElement>(".base-tab-more")!;
      expect(tabs.lastElementChild).toBe(more);
      expect(more.hidden).toBe(false);
      expect(more.getAttribute("aria-label")).toBe("Altre 15 viste");
      more.click();
      expect([...document.querySelectorAll("#context-menu .menu-label")].map((each) => each.textContent)).toEqual(Array.from({ length: 15 }, (_, index) => `Vista ${index + 6}`));
      pick("Vista 12");
      await vi.waitFor(() => expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Vista 12"));
      // La vista scelta resta nella barra, anche se viene dopo le altre.
      await vi.waitFor(() => expect(shown()).toContain("Vista 12"));
      expect(shown()).toHaveLength(5);
      expect(host.querySelector(".base-tool-new-view")).not.toBeNull();
    } finally {
      done();
      if (width) Object.defineProperty(HTMLElement.prototype, "scrollWidth", width);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
  });
});

describe("i menu della barra", () => {
  const VISTE = [{ name: "Tabella", type: "table", keys: {} }, { name: "Schede", type: "cards", keys: {} }];
  for (const [nome, pulsante] of [["Altro", ".base-tool-more"], ["Nuova da modello", ".base-new-template"]] as const) {
    it(`«${nome}» si dice aperto, e si chiude quando la vista cambia`, async () => {
      const { host, done } = mount(VISTE);
      try {
        await ready(host);
        const button = host.querySelector<HTMLButtonElement>(pulsante)!;
        button.click();
        await vi.waitFor(() => expect(document.querySelector("#context-menu .menu-label")).not.toBeNull());
        expect(button.getAttribute("aria-expanded")).toBe("true");
        host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
        await vi.waitFor(() => expect(button.getAttribute("aria-expanded")).toBe("false"));
        expect(document.querySelector("#context-menu .menu-label")).toBeNull();
      } finally { done(); }
    });
  }

  it("il secondo clic chiude il menu, e un altro pulsante apre il suo, che poi si chiude con la vista", async () => {
    const { host, done } = mount(VISTE);
    try {
      await ready(host);
      const altro = host.querySelector<HTMLButtonElement>(".base-tool-more")!;
      const colonna = host.querySelector<HTMLButtonElement>("th .base-head")!;
      const voce = () => document.querySelector("#context-menu .menu-label");
      for (const pulsante of [altro, colonna]) {
        pulsante.click();
        expect(voce()).not.toBeNull();
        pulsante.click();
        expect(voce()).toBeNull();
        expect(pulsante.getAttribute("aria-expanded")).toBe("false");
      }
      const nuova = host.querySelector<HTMLButtonElement>(".base-tool-new-view")!;
      altro.click();
      nuova.click();
      expect(nuova.getAttribute("aria-expanded")).toBe("true");
      expect(altro.getAttribute("aria-expanded")).toBe("false");
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
      expect(voce()).toBeNull();
    } finally { done(); }
  });

  for (const [quando, cambia] of [
    ["la vista è cambiata", ({ host }: ReturnType<typeof mount>) => host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click()],
    ["la Base è in sola lettura", ({ surface }: ReturnType<typeof mount>) => surface.setReadOnly!(true)],
    ["un altro menu è aperto", ({ host }: ReturnType<typeof mount>) => host.querySelector<HTMLButtonElement>(".base-tool-more")!.click()],
  ] as const) {
    it(`i modelli arrivati quando ${quando} non aprono il loro menu`, async () => {
      const base = mount(VISTE);
      try {
        await ready(base.host);
        const modelli = base.host.querySelector<HTMLButtonElement>(".base-new-template")!;
        modelli.click();
        cambia(base);
        await new Promise((resolve) => setTimeout(resolve, 30));
        expect(modelli.getAttribute("aria-expanded")).not.toBe("true");
      } finally { base.done(); }
    });
  }

  it("con una sola vista larga «Altre N viste» non c'è: non avrebbe niente da elencare", async () => {
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get(this: HTMLElement) {
      return this.classList.contains("base-tabs") ? 2000 : 0;
    } });
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      await vi.waitFor(() => expect(host.querySelector(".base-bar")!.classList.contains("stacked")).toBe(true));
      expect(host.querySelector<HTMLElement>(".base-tab-more")!.hidden).toBe(true);
    } finally {
      done();
      if (width) Object.defineProperty(HTMLElement.prototype, "scrollWidth", width);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
  });
});

describe("la barra al telefono (#470)", () => {
  it("se nemmeno la vista scelta sta accanto agli strumenti, la barra va su due file e le linguette restano", async () => {
    // happy-dom non misura: in una fila le linguette non stanno mai (al
    // telefono ogni strumento è largo un dito), sulla fila tutta loro sì.
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get(this: HTMLElement) {
      if (!this.classList.contains("base-tabs")) return 0;
      return this.closest(".base-bar")?.classList.contains("stacked") ? 0 : 2000;
    } });
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }, { name: "Schede", type: "cards", keys: {} }]);
    try {
      await ready(host);
      const bar = host.querySelector(".base-bar")!;
      await vi.waitFor(() => expect(bar.classList.contains("stacked")).toBe(true));
      const tabs = bar.querySelector(".base-tabs")!;
      // Sulla fila loro le linguette stanno tutte, col nome com'è.
      expect(tabs.classList.contains("compact")).toBe(false);
      expect([...tabs.querySelectorAll<HTMLElement>(".base-tab[data-view]")].filter((tab) => !tab.hidden).map((tab) => tab.dataset.view)).toEqual(["Tabella", "Schede"]);
      expect(tabs.querySelector<HTMLElement>(".base-tab-more")!.hidden).toBe(true);
    } finally {
      done();
      if (width) Object.defineProperty(HTMLElement.prototype, "scrollWidth", width);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
    }
  });

  it("dove le linguette stanno nella fila, la barra resta una", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      expect(host.querySelector(".base-bar")!.classList.contains("stacked")).toBe(false);
    } finally { done(); }
  });
});

describe("i casi della revisione", () => {
  // Il comando `base.view.set` di una chiave che il core rifiuta.
  const refusing = (invokeCommand: ReturnType<typeof mount>["invokeCommand"], refuse: (args: Record<string, unknown>) => boolean) => {
    const real = invokeCommand.getMockImplementation()!;
    invokeCommand.mockImplementation(async (command: string, args: Record<string, unknown> = {}) => {
      if (command === "base.view.set" && refuse(args)) throw new Error("chiave rifiutata");
      return real(command, args);
    });
  };

  it("«+» copia com'è un filtro che la Base non sa ridire", async () => {
    const filter = { condition: { property: "stato", op: "is", value: ["Arrivata", "In prestito"] } };
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { filters: filter } }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Schede");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ view: "Schede", key: "filters", value: JSON.stringify(filter) })));
      await settled(host);
    } finally { done(); }
  });

  it("un passo di «+» rifiutato: la vista resta aperta com'era, il motivo resta e l'avviso lo dice con «Annulla»", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["valore", "stato"] } }]);
    refusing(invokeCommand, (args) => args.key === "order");
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Schede");
      await vi.waitFor(() => expect(notified[notified.length - 1]?.tone).toBe("guasto"));
      await settled(host);
      const last = notified[notified.length - 1]!;
      expect(last.message).toBe("Vista «Schede» aggiunta, ma non con tutto: il motivo è sotto la barra.");
      expect(last.action?.label).toBe("Annulla");
      expect(host.querySelector('.base-tab[aria-pressed="true"]')?.getAttribute("data-view")).toBe("Tabella");
      expect(host.querySelector(".base-status")!.textContent).toContain("chiave rifiutata");
    } finally { done(); }
  });

  it("una rinomina che non arriva a una vista lo dice, con la vista e il motivo", async () => {
    const { host, invokeCommand, done } = mount([
      { name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } },
      { name: "Schede", type: "cards", keys: { order: ["stato"] } },
    ]);
    refusing(invokeCommand, (args) => args.view === "Schede");
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Rinomina la proprietà…");
      const field = document.querySelector<HTMLInputElement>(".base-rename-field")!;
      field.value = "fase";
      field.dispatchEvent(new Event("input"));
      document.querySelector<HTMLFormElement>(".base-rename")!.requestSubmit();
      await vi.waitFor(() => expect(notified[notified.length - 1]?.tone).toBe("guasto"));
      await settled(host);
      expect(notified[notified.length - 1]!.message).toBe("«stato» ora si chiama «fase» nelle note, ma non in tutte le viste");
      await vi.waitFor(() => expect(host.querySelector(".base-status")!.textContent).toBe("Queste viste hanno ancora il nome vecchio: Schede. Niente è stato scritto nel file .base: chiave rifiutata"));
    } finally { done(); }
  });

  it("cambiare vista chiude il menu di «+»", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }, { name: "Schede", type: "cards", keys: {} }]);
    try {
      await ready(host);
      const plus = host.querySelector<HTMLButtonElement>(".base-tool-new-view")!;
      plus.click();
      expect(plus.getAttribute("aria-expanded")).toBe("true");
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
      expect(plus.getAttribute("aria-expanded")).toBe("false");
    } finally { done(); }
  });

  it("tornati alla vista, il menu della colonna si riapre", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }, { name: "Schede", type: "cards", keys: {} }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
      await vi.waitFor(() => expect(host.querySelector(".base-cards, .base-list")).not.toBeNull());
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Tabella"]')!.click();
      await ready(host);
      await settled(host);
      const head = host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!;
      head.click();
      expect(head.getAttribute("aria-expanded"), String(head.isConnected)).toBe("true");
      expect([...document.querySelectorAll("#context-menu .menu-label")].map((each) => each.textContent)).toContain("Nascondi");
    } finally { done(); }
  });

  it("cambiare vista chiude il menu della colonna, e una voce rimasta non scrive", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }, { name: "Schede", type: "cards", keys: {} }]);
    try {
      await ready(host);
      await settled(host);
      const head = host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!;
      head.click();
      expect(head.getAttribute("aria-expanded")).toBe("true");
      const hide = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Nascondi")!;
      host.querySelector<HTMLButtonElement>('.base-tab[data-view="Schede"]')!.click();
      expect(head.getAttribute("aria-expanded")).toBe("false");
      hide.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(invokeCommand.mock.calls.filter(([command]) => command === "base.view.set")).toEqual([]);
    } finally { done(); }
  });

  it("«+» è spento mentre un gesto scrive il file", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    const real = invokeCommand.getMockImplementation()!;
    const gate = { release: () => {} };
    invokeCommand.mockImplementation(async (command: string, args: Record<string, unknown> = {}) => {
      if (command === "base.view.set") await new Promise<void>((resolve) => { gate.release = resolve; });
      return real(command, args);
    });
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="valore"] .base-head')!.click();
      pick("Ordina crescente");
      const plus = host.querySelector<HTMLButtonElement>(".base-tool-new-view")!;
      await vi.waitFor(() => expect(plus.disabled).toBe(true));
      expect(plus.title).toBe("Il file si sta scrivendo: un momento.");
      gate.release();
      await settled(host);
      await vi.waitFor(() => expect(plus.disabled).toBe(false));
    } finally { done(); }
  });

  it("togliere un gruppo scelto solo in questa finestra toglie la scelta e non scrive il file", async () => {
    const { host, invokeCommand, stored, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    stored.set("base.group:Opere.base:Tabella", "stato");
    try {
      await ready(host);
      await vi.waitFor(() => expect(host.querySelectorAll("tr.base-group-row").length).toBe(2));
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Raggruppa");
      await vi.waitFor(() => expect(host.querySelectorAll("tr.base-group-row").length).toBe(0));
      expect(stored.has("base.group:Opere.base:Tabella")).toBe(false);
      expect(invokeCommand.mock.calls.filter(([command]) => command === "base.view.set")).toEqual([]);
    } finally { done(); }
  });

  it("un gruppo che il file rifiuta lascia la scelta di questa finestra", async () => {
    const { host, invokeCommand, stored, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    stored.set("base.group:Opere.base:Tabella", "valore");
    refusing(invokeCommand, (args) => args.key === "group");
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Raggruppa");
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("base.view.set", expect.objectContaining({ key: "group" })));
      await settled(host);
      await vi.waitFor(() => expect(stored.get("base.group:Opere.base:Tabella")).toBe("valore"));
    } finally { done(); }
  });

  it("con la ricerca il piede dice «1 di 2 note» e i riepiloghi restano su tutte, attenuati", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"], summaries: [{ key: "valore", aggregate: "sum" }] } }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-search")!.click();
      const search = host.querySelector<HTMLInputElement>(".base-search")!;
      search.value = "Nebbia";
      search.dispatchEvent(new Event("input"));
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(1));
      const foot = host.querySelector(".base-table tfoot")!;
      expect(foot.querySelector(".base-foot-count")!.textContent).toBe("1 di 2 note");
      const summary = foot.querySelector('td[data-column="valore"] .base-foot-summary')!;
      expect(summary.classList.contains("base-foot-dimmed")).toBe(true);
      expect(summary.querySelector(".base-foot-value")!.textContent).toBe("2.000,5");
      expect(summary.querySelector<HTMLElement>(".base-foot-value")!.title).toBe("su tutte le 2 note della vista");
      expect(summary.querySelector(".sr-only")!.textContent).toContain("su tutte le 2 note della vista");
    } finally { done(); }
  });
});

describe("la tabella come nel prototipo", () => {
  it("la prima colonna è il titolo della nota (anche per `file.name`), in grassetto, col percorso nel suggerimento", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["file.name", "stato", "valore"] } }]);
    try {
      await ready(host);
      expect([...host.querySelectorAll(".base-table thead th")].map((th) => th.getAttribute("data-column"))).toEqual(["\u0000file", "stato", "valore"]);
      const title = host.querySelector<HTMLButtonElement>('tr[data-doc="Opere/Nebbia.md"] td[data-cell="0"] .base-title')!;
      expect(title.textContent).toBe("Nebbia");
      expect(title.title).toBe("Opere/Nebbia.md");
    } finally { done(); }
  });

  it("l'intestazione ha la figura della specie dei valori, e i numeri si leggono nel formato della lingua", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    try {
      await ready(host);
      expect(host.querySelector<HTMLElement>('th[data-column="valore"] .base-head')!.dataset.shape).toBe("number");
      expect(host.querySelector<HTMLElement>('th[data-column="stato"] .base-head')!.dataset.shape).toBe("text");
      const field = host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] .base-cell[data-column="valore"] input')!;
      expect(field.value).toBe("1.200");
      // Col fuoco il campo torna al valore com'è, quello che si scrive.
      field.dispatchEvent(new Event("focus"));
      expect(field.value).toBe("1200");
      field.dispatchEvent(new Event("blur"));
      expect(field.value).toBe("1.200");
    } finally { done(); }
  });

  it("«Nuova nota» in fondo alle righe crea una nota come «Nuova», e non c'è in sola lettura", async () => {
    const { host, surface, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    try {
      await ready(host);
      const add = host.querySelector<HTMLButtonElement>(".base-table tbody .base-add-row-button")!;
      expect(add.textContent).toBe("Nuova nota");
      expect(host.querySelector(".base-table tbody")!.lastElementChild!.classList.contains("base-add-row")).toBe(true);
      add.click();
      // La Base sta nella radice: la nota nasce lì, non nella cartella delle
      // note nuove del vault.
      await vi.waitFor(() => expect(invokeCommand).toHaveBeenCalledWith("note.create", { folder: "" }));
      surface.setReadOnly!(true);
      await vi.waitFor(() => expect(host.querySelector(".base-add-row")).toBeNull());
    } finally { done(); }
  });

  // IMP-511: un filtro su una data con valori che non sono date mostrava meno
  // righe senza dire perché.
  it("la riga di stato dice quante note hanno un valore che non è una data", async () => {
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato"], not_dates: { Scadenza: 3, stato: 1 } } }]);
    try {
      await ready(host);
      const status = host.querySelector(".base-status")!.textContent!;
      expect(status).toContain("3 note hanno in «Scadenza» un valore che non è una data");
      expect(status).toContain("una nota ha in «stato» un valore che non è una data");
    } finally { done(); }
  });

  // IMP-717: «Nuova» creava «Senza titolo.md» nella radice del vault.
  it("«Nuova» crea la nota nella cartella della Base, o in quella che il filtro chiede", async () => {
    const inFolder = mount([{ name: "Tabella", type: "table", keys: { order: ["stato"] } }], {}, NOTES, "Pagina iniziale/Funzionalità.base");
    try {
      await ready(inFolder.host);
      inFolder.host.querySelector<HTMLButtonElement>(".base-table tbody .base-add-row-button")!.click();
      await vi.waitFor(() => expect(inFolder.invokeCommand).toHaveBeenCalledWith("note.create", { folder: "Pagina iniziale" }));
    } finally { inFolder.done(); }
    const filtered = mount([{ name: "Tabella", type: "table", keys: { order: ["stato"], create_folder: "Opere" } }]);
    try {
      await ready(filtered.host);
      filtered.host.querySelector<HTMLButtonElement>(".base-table tbody .base-add-row-button")!.click();
      await vi.waitFor(() => expect(filtered.invokeCommand).toHaveBeenCalledWith("note.create", { folder: "Opere" }));
    } finally { filtered.done(); }
  });
});

// Un gesto di più passi o un comando sulle note, chiesto e poi lasciato a
// metà dalla Base chiusa: quello che è stato scritto e quello che no si dice
// con un avviso, mai in silenzio (#484).
describe("un gesto a Base chiusa lo dice (#484)", () => {
  // Il comando `command` aspetta finché la prova non lo lascia rispondere;
  // `fail` lo fa rifiutare.
  const hold = (invokeCommand: ReturnType<typeof mount>["invokeCommand"], command: string, fail?: unknown) => {
    const answer = invokeCommand.getMockImplementation()!;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let announce: () => void = () => {};
    const reached = new Promise<void>((resolve) => { announce = resolve; });
    invokeCommand.mockImplementation(async (name: string, args: Record<string, unknown> = {}) => {
      if (name === command) {
        announce();
        await held;
        if (fail !== undefined) throw fail;
      }
      return answer(name, args);
    });
    return { reached, release };
  };
  const failures = () => notified.filter((each) => each.tone === "guasto").map((each) => each.message);
  const rename = (from: string, to: string): void => {
    document.querySelector<HTMLButtonElement>(`th[data-column="${from}"] .base-head`)!.click();
    pick("Rinomina la proprietà…");
    const field = document.querySelector<HTMLInputElement>(".base-rename-field")!;
    field.value = to;
    field.dispatchEvent(new Event("input"));
    document.querySelector<HTMLFormElement>(".base-rename")!.requestSubmit();
  };

  it("la proprietà rinominata nelle note mentre la Base si chiude dice che le viste hanno il nome vecchio", async () => {
    const { host, invokeCommand, views, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"], sort: [{ key: "stato", descending: false }] } }]);
    const { reached, release } = hold(invokeCommand, "property.key.rename");
    try {
      await ready(host);
      rename("stato", "fase");
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(failures()).toEqual(["«stato» ora si chiama «fase» nelle note, ma non in tutte le viste. Queste viste hanno ancora il nome vecchio: Tabella. Niente è stato scritto nel file .base: la Base si è chiusa prima."]));
      expect(invokeCommand).toHaveBeenCalledWith("property.key.rename", { old_key: "stato", new_key: "fase" });
      expect(views[0]!.keys.sort).toEqual([{ key: "stato", descending: false }]);
    } finally { done(); }
  });

  it("la proprietà che non si rinomina a Base chiusa lo dice con un avviso", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    const { reached, release } = hold(invokeCommand, "property.key.rename", new Error("la chiave «fase» c'è già"));
    try {
      await ready(host);
      rename("stato", "fase");
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(failures()).toEqual(["La proprietà non è stata rinominata: la chiave «fase» c'è già"]));
    } finally { done(); }
  });

  it("la vista aggiunta mentre la Base si chiude lo dice, e il gesto non resta appeso", async () => {
    const { host, invokeCommand, views, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["valore", "stato"] } }]);
    const { reached, release } = hold(invokeCommand, "base.view.add");
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Bacheca");
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(failures()).toEqual(["Vista «Bacheca» aggiunta, ma non con tutto: la Base si è chiusa prima che finisse."]));
      expect(views.map((view) => view.name)).toEqual(["Tabella", "Bacheca"]);
      // Senza «Annulla»: la barra che toglierebbe la vista non c'è più.
      expect(notified.find((each) => each.tone === "guasto")!.action).toBeUndefined();
    } finally { done(); }
  });

  it("«Annulla» della vista nuova premuto a Base chiusa lo dice con un avviso", async () => {
    const { host, invokeCommand, views, done } = mount([{ name: "Tabella", type: "table", keys: {} }]);
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-tool-new-view")!.click();
      pick("Tabella");
      await vi.waitFor(() => expect(notified.map((each) => each.message)).toEqual(["Vista aggiunta"]));
      await settled(host);
      done();
      notified[0]!.action!.run();
      expect(failures()).toEqual(["Niente è stato scritto nel file .base: la Base si è chiusa prima."]);
      expect(invokeCommand).not.toHaveBeenCalledWith("base.view.remove", expect.anything());
      expect(views.map((view) => view.name)).toEqual(["Tabella", "Tabella 2"]);
    } finally { done(); }
  });

  it("il tipo che non cambia a Base chiusa lo dice con un avviso", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    const { reached, release } = hold(invokeCommand, "property.type.set", new Error("il registro dei tipi non si legge"));
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>('th[data-column="valore"] .base-head')!.click();
      pick("Tipo");
      const text = await vi.waitFor(() => {
        const found = [...document.querySelectorAll<HTMLButtonElement>(".context-submenu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Testo");
        expect(found).toBeDefined();
        return found!;
      });
      text.click();
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(failures()).toEqual(["Il tipo non è cambiato: il registro dei tipi non si legge"]));
    } finally { done(); }
  });

  it("la nota che non si crea a Base chiusa lo dice con un avviso", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    const { reached, release } = hold(invokeCommand, "note.create", new Error("la cartella non si scrive"));
    try {
      await ready(host);
      host.querySelector<HTMLButtonElement>(".base-table tbody .base-add-row-button")!.click();
      await reached;
      done();
      release();
      await vi.waitFor(() => expect(failures()).toEqual(["la cartella non si scrive"]));
    } finally { done(); }
  });
});

describe("una colonna container.* è di sola lettura", () => {
  it("la sua cella non si apre in modifica, come quella di `file.*`", async () => {
    // La cartella del file che ospita la Base non è una proprietà della nota:
    // una cella che la scrivesse farebbe una riga `container.folder:` nel
    // frontmatter (IMP-123, la stessa classe). La cella è testo.
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "container.folder"] } }]);
    try {
      await ready(host);
      expect(host.querySelector('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"] input')).not.toBeNull();
      expect(host.querySelector('tr[data-doc="Opere/Nebbia.md"] td[data-cell="2"] input')).toBeNull();
    } finally { done(); }
  });
});

describe("un testo a metà nella Base e la chiusura di Fub", () => {
  const board = async () => {
    const made = mount([{ name: "Bacheca", type: "kanban", keys: { group: { key: "stato" }, order: ["stato"] } }]);
    await vi.waitFor(() => expect(made.host.querySelectorAll(".base-kanban-column").length).toBe(2));
    return made;
  };
  const rename = (host: HTMLElement): HTMLInputElement => {
    [...host.querySelectorAll<HTMLButtonElement>('.base-kanban-column[data-group="Arrivata"] button')].find((each) => each.textContent === "Rinomina la colonna")!.click();
    return host.querySelector<HTMLInputElement>('.base-kanban-column[data-group="Arrivata"] input')!;
  };

  it("la corsia nuova si ferma col testo e il fuoco; Esc la lascia, Invio la fa", async () => {
    const { host, done } = await board();
    try {
      const field = (): HTMLInputElement => host.querySelector<HTMLInputElement>('input[aria-label="Crea una colonna"]')!;
      expect(fieldsHold()).toBe(false);
      typeIn(field(), "Persa");
      expect(await commitFields()).toEqual([{ doc: "Crea una colonna", reason: expect.stringContaining("non è ancora confermato") }]);
      expect(document.activeElement).toBe(field());
      expect(field().value).toBe("Persa");
      field().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(fieldsHold()).toBe(false);
      typeIn(field(), "Persa");
      field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      expect(host.querySelector('.base-kanban-column[data-group="Persa"]')).not.toBeNull();
      expect(fieldsHold()).toBe(false);
    } finally { done(); }
  });

  it("la rinomina di una corsia si scrive e si aspetta; una che non va si dice", async () => {
    const { host, invokeCommand, done } = await board();
    try {
      const field = rename(host);
      expect(fieldsHold()).toBe(false);
      typeIn(field, "In prestito");
      expect(await commitFields()).toEqual([{ doc: "Opere.base", reason: expect.stringContaining("Serve un nome di colonna nuovo") }]);
      expect(document.activeElement).toBe(field);
      typeIn(field, "Tornata");
      let release = (): void => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const real = invokeCommand.getMockImplementation()!;
      invokeCommand.mockImplementation(async (command, args) => { await gate; return real(command, args); });
      const written = commitFields();
      expect(fieldsHold()).toBe(true);
      release();
      expect(await written).toEqual([]);
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Opere/Nebbia.md", key: "stato", value: JSON.stringify("Tornata") }));
      expect(fieldsHold()).toBe(false);
    } finally { done(); }
  });

  it("il filtro e la rinomina di una proprietà si fermano; aperti e immutati no", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"] } }]);
    try {
      await ready(host);
      await settled(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      expect(fieldsHold()).toBe(false);
      const pop = document.querySelector<HTMLElement>(".base-filter-popover")!;
      [...pop.querySelectorAll("button")].find((each) => each.textContent === "Aggiungi una condizione")!.click();
      const value = pop.querySelector<HTMLInputElement>(".base-filter-value")!;
      typeIn(value, "Arr");
      expect(await commitFields()).toHaveLength(1);
      expect(document.activeElement).toBe(value);
      expect(value.value).toBe("Arr");
      value.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(fieldsHold()).toBe(false);

      host.querySelector<HTMLButtonElement>('th[data-column="stato"] .base-head')!.click();
      pick("Rinomina la proprietà…");
      const field = document.querySelector<HTMLInputElement>(".base-rename-field")!;
      expect(fieldsHold()).toBe(false);
      typeIn(field, "fase");
      expect(await commitFields()).toHaveLength(1);
      expect(document.activeElement).toBe(field);
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(fieldsHold()).toBe(false);
      expect(invokeCommand).not.toHaveBeenCalled();
    } finally { done(); }
  });

  it("un host che tace sulla rinomina: la seconda chiusura esce, e lo dice la prima", async () => {
    const { host, invokeCommand, done } = await board();
    try {
      typeIn(rename(host), "Tornata");
      invokeCommand.mockImplementation(() => new Promise(() => {}));
      expect(await commitFields(20, new Set(), new Closing())).toEqual([{ doc: "Opere.base", reason: expect.stringContaining("Chiudendo di nuovo si esce lo stesso") }]);
      const closing = new Closing();
      expect(await commitFields(20, new Set(), closing)).toEqual([]);
      expect(fieldsHold(closing)).toBe(false);
      expect(fieldsHold()).toBe(true);
    } finally { done(); }
  });

  it("un ridisegno tiene il testo e il fuoco della corsia nuova, anche chiudendo con una rinomina aperta", async () => {
    const { host, done } = await board();
    try {
      const field = (): HTMLInputElement => host.querySelector<HTMLInputElement>('input[aria-label="Crea una colonna"]')!;
      const first = field();
      typeIn(first, "Persa");
      const renaming = rename(host);
      renaming.value = "Tornata";
      expect(await commitFields()).toEqual([{ doc: "Crea una colonna", reason: expect.stringContaining("non è ancora confermato") }]);
      await vi.waitFor(() => expect(host.querySelector('.base-kanban-column[data-group="Tornata"]')).not.toBeNull());
      expect(field()).not.toBe(first);
      expect(field().value).toBe("Persa");
      expect(document.activeElement).toBe(field());
      expect(fieldsHold()).toBe(true);
      field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      expect(host.querySelector('.base-kanban-column[data-group="Persa"]')).not.toBeNull();
      expect(field().value).toBe("");
    } finally { done(); }
  });

  it("un filtro rimesso com'era non ferma; uno che non si legge sì", async () => {
    const filter = { condition: { property: "stato", op: "is", value: "Arrivata" } };
    const { host, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "valore"], filters: filter } }]);
    try {
      await ready(host);
      await settled(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const value = document.querySelector<HTMLInputElement>(".base-filter-value")!;
      typeIn(value, "Persa");
      expect(fieldsHold()).toBe(true);
      typeIn(value, "Arrivata");
      expect(fieldsHold()).toBe(false);
      const search = document.querySelector<HTMLInputElement>(".base-filter-search")!;
      typeIn(search, "[stato:");
      expect(document.querySelector<HTMLElement>(".base-filter-popover")!.textContent).not.toBe("");
      expect(fieldsHold()).toBe(true);
    } finally { done(); }
  });
});

describe("la barra e ciò che il file ha già scritto", () => {
  it("«Ordina» ha una voce anche per la colonna di una formula", async () => {
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "formula.doppio"] } }]);
    try {
      await ready(host);
      await settled(host);
      host.querySelector<HTMLButtonElement>(".base-tool-sort")!.click();
      const labels = [...document.querySelectorAll("#context-menu .menu-label")].map((each) => each.textContent);
      expect(labels.filter((each) => each === "formula.doppio")).toHaveLength(1);
      pick("formula.doppio");
      await vi.waitFor(() => expect(document.querySelector(".context-submenu button")).not.toBeNull());
      [...document.querySelectorAll<HTMLButtonElement>(".context-submenu button")].find((each) => each.querySelector(".menu-label")?.textContent === "Decrescente")!.click();
      await vi.waitFor(() => expect(sets(invokeCommand)).toEqual([["base.view.set", expect.objectContaining({ key: "sort", value: JSON.stringify([{ key: "formula.doppio", descending: true }]) })]]));
    } finally { done(); }
  });

  it("una condizione con data e orario resta com'è scritta e non ferma le altre", async () => {
    const date = (day: number) => ({ kind: "date", value: { year: 2026, month: 8, day, time: null } });
    const instant = { condition: { property: "prop.consegna", op: "greater_than", value: "2026-08-10T10:30" } };
    const stato = (value: string) => ({ condition: { property: "stato", op: "is", value } });
    const seed = NOTES.map((note, at) => ({ ...note, properties: [...note.properties, { key: "consegna", value: date(at + 11) }] })) as unknown as typeof NOTES;
    const { host, invokeCommand, done } = mount([{ name: "Tabella", type: "table", keys: { order: ["stato", "consegna"], filters: { and: [instant, stato("Arrivata")] } } }], {}, seed);
    try {
      await ready(host);
      await settled(host);
      host.querySelector<HTMLButtonElement>(".base-tool-filter")!.click();
      const pop = document.querySelector<HTMLElement>(".base-filter-popover")!;
      const [when, state] = [...pop.querySelectorAll<HTMLInputElement>(".base-filter-value")] as [HTMLInputElement, HTMLInputElement];
      const apply = [...pop.querySelectorAll("button")].find((each) => each.textContent === "Applica")!;
      expect(when.value).toBe("2026-08-10T10:30");
      expect(pop.querySelector(".base-pop-note")!.textContent).toBe("");
      // Un valore nuovo che non è una data ferma ancora.
      typeIn(when, "domani");
      expect(apply.disabled).toBe(true);
      typeIn(when, "2026-08-10T10:30");
      typeIn(state, "Tornata");
      expect(apply.disabled).toBe(false);
      apply.click();
      await vi.waitFor(() => expect(sets(invokeCommand)).toHaveLength(1));
      expect(JSON.parse((sets(invokeCommand)[0]![1] as { value: string }).value)).toEqual({ and: [instant, stato("Tornata")] });
    } finally { done(); }
  });

  it("una vista che non c'è, o una Base senza viste, si dice con una frase", async () => {
    for (const [views, options, said] of [
      [[{ name: "Tabella", type: "table", keys: {} }], { view: "Vecchia", persistSelection: false }, "In questa Base non c'è la vista «Vecchia»."],
      [[], {}, "Questa Base non ha ancora viste."],
    ] as [View[], BaseSurfaceOptions, string][]) {
      const { host, done } = mount(views, options);
      try { await vi.waitFor(() => expect(host.textContent).toContain(said)); } finally { done(); }
    }
  });
});
