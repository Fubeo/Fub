// La figura davanti al nome di una nota nella Scrivania, nella sua Base e nel
// foglio vuoto (`rowIcon` del prototipo): l'icona scelta, come nell'albero
// (`chosenIcon`), o il formato di ciò che non è una nota, o il calendario di
// una nota del giorno, o il foglio.
import { dailyDate } from "../state/dates";
import { chosenIcon } from "../state/page-icons";
import { on } from "../state/store";
import { FORMAT_ICON, formatKindOf } from "./format-kind";
import { iconEl } from "./icons";
import type { Lifetime } from "./lifetime";
import { noteIcon } from "./margin/icons";
import { pageMarkContent } from "./page-mark";

function draw(doc: string): Element | null {
  const mark = pageMarkContent(chosenIcon(doc));
  if (mark instanceof Element) return mark;
  if (mark) {
    const span = document.createElement("span");
    span.className = "emo";
    span.setAttribute("aria-hidden", "true");
    span.append(mark);
    return span;
  }
  const kind = formatKindOf(doc);
  if (kind && kind !== "note") return iconEl(FORMAT_ICON[kind]);
  if (dailyDate(doc) !== null) return iconEl("calendar");
  return noteIcon() || null;
}

/// La figura di `doc`: un `svg`, o l'emoji in uno `span.emo`. Porta il suo
/// documento, così `followNoteFigures` sa quale rifare.
export function noteFigure(doc: string): Element | "" {
  const figure = draw(doc);
  figure?.setAttribute("data-figure", doc);
  return figure ?? "";
}

/// Rifà al loro posto le figure sotto `root` quando chi scrive ne cambia una, o
/// cambia che cos'è una nota del giorno: righe e fuoco restano.
export function followNoteFigures(root: ParentNode, lifetime: Lifetime): void {
  const again = (): void => {
    for (const old of root.querySelectorAll("[data-figure]")) {
      const next = noteFigure(old.getAttribute("data-figure")!);
      if (next && next.outerHTML !== old.outerHTML) old.replaceWith(next);
    }
  };
  for (const signal of ["organization", "page-icons", "dates"] as const) lifetime.add(on(signal, again));
}
