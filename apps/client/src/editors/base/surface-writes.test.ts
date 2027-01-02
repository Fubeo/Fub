// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult } from "../../host/contract";
import { forwardNotice } from "../../state/kernel";
import { mountBaseSurface } from "./surface";
import { addDays, localDay } from "./calendar";

// Una scrittura che l'utente ha chiesto va fino in fondo, oppure l'utente sa
// che non è passata (#484): un evento del vault, una vista ridisegnata o la
// Base chiusa non la fermano in silenzio.

const notified = vi.hoisted(() => [] as { message: string; tone?: string }[]);
vi.mock("../../ui/notify", () => ({
  notify: (message: string, tone?: string) => { notified.push({ message, tone }); },
}));

type Kind = "table" | "kanban" | "calendar" | "timeline";
interface Note { doc: string; stato: string; inizio: string; fine: string; visto: boolean; /** La proprietà `stato` com'è letta, se non è un testo. */ raw?: unknown }

// Una data del core: `{ year, month, day, time }`, senza ora.
const dateValue = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return { kind: "date", value: { year, month, day: date, time: null } };
};

// Il core finto: `plan` e `derive` per la vista chiesta, `mutate` che si può
// tenere ferma finché la prova non la lascia rispondere, e `note.property.set`
// con la CAS sul valore letto, come il core.
function mount(kind: Kind, lanes: string[] | null = null) {
  const today = localDay();
  const notes: Note[] = [
    { doc: "Opere/Nebbia.md", stato: "Arrivata", inizio: today, fine: addDays(today, 2), visto: false },
    { doc: "Opere/Campo.md", stato: "In prestito", inizio: addDays(today, 3), fine: addDays(today, 4), visto: false },
  ];
  const props = (note: Note) => [
    { key: "stato", value: note.raw ?? { kind: "text", value: note.stato } },
    { key: "inizio", value: dateValue(note.inizio) },
    { key: "fine", value: dateValue(note.fine) },
    { key: "visto", value: { kind: "bool", value: note.visto } },
  ];
  let release: () => void = () => {};
  const saved: [string, unknown][] = [];
  let group = "stato";
  const held = new Promise<void>((resolve) => { release = () => resolve(); });
  let announce: () => void = () => {};
  const mutating = new Promise<void>((resolve) => { announce = () => resolve(); });
  const host = document.createElement("div");
  document.body.append(host);
  const queryIndex = vi.fn(async (request: IndexQuery): Promise<IndexResult> => {
    if (request.kind === "documents") return { kind: "documents", value: { offset: 0, total: notes.length, items: notes.map((note) => ({ doc: note.doc, properties: props(note) })) } };
    const query = request.kind === "custom" ? request.query as { op: string; edits?: { doc: string; key: string; expected: unknown; value?: string | null }[] } : null;
    if (!query) throw new Error("unexpected query");
    if (query.op === "parse") return { kind: "custom", value: { views: ["Vista"], types: [kind] } };
    if (query.op === "plan") return { kind: "custom", value: {
      view: "Vista", view_type: kind, columns: kind === "table" ? ["stato", "visto"] : ["stato"], column_labels: {}, required_props: [], all_properties: true,
      group: kind === "kanban" ? group : null, limit: null, map: null, create_defaults: {}, filters: "all", sort: [], order: [],
      ...(kind === "calendar" ? { date_key: "inizio" } : {}),
      ...(kind === "timeline" ? { start_key: "inizio", end_key: "fine" } : {}),
    } };
    if (query.op === "derive") return { kind: "custom", value: { summaries: {}, rows: notes.map((note) => ({
      doc: note.doc, values: { stato: { kind: "text", value: note.stato }, visto: { kind: "bool", value: note.visto } },
      ...(kind === "calendar" ? { time: { day: note.inizio } } : {}),
      ...(kind === "timeline" ? { time: { start: note.inizio, end: note.fine, inverted: false } } : {}),
    })) } };
    if (query.op === "mutate") {
      announce();
      await held;
      return { kind: "custom", value: { mutations: query.edits!.map((edit) => ({
        doc: edit.doc, key: edit.key, command: edit.value == null ? "note.property.remove" : "note.property.set",
        args: { doc: edit.doc, key: edit.key, expected: JSON.stringify(edit.expected), ...(edit.value == null ? {} : { value: edit.value }) },
      })) } };
    }
    throw new Error(`unexpected Base operation ${query.op}`);
  });
  const invokeCommand = vi.fn(async (command: string, args: Record<string, unknown> = {}) => {
    if (command !== "note.property.set") return {};
    const note = notes.find((each) => each.doc === args.doc)!;
    const key = args.key as "stato" | "inizio" | "fine" | "visto";
    const expected = JSON.parse(args.expected as string) as { value?: unknown };
    const current = key === "stato" ? note.raw ?? { kind: "text", value: note.stato } : key === "visto" ? { kind: "bool", value: note.visto } : dateValue(note[key]);
    if (JSON.stringify(expected.value) !== JSON.stringify(current)) throw { kind: "conflict", message: "La nota è cambiata: riprova." };
    if (key === "visto") note.visto = JSON.parse(args.value as string) as boolean;
    else note[key] = JSON.parse(args.value as string) as string;
    return { undo: { label: "Annulla la proprietà" } };
  });
  const surface = mountBaseSurface("base", { paneId: "base-scritture", documentId: "Opere.base", parent: host }, {
    queryIndex, invokeCommand, viewState: async <T,>(key: string) => (key.includes("lane") ? lanes : null) as T | null, setViewState: async (key: string, value: unknown) => { saved.push([key, value]); },
    onOpenDocument: () => {}, revision: () => "r1",
  });
  surface.buffer.setDoc(`views:\n  - {name: Vista, type: ${kind}}\n`);
  let closed = false;
  const close = () => { if (closed) return; closed = true; surface.destroy(); host.remove(); };
  /// La proprietà delle corsie cambiata nel file.
  const regroup = (key: string) => { group = key; surface.buffer.syncDoc(`views:\n  - {name: Vista, type: ${kind}, group: ${key}}\n`); };
  return { host, notes, today, surface, invokeCommand, release, mutating, close, saved, regroup };
}

const press = (target: Element, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
const failures = () => notified.filter((each) => each.tone === "guasto");
// La nota `doc` cambiata e salvata: l'evento che il core manda.
const changed = (doc: string, property: string) => forwardNotice({ event: { type: "document_changed", id: doc, changes: { aspects: ["frontmatter"], properties: [property], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });

describe("una scrittura chiesta nella Base va fino in fondo o si dice (#484)", () => {
  it("la cella si scrive anche se un evento del vault arriva mentre la scrittura si prepara", async () => {
    notified.length = 0;
    const { host, notes, release, mutating, close } = mount("table");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
      const stato = host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"] input')!;
      stato.focus();
      stato.value = "Confermata";
      stato.dispatchEvent(new Event("input", { bubbles: true }));
      stato.dispatchEvent(new Event("change"));
      await mutating;
      // Un'altra nota salvata e l'indice aggiornato, fra la preparazione e l'invio.
      forwardNotice({ event: { type: "document_changed", id: "Altro.md", changes: { aspects: ["frontmatter"], properties: ["stato"], tags_added: [], tags_removed: [] } }, origin: { actor: { kind: "kernel" }, batch: null } });
      forwardNotice({ event: { type: "index_updated" }, origin: { actor: { kind: "kernel" }, batch: null } } as never);
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Confermata"));
      expect(failures()).toEqual([]);
    } finally { close(); }
  });

  it("la cella che un'altra scrittura ha cambiato non si scrive sopra: la CAS la rifiuta e la Base chiede quale testo tenere", async () => {
    notified.length = 0;
    const { host, notes, invokeCommand, release, mutating, close } = mount("table");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
      const stato = host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"] input')!;
      stato.focus();
      stato.value = "Confermata";
      stato.dispatchEvent(new Event("input", { bubbles: true }));
      stato.dispatchEvent(new Event("change"));
      await mutating;
      // La nota cambia altrove fra la preparazione e l'invio, e lo dice l'evento.
      notes[0]!.stato = "Prestata";
      changed("Opere/Nebbia.md", "stato");
      release();
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner")).not.toBeNull());
      // Il comando è partito una volta, col valore letto: il testo nuovo resta.
      expect(invokeCommand.mock.calls.filter(([command]) => command === "note.property.set")).toEqual([
        ["note.property.set", { doc: "Opere/Nebbia.md", key: "stato", expected: JSON.stringify({ kind: "value", value: { kind: "text", value: "Arrivata" } }), value: JSON.stringify("Confermata") }],
      ]);
      expect(notes[0]!.stato).toBe("Prestata");
    } finally { close(); }
  });

  it("la casella che un'altra scrittura ha cambiato non si scrive sopra, e la riga di stato lo dice anche dopo la rilettura", async () => {
    notified.length = 0;
    const { host, notes, invokeCommand, release, mutating, close } = mount("table");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
      const visto = host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] input[type="checkbox"]')!;
      visto.checked = true;
      visto.dispatchEvent(new Event("change"));
      await mutating;
      notes[0]!.visto = true;
      notes[0]!.stato = "Prestata";
      changed("Opere/Nebbia.md", "stato");
      release();
      await vi.waitFor(() => expect(host.querySelector(".base-status")?.textContent).toBe("La nota è cambiata: riprova."));
      // La rilettura chiesta dall'evento non cancella il motivo.
      await vi.waitFor(() => expect(host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"] input')?.value).toBe("Prestata"));
      expect(host.querySelector(".base-status")?.textContent).toBe("La nota è cambiata: riprova.");
      expect(invokeCommand.mock.calls.filter(([command]) => command === "note.property.set")).toEqual([
        ["note.property.set", { doc: "Opere/Nebbia.md", key: "visto", expected: JSON.stringify({ kind: "value", value: { kind: "bool", value: false } }), value: "true" }],
      ]);
    } finally { close(); }
  });


  it("la cella non si scrive se la Base diventa in sola lettura, e l'avviso lo dice", async () => {
    notified.length = 0;
    const { host, notes, surface, invokeCommand, release, mutating, close } = mount("table");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-table tbody tr[data-doc]").length).toBe(2));
      const stato = host.querySelector<HTMLInputElement>('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"] input')!;
      stato.focus();
      stato.value = "Confermata";
      stato.dispatchEvent(new Event("input", { bubbles: true }));
      stato.dispatchEvent(new Event("change"));
      await mutating;
      surface.setReadOnly?.(true);
      release();
      await vi.waitFor(() => expect(host.querySelector(".conflict-banner p")?.textContent).toBe("«Nebbia»: il testo «Confermata», scritto in «stato», non è stato salvato. La Base ora è in sola lettura."));
      expect(host.querySelector(".base-status")?.textContent).not.toContain("sola lettura");
      expect(notes[0]!.stato).toBe("Arrivata");
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
    } finally { close(); }
  });

  it("un testo su più righe nella tabella si legge e basta: il campo ne butterebbe gli a capo", async () => {
    const { host, notes, close } = mount("table");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll('td[data-cell="1"] input').length).toBe(2));
      notes[0]!.stato = "riga una\nriga due\n";
      changed("Opere/Nebbia.md", "stato");
      await vi.waitFor(() => expect(host.querySelectorAll('td[data-cell="1"] input').length).toBe(1));
      expect(host.querySelector('tr[data-doc="Opere/Nebbia.md"] td[data-cell="1"]')?.textContent).toContain("riga una\nriga due");
    } finally { close(); }
  });

  it("uscire dal nome di una colonna su più righe senza scrivere non la rinomina", async () => {
    const { host, notes, invokeCommand, release, close } = mount("kanban");
    try {
      release();
      notes[0]!.stato = "riga una\nriga due";
      changed("Opere/Nebbia.md", "stato");
      const column = () => [...host.querySelectorAll<HTMLElement>(".base-kanban-column")].find((each) => each.textContent?.includes("riga una"));
      await vi.waitFor(() => expect(column()).toBeTruthy());
      [...column()!.querySelectorAll("button")].find((each) => each.textContent === "Rinomina la colonna")!.click();
      const input = host.querySelector<HTMLInputElement>('input[aria-label^="Rinomina"]')!;
      expect(input).toBeTruthy();
      input.dispatchEvent(new Event("blur"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
      expect(notes[0]!.stato).toBe("riga una\nriga due");
    } finally { close(); }
  });

  it("la colonna rinominata nella Bacheca si scrive anche se la Base si chiude nel frattempo", async () => {
    notified.length = 0;
    const { host, notes, release, mutating, close } = mount("kanban");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(2));
      const rename = [...host.querySelectorAll<HTMLButtonElement>(".base-kanban button")].find((each) => each.textContent === "Rinomina la colonna")!;
      rename.click();
      const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
      input.value = "Esposta";
      press(input, { key: "Enter" });
      await mutating;
      close();
      release();
      await vi.waitFor(() => expect(notes[0]!.stato).toBe("Esposta"));
      expect(notes[1]!.stato).toBe("In prestito");
      expect(failures()).toEqual([]);
    } finally { close(); }
  });

  it("una colonna aggiunta a mano e rinominata tiene il nome nuovo a Base chiusa, e non passa a un'altra proprietà", async () => {
    for (const elsewhere of [false, true]) {
      const { host, notes, release, mutating, close, saved, regroup } = mount("kanban", ["Arrivata"]);
      try {
        await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(2));
        [...host.querySelectorAll<HTMLButtonElement>(".base-kanban button")].find((each) => each.textContent === "Rinomina la colonna")!.click();
        const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
        input.value = "Esposta";
        press(input, { key: "Enter" });
        await mutating;
        if (elsewhere) {
          regroup("visto");
          await vi.waitFor(() => expect(host.querySelector('.base-kanban-column[data-group="In prestito"]')).toBeNull());
        } else close();
        release();
        await vi.waitFor(() => expect(notes[0]!.stato).toBe("Esposta"));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(saved).toEqual(elsewhere ? [] : [["base.kanban-lanes:Opere.base:Vista", ["Esposta"]]]);
      } finally { close(); }
    }
  });

  it("la colonna che non si rinomina a Base chiusa lo dice con un avviso", async () => {
    notified.length = 0;
    const { host, notes, release, mutating, close } = mount("kanban");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(2));
      [...host.querySelectorAll<HTMLButtonElement>(".base-kanban button")].find((each) => each.textContent === "Rinomina la colonna")!.click();
      const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
      input.value = "Esposta";
      press(input, { key: "Enter" });
      await mutating;
      // La nota cambia altrove: la CAS del comando la rifiuta.
      notes[0]!.stato = "Altrove";
      close();
      release();
      await vi.waitFor(() => expect(failures()).toHaveLength(1));
      expect(failures()[0]!.message).toBe("La colonna «Arrivata» non è diventata «Esposta», e nessuna nota è cambiata: La nota è cambiata: riprova.");
    } finally { close(); }
  });

  it("la colonna rinominata a metà dice in quante note, e una nota cambiata altrove non ferma le altre", async () => {
    const { host, notes, today, release, mutating, close } = mount("kanban", ["Vuota"]);
    try {
      notes[1]!.stato = "Arrivata";
      notes.push({ doc: "Opere/Fiume.md", stato: "Arrivata", inizio: today, fine: today, visto: false });
      changed("Opere/Campo.md", "stato");
      await vi.waitFor(() => expect(host.querySelectorAll('.base-kanban-column[data-group="Arrivata"] .base-kanban-card').length).toBe(3));
      [...host.querySelectorAll<HTMLButtonElement>('.base-kanban-column[data-group="Arrivata"] button')].find((each) => each.textContent === "Rinomina la colonna")!.click();
      const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
      input.value = "Esposta";
      press(input, { key: "Enter" });
      await mutating;
      notes[1]!.stato = "Altrove";
      release();
      await vi.waitFor(() => expect(host.textContent).toContain("La colonna «Arrivata» è diventata «Esposta» solo in 2 note su 3: La nota è cambiata: riprova."));
      expect(notes.map((note) => note.stato)).toEqual(["Esposta", "Altrove", "Esposta"]);
      await vi.waitFor(() => expect(host.querySelectorAll('.base-kanban-column[data-group="Esposta"] .base-kanban-card').length).toBe(2));
    } finally { close(); }
  });

  it("la colonna non prende il nome di una che la ricerca nasconde: non si fondono", async () => {
    const { host, notes, invokeCommand, close } = mount("kanban");
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(2));
      const search = host.querySelector<HTMLInputElement>("input.base-search")!;
      search.value = "Nebbia";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(1));
      [...host.querySelectorAll<HTMLButtonElement>(".base-kanban button")].find((each) => each.textContent === "Rinomina la colonna")!.click();
      const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
      input.value = "In prestito";
      press(input, { key: "Enter" });
      await vi.waitFor(() => expect(host.textContent).toContain("Serve un nome di colonna nuovo"));
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
      expect(notes[0]!.stato).toBe("Arrivata");
    } finally { close(); }
  });

  it("oltre 128 colonne aggiunte la Base lo dice, e il nome scritto resta", async () => {
    const { host, notes, invokeCommand, close } = mount("kanban", Array.from({ length: 128 }, (_, index) => `c${index}`));
    try {
      await vi.waitFor(() => expect(host.querySelectorAll(".base-kanban .base-kanban-card[data-doc]").length).toBe(2));
      const add = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Crea una colonna"]')!;
      add.value = "Una di troppo";
      press(add, { key: "Enter" });
      await vi.waitFor(() => expect(host.textContent).toContain("Questa bacheca ha già 128 colonne aggiunte a mano"));
      expect(host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Crea una colonna"]')!.value).toBe("Una di troppo");
      [...host.querySelectorAll<HTMLButtonElement>(".base-kanban button")].find((each) => each.textContent === "Rinomina la colonna")!.click();
      const input = host.querySelector<HTMLInputElement>('.base-kanban input[aria-label="Rinomina Arrivata"]')!;
      input.value = "Esposta";
      press(input, { key: "Enter" });
      await vi.waitFor(() => expect(notified.concat({ message: host.textContent! }).some((each) => each.message.includes("Questa bacheca ha già 128"))).toBe(true));
      expect(invokeCommand).not.toHaveBeenCalledWith("note.property.set", expect.anything());
      expect(notes[0]!.stato).toBe("Arrivata");
    } finally { close(); }
  });

  it("la colonna di un elenco resta un elenco, e quella di un link non si rinomina: niente è scritto in nessuna nota", async () => {
    const { host, notes, invokeCommand, release, close } = mount("kanban");
    try {
      const rename = async (from: string, to: string) => {
        await vi.waitFor(() => expect(host.querySelector(`.base-kanban-column[data-group="${from}"]`)).not.toBeNull());
        [...host.querySelectorAll<HTMLButtonElement>(`.base-kanban-column[data-group="${from}"] button`)].find((each) => each.textContent === "Rinomina la colonna")!.click();
        const input = host.querySelector<HTMLInputElement>(`.base-kanban input[aria-label="Rinomina ${from}"]`)!;
        input.value = to;
        press(input, { key: "Enter" });
      };
      const text = (value: string) => ({ kind: "text", value });
      // La stessa corsia in due note: un testo, e un elenco che si legge uguale.
      notes[0]!.stato = notes[1]!.stato = "a, b";
      notes[1]!.raw = { kind: "list", value: [text("a"), text("b")] };
      changed("Opere/Campo.md", "stato");
      release();
      await rename("a, b", "a, c");
      const sent = () => invokeCommand.mock.calls.filter(([command]) => command === "note.property.set").map(([, args]) => [args!.doc, args!.value]);
      await vi.waitFor(() => expect(sent()).toEqual([["Opere/Nebbia.md", '"a, c"'], ["Opere/Campo.md", '["a","c"]']]));
      // Ora la seconda nota ha un link: la colonna non si rinomina, nemmeno per la prima.
      notes[0]!.stato = notes[1]!.stato = "Dune";
      notes[1]!.raw = { kind: "link", value: { kind: "wiki", value: { page: "Libri/Dune", heading: null, block: null } } };
      changed("Opere/Campo.md", "stato");
      await rename("Dune", "Arrakis");
      await vi.waitFor(() => expect(host.textContent).toContain("La colonna «Dune» non può diventare «Arrakis»"));
      expect(sent()).toHaveLength(2);
      expect(notes[0]!.stato).toBe("Dune");
    } finally { close(); }
  });

  it("la nota spostata nel calendario si scrive anche se la Base si chiude nel frattempo", async () => {
    notified.length = 0;
    const { host, notes, today, release, mutating, close } = mount("calendar");
    try {
      await vi.waitFor(() => expect(host.querySelector('.base-cal-event[data-doc="Opere/Nebbia.md"]')).not.toBeNull());
      press(host.querySelector('.base-cal-event[data-doc="Opere/Nebbia.md"]')!, { key: "ArrowRight", shiftKey: true });
      await mutating;
      close();
      release();
      await vi.waitFor(() => expect(notes[0]!.inizio).toBe(addDays(today, 1)));
      expect(failures()).toEqual([]);
      // Lo spostamento si dice anche a Base chiusa, col suo annulla.
      await vi.waitFor(() => expect(notified.some((each) => each.tone === "info" && each.message.startsWith("«Nebbia» ora è al"))).toBe(true));
    } finally { close(); }
  });

  it("la nota che non si sposta nel calendario a Base chiusa lo dice con un avviso", async () => {
    notified.length = 0;
    const { host, notes, today, release, mutating, close } = mount("calendar");
    try {
      await vi.waitFor(() => expect(host.querySelector('.base-cal-event[data-doc="Opere/Nebbia.md"]')).not.toBeNull());
      press(host.querySelector('.base-cal-event[data-doc="Opere/Nebbia.md"]')!, { key: "ArrowRight", shiftKey: true });
      await mutating;
      notes[0]!.inizio = addDays(today, 5);
      close();
      release();
      await vi.waitFor(() => expect(failures()).toHaveLength(1));
      expect(failures()[0]!.message).toBe("«Nebbia» non si è spostata: La nota è cambiata: riprova.");
    } finally { close(); }
  });

  it("la barra spostata nella linea del tempo si scrive anche se la Base si chiude nel frattempo", async () => {
    notified.length = 0;
    const { host, notes, today, release, mutating, close } = mount("timeline");
    try {
      await vi.waitFor(() => expect(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')).not.toBeNull());
      press(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')!, { key: "ArrowRight", shiftKey: true });
      await mutating;
      close();
      release();
      await vi.waitFor(() => expect([notes[0]!.inizio, notes[0]!.fine]).toEqual([addDays(today, 1), addDays(today, 3)]));
      expect(failures()).toEqual([]);
    } finally { close(); }
  });

  it("la barra spostata a metà non disfa l'operazione di un altro: rimette la data sua, e se non può lo dice", async () => {
    notified.length = 0;
    const { host, notes, today, invokeCommand, release, mutating, close } = mount("timeline");
    try {
      await vi.waitFor(() => expect(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')).not.toBeNull());
      // La seconda data non passa, e la prima intanto è di un altro.
      const real = invokeCommand.getMockImplementation()!;
      invokeCommand.mockImplementation(async (command, args = {}) => {
        if (args.key === "fine") { notes[0]!.inizio = addDays(today, 5); throw { kind: "conflict", message: "La nota è cambiata: riprova." }; }
        return real(command, args);
      });
      press(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')!, { key: "ArrowRight", shiftKey: true });
      await mutating;
      release();
      await vi.waitFor(() => expect(host.textContent).toContain("«Nebbia» si è spostata a metà"));
      expect(notes[0]!.inizio).toBe(addDays(today, 5));
      expect(invokeCommand).not.toHaveBeenCalledWith("vault.undo");
    } finally { close(); }
  });

  it("la barra che non si sposta a Base chiusa si disfa e lo dice con un avviso", async () => {
    notified.length = 0;
    const { host, notes, today, invokeCommand, release, mutating, close } = mount("timeline");
    try {
      await vi.waitFor(() => expect(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')).not.toBeNull());
      press(host.querySelector('.base-tl-row[data-doc="Opere/Nebbia.md"] .base-tl-track')!, { key: "ArrowRight", shiftKey: true });
      await mutating;
      // La fine cambia altrove: l'inizio passa, la fine no, e l'inizio si disfa.
      notes[0]!.fine = addDays(today, 9);
      close();
      release();
      await vi.waitFor(() => expect(failures()).toHaveLength(1));
      expect(failures()[0]!.message).toBe("«Nebbia» non si è spostata: La nota è cambiata: riprova.");
      expect(notes[0]!.inizio).toBe(today);
      expect(invokeCommand).not.toHaveBeenCalledWith("vault.undo");
    } finally { close(); }
  });
});
