// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { forwardNotice } from "../../state/kernel";
import { commitFields, fieldsHold } from "../../state/open-fields";
import { placeBoxes } from "./cell-field";
import { mountBaseSurface } from "./surface";

// Il testo che si sta scrivendo in una cella, non ancora confermato, non si
// perde in silenzio quando la nota cambia da fuori (IMP-137): il campo tiene
// testo e fuoco, la conferma scrive con la CAS o chiede quale testo tenere, Esc
// torna al valore del disco.

const notified = vi.hoisted(() => [] as { message: string; tone?: string }[]);
vi.mock("../../ui/notify", () => ({
  notify: (message: string, tone?: string) => { notified.push({ message, tone }); },
}));

interface Note { doc: string; stato: string; voto: string }

// Il core finto: righe e piano della vista, `note.property.set` con la CAS sul
// valore letto, come il core. Un filtro opzionale toglie dalla vista le note
// con uno stato.
function mount(options: { hide?: string; views?: string[]; holdPlan?: (view: string) => Promise<void> | undefined; holdDerive?: () => Promise<void> | undefined; columns?: (view: string) => string[] } = {}) {
  const views = options.views ?? ["Vista"];
  const columnsOf = options.columns ?? ((view: string) => (view === "Voti" ? ["voto"] : ["stato", "voto"]));
  const notes: Note[] = [
    { doc: "Opere/Nebbia.md", stato: "Arrivata", voto: "alto" },
    { doc: "Opere/Campo.md", stato: "In prestito", voto: "basso" },
  ];
  const visible = () => notes.filter((note) => note.stato !== options.hide);
  const host = document.createElement("div");
  document.body.append(host);
  const queryIndex = vi.fn(async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") return { kind: "documents", value: { offset: 0, total: notes.length, items: notes.map((note) => ({ doc: note.doc, properties: [{ key: "stato", value: { kind: "text", value: note.stato } }, { key: "voto", value: { kind: "text", value: note.voto } }] })) } };
    const query = request.kind === "custom" ? request.query as { op: string; view?: string | null; edits?: { doc: string; key: string; expected: unknown; value?: string | null }[] } : null;
    if (!query) throw new Error("unexpected query");
    if (query.op === "parse") return { kind: "custom", value: { views, types: views.map(() => "table") } };
    if (query.op === "plan") {
      const view = query.view ?? views[0]!;
      await options.holdPlan?.(view);
      return { kind: "custom", value: {
        view, view_type: "table", columns: columnsOf(view), column_labels: {}, required_props: [], all_properties: true,
        group: null, limit: null, map: null, create_defaults: {}, filters: "all", sort: [], order: [],
      } };
    }
    if (query.op === "derive") {
      await options.holdDerive?.();
      const cols = options.columns ? columnsOf(query.view ?? views[0]!) : ["stato", "voto"];
      return { kind: "custom", value: { summaries: {}, rows: visible().map((note) => ({
        doc: note.doc,
        values: Object.fromEntries(cols.map((key) => [key, { kind: "text", value: note[key as "stato" | "voto"] }])),
      })) } };
    }
    if (query.op === "mutate") {
      const columns = columnsOf(query.view ?? views[0]!);
      if (query.edits!.some((edit) => !columns.includes(edit.key))) throw new Error("colonna non scrivibile");
      return { kind: "custom", value: { mutations: query.edits!.map((edit) => ({
        doc: edit.doc, key: edit.key, command: edit.value == null ? "note.property.remove" : "note.property.set",
        args: { doc: edit.doc, key: edit.key, expected: JSON.stringify(edit.expected), ...(edit.value == null ? {} : { value: edit.value }) },
      })) } };
    }
    throw new Error(`unexpected Base operation ${query.op}`);
  });
  const invokeCommand = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    if (command !== "note.property.set" && command !== "note.property.remove") return {};
    const note = notes.find((each) => each.doc === args.doc)!;
    const key = args.key as "stato" | "voto";
    const expected = JSON.parse(args.expected as string) as { value?: unknown };
    if (JSON.stringify(expected.value) !== JSON.stringify({ kind: "text", value: note[key] })) throw { kind: "conflict", message: "La nota è cambiata: riprova." };
    note[key] = args.value === undefined ? "" : JSON.parse(args.value as string) as string;
    return { undo: { label: "Annulla la proprietà" } };
  });
  const surface = mountBaseSurface("base", { paneId: "base-cella", documentId: "Opere.base", parent: host }, {
    queryIndex, invokeCommand, viewState: async () => null, setViewState: async () => {},
    onOpenDocument: () => {}, revision: () => "r1",
  });
  surface.buffer.setDoc(`views:\n${views.map((name) => `  - {name: ${name}, type: table}`).join("\n")}\n`);
  let closed = false;
  const close = () => { if (closed) return; closed = true; surface.destroy(); host.remove(); };
  return { host, notes, surface, invokeCommand, queryIndex, close };
}

const derives = (queryIndex: ReturnType<typeof mount>["queryIndex"]) => queryIndex.mock.calls.filter(([request]) => request.kind === "custom" && (request.query as { op: string }).op === "derive").length;
const cell = (host: HTMLElement, doc: string, column = 1) => host.querySelector<HTMLInputElement>(`tr[data-doc="${doc}"] td[data-cell="${column}"] input`)!;
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const type = (field: HTMLInputElement, text: string) => {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
// La nota cambia da fuori: il file riscritto, l'evento del vault.
const changedOutside = (doc: string) => forwardNotice({ event: { type: "document_changed", id: doc, changes: { aspects: ["frontmatter"], properties: ["stato"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
// Invio chiude la modifica: il fuoco passa alla griglia, e la scrittura parte
// col `blur` (o col `change`, se il browser vede il testo cambiato).
const confirm = (field: HTMLInputElement) => { press(field, "Enter"); field.blur(); };
const switchView = (host: HTMLElement, name: string) => host.querySelector<HTMLButtonElement>(`.base-tab[data-view="${name}"]`)!.click();

async function opened(options?: Parameters<typeof mount>[0]) {
  const mounted = mount(options);
  await vi.waitFor(() => expect(mounted.host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
  return mounted;
}

describe("la cella in modifica e la nota cambiata da fuori (IMP-137)", () => {
  it("la cella in modifica tiene testo e fuoco quando la sua nota cambia da fuori", async () => {
    const { host, notes, queryIndex, close } = await opened();
    try {
      const typed = cell(host, "Opere/Nebbia.md");
      type(typed, "Testo digitato");
      const before = derives(queryIndex);
      notes[0]!.stato = "Scaduta";
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      // Il ridisegno toglie il campo di prima: quello nuovo lo sostituisce.
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md")).not.toBe(typed));
      const field = cell(host, "Opere/Nebbia.md");
      expect(field.value).toBe("Testo digitato");
      expect(document.activeElement).toBe(field);
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { close(); }
  });

  it("un'altra Base che si ridisegna non prende il fuoco, e il testo a metà non si scrive", async () => {
    const writing = await opened();
    const other = await opened();
    try {
      const typed = cell(writing.host, "Opere/Nebbia.md");
      type(typed, "Testo a me");
      const before = other.host.querySelector(".base-table-viewport");
      switchView(other.host, "Vista");
      other.surface.buffer.setDoc("views:\n  - {name: Vista, type: table}\n# di nuovo\n");
      await vi.waitFor(() => expect(other.host.querySelector(".base-table-viewport")).not.toBe(before));
      await vi.waitFor(() => expect(other.host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
      expect(document.activeElement).toBe(typed);
      expect(typed.value).toBe("Testo a me");
      expect(writing.invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
    } finally { other.close(); writing.close(); }
  });

  it("Invio dopo il cambio non scrive in silenzio: chiede quale testo tenere, e «Mantieni» scrive con la CAS", async () => {
    const { host, notes, invokeCommand, queryIndex, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      const before = derives(queryIndex);
      notes[0]!.stato = "Scaduta";
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").value).toBe("Testo digitato"));
      confirm(cell(host, "Opere/Nebbia.md"));
      const banner = await vi.waitFor(() => { const found = host.querySelector<HTMLElement>(".conflict-banner"); expect(found).not.toBeNull(); return found!; });
      expect(banner.getAttribute("role")).toBe("alert");
      expect(banner.textContent).toContain("«Nebbia» è cambiata mentre scrivevi in «stato»");
      // Niente sopra la nota cambiata, e il testo resta nella cella, segnato.
      expect(notes[0]!.stato).toBe("Scaduta");
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Testo digitato");
      expect(cell(host, "Opere/Nebbia.md").getAttribute("aria-invalid")).toBe("true");
      banner.querySelector<HTMLButtonElement>('[data-choice="mine"]')!.click();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).toBeNull());
      expect(cell(host, "Opere/Nebbia.md").hasAttribute("aria-invalid")).toBe(false);
    } finally { close(); }
  });

  it("«Svuota cella» su una cella in conflitto toglie anche il testo in attesa", async () => {
    const { host, notes, surface, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      notes[0]!.stato = "Scaduta";
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").defaultValue).toBe("Scaduta"));
      const field = cell(host, "Opere/Nebbia.md");
      field.setSelectionRange(0, 0);
      const pointing = vi.spyOn(document, "elementFromPoint").mockReturnValue(field);
      const menu = surface.contextMenu!({ x: 1, y: 1 })!;
      pointing.mockRestore();
      notified.length = 0;
      const clear = menu.context!.find((each) => typeof each === "object" && "id" in each && each.id === "base.cell.clear");
      (clear as { run(): void }).run();
      expect(host.querySelector(".conflict-banner")).toBeNull();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe(""));
      close();
      expect(notified).toEqual([]);
      expect(notes[0]!.stato).toBe("");
    } finally { close(); }
  });

  it("un conflitto che solo la CAS vede (la riga non ancora riletta) si dice, e «Usa la versione su disco» lo chiude", async () => {
    const { host, notes, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      // Il file cambia, l'evento non è ancora arrivato.
      notes[0]!.stato = "Scaduta";
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.objectContaining({ doc: "Opere/Nebbia.md", key: "stato" }));
      expect(notes[0]!.stato).toBe("Scaduta");
      host.querySelector<HTMLButtonElement>('.conflict-banner [data-choice="theirs"]')!.click();
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).toBeNull());
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").value).toBe("Scaduta"));
      expect(notes[0]!.stato).toBe("Scaduta");
    } finally { close(); }
  });

  it("Esc lascia il testo scritto e mostra il valore del disco", async () => {
    const { host, notes, invokeCommand, queryIndex, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      const before = derives(queryIndex);
      notes[0]!.stato = "Scaduta";
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").value).toBe("Testo digitato"));
      const field = cell(host, "Opere/Nebbia.md");
      press(field, "Escape");
      expect(field.value).toBe("Scaduta");
      field.blur();
      // Né una scrittura né una scelta dopo Esc, e il ridisegno non lo riporta.
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before + 1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Scaduta");
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
    } finally { close(); }
  });

  it("un evento su un'altra nota non tocca la cella in modifica, e Invio la scrive", async () => {
    const { host, notes, queryIndex, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      const before = derives(queryIndex);
      notes[1]!.stato = "Rientrata";
      changedOutside("Opere/Campo.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(cell(host, "Opere/Campo.md").value).toBe("Rientrata"));
      const field = cell(host, "Opere/Nebbia.md");
      expect(field.value).toBe("Testo digitato");
      expect(document.activeElement).toBe(field);
      confirm(field);
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { close(); }
  });

  it("un cambio da fuori su un'altra proprietà della stessa nota non è un conflitto", async () => {
    const { host, notes, queryIndex, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      const before = derives(queryIndex);
      notes[0]!.voto = "medio";
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md", 2).value).toBe("medio"));
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      expect(notes[0]!.voto).toBe("medio");
    } finally { close(); }
  });

  it("la nota uscita dalla vista per il cambio non perde il testo: l'avviso lo riporta", async () => {
    const { host, notes, invokeCommand, queryIndex, close } = await opened({ hide: "Scaduta" });
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      const before = derives(queryIndex);
      notes[0]!.stato = "Scaduta";
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(1));
      // Il campo se n'è andato con la riga: chiudere la Base non scrive sopra
      // la nota cambiata e dice il testo.
      notified.length = 0;
      close();
      await vi.waitFor(() => expect(notified.filter((each) => each.tone === "guasto")).toHaveLength(1));
      expect(notified[0]!.message).toContain("«Testo digitato»");
      expect(notes[0]!.stato).toBe("Scaduta");
      expect(invokeCommand).toHaveBeenCalledWith("note.property.set", expect.anything());
    } finally { close(); }
  });

  it("la nota uscita dalla vista: Invio dà la scelta con il testo da copiare", async () => {
    const { host, notes, invokeCommand, queryIndex, close } = await opened({ hide: "Scaduta" });
    try {
      const field = cell(host, "Opere/Nebbia.md");
      type(field, "Testo digitato");
      notes[0]!.stato = "Scaduta";
      // La conferma parte prima che l'evento arrivi: la CAS rifiuta, e la riga
      // riletta non c'è più.
      confirm(field);
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      const before = derives(queryIndex);
      changedOutside("Opere/Nebbia.md");
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")?.textContent).toContain("non è più in questa vista"));
      expect(host.querySelector(".conflict-banner")?.textContent).toContain("«Testo digitato»");
      expect(host.querySelector('.conflict-banner [data-choice="mine"]')?.textContent).toBe("Copia il mio testo");
      expect(notes[0]!.stato).toBe("Scaduta");
      void invokeCommand;
    } finally { close(); }
  });
});

describe("la cella in modifica e la pagina che se ne va", () => {
  it("senza che il fuoco se ne vada si scrive, e poi non tiene più niente", async () => {
    const { host, notes, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Arrivata");
      expect(fieldsHold()).toBe(false);
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      expect(fieldsHold()).toBe(true);
      expect(await commitFields()).toEqual([]);
      expect(notes[0]!.stato).toBe("Testo digitato");
      expect(fieldsHold()).toBe(false);
    } finally { close(); }
    expect(fieldsHold()).toBe(false);
  });

  it("un conflitto rifiuta con la ragione, e il testo aspetta la scelta", async () => {
    const { host, notes, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      notes[0]!.stato = "Scaduta";
      expect((await commitFields())[0]!.reason).toContain("«Nebbia» è cambiata mentre scrivevi in «stato»");
      expect(notes[0]!.stato).toBe("Scaduta");
      expect(host.querySelector(".conflict-banner")).not.toBeNull();
      expect(fieldsHold()).toBe(true);
    } finally { close(); }
  });

  it("una scrittura fallita rifiuta, e il testo resta nella cella", async () => {
    const { host, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementationOnce(async () => { throw new Error("disco pieno"); });
      expect((await commitFields())[0]!.reason).toContain("disco pieno");
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Testo digitato");
      expect(fieldsHold()).toBe(true);
      expect(await commitFields()).toEqual([]);
    } finally { close(); }
  });
});

describe("il testo che non si è potuto scrivere", () => {
  it("un errore alla conferma tiene il testo nella cella, mostra l'avviso e «Riprova» lo scrive", async () => {
    const { host, notes, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementationOnce(async () => { throw new Error("disco pieno"); });
      confirm(cell(host, "Opere/Nebbia.md"));
      const banner = await vi.waitFor(() => { const found = host.querySelector<HTMLElement>(".conflict-banner"); expect(found).not.toBeNull(); return found!; });
      expect(banner.textContent).toContain("disco pieno");
      expect(banner.textContent).toContain("Testo digitato");
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Testo digitato");
      expect(cell(host, "Opere/Nebbia.md").getAttribute("aria-invalid")).toBe("true");
      expect(notes[0]!.stato).toBe("Arrivata");
      const retry = banner.querySelector<HTMLButtonElement>('[data-choice="mine"]')!;
      expect(retry.textContent).toBe("Riprova");
      retry.click();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).toBeNull());
      expect(cell(host, "Opere/Nebbia.md").hasAttribute("aria-invalid")).toBe(false);
    } finally { close(); }
  });

  it("Esc nella cella rifiutata toglie l'avviso e riporta il valore del disco, senza scrivere altro", async () => {
    const { host, notes, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementationOnce(async () => { throw new Error("disco pieno"); });
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      const calls = invokeCommand.mock.calls.length;
      const field = cell(host, "Opere/Nebbia.md");
      field.focus();
      press(field, "Escape");
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(field.value).toBe("Arrivata");
      expect(field.hasAttribute("aria-invalid")).toBe(false);
      field.blur();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(invokeCommand).toHaveBeenCalledTimes(calls);
      expect(notes[0]!.stato).toBe("Arrivata");
    } finally { close(); }
  });

  it("scrivere altro nella cella rifiutata toglie l'avviso, e Invio scrive il testo nuovo", async () => {
    const { host, notes, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementationOnce(async () => { throw new Error("disco pieno"); });
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      const field = cell(host, "Opere/Nebbia.md");
      type(field, "Altro testo");
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(field.hasAttribute("aria-invalid")).toBe(false);
      confirm(field);
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Altro testo"));
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { close(); }
  });

  it("cambiare vista mentre si scrive consegna prima il testo, contro la vista di partenza", async () => {
    const { host, notes, queryIndex, close } = await opened({ views: ["Vista", "Voti"] });
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      switchView(host, "Voti");
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      const mutates = queryIndex.mock.calls
        .map(([request]) => (request.kind === "custom" ? request.query as { op: string; view?: string } : null))
        .filter((query): query is { op: string; view?: string } => query?.op === "mutate");
      expect(mutates).toHaveLength(1);
      expect(mutates[0]!.view).toBe("Vista");
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { close(); }
  });

  it("una conferma mentre il piano della vista nuova si sta ancora leggendo scrive lo stesso", async () => {
    let releasePlan = () => {};
    let planAsked = () => {};
    const votiAsked = new Promise<void>((resolve) => { planAsked = resolve; });
    const votiPlan = new Promise<void>((resolve) => { releasePlan = resolve; });
    const { host, notes, close } = await opened({
      views: ["Vista", "Voti"],
      holdPlan: (view) => {
        if (view !== "Voti") return;
        planAsked();
        return votiPlan;
      },
    });
    try {
      const field = cell(host, "Opere/Nebbia.md");
      switchView(host, "Voti");
      await votiAsked;
      type(field, "Testo digitato");
      confirm(field);
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      releasePlan();
      await vi.waitFor(() => expect(host.querySelector('th[data-column="stato"]')).toBeNull());
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { releasePlan(); close(); }
  });

  it("in sola lettura il testo in modifica diventa un avviso da copiare o lasciare, e tiene la pagina finché non si lascia", async () => {
    const { host, notes, surface, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      surface.setReadOnly!(true);
      expect(invokeCommand).not.toHaveBeenCalled();
      expect(notes[0]!.stato).toBe("Arrivata");
      const banner = host.querySelector<HTMLElement>(".conflict-banner")!;
      expect(banner).not.toBeNull();
      expect(banner.textContent).toContain("sola lettura");
      expect(banner.textContent).toContain("Testo digitato");
      expect(banner.querySelector<HTMLButtonElement>('[data-choice="mine"]')!.textContent).toBe("Copia il mio testo");
      expect(await commitFields()).toHaveLength(1);
      expect(invokeCommand).not.toHaveBeenCalled();
      expect(notes[0]!.stato).toBe("Arrivata");
      const drop = host.querySelector<HTMLButtonElement>('.conflict-banner [data-choice="theirs"]')!;
      expect(drop.textContent).toBe("Usa la versione su disco");
      drop.click();
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(fieldsHold()).toBe(false);
    } finally { close(); }
  });

  it("tornando scrivibile il bottone diventa «Riprova», e premerlo scrive il testo", async () => {
    const { host, notes, surface, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      surface.setReadOnly!(true);
      expect(host.querySelector('.conflict-banner [data-choice="mine"]')!.textContent).toBe("Copia il mio testo");
      surface.setReadOnly!(false);
      const retry = host.querySelector<HTMLButtonElement>('.conflict-banner [data-choice="mine"]')!;
      expect(retry.textContent).toBe("Riprova");
      retry.click();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Testo digitato"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).toBeNull());
    } finally { close(); }
  });

  it("chiudendo la Base con una cella rifiutata e l'errore ancora lì, l'avviso riporta il testo", async () => {
    const { host, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementation(async () => { throw new Error("disco pieno"); });
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      notified.length = 0;
      close();
      await vi.waitFor(() => expect(notified).toHaveLength(1));
      expect(notified[0]!.tone).toBe("guasto");
      expect(notified[0]!.message).toContain("Testo digitato");
    } finally { close(); }
  });

  it("un rifiuto mette il motivo in fondo nell'avviso e non lo ripete nella riga di stato", async () => {
    const { host, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Testo digitato");
      invokeCommand.mockImplementationOnce(async () => { throw new Error("disco pieno"); });
      confirm(cell(host, "Opere/Nebbia.md"));
      const banner = await vi.waitFor(() => { const found = host.querySelector<HTMLElement>(".conflict-banner"); expect(found).not.toBeNull(); return found!; });
      expect(banner.querySelector("p")?.textContent).toBe("«Nebbia»: il testo «Testo digitato», scritto in «stato», non è stato salvato. disco pieno");
      expect(host.querySelector(".base-status")?.textContent).not.toContain("disco pieno");
    } finally { close(); }
  });
});

describe("il testo scritto mentre la cella si sta salvando", () => {
  const sets = (invokeCommand: ReturnType<typeof mount>["invokeCommand"]) =>
    invokeCommand.mock.calls.filter(([command]) => command === "note.property.set");

  async function writingFirst(options?: Parameters<typeof mount>[0], fail?: () => never) {
    const mounted = await opened(options);
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    mounted.invokeCommand.mockImplementationOnce(async (_command, args = {}) => {
      await gate;
      fail?.();
      mounted.notes[0]!.stato = JSON.parse(args.value as string) as string;
      return { undo: { label: "Annulla la proprietà" } };
    });
    type(cell(mounted.host, "Opere/Nebbia.md"), "Primo");
    confirm(cell(mounted.host, "Opere/Nebbia.md"));
    await vi.waitFor(() => expect(sets(mounted.invokeCommand)).toHaveLength(1));
    type(cell(mounted.host, "Opere/Nebbia.md"), "Secondo");
    return { ...mounted, release };
  }

  async function rereadingFirst() {
    let hold = false;
    let release = () => {};
    let reached = () => {};
    const atDerive = new Promise<void>((resolve) => { reached = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const mounted = await opened({
      holdDerive: () => {
        if (!hold) return;
        hold = false;
        reached();
        return gate;
      },
    });
    hold = true;
    type(cell(mounted.host, "Opere/Nebbia.md"), "Primo");
    confirm(cell(mounted.host, "Opere/Nebbia.md"));
    await atDerive;
    return { ...mounted, release };
  }

  it("chiudere la Base mentre la prima scrittura è in volo avvisa del testo nuovo", async () => {
    const { notes, release, close } = await writingFirst();
    try {
      notified.length = 0;
      close();
      release();
      await vi.waitFor(() => expect(notified).toHaveLength(1));
      expect(notified[0]!.tone).toBe("guasto");
      expect(notified[0]!.message).toContain("Secondo");
      expect(notified[0]!.message).toContain("si è chiusa");
      expect(notes[0]!.stato).toBe("Primo");
    } finally { release(); close(); }
  });

  it("se la prima scrittura fallisce a Base chiusa, l'avviso riporta il testo nuovo", async () => {
    const { release, close } = await writingFirst(undefined, () => { throw new Error("disco pieno"); });
    try {
      notified.length = 0;
      close();
      release();
      await vi.waitFor(() => expect(notified).toHaveLength(1));
      expect(notified[0]!.tone).toBe("guasto");
      expect(notified[0]!.message).toContain("Secondo");
      expect(notified[0]!.message).toContain("disco pieno");
      expect(notified[0]!.message).not.toContain("Primo");
    } finally { release(); close(); }
  });

  it("se la prima scrittura va in conflitto a Base chiusa, l'avviso riporta il testo nuovo", async () => {
    const { release, close } = await writingFirst(undefined, () => { throw { kind: "conflict", message: "La nota è cambiata: riprova." }; });
    try {
      notified.length = 0;
      close();
      release();
      await vi.waitFor(() => expect(notified).toHaveLength(1));
      expect(notified[0]!.tone).toBe("guasto");
      expect(notified[0]!.message).toContain("Secondo");
      expect(notified[0]!.message).not.toContain("Primo");
    } finally { release(); close(); }
  });

  it("se la Base passa in sola lettura durante la scrittura, il testo nuovo diventa un avviso da copiare", async () => {
    const { host, notes, surface, release, close } = await writingFirst();
    try {
      surface.setReadOnly!(true);
      release();
      const banner = await vi.waitFor(() => { const found = host.querySelector<HTMLElement>(".conflict-banner"); expect(found).not.toBeNull(); return found!; });
      expect(banner.textContent).toContain("sola lettura");
      expect(banner.textContent).toContain("Secondo");
      expect(banner.querySelector<HTMLButtonElement>('[data-choice="mine"]')!.textContent).toBe("Copia il mio testo");
      expect(notes[0]!.stato).toBe("Primo");
    } finally { release(); close(); }
  });

  it("confermare il testo nuovo mentre la prima scrittura è in volo lo scrive subito dopo, sul valore appena scritto", async () => {
    const { host, notes, invokeCommand, release, close } = await writingFirst();
    try {
      confirm(cell(host, "Opere/Nebbia.md"));
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Secondo"));
      await vi.waitFor(() => expect(fieldsHold()).toBe(false));
      const second = sets(invokeCommand)[1]![1]!;
      expect(JSON.parse(String(second.expected))).toEqual({ kind: "value", value: { kind: "text", value: "Primo" } });
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { release(); close(); }
  });

  it("senza conferma il testo nuovo resta nel campo dopo la prima scrittura, e la conferma dopo lo scrive", async () => {
    const { host, notes, invokeCommand, queryIndex, release, close } = await writingFirst();
    try {
      const before = derives(queryIndex);
      release();
      await vi.waitFor(() => expect(derives(queryIndex)).toBeGreaterThan(before));
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").defaultValue).toBe("Primo"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Secondo");
      expect(sets(invokeCommand)).toHaveLength(1);
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Secondo"));
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { release(); close(); }
  });

  it("commitFields mentre la prima scrittura è in volo consegna anche il testo nuovo", async () => {
    const { notes, release, close } = await writingFirst();
    try {
      const left = commitFields();
      release();
      expect(await left).toEqual([]);
      expect(notes[0]!.stato).toBe("Secondo");
    } finally { release(); close(); }
  });

  it("cambiare vista mentre la prima scrittura è in volo consegna anche il testo nuovo", async () => {
    const { host, notes, release, close } = await writingFirst({ views: ["Vista", "Voti"] });
    try {
      switchView(host, "Voti");
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Secondo"));
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { release(); close(); }
  });

  it("chiudere la Base con un testo riportato al valore del disco non scrive niente", async () => {
    const { host, invokeCommand, close } = await opened();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Altro");
      type(cell(host, "Opere/Nebbia.md"), "Arrivata");
      close();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.remove", expect.anything());
    } finally { close(); }
  });

  it("svuotare una cella la cui colonna poi esce dalla vista tiene ancora la pagina", async () => {
    let shown = ["stato", "voto"];
    const { host, surface, close } = await opened({ columns: () => shown });
    try {
      type(cell(host, "Opere/Nebbia.md"), "");
      shown = ["voto"];
      surface.buffer.setDoc("views:\n  - {name: Vista, type: table}\n# x\n");
      await vi.waitFor(() => expect(host.querySelector('th[data-column="stato"]')).toBeNull());
      expect(fieldsHold()).toBe(true);
    } finally { close(); }
  });

  it("digitare durante la rilettura dopo una scrittura e confermare dopo scrive sul valore appena scritto", async () => {
    const { host, notes, invokeCommand, release, close } = await rereadingFirst();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Secondo");
      release();
      await vi.waitFor(() => expect(cell(host, "Opere/Nebbia.md").defaultValue).toBe("Primo"));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(cell(host, "Opere/Nebbia.md").value).toBe("Secondo");
      expect(sets(invokeCommand)).toHaveLength(1);
      confirm(cell(host, "Opere/Nebbia.md"));
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Secondo"));
      expect(sets(invokeCommand)).toHaveLength(2);
      const second = sets(invokeCommand)[1]![1]!;
      expect(JSON.parse(String(second.expected))).toEqual({ kind: "value", value: { kind: "text", value: "Primo" } });
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { release(); close(); }
  });

  it("confermare il testo nuovo mentre la rilettura è ancora in corso lo scrive sul valore appena scritto", async () => {
    const { host, notes, invokeCommand, release, close } = await rereadingFirst();
    try {
      type(cell(host, "Opere/Nebbia.md"), "Secondo");
      confirm(cell(host, "Opere/Nebbia.md"));
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Secondo"));
      await vi.waitFor(() => expect(fieldsHold()).toBe(false));
      expect(sets(invokeCommand)).toHaveLength(2);
      const second = sets(invokeCommand)[1]![1]!;
      expect(JSON.parse(String(second.expected))).toEqual({ kind: "value", value: { kind: "text", value: "Primo" } });
      expect(host.querySelector(".conflict-banner")).toBeNull();
    } finally { release(); close(); }
  });

  it("riportare il testo al valore appena scritto durante la rilettura non scrive una seconda volta", async () => {
    const { host, notes, invokeCommand, release, close } = await rereadingFirst();
    try {
      const field = cell(host, "Opere/Nebbia.md");
      type(field, "Secondo");
      type(field, "Primo");
      confirm(field);
      release();
      await vi.waitFor(() => expect(fieldsHold()).toBe(false));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sets(invokeCommand)).toHaveLength(1);
      expect(notes[0]!.stato).toBe("Primo");
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(fieldsHold()).toBe(false);
    } finally { release(); close(); }
  });

  it("chiudere la Base durante la rilettura senza aver scritto altro non manda avvisi", async () => {
    const { release, close } = await rereadingFirst();
    try {
      notified.length = 0;
      close();
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(notified).toEqual([]);
    } finally { release(); close(); }
  });

  it("Esc sul testo nuovo prima che la scrittura di prima fallisca non blocca la chiusura e non avvisa del testo scartato", async () => {
    const { host, release, close } = await writingFirst(undefined, () => { throw new Error("disco pieno"); });
    try {
      notified.length = 0;
      press(cell(host, "Opere/Nebbia.md"), "Escape");
      const left = commitFields();
      release();
      expect(await left).toEqual([]);
      expect(host.querySelector(".conflict-banner")).toBeNull();
      expect(notified).toEqual([]);
    } finally { release(); close(); }
  });

  it("diventare in sola lettura mentre la prima scrittura è in volo fa rifiutare commitFields con il motivo", async () => {
    const { host, surface, release, close } = await writingFirst();
    try {
      const left = commitFields();
      surface.setReadOnly!(true);
      release();
      const refused = await left;
      expect(refused).toHaveLength(1);
      expect(refused[0]!.reason).toBe("La Base ora è in sola lettura.");
      const banner = host.querySelector<HTMLElement>(".conflict-banner");
      expect(banner).not.toBeNull();
      expect(banner!.textContent).toContain("Secondo");
    } finally { release(); close(); }
  });
});

describe("placeBoxes", () => {
  it("tiene il fuoco sui nodi che restano e mette i nuovi nell'ordine dato", () => {
    const host = document.createElement("div");
    const box = (label: string) => {
      const div = document.createElement("div");
      const btn = document.createElement("button");
      btn.textContent = label;
      div.append(btn);
      return { div, btn };
    };
    const a = box("A");
    const b = box("B");
    const c = box("C");
    host.append(a.div, b.div);
    document.body.append(host);
    try {
      a.btn.focus();
      expect(document.activeElement).toBe(a.btn);
      placeBoxes(host, [a.div]);
      expect(document.activeElement).toBe(a.btn);
      expect([...host.children]).toEqual([a.div]);
      placeBoxes(host, [a.div, c.div]);
      expect(document.activeElement).toBe(a.btn);
      expect([...host.children]).toEqual([a.div, c.div]);
      placeBoxes(host, [c.div, a.div]);
      expect([...host.children]).toEqual([c.div, a.div]);
    } finally { host.remove(); }
  });
});
