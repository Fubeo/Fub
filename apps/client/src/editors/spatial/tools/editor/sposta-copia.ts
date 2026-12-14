// Spostare comodo nel Semplice (Piano 8 T5): l'ultima mossa, la copia che
// Alt lascia al rilascio e Ctrl+D che la ripete, senza DOM. La pastiglia e il
// suggerimento sono in `chrome/sposta-avviso.ts`. Dal prototipo:
// `svg-v27.js` 739–780 (`svzMoveLive`, `svzAltCopy`, `svzRepeat`).
import { resolvedLanguage } from "../../../../i18n/strings";
import type { DrawingOutcome } from "../../../../host/contract";
import type { Matrix } from "../../scene/matrix";
import { plural, t } from "../../strings";
import { duplicateOps } from "../arrange";
import type { Unit } from "../hit";
import type { EditorContext } from "./context";
import { translated } from "./helpers";
import type { MotoreGesture } from "./types";

export interface LastSimpleMove {
  readonly dx: number;
  readonly dy: number;
  readonly copia: boolean;
}

export interface SimpleMoveTracker {
  record(dx: number, dy: number, copia: boolean): void;
  get(): LastSimpleMove | null;
  clear(): void;
}

export function createSimpleMoveTracker(): SimpleMoveTracker {
  let last: LastSimpleMove | null = null;
  return {
    record(dx, dy, copia) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
      last = { dx, dy, copia };
    },
    get: () => last,
    clear() {
      last = null;
    },
  };
}

let numeri: { readonly lingua: string; readonly formato: Intl.NumberFormat } | null = null;

/// Un valore della pastiglia come la banda e le misure del prototipo
/// (`svxN`): un decimale al più, la virgola della lingua, senza separatori.
export function numeroDellaMossa(value: number): string {
  const lingua = resolvedLanguage();
  if (numeri?.lingua !== lingua) numeri = { lingua, formato: new Intl.NumberFormat(lingua, { maximumFractionDigits: 1, useGrouping: false }) };
  return numeri.formato.format(Math.abs(value));
}

/// La pastiglia dello spostamento (`→ 12  ↓ 4`): le frecce dicono il verso, i
/// valori sono assoluti, nelle unità del disegno come la banda.
export function formatMovePill(dx: number, dy: number, formatCoord: (value: number) => string = numeroDellaMossa): string {
  const hArrow = dx < 0 ? "←" : "→";
  const vArrow = dy < 0 ? "↑" : "↓";
  return `${hArrow} ${formatCoord(Math.abs(dx))}  ${vArrow} ${formatCoord(Math.abs(dy))}`;
}

/// La traslazione di una matrice d'anteprima, o `null` se gira o scala.
export function traslazioneDi(m: Matrix | null): readonly [number, number] | null {
  if (m === null) return null;
  const [a, b, c, d, e, f] = m;
  const pura = Math.abs(a - 1) < 1e-9 && Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9 && Math.abs(d - 1) < 1e-9;
  return pura ? [e, f] : null;
}

type ContestoCopia = Pick<
  EditorContext,
  "engine" | "withLabels" | "newIds" | "arrange" | "boundsOf" | "announce" | "objects" | "lastSimpleMove" | "keepLastSimpleMove" | "moveSelection"
>;

/// Le copie di `units` spostate di `dx, dy`, in un passo di annulla («Copia
/// spostata»): la selezione passa alle copie e l'ultima mossa diventa una
/// copia. `false` se il disegno non le scrive (un oggetto con parti che non si
/// copiano lo dice, come Duplica).
export function copiaSpostata(ctx: ContestoCopia, units: readonly Unit[], dx: number, dy: number): boolean {
  const model = ctx.engine.model;
  if (model === null || units.length === 0) return false;
  const copied = ctx.withLabels(units);
  const arranged = duplicateOps(model, copied, dx, dy, ctx.newIds());
  if (arranged === null) {
    ctx.announce(t("draw.duplicate.foreign"));
    return false;
  }
  ctx.keepLastSimpleMove = true;
  try {
    const label = units.length === 1 ? "draw.cornice.move.copied.one" : "draw.cornice.move.copied.other";
    if (ctx.arrange(label, arranged, translated(ctx.boundsOf(copied), dx, dy)) === null) return false;
  } finally {
    ctx.keepLastSimpleMove = false;
  }
  ctx.lastSimpleMove.record(dx, dy, true);
  ctx.announce(`${plural(units.length, "draw.cornice.move.copied.one", "draw.cornice.move.copied.other", { count: units.length })} ${ctx.objects()}`);
  return true;
}

/// Ctrl+D nel Semplice con un'ultima mossa: rifà la copia allo stesso passo, o
/// sposta di nuovo la selezione («Ripetuto lo spostamento»). `false` senza
/// un'ultima mossa: Ctrl+D duplica come sempre.
export function ripetiUltimaMossa(ctx: ContestoCopia, units: readonly Unit[]): boolean {
  const last = ctx.lastSimpleMove.get();
  if (last === null) return false;
  if (last.copia) {
    copiaSpostata(ctx, units, last.dx, last.dy);
    return true;
  }
  ctx.keepLastSimpleMove = true;
  try {
    ctx.moveSelection(units, last.dx, last.dy, "draw.cornice.move.repeated");
  } finally {
    ctx.keepLastSimpleMove = false;
  }
  return true;
}

type ContestoMotore = ContestoCopia & Pick<EditorContext, "workspace" | "folio" | "alt" | "motoreCancel" | "selectedUnits" | "moveFeedback">;

/// Lo spostamento del motore che va ricordato quando il suo esito arriva.
const mosseDelMotore = new WeakMap<MotoreGesture, readonly [number, number]>();

/// Al rilascio di un gesto del motore: se è uno spostamento della Selezione
/// nel Semplice, la pastiglia sparisce; con Alt tenuto il gesto si annulla nel
/// motore (fase `cancel`) e nascono le copie, e la funzione dice `true` (il
/// rilascio è fatto). Senza Alt ricorda la mossa, che `mossaDelMotoreScritta`
/// fa ultima quando il motore la scrive. Senza un'anteprima (il motore che
/// non ha ancora risposto) niente copia: il rilascio va come sempre.
export function rilascioDelMotore(ctx: ContestoMotore, g: MotoreGesture): boolean {
  if (g.tool !== "select" || g.intent !== "move" || ctx.workspace !== "simple" || ctx.folio !== undefined) return false;
  ctx.moveFeedback?.hide();
  const mossa = traslazioneDi(g.matrix);
  if (mossa === null || (Math.abs(mossa[0]) < 1e-6 && Math.abs(mossa[1]) < 1e-6)) return false;
  if (!ctx.alt) {
    mosseDelMotore.set(g, mossa);
    return false;
  }
  const units = g.units.length > 0 ? g.units : ctx.selectedUnits();
  ctx.motoreCancel(g);
  copiaSpostata(ctx, units, mossa[0], mossa[1]);
  return true;
}

/// L'esito del rilascio è scritto: lo spostamento ricordato da
/// `rilascioDelMotore` diventa l'ultima mossa.
export function mossaDelMotoreScritta(ctx: Pick<EditorContext, "lastSimpleMove">, g: MotoreGesture, esito: DrawingOutcome): void {
  const mossa = mosseDelMotore.get(g);
  mosseDelMotore.delete(g);
  if (mossa === undefined || esito.refused !== null || esito.ops === null) return;
  ctx.lastSimpleMove.record(mossa[0], mossa[1], false);
}
