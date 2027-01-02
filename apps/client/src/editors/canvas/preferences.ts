// Le preferenze della lavagna su questo computer.
//
// - **Le tredici impostazioni** del gruppo «Lavagna» che il bundle `fub.lavagna`
//   dichiara (`crates/fub-features/src/lavagna.rs`), ciascuna col suo valore di
//   serie. Si leggono dal canale dati e si seguono con `setting_changed`, così
//   un cambio nelle Impostazioni, anche da un'altra finestra, vale subito nelle
//   lavagne aperte. Un valore che non regge la sua specie vale il suo di serie,
//   e la lettura non scrive niente. La cartella dei file trascinati si giudica
//   con le regole dei nomi nuovi (`dropFolderPathOf`).
// - **L'ultimo stato di «Scrivi col mouse»** è uno stato della vista,
//   `canvas.ink_mouse`, uno per computer: si scrive a ogni cambio, e una
//   lavagna che si apre lo riprende solo se «Ricorda se scrivi col mouse» è
//   acceso; altrimenti parte spento. Uno stato che manca o non si legge vale
//   spento.
// - **La penna scelta** nel menu della penna (A19) è lo stato della vista
//   `canvas.pen`, uno per computer: strumento, penna, colore e spessore della
//   Penna e dell'evidenziatore, che cosa cancella la gomma. Si scrive a ogni
//   scelta e una lavagna che si apre la riprende. Uno stato che manca, rotto o
//   di una versione futura vale la scelta di serie; un campo che non si legge
//   vale il suo di serie, uno spessore fuori dall'intervallo va al bordo.
//
// Le chiavi, le scelte, i valori di serie e la lettura pura (`preferencesOf`)
// stanno in `rules/canvas-settings.ts`, fuori da questa cartella: lo stato di
// documento le usa già all'avvio, e non deve portarsi dietro la lavagna. Qui si
// riesporta tutto, e si fa la parte che legge, segue e ricorda.
//
// L'ultima lettura resta qui: una lavagna nuova parte da lì, e la lettura che
// fa la conferma o la corregge.

import { viewStateHere } from "../../state/here";
import { settings } from "../../host/query";
import { isPenId } from "../../ink/pens";
import { onEvent } from "../../state/kernel";
import { DEFAULT_INK_CHOICE, inkWidthOf, type InkPenChoice, type InkPenKind } from "./ink-record";
import {
  DEFAULT_PREFERENCES,
  DROP_FOLDER_KEY,
  DRAG_EMPTY_KEY,
  DROP_FOLDER_PATH_KEY,
  FINGER_MOVES_CARD_KEY,
  FINGER_WRITES_KEY,
  GRID_KEY,
  INK_MOUSE_REMEMBER_KEY,
  LAVAGNA_BUNDLE,
  PARTS_PICKER_KEY,
  PEN_BUTTON_KEY,
  SNAP_KEY,
  SNAP_STEP_KEY,
  TOOLBAR_KEY,
  WHEEL_KEY,
  WORKSPACE_KEY,
  preferencesOf,
  type CanvasPreferences,
} from "../../rules/canvas-settings";

// Le chiavi, le scelte e la lettura stanno nel modulo neutro: qui si riesporta
// tutto, perché `engine.ts` e i test le importano da questo file.
export * from "../../rules/canvas-settings";

/// Le chiavi che la lavagna segue: un cambio di una di queste rilegge.
const FOLLOWED_KEYS: ReadonlySet<string> = new Set([
  INK_MOUSE_REMEMBER_KEY,
  FINGER_MOVES_CARD_KEY,
  FINGER_WRITES_KEY,
  PEN_BUTTON_KEY,
  WHEEL_KEY,
  DRAG_EMPTY_KEY,
  WORKSPACE_KEY,
  TOOLBAR_KEY,
  GRID_KEY,
  SNAP_KEY,
  SNAP_STEP_KEY,
  PARTS_PICKER_KEY,
  DROP_FOLDER_KEY,
  DROP_FOLDER_PATH_KEY,
]);

/// La chiave dello stato di vista che ricorda «Scrivi col mouse».
export const INK_MOUSE_KEY = "canvas.ink_mouse";

let lastPreferences: CanvasPreferences = DEFAULT_PREFERENCES;
let preferenceReads = 0;
let preferenceRead = 0;

/// L'ultimo «Scrivi col mouse» scelto o letto: `null` prima del primo.
let lastInkMouse: boolean | null = null;
/// Le scritture di «Scrivi col mouse» in fila, e quante ne sono partite.
let inkSaving: Promise<void> = Promise.resolve();
let inkSaves = 0;

/// Le impostazioni dell'ultima lettura: quelle di serie prima della prima.
export function currentPreferences(): CanvasPreferences {
  return lastPreferences;
}

/// Legge le impostazioni adesso. Una lettura superata da una più recente non
/// cambia l'ultima; una che non riesce lascia le ultime lette.
async function readPreferences(): Promise<CanvasPreferences> {
  const reading = ++preferenceReads;
  try {
    const read = preferencesOf(await settings(LAVAGNA_BUNDLE));
    if (reading > preferenceRead) {
      preferenceRead = reading;
      lastPreferences = read;
    }
    return read;
  } catch {
    return lastPreferences;
  }
}

/// Legge le impostazioni adesso e a ogni cambio delle tredici chiavi, e le dà a
/// `apply`; una lettura superata da una più recente non arriva. Torna la
/// funzione che smette: chi chiama ne è il proprietario.
export function watchPreferences(apply: (preferences: CanvasPreferences) => void): () => void {
  let generation = 0;
  let stopped = false;
  const read = (): void => {
    const ticket = ++generation;
    void readPreferences().then((preferences) => {
      if (!stopped && ticket === generation) apply(preferences);
    });
  };
  const stop = onEvent("setting_changed", (event) => {
    if (FOLLOWED_KEYS.has(event.key)) read();
  });
  read();
  return () => {
    stopped = true;
    stop();
  };
}

/// `value` come stato ricordato di «Scrivi col mouse»: acceso solo se è
/// `{ on: true }`; ogni altra cosa vale spento.
export function inkMouseOf(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as Record<string, unknown>).on === true;
}

/// Lo stato con cui una lavagna che si apre comincia «Scrivi col mouse»:
/// spento se «Ricorda se scrivi col mouse» è spento, altrimenti l'ultimo
/// ricordato. Legge dopo le scritture in corso; uno stato che non si legge
/// lascia l'ultimo, o spento.
export async function readInkMouse(): Promise<boolean> {
  const here = viewStateHere();
  const { inkMouseRemember } = await readPreferences();
  await inkSaving;
  const ticket = inkSaves;
  try {
    const read = inkMouseOf(await here.read<unknown>(INK_MOUSE_KEY));
    // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
    if (ticket === inkSaves) lastInkMouse = read;
  } catch {
    // Lo stato di vista che non si legge lascia l'ultimo.
  }
  return inkMouseRemember && (lastInkMouse ?? false);
}

/// Ricorda `on`, l'interruttore «Scrivi col mouse» appena cambiato, per le
/// lavagne che si aprono dopo: si scrive sempre, così quando «Ricorda» si
/// accende vale l'ultima scelta. Le scritture vanno in fila, così resta
/// l'ultima; una che non riesce non dice niente, perché è una comodità e il
/// tasto D funziona sempre.
export function saveInkMouse(on: boolean): void {
  lastInkMouse = on;
  inkSaves += 1;
  const here = viewStateHere();
  inkSaving = inkSaving.then(() => here.write(INK_MOUSE_KEY, { on })).catch(() => undefined);
}

/// La chiave dello stato di vista che ricorda la penna scelta.
export const PEN_KEY = "canvas.pen";

/// La versione della forma di `canvas.pen` che questo client scrive e legge.
export const PEN_STATE_VERSION = 1;

/// Lo stato di vista `canvas.pen` come si scrive.
export interface PenState {
  readonly version: typeof PEN_STATE_VERSION;
  readonly tool: InkPenChoice["tool"];
  readonly pen: InkPenKind;
  readonly penColor: string;
  readonly penWidth: number;
  readonly highlighterColor: string;
  readonly highlighterWidth: number;
  readonly eraser: InkPenChoice["eraser"];
}

/// L'ultima penna scelta o letta: `null` prima della prima.
let lastPen: InkPenChoice | null = null;
let penSaving: Promise<void> = Promise.resolve();
let penSaves = 0;

const HEX6 = /^#[0-9a-f]{6}$/i;

/// Lo stato di vista della scelta `choice`.
export function penStateOf(choice: InkPenChoice): PenState {
  return {
    version: PEN_STATE_VERSION,
    tool: choice.tool,
    pen: choice.pen,
    penColor: choice.color.pen,
    penWidth: choice.width.pen,
    highlighterColor: choice.color.highlighter,
    highlighterWidth: choice.width.highlighter,
    eraser: choice.eraser,
  };
}

/// `value` come penna scelta. Uno stato che non è un oggetto o non è della
/// versione di questo client vale la scelta di serie, senza errore; un campo
/// che non si legge vale il suo di serie; uno spessore fuori dall'intervallo
/// va al bordo e al passo del cursore (A19).
export function penChoiceOf(value: unknown): InkPenChoice {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_INK_CHOICE;
  const state = value as Record<string, unknown>;
  if (state.version !== PEN_STATE_VERSION) return DEFAULT_INK_CHOICE;
  const base = DEFAULT_INK_CHOICE;
  const tool = state.tool === "pen" || state.tool === "highlighter" || state.tool === "eraser" ? state.tool : base.tool;
  const pen = typeof state.pen === "string" && isPenId(state.pen) && state.pen !== "highlighter" ? state.pen : base.pen;
  const color = (field: unknown, fallback: string): string => (typeof field === "string" && HEX6.test(field) ? field.toLowerCase() : fallback);
  const eraser = state.eraser === "stroke" || state.eraser === "piece" ? state.eraser : base.eraser;
  return {
    tool,
    pen,
    color: { pen: color(state.penColor, base.color.pen), highlighter: color(state.highlighterColor, base.color.highlighter) },
    width: {
      pen: inkWidthOf("pen", state.penWidth) ?? base.width.pen,
      highlighter: inkWidthOf("highlighter", state.highlighterWidth) ?? base.width.highlighter,
    },
    eraser,
  };
}

/// La penna con cui una lavagna che si apre comincia: l'ultima ricordata su
/// questo computer, o quella di serie. Legge dopo le scritture in corso; uno
/// stato che non si legge lascia l'ultimo.
export async function readPen(): Promise<InkPenChoice> {
  const here = viewStateHere();
  await penSaving;
  const ticket = penSaves;
  try {
    const read = penChoiceOf(await here.read<unknown>(PEN_KEY));
    // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
    if (ticket === penSaves) lastPen = read;
  } catch {
    // Lo stato di vista che non si legge lascia l'ultimo.
  }
  return lastPen ?? DEFAULT_INK_CHOICE;
}

/// Ricorda la penna `choice`, appena scelta, per le lavagne che si aprono
/// dopo. Le scritture vanno in fila, così resta l'ultima; una che non riesce
/// non dice niente: la lavagna aperta tiene la sua scelta.
export function savePen(choice: InkPenChoice): void {
  lastPen = choice;
  penSaves += 1;
  const here = viewStateHere();
  const state = penStateOf(choice);
  penSaving = penSaving.then(() => here.write(PEN_KEY, state)).catch(() => undefined);
}
