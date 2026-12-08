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

import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { mountSvgFloatingBar, type SvgToolResolution } from "../../../floating-bar-svg";
import type { ToolId } from "../../registry";
import { t } from "../../../strings";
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
  mark: "highlighter",
  blobBrush: "highlighter",
  eraser: "eraser",
  type: "text",
  text: "text",
  eyedropper: "eyedropper",
  drop: "eyedropper",
};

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

  const offerto = (id: ToolId): boolean => ctx.tools.some((spec) => spec.id === id);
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
      if (s !== null && s.famiglia !== "assente" && !ripiego) {
        return {
          on: ctx.motoreTool === motore,
          disabled: s.famiglia !== "pronta",
          label: s.nome,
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
    return {
      on: ctx.motoreTool === null && ctx.tool === fub && scelta === raw,
      disabled: false,
      label: t(ctx.toolLabel(fub)),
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
        return { on: false, disabled: !ctx.undoable(), icon: "undo", label: ctx.undoButton.getAttribute("aria-label") ?? undefined, key: "Ctrl Z", run: () => ctx.undo() };
      case "act:redo":
        return { on: false, disabled: !ctx.redoable(), icon: "redo", label: ctx.redoButton.getAttribute("aria-label") ?? undefined, key: "Ctrl Maiusc Z", run: () => ctx.redo() };
      case "tog:grid":
        return { on: ctx.grid.shown, disabled: false, icon: "gridlines", run: () => ctx.changeGrid({ ...ctx.grid, shown: !ctx.grid.shown }) };
      case "tog:snap":
        return { on: ctx.grid.snap, disabled: false, icon: "magnet", run: () => ctx.changeGrid({ ...ctx.grid, snap: !ctx.grid.snap }) };
      case "tog:outline":
        return { on: ctx.outline, disabled: false, icon: "eye", run: () => ctx.setOutline(!ctx.outline) };
      case "cmd:edit.clear":
        return { on: false, disabled: ctx.selection.length === 0, icon: "close", label: ctx.deleteButton.getAttribute("aria-label") ?? undefined, run: () => ctx.deleteSelection() };
      default:
        return null;
    }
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
      onMenu: (anchor) => ctx.openMenu(anchor as HTMLButtonElement, ctx.drawMenuItems()),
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
}
