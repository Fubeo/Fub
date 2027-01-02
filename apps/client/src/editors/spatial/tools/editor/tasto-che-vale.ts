// Il tasto che vale adesso per un comando dell'editor. Nel Completo col motore
// attivo i tasti sono quelli di VectorCraft (`docs/product/drawing-keys.md`): un
// pulsante, un menu o l'elenco dei tasti mostra quello che fa partire il comando
// davvero, e niente se non ce n'è uno. Senza motore valgono i tasti di Fub.

import { ariaBinding, displayBinding } from "../../../../ui/commands";
import type { EditorContext } from "./context";

type ConMotore = Pick<EditorContext, "completoMotore">;

/// I tasti dell'editor di Fub che col motore restano com'erano
/// (`vault-images.ts`, `vistaComeVectorCraft`).
const RESTANO: ReadonlySet<string> = new Set([
  "Mod-z", "Mod-Shift-z", "Mod-y", "Mod-c", "Mod-x", "Mod-v", "Mod-Shift-v", "Delete", "Escape", "Shift-F10",
]);

/// Lo stesso comando della vista, che col motore ha un altro tasto.
const ALTRO_TASTO: Readonly<Record<string, string>> = {
  "Mod-0": "Mod-1",
  "Shift-1": "Mod-Alt-0",
  "#": "Mod-'",
  "%": "Mod-Shift-'",
  "Mod-/": "Mod-Shift-/",
};

/// Un tasto: la sua forma di Fub (`Mod-g`) e come si legge.
export interface TastoCheVale {
  readonly tasto: string;
  readonly scritta: string;
}

/// Il motore c'è e i suoi tasti valgono.
export function tastiDelMotore(ctx: ConMotore): boolean {
  return ctx.completoMotore?.()?.conMotore?.() === true;
}

/// Il tasto che vale adesso per il comando che Fub lega a `tasto`; `comando` è
/// il suo pari nel motore, se ne ha uno. `null` se nessun tasto lo fa partire.
export function tastoCheVale(ctx: ConMotore, tasto: string, comando?: string): TastoCheVale | null {
  if (!tastiDelMotore(ctx)) return { tasto, scritta: displayBinding(tasto) };
  const motore = ctx.completoMotore?.();
  if (comando !== undefined) return motore?.tasto?.(comando) ?? null;
  const vale = RESTANO.has(tasto) ? tasto : ALTRO_TASTO[tasto];
  if (vale === undefined) return null;
  return { tasto: vale, scritta: motore?.scritta?.(vale) ?? displayBinding(vale) };
}

/// Il suggerimento di una voce di menu, da spargere nella voce: niente se il
/// comando adesso non ha un tasto.
export function suggerimento(ctx: ConMotore, tasto: string, comando?: string): { readonly hint?: string } {
  const vale = tastoCheVale(ctx, tasto, comando);
  return vale === null ? {} : { hint: vale.scritta };
}

/// Scrive su un comando il tasto che vale, per i lettori di schermo, o lo toglie.
export function ariaTasto(ctx: ConMotore, control: HTMLElement, tasto: string | null, comando?: string): void {
  const vale = tasto === null ? null : tastoCheVale(ctx, tasto, comando);
  if (vale === null) control.removeAttribute("aria-keyshortcuts");
  // Un tasto senza modificatori, come F2, si scrive com'è.
  else control.setAttribute("aria-keyshortcuts", ariaBinding(vale.tasto) || vale.tasto);
}
