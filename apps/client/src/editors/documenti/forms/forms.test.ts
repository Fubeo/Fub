// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import {
  DX_EQ_KEYS,
  createDocToggle,
  createEquationForm,
  createStyleForm,
  createStyleList,
  validateStyleDraft,
  type DocStyleDraft,
} from "./index";

function baseDraft(overrides: Partial<DocStyleDraft> = {}): DocStyleDraft {
  return {
    id: "h1",
    name: "Titolo 1",
    basedOn: "normal",
    nextStyle: "normal",
    font: "Caladea",
    sizePt: 20,
    bold: true,
    italic: false,
    caps: false,
    color: "",
    align: "left",
    spaceBeforePt: 12,
    spaceAfterPt: 6,
    lineSpacing: 1.15,
    indentLeftPt: 0,
    autoUpdate: false,
    ...overrides,
  };
}

describe("editors/documenti/forms (Piano 7 T11)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("createStyleList raggruppa per paragrafo/carattere/tabella e apre modifica o nuovo stile", () => {
    const life = openLifetime();
    const onSelect = vi.fn();
    const onEdit = vi.fn();
    const onNew = vi.fn();

    const el = createStyleList({
      styles: [
        { id: "normal", name: "Normale", kind: "paragraph", fontSizePt: 11 },
        { id: "emph", name: "Enfasi", kind: "character", italic: true },
        { id: "grid", name: "Griglia", kind: "table" },
      ],
      currentId: "normal",
      onSelect,
      onEditCurrent: onEdit,
      onCreateNew: onNew,
      lifetime: life,
    });
    document.body.append(el);

    expect(el.querySelectorAll(".sec")).toHaveLength(3);
    el.querySelector<HTMLButtonElement>('[data-style-id="emph"]')?.click();
    expect(onSelect).toHaveBeenCalledWith("emph");
    el.querySelector<HTMLButtonElement>('[data-style-action="edit"]')?.click();
    expect(onEdit).toHaveBeenCalledWith("normal");
    el.querySelector<HTMLButtonElement>('[data-style-action="new"]')?.click();
    expect(onNew).toHaveBeenCalledTimes(1);
    life.close();
  });

  it("validateStyleDraft e createStyleForm rifiutano nome vuoto, duplicato, auto-riferimento e misura fuori 1..1638 pt", () => {
    const existing = [
      { id: "normal", name: "Normale" },
      { id: "h1", name: "Titolo 1" },
    ];
    expect(validateStyleDraft(baseDraft({ name: "   " }), existing)).not.toBeNull();
    expect(validateStyleDraft(baseDraft({ name: "normale" }), existing)).not.toBeNull();
    expect(validateStyleDraft(baseDraft({ id: "h1", basedOn: "h1" }), existing)).not.toBeNull();
    expect(validateStyleDraft(baseDraft({ sizePt: 0 }), existing)).not.toBeNull();
    expect(validateStyleDraft(baseDraft({ sizePt: 2000 }), existing)).not.toBeNull();
    expect(validateStyleDraft(baseDraft({ sizePt: 1638 }), existing)).toBeNull();

    const life = openLifetime();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const form = createStyleForm({
      initial: baseDraft(),
      existingStyles: existing,
      onSubmit,
      onCancel,
      lifetime: life,
    });
    document.body.append(form);

    // Toggle data-auto
    const tog = form.querySelector<HTMLButtonElement>(".tog[data-auto]")!;
    tog.click();
    expect(tog.getAttribute("aria-checked")).toBe("true");

    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: "Titolo 1", autoUpdate: true }));

    form.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    life.close();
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
