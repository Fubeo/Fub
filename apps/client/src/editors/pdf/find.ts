// Ricerca nel PDF (riempito da T10).
import type { Lifetime } from "../../ui/lifetime";
import type { PdfViewState } from "./state";

export function wireFind(_state: PdfViewState, _life: Lifetime): void {}

export function findFocus(_state: PdfViewState): boolean {
  return false;
}
