// Le colonne «Collegata da» di una Base: `linked_from.<chiave>` nell'`order`
// della vista, calcolate dal core (`fub-features/src/base/linked.rs`) con le
// note che legano la riga nella Relazione `<chiave>`. Si leggono e non si
// scrivono.
import { t } from "../../i18n/strings";

/// Lo spazio solo di Fub delle colonne «Collegata da» (`LINKED_FROM` del core).
export const LINKED_FROM = "linked_from.";

/// La chiave della Relazione che la colonna inverte: tutto ciò che segue il
/// primo `linked_from.`, punti compresi; `null` se la colonna non è di quelle.
export function linkedFromKey(column: string): string | null {
  if (!column.startsWith(LINKED_FROM)) return null;
  const key = column.slice(LINKED_FROM.length);
  return key === "" ? null : key;
}

/// Il nome che la colonna mostra quando il file non gliene dà uno.
export function linkedFromLabel(key: string): string {
  return t("base.linked_from.label", { key });
}
