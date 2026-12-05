// Come il Markdown scrive un rimando a un'altra voce del vault.
//
// La shell dice **cosa** mettere nel documento — un allegato appena
// depositato, una nota trascinata dall'albero — e il profilo dice **come**:
// la sintassi è del formato, non di chi deposita il file.
import { EditorSelection, type StateCommand } from "@codemirror/state";
import type { SurfaceReference } from "../../../core/registry";
import { mediaKindOfId } from "../../../media/media-types";

/// Il Markdown di un rimando. Immagini, audio, video e PDF si incorporano,
/// perché la lettura li sa mostrare; ogni altro allegato diventa un link col
/// suo nome — prima uno zip diventava un'immagine rotta. Una nota diventa un
/// wikilink col nome che la risolve, o un link Markdown col suo titolo quando
/// il vault vuole i percorsi; una pagina web un link col titolo del
/// collegamento.
export function markdownReference(reference: SurfaceReference): string {
  if (reference.kind === "note") {
    return reference.link === undefined
      ? `[[${reference.name}]]`
      : `[${reference.name.replace(/[[\]\\]/g, "\\$&")}](${reference.link})`;
  }
  if (reference.kind === "web") {
    const destination = /[\s()<>]/.test(reference.url) ? `<${reference.url.replace(/[<>]/g, encodeURIComponent)}>` : reference.url;
    return `[${reference.title.replace(/[[\]\\]/g, "\\$&")}](${destination})`;
  }
  const link = reference.link;
  let name = link.split("/").pop() ?? link;
  try {
    name = decodeURIComponent(name);
  } catch {
    // Un nome non codificato resta com'è.
  }
  if (mediaKindOfId(name) !== "other") return `![](${link})`;
  return `[${name.replace(/[[\]\\]/g, "\\$&")}](${link})`;
}

/// Le righe che stanno in un contenitore (citazione, voce di elenco, riga di
/// tabella): lì un incorporamento resta dove cade, perché una riga vuota
/// chiuderebbe il contenitore.
const CONTAINER_LINE = /^\s*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]|\|)/;

/// Scrive al cursore i rimandi `text`; gli incorporamenti (un'immagine, un PDF
/// depositati) vanno in un blocco loro (IMP-720). Prima finivano attaccati al testo
/// della riga, `![](x.png)Il testo…`, e nella Scrittura l'immagine copriva le
/// parole: ora una riga vuota li separa dal testo che sta prima e dopo,
/// anche sulle righe vicine, perché senza la riga vuota il Markdown li
/// legge nello stesso paragrafo. Dentro un contenitore restano dove cadono.
/// Il cursore va dopo, sul testo che segue. I rimandi scritti come link
/// (una nota, uno zip) restano nel testo, al cursore.
export function insertReferencesAtCursor(text: string): StateCommand {
  return insertReferencesAt(text, null);
}

/// Come `insertReferencesAtCursor`, ma nel punto `at` del testo quando c'è:
/// il punto dove una voce trascinata dall'albero è caduta. La regola del
/// blocco è la stessa: un'immagine lasciata in mezzo a una riga non si attacca
/// alle sue parole (IMP-720, anche dall'albero).
export function insertReferencesAt(text: string, at: number | null): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly || !text) return false;
    const doc = state.doc;
    let { from, to } = at === null ? state.selection.main : { from: at, to: at };
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    let prefix = "";
    let suffix = "";
    const embeds = text.split("\n").every((each) => each.startsWith("!["));
    if (embeds && !CONTAINER_LINE.test(first.text)) {
      const before = doc.sliceString(first.from, from);
      const after = doc.sliceString(to, last.to);
      if (before.trim()) {
        prefix = "\n\n";
        from -= before.length - before.trimEnd().length;
      } else if (first.number > 1 && doc.line(first.number - 1).text.trim()) {
        prefix = "\n";
      }
      if (after.trim()) {
        suffix = "\n\n";
        to += after.length - after.trimStart().length;
      } else if (last.number < doc.lines && doc.line(last.number + 1).text.trim()) {
        suffix = "\n";
      }
    }
    const insert = `${prefix}${text}${suffix}`;
    dispatch(state.update({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(from + insert.length),
      userEvent: at === null ? "input" : "input.drop",
      scrollIntoView: true,
    }));
    return true;
  };
}
