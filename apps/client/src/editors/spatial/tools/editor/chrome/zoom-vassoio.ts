// Il riquadro dello zoom del vassoio del disegno (Piano 8 T6), come `svvZoomPop` del
// prototipo (`svg-view.js` 292–316): «Adatta», «Inquadra la scelta» (spenta senza
// scelta), poi le misure fisse 25–400 %. Si apre dalla percentuale della barra in
// alto, sotto di lei e centrato su di lei; entra con la molla `snap`. Un clic su una
// riga fa la sua cosa e lo chiude; Esc lo chiude e rende il fuoco alla percentuale;
// un clic fuori lo chiude. Le classi (`.pdv-zp.svz`, `.pdv-zf.svz-r`, `.svz-p`) sono
// quelle del riquadro dello zoom dei PDF e delle lavagne: il tema le ha già.
//
// Lo zoom è della vista di Fub: cambia la camera, non il file, e non entra nella cronologia.

import { readBinding } from "../../../../../ui/commands";
import { floatingBarIcon } from "../../../../../kit/floating-bar/icons";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { animate } from "../../../../../moto";
import { t } from "../../../strings";
import type { EditorContext } from "../context";

/// Le misure fisse del prototipo (`SVV_PRESETS`, `svg-view.js` 19), in percento.
export const MISURE_ZOOM = [25, 50, 100, 200, 400] as const;

export type ContestoZoom = Pick<EditorContext, "camera" | "adattato" | "selection" | "zoomBy" | "fit" | "fitSelection" | "disposed">;

export interface ZoomVassoio {
  /// Lo apre sotto `bottone`, o lo chiude se è aperto. `daTastiera`: il fuoco va
  /// alla misura scelta (o alla prima riga), come nel prototipo.
  apri(bottone: HTMLElement, daTastiera: boolean): void;
  chiudi(): void;
  readonly aperto: boolean;
}

/// Il riquadro, appeso a `radice` (l'editor). `vita` lo chiude con l'editor.
export function creaZoomVassoio(ctx: ContestoZoom, radice: HTMLElement, vita: Lifetime): ZoomVassoio {
  let stato: { readonly el: HTMLElement; readonly bottone: HTMLElement; readonly vita: Lifetime } | null = null;

  const chiudi = (): void => {
    if (stato === null) return;
    const { el, bottone, vita: suaVita } = stato;
    stato = null;
    suaVita.close();
    el.remove();
    bottone.setAttribute("aria-expanded", "false");
  };
  vita.add(chiudi);

  const riga = (chiave: "fit" | "sel", figura: string, nome: string, tasto: string): HTMLButtonElement => {
    const b = radice.ownerDocument.createElement("button");
    b.type = "button";
    b.className = "pdv-zf svz-r";
    b.dataset.zm = chiave;
    b.innerHTML = floatingBarIcon(figura);
    // La figura è `.ico` come nel prototipo: prende il colore attenuato della riga.
    b.firstElementChild?.classList.add("ico");
    const scritta = radice.ownerDocument.createElement("span");
    scritta.textContent = nome;
    const kbd = radice.ownerDocument.createElement("kbd");
    kbd.textContent = readBinding(tasto);
    b.append(scritta, kbd);
    return b;
  };

  const apri = (bottone: HTMLElement, daTastiera: boolean): void => {
    if (stato !== null) {
      chiudi();
      return;
    }
    if (ctx.disposed) return;
    const doc = radice.ownerDocument;
    const suaVita = openLifetime();
    const el = doc.createElement("div");
    el.className = "pdv-zp svz draw-zoom-pop";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", t("draw.cornice.vassoio.zoom"));

    // «Adatta» è premuto finché la camera è quella di «Adatta»; allora nessuna misura lo è.
    const adatta = riga("fit", "fit", t("draw.cornice.vassoio.fit"), "Shift-1");
    adatta.setAttribute("aria-pressed", String(ctx.adattato));
    const inquadra = riga("sel", "target", t("draw.cornice.vassoio.frame"), "Shift-2");
    if (ctx.selection.length === 0) {
      inquadra.disabled = true;
      inquadra.setAttribute("aria-description", t("draw.selection.empty"));
    }
    const linea = doc.createElement("i");
    linea.className = "pdv-zh";
    const misure = doc.createElement("div");
    misure.className = "pdv-zr";
    misure.setAttribute("role", "group");
    misure.setAttribute("aria-label", t("draw.cornice.vassoio.sizes"));
    const adesso = Math.round(ctx.camera.scale * 100);
    for (const pct of MISURE_ZOOM) {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "pdv-zf svz-p";
      b.dataset.zto = String(pct);
      b.setAttribute("aria-pressed", String(!ctx.adattato && adesso === pct));
      b.textContent = `${pct}%`;
      misure.append(b);
    }
    el.append(adatta, inquadra, linea, misure);
    radice.append(el);
    stato = { el, bottone, vita: suaVita };

    // Sotto la percentuale, centrato su di lei, dentro l'editor con 8 px di margine.
    const a = bottone.getBoundingClientRect();
    const r = radice.getBoundingClientRect();
    const w = el.offsetWidth;
    const sinistra = Math.min(Math.max(a.left + a.width / 2 - r.left - w / 2, 8), Math.max(8, r.width - w - 8));
    el.style.left = `${Math.round(sinistra)}px`;
    el.style.top = `${Math.round(a.bottom - r.top + 6)}px`;
    bottone.setAttribute("aria-expanded", "true");
    animate(el, { from: { opacity: 0, y: -5, scale: 0.96 }, spring: "snap", whenReduced: "none", lifetime: suaVita });

    suaVita.listen(el, "click", (event: MouseEvent) => {
      const x = (event.target as Element | null)?.closest<HTMLButtonElement>("button");
      if (!x || x.disabled) return;
      if (x.dataset.zm === "fit") ctx.fit();
      else if (x.dataset.zm === "sel") ctx.fitSelection();
      else if (x.dataset.zto) ctx.zoomBy(Number(x.dataset.zto) / 100 / ctx.camera.scale);
      chiudi();
      if (event.detail === 0) bottone.focus({ preventScroll: true });
    });
    // I tasti dentro il riquadro sono suoi: non arrivano all'editor sotto, che con
    // una scelta la sposterebbe con le frecce.
    suaVita.listen(el, "keydown", (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key !== "Escape") return;
      event.preventDefault();
      chiudi();
      bottone.focus({ preventScroll: true });
    });
    suaVita.listen(
      doc,
      "pointerdown",
      (event: PointerEvent) => {
        const dove = event.target as Node | null;
        if (dove !== null && (el.contains(dove) || bottone.contains(dove))) return;
        chiudi();
      },
      { capture: true },
    );
    if (daTastiera) (el.querySelector<HTMLElement>('[aria-pressed="true"]') ?? el.querySelector<HTMLElement>("button:not(:disabled)"))?.focus({ preventScroll: true });
  };

  return {
    apri,
    chiudi,
    get aperto() {
      return stato !== null;
    },
  };
}
