// L'ordine dei nomi in «Tutto» e il posto che distingue due nomi uguali.
//
// Il gruppo dei nomi ha un ordine solo, qualunque cosa dica la pertinenza del
// kernel (UX-2800): prima il file che si chiama proprio come si è scritto,
// estensione o coda del percorso compresa («Esami.base», «Esami/Statistica
// esame»); poi i nomi uguali a ciò che si è scritto; poi quelli che
// cominciano così; poi gli altri. Dentro ogni gradino i documenti vengono
// prima dei file che l'indice non conosce (PDF, immagini), e fra pari resta
// l'ordine del kernel. Il nome si confronta con ciò che si è scritto come fa
// l'indice (`searchKey`): maiuscole e accenti non contano. Due nomi fra loro
// con la chiave di risoluzione (`resolutionKey`): «Però» e «Pero» sono due note.
import { childName, isFolderPage, pageName, resolutionKey, searchKey } from "../../../rules/mirrored";

/// Il path senza l'estensione del file: `Esami/Statistica esame.md` →
/// `Esami/Statistica esame`. Un dotfile non ha estensione.
function withoutExtension(doc: string): string {
  const name = childName(doc);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? doc.slice(0, doc.length - name.length + dot) : doc;
}

/// Il gradino di un nome rispetto a ciò che si è scritto: 0 il file intero,
/// 1 il nome uguale, 2 il nome che comincia così, 3 il resto.
export function nameStep(doc: string, written: string): 0 | 1 | 2 | 3 {
  const wanted = searchKey(written.replace(/^\/+/, ""));
  if (wanted === "") return 3;
  const tail = (path: string): boolean => {
    const key = searchKey(path);
    return key === wanted || key.endsWith(`/${wanted}`);
  };
  if (tail(doc) || (wanted.includes("/") && tail(withoutExtension(doc)))) return 0;
  const name = searchKey(pageName(doc));
  if (name === wanted) return 1;
  return name.startsWith(wanted) ? 2 : 3;
}

/// I nomi in fila: `docs` sono i documenti nell'ordine del kernel (le note
/// per nome, poi quelli trovati per nome di file intero), `files` i file
/// dell'anagrafe. Un file che l'indice dà già fra i documenti non si ripete.
export function rankedNames(docs: readonly string[], files: readonly string[], written: string): string[] {
  const known = new Set(docs);
  const all = [
    ...[...known].map((doc, order) => ({ doc, order, file: 0 })),
    ...files.filter((doc) => !known.has(doc)).map((doc, order) => ({ doc, order, file: 1 })),
  ];
  return all
    .map((each) => ({ ...each, step: nameStep(each.doc, written) }))
    .sort((left, right) => left.step - right.step || left.file - right.file || left.order - right.order)
    .map((each) => each.doc);
}

/// Le cartelle di un documento, dalla radice; la pagina di una cartella
/// (`X/_index.md`, che si chiama `X`) sta nella cartella che contiene `X`.
function foldersOf(doc: string): string[] {
  const segments = doc.split("/").filter(Boolean);
  return segments.slice(0, isFolderPage(doc) ? -2 : -1);
}

/// Per i documenti che nell'elenco portano lo stesso nome di un altro, il
/// pezzo di percorso che li distingue: le ultime cartelle, quante ne servono
/// («Corsi» e «Esami»; «Università › Corsi» e «Lavoro › Corsi»). Se le
/// cartelle sono le stesse (`R1/Stampa.md` e `R1/Stampa.pdf`) si aggiunge
/// l'estensione. `root` è il nome della radice del vault. Un nome che c'è una
/// volta sola non ha posto.
export function homonymPlaces(docs: readonly string[], root: string): Map<string, string> {
  const groups = new Map<string, string[]>();
  for (const doc of new Set(docs)) {
    const key = resolutionKey(pageName(doc));
    const group = groups.get(key);
    if (group) group.push(doc);
    else groups.set(key, [doc]);
  }
  const places = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const folders = group.map(foldersOf);
    const deepest = Math.max(1, ...folders.map((each) => each.length));
    let tails: string[] = [];
    for (let depth = 1; depth <= deepest; depth++) {
      tails = folders.map((each) => each.slice(-depth).join(" › ") || root);
      if (new Set(tails.map(resolutionKey)).size === tails.length) break;
    }
    const counts = new Map<string, number>();
    for (const tail of tails) counts.set(resolutionKey(tail), (counts.get(resolutionKey(tail)) ?? 0) + 1);
    group.forEach((doc, index) => {
      const tail = tails[index]!;
      const name = childName(doc);
      const dot = name.lastIndexOf(".");
      const extension = dot > 0 ? name.slice(dot + 1).toLocaleLowerCase() : "";
      places.set(doc, counts.get(resolutionKey(tail))! > 1 && extension ? `${tail} · ${extension}` : tail);
    });
  }
  return places;
}

/// L'alias per cui una nota è fra i risultati: il primo che contiene tutte le
/// parole scritte, e solo se il nome non le contiene già. L'indice cerca nome e
/// alias insieme, senza accenti; qui si ritrova soltanto quale dei due spiega la riga.
export function matchedAlias(doc: string, aliases: string[], text: string): string | undefined {
  const terms = searchKey(text).split(/\s+/).filter(Boolean);
  const holds = (name: string) => {
    const lower = searchKey(name);
    return terms.every((term) => lower.includes(term));
  };
  if (terms.length === 0 || holds(pageName(doc))) return undefined;
  return aliases.find(holds);
}
