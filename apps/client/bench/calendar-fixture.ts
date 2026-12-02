// Il calendario delle giornaliere nell'ispettore, per le scene
// `ispettore-calendario*` (`?calendario=1`): l'albero ha la forma di quello
// del provider `template` (`crates/fub-features/src/template/view.rs`,
// `calendar`): la barra con le frecce e il mese, poi la tabella con la
// colonna della settimana e i sette giorni, ogni giorno un bottone, oggi col
// punto. Il mese è novembre 2026 con la settimana da domenica, il caso del
// tester (UX-1804): sette colonne di giorni più quella della settimana, che
// nella colonna destra più stretta devono stare tutte senza scorrere di lato.
import type { UiNode, TableColumn } from "../src/host/contract";
import { params } from "./fake-ipc-casi";

export const CALENDAR_SCENE = params.get("calendario") === "1";

const WEEKDAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

/// Novembre 2026: comincia di domenica, oggi è il 19, le giornaliere del 3,
/// del 12 e del 19 esistono già (intento primario, come nel provider).
export function calendarTree(): UiNode {
  const year = 2026;
  const month = 11;
  const today = 19;
  const existing = new Set([3, 12, 19]);
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = Math.ceil((first + length) / 7);
  const columns: TableColumn[] = [
    { title: "Sett.", align: "start" },
    ...WEEKDAYS.map((name): TableColumn => ({ title: name.slice(0, 3), align: "center" })),
  ];
  const rows: UiNode[] = Array.from({ length: weeks }, (_, week) => {
    const from = 7 * week - first + 1;
    const cells: UiNode[] = [{ node: "text", content: String(44 + week) }];
    for (let d = 0; d < 7; d++) {
      const day = from + d;
      if (day < 1 || day > length) {
        cells.push({ node: "text", content: "" });
        continue;
      }
      const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      cells.push({
        node: "button",
        key: date,
        label: day === today ? `${day}•` : String(day),
        intent: existing.has(day) ? "primary" : "neutral",
        action: { action: "calendar.open", payload: { date } },
      });
    }
    return { node: "row", key: `week-${week}`, cells, action: null };
  });
  return {
    node: "stack",
    dir: "column",
    gap: 8,
    children: [
      {
        node: "stack",
        key: "calendar-bar",
        dir: "row",
        gap: 4,
        children: [
          { node: "button", label: "Mese prima", intent: "neutral", action: { action: "calendar.prev", payload: null } },
          { node: "heading", level: 3, content: "Novembre 2026" },
          { node: "button", label: "Mese dopo", intent: "neutral", action: { action: "calendar.next", payload: null } },
          { node: "button", label: "Oggi", intent: "neutral", action: { action: "calendar.today", payload: null } },
        ],
      },
      { node: "table", key: "month-24310", columns, rows },
    ],
  };
}
