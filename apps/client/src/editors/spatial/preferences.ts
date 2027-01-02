// Lo spazio di lavoro e la griglia con cui la superficie apre l'editor del
// disegno.
//
// - **Lo spazio di lavoro** è l'impostazione del vault `draw.workspace`
//   («Completo» o «Semplice»), che dichiara il bundle `fub.draw`, e gli
//   strumenti della colonna sono `draw.toolbar`: si leggono dal canale dati e
//   si seguono con `setting_changed`, così un cambio nelle Impostazioni vale
//   subito anche nei disegni aperti. L'editor le scrive dal menu «Disegno» e
//   da «Personalizza la barra…». Il livello `draw.level` e le parti
//   `draw.custom` delle versioni precedenti non si leggono più (ADR 0231):
//   un vault che le ha le tiene nel file, com'erano.
// - **La griglia**, con le guide intelligenti, è uno stato della vista, della
//   macchina e non del vault: l'ultima scelta, con cui si apre ogni disegno
//   dopo. Non entra né nel file del disegno né in quello delle impostazioni
//   del vault, che a ogni `#` cambierebbe, e su un vault condiviso
//   cambierebbe la griglia degli altri.
// - **Le scelte di «Esporta»** sono anche loro uno stato della vista, per
//   disegno: gli ultimi disegni esportati, ognuno con le sue.
// - **I colori recenti** sono uno stato della vista come la griglia: quelli
//   scelti per ultimi, in qualunque disegno, che la sezione «Colori del
//   documento» e il menu radiale offrono in ogni disegno che si apre dopo.
// - **I suggerimenti brevi** si accendono con l'impostazione della macchina
//   `draw.suggestions`, che la loro casella scrive; quelli già visti sono uno
//   stato della vista, così nessuno torna in un altro disegno. Una superficie
//   che ne mostra uno lo dice alle altre aperte.
//
// L'ultima lettura resta qui: una superficie nuova parte da lì, e la lettura
// che fa la conferma o la corregge, senza che la barra cambi sotto gli occhi
// a ogni disegno che si apre.

import { errorText } from "../../host/errors";
import { api } from "../../host/ipc";
import { viewStateHere } from "../../state/here";
import { settings } from "../../host/query";
import { t } from "../../i18n/strings";
import { onEvent } from "../../state/kernel";
import { notify } from "../../ui/notify";
import { validCurve } from "../../ink/input/pressure";
import { exportMemoryOf, type ExportMemory } from "./tools/export-plan";
import { isPenId } from "../../ink/pens";
export { PENS_KEY, currentSavedPens, readSavedPens, saveSavedPens, watchSavedPens } from "../../state/saved-pens";
import { DEFAULT_GRID, isBarrelAction, isEraseMode, isFidelity, isPenOutput, validClosed, validStep, validSteady, validSteps, type Grid } from "./tools/grid";
import { RECENT_COLORS } from "./tools/palette";
import { SPAZI_COMPLETO, TOOLS, type ToolId, type Workspace } from "./tools/registry";
import { DEFAULT_MINE_WIDTHS, DEFAULT_WIDTH_UNIT, isWidthUnit, type WidthUnit } from "./tools/editor/spessore";
import { createDefaultRadialState, radialStateOf, type RadialSlotsState } from "./tools/editor/radiale-voci";
import { leggiSpazi, salvaSpazio, type SpazioSalvato, spaziUsabili } from "./tools/saved-workspaces";
import { remembered } from "./remembered";
import type { SettingEntry } from "../../host/contract";
import type { Suggested } from "./tools/suggestions";
import type { BarraDisegno } from "./tools/editor/state";

/// Il bundle che dichiara lo spazio di lavoro.
const DRAW_BUNDLE = "fub.draw";

/// L'impostazione dello spazio di lavoro: un id, di serie `full`.
export const WORKSPACE_KEY = "draw.workspace";

/// L'impostazione degli spazi di lavoro salvati: un elenco di voci JSON, ognuna
/// con la sua versione (`"v": 1`).
export const SAVED_WORKSPACES_KEY = "draw.workspaces";

/// L'impostazione degli strumenti della colonna.
export const TOOLBAR_KEY = "draw.toolbar";

/// La chiave dello stato di vista che ricorda la griglia.
export const GRID_KEY = "draw.grid";

/// La chiave dello stato di vista che ricorda le scelte di «Esporta».
export const EXPORT_KEY = "draw.export";

/// Di quanti disegni si ricordano le scelte di «Esporta»: gli ultimi
/// esportati.
export const EXPORT_MEMORIES = 100;

/// La chiave dello stato di vista che ricorda i colori recenti.
export const COLORS_KEY = "draw.colors";

/// L'impostazione della macchina che accende i suggerimenti brevi.
export const SUGGESTIONS_KEY = "draw.suggestions";

/// La chiave dello stato di vista che ricorda i suggerimenti già visti, o
/// che non servono più.
export const SUGGESTED_KEY = "draw.suggested";

/// La chiave dello stato di vista che ricorda «Usa cursori di precisione» (K6 T11, cursori): la croce al posto
/// del cursore degli strumenti che disegnano. Sta nello stato di vista della macchina, come la griglia.
export const PRECISE_CURSORS_KEY = "draw.preciseCursors";

/// La chiave dello stato di vista che ricorda dove stanno gli strumenti del disegno da scrivania
/// (≡ › «Barra fluttuante»): `"fluttuante"` (di serie, come nel simulatore) o `"colonna"`.
export const BARRA_KEY = "draw.barra";

/// La chiave dello stato di vista che ricorda i numeri delle forme del Semplice
/// (Piano 8 T4: raggio del rettangolo arrotondato, lati del poligono, punte della stella).
export const SHAPES_KEY = "draw.shapes";
export const PINNED_KEY = "draw.pinned";
export const WIDTHS_KEY = "draw.widths";
export const RADIAL_KEY = "draw.radial";
/// La scheda del colore della cornice (Piano 8 T16): «Colore a piacere» aperto
/// o chiuso e il modo del codice, come `fub.sim.svc` del prototipo.
export const COLOR_SHEET_KEY = "draw.colorSheet";

export interface PinnedToolsPrefs {
  readonly simple: readonly string[];
  readonly full: readonly string[];
  readonly keep: boolean;
}

export const DEFAULT_PINNED: PinnedToolsPrefs = { simple: [], full: [], keep: false };
export const PINNED_MAX = 6;

export interface WidthsPrefs {
  readonly unit: Readonly<Record<Workspace, WidthUnit>>;
  readonly mine: readonly number[];
}

export const DEFAULT_WIDTHS_PREFS: WidthsPrefs = {
  unit: { ...DEFAULT_WIDTH_UNIT },
  mine: [...DEFAULT_MINE_WIDTHS],
};

export interface ShapeOptions {
  readonly radius: number;
  readonly sides: number;
  readonly points: number;
}

export const DEFAULT_SHAPES: ShapeOptions = {
  radius: 12,
  sides: 6,
  points: 5,
};

export const SHAPE_LIMITS = {
  radius: [0, 400] as const,
  sides: [3, 24] as const,
  points: [3, 24] as const,
};

let lastGrid: Grid = DEFAULT_GRID;
/// Le scritture della griglia in fila, e quante ne sono partite.
let saving: Promise<void> = Promise.resolve();
let saves = 0;
/// Le scritture delle scelte di «Esporta» in fila.
let exporting: Promise<void> = Promise.resolve();
let lastColors: readonly string[] = [];
/// Le scritture dei colori recenti in fila, e quante ne sono partite.
let coloring: Promise<void> = Promise.resolve();
let colorSaves = 0;
/// I suggerimenti dell'ultima lettura o dell'ultima scelta: `null` prima
/// della prima lettura riuscita.
let lastSuggested: Suggested | null = null;
/// Le scritture dei suggerimenti visti in fila, e quante ne sono partite.
let suggesting: Promise<void> = Promise.resolve();
let suggestedSaves = 0;
/// Le superfici aperte che seguono i suggerimenti.
const suggestedWatchers = new Set<(suggested: Suggested) => void>();
/// La scelta dei cursori di precisione dell'ultima lettura o scrittura riuscita, e le scritture in fila (come
/// la griglia, ma una scrittura che non riesce non la cambia).
let lastPreciseCursors = false;
let preciseCursorsSaving: Promise<void> = Promise.resolve();
let preciseCursorsSaves = 0;
let lastBarra: BarraDisegno = "fluttuante";
let barraSaving: Promise<void> = Promise.resolve();
let barraSaves = 0;

/// Lo spazio di lavoro e gli strumenti della colonna, come li dicono le
/// impostazioni.
export interface WorkspaceChoice {
  /// Lo spazio in uso: `full`, `simple`, un preset o uno salvato. Un id che
  /// nessuno conosce vale `full`.
  readonly space: string;
  /// Lo spazio di base dell'editor: `simple` solo per il Semplice, altrimenti
  /// `full`. Gli strumenti offerti si decidono da qui.
  readonly workspace: Workspace;
  /// Gli spazi salvati che si usano, in ordine.
  readonly saved: readonly SpazioSalvato[];
  /// Le voci di `draw.workspaces` com'erano lette, per riscriverle senza
  /// perdere quelle che non si capiscono.
  readonly savedRaw: readonly string[];
  /// Vuoto: la colonna di serie.
  readonly toolbar: readonly ToolId[];
  /// I nomi di `draw.toolbar` che questa versione non conosce: non contano, e
  /// chi riscrive la colonna li riporta.
  readonly toolbarOthers?: readonly string[];
}

/// Chi segue lo spazio di lavoro (`watchWorkspace`).
const workspaceWatchers = new Set<(choice: WorkspaceChoice) => void>();
let lastWorkspace: WorkspaceChoice = { space: "full", workspace: "full", saved: [], savedRaw: [], toolbar: [] };
/// Lo spazio e la colonna che il disco ha di sicuro: ci si torna quando una
/// scrittura non riesce.
let writtenWorkspace: WorkspaceChoice = lastWorkspace;
let workspaceSaves = 0;
let toolbarSaves = 0;
let workspaceReads = 0;
let workspaceRead = 0;

/// Gli strumenti di `value`, in ordine e una volta sola; ciò che non è uno
/// strumento non conta.
function toolbarOf(value: unknown): ToolId[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(TOOLS.map((tool) => tool.id));
  return [...new Set(value.filter((item): item is ToolId => typeof item === "string" && known.has(item)))];
}

/// I nomi di `value` che non sono strumenti di questa versione.
function othersOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(TOOLS.map((tool) => tool.id));
  return value.filter((item): item is string => typeof item === "string" && !known.has(item));
}

/// Lo spazio e la colonna dalle impostazioni `entries` del bundle. Nessuna
/// scelta: «Completo», colonna di serie.
export function workspaceOf(entries: readonly SettingEntry[]): WorkspaceChoice {
  const entry = (key: string): SettingEntry | undefined => entries.find((one) => one.spec.key === key);
  const chosen = (key: string): unknown => {
    const one = entry(key);
    return one === undefined || one.source === "default" ? undefined : one.value;
  };
  const savedRaw = savedRawOf(chosen(SAVED_WORKSPACES_KEY));
  const saved = spaziUsabili(leggiSpazi(savedRaw));
  // Uno spazio che nessuno conosce (scritto a mano, o salvato e poi tolto)
  // vale Completo: il valore resta nel file, come l'ha scritto chi l'ha messo.
  const stored = chosen(WORKSPACE_KEY);
  const space = typeof stored === "string" && spaceKnown(stored, saved) ? stored : "full";
  const toolbar = chosen(TOOLBAR_KEY);
  const others = othersOf(toolbar);
  return {
    space,
    workspace: space === "simple" ? "simple" : "full",
    saved,
    savedRaw,
    toolbar: toolbarOf(toolbar),
    ...(others.length === 0 ? {} : { toolbarOthers: others }),
  };
}

/// Le voci di `draw.workspaces` come stringhe: ciò che non è un elenco di
/// stringhe non conta.
function savedRawOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/// Vero se `id` è uno spazio che esiste: uno di serie, un preset o uno salvato.
function spaceKnown(id: string, saved: readonly SpazioSalvato[]): boolean {
  return id === "full" || id === "simple" || (SPAZI_COMPLETO as readonly string[]).includes(id) || saved.some((each) => each.id === id);
}

/// Lo spazio e la colonna dell'ultima lettura.
export function currentWorkspace(): WorkspaceChoice {
  return lastWorkspace;
}

/// Legge lo spazio e la colonna adesso e a ogni cambio delle due chiavi,
/// e li dà a `apply`; una lettura superata da una più recente non arriva, e
/// una che non riesce lascia gli ultimi letti. Torna la funzione che smette.
export function watchWorkspace(apply: (choice: WorkspaceChoice) => void): () => void {
  let generation = 0;
  let stopped = false;
  const read = (): void => {
    const ticket = ++generation;
    const reading = ++workspaceReads;
    void settings(DRAW_BUNDLE)
      .then((entries) => {
        const choice = workspaceOf(entries);
        if (reading > workspaceRead) {
          workspaceRead = reading;
          lastWorkspace = choice;
          writtenWorkspace = choice;
        }
        return choice;
      })
      .catch(() => lastWorkspace)
      .then((choice) => {
        if (!stopped && ticket === generation) apply(choice);
      });
  };
  workspaceWatchers.add(apply);
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === WORKSPACE_KEY || event.key === TOOLBAR_KEY || event.key === SAVED_WORKSPACES_KEY) read();
  });
  read();
  return () => {
    stopped = true;
    workspaceWatchers.delete(apply);
    stop();
  };
}

/// Rimette ciò che era scritto, dopo una scrittura che non è riuscita: nessun cambio
/// lo direbbe alle superfici aperte, che mostrano già la scelta nuova.
function workspaceBack(written: Partial<WorkspaceChoice>): void {
  lastWorkspace = { ...lastWorkspace, ...written };
  for (const watcher of [...workspaceWatchers]) watcher(lastWorkspace);
}

/// Scrive lo spazio `space` (un id: `full`, `simple`, un preset o uno salvato),
/// dalla banda del disegno; le superfici aperte la rileggono col suo cambio. Una
/// scrittura che non riesce lo dice, e vale di nuovo quello di prima.
export function saveWorkspace(space: string): void {
  const workspace: Workspace = space === "simple" ? "simple" : "full";
  lastWorkspace = { ...lastWorkspace, space, workspace };
  const ticket = ++workspaceSaves;
  void Promise.resolve()
    .then(() => api.setSetting(WORKSPACE_KEY, space))
    .then(() => {
      writtenWorkspace = { ...writtenWorkspace, space, workspace };
    })
    .catch((error: unknown) => {
      if (ticket === workspaceSaves) workspaceBack({ space: writtenWorkspace.space, workspace: writtenWorkspace.workspace });
      notify(t("vector.workspace.save_failed", { reason: errorText(error) }), "guasto");
    });
}

/// Scrive l'elenco degli spazi salvati, come le sue voci vanno lette
/// (`saved-workspaces.ts`). Una scrittura che non riesce lo dice, e l'elenco di
/// prima resta. Vero se l'elenco è scritto.
export function saveSavedWorkspaces(raw: readonly string[]): Promise<boolean> {
  return Promise.resolve()
    .then(() => api.setSetting(SAVED_WORKSPACES_KEY, [...raw]))
    .then(() => {
      lastWorkspace = { ...lastWorkspace, saved: spaziUsabili(leggiSpazi(raw)), savedRaw: [...raw] };
      return true;
    })
    .catch((error: unknown) => {
      notify(t("vector.workspace.save_failed", { reason: errorText(error) }), "guasto");
      return false;
    });
}

/// Scrive gli strumenti della colonna, da «Personalizza la barra…»; vuoto
/// torna alla colonna di serie. In uno spazio salvato la colonna è la sua: si
/// riscrive quella, e `draw.toolbar` resta agli altri spazi. Una scrittura che
/// non riesce lo dice, e vale di nuovo la colonna di prima.
export function saveToolbar(toolbar: readonly ToolId[]): void {
  const salvato = lastWorkspace.saved.find((each) => each.id === lastWorkspace.space);
  if (salvato !== undefined) {
    const raw = salvaSpazio(lastWorkspace.savedRaw, { ...salvato, colonna: [...toolbar, ...othersOf(salvato.colonna)] });
    if (typeof raw === "string") return;
    void saveSavedWorkspaces(raw).then((written) => {
      if (!written) workspaceBack({});
    });
    return;
  }
  const others = lastWorkspace.toolbarOthers ?? [];
  lastWorkspace = { ...lastWorkspace, toolbar };
  const ticket = ++toolbarSaves;
  void Promise.resolve()
    .then(() => api.setSetting(TOOLBAR_KEY, [...toolbar, ...others]))
    .then(() => {
      writtenWorkspace = { ...writtenWorkspace, toolbar };
    })
    .catch((error: unknown) => {
      if (ticket === toolbarSaves) workspaceBack({ toolbar: writtenWorkspace.toolbar });
      notify(t("vector.workspace.save_failed", { reason: errorText(error) }), "guasto");
    });
}

/// La griglia dell'ultima lettura o dell'ultima scelta.
export function currentGrid(): Grid {
  return lastGrid;
}

/// `value` come griglia, se lo è. Ciò che una griglia ricordata prima non
/// aveva vale come la prima volta: in ogni unità il passo di serie, il
/// pannello delle proprietà come lo vuole la larghezza dell'editor, la barra
/// accanto alla selezione, le dita che girano e toccano, e la pressione della
/// penna com'è. Un passo ricordato che la griglia non accetta non conta.
function gridOf(value: unknown): Grid | null {
  if (typeof value !== "object" || value === null) return null;
  const { shown, snap, step, steps, panel, bar, shapes, closed, twist, taps, pen, steady, eraser, penId, barrel, output, fidelity, transparencyGrid, hideEdges, hideBoundingBox, hideArtboards, snapPixel, smartGuidesOff, snapPointOff, snapGlyph, livePaintGaps } = value as Record<string, unknown>;
  if (typeof shown !== "boolean" || typeof snap !== "boolean" || typeof step !== "number" || !validStep(step)) return null;
  for (const flag of [bar, shapes, twist, taps, transparencyGrid, hideEdges, hideBoundingBox, hideArtboards, snapPixel, smartGuidesOff, snapPointOff, snapGlyph, livePaintGaps]) if (flag !== undefined && typeof flag !== "boolean") return null;
  if (panel !== undefined && panel !== null && typeof panel !== "boolean") return null;
  if (steps !== undefined && (typeof steps !== "object" || steps === null)) return null;
  const sections = closed === undefined ? DEFAULT_GRID.closed : validClosed(closed);
  if (sections === null) return null;
  const curve = pen === undefined ? DEFAULT_GRID.pen : validCurve(pen);
  if (curve === null) return null;
  // Uno stabilizzatore che non si legge vale spento, e non butta la griglia.
  const steadied = steady === undefined ? null : validSteady(steady);
  return {
    shown,
    snap,
    step,
    steps: validSteps(steps),
    panel: (panel as boolean | null | undefined) ?? DEFAULT_GRID.panel,
    bar: (bar as boolean | undefined) ?? DEFAULT_GRID.bar,
    shapes: (shapes as boolean | undefined) ?? DEFAULT_GRID.shapes,
    closed: sections,
    twist: (twist as boolean | undefined) ?? DEFAULT_GRID.twist,
    taps: (taps as boolean | undefined) ?? DEFAULT_GRID.taps,
    pen: curve,
    ...(steadied === null ? {} : { steady: steadied }),
    // Una gomma che non si legge vale quella di serie.
    ...(isEraseMode(eraser) ? { eraser } : {}),
    ...(typeof penId === "string" && isPenId(penId) ? { penId } : {}),
    ...(isBarrelAction(barrel) ? { barrel } : {}),
    ...(isPenOutput(output) ? { output } : {}),
    ...(isFidelity(fidelity) ? { fidelity } : {}),
    // Gli interruttori della vista: assenti se spenti (K6 T11).
    ...(transparencyGrid === true ? { transparencyGrid: true } : {}),
    ...(hideEdges === true ? { hideEdges: true } : {}),
    ...(hideBoundingBox === true ? { hideBoundingBox: true } : {}),
    ...(hideArtboards === true ? { hideArtboards: true } : {}),
    // L'aggancio al pixel (K6 T11): assente se spento, come gli altri interruttori.
    ...(snapPixel === true ? { snapPixel: true } : {}),
    // Guide sensibili e agganci del motore (Visualizza): assenti se valgono quelli di serie.
    ...(smartGuidesOff === true ? { smartGuidesOff: true } : {}),
    ...(snapPointOff === true ? { snapPointOff: true } : {}),
    ...(snapGlyph === true ? { snapGlyph: true } : {}),
    ...(livePaintGaps === true ? { livePaintGaps: true } : {}),
  };
}

/// Legge la griglia ricordata: quella di serie se non ce n'è una, o se non
/// si legge come griglia. Legge dopo le scritture in corso, e se la lettura
/// non riesce resta quella di prima.
export async function readGrid(): Promise<Grid> {
  const here = viewStateHere();
  await saving;
  const ticket = saves;
  try {
    const read = gridOf(await here.read<unknown>(GRID_KEY)) ?? DEFAULT_GRID;
    // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
    if (ticket === saves) lastGrid = read;
  } catch {
    // Lo stato di vista che non si legge lascia l'ultima griglia.
  }
  return lastGrid;
}

/// Ricorda `grid` per i disegni che si aprono dopo. Le scritture vanno in
/// fila, così resta l'ultima; una che non riesce lo dice.
export function saveGrid(grid: Grid): void {
  lastGrid = grid;
  saves += 1;
  const here = viewStateHere();
  saving = saving
    .then(() => here.write(GRID_KEY, grid))
    .catch((error: unknown) => {
      notify(t("vector.grid.save_failed", { reason: errorText(error) }), "guasto");
    });
}

/// La scelta dei cursori di precisione dell'ultima lettura o scrittura riuscita; di serie spenti.
export function currentPreciseCursors(): boolean {
  return lastPreciseCursors;
}

/// Legge la scelta dei cursori di precisione: spenta se non c'è, o se il valore non è vero o falso. Legge dopo
/// le scritture in corso, e se la lettura non riesce resta quella di prima.
export async function readPreciseCursors(): Promise<boolean> {
  const here = viewStateHere();
  await preciseCursorsSaving;
  const ticket = preciseCursorsSaves;
  try {
    const read = (await here.read<unknown>(PRECISE_CURSORS_KEY)) === true;
    // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
    if (ticket === preciseCursorsSaves) lastPreciseCursors = read;
  } catch {
    // Lo stato di vista che non si legge lascia l'ultima scelta.
  }
  return lastPreciseCursors;
}

/// Ricorda `on` per i disegni che si aprono dopo. Conta solo se la scrittura riesce: altrimenti resta la scelta
/// di prima, e lo si dice. Le scritture vanno in fila.
export function savePreciseCursors(on: boolean): Promise<boolean> {
  preciseCursorsSaves += 1;
  const here = viewStateHere();
  const done = preciseCursorsSaving
    .then(() => here.write(PRECISE_CURSORS_KEY, on))
    .then(
      () => {
        lastPreciseCursors = on;
        return true;
      },
      (error: unknown) => {
        notify(t("vector.cursors.save_failed", { reason: errorText(error) }), "guasto");
        return false;
      },
    );
  preciseCursorsSaving = done.then(() => undefined);
  return done;
}

/// Barra fluttuante o colonna: la scelta dell'ultima lettura o scrittura riuscita; di serie la barra.
export function currentBarra(): BarraDisegno {
  return lastBarra;
}

/// Legge la scelta della barra: la barra fluttuante se non c'è o se il valore non è `"colonna"`. Legge dopo le
/// scritture in corso, e se la lettura non riesce resta quella di prima.
export async function readBarra(): Promise<BarraDisegno> {
  const here = viewStateHere();
  await barraSaving;
  const ticket = barraSaves;
  try {
    const read: BarraDisegno = (await here.read<unknown>(BARRA_KEY)) === "colonna" ? "colonna" : "fluttuante";
    if (ticket === barraSaves) lastBarra = read;
  } catch {
    // Lo stato di vista che non si legge lascia l'ultima scelta.
  }
  return lastBarra;
}

/// Ricorda `barra` per i disegni che si aprono dopo. Conta solo se la scrittura riesce: altrimenti resta la
/// scelta di prima, e lo si dice. Le scritture vanno in fila.
export function saveBarra(barra: BarraDisegno): Promise<boolean> {
  barraSaves += 1;
  const here = viewStateHere();
  const done = barraSaving
    .then(() => here.write(BARRA_KEY, barra))
    .then(
      () => {
        lastBarra = barra;
        return true;
      },
      (error: unknown) => {
        notify(t("vector.barra.save_failed", { reason: errorText(error) }), "guasto");
        return false;
      },
    );
  barraSaving = done.then(() => undefined);
  return done;
}

/// `value` come colori recenti, dal più recente: i codici `#rrggbb` del suo
/// elenco, minuscoli e una volta sola, al più [`RECENT_COLORS`]; ciò che
/// non è un codice non conta.
export function recentColorsOf(value: unknown): readonly string[] {
  const colors = typeof value === "object" && value !== null ? (value as Record<string, unknown>).colors : undefined;
  if (!Array.isArray(colors)) return [];
  const out: string[] = [];
  for (const each of colors as unknown[]) {
    const code = typeof each === "string" && /^#[0-9a-fA-F]{6}$/.test(each) ? each.toLowerCase() : null;
    if (code === null || out.includes(code)) continue;
    out.push(code);
    if (out.length === RECENT_COLORS) break;
  }
  return out;
}

/// I colori recenti dell'ultima lettura o dell'ultima scelta.
export function currentRecentColors(): readonly string[] {
  return lastColors;
}

/// Legge i colori recenti ricordati: nessuno se non ce ne sono. Legge dopo
/// le scritture in corso, e se la lettura non riesce restano quelli di
/// prima.
export async function readRecentColors(): Promise<readonly string[]> {
  const here = viewStateHere();
  await coloring;
  const ticket = colorSaves;
  try {
    const read = recentColorsOf(await here.read<unknown>(COLORS_KEY));
    // Una scelta fatta mentre si leggeva è più recente di ciò che si è letto.
    if (ticket === colorSaves) lastColors = read;
  } catch {
    // Lo stato di vista che non si legge lascia gli ultimi colori.
  }
  return lastColors;
}

/// Ricorda `colors`, dal più recente, per i disegni che si aprono dopo. Le
/// scritture vanno in fila, così resta l'ultima; una che non riesce non dice
/// niente, perché i recenti sono una comodità.
export function saveRecentColors(colors: readonly string[]): void {
  lastColors = colors;
  colorSaves += 1;
  const here = viewStateHere();
  coloring = coloring.then(() => here.write(COLORS_KEY, { colors })).catch(() => undefined);
}

/// Un disegno ricordato da «Esporta»: il suo `DocId` e le sue scelte.
interface ExportEntry {
  readonly doc: string;
  readonly memory: ExportMemory;
}

/// `value` come disegni ricordati, dal più recente: quelli che non si leggono
/// come scelte non contano, e di un disegno conta il primo.
function exportEntriesOf(value: unknown): ExportEntry[] {
  const drawings = typeof value === "object" && value !== null ? (value as Record<string, unknown>).drawings : undefined;
  if (!Array.isArray(drawings)) return [];
  const entries: ExportEntry[] = [];
  const seen = new Set<string>();
  for (const entry of drawings as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { doc, memory } = entry as Record<string, unknown>;
    const read = exportMemoryOf(memory);
    if (typeof doc !== "string" || read === null || seen.has(doc)) continue;
    seen.add(doc);
    entries.push({ doc, memory: read });
  }
  return entries;
}

/// Le scelte di «Esporta» ricordate per il disegno `doc`; `null` se non ce ne
/// sono, o se lo stato di vista non si legge. Legge dopo le scritture in
/// corso.
export async function readExportMemory(doc: string): Promise<ExportMemory | null> {
  const here = viewStateHere();
  await exporting;
  try {
    return exportEntriesOf(await here.read<unknown>(EXPORT_KEY)).find((entry) => entry.doc === doc)?.memory ?? null;
  } catch {
    return null;
  }
}

/// Ricorda `memory` per il disegno `doc`, davanti agli altri: oltre gli
/// ultimi `EXPORT_MEMORIES` il più vecchio si dimentica. Le scritture vanno in
/// fila; una che non riesce non dice niente, perché l'export è partito e le
/// scelte sono una comodità. Se le altre non si leggono non si scrive: si
/// perderebbero.
export function saveExportMemory(doc: string, memory: ExportMemory): Promise<void> {
  const here = viewStateHere();
  exporting = exporting
    .then(async () => {
      const others = exportEntriesOf(await here.read<unknown>(EXPORT_KEY)).filter((entry) => entry.doc !== doc);
      await here.write(EXPORT_KEY, { drawings: [{ doc, memory }, ...others].slice(0, EXPORT_MEMORIES) });
    })
    .catch(() => undefined);
  return exporting;
}

/// I suggerimenti dell'ultima lettura o dell'ultima scelta: `null` prima
/// della prima lettura riuscita.
export function currentSuggested(): Suggested | null {
  return lastSuggested;
}

/// `value` come suggerimenti visti: i nomi del suo elenco, una volta sola;
/// ciò che non è un nome non conta. Un nome che l'editor non conosce resta,
/// per una versione più nuova.
export function suggestedOf(value: unknown): readonly string[] {
  const seen = typeof value === "object" && value !== null ? (value as Record<string, unknown>).seen : undefined;
  if (!Array.isArray(seen)) return [];
  return [...new Set((seen as unknown[]).filter((item): item is string => typeof item === "string"))];
}

/// Legge l'impostazione e i suggerimenti visti, dopo le scritture in corso.
/// Un'impostazione che non si legge vale come l'ultima, o accesa; uno stato
/// di vista che non si legge lascia gli ultimi visti, e prima della prima
/// lettura riuscita dà `null`: senza memoria un suggerimento tornerebbe in
/// ogni disegno.
async function readSuggested(): Promise<Suggested | null> {
  const here = viewStateHere();
  await suggesting;
  const ticket = suggestedSaves;
  let on = lastSuggested?.on ?? true;
  try {
    const value = (await settings(DRAW_BUNDLE)).find((entry) => entry.spec.key === SUGGESTIONS_KEY)?.value;
    if (typeof value === "boolean") on = value;
  } catch {
    // Senza le impostazioni, vale l'ultima lettura.
  }
  let seen: readonly string[] | null = lastSuggested?.seen ?? null;
  try {
    const read = suggestedOf(await here.read<unknown>(SUGGESTED_KEY));
    // Uno visto mentre si leggeva è più recente di ciò che si è letto.
    seen = ticket === suggestedSaves ? read : (lastSuggested?.seen ?? read);
  } catch {
    // Lo stato di vista che non si legge lascia gli ultimi visti.
  }
  if (seen === null) return null;
  lastSuggested = { on, seen };
  return lastSuggested;
}

/// Legge i suggerimenti adesso e a ogni cambio dell'impostazione, e li dà a
/// `apply`, come ciò che un'altra superficie aperta ha visto; una lettura
/// superata da una più recente non arriva. Torna la funzione che smette.
export function watchSuggested(apply: (suggested: Suggested | null) => void): () => void {
  let generation = 0;
  let stopped = false;
  const read = (): void => {
    const ticket = ++generation;
    void readSuggested().then((suggested) => {
      if (!stopped && ticket === generation) apply(suggested);
    });
  };
  suggestedWatchers.add(apply);
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === SUGGESTIONS_KEY) read();
  });
  read();
  return () => {
    stopped = true;
    suggestedWatchers.delete(apply);
    stop();
  };
}

/// Ricorda i suggerimenti visti `seen` per i disegni che si aprono dopo, e
/// lo dice alle superfici aperte. Le scritture vanno in fila; una che non
/// riesce non dice niente: un suggerimento tornerà una volta di più.
export function saveSuggested(seen: readonly string[]): void {
  const suggested: Suggested = { on: lastSuggested?.on ?? true, seen };
  lastSuggested = suggested;
  suggestedSaves += 1;
  const here = viewStateHere();
  suggesting = suggesting.then(() => here.write(SUGGESTED_KEY, { seen })).catch(() => undefined);
  for (const watcher of [...suggestedWatchers]) watcher(suggested);
}

/// Accende o spegne i suggerimenti, dalla loro casella: scrive
/// l'impostazione, e le superfici aperte la rileggono col suo cambio. Una
/// scrittura che non riesce lo dice, e la casella torna com'era.
export function switchSuggestions(on: boolean): void {
  if (lastSuggested !== null) lastSuggested = { ...lastSuggested, on };
  void Promise.resolve()
    .then(() => api.setSetting(SUGGESTIONS_KEY, on))
    .catch((error: unknown) => {
      notify(t("vector.suggestions.save_failed", { reason: errorText(error) }), "guasto");
      if (lastSuggested === null) return;
      const back: Suggested = { ...lastSuggested, on: !on };
      lastSuggested = back;
      for (const watcher of [...suggestedWatchers]) watcher(back);
    });
}

function validShapeNumber(value: unknown, min: number, max: number, integer: boolean, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value < min || value > max) return fallback;
  if (integer && !Number.isInteger(value)) return fallback;
  return value;
}

/// Legge e controlla i numeri delle forme del Semplice (`draw.shapes`):
/// un valore fuori limite o non numerico torna al valore di partenza.
export function shapesOf(value: unknown): ShapeOptions {
  if (typeof value !== "object" || value === null) return DEFAULT_SHAPES;
  const raw = value as Record<string, unknown>;
  return {
    radius: validShapeNumber(raw.radius, SHAPE_LIMITS.radius[0], SHAPE_LIMITS.radius[1], false, DEFAULT_SHAPES.radius),
    sides: validShapeNumber(raw.sides, SHAPE_LIMITS.sides[0], SHAPE_LIMITS.sides[1], true, DEFAULT_SHAPES.sides),
    points: validShapeNumber(raw.points, SHAPE_LIMITS.points[0], SHAPE_LIMITS.points[1], true, DEFAULT_SHAPES.points),
  };
}

const shapes = remembered<ShapeOptions, Partial<ShapeOptions>>(SHAPES_KEY, {
  start: DEFAULT_SHAPES,
  clean: shapesOf,
  apply: (base, change) => shapesOf({ ...base, ...change }),
});
export const currentShapes = shapes.current;
export const readShapes = shapes.read;
export const saveShapes = shapes.save;

function validIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !item.trim() || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= PINNED_MAX) break;
  }
  return out;
}

/// Legge e pulisce i fissati dell'astuccio (`draw.pinned`, Piano 8 T9).
export function pinnedOf(value: unknown): PinnedToolsPrefs {
  if (typeof value !== "object" || value === null) return DEFAULT_PINNED;
  const raw = value as Record<string, unknown>;
  return {
    simple: validIdList(raw.simple),
    full: validIdList(raw.full),
    keep: raw.keep === true,
  };
}

const pinned = remembered<PinnedToolsPrefs, Partial<PinnedToolsPrefs>>(PINNED_KEY, {
  start: DEFAULT_PINNED,
  clean: pinnedOf,
  apply: (base, change) => pinnedOf({ ...base, ...change }),
});
export const currentPinned = pinned.current;
export const readPinned = pinned.read;
export const savePinned = pinned.save;

/// Legge e pulisce unità e «I tuoi spessori» (`draw.widths`, Piano 8 T11/T18).
export function widthsOf(value: unknown): WidthsPrefs {
  if (typeof value !== "object" || value === null) return DEFAULT_WIDTHS_PREFS;
  const raw = value as Record<string, unknown>;
  const rawUnit = typeof raw.unit === "object" && raw.unit !== null ? (raw.unit as Record<string, unknown>) : {};
  const simpleUnit = isWidthUnit(rawUnit.simple) ? rawUnit.simple : DEFAULT_WIDTH_UNIT.simple;
  const fullUnit = isWidthUnit(rawUnit.full) ? rawUnit.full : DEFAULT_WIDTH_UNIT.full;
  const rawMine = Array.isArray(raw.mine)
    ? raw.mine.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1000)
    : [];
  return {
    unit: { simple: simpleUnit, full: fullUnit },
    mine: rawMine.length === 6 ? rawMine : [...DEFAULT_MINE_WIDTHS],
  };
}

/// Un cambio degli spessori: l'unità di uno spazio, o «I tuoi spessori».
interface WidthsChange {
  readonly unit?: Partial<WidthsPrefs["unit"]>;
  readonly mine?: readonly number[];
}

const widths = remembered<WidthsPrefs, WidthsChange>(WIDTHS_KEY, {
  start: DEFAULT_WIDTHS_PREFS,
  clean: widthsOf,
  apply: (base, change) => widthsOf({ unit: { ...base.unit, ...change.unit }, mine: change.mine ?? base.mine }),
});
export const currentWidths = widths.current;
export const readWidths = widths.read;

export function saveWidths(next: WidthsChange): WidthsPrefs {
  // Chi cambia l'unità di uno spazio porta anche l'altra: conta quella cambiata.
  const now = widths.current().unit;
  const unit = next.unit === undefined ? undefined : Object.fromEntries(Object.entries(next.unit).filter(([space, each]) => each !== now[space as Workspace]));
  return widths.save({ ...next, ...(unit === undefined ? {} : { unit }) });
}

const radial = remembered<RadialSlotsState, RadialSlotsState>(RADIAL_KEY, {
  start: createDefaultRadialState(),
  clean: radialStateOf,
  apply: (_base, change) => radialStateOf(change),
  whole: true,
});
export const currentRadial = radial.current;
export const readRadial = radial.read;
export const saveRadial = radial.save;

export type ColorSheetFormat = "hex" | "rgb" | "hsl" | "oklch";
export interface ColorSheetMemory {
  readonly open: boolean;
  readonly format: ColorSheetFormat;
}
const DEFAULT_COLOR_SHEET: ColorSheetMemory = { open: false, format: "hex" };
const COLOR_SHEET_FORMATS: readonly ColorSheetFormat[] = ["hex", "rgb", "hsl", "oklch"];

/// Legge e pulisce la memoria della scheda del colore (`draw.colorSheet`): un
/// valore sconosciuto torna a quello di partenza.
export function colorSheetOf(value: unknown): ColorSheetMemory {
  if (typeof value !== "object" || value === null) return DEFAULT_COLOR_SHEET;
  const raw = value as Record<string, unknown>;
  return {
    open: typeof raw.open === "boolean" ? raw.open : DEFAULT_COLOR_SHEET.open,
    format: COLOR_SHEET_FORMATS.includes(raw.format as ColorSheetFormat) ? (raw.format as ColorSheetFormat) : DEFAULT_COLOR_SHEET.format,
  };
}

const colorSheet = remembered<ColorSheetMemory, Partial<ColorSheetMemory>>(COLOR_SHEET_KEY, {
  start: DEFAULT_COLOR_SHEET,
  clean: colorSheetOf,
  apply: (base, change) => colorSheetOf({ ...base, ...change }),
});
export const currentColorSheet = colorSheet.current;
export const readColorSheet = colorSheet.read;
export const saveColorSheet = colorSheet.save;
