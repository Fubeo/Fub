// La rinomina dal titolo del foglio, offerta a chi non disegna il titolo.
//
// Il campo del nome nel titolo è della cornice che disegna la testata (nello
// Scrittoio `shells/scrittoio/sheets/title-rename.ts`); il menu «…» del
// riquadro è del pannello del documento (`panels/document.ts`), che la cornice
// non la conosce. Il verso è questo: la cornice offre l'apertura del campo, il
// menu la chiede. Una cornice senza titolo rinominabile non offre niente, e il
// menu non mostra la voce: una voce che non fa niente non c'è.
//
// È una strada sola: la voce del menu apre lo stesso campo del doppio clic e
// di F2 sul titolo, con la stessa regola sul nome e la stessa rinomina.

/// Apre il campo del nome nel titolo del riquadro `pane`; `false` se quel
/// riquadro adesso non ha un titolo da rinominare.
export type TitleRenameOpener = (pane: string) => boolean;

let opener: TitleRenameOpener | null = null;

/// La cornice offre il campo del titolo. Il disposer lo ritira, e soltanto se
/// è ancora il suo.
export function offerTitleRename(open: TitleRenameOpener): () => void {
  opener = open;
  return () => {
    if (opener === open) opener = null;
  };
}

/// Se una cornice offre la rinomina dal titolo.
export function titleRenameOffered(): boolean {
  return opener !== null;
}

/// Apre il campo del nome nel titolo di `pane`; `false` se non si è aperto.
export function openTitleRename(pane: string): boolean {
  return opener?.(pane) ?? false;
}
