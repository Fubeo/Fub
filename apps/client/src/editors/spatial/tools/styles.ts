// Gli stili del documento: stili di testo e stili grafici, aspetti con un
// nome che gli oggetti seguono (formato della scena, stili). Qui stanno la
// loro forma e le regole dei nomi, che servono agli stili che arrivano con
// gli appunti.
//
// - **I nomi** seguono le regole dei campioni, fra gli stili dello stesso
//   tipo: uno stile di testo e uno grafico possono chiamarsi uguali.

import { type LeafNode } from "../scene/model";
import { type StyleKind } from "./look";
import { freshSwatchName, swatchNameProblem } from "./swatches";

/// Uno stile del documento, come lo mostra il pannello.
export interface DocumentStyle {
  readonly id: string;
  /// Il nome com'è scritto.
  readonly name: string;
  readonly kind: StyleKind;
  /// Il prototipo.
  readonly node: LeafNode;
  /// Quanti oggetti lo seguono.
  readonly followers: number;
}

// ---------------------------------------------------------------------------
// I nomi.
// ---------------------------------------------------------------------------

/// Uno stile per i suoi nomi: il suo id, il nome e il tipo.
export type NamedStyle = Pick<DocumentStyle, "id" | "name" | "kind">;

/// Il problema del nome `name`, già pulito, per uno stile di tipo `kind`:
/// come per un campione, vuoto, un colore o di un altro stile dello stesso
/// tipo. `except` è lo stile che si rinomina.
export function styleNameProblem(styles: readonly NamedStyle[], kind: StyleKind, name: string, except: string | null = null): "empty" | "color" | "taken" | null {
  return swatchNameProblem(
    styles.filter((style) => style.kind === kind),
    name,
    except,
  );
}

/// Il nome di uno stile di tipo `kind` che arriva con gli appunti, non
/// vuoto e già pulito: lui se è libero, se no `name 2`, `name 3` e così
/// via, come per un campione.
export function arrivingStyleName(styles: readonly NamedStyle[], kind: StyleKind, name: string): string {
  return freshSwatchName(
    styles.filter((style) => style.kind === kind),
    name,
  );
}
