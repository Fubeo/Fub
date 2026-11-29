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
import { t } from "../../i18n/strings";
import { declaredType, type PropertyOption, type PropertyTypes } from "../text/profiles/markdown/page/properties/kind";
import { cellText, choiceLanes, type BaseCellValue, type BaseRow } from "./data";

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

/// Il valore JSON che una scheda posata nella corsia scrive nella nota
/// (`note.property.set`); `null` la toglie (la corsia «Vuoto» di una casella).
export function laneWrite(name: string, checkbox: boolean): string | null {
  if (checkbox && (name === "true" || name === "false")) return name;
  if (checkbox && name === "") return null;
  return JSON.stringify(name);
}

/// Il valore che una nota nuova creata nella corsia riceve; `undefined` non
/// scrive la proprietà.
export function laneDefault(name: string, checkbox: boolean): unknown {
  if (checkbox && (name === "true" || name === "false")) return name === "true";
  if (checkbox && name === "") return undefined;
  return name;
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
  return { choice, checkbox, groups, lanes };
}
