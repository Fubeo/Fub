// La Scrivania del banco: `?scrivania=1` piena, `?scrivania=vuota` con i
// riquadri senza niente da dire, `?scrivania=nessuno` con tutti i riquadri
// tolti.
//
// Manda il nodo `fub:desk` del provider vero (`dashboard/desk.rs` in
// fub-features): due colonne, le azioni di spostamento pronte per ogni posto,
// i dati di ogni riquadro. Le azioni cambiano davvero questa scenografia:
// spostare, togliere, rimettere, spuntare, scegliere la Base, girare i mesi.
// Il mese è agosto 2026 con oggi il 19, il giorno del banco (`MOMENT`): la foto
// non cambia col calendario.
import type { ActionRef, FieldValue, UiNode } from "../src/host/contract";
import type { CalendarTask } from "../src/ui/calendar";
import type { DeskBoardPayload } from "../src/ui/desk-board";
import { calendarPayload } from "./calendar-scene";

export type DeskCase = "piena" | "vuota" | "nessuno";

export function deskCase(param: string | null): DeskCase | null {
  if (param === "1") return "piena";
  if (param === "vuota") return "vuota";
  if (param === "nessuno") return "nessuno";
  return null;
}

type Tile = "pinned" | "recent" | "tasks" | "base" | "month";
const ALL: readonly Tile[] = ["pinned", "recent", "tasks", "base", "month"];
const TODAY = "2026-08-19";

const action = (name: string, payload: unknown = null): ActionRef => ({ action: name, payload });
const open = (doc: string): ActionRef => action("desk.open", { doc });
const titleOf = (doc: string): string => doc.slice(doc.lastIndexOf("/") + 1).replace(/\.md$/, "");
const folderOf = (doc: string): string => doc.slice(0, Math.max(0, doc.lastIndexOf("/")));
const note = (doc: string) => ({ doc, title: titleOf(doc), folder: folderOf(doc), open: open(doc) });

const PINNED = [
  { ...note("Progetti/Il banco che vede.md"), excerpt: "Le foto di ogni schermata, confrontate a ogni modifica: chi cambia una regola vede subito dove si sposta qualcosa." },
  { ...note("Guida/Sintassi di Fub.md"), excerpt: "Titoli, elenchi, compiti, tabelle e collegamenti: tutto quello che una nota sa dire." },
];
const RECENT = [
  { ...note("Diario/2026-08-19.md"), mtime: String(Date.parse("2026-08-19T09:12:00+02:00")) },
  { ...note("Guida/Frammenti di codice.md"), mtime: String(Date.parse("2026-08-18T18:40:00+02:00")) },
  { ...note("Casa/Affitto di via Roma.md"), mtime: String(Date.parse("2026-08-17T11:05:00+02:00")) },
  { ...note("Archivio/Prima idea.md"), mtime: String(Date.parse("2026-08-02T21:30:00+02:00")) },
];
const TASKS: readonly { day: string; text: string; doc: string; at: number }[] = [
  { day: "2026-08-17", text: "Spedire la ricevuta", doc: "Casa/Affitto di via Roma.md", at: 8 },
  { day: TODAY, text: "Pagare l'affitto", doc: "Casa/Affitto di via Roma.md", at: 12 },
  { day: TODAY, text: "Rivedere le foto del banco", doc: "Progetti/Il banco che vede.md", at: 40 },
];
const NOTES = {
  "2026-08-04": { title: "2026-08-04", lines: 1 },
  "2026-08-12": { title: "2026-08-12", lines: 2 },
  [TODAY]: { title: TODAY, lines: 3, doc: "Diario/2026-08-19.md" },
};
const BASES = [{ doc: "Opere.base", title: "Opere" }, { doc: "Liste/Libri.base", title: "Libri" }];

/// La Scrivania di una scena: l'ordine e le spunte vivono qui, come
/// l'impostazione e le note vere.
export function deskScene(which: DeskCase) {
  const full = which === "piena";
  let cols: [Tile[], Tile[]] = which === "nessuno" ? [[], []] : [["pinned", "tasks", "base"], ["recent", "month"]];
  let base = full ? "Opere.base" : "Vecchia.base";
  let year = 2026;
  let month = 8;
  const done = new Set<number>([40]);

  const tasks = () =>
    (full ? TASKS : []).map((x) => ({
      ...x,
      title: titleOf(x.doc),
      late: x.day < TODAY,
      done: done.has(x.at),
      toggle: action("desk.toggle", { doc: x.doc, at: x.at }),
      open: open(x.doc),
    }));

  const content = (tile: Tile): { n: number | null; data: unknown } => {
    switch (tile) {
      case "pinned":
        return { n: full ? 5 : 0, data: { items: full ? PINNED : [], more: full ? 3 : 0 } };
      case "recent":
        return { n: full ? RECENT.length : 0, data: { items: full ? RECENT : [] } };
      case "tasks": {
        const all = tasks();
        return {
          n: all.filter((x) => !x.done).length,
          data: { late: all.filter((x) => x.late), today: all.filter((x) => !x.late), more: 0, unread: 0, unserved: false, failed: false },
        };
      }
      case "base": {
        const chosen = BASES.find((x) => x.doc === base) ?? null;
        return {
          n: null,
          data: {
            chosen,
            missing: chosen || !base ? null : { doc: base, title: titleOf(base).replace(/\.base$/, "") },
            no_files: false,
            choices: BASES,
            set: action("desk.base"),
            open: chosen ? open(chosen.doc) : null,
          },
        };
      }
      case "month":
        return {
          n: null,
          data: calendarPayload({
            year,
            month,
            today: TODAY,
            notes: full ? NOTES : {},
            tasks: tasks() as CalendarTask[],
            actions: { open: "desk.day", prev: "desk.month.prev", next: "desk.month.next", today: "desk.month.today" },
          }),
        };
    }
  };

  const tree = (instance: string): UiNode => {
    const all = tasks();
    const payload: DeskBoardPayload = {
      v: 1,
      desk: instance,
      head: {
        today: TODAY,
        week: 34,
        daily: full ? { doc: "Diario/2026-08-19.md", title: TODAY } : null,
        daily_action: action("desk.day", { date: TODAY }),
        late: all.filter((x) => x.late && !x.done).length,
        today_open: all.filter((x) => !x.late && !x.done).length,
      },
      cols: cols.map((tiles, own) =>
        tiles.map((tile) => ({
          tile,
          hide: action("desk.hide", { tile }),
          // Un posto in più nell'altra colonna: là il riquadro si aggiunge.
          drop: cols.map((c, col) =>
            Array.from({ length: c.length + (col === own ? 0 : 1) }, (_, to) => action("desk.move", { tile, col, to })),
          ),
          ...content(tile),
        })),
      ) as unknown as DeskBoardPayload["cols"],
      hidden: ALL.filter((tile) => !cols.flat().includes(tile)).map((tile) => ({
        tile,
        show: [action("desk.show", { tile, col: 0 }), action("desk.show", { tile, col: 1 })] as const,
      })),
    };
    return { node: "custom", ns: "fub:desk", payload, fallback: [{ node: "text", content: "La Scrivania" }] };
  };

  const act = (instance: string, name: string, payload: unknown, fields: readonly FieldValue[] = []): UiNode => {
    const { tile, col = 0, to, at } = (payload ?? {}) as { tile?: Tile; col?: number; to?: number; at?: number };
    if (tile && ALL.includes(tile) && ["desk.move", "desk.hide", "desk.show"].includes(name)) {
      const next = cols.map((c) => c.filter((x) => x !== tile)) as [Tile[], Tile[]];
      if (name !== "desk.hide") next[col === 1 ? 1 : 0].splice(to ?? Infinity, 0, tile);
      cols = next;
    } else if (name === "desk.toggle" && typeof at === "number") {
      if (!done.delete(at)) done.add(at);
    } else if (name === "desk.base") {
      const value = fields.find((f) => f.field === "base")?.value as { value?: unknown } | undefined;
      base = typeof value?.value === "string" ? value.value : "";
    } else if (name === "desk.month.today") {
      [year, month] = [2026, 8];
    } else if (name === "desk.month.prev" || name === "desk.month.next") {
      const at = new Date(Date.UTC(year, month - 1 + (name === "desk.month.next" ? 1 : -1), 1));
      [year, month] = [at.getUTCFullYear(), at.getUTCMonth() + 1];
    }
    return tree(instance);
  };

  return { tree, act };
}
