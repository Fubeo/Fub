// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingPreview } from "../../../host/contract";
import { press } from "../../../kit/testing";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import {
  apriFinestra,
  INTERVALLO_ANTEPRIMA_MS,
  type EsitoComando,
  type FinestraOpzioni,
  type ModuloFinestra,
  type ValoreCampo,
} from "./finestre";

/// Una chiamata di `esegui` che aspetta la sua risposta.
interface Chiamata {
  readonly valori: Readonly<Record<string, ValoreCampo>>;
  readonly anteprima: boolean;
  readonly risolvi: (esito: EsitoComando) => void;
}

const MODULO: ModuloFinestra = {
  campi: [
    { nome: "distanza", tipo: "numero" },
    { nome: "giunzioni", tipo: "scelta", valori: ["vivo", "arrotondato", "smussato"] },
    { nome: "limite", tipo: "numero", min: 1, max: 9 },
  ],
};

const ANTEPRIMA: DrawingPreview = { shape: null, matrix: null, marquee: null, overlays: [] };
const VUOTO: EsitoComando = { anteprima: null, rifiuto: null };

let vita: Lifetime;
let chiamate: Chiamata[];
/// Ciò che la finestra ha messo sul foglio, in ordine.
let foglio: (DrawingPreview | null)[];
let opener: HTMLButtonElement;
let numeroProva = 0;

/// Il comando finto: ogni chiamata resta in attesa finché il test non risponde.
const esegui = (valori: Readonly<Record<string, ValoreCampo>>, anteprima: boolean) =>
  new Promise<EsitoComando>((risolvi) => {
    chiamate.push({ valori, anteprima, risolvi });
  });

function opzioni(extra: Partial<FinestraOpzioni> = {}): FinestraOpzioni {
  return {
    id: `tracciato.sposta.${++numeroProva}`,
    titolo: "Sposta tracciato",
    descrizione: "Un tracciato nuovo, parallelo a quello scelto.",
    azione: "Sposta",
    campi: { distanza: "Spostamento", giunzioni: "Giunzioni", limite: "Limite angolo vivo" },
    scelte: { giunzioni: { vivo: "Angolo vivo", arrotondato: "Arrotondato", smussato: "Smussato" } },
    unita: { distanza: "px", limite: "×" },
    iniziali: { distanza: 6, giunzioni: "arrotondato", limite: 4 },
    vita,
    sulFoglio: (anteprima) => foglio.push(anteprima),
    ...extra,
  };
}

/// Lascia lavorare le promesse già risolte, senza far scorrere il tempo.
async function settle(): Promise<void> {
  for (let step = 0; step < 8; step++) await Promise.resolve();
}

const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>(".kit-dialog.draw-effect-dialog");
const action = (id: string): HTMLButtonElement => dialog()!.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)!;
const numberInputs = (): HTMLInputElement[] => [...dialog()!.querySelectorAll<HTMLInputElement>(".kit-number-input")];
const commits = (): Chiamata[] => chiamate.filter((call) => !call.anteprima);

/// Scrive e fa prendere il valore al campo, perdendo il fuoco: non conferma la
/// finestra, come farebbe un Invio.
function typeAndCommit(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new FocusEvent("blur"));
}

/// Scrive e preme Invio: il campo prende il valore, e la finestra conferma.
function typeAndEnter(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  press(input, "Enter");
}

/// Il campo numerico `index` (0 la distanza, 1 il limite) e il suo errore.
const errorOf = (index: number): string | null | undefined =>
  numberInputs()[index]?.closest(".kit-number")?.querySelector(".kit-number-error")?.textContent;

/// Apre la finestra, con una famiglia già pronta, e aspetta che la forma ci sia.
async function open(extra: Partial<FinestraOpzioni> = {}, pronto: Promise<unknown> = Promise.resolve(), modulo = MODULO) {
  const result = apriFinestra(modulo, pronto, esegui, opzioni(extra));
  await settle();
  return { result };
}

beforeEach(() => {
  vi.useFakeTimers();
  vita = openLifetime();
  chiamate = [];
  foglio = [];
  opener = document.createElement("button");
  opener.textContent = "apri";
  document.body.append(opener);
});

afterEach(() => {
  vita.close();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("il caricamento e l'errore", () => {
  it("mentre la famiglia arriva dice che sta preparando, con OK spento", async () => {
    const pronto = new Promise<void>(() => {});
    void apriFinestra(MODULO, pronto, esegui, opzioni());
    await settle();
    expect(dialog()!.querySelector('.kit-form-note[role="status"]')?.textContent).toBe(
      "Sto preparando questa funzione: la prima volta ci vuole un momento.",
    );
    expect(dialog()!.getAttribute("aria-busy")).toBe("true");
    expect(action("ok").disabled).toBe(true);
    expect(action("retry").hidden).toBe(true);
    expect(chiamate).toHaveLength(0);
  });

  it("con NoMemory dice la memoria piena, e Riprova rifà la promessa", async () => {
    const riprova = vi.fn(() => Promise.resolve());
    void apriFinestra(MODULO, Promise.reject("no_memory"), esegui, opzioni({ riprova }));
    await settle();
    expect(dialog()!.querySelector(".kit-form-error")?.textContent).toContain("la memoria dei motori è piena");
    expect(action("retry").hidden).toBe(false);
    action("retry").click();
    await settle();
    expect(riprova).toHaveBeenCalledTimes(1);
    expect(numberInputs()).toHaveLength(2);
    expect(action("ok").disabled).toBe(false);
  });

  it("senza una promessa per rifarla, Riprova non c'è", async () => {
    void apriFinestra(MODULO, Promise.reject("altro"), esegui, opzioni());
    await settle();
    expect(dialog()!.querySelector(".kit-form-error")?.textContent).toBe("Non riesco a preparare questa funzione. Riprova.");
    expect(action("retry").hidden).toBe(true);
  });
});

describe("l'anteprima", () => {
  it("parte appena la forma è pronta, e col fuoco sul primo campo", async () => {
    await open();
    expect(chiamate).toHaveLength(1);
    expect(chiamate[0]!.anteprima).toBe(true);
    expect(chiamate[0]!.valori).toEqual({ distanza: 6, giunzioni: "arrotondato", limite: 4 });
    expect(document.activeElement).toBe(numberInputs()[0]);
  });

  it("parte al più ogni 120 ms, col valore dell'ultimo momento", async () => {
    await open();
    expect(chiamate).toHaveLength(1);
    typeAndCommit(numberInputs()[0]!, "7");
    typeAndCommit(numberInputs()[0]!, "8");
    expect(chiamate).toHaveLength(1);
    vi.advanceTimersByTime(INTERVALLO_ANTEPRIMA_MS);
    await settle();
    expect(chiamate).toHaveLength(2);
    expect(chiamate[1]!.valori.distanza).toBe(8);
    expect(chiamate[1]!.anteprima).toBe(true);
  });

  it("un esito vecchio si butta: vale solo l'ultima anteprima mandata", async () => {
    await open();
    typeAndCommit(numberInputs()[0]!, "7");
    vi.advanceTimersByTime(INTERVALLO_ANTEPRIMA_MS);
    await settle();
    const vecchia = chiamate[1]!;
    typeAndCommit(numberInputs()[0]!, "8");
    vi.advanceTimersByTime(INTERVALLO_ANTEPRIMA_MS);
    await settle();
    expect(chiamate).toHaveLength(3);
    chiamate[2]!.risolvi({ anteprima: ANTEPRIMA, rifiuto: null });
    await settle();
    vecchia.risolvi({ anteprima: { ...ANTEPRIMA, marquee: [0, 0, 1, 1] }, rifiuto: null });
    await settle();
    expect(foglio).toEqual([ANTEPRIMA]);
  });

  it("un'anteprima che arriva dopo Annulla si butta, e il foglio si pulisce", async () => {
    const { result } = await open();
    action("cancel").click();
    expect(await result).toBe(false);
    chiamate[0]!.risolvi({ anteprima: ANTEPRIMA, rifiuto: null });
    await settle();
    expect(foglio[foglio.length - 1]).toBeNull();
    expect(foglio).not.toContain(ANTEPRIMA);
  });

  it("con la casella spenta non manda anteprime e toglie quella sul foglio", async () => {
    await open();
    const casella = dialog()!.querySelector<HTMLInputElement>('.kit-form-check input[type="checkbox"]')!;
    casella.checked = false;
    casella.dispatchEvent(new Event("change", { bubbles: true }));
    expect(foglio[foglio.length - 1]).toBeNull();
    typeAndCommit(numberInputs()[0]!, "9");
    vi.advanceTimersByTime(INTERVALLO_ANTEPRIMA_MS * 3);
    await settle();
    expect(chiamate.filter((call) => call.anteprima)).toHaveLength(1);
  });

  it("con NoPreview la casella «Anteprima» non c'è più", async () => {
    await open();
    chiamate[0]!.risolvi({ anteprima: null, rifiuto: "no_preview" });
    await settle();
    const labels = [...dialog()!.querySelectorAll(".kit-form-check")].map((label) => label.textContent);
    expect(labels).not.toContain("Anteprima");
  });
});

describe("OK, Annulla, Esc e Invio", () => {
  it("OK manda il comando una volta sola, chiude con true e ricorda i valori", async () => {
    const id = "tracciato.sposta.memoria";
    const { result } = await open({ id });
    typeAndCommit(numberInputs()[0]!, "5");
    action("ok").click();
    action("ok").click();
    await settle();
    expect(commits()).toHaveLength(1);
    expect(commits()[0]!.valori.distanza).toBe(5);
    commits()[0]!.risolvi(VUOTO);
    expect(await result).toBe(true);
    expect(dialog()).toBeNull();

    // La volta dopo, nella stessa sessione, la finestra riprende i valori di prima.
    chiamate = [];
    await open({ id });
    expect(numberInputs()[0]!.value).toBe("5");
  });

  const SCRITTE: ModuloFinestra = { campi: [
    { nome: "prefisso", tipo: "testo", facoltativo: true },
    { nome: "nota", tipo: "testo", facoltativo: true },
    { nome: "davanti", tipo: "sino" },
    { nome: "lato", tipo: "scelta", valori: ["sinistra", "destra"] },
  ] };
  const parole = { campi: { prefisso: "Prefisso", nota: "Nota", davanti: "Davanti", lato: "Lato" }, scelte: {}, unita: {}, iniziali: { davanti: false, lato: "sinistra" } };

  it("un testo facoltativo che l'oggetto ha già, svuotato, si toglie", async () => {
    await open({ ...parole, dalDisegno: { prefisso: "€ " } }, undefined, SCRITTE);
    const [prefisso] = dialog()!.querySelectorAll<HTMLInputElement>('input[type="text"]');
    expect(prefisso!.value).toBe("€ ");
    typeAndCommit(prefisso!, "");
    action("ok").click();
    await settle();
    // La nota, che l'oggetto non ha, resta fuori.
    expect(commits()[0]!.valori).toEqual({ prefisso: "", davanti: false, lato: "sinistra" });
  });

  it("con `soloLetti` ciò che l'oggetto non ha non viene da un altro, e non si manda", async () => {
    const id = "grafico.tipo";
    const primo = await open({ ...parole, id, soloLetti: true, dalDisegno: { davanti: true, lato: "destra" } }, undefined, SCRITTE);
    action("ok").click();
    await settle();
    expect(commits()[0]!.valori).toEqual({ davanti: true, lato: "destra" });
    commits()[0]!.risolvi(VUOTO);
    expect(await primo.result).toBe(true);

    chiamate = [];
    await open({ ...parole, id, soloLetti: true, dalDisegno: { prefisso: "" } }, undefined, SCRITTE);
    const casella = dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(casella.checked).toBe(false);
    casella.click();
    action("ok").click();
    await settle();
    // La casella toccata va; il lato, che nessuno ha toccato, resta com'è nel disegno.
    expect(commits()[0]!.valori).toEqual({ davanti: true });
  });

  it("Annulla chiude con false senza mandare il comando", async () => {
    const { result } = await open();
    action("cancel").click();
    expect(await result).toBe(false);
    expect(commits()).toHaveLength(0);
  });

  it("Esc è Annulla", async () => {
    const { result } = await open();
    press(dialog()!, "Escape");
    expect(await result).toBe(false);
    expect(commits()).toHaveLength(0);
  });

  it("Invio in un campo conferma, come OK", async () => {
    const { result } = await open();
    typeAndEnter(numberInputs()[0]!, "4");
    await settle();
    expect(commits()).toHaveLength(1);
    commits()[0]!.risolvi(VUOTO);
    expect(await result).toBe(true);
  });

  it("il fuoco torna dove era quando la finestra si chiude", async () => {
    opener.focus();
    const { result } = await open();
    expect(document.activeElement).not.toBe(opener);
    action("cancel").click();
    await result;
    expect(document.activeElement).toBe(opener);
  });

  it("un comando rifiutato con NoMemory lo dice con Riprova, e Riprova lo rimanda", async () => {
    const { result } = await open();
    action("ok").click();
    await settle();
    commits()[0]!.risolvi({ anteprima: null, rifiuto: "no_memory" });
    await settle();
    expect(dialog()!.querySelector(".kit-form-error")?.textContent).toContain("la memoria dei motori è piena");
    expect(action("retry").hidden).toBe(false);
    action("retry").click();
    await settle();
    expect(commits()).toHaveLength(2);
    commits()[1]!.risolvi(VUOTO);
    expect(await result).toBe(true);
  });
});

describe("gli argomenti rifiutati dal motore (`bad_args`)", () => {
  it("OK con valori che il motore non prende: la sua frase nella finestra, senza Riprova, e la finestra resta aperta", async () => {
    const { result } = await open();
    action("ok").click();
    await settle();
    commits()[0]!.risolvi({ anteprima: null, rifiuto: null, argomenti: "Il raggio deve essere più piccolo del lato." });
    await settle();
    expect(dialog()).not.toBeNull();
    expect(dialog()!.querySelector(".kit-form-error")?.textContent).toBe("Il raggio deve essere più piccolo del lato.");
    expect(action("retry").hidden).toBe(true);
    // Si cambia e si riprova con OK: la finestra manda di nuovo, e chiude.
    action("ok").click();
    await settle();
    expect(commits()).toHaveLength(2);
    commits()[1]!.risolvi(VUOTO);
    expect(await result).toBe(true);
  });
});

describe("il valore di partenza", () => {
  it("con 0 sotto il minimo, OK è spento fin dall'apertura, e il campo dice il limite accanto a sé", async () => {
    apriFinestra(
      { campi: [{ nome: "width", tipo: "numero", min: 0.01 }] },
      Promise.resolve(),
      esegui,
      opzioni({ campi: { width: "Larghezza" }, scelte: {}, unita: { width: "px" }, iniziali: { width: 0 } }),
    );
    await settle();
    expect(numberInputs()[0]!.getAttribute("aria-invalid")).toBe("true");
    expect(errorOf(0)).toBe("Scrivi un numero di almeno 0.01.");
    expect(action("ok").disabled).toBe(true);
    // Con anteprima accesa, un campo in errore non manda anteprime.
    expect(chiamate.filter((call) => call.anteprima)).toHaveLength(0);
    // Una misura vera riaccende OK.
    typeAndCommit(numberInputs()[0]!, "100");
    await settle();
    expect(errorOf(0)).toBe("");
    expect(action("ok").disabled).toBe(false);
  });
});

describe("i limiti e la chiusura", () => {
  it("un numero fuori dai limiti non si prende, dice il limite, e OK è spento", async () => {
    await open();
    const limite = numberInputs()[1]!;
    typeAndCommit(limite, "12");
    await settle();
    expect(errorOf(1)).toBe("Scrivi un numero fra 1 e 9.");
    expect(errorOf(0)).toBe("");
    expect(action("ok").disabled).toBe(true);
    typeAndCommit(limite, "3");
    await settle();
    expect(action("ok").disabled).toBe(false);
  });

  it("il disegno chiuso chiude la finestra, senza mandare il comando", async () => {
    const { result } = await open();
    vita.close();
    expect(await result).toBe(false);
    expect(dialog()).toBeNull();
    expect(commits()).toHaveLength(0);
    expect(foglio[foglio.length - 1]).toBeNull();
  });

  it("la finestra porta il nome del comando e la sua azione, ed è un dialogo con l'anteprima", async () => {
    await open();
    expect(dialog()!.getAttribute("role")).toBe("dialog");
    expect(dialog()!.querySelector(".kit-dialog-title")?.textContent).toBe("Sposta tracciato");
    expect(action("ok").textContent).toBe("Sposta");
    expect(document.querySelector(".kit-dialog-scrim")?.hasAttribute("data-preview")).toBe(true);
  });
});

describe("un numero che segue una casella", () => {
  const MISURA: ModuloFinestra = {
    campi: [
      { nome: "width", tipo: "numero", min: 0.001 },
      { nome: "height", tipo: "numero", min: 0.001 },
      { nome: "proportional", tipo: "sino" },
    ],
  };

  it("con «Proporzionale» l'altezza è spenta e non si manda; senza, torna", async () => {
    void apriFinestra(MISURA, Promise.resolve(), esegui, opzioni({ id: "addon.arrange.size", iniziali: { width: 100, height: 50, proportional: false } }));
    await settle();
    const height = numberInputs()[1]!;
    const casella = dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(height.disabled).toBe(false);

    // Un'altezza sbagliata non ferma OK quando segue la larghezza.
    typeAndCommit(height, "0");
    await vi.advanceTimersByTimeAsync(0);
    expect(action("ok").disabled).toBe(true);
    casella.click();
    expect(height.disabled).toBe(true);
    expect(action("ok").disabled).toBe(false);
    await vi.advanceTimersByTimeAsync(INTERVALLO_ANTEPRIMA_MS);
    expect(chiamate[chiamate.length - 1]!.valori).toEqual({ width: 100, proportional: true });

    casella.click();
    expect(height.disabled).toBe(false);
    expect(action("ok").disabled).toBe(true);
    casella.click();
    action("ok").click();
    await settle();
    expect(commits().map((call) => call.valori)).toEqual([{ width: 100, proportional: true }]);
  });
});

describe("il campo colore", () => {
  const COLORE: ModuloFinestra = { campi: [{ nome: "color", tipo: "colore" }] };

  it("mostra il colore di partenza nel pozzo e manda quello scelto col selettore", async () => {
    const result = apriFinestra(COLORE, Promise.resolve(), esegui, opzioni({ campi: { color: "Colore" }, iniziali: { color: "#112233" } }));
    await settle();
    const pozzo = dialog()!.querySelector<HTMLButtonElement>(".kit-color-well-button")!;
    expect(pozzo.getAttribute("aria-label")).toContain("Colore");
    expect(dialog()!.querySelector(".kit-text-input, textarea")).toBeNull();
    pozzo.click();
    const codice = document.querySelector<HTMLInputElement>(".kit-color-popover .kit-color-input")!;
    codice.value = "#ABCDEF";
    codice.dispatchEvent(new Event("change"));
    await settle();
    action("ok").click();
    await settle();
    expect(commits()).toHaveLength(1);
    expect(commits()[0]!.valori).toEqual({ color: "#abcdef" });
    commits()[0]!.risolvi(VUOTO);
    await expect(result).resolves.toBe(true);
  });

  it("un valore di partenza che non è un colore parte dal nero, senza trasparenza", async () => {
    const result = apriFinestra(COLORE, Promise.resolve(), esegui, opzioni({ iniziali: { color: "nessuno" } }));
    await settle();
    action("ok").click();
    await settle();
    expect(commits()[0]!.valori).toEqual({ color: "#000000" });
    commits()[0]!.risolvi(VUOTO);
    await expect(result).resolves.toBe(true);
  });
});
