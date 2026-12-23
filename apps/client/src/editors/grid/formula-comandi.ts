// I pulsanti della barra della formula, come nel simulatore
// (`PLAN-ui/src/xlsx-edit.js`, `.xl-fxb` e `.xl-fxe`): «Inserisci funzione»
// sempre; «Annulla» e «Conferma» pure, spenti finché non si scrive, come in
// Excel: comparendo sposterebbero il testo sotto il clic che apre la barra. Non prendono il fuoco: lo
// toglierebbero alla cella aperta, che a fuoco perso si conferma.
import { ensureOfficeIcons } from "../../kit/office-bar/icons";
import { iconEl } from "../../ui/icons";
import { XL_ATTR } from "./attrs-xlsx";
import { formulaAidText } from "./formula-aiuti-strings";

type FormulaButton = "fn" | "no" | "ok";

const BUTTONS: Readonly<Record<FormulaButton, { icon: string; text: Parameters<typeof formulaAidText>[0]; key: string }>> = {
  fn: { icon: "fx", text: "insertFunction", key: "Maiusc F3" },
  no: { icon: "close", text: "cancel", key: "Esc" },
  ok: { icon: "check", text: "confirm", key: "↵" },
};

export interface FormulaControlsOptions {
  /// Senza, «Inserisci funzione» non c'è (la scheda compatta della lavagna).
  readonly insertFunction: ((anchor: HTMLElement) => void) | null;
  readonly cancel: () => void;
  readonly confirm: () => void;
}

export class FormulaControls {
  readonly elements: readonly HTMLElement[];
  private readonly buttons: ReadonlyMap<FormulaButton, HTMLButtonElement>;

  constructor(options: FormulaControlsOptions, signal: AbortSignal) {
    ensureOfficeIcons();
    const button = (name: FormulaButton, run: (anchor: HTMLElement) => void): HTMLButtonElement => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = name === "fn" ? "gb xl-fxb" : "gb";
      el.dataset[XL_ATTR.fx] = name;
      const icon = iconEl(BUTTONS[name].icon);
      if (icon) el.append(icon);
      el.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
      el.addEventListener("click", () => run(el), { signal });
      return el;
    };
    const fn = button("fn", (anchor) => options.insertFunction?.(anchor));
    fn.hidden = options.insertFunction === null;
    const no = button("no", options.cancel);
    const ok = button("ok", options.confirm);
    this.buttons = new Map([["fn", fn], ["no", no], ["ok", ok]]);
    const ends = document.createElement("span");
    ends.className = "xl-fxe";
    ends.append(no, ok);
    this.elements = [fn, ends];
    this.setEditing(false);
    this.relabel();
  }

  setEditing(on: boolean): void {
    for (const name of ["no", "ok"] as const) {
      const button = this.buttons.get(name)!;
      if (button.disabled === on) button.disabled = !on;
    }
  }

  /// In sola lettura non si comincia una formula.
  setReadOnly(readOnly: boolean): void {
    this.buttons.get("fn")!.disabled = readOnly;
  }

  relabel(): void {
    for (const [name, el] of this.buttons) {
      const text = formulaAidText(BUTTONS[name].text);
      el.setAttribute("aria-label", text);
      el.dataset.tip = `${text}|${BUTTONS[name].key}`;
    }
  }
}
