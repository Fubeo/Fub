// Una tavolozza: i colori hanno il loro nome, e in testa c'è la scelta «senza
// colore» del comando. È `ofColors` di `PLAN-ui/src/office.js` (righe 56-68),
// sulle tavolozze di `palettes.ts`. Non sta sopra `kit/color/`: quello è un
// selettore libero (tinta, luce, esadecimale), qui la scelta è fra i campioni
// del documento, otto per riga, con le frecce.
import { type OfficeSwatch } from "./palettes";
import { officePop, officePopOff, type OfficePopOptions } from "./popover";

export interface OfficeColorsOptions extends Pick<OfficePopOptions, "back" | "host"> {
  readonly label: string;
  readonly colors: readonly OfficeSwatch[];
  /// Il colore scelto adesso (`#rrggbb`), o niente.
  readonly cur?: string | null;
  /// Il nome della scelta «senza colore»; senza, la riga non c'è.
  readonly none?: string;
  readonly pick: (color: string) => void;
}

const PER_RIGA = 8;

export function officeColors(anchor: HTMLElement, o: OfficeColorsOptions): HTMLElement | null {
  return officePop(
    anchor,
    (el) => {
      el.classList.add("of-colors");
      if (o.none) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "of-opt of-cnone";
        b.dataset.col = "";
        b.setAttribute("aria-pressed", String(!o.cur));
        const sw = document.createElement("i");
        sw.className = "of-sw of-sw-none";
        const ot = document.createElement("span");
        ot.className = "of-ot";
        ot.textContent = o.none;
        b.append(sw, ot);
        el.append(b);
      }
      const g = document.createElement("div");
      g.className = "of-swg";
      g.setAttribute("role", "group");
      g.setAttribute("aria-label", o.label);
      for (const [n, c] of o.colors) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "of-sw";
        b.dataset.col = c;
        b.style.setProperty("--c", c);
        b.setAttribute("aria-label", n);
        b.dataset.tip = n;
        b.setAttribute("aria-pressed", String(o.cur === c));
        g.append(b);
      }
      el.append(g);
      el.addEventListener("click", (e) => {
        const b = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-col]") : null;
        if (!b) return;
        officePopOff(true);
        o.pick(b.dataset.col ?? "");
      });
      el.addEventListener("keydown", (e) => {
        const l = [...el.querySelectorAll<HTMLElement>("[data-col]")];
        const i = l.indexOf(document.activeElement as HTMLElement);
        const d = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: PER_RIGA, ArrowUp: -PER_RIGA } as Record<string, number>)[e.key];
        if (!d || i < 0) return;
        e.preventDefault();
        const j = o.none ? (i === 0 ? (d > 0 ? 1 : 0) : i + d < 1 ? 0 : i + d) : i + d;
        l[Math.min(Math.max(j, 0), l.length - 1)].focus();
      });
    },
    { label: o.label, focus: '[aria-pressed="true"], button', back: o.back, host: o.host },
  );
}
