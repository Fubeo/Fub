// Le modalità di una superficie, viste dai comandi della shell.
//
// `shell.mode.reading` (`Mod-e`), `shell.mode.live` e `shell.mode.source`
// nominano un **ruolo**, non un id: la lettura, la scrittura su una resa, il
// sorgente com'è scritto. Ogni superficie dichiara il ruolo delle proprie
// modalità in `SurfaceMode.contextMode`, ed è lì che i comandi lo cercano: la
// tela chiama «canvas» la sua scrittura su una resa, un profilo nuovo può
// chiamare «draw» e «read» le sue due, e i comandi le trovano senza che la
// shell ne conosca il nome.
//
// Un comando è disponibile soltanto dove porterebbe a qualcosa: una
// superficie con una modalità sola non ne offre nessuno, e il toggle chiede
// una lettura e almeno una scrittura fra cui alternare. La disponibilità è
// della superficie, non della modalità corrente: «Passa a Scrittura» resta
// nell'elenco anche stando già in Scrittura, come il bottone attivo del
// commutatore, perché una scorciatoia assegnata dall'utente che sparisse a
// seconda della modalità ricadrebbe sull'editor sotto, con un effetto diverso.

import type { PaneMode } from "../../host/contract";
import type { SurfaceMode } from "./registry";

/// La superficie ha più di una modalità, e una di queste ha il ruolo chiesto.
export function offersContext(modes: readonly SurfaceMode[], context: PaneMode): boolean {
  return modes.length > 1 && modes.some((mode) => mode.contextMode === context);
}

/// La modalità che `id` nomina: quella con quell'id, altrimenti quella in cui
/// una modalità con quell'id è confluita (`SurfaceMode.formerIds`: i Blocchi
/// di una nota sono dentro Scrittura). `undefined` se nessuna risponde.
export function modeById(modes: readonly SurfaceMode[], id: string | undefined): SurfaceMode | undefined {
  if (id === undefined) return undefined;
  return modes.find((mode) => mode.id === id) ?? modes.find((mode) => mode.formerIds?.includes(id));
}

/// La superficie ha più di una modalità, e una risponde a `id`. Serve ai
/// pochi comandi che nominano una modalità e non un ruolo: `shell.mode.blocks`
/// nomina i Blocchi di una nota, che oggi sono la sua Scrittura.
export function offersMode(modes: readonly SurfaceMode[], id: string): boolean {
  return modes.length > 1 && modeById(modes, id) !== undefined;
}

/// La modalità che un comando di ruolo raggiunge: quella corrente, se ha già
/// quel ruolo (due modalità con lo stesso ruolo non si scavalcano a vicenda),
/// altrimenti la prima dichiarata con quel ruolo. `undefined` dove il ruolo
/// non c'è.
export function modeForContext(
  modes: readonly SurfaceMode[],
  current: string | undefined,
  context: PaneMode,
): SurfaceMode | undefined {
  const here = modes.find((mode) => mode.id === current);
  if (here?.contextMode === context) return here;
  return modes.find((mode) => mode.contextMode === context);
}

/// Il toggle della lettura ha fra cosa alternare: almeno una modalità di
/// lettura e almeno una che non lo è.
export function offersReadingToggle(modes: readonly SurfaceMode[]): boolean {
  return modes.some((mode) => mode.contextMode === "reading")
    && modes.some((mode) => mode.contextMode !== "reading");
}

/// Dove porta `Mod-e`. Da una scrittura, alla prima lettura dichiarata. Dalla
/// lettura, alla scrittura da cui si era partiti in quel riquadro (`remembered`);
/// se quella superficie non la dichiara — il riquadro ha cambiato documento, o
/// il profilo — alla sua predefinita quando è una scrittura, e altrimenti alla
/// prima scrittura che dichiara. Mai a un id scritto qui: la shell non sa come
/// una superficie chiama le sue modalità.
export function readingToggleTarget(
  modes: readonly SurfaceMode[],
  current: string | undefined,
  remembered: string | undefined,
  defaultMode: string | undefined,
): SurfaceMode | undefined {
  if (!offersReadingToggle(modes)) return undefined;
  const here = modes.find((mode) => mode.id === current);
  if (here?.contextMode !== "reading") return modes.find((mode) => mode.contextMode === "reading");
  const writing = (id: string | undefined) =>
    modes.find((mode) => mode.id === id && mode.contextMode !== "reading");
  return writing(remembered)
    ?? writing(defaultMode)
    ?? modes.find((mode) => mode.contextMode !== "reading");
}

/// La superficie si apre in una lettura che dichiara (un disegno, le
/// annotazioni di un PDF, Excalidraw): ricorda la modalità per documento, come
/// `MODE[id]` del simulatore (`svg-view.js` 530), e non per famiglia nel
/// riquadro. Una superficie che si apre in lettura ma vuole la memoria per
/// famiglia non dichiara la predefinita.
export function opensInReading(modes: readonly SurfaceMode[], defaultMode: string | undefined): boolean {
  return modeById(modes, defaultMode)?.contextMode === "reading";
}

/// La modalità in cui la superficie si apre: la predefinita, o la prima.
export function openingMode(modes: readonly SurfaceMode[], defaultMode: string | undefined): SurfaceMode | undefined {
  return modeById(modes, defaultMode) ?? modes[0];
}

/// La «compagna» di quella d'apertura, dove porta `Mod-e`, come nel
/// simulatore (`sheet.js` 195-206, `menus.js` 183-186): da una lettura alla
/// prima scrittura (la Modifica di un disegno o di un PDF); da una scrittura
/// alla prima lettura (la Lettura della nota), o in mancanza alla prima
/// sorgente (il Sorgente della lavagna).
export function toggleCounterpart(modes: readonly SurfaceMode[], defaultMode: string | undefined): SurfaceMode | undefined {
  if (modes.length < 2) return undefined;
  const opening = openingMode(modes, defaultMode);
  if (!opening || opening.toggle === false) return undefined;
  const reachable = modes.filter((mode) => mode.toggle !== false);
  if (opening.contextMode === "reading") return reachable.find((mode) => mode.contextMode !== "reading");
  return reachable.find((mode) => mode.contextMode === "reading")
    ?? reachable.find((mode) => mode.contextMode === "source" && mode.id !== opening.id);
}

/// `Mod-e` ha fra cosa alternare.
export function offersModeToggle(modes: readonly SurfaceMode[], defaultMode: string | undefined): boolean {
  return toggleCounterpart(modes, defaultMode) !== undefined;
}

/// Dove porta `Mod-e` da `current`: alla compagna se non ci si è; dalla
/// compagna, se è una lettura, alla scrittura di prima
/// (`readingToggleTarget`), altrimenti a quella d'apertura.
export function modeToggleTarget(
  modes: readonly SurfaceMode[],
  current: string | undefined,
  remembered: string | undefined,
  defaultMode: string | undefined,
): SurfaceMode | undefined {
  const counterpart = toggleCounterpart(modes, defaultMode);
  if (!counterpart) return undefined;
  if (current !== counterpart.id) return counterpart;
  if (counterpart.contextMode === "reading") return readingToggleTarget(modes, current, remembered, defaultMode);
  return openingMode(modes, defaultMode);
}

/// Controlla che una modalità chiesta a una superficie sia fra quelle
/// dichiarate dalla superficie stessa.
export function requireMode(modes: readonly SurfaceMode[], mode: string): void {
  if (!modes.some((candidate) => candidate.id === mode)) {
    throw new RangeError(`surface mode ${mode} is not supported`);
  }
}
