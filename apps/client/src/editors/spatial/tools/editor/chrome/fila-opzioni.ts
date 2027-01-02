// La fila delle opzioni dello strumento nella cornice (`svzOptsPaint` di `svg-v27.js` 537–620,
// Piano 8 T11 + T23): nome dello strumento, 4 colori + «Altri colori», pulsante spessore con
// scheda versione A, `.segm` «Riempimento» Vuoto/Tinta/Pieno per le cinque forme (T23),
// levigatura per penna/evidenziatore e passi Raggio/Lati/Punte.
//
// - **Che cosa c'è.** Con uno strumento di Fub i comandi del prototipo; con la Penna
//   anche la penna di oggi (galleria, Mano, uscita, opacità), con la Gomma come
//   cancella: funzioni dell'app che il prototipo non ha, prese da `pen-options.ts`
//   (`ctx.penOptionGroups`). Con uno strumento del motore il suo nome, la sua fila
//   (`fila-motore.ts` la consegna con `mettiMotore`) e, per le cinque forme, il
//   riempimento.
// - **Dove sta** (`svzOptsPlace`): sopra la barra del foglio (`.pdk.svk`) quando sta in
//   basso, a 16 + la sua altezza + 8 px dal fondo; con la barra di lato a 14 px dal
//   fondo; senza barra (la colonna degli strumenti) in alto, `data-at="top"`. Troppo
//   larga per la tavola meno 24 px, prende `data-fold`: via i nomi, restano i comandi.
// - **La tastiera.** È una barra (`role="toolbar"`): un punto di Tab, le frecce la
//   percorrono (`kit/toolbar-keys.ts`).

import { createSegm, type SegmHandle } from "../../../../../kit/segm";
import { rovingToolbar } from "../../../../../kit/toolbar-keys";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { MAX_PEN_SIZE, MIN_PEN_SIZE } from "../../../../../ink/pens";
import { currentShapes, currentWidths, saveShapes, saveWidths, SHAPE_LIMITS } from "../../../preferences";
import { inviaOpzioneFormaSemplice } from "../../../motore/strumenti-semplice";
import { formaConRiempimento } from "../../../motore/stile-forme";
import { t } from "../../../strings";
import { PALETTE } from "../../palette";
import type { ToolId } from "../../registry";
import { formatWidthNumber, pxToUnit } from "../spessore";
import type { EditorContext } from "../context";
import type { Riempimento } from "../types";
import { nomeVoce } from "./barra-fluttuante";
import { openWidthCard, type WidthCardHandle } from "./scheda-spessore";

export type SmoothingLevel = "poca" | "media" | "molta";

export function smoothingFromAmount(amount: number | undefined): SmoothingLevel | null {
  if (!amount || amount <= 0) return "poca";
  if (Math.abs(amount - 0.3) < 0.05) return "media";
  if (Math.abs(amount - 0.6) < 0.05) return "molta";
  return null;
}

export function amountForSmoothing(level: SmoothingLevel): number {
  if (level === "media") return 0.3;
  if (level === "molta") return 0.6;
  return 0;
}

export function radiusStep(current: number): number {
  return current >= 40 ? 10 : current >= 10 ? 4 : 1;
}

export function optsVisibleForTool(tool: ToolId, editable: boolean, compact: boolean): boolean {
  if (!editable || compact) return false;
  return (
    tool === "pen" ||
    tool === "highlighter" ||
    tool === "rect" ||
    tool === "roundedRect" ||
    tool === "ellipse" ||
    tool === "polygon" ||
    tool === "star" ||
    tool === "line" ||
    tool === "arrow" ||
    tool === "eyedropper"
  );
}

export interface ToolOptionsRowHandle {
  readonly element: HTMLElement;
  sync(): void;
  /// I pezzi della fila dello strumento del motore scelto (`fila-motore.ts`), o `null`
  /// quando non ne ha: la fila li mostra dopo il nome dello strumento.
  mettiMotore(pezzi: readonly HTMLElement[] | null): void;
  /// Rimette la fila al suo posto (la barra del foglio è cambiata, o la tavola).
  place(): void;
  closePopups(): void;
  destroy(): void;
}

export interface ToolOptionsRowDeps {
  readonly host: HTMLElement;
  readonly ctx: EditorContext;
  readonly onOpenColor?: (anchor: HTMLElement) => void;
  readonly lifetime: Lifetime;
}

export function createToolOptionsRow(deps: ToolOptionsRowDeps): ToolOptionsRowHandle {
  const { host, ctx, lifetime } = deps;
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.className = "draw-opzioni";
  el.setAttribute("role", "toolbar");
  el.setAttribute("aria-label", t("draw.cornice.opts.label"));
  el.hidden = true;
  host.append(el);

  let rowLife: Lifetime | null = null;
  let widthCard: WidthCardHandle | null = null;
  let fillSegm: SegmHandle | null = null;
  let renderedSignature = "";
  let pezziMotore: readonly HTMLElement[] | null = null;
  /// Cambia a ogni consegna della fila del motore: la firma la vede.
  let giroMotore = 0;
  let chiusa = false;

  const roving = rovingToolbar(
    el,
    { controls: () => [...el.querySelectorAll<HTMLElement>("button, input, select")] },
    lifetime,
  );

  const closePopups = () => {
    widthCard?.close();
    widthCard = null;
  };

  const fourColors = (currentColor: string): readonly string[] => {
    const base = PALETTE.slice(0, 4).map((s) => s.color);
    const norm = currentColor.toLowerCase();
    if (base.some((c) => c.toLowerCase() === norm)) return base;
    return [base[0]!, base[1]!, base[2]!, currentColor];
  };

  const makeSep = (): HTMLElement => {
    const sep = doc.createElement("i");
    sep.className = "draw-opzioni-sep";
    sep.setAttribute("aria-hidden", "true");
    return sep;
  };

  const makeShapeStepper = (
    kind: "radius" | "sides" | "points",
    label: string,
    life: Lifetime,
  ): HTMLElement => {
    const [min, max] = SHAPE_LIMITS[kind];
    const wrap = doc.createElement("span");
    wrap.className = "draw-opzioni-step";
    const lbl = doc.createElement("span");
    lbl.className = "draw-opzioni-lbl";
    lbl.textContent = label;

    const minus = doc.createElement("button");
    minus.type = "button";
    minus.className = "draw-opzioni-step-b";
    minus.textContent = "−";
    minus.setAttribute("aria-label", `${label} −`);

    const val = doc.createElement("span");
    val.className = "draw-opzioni-step-v";

    const plus = doc.createElement("button");
    plus.type = "button";
    plus.className = "draw-opzioni-step-b";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `${label} +`);

    const paintVal = () => {
      const cur = currentShapes()[kind];
      val.textContent = String(cur);
      minus.disabled = cur <= min;
      plus.disabled = cur >= max;
    };

    const bump = (dir: -1 | 1) => {
      const cur = currentShapes()[kind];
      const delta = kind === "radius" ? radiusStep(cur) * dir : dir;
      const next = Math.max(min, Math.min(max, cur + delta));
      const saved = saveShapes({ [kind]: next });
      inviaOpzioneFormaSemplice(ctx.opzioneMotore, ctx.tool, saved);
      paintVal();
      // Il passo cambia la firma: la si tiene, così il prossimo `sync` non rifà la
      // fila e il fuoco resta sul pulsante.
      renderedSignature = currentSignature(false);
    };

    life.listen(minus, "click", () => bump(-1));
    life.listen(plus, "click", () => bump(1));
    paintVal();
    wrap.append(lbl, minus, val, plus);
    return wrap;
  };

  const motoreForma = (): boolean =>
    typeof ctx.motoreTool === "string" && formaConRiempimento({ engine: { id: ctx.motoreTool } });

  const currentSignature = (motore: boolean): string => {
    if (motore) {
      return `motore|${ctx.motoreTool}|${ctx.workspace}|${ctx.shapeFill}|${giroMotore}`;
    }
    const st = ctx.style();
    const u = currentWidths().unit[ctx.workspace];
    const sh = currentShapes();
    return `${ctx.tool}|${ctx.workspace}|${st.color}|${st.width}|${ctx.shapeFill}|${u}|${ctx.grid.steady?.amount ?? 0}|${sh.radius}|${sh.sides}|${sh.points}`;
  };

  const makeFillSegm = (life: Lifetime): SegmHandle =>
    createSegm({
      label: t("draw.cornice.fill"),
      choices: [
        { value: "vuoto", label: t("draw.cornice.fill.vuoto") },
        { value: "tinta", label: t("draw.cornice.fill.tinta") },
        { value: "pieno", label: t("draw.cornice.fill.pieno") },
      ],
      value: ctx.shapeFill,
      lifetime: life,
      onChange: (val) => {
        ctx.shapeFill = val as Riempimento;
        renderedSignature = currentSignature(motoreForma());
      },
    });

  /// Il nome di uno strumento del motore: quello della barra o della colonna, poi quello dell'indice.
  const nomeMotore = (id: string): string => nomeVoce(id, ctx.completo?.()?.strumentoMotore(id)?.nome ?? id);

  const nomeEl = (testo: string): HTMLElement => {
    const nameEl = doc.createElement("span");
    nameEl.className = "draw-opzioni-nome";
    nameEl.textContent = testo;
    return nameEl;
  };

  const mostra = (frag: DocumentFragment): void => {
    el.replaceChildren(frag);
    roving.refresh();
    place();
  };

  // Uno solo, come il pulsante dello spessore: è l'ancora della scheda dei
  // colori, che resta aperta mentre il colore cambia e la fila si rifà.
  const moreBtn = doc.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "draw-opzioni-more";
  moreBtn.textContent = "+";
  lifetime.listen(moreBtn, "click", () => {
    if (deps.onOpenColor) deps.onOpenColor(moreBtn);
    else ctx.colorWell.element.querySelector<HTMLButtonElement>("button")?.click();
  });

  // Uno solo per tutta la vita della fila: è l'ancora della scheda, che resta
  // aperta mentre la misura cambia e la fila si rifà.
  const widthBtn = doc.createElement("button");
  widthBtn.type = "button";
  widthBtn.className = "draw-opzioni-wbtn";
  lifetime.listen(widthBtn, "click", () => {
    if (widthCard !== null) {
      closePopups();
      return;
    }
    const curW = currentWidths();
    widthCard = openWidthCard({
      anchor: widthBtn,
      widthPx: ctx.style().width,
      unit: curW.unit[ctx.workspace],
      zoom: ctx.camera.scale,
      color: ctx.style().color,
      mine: curW.mine,
      bounds: { minPx: MIN_PEN_SIZE, maxPx: MAX_PEN_SIZE },
      onWidthChange: (nextPx) => {
        ctx.setWidth(nextPx);
        ctx.syncPenOptions();
        sync();
      },
      onUnitChange: (nextUnit) => {
        saveWidths({ unit: { ...currentWidths().unit, [ctx.workspace]: nextUnit } });
        sync();
      },
      onMineChange: (nextMine) => {
        saveWidths({ mine: nextMine });
      },
      // Chiusa da sé (Esc, un clic fuori): il clic dopo la riapre.
      onClose: () => {
        widthCard = null;
      },
      lifetime,
    });
  });

  const sync = () => {
    if (chiusa) return;
    const editable = ctx.editable() && !ctx.compact;
    // Con uno strumento del motore: il suo nome, la sua fila e, per le cinque forme, il
    // riempimento (T23). Senza niente da mostrare (lo strumento non ha opzioni, la
    // famiglia non è pronta) la fila non c'è: niente controlli finti.
    const motore = editable && ctx.motoreTool !== null && ctx.motoreTool !== undefined;
    const conRiempimento = motore && motoreForma();
    const gruppi = ctx.penOptionGroups;
    const gomma = editable && !motore && ctx.tool === "eraser" && gruppi !== null;
    const show = motore
      ? conRiempimento || (pezziMotore !== null && pezziMotore.length > 0)
      : gomma || (!ctx.motoreTool && optsVisibleForTool(ctx.tool, ctx.editable(), !!ctx.compact));
    el.hidden = !show;
    if (!show) {
      closePopups();
      rowLife?.close();
      rowLife = null;
      fillSegm = null;
      renderedSignature = "";
      // Nascosta resta vuota: i gruppi della Penna e della Gomma non restano qui
      // fuori posto, e la prossima volta la fila si rifà da capo.
      el.replaceChildren();
      return;
    }

    if (motore) {
      closePopups();
      const sig = currentSignature(true);
      if (sig === renderedSignature) {
        place();
        return;
      }
      renderedSignature = sig;
      rowLife?.close();
      rowLife = openLifetime();
      fillSegm = null;
      const frag = doc.createDocumentFragment();
      frag.append(nomeEl(nomeMotore(ctx.motoreTool!)));
      for (const pezzo of pezziMotore ?? []) frag.append(makeSep(), pezzo);
      if (conRiempimento) {
        fillSegm = makeFillSegm(rowLife);
        frag.append(makeSep(), fillSegm.element);
      }
      mostra(frag);
      return;
    }

    if (gomma) {
      closePopups();
      const sig = `gomma|${ctx.workspace}`;
      if (sig === renderedSignature) {
        place();
        return;
      }
      renderedSignature = sig;
      rowLife?.close();
      rowLife = openLifetime();
      fillSegm = null;
      const frag = doc.createDocumentFragment();
      frag.append(nomeEl(t(ctx.toolLabel(ctx.tool))), makeSep(), gruppi.eraser);
      mostra(frag);
      return;
    }

    const style = ctx.style();
    const widths = currentWidths();
    const unit = widths.unit[ctx.workspace];
    const sig = currentSignature(false);
    if (sig === renderedSignature) {
      widthCard?.syncZoom(ctx.camera.scale);
      place();
      return;
    }
    renderedSignature = sig;
    rowLife?.close();
    rowLife = openLifetime();
    fillSegm = null;

    const frag = doc.createDocumentFragment();

    // Nome strumento
    frag.append(nomeEl(t(ctx.toolLabel(ctx.tool))));

    if (ctx.tool === "eyedropper") {
      frag.append(makeSep());
      const hint = doc.createElement("span");
      hint.className = "draw-opzioni-lbl";
      hint.textContent = t("draw.cornice.opts.eyedropper_hint");
      frag.append(hint);
      mostra(frag);
      return;
    }

    frag.append(makeSep());

    // 4 colori + Altri colori
    const colors = fourColors(style.color);
    for (const color of colors) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "draw-opzioni-col";
      btn.style.setProperty("--c", color);
      btn.setAttribute("aria-label", color);
      btn.setAttribute("aria-pressed", String(color.toLowerCase() === style.color.toLowerCase()));
      rowLife.listen(btn, "click", () => {
        ctx.setColor(color);
        sync();
      });
      frag.append(btn);
    }

    moreBtn.setAttribute("aria-label", t("draw.cornice.opts.more_colors"));
    frag.append(moreBtn, makeSep());

    // Pulsante spessore → apre la scheda versione A
    widthBtn.setAttribute("aria-label", `${t("draw.cornice.opts.width")}: ${formatWidthNumber(pxToUnit(style.width, unit))} ${unit}`);
    const dotWrap = doc.createElement("span");
    dotWrap.className = "draw-opzioni-wdot";
    const dotPx = Math.max(2, Math.min(20, style.width * ctx.camera.scale));
    dotWrap.style.setProperty("--d", `${Math.round(dotPx * 10) / 10}px`);
    dotWrap.style.setProperty("--c", style.color);

    const valSpan = doc.createElement("span");
    valSpan.className = "draw-opzioni-wval";
    valSpan.append(doc.createTextNode(formatWidthNumber(pxToUnit(style.width, unit))));
    const unitSmall = doc.createElement("small");
    unitSmall.textContent = unit;
    valSpan.append(unitSmall);
    widthBtn.replaceChildren(dotWrap, valSpan);
    frag.append(widthBtn);

    // T23: Riempimento Vuoto / Tinta / Pieno per le cinque forme
    if (formaConRiempimento(ctx.tool)) {
      frag.append(makeSep());
      fillSegm = makeFillSegm(rowLife);
      frag.append(fillSegm.element);
    }

    // T11: Levigatura per Penna ed Evidenziatore
    if (ctx.tool === "pen" || ctx.tool === "highlighter") {
      frag.append(makeSep());
      const lbl = doc.createElement("span");
      lbl.className = "draw-opzioni-lbl";
      lbl.textContent = t("draw.cornice.opts.smoothing");
      const currentLevel = smoothingFromAmount(ctx.grid.steady?.amount);
      const smSegm = createSegm({
        label: t("draw.cornice.opts.smoothing"),
        choices: [
          { value: "poca", label: t("draw.cornice.opts.smoothing.poca") },
          { value: "media", label: t("draw.cornice.opts.smoothing.media") },
          { value: "molta", label: t("draw.cornice.opts.smoothing.molta") },
        ],
        value: currentLevel ?? "",
        lifetime: rowLife,
        onChange: (val) => {
          const amount = amountForSmoothing(val as SmoothingLevel);
          const prev = ctx.grid.steady ?? { amount: 0, string: false };
          ctx.changeGrid({ ...ctx.grid, steady: { ...prev, amount } });
        },
      });
      frag.append(lbl, smSegm.element);
    }

    // T11 + T4: Raggio / Lati / Punte
    if (ctx.tool === "roundedRect") {
      frag.append(makeSep(), makeShapeStepper("radius", t("draw.cornice.opts.radius"), rowLife));
    } else if (ctx.tool === "polygon") {
      frag.append(makeSep(), makeShapeStepper("sides", t("draw.cornice.opts.sides"), rowLife));
    } else if (ctx.tool === "star") {
      frag.append(makeSep(), makeShapeStepper("points", t("draw.cornice.opts.points"), rowLife));
    }

    // La penna di oggi (galleria, Mano, uscita, opacità) con la Penna e l'Evidenziatore
    // nel Completo: `pen-options.ts` ne decide i pulsanti, la fila la porta.
    if (gruppi !== null && (ctx.tool === "pen" || ctx.tool === "highlighter") && ctx.workspace !== "simple") {
      frag.append(makeSep(), gruppi.pen);
    }

    mostra(frag);
  };

  /// La barra del foglio (`chrome/barra-fluttuante.ts`), se c'è.
  const barra = (): HTMLElement | null => host.querySelector<HTMLElement>(":scope > .pdk.svk");

  function place(): void {
    if (el.hidden) return;
    const dock = barra();
    if (dock === null) {
      el.dataset.at = "top";
      el.style.removeProperty("bottom");
    } else {
      delete el.dataset.at;
      const sotto = !dock.hidden && (dock.dataset.side ?? "basso") === "basso";
      el.style.setProperty("bottom", `${sotto ? 16 + dock.offsetHeight + 8 : 14}px`);
    }
    el.removeAttribute("data-fold");
    const stageWidth = host.clientWidth;
    el.toggleAttribute("data-fold", stageWidth > 0 && el.scrollWidth > stageWidth - 24);
  }

  // Si rimette al suo posto, al più una volta per fotogramma, quando cambiano la
  // tavola, la fila o la barra del foglio (la sua misura, il lato, se si vede).
  let fotogramma = 0;
  const presto = (): void => {
    if (fotogramma !== 0 || chiusa) return;
    const view = doc.defaultView;
    if (view === null) return;
    fotogramma = view.requestAnimationFrame(() => {
      fotogramma = 0;
      if (!chiusa) place();
    });
  };
  let osservata: HTMLElement | null = null;
  // Senza osservatori (un DOM di prova) la fila si rimette solo con `sync`; `chiudi` li stacca.
  let misure: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") misure = new ResizeObserver(presto);
  let attributi: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined") attributi = new MutationObserver(presto);
  const segui = (): void => {
    const dock = barra();
    if (dock === osservata) return;
    if (osservata !== null) misure?.unobserve(osservata);
    osservata = dock;
    attributi?.disconnect();
    attributi?.observe(host, { childList: true });
    if (dock !== null) {
      misure?.observe(dock);
      attributi?.observe(dock, { attributes: true, attributeFilter: ["hidden", "data-side"] });
    }
    presto();
  };
  let figli: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined") figli = new MutationObserver(segui);
  figli?.observe(host, { childList: true });
  misure?.observe(host);
  misure?.observe(el);
  segui();

  ctx.syncShapeFill = () => {
    if (fillSegm === null) return;
    fillSegm.set(ctx.shapeFill, false);
    renderedSignature = currentSignature(motoreForma());
  };

  const chiudi = (): void => {
    if (chiusa) return;
    chiusa = true;
    closePopups();
    rowLife?.close();
    misure?.disconnect();
    attributi?.disconnect();
    figli?.disconnect();
    if (fotogramma !== 0) doc.defaultView?.cancelAnimationFrame(fotogramma);
    el.remove();
  };
  lifetime.add(chiudi);

  return {
    element: el,
    sync,
    mettiMotore(pezzi) {
      if (chiusa) return;
      pezziMotore = pezzi;
      giroMotore += 1;
      sync();
    },
    place,
    closePopups,
    destroy: chiudi,
  };
}
