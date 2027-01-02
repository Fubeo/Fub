// Un elenco di scelte che si mostrano per quello che sono: uno stile nel suo
// carattere, un formato col suo esempio. È `ofList` di `PLAN-ui/src/office.js`
// (righe 39-55): voci `{ t, html, d, hint, check, style, cls, run }`, la riga
// `"-"` e il titoletto `{ h }`.
import { iconEl } from "../../ui/icons";
import { officePop, officePopOff, type OfficePopOptions } from "./popover";
import { isTab } from "../sign-key";

export interface OfficeListItem {
  /// Il testo della voce.
  readonly t?: string;
  /// Il contenuto già fatto, al posto del testo: un esempio del formato. Lo
  /// scrive il codice dell'editor, mai il documento.
  readonly html?: string;
  /// La descrizione a destra.
  readonly d?: string;
  /// La scorciatoia.
  readonly hint?: string;
  readonly check?: boolean;
  /// Lo stile in linea del testo (il carattere dello stile).
  readonly style?: string;
  readonly cls?: string;
  readonly run?: () => void;
}

export type OfficeListEntry = OfficeListItem | "-" | { readonly h: string };

export interface OfficeListOptions extends Pick<OfficePopOptions, "label" | "cls" | "back" | "host"> {
  /// Larghezza fissa (px).
  readonly w?: number;
  /// Dopo la scelta il fuoco resta dov'è invece di tornare al comando.
  readonly keep?: boolean;
}

/// Un'icona alla misura `size`.
export function officeIcon(name: string, size: number, cls?: string): SVGElement | null {
  const ic = iconEl(name);
  if (!ic) return null;
  ic.setAttribute("width", String(size));
  ic.setAttribute("height", String(size));
  if (cls) ic.classList.add(cls);
  return ic;
}

/// Mette nel riquadro `el` la `listbox` delle sue voci. Il riquadro resta la
/// finestra di `officePop`: sta in fondo all'app, fuori da ogni regione della
/// pagina, e una `listbox` da sola lì non si raggiunge (regola `region`). Non
/// fa una scatola sua: le voci si dispongono come figlie del riquadro.
export function officeListbox(el: HTMLElement, label?: string): HTMLElement {
  const list = el.ownerDocument.createElement("div");
  list.setAttribute("role", "listbox");
  if (label) list.setAttribute("aria-label", label);
  list.style.display = "contents";
  el.append(list);
  return list;
}

export function officeList(anchor: HTMLElement, items: readonly OfficeListEntry[], o: OfficeListOptions = {}): HTMLElement | null {
  return officePop(
    anchor,
    (el) => {
      el.classList.add("of-list");
      if (o.w) el.style.width = `${o.w}px`;
      const list = officeListbox(el, o.label);
      items.forEach((it, i) => {
        if (it === "-") {
          list.append(document.createElement("hr"));
          return;
        }
        if ("h" in it) {
          const sec = document.createElement("div");
          sec.className = "of-lh";
          sec.textContent = it.h;
          list.append(sec);
          return;
        }
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "option");
        b.className = it.cls ? `of-opt ${it.cls}` : "of-opt";
        b.setAttribute("aria-selected", String(!!it.check));
        b.dataset.i = String(i);
        b.tabIndex = -1;
        const ot = document.createElement("span");
        ot.className = "of-ot";
        if (it.style) ot.style.cssText = it.style;
        if (it.html) ot.innerHTML = it.html;
        else ot.textContent = it.t ?? "";
        b.append(ot);
        if (it.d) {
          const s = document.createElement("small");
          s.textContent = it.d;
          b.append(s);
        }
        if (it.hint) {
          const k = document.createElement("kbd");
          k.textContent = it.hint;
          b.append(k);
        }
        const ck = officeIcon("check", 14, "of-ock");
        if (ck) b.append(ck);
        list.append(b);
      });
      const buttons = (): HTMLElement[] => [...el.querySelectorAll<HTMLElement>("button")];
      // Una sola opzione nel giro del Tab (la scelta, sennò la prima), che segue
      // il fuoco: chi legge lo schermo e chi usa la tastiera entrano nell'elenco
      // che scorre (regola `scrollable-region-focusable`).
      const rove = (to: HTMLElement | undefined): void => {
        if (!to) return;
        for (const b of buttons()) b.tabIndex = b === to ? 0 : -1;
      };
      rove(el.querySelector<HTMLElement>('button[aria-selected="true"]') ?? buttons()[0]);
      el.addEventListener("focusin", (e) => {
        if (e.target instanceof HTMLElement && e.target.matches("button")) rove(e.target);
      });
      el.addEventListener("click", (e) => {
        const b = e.target instanceof Element ? e.target.closest<HTMLElement>("button") : null;
        if (!b) return;
        const it = items[Number(b.dataset.i)] as OfficeListItem;
        officePopOff(!o.keep);
        it.run?.();
      });
      el.addEventListener("keydown", (e) => {
        const l = buttons();
        if (l.length === 0) return;
        const i = l.indexOf(document.activeElement as HTMLElement);
        const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (d) {
          e.preventDefault();
          // Dal contenitore (nessuna opzione col fuoco) giù va alla prima, su
          // all'ultima.
          const next = i === -1 ? (d > 0 ? 0 : l.length - 1) : (i + d + l.length) % l.length;
          (l[next] ?? l[0]).focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          l[0].focus();
        } else if (e.key === "End") {
          e.preventDefault();
          l[l.length - 1].focus();
        } else if (isTab(e)) {
          e.preventDefault();
          officePopOff(true);
        }
      });
    },
    { label: o.label, focus: '[aria-selected="true"], button', cls: o.cls, back: o.back, host: o.host },
  );
}
