// Il montaggio della superficie dei fogli di calcolo (`.xlsx`), estratto da
// `bootstrap.ts` per tenere il bootstrap sotto soglia e dare ai task del foglio
// un file solo da toccare.

import { FUB_CELLS_TYPE, rememberCellsCopy } from "../text/profiles/markdown/cells-clipboard";
import { openLifetime } from "../../ui/lifetime";
import { openHintSource } from "./hints";
import { icon } from "../../ui/icons";
import { notify, type NoticeHandle } from "../../ui/notify";
import { advance, allCommands, keyboardPlatform } from "../../ui/commands";
import type { GridTray } from "../grid/comandi/engine";
import type { GridDialogs } from "../grid/dialogs/host";
import type { GridMenuHost } from "../grid/menu";
import type { GridPalette } from "../grid/palette/commands";
import type { GridActiveCellSource } from "../grid/compact";
import type { GridSidePanels } from "../grid/riquadri/pannelli";
import { t, type Key } from "../../i18n/strings";
import { currentTheme } from "../../theme/theme";
import type { PdfEngineLoader } from "../media/pdf-engine";
import { GRID_FAMILY, GRID_PROFILE } from "./component-surfaces";
import type { GridDialog } from "../../host/contract";
import type { CommitOutcome } from "../../state/document-session-contract";
import { adaptedPaper } from "../../theme/content-look";
import type { EditorSurface, SurfaceExport, SurfaceMode, SurfaceMountContext } from "./registry";
import { requireMode } from "./surface-modes";
import type { SurfaceBootstrapOptions } from "./bootstrap";

/// Il foglio sta sulla carta del file, o con i colori del file adattati alla
/// carta del tema; le intestazioni di righe e colonne sono cornice.
///
/// Due modalità, come nel simulatore: Modifica (l'id resta `sheet`, che i
/// layout salvati ricordano) e Visualizzazione, la stessa griglia in sola
/// lettura. Visualizzazione resta `surface`: il foglio tiene fuoco e tastiera
/// per scegliere, copiare e cercare.
const GRID_MODES = [
  {
    id: "sheet",
    label: () => t("grid.surface.edit"),
    description: () => t("grid.surface.edit.desc"),
    icon: "pencil",
    presentation: "surface",
    contextMode: "live_preview",
    looks: ["file", "adattato"],
  },
  {
    id: "view",
    label: () => t("grid.surface.view"),
    description: () => t("grid.surface.view.desc"),
    icon: "owl",
    presentation: "surface",
    contextMode: "reading",
    looks: ["file", "adattato"],
    // Il simulatore non dà al foglio di calcolo una scorciatoia (`sheet.js`
    // `MODES.xlsx`): `Mod-e` non ci passa e il menu non mostra «Ctrl E».
    toggle: false,
  },
] as const satisfies readonly SurfaceMode[];
/// Dentro una scheda della lavagna il foglio ha soltanto Modifica.
const COMPACT_GRID_MODES = [GRID_MODES[0]] as const;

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
const GRID_MODE_KEYS = { ready: "grid.mode.ready", insert: "grid.mode.insert", edit: "grid.mode.edit", point: "grid.mode.point" } as const satisfies Record<string, Key>;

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
  // valori e formule: niente vassoio, finestre, tavolozza, linguette né
  // comandi di struttura (`editors/grid/compact.ts`); la cella attiva e la
  // sua formula vanno a chi ospita la scheda come dati (`activeCell`).
  const compact = context.compact === true;
  const compactLife = openLifetime();
  // Il file può cambiare nome sotto il foglio aperto (`followRename`).
  let doc = context.documentId;
  let activeCell: GridActiveCellSource | null = null;
  const cellChanged = (): void => activeCell?.changed();
  // Il vassoio e le finestre arrivano con un `import()`: chi non apre una
  // cartella di Excel non li scarica. Il vassoio si aggiorna
  // con i richiami del motore, al più una volta per fotogramma; una
  // finestra chiesta prima che arrivino aspetta e si apre con loro.
  let tray: GridTray | null = null;
  let dialogs: GridDialogs | null = null;
  let waiting: GridDialog | null = null;
  // Col vassoio Ctrl F e Ctrl H aprono la riga Trova sopra la griglia; chi
  // chiede la finestra per nome (la tavolozza, «Comandi») ha quella.
  const openDialog = (dialog: GridDialog): void => {
    const asked = dialog.id === "find" ? JSON.parse(dialog.params || "{}") as { replace?: unknown; window?: unknown } : null;
    if (asked && asked.window !== true && tray?.find) tray.find(asked.replace === true);
    else if (dialogs) dialogs.open(dialog);
    else {
      waiting = dialog;
      retryMissing();
    }
  };
  let destroyed = false;
  // Le parti che non si sono caricate, col modo di richiederle: un avviso solo
  // le dice tutte, e chi chiede una finestra le richiede da sé.
  const missing = new Map<string, () => void>();
  let told: NoticeHandle | null = null;
  const retryMissing = (): void => {
    told?.withdraw();
    told = null;
    const again = [...missing.values()];
    missing.clear();
    for (const load of again) load();
  };
  const loadPart = <M>(name: string, part: () => Promise<M>, ready: (module: M) => void): void => {
    void part().then(
      (module) => {
        if (!destroyed) ready(module);
      },
      () => {
        if (destroyed) return;
        missing.set(name, () => loadPart(name, part, ready));
        told ??= notify(t("grid.parts.failed"), "guasto", { label: t("app.retry"), run: retryMissing });
      },
    );
  };
  // I riquadri della barra destra (Cella, Commenti, Proprietà del file)
  // arrivano anche loro con un `import()`; fino ad allora non ce n'è nessuno.
  let side: GridSidePanels | null = null;
  const sideListeners = new Set<() => void>();
  const sideChanged = (): void => side?.refresh();
  // Il modo della cella, nella banda di stato: «Pronto», «Inserisci» o
  // «Modifica», come nei fogli di calcolo.
  const statusListeners = new Set<() => void>();
  // I suggerimenti dei tasti (T42): solo col fuoco nel foglio; avvisano al
  // cambio di modo, all'apertura e chiusura della cella e quando la bozza
  // comincia o smette di cominciare con «=» (`onEditMode`), mai a ogni tasto.
  // La riga li legge dopo la sua pausa, quando il motore c'è già.
  const hintLife = openLifetime();
  const hints = openHintSource(() => {
    if (!context.parent.contains(document.activeElement)) return null;
    const draft = engine.editingDraft();
    return grid.gridHints({ viewing, editing: draft !== null, draft: draft ?? "" });
  });
  hintLife.add(() => hints.close());
  hintLife.listen(context.parent, "focusin", () => hints.changed(true));
  hintLife.listen(context.parent, "focusout", () => hints.changed());
  const engine = new grid.GridEngine(context.parent, {
    surfaceId: context.paneId,
    formatId: context.formatId,
    revision: context.revision,
    documentId: () => doc,
    base: () => options.documentBase?.(doc) ?? context.revision ?? null,
    diskRevision: options.documentDiskRevision ? () => options.documentDiskRevision!(doc) : undefined,
    writing: options.documentWriting ? () => options.documentWriting!(doc) : undefined,
    // Il documento viaggia con ogni modifica: un foglio tenuto da parte
    // (`parking`) che finisce di scrivere quando il riquadro mostra già
    // un'altra scheda scrive comunque nella sua cartella.
    onChange: (change) => {
      options.onChange(context.paneId, change, doc);
      cellChanged();
      sideChanged();
    },
    onSelectionChange: () => {
      options.onSelectionChange(context.paneId);
      tray?.schedule();
      cellChanged();
      sideChanged();
    },
    onCommands: () => tray?.schedule(),
    // Le celle copiate dicono da dove vengono (T52): una nota che le incolla
    // offre la scheda di quella parte del foglio.
    onCopy: (data, text) => {
      const refs = engine.selectionRefs();
      const origin = { doc, sheet: refs.sheet, range: refs.range };
      data.setData(FUB_CELLS_TYPE, JSON.stringify(origin));
      rememberCellsCopy(text, origin);
    },
    onPaint: () => tray?.schedule(),
    onView: () => {
      tray?.schedule();
      cellChanged();
      sideChanged();
    },
    onEditMode: () => {
      for (const listener of statusListeners) listener();
      hints.changed();
      cellChanged();
    },
    // Il filtro automatico: il riquadro dei valori di una colonna arriva con
    // un `import()`, al primo pulsante premuto. La scheda della lavagna non
    // ha i pulsanti.
    onColumnFilter: compact ? undefined : (request) => {
      void import("../grid/vassoio/pop-filtro").then(
        ({ openColumnFilter }) => openColumnFilter(engine, request, compactLife),
        () => {
          engine.columnFilterClosed(request.column);
          if (!destroyed) notify(t("grid.filter.failed"), "guasto");
        },
      );
    },
    onFilter: () => {
      tray?.schedule();
      for (const listener of statusListeners) listener();
    },
    shellOwns: (event) => advance(allCommands(), null, event, keyboardPlatform(navigator.platform)).type !== "passa",
    onDialog: compact ? undefined : openDialog,
    onInsertFunction: compact ? undefined : (anchor) => tray?.functions(anchor) ?? false,
    grid: compact && options.gridHost ? compactKit.compactGridHost(options.gridHost) : options.gridHost,
    theme: currentTheme(),
    pdf,
    exportPdf: options.exportDocument && {
      available: () => options.exportDocument!.available(),
      run: () => options.exportDocument!.run(doc, GRID_EXPORTS[0]!),
    },
  });
  // L'aspetto lo decide la shell con la classe `look-*` del contenitore:
  // nell'adattato le celle portano i colori del file sulla carta del tema.
  const looks = new MutationObserver(() => engine.setPaper(adaptedPaper(context.parent)));
  looks.observe(context.parent, { attributes: true, attributeFilter: ["class"] });
  engine.setPaper(adaptedPaper(context.parent));
  // Una cartella che non si è aperta il motore la dice sul suo foglio: la shell
  // lo sa da `status`, e non la dice «Salvato».
  const sheetRoot = context.parent.querySelector<HTMLElement>(".grid-surface");
  const reading = new MutationObserver(() => {
    for (const listener of statusListeners) listener();
  });
  if (sheetRoot) reading.observe(sheetRoot, { attributes: true, attributeFilter: ["data-grid-protocol"] });
  // I comandi del catalogo nella tavolozza arrivano allo stesso modo.
  let palette: GridPalette | null = null;
  if (compact) compactKit.guardCompactKeys(context.parent, engine, compactLife);
  // La cella attiva: dati per chi ospita la scheda, e il modo di portare il
  // foglio aperto su una cella (T53: il clic su un valore nel testo).
  activeCell = compactKit.activeCellSource(engine, context.parent, compactLife);
  if (!compact) loadPart("palette", () => import("../grid/palette/commands"), ({ mountGridPalette }) => {
    palette = mountGridPalette(engine);
  });
  // «Annulla» del vassoio si accende col testo battuto, e si rispegne: basta
  // rileggerlo quando cambia l'uno o l'altro, non a ogni tasto.
  let typed = false;
  const unwatchTyped = engine.watchPending((pending) => {
    if (pending === typed) return;
    typed = pending;
    tray?.schedule();
  });
  // Sopra la barra della formula il vassoio della cornice (`grid/vassoio/`),
  // con le finestre del foglio. Tace da sé, con la riga `.of-say` della sua
  // barra: la riga del gufo qui sotto non serve.
  if (!compact) loadPart(
    "tray",
    () => Promise.all([import("../grid/vassoio/vassoio"), import("../grid/dialogs/host")]),
    ([{ mountTray }, { mountGridDialogs }]) => {
      tray = mountTray(engine);
      say.remove();
      dialogs = mountGridDialogs(engine);
      const first = waiting;
      waiting = null;
      if (first) openDialog(first);
    },
  );
  if (!compact) loadPart("side", () => import("../grid/riquadri/pannelli"), ({ createGridSidePanels }) => {
    side = createGridSidePanels(engine, () => doc);
    for (const listener of sideListeners) listener();
  });
  const menuHost: GridMenuHost = {
    engine,
    tray: () => tray,
    notify: options.slash ? (message) => options.slash!.notify(message) : undefined,
  };
  // La sola lettura ha due padroni: la shell (vault in sola lettura, file in
  // prestito) e la Visualizzazione. Vale se la vuole uno dei due, così
  // tornare in Modifica non toglie il blocco della shell.
  const modes = compact ? COMPACT_GRID_MODES : GRID_MODES;
  let shellReadOnly = false;
  let viewing = false;
  // La Visualizzazione già data al motore: mentre un salto aspetta arriva
  // dopo ciò che si è premuto prima di lei (`setMode`).
  let viewLocked = false;
  // A chi ha chiesto la modalità per ultimo, se il foglio resta in quella di
  // prima.
  let modeKept: ((mode: string) => void) | null = null;
  const applyReadOnly = (): void => {
    engine.setReadOnly(shellReadOnly || viewLocked, viewLocked && !shellReadOnly ? t("grid.view.refused") : null);
    // I riquadri mostrano o tolgono i comandi che scrivono.
    sideChanged();
  };
  // In Visualizzazione la barra tace: al posto delle sezioni e dei comandi,
  // il gufo e che cosa si può fare, come il vassoio «quieto» del simulatore
  // (`xlsx-edit.js`, `x.bar.say`; `office.css` `.of-say`).
  // La scheda compatta della lavagna non ha barra: niente riga del gufo.
  const trayHost = engine.trayHost();
  const say = document.createElement("div");
  say.className = "grid-view-say";
  say.setAttribute("role", "note");
  say.innerHTML = icon("owl");
  const sayText = document.createElement("span");
  say.append(sayText);
  if (!compact) trayHost.prepend(say);
  const quiet = (on: boolean): void => {
    if (compact) return;
    sayText.textContent = on ? t("grid.view.banner") : "";
    // La fila tiene l'altezza della barra che sostituisce: il foglio sotto
    // non salta su e giù cambiando modalità (nel simulatore la barra è una).
    say.style.minHeight = on && trayHost.offsetHeight > 0 ? `${trayHost.offsetHeight}px` : "";
    // Chi era sui comandi della barra non resta sul niente.
    const stranded = on && trayHost.contains(document.activeElement) && !say.contains(document.activeElement);
    trayHost.toggleAttribute("data-quiet", on);
    // La barra si spegne davvero: niente lettere di Alt/F10, niente
    // finestrelle aperte su controlli che non si vedono.
    tray?.refresh();
    if (stranded) engine.focus();
  };
  // Ciò che la registrazione del foglio ha dato, per chi salva o chiude. Il
  // foglio mostra una cella prima che l'host la accetti, e se l'host la rifiuta
  // rimette il giornale di prima: dal documento non si distingue da una
  // scrittura riuscita, quindi il rifiuto lo dice lui, con la ragione.
  // Altrimenti il documento ha già tutto, anche se ciò che si aspettava erano
  // solo frecce. `before` è com'era all'inizio.
  const commitOutcome = (before: ReturnType<typeof engine.refusal>, typed: string | null): CommitOutcome => {
    // Ancora aperto (una formula che non si legge): non si è perso.
    if (engine.editingDraft() !== null || engine.holding()) return undefined;
    const { count, reason: why } = engine.refusal();
    if (count === before.count) return "nothing";
    const reason = why.replace(/[.\s]+$/u, "");
    throw new Error(typed === null ? t("grid.close.refused", { reason }) : t("grid.close.refused_text", { text: typed, reason }));
  };
  const landed = async (): Promise<void> => {
    const before = engine.refusal();
    await engine.writesLanded();
    // Fuori da una riapertura fallita, anche di prima: resta in viaggio.
    if (engine.refusal().count === before.count && !engine.inFlight()) return;
    throw new Error(t("grid.close.refused", { reason: engine.refusal().reason.replace(/[.\s]+$/u, "") }));
  };
  const commitPending = (keepOpen?: boolean): CommitOutcome | Promise<CommitOutcome> => {
    const before = engine.refusal();
    // Il testo della cella aperta, che un rifiuto porta via: l'avviso lo ridice.
    const typed = engine.openText() || null;
    const written = engine.commitPending(keepOpen);
    if (!written) return commitOutcome(before, typed);
    const outcome = written.then(() => commitOutcome(before, typed));
    // Chi non la aspetta non lascia un rifiuto di nessuno.
    outcome.catch(() => {});
    return outcome;
  };
  return {
    family: GRID_FAMILY,
    profile,
    surfaceId: context.paneId,
    modes,
    defaultMode: "sheet",
    // Come il simulatore (`xlsx-edit.js`), ogni foglio si apre in Modifica:
    // la Visualizzazione scelta per uno non passa agli altri.
    modePerDocument: true,
    exports: GRID_EXPORTS,
    // Da parte il foglio tiene aperta la sua sessione nell'host (la
    // cartella letta, le finestre): pesa per due fra le superfici che il
    // riquadro conserva. Dentro una scheda della lavagna resta della scheda.
    ...(compact ? {} : { parking: { weight: GRID_PARKING_WEIGHT } }),
    setMode(mode, kept) {
      requireMode(modes, mode);
      if (kept) modeKept = kept;
      context.parent.dataset.surfaceMode = mode;
      const next = mode === "view";
      if (next === viewing) return;
      // Come il simulatore, la cella aperta si conferma prima: la sola
      // lettura del motore la annullerebbe.
      if (next) void engine.commitPending();
      viewing = next;
      engine.setViewing(next);
      quiet(next);
      // Dopo un salto che aspetta il motore il foglio si chiude, e si riapre,
      // al suo posto nella coda: ciò che si è premuto prima si scrive, ciò che
      // si preme dopo è rifiutato.
      engine.afterHeld(() => {
        viewLocked = next;
        applyReadOnly();
      }, () => {
        // Una formula rifiutata è rimasta aperta: chiudere il foglio la
        // perderebbe, e scriverla così com'è non è ciò che si è chiesto.
        if (viewing !== next || viewLocked === next) return;
        viewing = viewLocked;
        context.parent.dataset.surfaceMode = viewing ? "view" : "sheet";
        engine.setViewing(viewing);
        quiet(viewing);
        for (const listener of statusListeners) listener();
        hints.changed();
        modeKept?.(viewing ? "view" : "sheet");
      });
      for (const listener of statusListeners) listener();
      hints.changed();
    },
    buffer: {
      setDoc: (text) => engine.setDoc(text),
      syncDoc: (update) => engine.syncDoc(update),
      getDoc: () => engine.getDoc(),
      // La cella aperta e non confermata: entra nella bozza di recupero, e
      // si conferma prima che la sessione si chiuda o legga il disco.
      pendingText: () => engine.pendingText(),
      openText: () => engine.openText(),
      watchRefused: (listener) => engine.watchRefused(listener),
      commitPending,
      watchPending: (listener) => engine.watchPending(listener),
      inFlight: { any: () => engine.inFlight(), landed, mark: () => engine.writesMark() },
    },
    // La cartella aperta nell'host resta la stessa: il nome serve a chi scrive,
    // e alla prossima riapertura.
    followRename: (to) => {
      doc = to;
      sideChanged();
    },
    focus: () => engine.focus(),
    selectedText: () => engine.selectedText(),
    setReadOnly: (readOnly) => {
      shellReadOnly = readOnly;
      // Il testo della cella o della casella aperta, una formula che si prova e
      // ciò che si è premuto dopo sono di prima del blocco: entrano, e il
      // foglio si chiude dietro di loro. Se la formula è rifiutata il blocco
      // vale lo stesso, e il motore ne ridice il testo.
      if (readOnly && (engine.holding() || engine.editingDraft() !== null || engine.openText() !== null)) engine.afterHeld(applyReadOnly, applyReadOnly);
      else applyReadOnly();
    },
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
      items: () => {
        const rows = engine.filteredRows();
        const state = viewing ? t("grid.surface.view") : t(GRID_MODE_KEYS[engine.editMode()]);
        return [{
          id: "grid-mode",
          // Col filtro che nasconde righe, come nel simulatore: «Pronto · 12 di 39 righe».
          text: rows ? t("grid.mode.filtered", { state, shown: rows.shown, total: rows.total }) : state,
          hint: viewing ? t("grid.view.hint") : t("grid.mode.hint"),
        }];
      },
      unreadable: () => sheetRoot?.dataset.gridProtocol === "unavailable",
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    destroy: () => {
      destroyed = true;
      hintLife.close();
      compactLife.close();
      statusListeners.clear();
      looks.disconnect();
      reading.disconnect();
      unwatchTyped();
      tray?.destroy();
      tray = null;
      palette?.destroy();
      palette = null;
      dialogs?.destroy();
      dialogs = null;
      waiting = null;
      missing.clear();
      told?.withdraw();
      told = null;
      side?.destroy();
      side = null;
      for (const listener of sideListeners) listener();
      sideListeners.clear();
      engine.destroy();
    },
  };
}
