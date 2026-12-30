// Strumento gomma sul PDF (`pdkErase` del simulatore): toglie i segni interi che tocca, entro 7 px sullo
// schermo, su tutte le pagine dove passa. Finché non si alza sono solo attenuati (`pdk-out`); Esc annulla (T20).
import { hit as hitMark } from "../annotations";
import { findMark } from "../marks";
import { coalesced, type PdfPointHit, type PdfToolContext } from "./context";

export const ERASER_TOLERANCE_PX = 7;

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  const session = ctx.annotations;
  if (!session || !session.store.writable()) return;
  /// I segni toccati, per pagina (da 1).
  const doomed = new Map<number, Set<string>>();
  const fade = (page: number, id: string, on: boolean): void => {
    const rec = ctx.state.pages.get(page);
    if (rec) findMark(rec, id)?.classList.toggle("pdk-out", on);
  };

  const sweep = (p: PdfPointHit): void => {
    const page = p.pageIndex + 1;
    for (const item of session.store.items(page)) {
      const taken = doomed.get(page) ?? new Set<string>();
      if (taken.has(item.id) || !hitMark(item, p.x, p.y, ERASER_TOLERANCE_PX / p.zp)) continue;
      doomed.set(page, taken.add(item.id));
      fade(p.pageIndex, item.id, true);
    }
  };

  sweep(hit);
  ctx.drag(
    e,
    (ev) => {
      for (const one of coalesced(ev)) {
        const next = ctx.pageAtEvent(one);
        if (next) sweep(next);
      }
    },
    (cancelled) => {
      for (const [page, ids] of doomed) {
        for (const id of ids) fade(page - 1, id, false);
      }
      // Una passata è un passo d'annulla, anche su più pagine.
      if (!cancelled && doomed.size > 0) void session.erase(doomed);
    },
  );
}
