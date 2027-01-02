// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePropertyTypes } from "./kind";
import { byKeyboard, closeDay, key, mount, openDay, popover, row, settle, text, type, valueOf } from "./editors-test-support";
import { loadLazyParts } from "../../../../../../ui/lazy-part";
import "../../../../../../i18n/strings";

// I pezzi che arrivano con un `import()` (`ui/lazy-part.ts`) qui ci sono già,
// come dopo il riscaldamento: i gesti si guardano col loro codice.
beforeAll(loadLazyParts);

// Gli editor delle persone e della Relazione: i nomi che la testata propone,
// scritti come si scelgono.
beforeEach(openDay);
afterEach(closeDay);

describe("le persone", () => {
  const people = async (text: string) => ["Anna Rossi", "Bruno Neri", "Carla Bianchi"].filter((name) => name.toLowerCase().includes(text.toLowerCase()));

  it("da tastiera: la ricerca, ↓ e Invio mettono una persona; il valore è un elenco di link", async () => {
    const { view } = mount("---\npersone:\n  - \"[[Anna Rossi]]\"\n---\nTesto", { searchPeople: people });
    expect(row(view, "persone").dataset.kind).toBe("people");
    expect(valueOf(view, "persone").textContent).toBe("ARAnna Rossi");
    byKeyboard(view, "persone");
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    expect(document.activeElement).toBe(input);
    type(input, "bru");
    await Promise.resolve();
    await Promise.resolve();
    const options = () => [...popover().querySelectorAll<HTMLElement>("[role=option]")];
    expect(options().map((option) => option.textContent)).toEqual(["BNBruno Neri", "Aggiungi «bru»"]);
    key(input, "Enter");
    expect(text(view)).toBe("---\npersone:\n  - \"[[Anna Rossi]]\"\n  - \"[[Bruno Neri]]\"\n---\nTesto");
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("col puntatore: un clic toglie chi c'è; un nome che la ricerca non trova si aggiunge come link", async () => {
    const { view } = mount("---\npersone: [\"[[Anna Rossi]]\", \"[[Bruno Neri]]\"]\n---\n", { searchPeople: people });
    valueOf(view, "persone").click();
    await Promise.resolve();
    const option = (label: string) => [...popover().querySelectorAll<HTMLElement>("[role=option]")].find((element) => element.textContent?.includes(label))!;
    option("Anna Rossi").click();
    expect(text(view)).toBe("---\npersone: [\"[[Bruno Neri]]\"]\n---\n");
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    type(input, "Dario Verdi");
    await Promise.resolve();
    option("Aggiungi «Dario Verdi»").click();
    expect(text(view)).toBe("---\npersone: [\"[[Bruno Neri]]\", \"[[Dario Verdi]]\"]\n---\n");
  });

  it("Invio mentre la ricerca è in volo aspetta la sua risposta: non prende chi si vedeva prima", async () => {
    const answers: ((names: string[]) => void)[] = [];
    const slow = (): Promise<string[]> => new Promise((done) => { answers.push(done); });
    const source = "---\npersone: [\"[[Dario]]\"]\n---\n";
    const { view } = mount(source, { searchPeople: slow });
    byKeyboard(view, "persone");
    answers[0]!(["Anna Rossi", "Bruno Neri"]);
    await settle();
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    type(input, "bru");
    key(input, "Enter");
    expect(text(view)).toBe(source);
    answers[1]!(["Bruno Neri"]);
    await settle();
    expect(text(view)).toBe("---\npersone: [\"[[Dario]]\", \"[[Bruno Neri]]\"]\n---\n");

    // Un nome che non si trova si mostra, e non si aggiunge da sé.
    type(input, "Zoe");
    key(input, "Enter");
    answers[2]!([]);
    await settle();
    expect(text(view)).not.toContain("Zoe");
    key(input, "Enter");
    expect(text(view)).toContain("[[Zoe]]");
  });

  it("una ricerca che non riesce non lascia le persone del testo di prima", async () => {
    const { view } = mount("---\npersone: [\"[[Dario]]\"]\n---\n", {
      searchPeople: async (wanted: string) => { if (wanted) throw new Error("rotto"); return ["Anna Rossi"]; },
    });
    byKeyboard(view, "persone");
    await settle();
    type(popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!, "bru");
    await settle();
    expect([...popover().querySelectorAll("[role=option]")].map((each) => each.textContent)).toEqual(["Aggiungi «bru»"]);
  });

  describe("dichiarata Persone nel registro", () => {
    const types = parsePropertyTypes(JSON.stringify({ version: 1, types: { persone: "people" } }));
    // La sorgente di «@»: i documenti della cartella delle persone.
    const docs = async (text: string) => ["Persone/Anna Bianchi.md", "Persone/Bruno Neri.md"].filter((doc) => doc.toLowerCase().includes(text.toLowerCase()));

    it("un link solo è una persona scelta: la pastiglia, la spunta, e l'aggiunta fa un elenco", async () => {
      const { view } = mount("---\npersone: \"[[Persone/Anna Bianchi]]\"\n---\n", { propertyTypes: () => types, searchPeople: docs });
      expect(row(view, "persone").dataset.kind).toBe("people");
      expect(valueOf(view, "persone").querySelector(".cm-fub-prop-avatar")?.textContent).toBe("AB");
      expect(valueOf(view, "persone").textContent).toBe("ABAnna Bianchi");
      valueOf(view, "persone").click();
      await Promise.resolve();
      await Promise.resolve();
      const options = [...popover().querySelectorAll<HTMLElement>("[role=option]")];
      // La persona già scelta non torna due volte dalla ricerca.
      expect(options.map((option) => [option.textContent, option.getAttribute("aria-selected")])).toEqual([
        ["✓ABAnna Bianchi", "true"],
        ["BNBruno Neri", "false"],
      ]);
      options[1]!.click();
      expect(text(view)).toBe("---\npersone: [\"[[Persone/Anna Bianchi]]\", \"[[Persone/Bruno Neri]]\"]\n---\n");
      // Senza la cartella delle persone il piede dice soltanto che è una nota.
      expect(popover().querySelector(".cm-fub-prop-foot")?.textContent).toBe("Una persona è una nota del vault: il valore è un link.");
    });

    it("vuota: la ricerca propone le persone col nome, e la scelta scrive il link per percorso", async () => {
      const { view } = mount("---\npersone:\n---\nTesto", { propertyTypes: () => types, searchPeople: docs, peopleFolder: () => "Persone" });
      expect(row(view, "persone").dataset.kind).toBe("people");
      valueOf(view, "persone").click();
      const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
      expect(input.placeholder).toBe("Cerca una persona…");
      expect(popover().querySelector(".cm-fub-prop-foot")?.textContent).toBe("Una persona è una nota della cartella Persone: il valore è un link.");
      type(input, "bru");
      await Promise.resolve();
      await Promise.resolve();
      expect([...popover().querySelectorAll<HTMLElement>("[role=option]")].map((option) => option.textContent)).toEqual(["BNBruno Neri", "Aggiungi «bru»"]);
      key(input, "Enter");
      expect(text(view)).toBe("---\npersone: [\"[[Persone/Bruno Neri]]\"]\n---\nTesto");
    });

    it("un valore che non è una persona (un numero) resta testo, segnato", () => {
      const { view } = mount("---\npersone: 3\n---\n", { propertyTypes: () => types });
      expect(row(view, "persone").dataset.kind).toBe("text");
    });
  });
});

describe("la Relazione (T35)", () => {
  it("Invio mentre la ricerca è in volo aspetta: lega la nota scritta, non quella che si vedeva prima", async () => {
    const answers: ((found: typeof notes) => void)[] = [];
    const relations = { ...port(), search: () => new Promise<typeof notes>((done) => { answers.push(done); }) };
    const { view } = mount("---\nlibri: []\n---\n", { propertyTypes: () => types, relations });
    byKeyboard(view, "libri");
    answers[0]!(notes);
    await settle();
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    type(input, "ubik");
    key(input, "Enter");
    answers[1]!([notes[2]!]);
    await settle();
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Ubik]]\"]\n---\n");
  });

  const notes = [
    { doc: "Libri/Dune.md", link: "[[Libri/Dune]]" },
    { doc: "Libri/Solaris.md", link: "[[Libri/Solaris]]" },
    { doc: "Libri/Ubik.md", link: "[[Libri/Ubik]]" },
  ];
  const types = parsePropertyTypes(JSON.stringify({ version: 1, types: { libri: "relation" }, targets: { libri: "Libri" } }));
  const port = (opened: string[] = [], asked: unknown[] = []) => ({
    search: async (text: string, target: unknown) => {
      asked.push(target);
      return notes.filter((note) => note.doc.toLowerCase().includes(text.toLowerCase()));
    },
    create: async (name: string) => ({ doc: `Libri/${name}.md`, link: `[[Libri/${name}]]` }),
    open: (link: string) => { opened.push(link); },
  });
  const options = () => [...popover().querySelectorAll<HTMLElement>("[role=option]")];

  it("si legge come i nomi delle note, e il nome apre la nota", () => {
    const opened: string[] = [];
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\", \"[[Solaris|Il pianeta]]\"]\n---\n", { propertyTypes: () => types, relations: port(opened) });
    expect(row(view, "libri").dataset.kind).toBe("relation");
    expect(valueOf(view, "libri").textContent).toBe("Dune, Il pianeta");
    valueOf(view, "libri").querySelector<HTMLElement>(".cm-fub-prop-rel")!.click();
    expect(opened).toEqual(["[[Libri/Dune]]"]);
    expect(document.querySelector(".cm-fub-prop-popover")).toBeNull();
    key(valueOf(view, "libri"), "Enter", { altKey: true });
    expect(opened).toEqual(["[[Libri/Dune]]", "[[Libri/Dune]]"]);
  });

  it("un link solo scritto come testo è una Relazione: `tipo` mostra il nome, non il testo grezzo", () => {
    const { view } = mount("---\ntipo: \"[[Tipi/Libro]]\"\n---\n", { relations: port() });
    expect(row(view, "tipo").dataset.kind).toBe("relation");
    expect(valueOf(view, "tipo").textContent).toBe("Libro");
  });

  it("da tastiera: la ricerca nel bersaglio, ↓ e Invio legano una nota; il valore è un elenco di link", async () => {
    const asked: unknown[] = [];
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\"]\n---\nTesto", { propertyTypes: () => types, relations: port([], asked) });
    byKeyboard(view, "libri");
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    expect(document.activeElement).toBe(input);
    await settle();
    expect(asked[0]).toEqual({ kind: "folder", path: "Libri" });
    expect(options().map((option) => option.getAttribute("aria-selected"))).toEqual(["false", "true", "false", "false"]);
    type(input, "sol");
    await settle();
    expect(options().map((option) => option.textContent)).toEqual(["Note", "SolarisLibri", "Crea «sol»in «Libri», legata qui"]);
    key(input, "Enter");
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Dune]]\", \"[[Libri/Solaris]]\"]\n---\nTesto");
  });

  it("con un conflitto da risolvere, cercare un'altra nota non toglie «Scrivi la mia»", async () => {
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\"]\n---\n", { propertyTypes: () => types, relations: port() });
    valueOf(view, "libri").click();
    await settle();
    const doc = text(view);
    view.dispatch({ changes: { from: doc.indexOf("Dune"), to: doc.indexOf("Dune") + 4, insert: "Ubik" } });
    options().find((element) => element.textContent?.includes("Solaris"))!.click();
    const note = popover().querySelector<HTMLElement>(".cm-fub-prop-note")!;
    expect(note.querySelector(".cm-fub-prop-note-action")).not.toBeNull();
    type(popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!, "ub");
    await settle();
    expect(note.hidden).toBe(false);
    note.querySelector<HTMLElement>(".cm-fub-prop-note-action")!.click();
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Dune]]\", \"[[Libri/Solaris]]\"]\n---\n");
  });

  it("col puntatore: un clic toglie una nota legata; un nome che non c'è si crea e si lega", async () => {
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\", \"[[Libri/Ubik]]\"]\n---\n", { propertyTypes: () => types, relations: port() });
    valueOf(view, "libri").click();
    await settle();
    const option = (label: string) => options().find((element) => element.textContent?.includes(label))!;
    option("Dune").click();
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Ubik]]\"]\n---\n");
    const input = popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!;
    type(input, "Neuromante");
    await settle();
    expect(popover().querySelector(".cm-fub-prop-empty")!.hasAttribute("hidden")).toBe(true);
    option("Crea «Neuromante»").click();
    await settle();
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Ubik]]\", \"[[Libri/Neuromante]]\"]\n---\n");
  });

  it("una nota che non si crea lo dice con la specie dell'errore, e il valore non cambia", async () => {
    const refusing = { ...port(), create: async (): Promise<never> => { throw { kind: "conflict", message: "il registro è cambiato" }; } };
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\"]\n---\n", { propertyTypes: () => types, relations: refusing });
    valueOf(view, "libri").click();
    await settle();
    type(popover().querySelector<HTMLInputElement>(".cm-fub-prop-search input")!, "Neuromante");
    await settle();
    options().find((element) => element.textContent?.includes("Crea «Neuromante»"))!.click();
    await vi.waitFor(() => expect(popover().querySelector<HTMLElement>(".cm-fub-prop-note")!.hidden).toBe(false));
    expect(popover().querySelector(".cm-fub-prop-note")!.textContent).toBe("La nota «Neuromante» non è stata creata: nel frattempo è cambiato");
    expect(text(view)).toBe("---\nlibri: [\"[[Libri/Dune]]\"]\n---\n");
  });

  it("il bersaglio senza note lo dice; un link solo resta un link solo", async () => {
    const empty = { search: async () => [], open: () => {} };
    const { view } = mount("---\nautore: \"[[Mario]]\"\n---\n", { relations: empty });
    valueOf(view, "autore").click();
    await settle();
    const option = (label: string) => options().find((element) => element.textContent?.includes(label))!;
    option("Mario").click();
    expect(text(view)).toBe("---\nautore:\n---\n");
    // Niente di legato, niente trovato: il riquadro lo dice.
    const said = popover().querySelector<HTMLElement>(".cm-fub-prop-empty")!;
    expect(said.hidden).toBe(false);
    expect(said.textContent).toBe("Il vault non ha ancora note: scrivi un nome per crearne una");
  });

  it("in sola lettura il nome è un link che apre la nota, e il valore non si modifica", () => {
    const opened: string[] = [];
    const { view } = mount("---\nlibri: [\"[[Libri/Dune]]\"]\n---\n", { readOnly: true, propertyTypes: () => types, relations: port(opened) });
    const link = valueOf(view, "libri").querySelector<HTMLAnchorElement>("a.cm-fub-prop-rel")!;
    link.click();
    expect(opened).toEqual(["[[Libri/Dune]]"]);
    expect(document.querySelector(".cm-fub-prop-popover")).toBeNull();
  });

  it("cento note legate stanno tutte nel riquadro, spuntate", async () => {
    const many = Array.from({ length: 100 }, (_, i) => `"[[Libri/N${i}]]"`).join(", ");
    const { view } = mount(`---\nlibri: [${many}]\n---\n`, { propertyTypes: () => types, relations: port() });
    expect(valueOf(view, "libri").querySelectorAll(".cm-fub-prop-rel")).toHaveLength(100);
    valueOf(view, "libri").click();
    await settle();
    expect(options().filter((option) => option.getAttribute("aria-selected") === "true")).toHaveLength(100);
  });
});
