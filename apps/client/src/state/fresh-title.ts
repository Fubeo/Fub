// Le note appena nate col nome di serie (UX-412): chi viene da Notion scrive
// prima il titolo. Il gesto che crea la nota senza un nome scelto
// (`new-note.ts`: «Crea un file nuovo → Nota», Ctrl+N, la palette) la segna
// qui quando l'ha aperta e le ha dato il fuoco; l'editor che la mostra porta
// il cursore nel titolo e toglie il segno: subito se ha già il fuoco, se no la
// prima volta che lo prende. Una nota aperta in ogni altro modo non è mai
// segnata: il cursore non va nel titolo.
//
// Il segno si mette dopo l'apertura, non prima: aprire una nota le dà il fuoco
// più di una volta (il riquadro che la mostra, poi chi l'ha creata), e un
// titolo preso alla prima tornerebbe al testo alla seconda.
//
// Il segno vale una volta sola e per pochi documenti: uno che nessun editor
// raccoglie (la nota aperta in Lettura o in Sorgente) non resta per sempre.

const LIMIT = 8;
const fresh = new Set<string>();
const listeners = new Set<(doc: string) => void>();

/// `doc` è appena nata col nome di serie, ed è aperta.
export function markFreshTitle(doc: string): void {
  fresh.delete(doc);
  fresh.add(doc);
  while (fresh.size > LIMIT) fresh.delete(fresh.values().next().value!);
  for (const listener of [...listeners]) listener(doc);
}

/// `doc` era segnata: il segno si toglie, e la risposta vale una volta sola.
export function takeFreshTitle(doc: string): boolean {
  return fresh.delete(doc);
}

/// Avvisa `listener` di ogni nota segnata; torna chi smette di avvisarlo.
export function onFreshTitle(listener: (doc: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
