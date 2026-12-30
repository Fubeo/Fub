// L'editor del disegno: la Curvatura sui tracciati che ci sono già. Un pezzo di
// createDrawEditor (`../editor.ts`): lavora sul contesto che i pezzi
// condividono.

import { showContextMenu } from "../../../../ui/menu";
import type { InkSample } from "../../../../ink/sample";
import type { InkPointerType } from "../../../../ink/input/pointer";
import { attachInkInput, type InkInputOptions, type InkInput } from "../../../../ink/dom/pointer-adapter";
import { isDefaultCurve, pressureCurve, type PenCurve } from "../../../../ink/input/pressure";
import { NO_STABILIZER } from "../../../../ink/input/stabilizer";
import { stabilizerOf } from "../grid";
import type { Point } from "../../scene/matrix";
import { plural, t } from "../../strings";
import { gesture as asGesture, removeOps } from "../edit";
import { gripAt } from "../frame";
import { IDENTITY } from "../../scene/matrix";
import { segnoDelTratto } from "../../motore/gomma-punti";
import { segnoDelColpo } from "../../motore/pennello-tondo";
import { toScene } from "../../view";
import { Unit, type Erasable, type ForeignBlock } from "../hit";
import { preciseEraseOps, type StrokeCut } from "../erase-precise";
import { HIT_PX } from "./constants";
import type { EditorContext } from "./context";
import { toLocal } from "../../../../ink/geometry";
import { holdsPath } from "./helpers";
import type { EraseGesture, Gesture } from "./types";
import { clampToPage, onPage } from "../page-bounds";
import type { ToolId } from "../registry";
import type { PointMenu } from "./selection-commands";

/// Quanto dopo il tasto laterale della penna lasciato arriva il menu
/// contestuale che il sistema gli manda dietro, in millisecondi.
const RADIAL_ECHO_MS = 500;

/// Dopo il menu aperto dalla tastiera, per tanti millisecondi il tasto del
/// menu non ne apre un altro.
const KEYED_MENU_MS = 1000;

/// Ciò che la Curvatura sui tracciati che ci sono già dà agli altri pezzi dell'editor.
export interface CurvatureToolContext {
  undoable: () => boolean;
  redoable: () => boolean;
  readModifiers: (event: PointerEvent) => void;
  radialHere: () => boolean;
  /// Il menu del clic destro e di Maiusc+F10 aperto in `at`: quello della
  /// selezione e, con gli strumenti che disegnano, il menu radiale in fondo.
  canvasMenu: (at: { readonly clientX: number; readonly clientY: number }) => PointMenu;
  handlers: InkInputOptions;
  pen: InkInput;
}

/// Monta la Curvatura sui tracciati che ci sono già.
export function installCurvatureTool(ctx: EditorContext): void {
  const {
    life, has, history, surface, selectionButton, painter, overlay, clearInk, cursorMark, editable, currentIndex, newIds, announce, objects,
    localPoint, sceneAt, selectedUnits, frameNow, frameCursor, showGrip, showShape, clearPreviews, commit, withLabels,
    select, cancelGesture, begin, drawInk, drawShape, selectStart, selectUpdate, selectEnd, eraseAlong, showErased, finishInk, noteAt, watchStill, moveHeld, finishHeld, finishShape,
    snapped, options
  } = ctx;
  /// Annulla e Ripeti: i passi del disegno.
  const undoable = (): boolean => history.canUndo;
  ctx.undoable = undoable;
  const redoable = (): boolean => history.canRedo;
  ctx.redoable = redoable;

  const finishErase = (g: EraseGesture): void => {
    const marked = g.sweep.marked();
    if (ctx.grid.eraser === "precise") {
      finishPrecise(g, marked);
      return;
    }
    if (marked.length === 0) {
      painter.setDraft(null);
      return;
    }
    const [units, foreign] = split(marked);
    if (commit("draw.action.erase", asGesture(removeOps(withLabels(units), foreign))) !== null) {
      announce(`${plural(marked.length, "draw.erased.one", "draw.erased.other")} ${objects()}`);
    }
  };

  /// Ciò che la gomma ha segnato, diviso fra gli oggetti e i blocchi
  /// estranei, che se ne vanno interi.
  const split = (marked: readonly Erasable[]): [Unit[], ForeignBlock[]] => {
    const units: Unit[] = [];
    const foreign: ForeignBlock[] = [];
    for (const each of marked) {
      if (each instanceof Unit) units.push(each);
      else foreign.push(each);
    }
    return [units, foreign];
  };

  /// La gomma precisa: i tratti tagliati restano a pezzi, gli oggetti che
  /// non sono tratti, e i tratti cancellati tutti, se ne vanno interi.
  const finishPrecise = (g: EraseGesture, marked: readonly Erasable[]): void => {
    const whole: Unit[] = [];
    const cuts: StrokeCut[] = [];
    const [units, foreign] = split(marked);
    for (const unit of units) {
      const cut = g.cuts.get(unit.key);
      if (cut === undefined) continue;
      if (cut === "whole") whole.push(unit);
      else cuts.push(cut);
    }
    const gone = whole.length + foreign.length + cuts.filter((cut) => cut.pieces.length === 0).length;
    if (whole.length === 0 && foreign.length === 0 && cuts.length === 0) {
      painter.setDraft(null);
      return;
    }
    const planned = preciseEraseOps(ctx.engine.model!, cuts, withLabels(whole), newIds(), foreign);
    if (commit("draw.action.erase", asGesture(planned.ops)) === null) return;
    const said = [
      ...(planned.cut > 0 ? [plural(planned.cut, "draw.erased.part.one", "draw.erased.part.other")] : []),
      ...(gone > 0 || planned.cut === 0 ? [plural(gone, "draw.erased.one", "draw.erased.other")] : []),
    ];
    announce(`${said.join(" ")} ${objects()}`);
  };

  const toPoint = (sample: InkSample): Point => [sample.x, sample.y];

  // --- La pagina, sul foglio delle annotazioni ---------------------------------

  /// Il gesto `g`, che scrive un segno sul foglio, non ha ancora un punto.
  const unplaced = (g: Gesture): boolean => {
    switch (g.kind) {
      case "ink":
        return g.scene.length === 0 && g.held === null;
      case "shape":
        return g.from === null;
      case "note":
      case "text":
        return g.at === null;
      default:
        return false;
    }
  };

  /// Il campione `sample` del gesto `g` portato sulla sua pagina: com'è, se
  /// il gesto non ne ha una.
  const kept = (g: Gesture, sample: InkSample): InkSample => {
    if (g.page === null) return sample;
    const [x, y] = clampToPage(g.page, [sample.x, sample.y]);
    return x === sample.x && y === sample.y ? sample : { ...sample, x, y };
  };

  /// Il punto `p` del gesto `g` portato sulla sua pagina.
  const keptPoint = (g: Gesture, p: Point): Point => (g.page === null ? p : clampToPage(g.page, p));

  /// Gli strumenti che sul foglio scrivono un segno dove si preme.
  const MARKING_TOOLS: ReadonlySet<ToolId> = new Set(["pen", "highlighter", "rect", "ellipse", "line", "arrow", "cover", "text", "note"]);

  /// Sul foglio delle annotazioni, se il puntatore in `p` è fuori dalla
  /// pagina; il foglio lo dice con `data-off-page`, e lì gli strumenti che
  /// scrivono hanno il cursore normale invece della mira.
  const offPage = (p: Point | null): boolean => {
    const off = ctx.folio !== undefined && p !== null && !onPage(ctx.folio.page(), p);
    surface.toggleAttribute("data-off-page", off);
    return off;
  };

  // Maiusc, Ctrl o ⌘, e Alt si leggono dall'evento del puntatore prima della
  // pipeline, che ascolta in cattura sullo stesso elemento: registrato prima
  // di lei, questo ascolto la precede, e il gesto vede lo stato dell'evento
  // in corso.
  const readModifiers = (event: PointerEvent): void => {
    ctx.shift = event.shiftKey;
    ctx.free = event.ctrlKey || event.metaKey;
    ctx.alt = event.altKey;
  };
  ctx.readModifiers = readModifiers;
  /// La maniglia sotto il puntatore che passa senza premere, nel cursore.
  const hoverGrip = (event: PointerEvent): void => {
    const view = event.buttons === 0 ? frameNow() : null;
    if (view === null) {
      showGrip(null);
      return;
    }
    const point = sceneAt(event.clientX, event.clientY);
    const pointer: InkPointerType = event.pointerType === "pen" || event.pointerType === "touch" ? event.pointerType : "mouse";
    const grip = gripAt(view, point, ctx.camera.scale, pointer);
    showGrip(grip === null ? null : frameCursor(view.frame, grip));
  };
  /// Il puntatore porta con sé il cursore del foglio, che si nasconde: la
  /// tastiera ripartirà da lì.
  const followPointer = (event: PointerEvent): void => {
    if (ctx.pressed !== null) return;
    ctx.cursor = sceneAt(event.clientX, event.clientY);
    cursorMark.hidden = true;
  };
  life.listen(
    surface,
    "pointerdown",
    (event) => {
      readModifiers(event);
      const local = localPoint(event.clientX, event.clientY);
      ctx.downAt = [local.x, local.y];
      // Il puntatore prende il posto della tastiera: il suo gesto finisce.
      ctx.cancelPress();
      followPointer(event);
      // Dopo un tratto le scorciatoie valgono: il fuoco va al foglio.
      if (document.activeElement !== surface) surface.focus({ preventScroll: true });
    },
    { capture: true },
  );
  life.listen(
    surface,
    "pointermove",
    (event) => {
      readModifiers(event);
      followPointer(event);
      const point = sceneAt(event.clientX, event.clientY);
      const pointer: InkPointerType = event.pointerType === "pen" || event.pointerType === "touch" ? event.pointerType : "mouse";
      ctx.pointerAt = { at: point, pointer };
      // Sopra una maniglia della cornice il cursore dice che cosa fa.
      const off = offPage(point);
      if (ctx.current === null && ctx.pressed === null) {
        hoverGrip(event);
        // Fuori dalla pagina la punta della penna non si vede: lì non scrive.
        ctx.hoverNib(event.buttons === 0 && !(off && MARKING_TOOLS.has(ctx.tool)) ? point : null, pointer);
        ctx.hoverRuler(event.buttons === 0 ? point : null, pointer);
      }
      // Il passaggio senza premere va allo strumento del motore (il tocco non
      // passa sopra niente).
      ctx.motoreSopra(ctx.current === null && ctx.pressed === null && event.buttons === 0 && event.pointerType !== "touch" ? point : null);
    },
    { capture: true },
  );
  life.listen(surface, "pointerleave", () => {
    if (ctx.current === null) showGrip(null);
    offPage(null);
    ctx.pointerAt = null;
    ctx.hoverNib(null, "mouse");
    ctx.motoreSopra(null);
  });


  /// Gli strumenti del motore che scelgono: Scegli e Nodi (con la scelta del gruppo).
  const SCEGLIE_DEL_MOTORE: ReadonlySet<string> = new Set(["selection", "directSelection", "groupSelection"]);
  /// Vero se lo strumento di adesso ha il menu della selezione: Scegli di Fub, o
  /// Scegli e Nodi del motore nel Completo (la pressione lunga col dito resta lì).
  const choosing = (): boolean => (ctx.motoreTool ? SCEGLIE_DEL_MOTORE.has(ctx.motoreTool) : ctx.tool === "select");
  const selectingTool = (): boolean => has("selection") && choosing();

  /// Vero se il clic destro apre il menu radiale: con i gesti,
  /// a chi può modificare, con gli strumenti che non hanno il menu della
  /// selezione.
  const radialHere = (): boolean => has("gestures") && editable() && !selectingTool();
  ctx.radialHere = radialHere;

  const canvasMenu = (at: { readonly clientX: number; readonly clientY: number }): PointMenu => {
    const menu = ctx.pointMenu();
    // Il menu radiale in fondo, con ogni strumento, a chi può modificare.
    if (!has("gestures") || !editable()) return menu;
    return { ...menu, items: [...menu.items, { label: t("draw.radial"), separator: true, run: () => ctx.showRadial(at.clientX, at.clientY, null, true) }] };
  };
  ctx.canvasMenu = canvasMenu;

  // Col tasto destro, o col tocco lungo, i righelli e le guide del
  // documento hanno il loro menu, con qualunque strumento e anche per una
  // guida bloccata, che solo da qui si sblocca col puntatore. Altrove il
  // menu della selezione o il menu radiale.
  life.listen(surface, "contextmenu", (event) => {
    // Il menu aperto dalla tastiera non si apre una seconda volta: l'evento
    // che il tasto manda dietro si consuma, uno solo.
    if (event.timeStamp - ctx.keyedMenu < KEYED_MENU_MS) {
      ctx.keyedMenu = -Infinity;
      event.preventDefault();
      return;
    }
    // Così quello che il sistema manda dietro al tasto laterale della penna,
    // che il menu radiale ha già visto.
    if (ctx.radial !== null || event.timeStamp - ctx.radialLift < RADIAL_ECHO_MS) {
      ctx.radialLift = -Infinity;
      event.preventDefault();
      return;
    }
    const local = localPoint(event.clientX, event.clientY);
    const p: Point = [local.x, local.y];
    const kind = "pointerType" in event ? (event as PointerEvent).pointerType : "mouse";
    const touch = kind === "touch";
    // Con gli strumenti che disegnano, la penna e il dito aprono il menu
    // radiale; il mouse nel Completo il menu della selezione, che lo offre in
    // fondo, e nel Semplice, che quel menu non ce l'ha, il radiale (con Scegli
    // niente, come prima). Il tocco lungo che lo apre non lascia un punto sul
    // foglio.
    if (radialHere() && (kind !== "mouse" || (!has("selection") && !choosing()))) {
      if (ctx.pressed !== null || (ctx.current !== null && !(touch && ctx.current.pointer === "touch"))) return;
      event.preventDefault();
      // Se il puntatore è ancora giù, il menu lo segue.
      const held = ctx.down !== null && (ctx.down.type === kind || (kind === "" && ctx.down.type === "mouse")) ? { pointerType: ctx.down.type, pointerId: ctx.down.id } : null;
      ctx.showRadial(event.clientX, event.clientY, held);
      return;
    }
    // Altrove, con gli strumenti che scelgono, il menu della selezione: sopra
    // un oggetto che non è scelto, prima lo sceglie. Un tocco lungo che non
    // ha ancora mosso niente lo apre anche lui.
    const still = ctx.current === null || (ctx.current.kind === "select" && ctx.current.mode === "pending");
    const picking = selectingTool() && ctx.pressed === null && still;
    // Con gli strumenti che disegnano il mouse apre lo stesso menu, sulla
    // selezione che c'è, senza scegliere ciò che sta sotto.
    const drawing = !picking && has("selection") && ctx.pressed === null && ctx.current === null;
    const selecting = picking || drawing;
    if (!selecting) return;
    event.preventDefault();
    if (ctx.current !== null) cancelGesture();
    const scenePoint = toScene(ctx.camera, p);
    const tolerance = HIT_PX[touch ? "touch" : "mouse"] / ctx.camera.scale;
    const hit = currentIndex().at(scenePoint, tolerance);
    if (picking && hit !== null && !selectedUnits().some((unit) => unit.key === hit.key || holdsPath(hit.path, unit.path))) select([hit.key]);
    const menu = canvasMenu(event);
    showContextMenu(event, menu.items, { labelledBy: selectionButton.id, clipboard: menu.clipboard, searchable: menu.searchable });
  });
  // Il tasto laterale della penna apre il menu radiale dove la penna è, e la
  // penna lo guida finché il tasto è giù. Con gli strumenti che scelgono
  // resta al sistema, che ne fa un clic destro.
  life.listen(surface, "pointerdown", (event) => {
    // Il tratto del tasto laterale, se la pipeline l'ha già visto, è rifiutato
    // e il menu lo annulla.
    const busy = ctx.current !== null && ctx.current.kind !== "refused";
    if (event.pointerType !== "pen" || event.button !== 2 || ctx.radial !== null || busy || ctx.pressed !== null) return;
    // Chi ha dato al tasto laterale un altro lavoro lo trova nel tratto.
    if ((ctx.grid.barrel ?? "radial") !== "radial") return;
    if (!radialHere()) return;
    event.preventDefault();
    ctx.showRadial(event.clientX, event.clientY, { pointerType: "pen", pointerId: event.pointerId });
  });

  // T18: clic centrale apre/chiude il radiale (trascinamento > 6 px sposta il foglio),
  // e pressione lunga 450 ms su dito/penna con anello `.draw-radial-press` (annullata > 8 px).
  let midPress: { readonly x: number; readonly y: number; moved: boolean; readonly cam: typeof ctx.camera } | null = null;
  let lpTimer: ReturnType<typeof setTimeout> | null = null;
  let lpRaf = 0;
  let longPress: {
    readonly id: number;
    readonly type: string;
    readonly x: number;
    readonly y: number;
    ring: HTMLDivElement | null;
  } | null = null;

  const stopLongPress = () => {
    if (lpTimer !== null) {
      clearTimeout(lpTimer);
      lpTimer = null;
    }
    if (lpRaf) {
      cancelAnimationFrame(lpRaf);
      lpRaf = 0;
    }
    if (longPress === null) return;
    longPress.ring?.remove();
    longPress = null;
  };
  life.add(stopLongPress);

  life.listen(surface, "pointerdown", (event) => {
    if (event.button === 1 && has("gestures") && editable()) {
      if (ctx.radial !== null) {
        event.preventDefault();
        ctx.radial.close();
        return;
      }
      midPress = { x: event.clientX, y: event.clientY, moved: false, cam: { ...ctx.camera } };
      return;
    }
    if (event.button === 0 && (event.pointerType === "touch" || event.pointerType === "pen") && radialHere() && ctx.radial === null && ctx.pressed === null) {
      if (longPress !== null) {
        // Secondo dito: annulla la pressione lunga.
        stopLongPress();
        return;
      }
      const t0 = performance.now();
      const sx = event.clientX;
      const sy = event.clientY;
      const local = localPoint(sx, sy);
      lpTimer = setTimeout(() => {
        lpTimer = null;
        if (longPress === null || longPress.id !== event.pointerId) return;
        const held = { pointerType: longPress.type, pointerId: longPress.id };
        stopLongPress();
        if (ctx.current !== null) cancelGesture();
        ctx.showRadial(sx, sy, held);
      }, 450);
      const entry = { id: event.pointerId, type: event.pointerType, x: sx, y: sy, ring: null as HTMLDivElement | null };
      longPress = entry;
      const tick = () => {
        if (longPress !== entry) return;
        const p = (performance.now() - t0) / 450;
        if (p > 0.22 && entry.ring === null) {
          const el = surface.ownerDocument.createElement("div");
          el.className = "draw-radial-press";
          el.setAttribute("aria-hidden", "true");
          el.style.left = `${Math.round(local.x)}px`;
          el.style.top = `${Math.round(local.y)}px`;
          surface.append(el);
          entry.ring = el;
        }
        if (entry.ring !== null) {
          entry.ring.style.setProperty("--p", Math.min(1, (p - 0.22) / 0.78).toFixed(3));
        }
        lpRaf = requestAnimationFrame(tick);
      };
      lpRaf = requestAnimationFrame(tick);
    }
  });

  life.listen(surface, "pointermove", (event) => {
    if (midPress !== null && !midPress.moved && Math.hypot(event.clientX - midPress.x, event.clientY - midPress.y) > 6) {
      midPress.moved = true;
    }
    if (longPress !== null && event.pointerId === longPress.id && Math.hypot(event.clientX - longPress.x, event.clientY - longPress.y) > 8) {
      stopLongPress();
    }
  });

  life.listen(surface, "pointerup", (event) => {
    if (midPress !== null && event.button === 1) {
      const m = midPress;
      midPress = null;
      if (!m.moved) {
        if (ctx.camera.tx !== m.cam.tx || ctx.camera.ty !== m.cam.ty) ctx.setCamera(m.cam);
        ctx.showRadial(m.x, m.y, null);
      }
    }
    if (longPress !== null && event.pointerId === longPress.id) {
      stopLongPress();
    }
  });
  life.listen(surface, "pointercancel", () => {
    midPress = null;
    stopLongPress();
  });

  /// La curva della pressione di adesso, rifatta quando la si cambia.
  let penCurve: { readonly of: PenCurve; readonly apply: (pressure: number) => number } | null = null;
  /// La pressione della penna sulla curva di chi disegna, se il livello la
  /// offre: senza, la pressione com'è.
  const penPressure = (pressure: number): number => {
    if (isDefaultCurve(ctx.grid.pen) || !has("gestures")) return pressure;
    if (penCurve?.of !== ctx.grid.pen) penCurve = { of: ctx.grid.pen, apply: pressureCurve(ctx.grid.pen) };
    return penCurve.apply(pressure);
  };

  // I gestori della pipeline, che riceve anche il cursore del foglio.
  const handlers: InkInputOptions = {
    toScene: (clientX, clientY) => {
      const [x, y] = sceneAt(clientX, clientY);
      return { x, y };
    },
    turn: () => ctx.camera.angle,
    pressure: penPressure,
    // Lo stabilizzatore che chi disegna ha scelto in «Penna e dita», se il
    // livello offre quella finestra; la corda si misura in pixel dello schermo.
    stabilizer: () => (has("gestures") ? stabilizerOf(ctx.grid.steady) : NO_STABILIZER),
    scale: () => ctx.camera.scale,
    onStart(start) {
      // Un gesto lungo che la pipeline divide al limite dei campioni
      // continua nel tratto nuovo; il tratto a penna si scrive a pezzi,
      // tranne quello diventato forma, che è ormai un gesto solo.
      if (start.continued && ctx.current !== null && ctx.current.kind !== "refused" && (ctx.current.kind !== "ink" || ctx.current.held !== null)) {
        ctx.current.stroke = start.id;
        return;
      }
      ctx.current = begin(start);
    },
    onSamples(id, samples) {
      const g = ctx.current;
      if (g === null || g.stroke !== id || samples.length === 0) return;
      // Sul foglio delle annotazioni fuori dalla pagina non si scrive: un
      // gesto che comincia fuori non fa niente, nemmeno la Nota; uno che
      // esce si ferma al bordo.
      if (g.page !== null && unplaced(g) && !onPage(g.page, toPoint(samples[0]!))) {
        ctx.current = { stroke: g.stroke, pointer: g.pointer, page: null, kind: "refused" };
        return;
      }
      switch (g.kind) {
        case "ink":
          if (g.held !== null) {
            moveHeld(g, keptPoint(g, toPoint(samples[samples.length - 1]!)));
            break;
          }
          // Il contorno si rifà in `onSettled`, una volta per evento.
          for (const each of samples) {
            const sample = kept(g, ctx.ruled(each, g.ruler));
            g.scene.push(sample);
            g.local.push(toLocal(sample, g.to.inverse));
          }
          watchStill(g, samples);
          break;
        case "shape":
          // Il primo punto si aggancia subito, l'ultimo a ogni disegno:
          // Ctrl o ⌘ può cambiare a metà gesto.
          g.from ??= keptPoint(g, snapped(toPoint(samples[0]!)));
          g.end = keptPoint(g, toPoint(samples[samples.length - 1]!));
          drawShape(g);
          break;
        case "select":
          // La scelta si dipinge subito; i pannelli accanto la seguono dopo il fotogramma.
          if (g.from === null) ctx.panelsAfterPaint(() => selectStart(g, toPoint(samples[0]!)));
          g.end = toPoint(samples[samples.length - 1]!);
          selectUpdate(g);
          break;
        case "erase":
          for (const sample of samples) eraseAlong(g, toPoint(sample));
          showErased(g);
          break;
        case "ruler":
          ctx.rulerUpdate(g, toPoint(samples[samples.length - 1]!));
          break;
        case "note":
        case "text":
          g.at ??= toPoint(samples[0]!);
          break;
        case "motore":
          ctx.motoreSamples(g, samples);
          break;
        case "pathErase":
          for (const sample of samples) g.path.push(toPoint(sample));
          ctx.showShape(segnoDelTratto(g.path), IDENTITY);
          break;
        case "brush":
          for (const sample of samples) g.path.push(toPoint(sample));
          ctx.showShape(segnoDelColpo(g.path, g.color), IDENTITY);
          break;
        case "refused":
          break;
      }
    },
    onPredicted(id, samples) {
      const g = ctx.current;
      if (g === null || g.stroke !== id || g.kind !== "ink" || g.held !== null) return;
      g.predicted = samples.map((sample) => toLocal(kept(g, sample), g.to.inverse));
    },
    onSettled(id) {
      // Campioni e predizione dello stesso evento: il contorno e il foglio si
      // rifanno una volta sola.
      const g = ctx.current;
      if (g !== null && g.stroke === id && g.kind === "ink" && g.held === null) drawInk(g);
    },
    onEnd(stroke) {
      // Il sistema manda un clic destro dietro al tasto laterale: il menu
      // non si apre sopra il lazo o la gomma appena finiti.
      if (stroke.role === "barrel") ctx.radialLift = stroke.timeStamp + (stroke.samples[stroke.samples.length - 1]?.t ?? 0);
      const g = ctx.current;
      if (g === null || g.stroke !== stroke.id) return;
      if (stroke.split && (g.kind !== "ink" || g.held !== null)) return;
      switch (g.kind) {
        case "ink":
          ctx.current = null;
          clearTimeout(ctx.holdTimer);
          if (g.held !== null) {
            // La forma è già a schermo al posto del tratto: la scena la
            // disegna nello stesso gestore.
            finishHeld(g);
            showShape(null, g.to.matrix);
            return;
          }
          // Prima il tratto nella scena, poi via quello in corso: nello
          // stesso gestore, quindi a schermo non c'è un fotogramma senza
          // nessuno dei due.
          finishInk(g, stroke);
          clearInk();
          overlay.flush();
          return;
        case "shape": {
          ctx.current = null;
          finishShape(g);
          showShape(null, g.to.matrix);
          return;
        }
        case "select":
          ctx.flushPanels();
          selectEnd(g, stroke.timeStamp);
          return;
        case "erase":
          ctx.current = null;
          finishErase(g);
          return;
        case "ruler":
          ctx.rulerEnd(g);
          return;
        case "note":
          ctx.current = null;
          noteAt(g.at, g.pointer);
          return;
        case "text":
          ctx.current = null;
          ctx.textAt(g.at, g.pointer);
          return;
        case "motore":
          ctx.current = null;
          ctx.motoreEnd(g);
          return;
        case "pathErase":
          ctx.current = null;
          ctx.showShape(null, IDENTITY);
          ctx.gommaPuntiEnd(g.path);
          return;
        case "brush":
          ctx.current = null;
          ctx.showShape(null, IDENTITY);
          ctx.pennelloEnd(g.path, g.color);
          return;
        case "refused":
          ctx.current = null;
          return;
      }
    },
    onCancel(id) {
      const g = ctx.current;
      if (g === null || g.stroke !== id) return;
      ctx.current = null;
      if (g.kind === "ink") clearTimeout(ctx.holdTimer);
      if ((g.kind === "select" && g.mode === "marquee")) select(g.base);
      if (g.kind === "select") showGrip(null);
      // E il righello.
      if (g.kind === "ruler") ctx.rulerCancel(g);
      // E il gesto sul motore, che rimette la selezione di prima.
      if (g.kind === "motore") ctx.motoreCancel(g);
      clearPreviews();
    },
    ...(options.touch === undefined ? {} : { touch: options.touch }),
  };
  ctx.handlers = handlers;
  const pen = attachInkInput(surface, handlers, life);
  ctx.pen = pen;
}
