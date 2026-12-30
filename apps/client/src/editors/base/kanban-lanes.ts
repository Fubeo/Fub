// **Le corsie di una Bacheca**: dai valori della proprietà del raggruppamento
// (`group`) alle colonne che la vista disegna, con il nome che ognuna mostra e
// il valore che una scheda posata lì scrive nella nota.
//
// - Una Selezione o uno Stato del registro dei tipi (T9): le opzioni, anche
//   vuote, nel loro ordine (`choiceLanes`), poi i valori fuori dalle opzioni.
// - Una casella sì/no (dichiarata Casella, o con soli valori sì/no nelle
//   righe): «Sì» e «No» sempre, «Vuoto» se qualche nota non la dice (UX-1808).
//   Le corsie restano i valori del file (`true`, `false`, ""): una scheda
//   posata in «Sì» scrive `true`, non il testo "true", e in «Vuoto» toglie la
//   proprietà.
// - Ogni altra proprietà: i valori come compaiono nelle righe.
import type { LinkTarget } from "../../host/contract";
import { errorText, isErrorKind } from "../../host/errors";
import { t } from "../../i18n/strings";
import { declaredType, type PropertyOption, type PropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { dateShownOn, isoOf, movedDateValue } from "./calendar";
import { cellText, choiceLanes, type BaseCellValue, type BaseExpected, type BaseRow } from "./data";

/// Quante corsie aggiunte a mano tiene una vista.
export const MAX_ADDED_LANES = 128;

/// Le corsie fisse di una casella, nell'ordine in cui si mostrano.
const CHECKBOX_LANES = ["true", "false", ""] as const;

export interface BoardLane {
  /// Il valore della corsia come lo legge `cellText`: lo porta `data-group`.
  readonly name: string;
  /// Il nome mostrato nella testa della corsia.
  readonly label: string;
  readonly members: BaseRow[];
  /// L'opzione del registro dietro la corsia, per una Selezione o uno Stato.
  readonly option: PropertyOption | null;
  /// Una corsia di casella: non si rinomina (sarebbe un testo, non più sì/no).
  readonly fixed: boolean;
}

export interface BoardLanes {
  readonly choice: ReturnType<typeof choiceLanes>;
  readonly checkbox: boolean;
  /// Le righe della pagina per valore, con le corsie aggiunte a mano.
  readonly groups: ReadonlyMap<string, BaseRow[]>;
  readonly lanes: BoardLane[];
  /// Ciò che la nota di una scheda (`row`) posata nella corsia riceve
  /// (`laneWrite`). Una data tiene l'ora che aveva.
  written(name: string, row?: BaseRow): string | null;
  /// Il valore di una nota nuova creata nella corsia (`laneDefault`).
  fresh(name: string): unknown;
}

/// La proprietà fa corsie di casella: il registro la dice Casella, o (senza
/// un tipo dichiarato) ogni valore presente nelle righe è sì/no, e ce n'è
/// almeno uno.
export function isCheckboxLane(declared: string | null, values: Iterable<BaseCellValue | undefined>): boolean {
  if (declared === "checkbox") return true;
  if (declared !== null) return false;
  let seen = false;
  for (const value of values) {
    if (!value || value.kind === "empty") continue;
    if (value.kind !== "bool") return false;
    seen = true;
  }
  return seen;
}

/// Il nome mostrato di una corsia: «Sì», «No», «Vuoto» per una casella; il
/// valore, o «∅» se vuoto, per le altre.
export function laneLabel(name: string, checkbox: boolean): string {
  if (checkbox) {
    if (name === "true") return t("base.kanban.lane_yes");
    if (name === "false") return t("base.kanban.lane_no");
    if (name === "") return t("base.kanban.lane_empty");
  }
  return name || "∅";
}

/// Il valore da scrivere per avere quello letto (`PropertyValue` del core):
/// `undefined` per ciò che non si riscrive uguale (una data, che non dice
/// com'era scritta, un oggetto).
function plainValue(read: unknown): unknown {
  if (!read || typeof read !== "object") return undefined;
  const { kind, value } = read as { kind?: unknown; value?: unknown };
  if (kind === "text" || kind === "number" || kind === "bool") return value;
  if (kind === "link") {
    const target = value as LinkTarget;
    if (target.kind !== "wiki") return undefined;
    const { page, heading, block } = target.value;
    return `[[${page}${block ? `#^${block}` : heading ? `#${heading}` : ""}]]`;
  }
  if (kind !== "list" || !Array.isArray(value)) return undefined;
  const items = value.map((item: unknown) => plainValue(item) ?? dateAsRead(item));
  return items.includes(undefined) ? undefined : items;
}

/// Una data dentro un elenco, scritta com'è: col suo giorno e la sua ora.
function dateAsRead(read: unknown): string | undefined {
  const { year, month, day } = ((read as { value?: unknown } | null)?.value ?? {}) as Record<string, unknown>;
  return typeof year === "number" && typeof month === "number" && typeof day === "number" ? movedDateValue(read, isoOf(year, month, day)) ?? undefined : undefined;
}

/// Il valore che una nota nuova creata nella corsia riceve: quello delle
/// schede che ci stanno, così un numero resta un numero, un elenco un elenco e
/// un link un link; `undefined` non scrive la proprietà (la corsia vuota). Una
/// corsia senza schede ha solo il suo nome: è un numero se lo sono tutti i
/// valori della vista (`numeric`).
export function laneDefault(name: string, checkbox: boolean, member?: unknown, numeric = false): unknown {
  if (name === "") return undefined;
  if (checkbox && (name === "true" || name === "false")) return name === "true";
  const plain = plainValue(member);
  if (plain !== undefined) return plain;
  return numeric && String(Number(name)) === name ? Number(name) : name;
}

/// Il valore JSON che una scheda posata nella corsia scrive nella nota
/// (`note.property.set`); `null` toglie la proprietà. Un nome solo resta un
/// testo: il comando gli dà la specie del valore che la nota aveva.
export function laneWrite(name: string, checkbox: boolean, member?: unknown, numeric = false): string | null {
  const value = laneDefault(name, checkbox, member, numeric);
  return value === undefined ? null : JSON.stringify(value);
}

/// Il valore JSON di una scheda quando la sua corsia prende il nome `next`:
/// della stessa specie di quello letto, e che la corsia nuova mostra uguale.
/// `null` se il nome non basta a dirlo: un link (la corsia mostra solo la nota
/// a cui porta), un oggetto, una voce con dentro una virgola, un numero o una
/// data che `next` non è. Allora non si rinomina niente.
export function laneRename(read: BaseExpected, next: string): string | null {
  if (read.kind === "absent") return JSON.stringify(next);
  const { kind, value } = read.value as { kind: string; value?: unknown };
  switch (kind) {
    case "text": return JSON.stringify(next);
    case "number": return Number.isFinite(Number(next)) && String(Number(next)) === next ? next : null;
    case "bool": return next === "true" || next === "false" ? next : null;
    case "date": {
      const day = new Date(`${next}T00:00:00Z`);
      if ((value as { time?: unknown }).time || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== next) return null;
      return JSON.stringify(movedDateValue(read.value, next));
    }
    case "list": {
      // `cellText` unisce le voci con «, »: si torna indietro solo se nessuna ne ha una sua.
      const plain = (item: unknown): boolean => typeof item === "string" && item !== "" && item.trim() === item && !item.includes(",");
      const items = next.split(", ");
      const were = value as { kind: string; value?: unknown }[];
      return were.every((item) => item.kind === "text" && plain(item.value)) && items.every(plain) ? JSON.stringify(items) : null;
    }
    // Un valore semplice che non va col suo tipo dichiarato: decide il comando.
    case "unknown": return value !== null && typeof value === "object" ? null : JSON.stringify(next);
    default: return null;
  }
}

/// Le corsie aggiunte a mano con `name` in più, al posto di `instead`; nulla
/// se sono già troppe.
export function laneAdded(lanes: Iterable<string>, name: string, instead?: string): Set<string> | null {
  const next = new Set(lanes);
  if (instead !== undefined) next.delete(instead);
  if (next.size >= MAX_ADDED_LANES && !next.has(name)) return null;
  return next.add(name);
}

/// Scrive il nome nuovo nelle `count` note di una corsia, preparate tutte
/// insieme: se la preparazione è rifiutata non si scrive niente. Una nota
/// cambiata altrove (conflitto) non ferma le altre: la corsia nuova c'è già, e
/// dare di nuovo quel nome al resto non si potrebbe. Ogni altro errore ferma.
/// Se qualcuna manca, l'errore dice quante sono passate e perché la prima no.
export async function writeLane<Edit>(prepare: () => Promise<readonly Edit[]>, count: number, write: (edit: Edit) => Promise<unknown>, name: string, next: string): Promise<void> {
  if (count === 0) return;
  let done = 0;
  let failed: { readonly why: unknown } | null = null;
  try {
    for (const edit of await prepare()) {
      try {
        await write(edit);
        done += 1;
      } catch (why) {
        failed ??= { why };
        if (!isErrorKind(why, "conflict")) break;
      }
    }
  } catch (why) {
    failed = { why };
  }
  if (!failed) return;
  const reason = errorText(failed.why);
  throw new Error(done === 0 ? t("base.lane.rename_none", { name, next, reason }) : t("base.lane.rename_failed", { name, next, done, count, reason }));
}

/// Le corsie della Bacheca sulla colonna `key` (la proprietà `property`
/// dietro di lei): `page` sono le righe mostrate, `rows` tutte quelle della
/// vista (per riconoscere una casella anche quando la pagina è vuota),
/// `remembered` le corsie aggiunte a mano.
export function boardLanes(input: {
  readonly types: PropertyTypes;
  readonly key: string;
  readonly property: string | null;
  readonly page: readonly BaseRow[];
  readonly rows: readonly BaseRow[];
  readonly remembered: Iterable<string>;
}): BoardLanes {
  const { key, property } = input;
  const groups = new Map<string, BaseRow[]>();
  for (const row of input.page) {
    const name = cellText(row.values[key]);
    const members = groups.get(name) ?? [];
    members.push(row);
    groups.set(name, members);
  }
  for (const name of input.remembered) if (!groups.has(name)) groups.set(name, []);
  const choice = property === null ? null : choiceLanes(input.types, property, [...groups.keys()]);
  const declared = property === null ? null : declaredType(input.types, property);
  const checkbox = choice === null && isCheckboxLane(declared, input.rows.map((row) => row.values[key]));
  const lane = (name: string, option: PropertyOption | null, fixed: boolean): BoardLane =>
    ({ name, label: laneLabel(name, checkbox), members: groups.get(name) ?? [], option, fixed });
  let lanes: BoardLane[];
  if (choice) lanes = choice.lanes.map((each) => lane(each.name, each.option, false));
  else if (checkbox) {
    const fixed = CHECKBOX_LANES.filter((name) => name !== "" || groups.has(""));
    const outside = [...groups.keys()].filter((name) => !(CHECKBOX_LANES as readonly string[]).includes(name));
    lanes = [...fixed.map((name) => lane(name, null, true)), ...outside.map((name) => lane(name, null, false))];
  } else lanes = [...groups.keys()].map((name) => lane(name, null, false));
  const cells = input.rows.map((row) => row.values[key]).filter((value) => value && value.kind !== "empty");
  const numeric = declared === "number" || (declared === null && cells.length > 0 && cells.every((value) => value!.kind === "number"));
  const member = (name: string): unknown => {
    const row = property === null ? undefined : input.rows.find((each) => cellText(each.values[key]) === name);
    return row?.properties[property!];
  };
  // Una corsia senza schede fra soli elenchi di testo: «a, c» sono due voci,
  // come le mostra `cellText` e come le scrive `laneRename`.
  const lists = choice === null && (declared === null || declared === "list" || declared === "tags") && cells.length > 0
    && cells.every((value) => value!.kind === "list" && value!.value.every((item) => item.kind === "text"));
  const sample = (name: string): unknown => member(name) ?? (lists && name !== ""
    ? { kind: "list", value: name.split(",").map((item) => item.trim()).filter(Boolean).map((value) => ({ kind: "text", value })) } : undefined);
  return {
    choice, checkbox, groups, lanes,
    written: (name, row) => {
      const date = row && property !== null ? dateShownOn(row.properties[property], name) : null;
      return date === null ? laneWrite(name, checkbox, sample(name), numeric) : JSON.stringify(date);
    },
    fresh: (name) => laneDefault(name, checkbox, sample(name), numeric),
  };
}
