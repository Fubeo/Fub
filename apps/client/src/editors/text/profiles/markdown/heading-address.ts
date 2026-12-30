// Il testo con cui un link nomina un titolo della nota, se ce n'è uno che
// torna davvero lì. Il testo com'è scritto non basta sempre: un `[[Nota]]` nel
// titolo chiuderebbe il link, e di due titoli uguali il link apre il primo.

import type { EditorState } from "@codemirror/state";
import { plainHeading, resolveSectionAnchor } from "../../../core/section-anchor";
import { headingLinkText } from "./kinds";

/// Ciò che nel titolo non si legge com'è scritto e che qui non si interpreta:
/// HTML, entità, immagini, note a piè di pagina, commenti, revisioni, formule.
const UNREADABLE = /<|&#?\w+;|!\[|\[\^|%%|\{(?:\+\+|--|~~|==|>>)|\$[^$]+\$/;
/// I caratteri che un wikilink usa per sé: dopo un `^` legge un id.
const CLOSES_LINK = /[[\]|^]/;

/// La riga di un titolo senza i `#` che lo chiudono. Un `^id` nuovo prende il
/// loro posto: scritto prima non sarebbe un id, dopo li farebbe diventare testo.
export function withoutClosing(line: string): string {
  return line.replace(/[ \t]+#+[ \t]*$/, "");
}

/// Come un link nomina il titolo `written` (senza i suoi `#`) che comincia
/// alla riga di `from`: com'è scritto, altrimenti senza i segni dei link che
/// contiene. `null` se nessuno dei due porta a quel titolo: serve un `^id`.
export function headingAddress(state: EditorState, from: number, written: string): string | null {
  if (written === "" || UNREADABLE.test(written)) return null;
  const text = CLOSES_LINK.test(written) ? headingLinkText(plainHeading(written)) : written;
  if (text === "") return null;
  const found = resolveSectionAnchor(state.doc.toString(), { kind: "heading", heading: text });
  return found?.from === state.doc.lineAt(from).from ? text : null;
}
