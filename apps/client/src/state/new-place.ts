// Dove nasce un file nuovo quando chi lo crea non dice una cartella: la regola
// è una sola, per ogni porta (il «+» dell'albero e il suo menu «Nuovo», il
// menu File, Ctrl+N, «Nuova cartella» della palette) e per ogni tipo.
//
// 1. La cartella scelta nell'albero: l'ultima cliccata, finché resta la
//    scelta (una nota aperta da altrove la toglie). È ciò che fanno i file
//    manager e Obsidian: si crea dove si è.
// 2. Per una nota, `files.new-note-folder` con `./`: accanto alla nota
//    aperta (il valore di serie). È un'impostazione delle note: un foglio o
//    una cartella non la seguono.
// 3. Lo spazio attivo.
// 4. Niente: per una nota decide il kernel (la cartella configurata, o la
//    radice), per il resto la radice.
//
// La scelta dell'albero la conosce l'albero (`panels/explorer-chosen.ts`):
// qui arriva da una porta, perché lo stato non dipende dai pannelli.
import { state } from "./store";
import { folderOfOpenNote } from "./vault";

/// Chi sa quale cartella è scelta nell'albero: `null` se nessuna.
export type ChosenFolder = () => string | null;

let chosen: ChosenFolder | null = null;

/// Dice chi sa la cartella scelta; restituisce chi lo toglie. Chi toglie una
/// porta già sostituita da un'altra non toglie quella nuova.
export function registerChosenFolder(read: ChosenFolder): () => void {
  chosen = read;
  return () => {
    if (chosen === read) chosen = null;
  };
}

/// La cartella scelta nell'albero, se c'è.
export function chosenFolder(): string | null {
  return chosen?.() ?? null;
}

/// La cartella dove nasce un file nuovo che non è una nota — una cartella,
/// un foglio, un disegno — se chi lo crea non ne dice una ("" è la radice).
export function newEntryPlace(): string {
  return chosenFolder() ?? state.activeSpace ?? "";
}

/// La cartella dove nasce una nota nuova se chi la crea non ne dice una;
/// `undefined` lascia decidere il kernel (la cartella configurata, o la
/// radice).
export async function newNotePlace(): Promise<string | undefined> {
  const picked = chosenFolder();
  if (picked !== null) return picked;
  // Una cartella delle nuove note con `./` segue la nota aperta, e vince
  // sullo spazio: è la scelta esplicita di chi lavora per progetto.
  return (await folderOfOpenNote()) ?? state.activeSpace ?? undefined;
}
