// Le parti del file che il documento non mostra, dette a chi legge: l'host le
// dà come `cosa` o `cosa:blocco`, col blocco contato da zero e un'ultima «…»
// quando ne ha taciute altre (`PackageMeta.missing`).
import { t, type Key } from "../../../i18n/strings";
import { docStateText } from "./strings";

/** Le frasi sono quelle dell'editor di prima, che legge lo stesso elenco. */
const WHAT_KEYS: Readonly<Record<string, Key>> = {
  format: "rich.standing.missing.format",
  header: "rich.standing.missing.header",
  footer: "rich.standing.missing.footer",
  note: "rich.standing.missing.note",
  comment: "rich.standing.missing.comment",
  text_box: "rich.standing.missing.text_box",
  changed: "rich.standing.missing.changed",
  outside: "rich.standing.missing.outside",
};

const MORE = "…";
/** Quanti blocchi si nominano per una parte: oltre si dice quanti sono. */
const PLACES = 6;

export interface MissingRow {
  readonly what: string;
  /** Dove sta, quando l'host lo dice. */
  readonly place: string | null;
}

/** Quante parti manca di mostrare, e se l'host ne ha taciute altre. */
export function missingCount(missing: readonly string[]): { readonly count: number; readonly more: boolean } {
  const more = missing.includes(MORE);
  return { count: missing.length - (more ? 1 : 0), more };
}

/** Una riga per specie, coi blocchi in cui sta; una specie che non si conosce si dice con le altre. */
export function missingRows(missing: readonly string[]): readonly MissingRow[] {
  const groups = new Map<string, Set<number>>();
  let others = false;
  for (const item of missing) {
    const [what = "", block] = item.split(":");
    if (!Object.prototype.hasOwnProperty.call(WHAT_KEYS, what)) {
      others = true;
      continue;
    }
    const blocks = groups.get(what) ?? new Set<number>();
    groups.set(what, blocks);
    if (block !== undefined && /^\d+$/.test(block)) blocks.add(Number(block) + 1);
  }
  const rows: MissingRow[] = [...groups].map(([what, blocks]) => ({ what: t(WHAT_KEYS[what]!), place: placeOf([...blocks].sort((a, b) => a - b)) }));
  if (others) rows.push({ what: docStateText("otherParts"), place: null });
  return rows;
}

function placeOf(blocks: readonly number[]): string | null {
  if (blocks.length === 0) return null;
  const n = blocks.slice(0, PLACES).join(", ");
  if (blocks.length === 1) return docStateText("blockOne", { n });
  const more = blocks.length - PLACES;
  return more > 0 ? docStateText("blockMore", { n, more }) : docStateText("blockMany", { n });
}
