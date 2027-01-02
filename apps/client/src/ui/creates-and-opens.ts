// I comandi del kernel che fanno nascere un documento e poi lo aprono al posto
// di ciò che si vede. Se la scheda davanti tiene del testo che non può lasciare,
// si sa prima di crearli: dopo, il file ci sarebbe e nessuno l'avrebbe aperto.

/// Per nome e non dall'esito, che arriva a cosa fatta. Un comando nuovo che crea
/// e apre entra qui. `note.restore` naviga anche lui, ma rimette al suo posto un
/// file che c'era: ripristinarlo ha senso anche senza aprirlo.
const CREATES_AND_OPENS: ReadonlySet<string> = new Set([
  "note.create",
  "note.duplicate",
  "note.from_template",
  "note.from_type",
  "note.daily",
  "note.unique",
  "base.create",
  "canvas.create",
  "canvas.from_note",
  "drawing.create",
  "pdf.annotate",
]);

/// Chi sa se il riquadro col fuoco può mostrare un documento ancora da creare
/// (`leavesFor(null)` di `state/leave-pane.ts`); se no l'ha già detto.
export interface RoomForNew {
  leavesForNew?(): true | Promise<boolean>;
}

/// Fa `go` se il comando `id` non crea e apre, o se il riquadro lascia il posto.
/// Se non deve aspettare nessuno lo fa subito, nello stesso gesto.
export function whenRoomFor(id: string, host: RoomForNew, go: () => void, refused: () => void = () => {}): void {
  const may = CREATES_AND_OPENS.has(id) ? host.leavesForNew?.() ?? true : true;
  if (may === true) go();
  else void may.then((ok) => (ok ? go() : refused()));
}
