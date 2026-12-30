// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { keepFieldHistory } from "./field-history";
import { KEPT_HISTORY, pressFieldHistory } from "./field-history-test-support";

afterEach(() => { document.body.replaceChildren(); });

/// Un riquadro che si tiene i tasti, con `html` dentro.
function keeping(html: string, before?: (event: KeyboardEvent) => void): HTMLElement {
  const box = document.createElement("div");
  box.innerHTML = html;
  box.addEventListener("keydown", (event) => {
    before?.(event);
    keepFieldHistory(event);
    event.stopPropagation();
  });
  document.body.append(box);
  return box;
}
const UNTOUCHED = { steps: [], prevented: [false, false], reached: 0 };

describe("annulla e ripeti di un campo che si tiene i tasti", () => {
  it("muove la pila di un campo di testo", () => {
    for (const html of ["<input>", '<input type="number">', "<textarea></textarea>"]) {
      expect(pressFieldHistory(keeping(html).firstElementChild!), html).toEqual(KEPT_HISTORY);
    }
  });

  it("lascia stare un pulsante, un campo in sola lettura e un editor ricco là dentro", () => {
    for (const html of ["<button></button>", "<input readonly>", '<input type="checkbox">', '<div contenteditable="true"></div>']) {
      expect(pressFieldHistory(keeping(html).firstElementChild!), html).toEqual(UNTOUCHED);
    }
  });

  it("vale per un testo modificabile che ascolta da sé i suoi tasti", () => {
    const text = keeping("");
    text.contentEditable = "true";
    expect(pressFieldHistory(text)).toEqual(KEPT_HISTORY);
  });

  it("non ripassa su un tasto che qualcuno ha già preso, né a metà di una composizione", () => {
    const taken = keeping("<input>", (event) => event.preventDefault());
    expect(pressFieldHistory(taken.firstElementChild!)).toEqual({ steps: [], prevented: [true, true], reached: 0 });
    const input = keeping("<input>").firstElementChild!;
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, isComposing: true, bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("se il browser non ha niente da annullare il tasto non è consumato", () => {
    const input = keeping("<input>").firstElementChild!;
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
