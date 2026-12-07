// Modulo «Modifica stile» / «Nuovo stile» (`PLAN-ui/src/docx-cmd.js:90-145`, Piano 7 T11).
import { OF_INK } from "../../../kit/office-bar/palettes";
import type { Lifetime } from "../../../ui/lifetime";
import { formText } from "./strings";
import { createDocToggle } from "./toggle";

export type DocStyleAlign = "left" | "center" | "right" | "justify";

export interface DocStyleDraft {
  readonly id: string | null;
  readonly name: string;
  readonly basedOn: string | null;
  readonly nextStyle: string | null;
  readonly font: string;
  readonly sizePt: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly caps: boolean;
  readonly color: string;
  readonly align: DocStyleAlign;
  readonly spaceBeforePt: number;
  readonly spaceAfterPt: number;
  readonly lineSpacing: number;
  readonly indentLeftPt: number;
  readonly autoUpdate: boolean;
}

export interface DocStyleFormOptions {
  readonly initial: DocStyleDraft;
  readonly existingStyles: readonly { readonly id: string; readonly name: string }[];
  readonly fonts?: readonly string[];
  readonly onSubmit: (result: DocStyleDraft) => void;
  readonly onCancel: () => void;
  readonly lifetime: Lifetime;
}

export const MIN_STYLE_PT = 1;
export const MAX_STYLE_PT = 1638;

const DEFAULT_FONTS = ["Caladea", "Carlito", "Liberation Serif", "Liberation Sans", "Liberation Mono"] as const;

export function validateStyleDraft(
  draft: DocStyleDraft,
  existingStyles: readonly { readonly id: string; readonly name: string }[],
): string | null {
  const name = draft.name.trim();
  if (name.length === 0) return formText("errNameEmpty");
  const lower = name.toLowerCase();
  const duplicate = existingStyles.some(
    (s) => s.id !== draft.id && s.name.trim().toLowerCase() === lower,
  );
  if (duplicate) return formText("errNameDuplicate");
  if (draft.id !== null && draft.basedOn === draft.id) return formText("errSelfBased");
  if (!Number.isFinite(draft.sizePt) || draft.sizePt < MIN_STYLE_PT || draft.sizePt > MAX_STYLE_PT) {
    return formText("errSizeRange");
  }
  return null;
}

export function createStyleForm(opts: DocStyleFormOptions): HTMLElement {
  const { lifetime } = opts;
  const doc = document;

  let bold = opts.initial.bold;
  let italic = opts.initial.italic;
  let caps = opts.initial.caps;
  let color = opts.initial.color;
  let autoUpdate = opts.initial.autoUpdate;

  const form = doc.createElement("form");
  form.className = "of-form dx-stlf";
  form.setAttribute("role", "dialog");
  form.setAttribute("aria-label", formText("styleFormTitle"));

  const errEl = doc.createElement("p");
  errEl.className = "of-err";
  errEl.setAttribute("role", "alert");
  errEl.hidden = true;

  const makeField = (labelText: string, control: HTMLElement): HTMLLabelElement => {
    const lbl = doc.createElement("label");
    lbl.textContent = labelText;
    lbl.append(control);
    return lbl;
  };

  const nameIn = doc.createElement("input");
  nameIn.type = "text";
  nameIn.className = "of-in";
  nameIn.name = "name";
  nameIn.value = opts.initial.name;

  const basedOnSel = doc.createElement("select");
  basedOnSel.className = "of-in";
  basedOnSel.name = "basedOn";
  const noneOpt1 = doc.createElement("option");
  noneOpt1.value = "";
  noneOpt1.textContent = formText("none");
  basedOnSel.append(noneOpt1);
  for (const s of opts.existingStyles) {
    if (s.id === opts.initial.id) continue;
    const o = doc.createElement("option");
    o.value = s.id;
    o.textContent = s.name;
    basedOnSel.append(o);
  }
  basedOnSel.value = opts.initial.basedOn ?? "";

  const nextSel = doc.createElement("select");
  nextSel.className = "of-in";
  nextSel.name = "nextStyle";
  const noneOpt2 = doc.createElement("option");
  noneOpt2.value = "";
  noneOpt2.textContent = formText("none");
  nextSel.append(noneOpt2);
  for (const s of opts.existingStyles) {
    const o = doc.createElement("option");
    o.value = s.id;
    o.textContent = s.name;
    nextSel.append(o);
  }
  nextSel.value = opts.initial.nextStyle ?? "";

  const fontSel = doc.createElement("select");
  fontSel.className = "of-in";
  fontSel.name = "font";
  const fontChoices = [...new Set([...(opts.fonts ?? DEFAULT_FONTS), opts.initial.font])];
  for (const f of fontChoices) {
    const o = doc.createElement("option");
    o.value = f;
    o.textContent = f;
    fontSel.append(o);
  }
  fontSel.value = opts.initial.font;

  const sizeIn = doc.createElement("input");
  sizeIn.type = "number";
  sizeIn.className = "of-in";
  sizeIn.name = "sizePt";
  sizeIn.min = String(MIN_STYLE_PT);
  sizeIn.max = String(MAX_STYLE_PT);
  sizeIn.step = "0.5";
  sizeIn.value = String(opts.initial.sizePt);

  // Stile rapido B / I / Maiuscolo
  const flagsRow = doc.createElement("div");
  flagsRow.className = "dx-stlf-flags";
  const makeFlagBtn = (label: string, initial: boolean, onToggle: (v: boolean) => void) => {
    let active = initial;
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "gb";
    b.setAttribute("aria-pressed", String(active));
    b.textContent = label;
    lifetime.listen(b, "click", () => {
      active = !active;
      b.setAttribute("aria-pressed", String(active));
      onToggle(active);
    });
    return b;
  };
  flagsRow.append(
    makeFlagBtn(formText("bold"), bold, (v) => { bold = v; }),
    makeFlagBtn(formText("italic"), italic, (v) => { italic = v; }),
    makeFlagBtn(formText("caps"), caps, (v) => { caps = v; }),
  );

  // Colori rapidi (OF_INK prime 9 tinte + Automatico)
  const colorRow = doc.createElement("div");
  colorRow.className = "of-swg";
  colorRow.setAttribute("role", "group");
  colorRow.setAttribute("aria-label", formText("color"));
  const swatches: readonly [string, string][] = [
    ["", formText("autoColor")],
    ...OF_INK.slice(0, 9).map(([label, hex]): [string, string] => [hex, label]),
  ];
  const colorBtns: HTMLButtonElement[] = [];
  for (const [hex, label] of swatches) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = hex ? "of-sw" : "of-sw of-sw-none";
    b.dataset.col = hex;
    if (hex) b.style.setProperty("--c", hex);
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", String(color === hex));
    lifetime.listen(b, "click", () => {
      color = hex;
      for (const other of colorBtns) other.setAttribute("aria-pressed", String(other.dataset.col === hex));
    });
    colorBtns.push(b);
    colorRow.append(b);
  }

  const alignSel = doc.createElement("select");
  alignSel.className = "of-in";
  alignSel.name = "align";
  const aligns: readonly [DocStyleAlign, "alignLeft" | "alignCenter" | "alignRight" | "alignJustify"][] = [
    ["left", "alignLeft"],
    ["center", "alignCenter"],
    ["right", "alignRight"],
    ["justify", "alignJustify"],
  ];
  for (const [val, key] of aligns) {
    const o = doc.createElement("option");
    o.value = val;
    o.textContent = formText(key);
    alignSel.append(o);
  }
  alignSel.value = opts.initial.align;

  const sbIn = doc.createElement("input");
  sbIn.type = "number";
  sbIn.className = "of-in";
  sbIn.value = String(opts.initial.spaceBeforePt);

  const saIn = doc.createElement("input");
  saIn.type = "number";
  saIn.className = "of-in";
  saIn.value = String(opts.initial.spaceAfterPt);

  const lsIn = doc.createElement("input");
  lsIn.type = "number";
  lsIn.className = "of-in";
  lsIn.step = "0.05";
  lsIn.value = String(opts.initial.lineSpacing);

  const indIn = doc.createElement("input");
  indIn.type = "number";
  indIn.className = "of-in";
  indIn.value = String(opts.initial.indentLeftPt);

  const autoTog = createDocToggle({
    label: formText("autoUpdate"),
    checked: autoUpdate,
    dataAttr: "data-auto",
    onChange: (v) => { autoUpdate = v; },
    lifetime,
  });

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

  form.append(
    errEl,
    makeField(formText("name"), nameIn),
    makeField(formText("basedOn"), basedOnSel),
    makeField(formText("nextStyle"), nextSel),
    makeField(formText("font"), fontSel),
    makeField(formText("sizePt"), sizeIn),
    flagsRow,
    colorRow,
    makeField(formText("align"), alignSel),
    makeField(formText("spaceBefore"), sbIn),
    makeField(formText("spaceAfter"), saIn),
    makeField(formText("lineSpacing"), lsIn),
    makeField(formText("indentLeft"), indIn),
    autoTog.element,
    actions,
  );

  lifetime.listen(form, "submit", (e) => {
    e.preventDefault();
    const draft: DocStyleDraft = {
      id: opts.initial.id,
      name: nameIn.value.trim(),
      basedOn: basedOnSel.value || null,
      nextStyle: nextSel.value || null,
      font: fontSel.value,
      sizePt: Number(sizeIn.value),
      bold,
      italic,
      caps,
      color,
      align: alignSel.value as DocStyleAlign,
      spaceBeforePt: Math.max(0, Number(sbIn.value) || 0),
      spaceAfterPt: Math.max(0, Number(saIn.value) || 0),
      lineSpacing: Math.max(0.5, Number(lsIn.value) || 1),
      indentLeftPt: Math.max(0, Number(indIn.value) || 0),
      autoUpdate,
    };
    const problem = validateStyleDraft(draft, opts.existingStyles);
    if (problem) {
      errEl.textContent = problem;
      errEl.hidden = false;
      nameIn.setAttribute("aria-invalid", problem === formText("errSizeRange") ? "false" : "true");
      sizeIn.setAttribute("aria-invalid", problem === formText("errSizeRange") ? "true" : "false");
      return;
    }
    errEl.hidden = true;
    opts.onSubmit(draft);
  });

  lifetime.listen(form, "keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape") {
      e.preventDefault();
      opts.onCancel();
    }
  });

  return form;
}
