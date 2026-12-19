// Il riquadro dei simboli del vassoio (`xlSymbolPop` di `PLAN-ui/src/
// xlsx-ops.js`): una griglia di nove colonne, le frecce per muoversi. Mentre
// si scrive una cella il simbolo entra nel testo dell'editor e il riquadro
// non prende il fuoco; altrimenti lo scrive il comando `insert.symbol`.
import { officePop, officePopOff } from "../../../kit/office-bar";
import { button, editing, give, node, toGrid, usable } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t } from "./strings";

/** I simboli del simulatore (`XL_SYM`). */
export const SYMBOLS: readonly string[] = "€ £ $ % ‰ ° ± × ÷ ≠ ≈ ≤ ≥ √ ∑ ∞ µ π Δ Ω ½ ¼ ¾ ² ³ → ← ↑ ↓ ✓ ✗ • … © ® ™".split(" ");

const SYMBOL = "insert.symbol";
/** Le colonne della griglia: su e giù saltano di tante. */
const COLUMNS = 9;
const STEP: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS };

export function symbolsPop(ctx: TrayContext, anchor: HTMLElement): HTMLElement | null {
  const writing = editing(ctx);
  if (!writing && !usable(ctx, SYMBOL)) return null;
  const back = toGrid(ctx);
  return officePop(
    anchor,
    (el) => {
      const doc = el.ownerDocument;
      el.classList.add("xl-gal");
      const grid = node(doc, "div", "xl-sym");
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-label", t("sym.group"));
      for (const char of SYMBOLS) {
        const b = button(doc, "xl-sy", char);
        b.textContent = char;
        b.addEventListener("click", () => {
          officePopOff();
          if (ctx.life.closed) return;
          if (editing(ctx)) ctx.engine.writeFormula(char);
          else {
            give(ctx, SYMBOL, { char });
            back();
          }
        });
        grid.append(b);
      }
      el.append(node(doc, "div", "xl-gh", t("i-sym")), grid);
      if (writing) el.addEventListener("mousedown", (e) => e.preventDefault());
      el.addEventListener("keydown", (e) => {
        const step = STEP[e.key];
        if (!step) return;
        const all = [...grid.querySelectorAll<HTMLElement>(".xl-sy")];
        const at = all.indexOf(doc.activeElement as HTMLElement);
        if (at < 0) return;
        e.preventDefault();
        all[Math.min(Math.max(at + step, 0), all.length - 1)]!.focus();
      });
    },
    { label: t("i-sym"), back, focus: writing ? false : undefined, lifetime: ctx.life },
  );
}
