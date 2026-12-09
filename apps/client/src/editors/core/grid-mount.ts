// Il montaggio della superficie dei fogli di calcolo (`.xlsx`), estratto da
// `bootstrap.ts` per tenere il bootstrap sotto soglia e dare ai task del foglio
// un file solo da toccare.

import { FUB_CELLS_TYPE, rememberCellsCopy } from "../text/profiles/markdown/cells-clipboard";
import { openLifetime } from "../../ui/lifetime";
import type { GridDialogs, GridRibbon } from "../grid/ribbon/ribbon";
import type { GridMenuHost } from "../grid/menu";
import type { GridPalette } from "../grid/palette/commands";
import type { GridActiveCellSource } from "../grid/compact";
import type { GridSidePanels } from "../grid/riquadri/pannelli";
import { t, type Key } from "../../i18n/strings";
import { currentTheme } from "../../theme/theme";
import type { PdfEngineLoader } from "../media/pdf-engine";
import { GRID_FAMILY, GRID_PROFILE } from "./component-surfaces";
import type { GridDialog } from "../../host/contract";
import { adaptedPaper } from "../../theme/content-look";
import type { EditorSurface, SurfaceExport, SurfaceMountContext } from "./registry";
import { requireMode } from "./surface-modes";
import type { SurfaceBootstrapOptions } from "./bootstrap";

/// Il foglio sta sulla carta del file, o con i colori del file adattati alla
/// carta del tema; le intestazioni di righe e colonne sono cornice.
const GRID_MODES = [
  { id: "sheet", label: () => t("mode.sheet"), presentation: "surface", contextMode: "live_preview", looks: ["file", "adattato"] },
] as const;

/// La stampa in PDF di una cartella, con l'export dell'host (`xlsx.copy.pdf`):
/// la barra dei fogli la chiede come il menu del riquadro.
const GRID_EXPORTS: readonly SurfaceExport[] = [
  {
    target: "xlsx.copy.pdf",
    label: () => t("grid.export.pdf"),
    detail: () => t("grid.export.pdf.desc"),
    options: () => ({ sheets: "all" }),
  },
];

/// Quanto pesa un foglio tenuto da parte nel riquadro (`EditorSurface.parking`):
/// una nota pesa uno, e un foglio tiene in più la cartella aperta nell'host.
const GRID_PARKING_WEIGHT = 2;

/// Le parole della banda per il modo della cella di una cartella.
const GRID_MODE_KEYS = { ready: "grid.mode.ready", insert: "grid.mode.insert", edit: "grid.mode.edit" } as const satisfies Record<string, Key>;

export type GridModule = typeof import("../grid/engine");
export type GridMenuModule = typeof import("../grid/menu");
export type GridCompactModule = typeof import("../grid/compact");

export function mountGrid(
  options: SurfaceBootstrapOptions,
  grid: GridModule,
  menu: GridMenuModule,
  compactKit: GridCompactModule,
  profile: string,
  context: SurfaceMountContext,
  pdf: PdfEngineLoader,
): EditorSurface {
  if (profile !== GRID_PROFILE) throw new Error(`grid surface profile ${profile} is not registered`);
  // Dentro una scheda della lavagna (N6 T42) il foglio scrive soltanto
  // valori e formule: niente nastro, finestre, tavolozza, linguette né
  // comandi di struttura (`editors/grid/compact.ts`); la cella attiva e la
  // sua formula vanno a chi ospita la scheda come dati (`activeCell`).
  const compact = context.compact === true;
  const compactLife = openLifetime();
  let activeCell: GridActiveCellSource | null = null;
  const cellChanged = (): void => activeCell?.changed();
  // La barra multifunzione e le finestre arrivano con un `import()`: chi
  // non apre una cartella di Excel non le scarica. La barra si aggiorna
  // con i richiami del motore, al più una volta per fotogramma; una
  // finestra chiesta prima che arrivino aspetta e si apre con loro.
  let ribbon: GridRibbon | null = null;
  let dialogs: GridDialogs | null = null;
  let waiting: GridDialog | null = null;
  let destroyed = false;
  // I riquadri della barra destra (Cella, Commenti, Proprietà del file)
  // arrivano anche loro con un `import()`; fino ad allora non ce n'è nessuno.
  let side: GridSidePanels | null = null;
  const sideListeners = new Set<() => void>();
  const sideChanged = (): void => side?.refresh();
  // Il modo della cella, nella banda di stato: «Pronto», «Inserisci» o
  // «Modifica», come nei fogli di calcolo.
  const statusListeners = new Set<() => void>();
  const engine = new grid.GridEngine(context.parent, {
    surfaceId: context.paneId,
    formatId: context.formatId,
    revision: context.revision,
    documentId: context.documentId,
    base: () => options.documentBase?.(context.documentId) ?? context.revision ?? null,
    diskRevision: options.documentDiskRevision ? () => options.documentDiskRevision!(context.documentId) : undefined,
    writing: options.documentWriting ? () => options.documentWriting!(context.documentId) : undefined,
    // Il documento viaggia con ogni modifica: un foglio tenuto da parte
    // (`parking`) che finisce di scrivere quando il riquadro mostra già
    // un'altra scheda scrive comunque nella sua cartella.
    onChange: (change) => {
      options.onChange(context.paneId, change, context.documentId);
      cellChanged();
      sideChanged();
    },
    onSelectionChange: () => {
      options.onSelectionChange(context.paneId);
      ribbon?.schedule();
      cellChanged();
      sideChanged();
    },
    onCommands: () => ribbon?.schedule(),
    onView: () => {
      ribbon?.schedule();
      cellChanged();
      sideChanged();
    },
    onEditMode: () => {
      for (const listener of statusListeners) listener();
      cellChanged();
    },
    onDialog: compact ? undefined : (dialog) => {
      if (dialogs) dialogs.open(dialog);
      else waiting = dialog;
    },
    grid: compact && options.gridHost ? compactKit.compactGridHost(options.gridHost) : options.gridHost,
    theme: currentTheme(),
    pdf,
    exportPdf: options.exportDocument && {
      available: () => options.exportDocument!.available(),
      run: () => options.exportDocument!.run(context.documentId, GRID_EXPORTS[0]!),
    },
  });
  // L'aspetto lo decide la shell con la classe `look-*` del contenitore:
  // nell'adattato le celle portano i colori del file sulla carta del tema.
  const looks = new MutationObserver(() => engine.setPaper(adaptedPaper(context.parent)));
  looks.observe(context.parent, { attributes: true, attributeFilter: ["class"] });
  engine.setPaper(adaptedPaper(context.parent));
  // I comandi del catalogo nella tavolozza arrivano allo stesso modo.
  let palette: GridPalette | null = null;
  if (compact) compactKit.guardCompactKeys(context.parent, engine, compactLife);
  // La cella attiva: dati per chi ospita la scheda, e il modo di portare il
  // foglio aperto su una cella (T53: il clic su un valore nel testo).
  activeCell = compactKit.activeCellSource(engine, context.parent, compactLife);
  // Le celle copiate dicono da dove vengono (T52): una nota che le incolla
  // offre la scheda di quella parte del foglio. Dopo la copia del motore,
  // che scrive il testo e l'HTML, e solo se l'ha fatta lui.
  const tellOrigin = (event: ClipboardEvent): void => {
    if (!event.defaultPrevented || !event.clipboardData) return;
    const refs = engine.selectionRefs();
    const origin = { doc: context.documentId, sheet: refs.sheet, range: refs.range };
    event.clipboardData.setData(FUB_CELLS_TYPE, JSON.stringify(origin));
    rememberCellsCopy(engine.selectionTsv(), origin);
  };
  compactLife.listen(context.parent, "copy", tellOrigin);
  compactLife.listen(context.parent, "cut", tellOrigin);
  if (!compact) void import("../grid/palette/commands").then(
    ({ mountGridPalette }) => {
      if (!destroyed) palette = mountGridPalette(engine);
    },
    () => {},
  );
  if (!compact) void import("../grid/ribbon/ribbon").then(
    ({ mountRibbon, mountGridDialogs }) => {
      if (destroyed) return;
      ribbon = mountRibbon(engine);
      dialogs = mountGridDialogs(engine);
      if (waiting) dialogs.open(waiting);
      waiting = null;
    },
    () => {},
  );
  if (!compact) void import("../grid/riquadri/pannelli").then(
    ({ createGridSidePanels }) => {
      if (destroyed) return;
      side = createGridSidePanels(engine, context.documentId);
      for (const listener of sideListeners) listener();
    },
    () => {},
  );
  const menuHost: GridMenuHost = {
    engine,
    ribbon: () => ribbon,
    notify: options.slash ? (message) => options.slash!.notify(message) : undefined,
  };
  return {
    family: GRID_FAMILY,
    profile,
    surfaceId: context.paneId,
    modes: GRID_MODES,
    exports: GRID_EXPORTS,
    // Da parte il foglio tiene aperta la sua sessione nell'host (la
    // cartella letta, le finestre): pesa per due fra le superfici che il
    // riquadro conserva. Dentro una scheda della lavagna resta della scheda.
    ...(compact ? {} : { parking: { weight: GRID_PARKING_WEIGHT } }),
    setMode(mode) {
      requireMode(GRID_MODES, mode);
      context.parent.dataset.surfaceMode = mode;
    },
    buffer: {
      setDoc: (text) => engine.setDoc(text),
      syncDoc: (update) => engine.syncDoc(update),
      getDoc: () => engine.getDoc(),
      // La cella aperta e non confermata: entra nella bozza di recupero, e
      // si conferma prima che la sessione si chiuda o legga il disco.
      pendingText: () => engine.pendingText(),
      commitPending: () => engine.commitPending(),
      watchPending: (listener) => engine.watchPending(listener),
    },
    focus: () => engine.focus(),
    selectedText: () => engine.selectedText(),
    setReadOnly: (readOnly) => engine.setReadOnly(readOnly),
    setTheme: (theme) => {
      engine.setTheme(theme);
      engine.setPaper(adaptedPaper(context.parent));
    },
    contextMenu: (at) => menu.gridContextMenu(menuHost, at),
    miniBar: () => menu.gridMiniBar(menuHost),
    paletteCommands: () => palette?.commands() ?? [],
    ...(activeCell ? { activeCell } : {}),
    // Cella, Commenti e Proprietà del file nella barra destra.
    ...(compact ? {} : {
      panels: {
        list: () => side?.panels.list() ?? [],
        subscribe(listener: () => void) {
          sideListeners.add(listener);
          return () => sideListeners.delete(listener);
        },
        onShow: () => () => {},
      },
    }),
    status: {
      counts: false,
      items: () => [{
        id: "grid-mode",
        text: t(GRID_MODE_KEYS[engine.editMode()]),
        hint: t("grid.mode.hint"),
      }],
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    destroy: () => {
      destroyed = true;
      compactLife.close();
      statusListeners.clear();
      looks.disconnect();
      ribbon?.destroy();
      ribbon = null;
      palette?.destroy();
      palette = null;
      dialogs?.destroy();
      dialogs = null;
      waiting = null;
      side?.destroy();
      side = null;
      for (const listener of sideListeners) listener();
      sideListeners.clear();
      engine.destroy();
    },
  };
}
