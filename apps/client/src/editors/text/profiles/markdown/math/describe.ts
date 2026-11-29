// Il posto del cursore nella formula, a parole: lo legge chi usa un lettore
// di schermo, e lo dice la riga di stato del riquadro (`editor.ts`).
import { liveStrings } from "../strings";
import type { Place } from "./points";

/// Il posto di un punto, a parole.
export function describePlace(place: Place): string {
  const t = liveStrings.t.bind(liveStrings);
  const base = place.base?.replace(/^\\/, "");
  switch (place.role) {
    case "exponent":
      return base ? t("live.math.place.exponent_of", { base }) : t("live.math.place.exponent");
    case "subscript":
      return base ? t("live.math.place.subscript_of", { base }) : t("live.math.place.subscript");
    case "argument":
      return t("live.math.place.argument", { command: (place.command ?? "").replace(/\*$/, "") });
    case "cell":
      return t("live.math.place.cell", { row: String(place.row ?? 1), column: String(place.column ?? 1) });
    default:
      return t(`live.math.place.${place.role}`);
  }
}
