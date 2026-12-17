// La parte «side» del documento nuovo: i pannelli Revisioni, Commenti e Proprietà
// (T29). Per ora non fa niente: monta e smonta, così la superficie (T21)
// le monta tutte allo stesso modo, con lo stesso contesto.
import type { Disposer, DxPartContext } from "../context";

export function mount(_ctx: DxPartContext): Disposer {
  return () => {};
}
