// Quanto è alto il posto di ogni rilascio, misurato alla presa.
//
// Il posto non ha uno spazio solo: le righe vuote che il rilascio mette
// dipendono da dove cade (`dropGaps`, le regole di `moveSiblings`). Una voce
// presa in fondo a un elenco, con una riga vuota sotto, portata in mezzo a
// un elenco stretto ci entra senza righe vuote; una voce presa in mezzo,
// portata fra due paragrafi, se ne porta dietro una. Qui si traducono quelle
// righe vuote in px, così il posto che si apre durante il gesto è alto quanto
// lo spazio che il rilascio lascia davvero.
import type { EditorView } from "@codemirror/view";
import type { Slot } from "./place";

/// Quanto è alta una riga vuota della nota. `defaultLineHeight` di CodeMirror è
/// una stima (20 px in una nota dove sono 29): qui conta una riga vuota vera
/// fra quelle a schermo (una chiusa accanto a un blocco reso è alta zero), poi
/// l'interlinea del testo.
export function blankLinePx(view: EditorView): number {
  const blank = view.viewportLineBlocks.find((line) => line.length === 0 && line.height > 0);
  return blank?.height ?? (parseFloat(getComputedStyle(view.contentDOM).lineHeight) || view.defaultLineHeight);
}

/// Le misure di partenza, nelle coordinate dello scorrimento, per posto fra i fratelli.
export interface SlotInput {
  /// Quanti fratelli, e la tratta in mano `[a, b]`.
  readonly count: number;
  readonly a: number;
  readonly b: number;
  /// Dove comincia e dove finisce il fratello `k`.
  top(k: number): number;
  bottom(k: number): number;
  /// L'altezza di una riga vuota.
  readonly blankPx: number;
  /// Le righe vuote fra il fratello `k` e il successivo, oggi.
  between(k: number): string | null;
  /// Quelle che chiudono il buco della tratta (`null` sull'orlo).
  readonly hole: string | null;
  /// Quelle intorno alla tratta rilasciata davanti al fratello `p`. Si chiede
  /// quando il posto serve davvero, non per tutti alla presa.
  at(p: number): { left: string | null; right: string | null };
}

/// Quante righe vuote ha un intervallo fra due blocchi.
function blanks(gap: string): number {
  return Math.max(0, gap.split("\n").length - 2);
}

/// Lo spazio (px) che lascia la tratta quando se ne va, e il posto di ogni
/// rilascio fra i vicini (`slots[s]`, uno in più dei vicini).
export function dropSlots(input: SlotInput): { gap: number; slots: Slot[] } {
  const { count: n, a, b, blankPx } = input;
  const runTop = input.top(a);
  const height = Math.max(0, input.bottom(b) - runTop);
  const measured = (k: number) => Math.max(0, input.top(k + 1) - input.bottom(k));
  // Una stringa uguale a una misurata vale quanto lei: così un posto che non
  // cambia le righe vuote non si apre né si chiude di qualche px.
  const px = (gap: string | null, known: readonly (readonly [string | null, number])[]): number => {
    if (gap === null) return 0;
    for (const [text, value] of known) if (text === gap) return value;
    return blanks(gap) * blankPx;
  };
  const after = b + 1 < n ? measured(b) : 0;
  const before = a > 0 ? measured(a - 1) : 0;
  let gap: number;
  if (a > 0 && b + 1 < n) {
    // Meno di zero se i due vicini, tornati accanto, si scostano di una riga.
    gap = before + after - px(input.hole, [[input.between(a - 1), before], [input.between(b), after]]);
  } else gap = a > 0 ? before : after;
  // Dove sta il fratello `p` come se la tratta non ci fosse.
  const absentTop = (p: number) => input.top(p) - (p > b ? height + gap : 0);
  const absentBottom = (p: number) => input.bottom(p) - (p > b ? height + gap : 0);
  const runLength = b - a + 1;
  const slots: Slot[] = [];
  for (let s = 0; s <= n - runLength; s++) {
    if (s === a) {
      slots.push({ top: runTop, open: gap });
      continue;
    }
    const p = s < a ? s : s + runLength;
    const inside = p > 0 && p < n;
    const old = inside ? measured(p - 1) : 0;
    const known = [[inside ? input.between(p - 1) : null, old]] as const;
    const base = p === 0 ? absentTop(0) : absentBottom(p - 1);
    let slot: Slot | null = null;
    const read = (): Slot => {
      if (slot) return slot;
      const { left, right } = input.at(p);
      const leftPx = p > 0 ? px(left, known) : 0;
      const rightPx = p < n ? px(right, known) : 0;
      return (slot = { top: base + leftPx, open: leftPx + rightPx - old });
    };
    slots.push({ get top() { return read().top; }, get open() { return read().open; } });
  }
  return { gap, slots };
}
