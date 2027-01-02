// @vitest-environment happy-dom
//
// Il conto di ciò che si è scritto e nessuno ha confermato.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { typedForms, watchTyped, type TypedWatch } from "./typed";

let root: HTMLElement;
let field: HTMLInputElement;
let watch: TypedWatch;

beforeEach(() => {
  root = document.createElement("div");
  field = document.createElement("input");
  field.name = "nome";
  root.append(field);
  document.body.append(root);
  watch = watchTyped(root, () => "Modulo");
  field.focus();
});

afterEach(() => {
  watch.stop();
  document.body.replaceChildren();
});

const type = (value: string): void => {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
const holds = (): boolean => typedForms().some((form) => form.holds());

describe("un campo in cui si è scritto", () => {
  it("tiene il testo finché è diverso da quello di partenza", () => {
    type("bozza");
    expect(holds()).toBe(true);
    type("");
    expect(holds()).toBe(false);
    type("altra");
    expect(holds()).toBe(true);
  });

  it("tornato com'era, un valore messo dal programma non conta come scritto", () => {
    type("bozza");
    type("");
    field.value = "messo dal programma";
    expect(holds()).toBe(false);
  });

  it("rifatto da un ridisegno conta ancora, col suo valore di partenza", () => {
    type("bozza");
    const again = document.createElement("input");
    again.name = "nome";
    again.value = "bozza";
    field.replaceWith(again);
    expect(holds()).toBe(true);
    again.value = "";
    expect(holds()).toBe(false);
  });

  it("tolto con la sua riga, non passa il suo valore di partenza alla riga dopo", () => {
    const next = document.createElement("input");
    next.name = "nome";
    next.value = "riga dopo";
    root.append(next);
    type("bozza");
    field.remove();
    expect(holds()).toBe(false);
  });

  it("anche dopo un ridisegno, la riga tolta non passa niente alla riga dopo", () => {
    const row = (value: string): HTMLInputElement => {
      const input = document.createElement("input");
      input.name = "nome";
      input.value = value;
      return input;
    };
    root.append(row("riga dopo"));
    type("bozza");
    const again = row("bozza");
    root.replaceChildren(again, row("riga dopo"));
    expect(holds()).toBe(true);
    again.remove();
    expect(holds()).toBe(false);
  });
});
