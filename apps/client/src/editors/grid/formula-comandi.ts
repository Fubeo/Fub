// I pulsanti della barra della formula, come nel simulatore
// (`PLAN-ui/src/xlsx-edit.js`, `.xl-fxb` e `.xl-fxe`): «Inserisci funzione»
// sempre, «Annulla» e «Conferma» mentre si scrive. Non prendono il fuoco: lo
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
  private readonly editing: HTMLElement;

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
    this.editing = document.createElement("span");
    this.editing.className = "xl-fxe";
    this.editing.hidden = true;
    this.editing.append(no, ok);
    this.elements = [fn, this.editing];
    this.relabel();
  }

  setEditing(on: boolean): void {
    if (this.editing.hidden === on) this.editing.hidden = !on;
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
