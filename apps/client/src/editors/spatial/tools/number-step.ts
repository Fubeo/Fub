// Il campo numerico del pannello Design come passo della finestra
// (`.setting-step`, lo stesso delle Impostazioni e del Design di Excalidraw):
// meno, il numero, l'unità, più. I due pulsanti non prendono il fuoco: da
// tastiera il numero si cambia con le frecce, come prima (T22 di
// `piano/cornice-disegno`).

import { iconEl } from "../../../ui/icons";
import { t } from "../strings";

/// Il passo attorno a `input` e a `unit`; i pulsanti portano in
/// `data-step` di quanto cambiano il numero.
export function numberStep(input: HTMLInputElement, unit: HTMLElement): HTMLElement {
  const box = document.createElement("div");
  box.className = "setting-step draw-properties-step";
  input.classList.add("setting-step-input");
  unit.className = "setting-step-unit draw-properties-unit";
  // Le icone del prototipo (`ic('minus', 14)`, `ic('plus', 14)`); il segno
  // scritto se l'icona manca.
  const button = (delta: number, name: string, glyph: string): HTMLButtonElement => {
    const one = document.createElement("button");
    one.type = "button";
    one.className = "setting-step-btn";
    one.tabIndex = -1;
    one.dataset.step = String(delta);
    const figure = iconEl(name);
    if (figure === null) one.textContent = glyph;
    else {
      figure.setAttribute("width", "14");
      figure.setAttribute("height", "14");
      one.append(figure);
    }
    return one;
  };
  box.append(button(-1, "minus", "−"), input, unit, button(1, "plus", "+"));
  return box;
}

/// I pulsanti del passo che contiene `input`, al numero di adesso: spenti se
/// il campo non si scrive o il numero è già al suo limite, col nome del campo.
/// Un campo spento (`off`) è più chiaro; uno che si legge soltanto no.
export function syncNumberStep(input: HTMLInputElement, label: string, state: { readonly value: number | null; readonly min?: number; readonly max?: number; readonly disabled?: boolean }): void {
  const box = input.closest<HTMLElement>(".draw-properties-step");
  if (box === null) return;
  const { value, min, max } = state;
  box.toggleAttribute("data-off", state.disabled === true);
  for (const one of box.querySelectorAll<HTMLButtonElement>(".setting-step-btn")) {
    const up = Number(one.dataset.step) > 0;
    one.setAttribute("aria-label", t(up ? "draw.properties.step.more" : "draw.properties.step.less", { what: label }));
    const limit = up ? max : min;
    one.disabled = input.readOnly || (value !== null && limit !== undefined && (up ? value >= limit : value <= limit));
  }
}
