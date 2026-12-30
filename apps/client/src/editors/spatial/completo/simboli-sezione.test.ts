// @vitest-environment happy-dom
// La sezione «Simboli» di Risorse (`./simboli-sezione.ts`): la lista letta dal motore, la scelta che è
// anche il simbolo corrente, i pulsanti spenti finché manca ciò che serve, ogni pulsante col suo
// comando e i suoi valori, i non usati scelti nella lista e le librerie.

import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { librerieDi, nomiDi, problemaDelNome, sezioneSimboli, simboliDi, type SimboloCorrente } from "./simboli-sezione";

const vite: Lifetime[] = [];
afterEach(() => {
  while (vite.length > 0) vite.pop()!.close();
});

/// Un motore finto: la lista, i non usati, le librerie; i comandi si registrano.
function monta(numero = 0, simboli = [{ name: "Stella", instances: 2 }, { name: "Foglia", instances: 0 }]) {
  const leggi = vi.fn((id: string, valore: Readonly<Record<string, unknown>>): Promise<unknown> => {
    if (id === "symbol.list") return Promise.resolve({ symbols: simboli, current: null });
    if (id === "symbol.unused") return Promise.resolve({ names: ["Foglia"] });
    if (id === "symbol.libraries") return Promise.resolve({ libraries: [{ id: "frecce", name: "Frecce", category: "builtIn", count: 1 }] });
    if (id === "symbol.library") return Promise.resolve({ id: valore.library, name: "Frecce", symbols: [{ name: "Freccia 1" }] });
    return Promise.resolve(null);
  });
  const esegui = vi.fn((_id: string, _valori: Readonly<Record<string, unknown>>) => Promise.resolve(true));
  const corrente: SimboloCorrente = { nome: null };
  const corpo = document.createElement("div");
  document.body.append(corpo);
  const vita = openLifetime();
  vite.push(vita);
  sezioneSimboli({ leggi, esegui }, corrente).disegna({ corpo, sel: { numero, punti: [] }, vita, rileggi: () => undefined } as never);
  return { corpo, leggi, esegui, corrente };
}

function bottone(corpo: HTMLElement, testo: string): HTMLButtonElement {
  const trovato = [...corpo.querySelectorAll("button")].find((b) => b.textContent?.startsWith(testo));
  if (!trovato) throw new Error(`manca il pulsante «${testo}»`);
  return trovato;
}

function scrivi(corpo: HTMLElement, valore: string): void {
  const campo = corpo.querySelector("input") as HTMLInputElement;
  campo.value = valore;
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("le letture", () => {
  it("prendono solo le righe che si leggono", () => {
    expect(simboliDi({ symbols: [{ name: "A", instances: 3 }, { name: "" }, { instances: 1 }, { name: "B" }] })).toEqual([
      { nome: "A", istanze: 3 },
      { nome: "B", istanze: 0 },
    ]);
    expect(simboliDi(null)).toEqual([]);
    expect(nomiDi({ names: ["A", 3, ""] }, "names")).toEqual(["A"]);
    expect(nomiDi({ symbols: [{ name: "X" }, {}] }, "symbols")).toEqual(["X"]);
    expect(librerieDi({ libraries: [{ id: "a", name: "A", count: 4 }, { id: 3 }] })).toEqual([{ id: "a", nome: "A", quanti: 4 }]);
  });

  it("un nome vuoto o già di un altro simbolo non va; il suo stesso sì", () => {
    expect(problemaDelNome("  ", "A", [])).toBe("vuoto");
    expect(problemaDelNome("B", "A", [{ nome: "B", istanze: 0 }])).toBe("preso");
    expect(problemaDelNome("A", "A", [{ nome: "A", istanze: 0 }])).toBeNull();
  });
});

describe("la sezione", () => {
  it("mostra i simboli con le istanze; senza scelta i pulsanti di un simbolo sono spenti", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    expect(p.corpo.textContent).toContain("istanze: 2");
    expect(bottone(p.corpo, "Inserisci istanza").disabled).toBe(true);
    expect(bottone(p.corpo, "Elimina").disabled).toBe(true);
    // Senza oggetti scelti, Nuovo simbolo è spento e dice perché.
    expect(bottone(p.corpo, "Nuovo simbolo").disabled).toBe(true);
    expect(bottone(p.corpo, "Nuovo simbolo").title).toContain("oggetti");
  });

  it("scegliere un simbolo lo fa corrente, e i comandi partono col suo nome", async () => {
    const p = monta(1);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Stella").click();
    expect(p.corrente.nome).toBe("Stella");
    expect(bottone(p.corpo, "Stella").getAttribute("aria-pressed")).toBe("true");
    bottone(p.corpo, "Inserisci istanza").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.place", { name: "Stella" });
    bottone(p.corpo, "Ridefinisci").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.update", { name: "Stella" });
    bottone(p.corpo, "Sostituisci").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.replace", { name: "Stella" });
    bottone(p.corpo, "Seleziona le istanze").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.selectInstances", { name: "Stella" });
    bottone(p.corpo, "Duplica").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.duplicate", { name: "Stella" });
    bottone(p.corpo, "Elimina").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.delete", { name: "Stella" });
  });

  it("Modifica simbolo: il simbolo scelto passa dalle sue istanze, senza scelta valgono quelle del disegno", async () => {
    const p = monta(1);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Modifica simbolo").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.edit", {});
    bottone(p.corpo, "Stella").click();
    bottone(p.corpo, "Modifica simbolo").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.selectInstances", { name: "Stella" });
    await vi.waitFor(() => expect(p.esegui).toHaveBeenLastCalledWith("symbol.edit", {}));
    // Un simbolo senza istanze non si apre: il pulsante è spento e dice perché.
    bottone(p.corpo, "Foglia").click();
    expect(bottone(p.corpo, "Modifica simbolo").disabled).toBe(true);
    expect(bottone(p.corpo, "Modifica simbolo").title).toContain("istanz");
    // Due clic su un simbolo con istanze lo aprono.
    p.esegui.mockClear();
    // Il primo rifà la lista: il secondo cade sul pulsante nuovo.
    for (const detail of [1, 2]) bottone(p.corpo, "Stella").dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
    expect(bottone(p.corpo, "Stella").getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => expect(p.esegui.mock.calls).toEqual([["symbol.selectInstances", { name: "Stella" }], ["symbol.edit", {}]]));
  });

  it("Modifica simbolo senza oggetti né simbolo scelto è spento", async () => {
    const p = monta(0);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    expect(bottone(p.corpo, "Modifica simbolo").disabled).toBe(true);
  });

  it("Nuovo simbolo manda il nome scritto; un nome già preso resta un errore sotto il campo", async () => {
    const p = monta(2);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    scrivi(p.corpo, "Stella");
    bottone(p.corpo, "Nuovo simbolo").click();
    expect(p.esegui).not.toHaveBeenCalled();
    expect(p.corpo.textContent).toContain("C'è già un simbolo");
    scrivi(p.corpo, "Nuvola");
    bottone(p.corpo, "Nuovo simbolo").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.new", { name: "Nuvola" });
  });

  it("un comando rifiutato lascia il nome scritto e la scelta; uno andato li aggiorna", async () => {
    const p = monta(2);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    const nome = (): string => (p.corpo.querySelector("input") as HTMLInputElement).value;
    const scelto = (testo: string): string | null => bottone(p.corpo, testo).getAttribute("aria-pressed");
    /// Preme e aspetta la lista riletta dopo il comando.
    const premi = async (testo: string): Promise<void> => {
      const prima = p.leggi.mock.calls.length;
      bottone(p.corpo, testo).click();
      await vi.waitFor(() => expect(p.leggi.mock.calls.length).toBeGreaterThan(prima));
      await new Promise((fatto) => setTimeout(fatto));
    };
    bottone(p.corpo, "Stella").click();
    scrivi(p.corpo, "Nuvola");
    p.esegui.mockResolvedValue(false);
    for (const comando of ["Nuovo simbolo", "Rinomina", "Elimina"]) {
      await premi(comando);
      expect([comando, nome(), scelto("Stella"), p.corrente.nome]).toEqual([comando, "Nuvola", "true", "Stella"]);
    }
    p.esegui.mockResolvedValue(true);
    await premi("Nuovo simbolo");
    expect(nome()).toBe("");
    await premi("Elimina");
    expect([scelto("Stella"), p.corrente.nome]).toEqual(["false", null]);
  });

  it("se le istanze non si scelgono, Modifica simbolo non apre quelle di prima", async () => {
    const p = monta(1);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Stella").click();
    p.esegui.mockResolvedValue(false);
    bottone(p.corpo, "Modifica simbolo").click();
    await new Promise((fatto) => setTimeout(fatto));
    expect(p.esegui.mock.calls.map(([id]) => id)).toEqual(["symbol.selectInstances"]);
  });

  it("chi scrive il nome mentre arriva la lista non perde il campo; uscendo la lista è quella nuova", async () => {
    const simboli = [{ name: "Stella", instances: 2 }];
    const p = monta(1, simboli);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Interrompi collegamento").click();
    simboli.push({ name: "Luna", instances: 0 });
    const campo = p.corpo.querySelector("input") as HTMLInputElement;
    campo.focus();
    await vi.waitFor(() => expect(p.leggi).toHaveBeenCalledTimes(2));
    await new Promise((fatto) => setTimeout(fatto));
    expect(document.activeElement).toBe(campo);
    expect(p.corpo.textContent).not.toContain("Luna");
    campo.blur();
    expect(p.corpo.textContent).toContain("Luna");
  });

  it("dal campo a un pulsante della sezione la lista nuova arriva dopo il clic", async () => {
    const simboli = [{ name: "Stella", instances: 2 }];
    const p = monta(1, simboli);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Interrompi collegamento").click();
    simboli.push({ name: "Luna", instances: 0 });
    (p.corpo.querySelector("input") as HTMLInputElement).focus();
    await vi.waitFor(() => expect(p.leggi).toHaveBeenCalledTimes(2));
    await new Promise((fatto) => setTimeout(fatto));
    const b = bottone(p.corpo, "Interrompi collegamento");
    b.focus();
    expect(p.corpo.contains(b)).toBe(true);
    expect(p.corpo.textContent).not.toContain("Luna");
    b.click();
    expect(p.esegui).toHaveBeenCalledTimes(2);
    expect(p.corpo.textContent).toContain("Luna");
  });

  it("dalla tastiera il fuoco resta sul simbolo e sul pulsante premuti, anche se la lista si allunga", async () => {
    const simboli = [{ name: "Stella", instances: 2 }];
    const p = monta(1, simboli);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    const premi = (testo: string): void => {
      bottone(p.corpo, testo).focus();
      bottone(p.corpo, testo).click();
    };
    premi("Stella");
    expect(document.activeElement).toBe(bottone(p.corpo, "Stella"));
    simboli.unshift({ name: "Aquila", instances: 0 });
    premi("Duplica");
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Aquila"));
    expect(document.activeElement).toBe(bottone(p.corpo, "Duplica"));
  });

  it("Rinomina manda options con il nome nuovo; vuoto non parte", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Stella").click();
    bottone(p.corpo, "Rinomina").click();
    expect(p.esegui).not.toHaveBeenCalled();
    scrivi(p.corpo, "Stella grande");
    bottone(p.corpo, "Rinomina").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.options", { name: "Stella", newName: "Stella grande" });
  });

  it("Seleziona non usati sceglie quei simboli, ed Elimina li manda tutti", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Stella").click();
    bottone(p.corpo, "Foglia").dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    bottone(p.corpo, "Elimina").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.delete", { names: ["Stella", "Foglia"] });
    await vi.waitFor(() => expect(bottone(p.corpo, "Seleziona non usati").disabled).toBe(false));
    bottone(p.corpo, "Seleziona non usati").click();
    await vi.waitFor(() => expect(bottone(p.corpo, "Foglia").getAttribute("aria-pressed")).toBe("true"));
    expect(bottone(p.corpo, "Stella").getAttribute("aria-pressed")).toBe("false");
  });

  it("le librerie: la lista, una libreria, e un clic aggiunge il simbolo", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Librerie di simboli").click();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Frecce"));
    bottone(p.corpo, "Frecce").click();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Freccia 1"));
    expect(p.leggi).toHaveBeenCalledWith("symbol.library", { library: "frecce" });
    bottone(p.corpo, "Freccia 1").click();
    expect(p.esegui).toHaveBeenLastCalledWith("symbol.addFromLibrary", { library: "frecce", name: "Freccia 1" });
  });

  it("una lista chiesta prima e arrivata dopo non torna indietro", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    const risposte: ((valore: unknown) => void)[] = [];
    p.leggi.mockImplementation(() => new Promise((risolvi) => risposte.push(risolvi)));
    bottone(p.corpo, "Stella").click();
    bottone(p.corpo, "Duplica").click();
    bottone(p.corpo, "Duplica").click();
    await vi.waitFor(() => expect(risposte).toHaveLength(2));
    risposte[1]!({ symbols: [{ name: "Nuova", instances: 0 }] });
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Nuova"));
    risposte[0]!({ symbols: [{ name: "Vecchia", instances: 0 }] });
    await new Promise((fatto) => setTimeout(fatto, 0));
    expect(p.corpo.textContent).toContain("Nuova");
    expect(p.corpo.textContent).not.toContain("Vecchia");
  });

  it("se il motore non risponde lo dice, e non parla di simboli tutti usati o di librerie vuote", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    p.leggi.mockImplementation(() => Promise.resolve(null));
    bottone(p.corpo, "Seleziona non usati").click();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Il motore non risponde"));
    expect(p.corpo.textContent).not.toContain("Ogni simbolo è usato");
    // Scegliere un simbolo toglie il messaggio: quello dopo è nuovo.
    bottone(p.corpo, "Stella").click();
    expect(p.corpo.textContent).not.toContain("Il motore non risponde");
    bottone(p.corpo, "Librerie di simboli").click();
    await new Promise((fatto) => setTimeout(fatto, 0));
    expect(p.corpo.textContent).toContain("Il motore non risponde");
    expect(p.corpo.textContent).not.toContain("Non ci sono librerie");
  });

  it("una libreria che non si legge lo dice, e resta la lista", async () => {
    const p = monta();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Stella"));
    bottone(p.corpo, "Librerie di simboli").click();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Frecce"));
    p.leggi.mockImplementation(() => Promise.resolve(null));
    bottone(p.corpo, "Frecce").click();
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("Il motore non risponde"));
    expect(p.corpo.textContent).not.toContain("un clic aggiunge");
    expect(() => bottone(p.corpo, "Frecce")).not.toThrow();
  });

  it("un disegno senza simboli lo dice", async () => {
    const p = monta(0, []);
    await vi.waitFor(() => expect(p.corpo.textContent).toContain("non ha simboli"));
    expect(bottone(p.corpo, "Seleziona non usati").disabled).toBe(true);
  });
});
