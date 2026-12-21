// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import {
  DX_EQ_KEYS,
  createDocToggle,
  createEquationForm,
} from "./index";

describe("editors/documenti/forms (Piano 7 T11)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("createEquationForm inserisce simboli DX_EQ_KEYS, rifiuta formula vuota e applica su Invio", () => {
    const life = openLifetime();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const form = createEquationForm({
      initial: "",
      onSubmit,
      onCancel,
      lifetime: life,
    });
    document.body.append(form);

    expect(DX_EQ_KEYS).toHaveLength(12);
    // Formula vuota -> errore, non invia
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.querySelector<HTMLElement>(".of-err")?.hidden).toBe(false);

    // Clic sul tasto Frazione e Invio -> invia `\frac{a}{b}`
    form.querySelector<HTMLButtonElement>(".dx-eqb")?.click();
    const ta = form.querySelector<HTMLTextAreaElement>("textarea")!;
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onSubmit).toHaveBeenCalledWith("\\frac{a}{b}");

    // Interruttore standalone
    const onToggle = vi.fn();
    const sw = createDocToggle({ label: "Prova", checked: false, onChange: onToggle, lifetime: life });
    sw.button.click();
    expect(sw.checked()).toBe(true);
    expect(onToggle).toHaveBeenCalledWith(true);
    life.close();
  });
});
