// Una modifica al corpo di un recinto, portata dal testo che la resa ha letto
// alle righe della nota: dentro una citazione o un elenco ogni riga del corpo
// ha davanti un prefisso (`> `, gli spazi della voce) che la resa non vede.

import type { ChangeSpec, EditorState } from "@codemirror/state";
import { withLineBreaks } from "../../line-breaks";

/// Davanti al testo di un recinto stanno solo i `>` delle citazioni e gli spazi
/// delle voci d'elenco.
const LINE_PREFIX = /^[ \t>]*$/;

/// La modifica `edit`, in offset di `body`, sulle righe che seguono quella
/// d'apertura del recinto a `position`. `null` se quelle righe non sono più il
/// testo che la resa ha letto.
export function fenceBodyChange(
  state: EditorState,
  position: number,
  body: string,
  edit: { readonly from: number; readonly to: number; readonly insert: string },
): ChangeSpec | null {
  const { doc } = state;
  if (position < 0 || position > doc.length) return null;
  if (edit.from < 0 || edit.to < edit.from || edit.to > body.length) return null;
  const opener = doc.lineAt(position).number;
  const lines = body.split("\n");
  // L'a capo in fondo al corpo è quello prima della chiusura.
  const closed = lines.length > 1 && lines[lines.length - 1] === "";
  const count = closed ? lines.length - 1 : lines.length;
  if (opener + count > doc.lines) return null;
  const prefixes: string[] = [];
  for (let index = 0; index < count; index++) {
    const text = lines[index]!;
    const written = doc.line(opener + 1 + index).text;
    const prefix = written.slice(0, written.length - text.length);
    if (!written.endsWith(text) || !LINE_PREFIX.test(prefix)) return null;
    prefixes.push(prefix);
  }
  // Le righe nuove hanno il prefisso di una riga con del testo: una riga vuota
  // può averne uno più corto.
  const first = lines.findIndex((line) => line.trim() !== "");
  const prefix = prefixes[first] ?? prefixes[0] ?? "";
  // Righe intere aggiunte o tolte: dall'inizio della riga, col prefisso davanti
  // a ognuna, così quelle attorno restano com'erano.
  const whole = (offset: number) => offset === 0 || body[offset - 1] === "\n";
  if (whole(edit.from) && whole(edit.to) && (edit.insert === "" || edit.insert.endsWith("\n"))) {
    const lineStart = (offset: number) => doc.line(Math.min(opener + body.slice(0, offset).split("\n").length, doc.lines)).from;
    const insert = edit.insert.replace(/^(?=.)/gm, prefix);
    return { from: lineStart(edit.from), to: lineStart(edit.to), insert: withLineBreaks(state, insert) };
  }
  const at = (offset: number): number => {
    const before = body.slice(0, offset);
    const index = Math.min(before.split("\n").length, count) - 1;
    const lineStart = lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
    return doc.line(opener + 1 + index).from + prefixes[index]!.length + Math.min(offset - lineStart, lines[index]!.length);
  };
  return { from: at(edit.from), to: at(edit.to), insert: withLineBreaks(state, edit.insert.replaceAll("\n", `\n${prefix}`)) };
}
