// Le righe e le colonne della scheda di foglio: quali stanno in vista, dove e
// quanto sono lunghe, con le misure lette dal foglio (una nascosta non c'è,
// una senza misura ha quella di serie).
import { WORKBOOK_SCALE } from "./workbook";

/// Di quante righe (o colonne) al più si conta la misura per trovare
/// l'angolo di un'unione scorsa via (`cellRect`): oltre, la cella non si
/// vede.
const MAX_SPAN = 65_536;

/// Le righe (o le colonne) che la scheda mostra: indice, posizione e misura.
export interface AxisSlot {
  readonly index: number;
  readonly offset: number;
  readonly size: number;
}

/// La misura di una riga (o colonna) letta: `null` quella di serie.
export interface AxisMetric {
  readonly size: number | null;
  readonly hidden: boolean;
}

/// Le righe (o colonne) da `first` che riempiono `extent`, dopo `start`
/// (l'intestazione). Una nascosta non c'è; una senza misura ha quella di serie.
export function axisSlots(
  first: number,
  count: number,
  extent: number,
  start: number,
  known: ReadonlyMap<number, AxisMetric>,
  fallback: number,
  most: number,
): AxisSlot[] {
  const slots: AxisSlot[] = [];
  let offset = start;
  const end = start + Math.max(0, extent);
  for (let index = first; index < count && offset < end; index++) {
    const size = axisSize(known.get(index), fallback);
    if (size === 0) continue;
    slots.push({ index, offset, size });
    offset += size;
    // Mai più righe (o colonne) di quante una finestra ne porti.
    if (slots.length >= most) break;
  }
  return slots;
}

/// La misura di una riga (o colonna): 0 se è nascosta, quella di serie se
/// non è letta.
export function axisSize(metric: AxisMetric | undefined, fallback: number): number {
  if (metric?.hidden) return 0;
  return metric?.size !== null && metric?.size !== undefined && Number.isFinite(metric.size) && metric.size > 0
    ? metric.size * WORKBOOK_SCALE
    : fallback;
}

/// Dove comincia e quanto è lunga la fila di `count` righe (o colonne) da
/// `index` nella vista `slots` (in ordine): dall'inizio della prima, anche
/// scorsa via prima della vista, alla fine dell'ultima, anche oltre la
/// vista. `null` se nessuna di loro è in vista, o se la fila è più lunga di
/// `MAX_SPAN`.
export function axisSpan(
  slots: readonly AxisSlot[],
  index: number,
  count: number,
  known: ReadonlyMap<number, AxisMetric>,
  fallback: number,
): { readonly start: number; readonly size: number } | null {
  if (count > MAX_SPAN) return null;
  const last = index + count - 1;
  let first: AxisSlot | undefined;
  let final: AxisSlot | undefined;
  for (const slot of slots) {
    if (slot.index < index || slot.index > last) continue;
    first ??= slot;
    final = slot;
  }
  if (!first || !final) return null;
  let start = first.offset;
  for (let at = index; at < first.index; at++) start -= axisSize(known.get(at), fallback);
  let end = final.offset + final.size;
  for (let at = final.index + 1; at <= last; at++) end += axisSize(known.get(at), fallback);
  const size = end - start;
  return Number.isFinite(start) && size > 0 ? { start, size } : null;
}

/// L'ultima riga (o colonna) in vista fino a `index` compreso.
export function lastSlot(slots: readonly AxisSlot[], at: ReadonlyMap<number, number>, index: number): AxisSlot | undefined {
  const exact = at.get(index);
  if (exact !== undefined) return slots[exact];
  let found: AxisSlot | undefined;
  for (const slot of slots) if (slot.index <= index) found = slot;
  return found;
}

/// Mette `element` in quel riquadro, in pixel.
export function place(element: HTMLElement, left: number, top: number, width: number, height: number): void {
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/// Sotto questi pixel uno scatto è un pezzetto di gesto (il touchpad, la
/// rotella fine) e non una tacca del mouse; la stessa soglia dello zoom del
/// foglio aperto (`engine-zoom.ts`).
const WHEEL_NOTCH = 40;

/// Di quante righe (o colonne) si scorre: una tacca ne muove almeno una; i
/// pezzetti si sommano finché ne fanno una intera, e cambiando verso si
/// ricomincia.
export class WheelSteps {
  #rest = 0;

  take(delta: number, deltaMode: number, unit: number): number {
    if (delta === 0) return 0;
    if (deltaMode !== 0 || Math.abs(delta) >= WHEEL_NOTCH) {
      this.#rest = 0;
      return Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / (deltaMode === 0 ? unit : 1)));
    }
    if (Math.sign(this.#rest) !== Math.sign(delta)) this.#rest = 0;
    this.#rest += delta;
    const steps = Math.trunc(this.#rest / unit);
    this.#rest -= steps * unit;
    return steps;
  }
}
