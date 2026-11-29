// Una riga del rapporto di un trasferimento, nella lingua di chi guarda.
//
// Il rapporto d'import (o d'export) arriva come JSON nell'esito del job e il
// kernel non lo risolve: ogni riga porta la frase come chiave con i suoi
// argomenti (`text`) e, come ripiego, la stessa frase in inglese (`message`).
// Le frasi le scrive Rust accanto a chi le dice; qui arrivano generate in
// `transfer-notes.generated.json`
// (`UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_transfer_notes`).
// Una chiave che il catalogo non conosce (un provider di terzi, un rapporto
// di una versione più nuova) e una riga senza chiave mostrano `message`: il
// testo c'è sempre, anche quando la lingua non è quella giusta.

import type { TransferNote, TransferNoteArg } from "../host/contract-settings";
import { catalogLanguage, expand, languageCurrent } from "../i18n/strings";
import phrases from "./transfer-notes.generated.json";

type Phrase = { readonly it: string; readonly en: string };

const TEXTS: Readonly<Record<string, Phrase>> = phrases.testi;

/// Il valore di un argomento come si legge dentro la frase: il testo così
/// com'è, i numeri come li scrive il kernel (cifre senza separatori).
function shown(arg: TransferNoteArg): string {
  const value = arg.value?.value;
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "";
}

/// Il testo di una riga del rapporto: la frase nella lingua dell'interfaccia
/// se il catalogo la conosce, altrimenti il ripiego in `message`.
export function transferNoteText(note: TransferNote): string {
  const said = note.text;
  if (!said || typeof said.key !== "string") return note.message;
  if (!Object.prototype.hasOwnProperty.call(TEXTS, said.key)) return note.message;
  const phrase = TEXTS[said.key]!;
  const template = catalogLanguage(languageCurrent()) === "en" ? phrase.en : phrase.it;
  const args: Record<string, string> = {};
  for (const arg of said.args ?? []) {
    if (arg && typeof arg.name === "string") args[arg.name] = shown(arg);
  }
  return expand(template, args);
}

/// La riga con la voce a cui si riferisce davanti, come la mostrano la
/// finestra d'import e quella d'export.
export function transferNoteLine(note: TransferNote): string {
  const text = transferNoteText(note);
  return note.entry ? `${note.entry}: ${text}` : text;
}
