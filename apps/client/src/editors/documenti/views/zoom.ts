// Lo zoom della carta (piano dell'editor Word, T28), da `dxZoomSet`,
// `dxZoomTo`, `dxZoomMode` e `dxZoomBox` del prototipo
// (`PLAN-ui/src/docx-view.js`). Lo zoom è del riquadro e sta in memoria: non
// è `appearance.zoom`, che è lo zoom dell'interfaccia, e non si scrive su
// disco. Due riquadri sullo stesso documento hanno ognuno il suo.
//
// - Nei modi impaginati (Pagina, Lettura) lo zoom è la scala della carta, fra
//   `DX_Z.min` e `DX_Z.max`, con i tre adattamenti di `fit.ts`; in Scrittura è
//   lo zoom del testo (`DX_ZS`), e la carta non va oltre il riquadro.
// - `ctx.state.zoom` è la scala che la superficie dà alla carta;
//   `ctx.state.zoomShown` è il numero che si legge, qui e sul pulsante del
//   vassoio (`bar/`), che chiede il riquadro con `zoom:open`.
// - Ctrl (⌘) + rotella ingrandisce dal punto in cui si è, Ctrl+0 torna al
//   100%; i gradini e gli adattamenti corrono con la molla `snap`.
// - Nel riquadro dello zoom, in Pagina e Lettura, l'interruttore «Carta
//   adattata» chiede l'aspetto alla shell (`requestLook`): ciò che si vede lo
//   dice poi `ctx.state.look`, e la carta torna con una dissolvenza.
// - Adatta larghezza e Pagina intera vanno anche alla shell
//   (`ctx.offer.paperFit`), solo in Pagina.

import { composingKey } from "../../../kit/ime";
import { officeZoom, type OfficeZoomBoxHandle, type OfficeZoomFitChoice } from "../../../kit/office-bar";
import { animate, springValue } from "../../../moto";
import { openLifetime } from "../../../ui/lifetime";
import type { PaperFit } from "../../core/registry";
import type { Disposer, DxPartContext } from "../context";
import { DX_Z, DX_ZS, clamp, fitBox, fitPage, fitZoom, writingZoom, type FitBox, type ZoomMode } from "./fit";
import { pagedMode } from "./modes";
import { lookOf } from "./night";
import { docViewsText } from "./strings";

/** Quanto ingrandisce un tacca della rotella: `exp(-deltaY · k)`, come nel prototipo. */
export const WHEEL_RATE = 0.0016;

/** Lo zoom di un riquadro: la carta, il testo di Scrittura e l'adattamento scelto. */
export interface ZoomMemory {
  z: number;
  zs: number;
  zm: ZoomMode;
}

const isZoomReset = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && (event.key === "0" || event.code === "Digit0");

export function mountZoom(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  const scroller = ctx.pane.scroller;
  const memory: ZoomMemory = { z: 1, zs: 1, zm: "auto" };
  let box: OfficeZoomBoxHandle | null = null;
  // La scala che si scrive qui torna come cambio delle misure della carta: non
  // è un riquadro nuovo, e riadattarla fermerebbe la molla a metà.
  let publishing = false;
  const fitListeners = new Set<() => void>();

  const paged = (): boolean => pagedMode(ctx.state.get().mode);
  const frame = (): FitBox => fitBox(scroller, ctx.state.get().dock, ctx.compact);
  const page = () => {
    const view = ctx.pane.view();
    return fitPage(view.widths, view.heights);
  };
  /** Lo zoom che il riquadro dice: la carta, o il testo in Scrittura. */
  const shown = (): number => (paged() ? memory.z : memory.zs);
  const scale = (): number => (paged() ? memory.z : writingZoom(frame(), page(), memory.zs));

  const say = (): void => {
    if (box?.element.isConnected) box.sync();
    for (const listener of [...fitListeners]) listener();
  };

  /**
   * Scrive la scala, tenendo fermo il punto a metà del riquadro; con `top`,
   * la cima se il riquadro è in cima.
   */
  const publish = (top = false): void => {
    const next = scale();
    if (next !== ctx.state.get().zoom) {
      const stay = top && scroller.scrollTop <= 0;
      const mid = scroller.scrollHeight ? (scroller.scrollTop + scroller.clientHeight / 2) / scroller.scrollHeight : 0;
      publishing = true;
      try {
        ctx.state.set({ zoom: next, zoomShown: shown() });
      } finally {
        publishing = false;
      }
      scroller.scrollTop = stay ? 0 : mid * scroller.scrollHeight - scroller.clientHeight / 2;
    } else ctx.state.set({ zoomShown: shown() });
    say();
  };

  const set = (z: number, mode: ZoomMode): void => {
    if (paged()) {
      memory.z = clamp(z, DX_Z.min, DX_Z.max);
      memory.zm = mode;
    } else memory.zs = clamp(z, DX_ZS.min, DX_ZS.max);
    publish();
  };

  // La molla segue lo zoom che il riquadro dice; l'adattamento chiesto si
  // scrive a ogni passo, così il riquadro lo segna subito.
  let target: ZoomMode = "free";
  const spring = springValue({ spring: "snap", initial: shown(), onUpdate: (value) => set(value, target), lifetime: life });
  const zoomTo = (z: number, mode: ZoomMode): void => {
    target = mode;
    spring.jump(shown());
    spring.set(z);
  };
  /** Subito, senza molla: la rotella e il cursore del riquadro. */
  const zoomNow = (z: number): void => {
    spring.stop();
    target = "free";
    set(z, "free");
    spring.jump(shown());
  };
  const zoomFit = (mode: ZoomMode): void => {
    zoomTo(mode === "free" ? 1 : fitZoom(frame(), page(), mode), mode);
  };

  /**
   * L'adattamento scelto segue il riquadro, le pagine e l'astuccio. Non l'ha
   * chiesto nessuno: un documento che si apre, o che è in cima, resta in cima.
   */
  const refit = (): void => {
    if (publishing) return;
    if (paged() && memory.zm !== "free") memory.z = fitZoom(frame(), page(), memory.zm);
    publish(true);
  };

  life.add(ctx.state.subscribe((state, previous) => {
    if (state.mode !== previous.mode) {
      target = memory.zm;
      spring.jump(shown());
      refit();
    } else if (state.dock !== previous.dock) refit();
    if (state.look !== previous.look) say();
  }));
  life.add(ctx.pane.subscribe(refit));
  if (typeof ResizeObserver === "function") {
    const watch = new ResizeObserver(() => refit());
    watch.observe(scroller);
    life.add(() => watch.disconnect());
  }

  life.listen(
    scroller,
    "wheel",
    (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomNow(shown() * Math.exp(-event.deltaY * WHEEL_RATE));
    },
    { passive: false },
  );
  life.listen(ctx.layers.chrome, "keydown", (event: KeyboardEvent) => {
    if (event.defaultPrevented || composingKey(event) || !isZoomReset(event)) return;
    event.preventDefault();
    zoomTo(1, "free");
  });

  // Il riquadro dello zoom, sotto il pulsante che lo chiede.
  const fits = (): readonly OfficeZoomFitChoice[] => [
    { mode: "auto", icon: "fit-auto", label: docViewsText("fitAuto") },
    { mode: "width", icon: "fit-width", label: docViewsText("fitWidth") },
    { mode: "page", icon: "fit-page", label: docViewsText("fitPage") },
  ];
  const adaptedOn = (): boolean => {
    const { look, mode } = ctx.state.get();
    return lookOf(look, mode) !== "file";
  };
  const buildExtra = (host: HTMLElement): void => {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "tog";
    toggle.setAttribute("role", "switch");
    toggle.dataset.adapt = "";
    toggle.dataset.tip = docViewsText("adaptedTip");
    toggle.append(docViewsText("adapted"), document.createElement("i"));
    life.listen(toggle, "click", () => {
      ctx.shell.requestLook(adaptedOn() ? "file" : "adattato");
      const papers = ctx.layers.stage.querySelector(".dx-papers");
      if (papers) animate(papers, { from: { opacity: 0.4 }, duration: 200, whenReduced: "none" });
    });
    host.append(toggle);
  };
  const syncExtra = (host: HTMLElement): void => {
    host.querySelector("[data-adapt]")?.setAttribute("aria-checked", String(adaptedOn()));
  };
  life.add(
    ctx.bus.on("zoom:open", ({ anchor }) => {
      const p = paged();
      box = officeZoom(anchor, {
        min: p ? DX_Z.min : DX_ZS.min,
        max: p ? DX_Z.max : DX_ZS.max,
        ticks: p ? DX_Z.ticks : DX_ZS.ticks,
        ...(p ? { fits: fits(), buildExtra, syncExtra } : {}),
        get: () => ({ z: shown(), mode: memory.zm }),
        onZoom: (z, live) => (live ? zoomNow(z) : zoomTo(z, "free")),
        onMode: (mode) => zoomFit(mode === "width" || mode === "page" || mode === "auto" ? mode : "free"),
        lifetime: life,
      });
    }),
  );

  // Adatta larghezza e Pagina intera per la shell, solo in Pagina.
  life.add(
    ctx.offer.paperFit({
      offers: (): readonly PaperFit[] => (ctx.state.get().mode === "pagina" ? ["width", "page"] : []),
      current: (): PaperFit | null => (memory.zm === "width" || memory.zm === "page" ? memory.zm : null),
      set: (fit) => zoomFit(fit ?? "free"),
      subscribe(listener) {
        fitListeners.add(listener);
        return () => fitListeners.delete(listener);
      },
    }),
  );

  refit();
  return () => life.close();
}
