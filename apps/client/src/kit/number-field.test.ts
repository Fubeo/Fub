// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accessibleName } from "../ui/a11y-check";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { numberField, SCRUB_PX, type NumberFieldOptions } from "./number-field";
import { listenerLedger, pointer, press, WEBKIT_COMPOSING } from "./testing";

let life: Lifetime;
let commits: number[];
let previews: number[];

function field(extra: Partial<NumberFieldOptions> = {}) {
  const made = numberField({
    label: "Larghezza",
    value: 120,
    unit: "mm",
    units: { mm: 1, cm: 10 },
    places: 1,
    language: "it",
    mixedText: "Misto",
    problem: (problem) => `non va: ${problem}`,
    onCommit: (value) => {
      commits.push(value);
    },
    onPreview: (value) => previews.push(value),
    lifetime: life,
    ...extra,
  });
  document.body.append(made.element);
  return made;
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  life = openLifetime();
  commits = [];
  previews = [];
});

afterEach(() => {
  life.close();
  document.body.replaceChildren();
});

describe("il campo numerico del kit", () => {
  it("confirm prende ciò che è scritto come lasciare il campo, e dice perché non l'ha preso", () => {
    const made = field();
    const input = made.element.querySelector("input")!;
    expect(made.confirm()).toBeNull();
    expect(commits).toEqual([]);
    type(input, "300");
    expect(made.confirm()).toBeNull();
    expect(commits).toEqual([300]);
    type(input, "tre");
    expect(made.confirm()).toMatch(/^non va: /);
    type(input, "");
    expect(made.confirm()).toBeNull();
    expect(commits).toEqual([300]);
  });

  it("è uno spinbutton col nome, il valore e l'unità detti", () => {
    const { input, element } = field();
    expect(input.getAttribute("role")).toBe("spinbutton");
    expect(accessibleName(input)).toBe("Larghezza");
    expect(input.value).toBe("120");
    expect(input.getAttribute("aria-valuenow")).toBe("120");
    expect(input.getAttribute("aria-valuetext")).toBe("120 mm");
    expect(element.querySelector(".kit-number-unit")?.textContent).toBe("mm");
  });

  it("Invio conferma i calcoli e le unità, Esc torna a prima", () => {
    const { input } = field();
    type(input, "2cm + 5");
    press(input, "Enter");
    expect(commits).toEqual([25]);
    expect(input.value).toBe("25");
    type(input, "40");
    press(input, "Escape");
    expect(input.value).toBe("25");
    expect(commits).toEqual([25]);
    // Il fuoco che se ne va conferma.
    input.focus();
    type(input, "50%");
    input.blur();
    expect(commits).toEqual([25]);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("Invio ed Esc che chiudono una composizione restano del metodo d'immissione", () => {
    const { input } = field();
    type(input, "40");
    press(input, "Enter", { isComposing: true });
    press(input, "Enter", WEBKIT_COMPOSING);
    press(input, "Escape", WEBKIT_COMPOSING);
    expect(commits).toEqual([]);
    expect(input.value).toBe("40");
    press(input, "Enter");
    expect(commits).toEqual([40]);
  });

  it("ciò che non si legge resta scritto e dice perché", () => {
    const { input, element } = field({ relative: true });
    type(input, "3 in");
    press(input, "Enter");
    expect(commits).toEqual([]);
    expect(input.value).toBe("3 in");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const error = element.querySelector<HTMLElement>(".kit-number-error")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe("non va: unit");
    expect(input.getAttribute("aria-describedby")).toBe(error.id);
    type(input, "50%");
    press(input, "Enter");
    expect(commits).toEqual([60]);
    expect(error.hidden).toBe(true);
  });

  it("le frecce cambiano di un passo, dieci con Maiuscolo e un decimo con Alt, dentro i limiti", () => {
    const { input } = field({ max: 131 });
    press(input, "ArrowUp");
    press(input, "ArrowUp", { shiftKey: true });
    press(input, "ArrowDown", { altKey: true });
    press(input, "ArrowUp", { shiftKey: true });
    expect(commits).toEqual([121, 131, 130.9, 131]);
    expect(input.value).toBe("131");
  });

  it("un rifiuto di chi chiama lascia il valore di prima", () => {
    const { input, value } = field({ onCommit: () => "la tavola è bloccata" });
    type(input, "90");
    press(input, "Enter");
    expect(value()).toBe(120);
    expect(input.value).toBe("90");
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("con onClear il vuoto confermato si prende; senza, è un errore", () => {
    let svuotati = 0;
    const libero = field({ onClear: () => void svuotati++ });
    type(libero.input, " ");
    press(libero.input, "Enter");
    expect(svuotati).toBe(1);
    expect(libero.value()).toBeNull();
    expect(libero.input.getAttribute("aria-invalid")).toBeNull();
    expect(commits).toEqual([]);
    const rifiutato = field({ onClear: () => "serve un trattino" });
    type(rifiutato.input, "");
    press(rifiutato.input, "Enter");
    expect(rifiutato.value()).toBe(120);
    expect(rifiutato.input.getAttribute("aria-invalid")).toBe("true");
    const obbligato = field();
    type(obbligato.input, "");
    press(obbligato.input, "Enter");
    expect(obbligato.value()).toBe(120);
    expect(obbligato.input.getAttribute("aria-invalid")).toBe("true");
  });

  it("misto: vuoto, dice «Misto», e le frecce non hanno da dove partire", () => {
    const { input, element } = field({ value: null });
    expect(input.value).toBe("");
    expect(input.placeholder).toBe("Misto");
    expect(input.getAttribute("aria-valuetext")).toBe("Misto");
    expect(input.hasAttribute("aria-valuenow")).toBe(false);
    press(input, "ArrowUp");
    expect(commits).toEqual([]);
    expect(element.querySelector(".kit-number-error")?.textContent).toBe("non va: mixed");
    type(input, "10");
    press(input, "Enter");
    expect(commits).toEqual([10]);
  });

  it("l'etichetta si tira: anteprime durante il gesto, una conferma al rilascio", () => {
    const { element, input } = field({ places: 0 });
    const label = element.querySelector<HTMLElement>(".kit-number-label")!;
    label.dispatchEvent(pointer("pointerdown", { clientX: 100 }));
    expect(element.classList.contains("scrubbing")).toBe(true);
    label.dispatchEvent(pointer("pointermove", { clientX: 100 + SCRUB_PX * 3 }));
    label.dispatchEvent(pointer("pointermove", { clientX: 100 + SCRUB_PX * 5, shiftKey: true }));
    expect(previews).toEqual([123, 170]);
    expect(input.value).toBe("170");
    expect(commits).toEqual([]);
    label.dispatchEvent(pointer("pointerup", { clientX: 100 + SCRUB_PX * 5 }));
    expect(commits).toEqual([170]);
    expect(element.classList.contains("scrubbing")).toBe(false);
    // Un gesto interrotto torna al valore confermato.
    label.dispatchEvent(pointer("pointerdown", { clientX: 0 }));
    label.dispatchEvent(pointer("pointermove", { clientX: SCRUB_PX * 2 }));
    label.dispatchEvent(pointer("pointercancel", { clientX: SCRUB_PX * 2 }));
    expect(input.value).toBe("170");
    expect(previews[previews.length - 1]).toBe(170);
    expect(commits).toEqual([170]);
  });

  it("setValue non tocca ciò che si sta scrivendo", () => {
    const made = field();
    made.focus();
    type(made.input, "9");
    made.setValue(80);
    expect(made.input.value).toBe("9");
    made.input.blur();
    expect(commits).toEqual([9]);
    made.setValue(80);
    expect(made.input.value).toBe("80");
  });

  it("un testo non preso resta col suo errore finché l'oggetto è lo stesso, poi se ne va", () => {
    const made = field();
    type(made.input, "trecento e");
    press(made.input, "Enter");
    expect(made.input.getAttribute("aria-invalid")).toBe("true");
    made.setValue(80, true);
    expect([made.input.value, made.input.getAttribute("aria-invalid")]).toEqual(["trecento e", "true"]);
    expect(made.draft()).toEqual(expect.any(String));
    // Esc dà il valore di adesso, non quello di quando si scriveva.
    press(made.input, "Escape");
    expect([made.input.value, made.input.getAttribute("aria-invalid"), made.draft()]).toEqual(["80", null, null]);
    type(made.input, "81");
    expect(made.draft()).toBe(81);
    // Il valore è diventato quello scritto: niente in sospeso.
    made.setValue(81, true);
    expect(made.draft()).toBeNull();
    // Un altro oggetto: il suo valore, e nessun errore di prima.
    type(made.input, "boh");
    press(made.input, "Enter");
    made.setValue(5);
    expect([made.input.value, made.input.getAttribute("aria-invalid"), made.draft()]).toEqual(["5", null, null]);
    expect(made.element.querySelector<HTMLElement>("[role=alert], .kit-number-error, .kit-field-error")?.hidden ?? true).toBe(true);
  });

  it("chiudere la vita toglie gli ascolti", () => {
    const ledger = listenerLedger(document, window);
    const made = field();
    life.close();
    type(made.input, "1");
    press(made.input, "Enter");
    expect(commits).toEqual([]);
    expect(ledger()).toBe(0);
  });
});
