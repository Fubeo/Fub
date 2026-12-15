// La barra fluttuante del disegno (`fbAttachSvg`, `fub-barre.js` 4343): schede in
// testata, ripiano con i moduli, barra dei preferiti a lato. Monta l'adattatore
// `editors/spatial/floating-bar-svg.ts` sull'editor del disegno vero.
//
// Differenze dal simulatore, imposte dall'app:
// - il simulatore ha un solo catalogo di strumenti; qui uno strumento della barra
//   è prima del motore del Completo (`completo.strumentoMotore`, id in camelCase:
//   `smart_pen` -> `smartPen`), poi di Fub (`ToolId`: `rectangle` -> `rect`).
//   Uno strumento che nessuno dei due ha non compare (la barra lo salta);
// - la colonna degli strumenti e la fila di sinistra della testata (`topStart`,
//   `toolbar`) si nascondono mentre la barra c'è: la barra le sostituisce. Anche
//   la fila di destra (`topEnd`: Esporta) si toglie, perché «Esporta» sta nel menu ≡
//   come nel simulatore; resta solo quando ospita il titolo (senza pannello delle
//   proprietà), vedi `syncEverything` in `controls.ts`;
// - la barra c'è solo nel disegno da scrivania (`barra: "fluttuante"`, da
//   `surface.ts`): non nel foglio di annotazioni di un PDF (`folio`), nella scheda
//   compatta né nel disegno dentro un documento, che stanno in un riquadro piccolo
//   e tengono la colonna.

import { floatingBarIcon } from "../../../../../kit/floating-bar/icons";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { creaZoomVassoio } from "./zoom-vassoio";
import { readBinding } from "../../../../../ui/commands";
import { apriMenuDisegno } from "./commands";
import { DRAW_SCALE_LIMITS, ZOOM_STEP } from "../constants";
import { casellaMotore } from "./rail";
import { mountSvgFloatingBar, type SvgToolResolution } from "../../../floating-bar-svg";
import { toolKeyText, type Feature, type ToolId } from "../../registry";
import { strumentoSempliceDisponibile } from "../../../motore/strumenti-semplice";
import { t } from "../../../strings";
import { COLONNA_IT } from "../../../strings/completo";
import { t as tBarra, type Key } from "../../../../../i18n/strings";
import type { EditorContext } from "../context";
import type { BarraDisegno } from "../state";

/// Gli strumenti della barra che hanno un nome diverso nel motore.
const MOTORE_DA_BARRA: Readonly<Record<string, string>> = {
  anchor_eraser: "anchorEraserBrush",
};

/// Gli strumenti della barra (Completo e Semplice) come `ToolId` di Fub.
const FUB_DA_BARRA: Readonly<Record<string, ToolId>> = {
  selection: "select",
  select: "select",
  hand: "hand",
  zoom: "zoom",
  rectangle: "rect",
  rect: "rect",
  roundedRectangle: "roundedRect",
  rrect: "roundedRect",
  ellipse: "ellipse",
  polygon: "polygon",
  poly: "polygon",
  star: "star",
  lineSegment: "line",
  line: "line",
  arrow: "arrow",
  pen: "pen",
  pencil: "pen",
  ink: "pen",
  paintbrush: "pen",
  mark: "highlighter",
  blobBrush: "highlighter",
  eraser: "eraser",
  type: "text",
  text: "text",
  eyedropper: "eyedropper",
  drop: "eyedropper",
};

/// Il nome della voce della barra: quello del prototipo (`SVK6[id].n`), anche quando la voce
/// ricade su uno strumento di Fub. Penna, Matita, Inchiostro e Pennello finiscono tutti
/// sull'Inchiostro di Fub, ma nella barra restano quattro voci col loro nome. La colonna tiene
/// i nomi lunghi («Strumento Selezione», «Gomma (Completo)») dove starebbero accanto a uno di
/// Fub che si chiama uguale; nella barra la voce è una sola, e prende il nome corto.
const NOME_IN_BARRA: Readonly<Record<string, Key>> = {
  selection: "barra.svg.name.selection",
  directSelection: "barra.svg.name.directSelection",
  groupSelection: "barra.svg.name.groupSelection",
  lasso: "barra.svg.name.lasso",
  blobBrush: "barra.svg.name.blobBrush",
  ink: "barra.svg.name.ink",
  rectangle: "barra.svg.name.rectangle",
  ellipse: "barra.svg.name.ellipse",
  eraser: "barra.svg.name.eraser",
  type: "barra.svg.name.type",
};

/// Il nome di uno strumento del motore: quello della barra, poi quello della colonna, poi `altrimenti`.
export function nomeVoce(motore: string, altrimenti: string): string {
  const barra = NOME_IN_BARRA[motore];
  if (barra !== undefined) return tBarra(barra);
  const colonna = `draw.engine.name.${motore}`;
  return Object.prototype.hasOwnProperty.call(COLONNA_IT, colonna) ? t(colonna as keyof typeof COLONNA_IT) : altrimenti;
}

/// `smart_pen` -> `smartPen`.
function camel(id: string): string {
  return MOTORE_DA_BARRA[id] ?? id.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/// La barra va montata in questo editor, scelta `barra` la sua forma?
function vuoleBarraFluttuante(ctx: EditorContext, barra: BarraDisegno | undefined): boolean {
  return barra === "fluttuante" && ctx.folio === undefined && ctx.options.compact !== true;
}

/// Monta la barra se l'editor la vuole e dà `ctx.setBarra`, che la monta o la smonta a editor aperto
/// («Barra fluttuante» nel menu ≡): smontata, colonna e testata tornano come prima.
export function installBarraFluttuante(ctx: EditorContext): void {
  let montata: Lifetime | null = null;
  const applica = (barra: BarraDisegno): void => {
    const vuole = vuoleBarraFluttuante(ctx, barra);
    if (vuole === (montata !== null)) return;
    if (montata !== null) {
      montata.close();
      montata = null;
      return;
    }
    montata = openLifetime();
    montaBarra(ctx, montata);
  };
  ctx.life.add(() => montata?.close());
  // La barra prende al montaggio il suo posto salvato (`svg-full` o `svg-simple`) e i moduli
  // dello spazio: passando fra Completo e Semplice si rimonta, altrimenti i ripiani restano
  // quelli dell'altro spazio (vuoti, perché le sue voci qui non ci sono).
  const setSpace = ctx.setSpace;
  ctx.setSpace = (next, toolbar) => {
    const prima = ctx.workspace;
    setSpace(next, toolbar);
    if (montata === null || ctx.disposed || ctx.workspace === prima) return;
    montata.close();
    montata = openLifetime();
    montaBarra(ctx, montata);
  };
  ctx.life.add(() => {
    ctx.setSpace = setSpace;
  });
  ctx.barra = ctx.options.barra ?? "colonna";
  ctx.setBarra = (barra) => {
    if (ctx.disposed || barra === ctx.barra) return;
    ctx.barra = barra;
    applica(barra);
    ctx.syncControls();
  };
  ctx.chooseBarra = (barra) => {
    if (ctx.disposed || barra === ctx.barra) return;
    const scritta = ctx.options.onBarraChange?.(barra) ?? Promise.resolve(true);
    void scritta.then((ok) => {
      if (!ok || ctx.disposed) return;
      ctx.setBarra(barra);
      ctx.announce(t(barra === "fluttuante" ? "draw.barra.fluttuante.on" : "draw.barra.fluttuante.off"));
    });
  };
  applica(ctx.barra);
}

function montaBarra(ctx: EditorContext, life: Lifetime): void {
  const doc = ctx.root.ownerDocument;

  const dock = doc.createElement("div");
  dock.className = "pdk svk";
  dock.setAttribute("role", "toolbar");
  // La maniglia del simulatore (`svkMake`, svg-tools.js): apre la scelta del lato del dock.
  const grip = doc.createElement("button");
  grip.type = "button";
  grip.className = "pdk-grip";
  grip.setAttribute("aria-haspopup", "dialog");
  const nominaManiglia = (): void => {
    grip.setAttribute("aria-label", tBarra("pen_case.move"));
    grip.dataset.tip = tBarra("pen_case.move");
  };
  nominaManiglia();
  ctx.relabels.push(nominaManiglia);
  life.add(() => {
    const i = ctx.relabels.indexOf(nominaManiglia);
    if (i >= 0) ctx.relabels.splice(i, 1);
  });
  dock.append(grip);
  ctx.stage.append(dock);
  life.add(() => dock.remove());

  // La barra sostituisce colonna e fila di sinistra.
  const nascosti: HTMLElement[] = [ctx.railColumn, ctx.topStart, ctx.toolbar];
  const prima = nascosti.map((el) => el.hidden);
  for (const el of nascosti) el.hidden = true;
  life.add(() => nascosti.forEach((el, i) => (el.hidden = prima[i]!)));

  const ascolti = new Set<() => void>();
  const avvisa = (): void => ascolti.forEach((f) => f());
  const syncRail = ctx.syncRail;
  ctx.syncRail = (editable) => {
    syncRail(editable);
    avvisa();
  };
  life.add(() => {
    ctx.syncRail = syncRail;
  });
  // Storia, selezione e stile passano da `syncControls`, che chiama `barraFluttuante.sync`
  // (i moduli si prendono `syncControls` al montaggio: avvolgerlo non basterebbe).
  ctx.barraFluttuante = { sync: avvisa };
  // I pulsanti della barra stanno nella testata e fanno parte del suo giro delle frecce (un solo
  // punto di Tab): quando la barra li ridisegna da sé (una scheda aperta, la lingua) il giro si
  // rinfresca, altrimenti ogni scheda nuova tornerebbe nel Tab.
  const giro = new MutationObserver(() => ctx.toolbarFocus.sync(null));
  giro.observe(ctx.header, { childList: true, subtree: true });
  life.add(() => {
    giro.disconnect();
    ctx.barraFluttuante = null;
  });
  life.add(ctx.ascoltaStrumentoMotore(avvisa));
  // Il motore che si spegne o torna accende e spegne le forme che fa solo lui.
  const motore = ctx.options.motore;
  if (motore !== undefined) life.add(motore.quandoCambia(avvisa));

  const offerto = (id: ToolId): boolean => ctx.tools.some((spec) => spec.id === id);
  // Il tasto dello strumento di Fub nel suggerimento (`T.k` del simulatore), come nella colonna.
  const tastoDi = (id: ToolId): string => {
    const tasto = ctx.tools.find((spec) => spec.id === id)?.shortcut ?? "";
    return tasto === "" ? "" : toolKeyText(tasto);
  };
  const ultimaVoce = new Map<ToolId, string>();
  const voci = new Set<string>();

  const strumento = (raw: string): SvgToolResolution | null => {
    const completo = ctx.completo?.() ?? null;
    if (completo !== null) {
      const motore = camel(raw);
      const s = completo.strumentoMotore(motore);
      // Con il motore spento (o lo strumento non ancora pronto) vale lo strumento di Fub che fa
      // la stessa cosa, se c'è: la voce resta usabile invece di spegnersi.
      const ripiego = s !== null && s.famiglia !== "pronta" && FUB_DA_BARRA[raw] !== undefined && offerto(FUB_DA_BARRA[raw]!);
      // Come la colonna (`casellaMotore`): la famiglia non ancora portata, in arrivo o in
      // errore non spegne la voce, perché è sceglierla che la porta (o la riprova); il nome dice
      // lo stato. Spenta, la voce non si potrebbe mai accendere.
      if (s !== null && !ripiego) {
        const casella = casellaMotore(motore, { ...s, nome: nomeVoce(motore, s.nome) });
        return {
          on: ctx.motoreTool === motore,
          disabled: false,
          label: casella.label,
          icon: s.icona,
          run: () => ctx.sceltaMotore(motore),
        };
      }
    }
    const fub = FUB_DA_BARRA[raw];
    if (fub === undefined || !offerto(fub)) return null;
    // Più voci possono finire sullo stesso strumento di Fub (Penna e Matita → penna): si accende
    // quella scelta per ultima, o la prima della tabella.
    const scelta = ultimaVoce.get(fub) ?? Object.keys(FUB_DA_BARRA).find((k) => FUB_DA_BARRA[k] === fub && voci.has(k)) ?? raw;
    voci.add(raw);
    // Le forme del Semplice che fa solo il motore: senza motore la voce è spenta, col perché.
    const spenta = !strumentoSempliceDisponibile(fub, ctx.options.motore);
    const nome = nomeVoce(camel(raw), t(ctx.toolLabel(fub)));
    return {
      on: ctx.motoreTool === null && ctx.tool === fub && scelta === raw,
      disabled: spenta,
      label: spenta ? t("draw.tool.off", { tool: nome, reason: t("draw.reason.needs_engine") }) : nome,
      key: tastoDi(fub),
      icon: ctx.toolIcon(fub),
      run: () => {
        ultimaVoce.set(fub, raw);
        if (ctx.motoreTool !== null) ctx.sceltaMotore(null);
        ctx.pickTool(fub);
      },
    };
  };

  const comando = (id: string): SvgToolResolution | null => {
    switch (id) {
      case "act:undo":
        return { on: false, disabled: !ctx.undoable(), icon: "undo", label: ctx.undoButton.getAttribute("aria-label") ?? undefined, key: readBinding("Mod-z"), run: () => ctx.undo() };
      case "act:redo":
        return { on: false, disabled: !ctx.redoable(), icon: "redo", label: ctx.redoButton.getAttribute("aria-label") ?? undefined, key: readBinding("Mod-Shift-z"), run: () => ctx.redo() };
      // Nomi e tasti di `svbResolve` (svg-barra.js); i tasti sono quelli dell'editor (`#` e `%` del
      // menu Griglia, Ctrl+Y dei contorni). «Guide sensibili» del simulatore non c'è: le guide
      // intelligenti dell'app non si spengono, e la voce non compare.
      case "tog:grid":
        return { on: ctx.grid.shown, disabled: false, icon: "gridlines", label: tBarra("barra.svg.tog.grid"), fullLabel: tBarra("barra.svg.tog.grid"), key: "#", run: () => ctx.changeGrid({ ...ctx.grid, shown: !ctx.grid.shown }) };
      case "tog:snap":
        return { on: ctx.grid.snap, disabled: false, icon: "magnet", label: tBarra("barra.svg.tog.snap"), fullLabel: tBarra("barra.svg.tog.snap_full"), key: "%", run: () => ctx.changeGrid({ ...ctx.grid, snap: !ctx.grid.snap }) };
      case "tog:outline":
        return { on: ctx.outline, disabled: false, icon: "eye", label: tBarra("barra.svg.tog.outline"), fullLabel: tBarra("barra.svg.tog.outline_full"), key: readBinding("Mod-y"), run: () => ctx.setOutline(!ctx.outline) };
      case "cmd:edit.clear":
        return { on: false, disabled: ctx.selection.length === 0, icon: "trash", label: tBarra("barra.svg.cmd.edit_clear"), run: () => ctx.deleteSelection() };
      default:
        return comandoSelezione(id);
    }
  };

  // I comandi della scelta e del disporre: gli stessi delle scorciatoie e dei menu. Una voce
  // che l'editor non offre (la funzione spenta) sparisce; senza scelta, o in sola lettura, è
  // spenta. «Ruota…» del simulatore apre una finestra che l'app non ha: la voce non compare.
  const comandoSelezione = (id: string): SvgToolResolution | null => {
    const voce = COMANDI_SCELTA[id];
    if (voce === undefined || !ctx.has(voce.funzione)) return null;
    const spenta = !ctx.editable() || (voce.serveScelta && ctx.selection.length === 0);
    return { on: false, disabled: spenta, icon: voce.icona, label: tBarra(voce.nome), run: () => voce.esegui(ctx) };
  };

  mountSvgFloatingBar(
    {
      el: ctx.root,
      bar: ctx.header,
      dock,
      stage: ctx.stage,
      isFull: () => ctx.workspace === "full",
      isActive: () => true,
      isReadOnly: () => !ctx.editable(),
      resolveToolOrCommand: (id) => (id.startsWith("tool:") ? strumento(id.slice(5)) : comando(id)),
      stylePreview: () => {
        const stile = ctx.style();
        return {
          stroke: stile.color,
          fill: ctx.fillColor ?? stile.color,
          hasStroke: !ctx.strokeNone,
          hasFill: ctx.shapeFill !== "vuoto",
          openPicker: (anchor) => ctx.openDrawColorSheet?.(anchor),
        };
      },
      onSearch: () => ctx.searchCommands(),
      onMenu: (anchor) => apriMenuDisegno(ctx, anchor as HTMLButtonElement),
      // Le esclusioni sono ingombri dentro il foglio (miniature, sorgente): il gruppo di destra
      // dell'intestazione sta sopra la barra e spingeva il ripiano a metà larghezza.
      exclusions: () => [],
      onInsetsChange: () => undefined,
      subscribe: (ascolto) => {
        ascolti.add(ascolto);
        return () => {
          ascolti.delete(ascolto);
        };
      },
    },
    life,
  );
  montaCamera(ctx, life);
}

/// Lo zoom nella barra in alto (`.svv-cam` di `svg-view.js` 179–182, messo dopo le utilità da
/// `svg-barra.css` con `order: 5`): Rimpicciolisci, la percentuale che apre le misure,
/// Ingrandisci e Adatta. Con la barra fluttuante la fila delle opzioni, dove stava lo zoom, è
/// nascosta. «Sorgente accanto» del simulatore non c'è: un disegno dell'app non ha la sorgente.
function montaCamera(ctx: EditorContext, life: Lifetime): void {
  const doc = ctx.root.ownerDocument;
  const cam = doc.createElement("span");
  cam.className = "svv-cam";
  const bottone = (chiave: string, nome: Key, figura: string | null, tasto: string, run: (event: MouseEvent) => void): HTMLButtonElement => {
    // `tasto` è la scorciatoia (`Mod-1`): si legge di nuovo a ogni cambio di lingua.
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "gb";
    b.dataset.svv = chiave;
    b.tabIndex = -1;
    if (figura !== null) b.innerHTML = floatingBarIcon(figura);
    const nomina = (): void => {
      b.setAttribute("aria-label", tBarra(nome));
      b.dataset.tip = tasto === "" ? tBarra(nome) : `${tBarra(nome)}|${readBinding(tasto)}`;
    };
    nomina();
    ctx.relabels.push(nomina);
    life.add(() => {
      const i = ctx.relabels.indexOf(nomina);
      if (i >= 0) ctx.relabels.splice(i, 1);
    });
    life.listen(b, "click", (event: MouseEvent) => run(event));
    return b;
  };
  // I tasti, nella forma che si legge, sono quelli dell'editor (`vault-images.ts`): Ctrl −, Ctrl +, Ctrl 1.
  const fuori = bottone("out", "barra.svg.cam.out", "min", "Mod--", () => ctx.zoomBy(1 / ZOOM_STEP));
  // La percentuale apre il riquadro dello zoom (`svvZoomPop`): da tastiera il fuoco ci entra.
  const riquadro = creaZoomVassoio(ctx, ctx.root, life);
  const misura = bottone("zoom", "barra.svg.cam.zoom", null, "", (event) => riquadro.apri(misura, event.detail === 0));
  misura.classList.add("pdv-zoom");
  misura.setAttribute("aria-haspopup", "dialog");
  misura.setAttribute("aria-expanded", "false");
  const dentro = bottone("in", "barra.svg.cam.in", "plus", "Mod-+", () => ctx.zoomBy(ZOOM_STEP));
  const sep = doc.createElement("i");
  sep.className = "gsep";
  const adatta = bottone("fit", "barra.svg.cam.fit", "fit", "Shift-1", () => ctx.fit());
  adatta.setAttribute("aria-keyshortcuts", "Shift+1");
  cam.append(fuori, misura, dentro, sep, adatta);
  // La percentuale è quella della fila delle opzioni (`view.ts`, `showZoom`): si segue lei.
  // Ai limiti della vista (`DRAW_SCALE_LIMITS`) il pulsante che andrebbe oltre si spegne.
  const percento = (): void => {
    misura.textContent = ctx.zoomText();
    fuori.disabled = ctx.camera.scale <= DRAW_SCALE_LIMITS.min + 1e-9;
    dentro.disabled = ctx.camera.scale >= DRAW_SCALE_LIMITS.max - 1e-9;
  };
  percento();
  const segui = new MutationObserver(percento);
  segui.observe(ctx.zoomLevel, { childList: true, characterData: true, subtree: true });
  // Nel DOM dove sta alla vista (fra i due separatori), così le frecce lo percorrono in ordine.
  const dopo = ctx.header.querySelector(":scope > .svb-sep-b");
  ctx.header.insertBefore(cam, dopo);
  // «Sorgente accanto» (`svg-view.js` 177): il testo del file in un riquadro a destra.
  // Il simulatore lo segna premuto finché il riquadro c'è; qui è un comando della shell
  // che apre il riquadro, e chi lo chiude è la shell: niente `aria-pressed`.
  const accanto = ctx.options.onSourceBeside;
  const split = accanto === undefined ? null : bottone("split", "barra.svg.split", "code", "", () => accanto());
  split?.classList.add("svv-split");
  if (split !== null) ctx.header.insertBefore(split, cam);
  life.add(() => {
    segui.disconnect();
    cam.remove();
    split?.remove();
  });
}

interface ComandoScelta {
  readonly nome: Key;
  readonly icona: string;
  readonly funzione: Feature;
  readonly serveScelta: boolean;
  readonly esegui: (ctx: EditorContext) => void;
}

/// I `cmd:` della barra del simulatore (`SVB_CMD_META`) sui comandi dell'editor, con i nomi e le
/// icone del simulatore; «Scegli uguali» sceglie per riempimento, la prima somiglianza del menu.
const COMANDI_SCELTA: Readonly<Record<string, ComandoScelta>> = {
  "cmd:select.all": { nome: "barra.svg.cmd.select_all", icona: "max", funzione: "selection", serveScelta: false, esegui: (ctx) => ctx.selectAll() },
  "cmd:select.inverse": { nome: "barra.svg.cmd.select_inverse", icona: "replace", funzione: "selection", serveScelta: true, esegui: (ctx) => ctx.invertSelection() },
  "cmd:select.same.appearance": { nome: "barra.svg.cmd.select_same", icona: "filter", funzione: "selection", serveScelta: true, esegui: (ctx) => ctx.selectSimilar("fill") },
  "cmd:edit.duplicate": { nome: "barra.svg.cmd.edit_duplicate", icona: "svx-dup", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.duplicateSelection() },
  "cmd:object.group": { nome: "barra.svg.cmd.object_group", icona: "box", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.groupSelection() },
  "cmd:object.ungroup": { nome: "barra.svg.cmd.object_ungroup", icona: "layers", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.ungroupSelection() },
  "cmd:object.arrange.bringToFront": { nome: "barra.svg.cmd.bring_to_front", icona: "al-top", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.orderSelection("front") },
  "cmd:object.arrange.bringForward": { nome: "barra.svg.cmd.bring_forward", icona: "caret-up", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.orderSelection("forward") },
  "cmd:object.arrange.sendBackward": { nome: "barra.svg.cmd.send_backward", icona: "caret-down", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.orderSelection("backward") },
  "cmd:object.arrange.sendToBack": { nome: "barra.svg.cmd.send_to_back", icona: "al-bottom", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.orderSelection("back") },
  "cmd:align.horizontalLeft": { nome: "barra.svg.cmd.align_left", icona: "al-left", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("left") },
  "cmd:align.horizontalCenter": { nome: "barra.svg.cmd.align_hcenter", icona: "al-center", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("center") },
  "cmd:align.horizontalRight": { nome: "barra.svg.cmd.align_right", icona: "al-right", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("right") },
  "cmd:align.verticalTop": { nome: "barra.svg.cmd.align_top", icona: "al-top", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("top") },
  "cmd:align.verticalCenter": { nome: "barra.svg.cmd.align_vcenter", icona: "al-mid", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("middle") },
  "cmd:align.verticalBottom": { nome: "barra.svg.cmd.align_bottom", icona: "al-bottom", funzione: "arrange", serveScelta: true, esegui: (ctx) => ctx.alignSelection("bottom") },
  "cmd:object.lock": { nome: "barra.svg.cmd.object_lock", icona: "lock", funzione: "selection", serveScelta: true, esegui: (ctx) => ctx.flagSelection("locked") },
  "cmd:object.hide": { nome: "barra.svg.cmd.object_hide", icona: "eyeoff", funzione: "selection", serveScelta: true, esegui: (ctx) => ctx.flagSelection("hidden") },
  "cmd:object.unlockAll": { nome: "barra.svg.cmd.unlock_all", icona: "unlock", funzione: "selection", serveScelta: false, esegui: (ctx) => ctx.unflagAll("locked") },
  "cmd:object.showAll": { nome: "barra.svg.cmd.show_all", icona: "eye", funzione: "selection", serveScelta: false, esegui: (ctx) => ctx.unflagAll("hidden") },
};
