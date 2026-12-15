// L'editor del disegno: i fatti che la riga dei suggerimenti chiede
// (`../../hints.ts`). Un pezzo di createDrawEditor (`../editor.ts`).
//
// La riga promette un tasto solo se il tasto fa davvero quella cosa adesso:
// la lettera di uno strumento solo se lo strumento c'è (di Fub, o pronto nel
// motore), Invio e ⌫ del tracciato solo se lo strumento del motore li prende.

import { toolsOf } from "../registry";
import type { EditorContext } from "./context";

export interface FattiDeiSuggerimenti {
  /// Si può modificare: in sola lettura la riga tace.
  readonly editable: boolean;
  /// I tasti che lo strumento del motore prende adesso (`claims_keys`), o
  /// `undefined` se non lo dice.
  readonly claims: readonly string[] | undefined;
  /// Le lettere che scelgono davvero uno strumento.
  readonly letters: ReadonlySet<string>;
  /// La griglia c'è in questo spazio.
  readonly grid: boolean;
}

/// Le lettere del Completo che la riga può dire (`svxHints` del simulatore).
const LETTERE_DEL_MOTORE = ["v", "a", "p"] as const;

export function fattiDeiSuggerimenti(ctx: EditorContext): FattiDeiSuggerimenti {
  const motore = ctx.motoreTool;
  const claims = motore === null ? undefined : ctx.statoStrumento(motore)?.claims_keys;
  const completo = ctx.completoMotore?.() ?? null;
  const letters = new Set<string>();
  if (completo?.conMotore?.() === true) {
    // Coi tasti di VectorCraft la lettera vale se sceglie uno strumento pronto.
    for (const key of LETTERE_DEL_MOTORE) {
      const chord = { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
      if (completo.strumentoDelTasto?.(chord) != null) letters.add(key);
    }
  } else {
    for (const spec of toolsOf(ctx.features)) if (spec.shortcut !== "") letters.add(spec.shortcut);
  }
  return { editable: ctx.editable(), claims, letters, grid: ctx.features.has("grid") };
}
