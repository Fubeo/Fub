// I segni di una riga dell'albero degli oggetti: il lucchetto e l'occhio
// sbarrato, coi suggerimenti di ciò che farebbero. Stanno qui perché
// `objects.ts` non cresca oltre il suo tetto.

import { t } from "../strings";
import { iconEl } from "../../../ui/icons";
import type { TreeToggle } from "./objects";

/// Un segno della riga: il lucchetto o l'occhio sbarrato.
export function signOf(what: TreeToggle): HTMLElement {
  const sign = document.createElement("span");
  sign.className = "draw-object-sign";
  sign.dataset.sign = what;
  const svg = iconEl(what === "lock" ? "draw-lock" : "draw-hidden");
  if (svg !== null) sign.append(svg);
  return sign;
}

/// Il suggerimento di un segno che si tocca: che cosa farebbe.
export function signTitle(sign: HTMLElement, on: boolean, toggles: boolean, what: TreeToggle): void {
  const title = !toggles ? "" : t(what === "lock" ? (on ? "draw.unlock" : "draw.lock") : on ? "draw.show" : "draw.hide");
  if (sign.title !== title) sign.title = title;
  sign.toggleAttribute("data-on", on);
}
