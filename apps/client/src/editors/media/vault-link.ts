// Il link a un file del vault scritto senza sapere dove finirà (appunti) o con
// un nome che un wikilink non regge: `[[C #]]` sarebbe il titolo vuoto della
// nota «C». La regola sta qui una volta, per le voci «Copia» e per le proposte.
import { encodeSegment, relativeUrl } from "./attachment-target";

/// Un wikilink sa nominare `target`: `Appunti C#` no, perché il `#` aprirebbe
/// un titolo, e così `^`, `|` e le quadre. Quelle note si collegano con un link
/// Markdown, che i segni li codifica.
export function writableInWikilink(target: string): boolean {
  return !/[[\]|#^]/.test(target);
}

/// Il testo di un link Markdown, coi segni che lo chiuderebbero (e la barra,
/// che in una tabella aprirebbe un'altra cella) scritti come lettere.
function linkLabel(text: string): string {
  return text.replace(/[[\]\\|]/g, "\\$&");
}

/// Ciò che segue il `#`, in un link Markdown: `^id` e `page=3` restano com'è
/// scritto, un titolo si codifica.
function linkFragment(fragment: string): string {
  return /^(?:\^[\w-]+|page=\d+)$/.test(fragment) ? fragment : encodeSegment(fragment);
}

/// Il link Markdown a `doc` dalla radice del vault: vale in qualunque nota.
export function rootLink(doc: string, label: string, fragment = ""): string {
  return `[${linkLabel(label)}](/${relativeUrl("", doc)}${fragment === "" ? "" : `#${linkFragment(fragment)}`})`;
}

/// Il link a `doc`: il wikilink a `target` (senza, il percorso), o il link
/// Markdown dalla radice se `target` ha segni che un wikilink usa per sé.
export function vaultLink(doc: string, options: { target?: string; fragment?: string; embed?: boolean } = {}): string {
  const { target = doc, fragment = "", embed = false } = options;
  const link = writableInWikilink(target)
    ? `[[${target}${fragment === "" ? "" : `#${fragment}`}]]`
    : rootLink(doc, target.slice(target.lastIndexOf("/") + 1), fragment);
  return embed ? `!${link}` : link;
}
