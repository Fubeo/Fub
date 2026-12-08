// Modulo editor delle equazioni (`PLAN-ui/src/docx-cmd.js:318-345`, Piano 7 T11).
import type { Lifetime } from "../../../ui/lifetime";
import { formText } from "./strings";

export interface DocEquationKey {
  readonly label: string;
  readonly insert: string;
  readonly name: string;
  readonly isFraction?: boolean;
}

/** Tastiera dei simboli di `PLAN-ui/src/docx-cmd.js:318` (`DX_EQ_KEYS`). */
export const DX_EQ_KEYS: readonly DocEquationKey[] = [
  { label: "a/b", insert: "\\frac{a}{b}", name: "Frazione", isFraction: true },
  { label: "x²", insert: "^{2}", name: "Esponente" },
  { label: "xᵢ", insert: "_{i}", name: "Pedice" },
  { label: "√", insert: "\\sqrt{x}", name: "Radice" },
  { label: "∑", insert: "\\sum_{i} ", name: "Somma" },
  { label: "∫", insert: "\\int ", name: "Integrale" },
  { label: "π", insert: "\\pi ", name: "Pi greco" },
  { label: "×", insert: "\\times ", name: "Per" },
  { label: "±", insert: "\\pm ", name: "Più o meno" },
  { label: "≤", insert: "\\le ", name: "Minore o uguale" },
  { label: "≥", insert: "\\ge ", name: "Maggiore o uguale" },
  { label: "∞", insert: "\\infty ", name: "Infinito" },
] as const;

export interface DocEquationFormOptions {
  readonly initial: string;
  readonly onInput?: (source: string) => void;
  readonly onSubmit: (source: string) => void;
  readonly onCancel: () => void;
  readonly lifetime: Lifetime;
}

export function createEquationForm(opts: DocEquationFormOptions): HTMLElement {
  const { lifetime } = opts;
  const doc = document;

  const form = doc.createElement("form");
  form.className = "of-form dx-eqf";
  form.setAttribute("role", "dialog");
  form.setAttribute("aria-label", formText("eqTitle"));

  const errEl = doc.createElement("p");
  errEl.className = "of-err";
  errEl.setAttribute("role", "alert");
  errEl.hidden = true;

  const lbl = doc.createElement("label");
  lbl.textContent = formText("eqLabel");

  const ta = doc.createElement("textarea");
  ta.className = "of-in dx-eqi";
  ta.rows = 2;
  ta.spellcheck = false;
  ta.value = opts.initial;
  lbl.append(ta);

  const keysEl = doc.createElement("div");
  keysEl.className = "dx-eqk";
  keysEl.setAttribute("role", "group");
  keysEl.setAttribute("aria-label", formText("eqSymbols"));

  for (const key of DX_EQ_KEYS) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "dx-eqb";
    btn.dataset.ins = key.insert;
    btn.setAttribute("aria-label", key.name);
    btn.dataset.tip = key.name;
    if (key.isFraction) {
      const fr = doc.createElement("span");
      fr.className = "dx-eqfr";
      const a = doc.createElement("i");
      a.textContent = "a";
      const b = doc.createElement("i");
      b.className = "dx-eqfr-den";
      b.textContent = "b";
      fr.append(a, b);
      btn.append(fr);
    } else {
      btn.textContent = key.label;
    }
    lifetime.listen(btn, "click", () => {
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.value = `${ta.value.slice(0, start)}${key.insert}${ta.value.slice(end)}`;
      const pos = start + key.insert.length;
      ta.selectionStart = pos;
      ta.selectionEnd = pos;
      errEl.hidden = true;
      opts.onInput?.(ta.value);
      ta.focus();
    });
    keysEl.append(btn);
  }

  const note = doc.createElement("p");
  note.className = "of-note";
  note.textContent = formText("eqHint", { a: "a", b: "b" });

  const actions = doc.createElement("div");
  actions.className = "of-form-act";
  const cancelBtn = doc.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "of-btn";
  cancelBtn.textContent = formText("cancel");
  lifetime.listen(cancelBtn, "click", () => opts.onCancel());

  const saveBtn = doc.createElement("button");
  saveBtn.type = "submit";
  saveBtn.className = "of-btn of-btn-pri";
  saveBtn.textContent = formText("save");
  actions.append(cancelBtn, saveBtn);

  form.append(errEl, lbl, keysEl, note, actions);

  const commit = (): void => {
    const src = ta.value.trim();
    if (!src) {
      errEl.textContent = formText("eqEmpty");
      errEl.hidden = false;
      ta.setAttribute("aria-invalid", "true");
      return;
    }
    errEl.hidden = true;
    ta.removeAttribute("aria-invalid");
    opts.onSubmit(src);
  };

  lifetime.listen(ta, "input", () => {
    errEl.hidden = true;
    opts.onInput?.(ta.value);
  });
  lifetime.listen(ta, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === "Enter" && !ke.shiftKey) {
      ke.preventDefault();
      commit();
    } else if (ke.key === "Escape") {
      ke.preventDefault();
      opts.onCancel();
    }
  });
  lifetime.listen(form, "submit", (e) => {
    e.preventDefault();
    commit();
  });

  return form;
}
