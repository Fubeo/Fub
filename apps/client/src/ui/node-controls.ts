// I controlli di un campo dei nodi dichiarativi (`node.ts`), riconciliati sul
// posto invece che rifatti: attributi, valore, opzioni di un `select` e la
// scelta di un gruppo di radio. Stanno qui perché non chiamano niente del
// disegno dei nodi: `node.ts` li usa e basta.
import type { UiOption } from "../host/contract";

/// Un attributo che c'è o non c'è: `null` lo toglie.
///
/// La differenza si vede solo al riuso — un campo che perde il segnaposto e se
/// lo tiene scritto sotto suggerisce quello di un altro nodo — ed è la ragione
/// per cui non basta assegnare la proprietà quando c'è.
export function attribute(el: HTMLElement, name: string, value: string | null): void {
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/// Il valore del provider, senza sovrascrivere chi sta scrivendo.
///
/// Chi ha le dita sul campo ha ragione: il valore nuovo lo vedrà al prossimo
/// giro, quando avrà smesso — e intanto l'azione manda ciò che c'è davvero.
export function writeValue(control: HTMLInputElement | HTMLTextAreaElement, v: string): void {
  if (document.activeElement !== control && control.value !== v) control.value = v;
}

/// Le opzioni di un `select`, riconciliate invece che rifatte.
///
/// Un'opzione in più o in meno non ricostruisce il campo: prima lo faceva —
/// `update` tornava `false` appena l'elenco cambiava — e un `select` che
/// perdeva il fuoco a ogni cambio di opzioni è la stessa cosa che il §2.8
/// esiste per non fare.
export function options(select: HTMLSelectElement, options: UiOption[], value: string[]): void {
  while (select.options.length > options.length) select.remove(select.options.length - 1);
  options.forEach((option, i) => {
    const opt = select.options[i] ?? select.appendChild(document.createElement("option"));
    opt.value = option.value;
    opt.textContent = option.label;
  });
  if (document.activeElement === select) return;
  for (const opt of Array.from(select.options)) opt.selected = value.includes(opt.value);
}

export interface RadioReconciliation {
  /// Ultimo valore arrivato dal provider. È quello da applicare quando il
  /// controllo non è più in mano all'utente.
  providerValue: string | null;
  /// Una scelta locale non ancora confermata dal provider. Un rerender può
  /// quindi portare ancora il valore precedente senza cancellare la scelta.
  pendingValue: string | null;
  listenersInstalled: boolean;
}

export const radioReconciliation = new WeakMap<HTMLElement, RadioReconciliation>();

export function applyRadioValue(el: HTMLElement, value: string | null): void {
  for (const input of el.querySelectorAll<HTMLInputElement>("input[type=radio]")) {
    input.checked = value !== null && input.value === value;
  }
}

export function installRadioReconciliation(el: HTMLElement, state: RadioReconciliation): void {
  if (state.listenersInstalled) return;
  state.listenersInstalled = true;
  // `change` is the point at which the browser has applied the user's choice.
  // Keep that choice until the provider acknowledges it or the group blurs.
  el.addEventListener("change", () => {
    state.pendingValue = el.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value ?? null;
  });
  // `focusout` bubbles and carries the next focus target. Moving between two
  // radios in the same group must not reconcile in the middle of the move.
  el.addEventListener("focusout", (event) => {
    const related = (event as FocusEvent).relatedTarget;
    if (related instanceof Node && el.contains(related)) return;
    state.pendingValue = null;
    applyRadioValue(el, state.providerValue);
  });
}
