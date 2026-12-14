// La scheda del colore della cornice (`svzColorPop` di `PLAN-ui/sorgenti/svg-v28.js`,
// Piano 8 T16): costruita estendendo `kit/color/picker.ts` dentro `openFloatingSheet`,
// con Tavolozza (Colore del testo + colori di sempre, Nessuno nel Completo),
// «In questo disegno» (fino a 12 colori con conteggi riempimenti/contorni + campioni + «+»),
// Recenti (fino a 8), «Colore a piacere» apribile con opacità 0–100% e contrasto,
// e nel Completo schede Riempimento/Contorno + Scambia + Pieno/Lineare/Radiale + piede.

import { createColorPicker, type ColorChoice } from "../../../../../kit/color/picker";
import { createSegm } from "../../../../../kit/segm";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { formaConRiempimento, strumentoConRiempimento } from "../../../motore/stile-forme";
import { t } from "../../../strings";
import { drawPickerText } from "../../color-text";
import { gesture } from "../../edit";
import { PALETTE, RECENT_COLORS, swatchOf } from "../../palette";
import { addSwatchOps, documentSwatches } from "../../swatches";
import { coloriUsatiNelDisegno } from "../colori-usati";
import type { EditorContext } from "../context";
import type { Riempimento } from "../types";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

let freeExpanded = false;

function formatUses(fills: number, strokes: number): string {
  const parts: string[] = [];
  if (fills > 0) {
    parts.push(
      fills === 1
        ? t("draw.cornice.color.fills_one")
        : t("draw.cornice.color.fills_many", { count: fills }),
    );
  }
  if (strokes > 0) {
    parts.push(
      strokes === 1
        ? t("draw.cornice.color.strokes_one")
        : t("draw.cornice.color.strokes_many", { count: strokes }),
    );
  }
  return parts.join(" · ");
}

/// Apre la scheda del colore della cornice ancorata a `anchor` (o al centro della tavola).
/// Esportata anche per «Altri colori…» del radiale (T18) e per la fila opzioni (T11).
export function apriColoreDelDisegno(
  ctx: EditorContext,
  anchor?: HTMLElement | null,
): FloatingSheetHandle {
  const life = openLifetime();
  ctx.life.add(() => life.close());
  const doc = ctx.root.ownerDocument;
  const full = ctx.workspace === "full";
  // Lo strumento del motore, se in mano, conta più di quello di Fub.
  const conRiempimento = (): boolean => strumentoConRiempimento(ctx.tool, ctx.motoreTool);
  let target: "fill" | "stroke" = full && conRiempimento() ? "fill" : "stroke";
  let paintKind: "solid" | "linear" | "radial" = "solid";

  const hostWrap = doc.createElement("div");
  hostWrap.className = "draw-colore-corpo";

  const effectiveColor = (): string => {
    if (!full) return ctx.style().color;
    if (target === "fill") return ctx.shapeFill === "vuoto" ? "none" : (ctx.fillColor ?? ctx.style().color);
    return ctx.strokeNone ? "none" : ctx.style().color;
  };

  const applyColor = (next: string) => {
    if (!full) {
      if (next === "none") return;
      ctx.setColor(next);
      return;
    }
    if (target === "fill") {
      if (next === "none") {
        ctx.shapeFill = "vuoto";
      } else {
        ctx.fillColor = next;
        if (ctx.shapeFill === "vuoto") ctx.shapeFill = "pieno";
      }
      ctx.syncShapeFill?.();
    } else {
      if (next === "none") {
        ctx.strokeNone = true;
      } else {
        ctx.strokeNone = false;
        ctx.setColor(next);
      }
    }
    ctx.syncPenOptions();
  };

  let innerLife: Lifetime | null = null;
  const rebuild = () => {
    innerLife?.close();
    innerLife = openLifetime();
    life.add(() => innerLife?.close());
    hostWrap.replaceChildren();

    const model = ctx.engine.model;
    const savedSwatches = model ? documentSwatches(model) : [];
    const usedList = model ? coloriUsatiNelDisegno(model, 12) : [];

    // 1. Tavolozza: «Colore del testo» (`currentColor`) + 8 colori di sempre
    const recommended: ColorChoice[] = [
      { color: "currentColor", name: t("draw.cornice.color.text_color") },
      ...PALETTE.map((s) => ({ color: s.color, name: t(s.label) })),
    ];

    // 2. «In questo disegno»: fino a 12 colori usati + campioni salvati
    const docChoices: ColorChoice[] = [];
    const seen = new Set<string>();
    for (const u of usedList) {
      seen.add(u.color);
      const sw = savedSwatches.find((s) => s.color.toLowerCase() === u.color);
      const usesText = formatUses(u.fills, u.strokes);
      const name = `${sw ? `${sw.name} · ` : ""}${u.color}${usesText ? ` — ${usesText}` : ""}`;
      docChoices.push({ color: u.color, name });
    }
    for (const sw of savedSwatches) {
      const key = sw.color.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      docChoices.push({ color: key, name: `${sw.name} · ${key}` });
    }

    // 3. Recenti (fino a 8)
    const recentChoices: ColorChoice[] = ctx.recentColors
      .filter((c) => c.toLowerCase() !== "none")
      .slice(0, RECENT_COLORS)
      .map((c) => {
        const sw = swatchOf(c);
        return { color: c, name: sw ? t(sw.label) : c };
      });

    const isNight = ctx.root.dataset.carta === "notte";
    const activeOpacityPct = Math.round(
      (full && target === "fill" ? ctx.fillOpacity : ctx.strokeOpacity) * 100,
    );

    const pickerText = {
      ...drawPickerText(),
      recommended: t("draw.cornice.color.palette"),
      documentColors: t("draw.cornice.color.in_drawing"),
      recent: t("draw.cornice.color.recent"),
    };

    const picker = createColorPicker({
      value: effectiveColor(),
      text: pickerText,
      recommended,
      documentColors: docChoices.slice(0, 12),
      recent: recentChoices,
      allowNone: full,
      titolo: full
        ? undefined
        : {
            heading: t("draw.cornice.color.title"),
            subtitle: t("draw.cornice.color.subtitle"),
          },
      bersagli: full
        ? {
            label: t("draw.cornice.color.what"),
            active: target,
            fillColor: ctx.shapeFill === "vuoto" ? "none" : (ctx.fillColor ?? ctx.style().color),
            strokeColor: ctx.strokeNone ? "none" : ctx.style().color,
            fillLabel: t("draw.cornice.color.fill"),
            strokeLabel: t("draw.cornice.color.stroke"),
            fillDisabled: !conRiempimento(),
            swapLabel: t("draw.cornice.color.swap"),
            onTarget: (next) => {
              target = next;
              rebuild();
            },
            onSwap: () => {
              const prevFill = ctx.shapeFill === "vuoto" ? "none" : (ctx.fillColor ?? ctx.style().color);
              const prevStroke = ctx.strokeNone ? "none" : ctx.style().color;
              if (prevStroke === "none") {
                ctx.shapeFill = "vuoto";
              } else {
                ctx.fillColor = prevStroke;
                if (ctx.shapeFill === "vuoto") ctx.shapeFill = "pieno";
              }
              if (prevFill === "none") {
                ctx.strokeNone = true;
              } else {
                ctx.strokeNone = false;
                ctx.setColor(prevFill);
              }
              const oldFillOp = ctx.fillOpacity;
              ctx.fillOpacity = ctx.strokeOpacity;
              ctx.strokeOpacity = oldFillOp;
              ctx.syncShapeFill?.();
              ctx.syncPenOptions();
              rebuild();
            },
          }
        : undefined,
      tipo: full
        ? {
            label: t("draw.cornice.color.type"),
            active: paintKind,
            labels: {
              solid: t("draw.cornice.color.type.solid"),
              linear: t("draw.cornice.color.type.linear"),
              radial: t("draw.cornice.color.type.radial"),
            },
            onChange: (next) => {
              paintKind = next;
              rebuild();
            },
          }
        : undefined,
      aggiungiCampione:
        model && ctx.editable()
          ? {
              label: t("draw.cornice.color.save_swatch"),
              onAdd: () => {
                const currentHex = effectiveColor();
                if (!currentHex || currentHex === "none" || currentHex === "currentColor") return;
                const liveModel = ctx.engine.model;
                if (!liveModel) return;
                const ids = ctx.newIds();
                const { ops } = addSwatchOps(
                  liveModel,
                  currentHex,
                  t("draw.cornice.color.swatch_default"),
                  () => ids.next("resource"),
                );
                ctx.commit({ name: t("draw.cornice.color.save_swatch") }, gesture(ops));
                rebuild();
              },
            }
          : undefined,
      campioniLink: full
        ? {
            label: t("draw.cornice.color.swatches_link"),
            onClick: () => {
              ctx.showResources(true);
              sheet.close();
            },
          }
        : undefined,
      piacere: {
        label: t("draw.cornice.color.free"),
        expanded: freeExpanded,
        onToggle: (on) => {
          freeExpanded = on;
        },
      },
      avvisoContrasto: {
        paperHex: isNight ? "#1b221e" : "#ffffff",
        active: target === "stroke",
        message: (ratio) => t("draw.cornice.color.contrast_warn", { ratio }),
      },
      notaCarta: isNight ? t("draw.cornice.color.night_note") : undefined,
      opacita: {
        label: t("draw.cornice.color.opacity"),
        value: activeOpacityPct,
        onChange: (pct) => {
          const frac = Math.round(Math.max(0, Math.min(100, pct))) / 100;
          if (!full) {
            ctx.fillOpacity = frac;
            ctx.strokeOpacity = frac;
          } else if (target === "fill") {
            ctx.fillOpacity = frac;
          } else {
            ctx.strokeOpacity = frac;
          }
          ctx.syncPenOptions();
        },
      },
      piede: full
        ? [
            {
              label: t("draw.cornice.color.defaults"),
              onClick: () => {
                ctx.fillColor = "#ffffff";
                ctx.shapeFill = "pieno";
                ctx.strokeNone = false;
                ctx.fillOpacity = 1;
                ctx.strokeOpacity = 1;
                ctx.setColor("#000000");
                ctx.syncShapeFill?.();
                ctx.syncPenOptions();
                rebuild();
              },
            },
          ]
        : undefined,
      onInput: (color) => {
        applyColor(color);
      },
      onChange: (color) => {
        applyColor(color);
        rebuild();
      },
      lifetime: innerLife,
    });

    // Nel Semplice, mostra Riempimento Vuoto/Tinta/Pieno solo se NON aperto dalla fila opzioni (che lo ha già)
    const openedFromOptions = Boolean(anchor && anchor.closest(".draw-opzioni"));
    if (!full && formaConRiempimento(ctx.tool) && !openedFromOptions) {
      const fillRow = doc.createElement("div");
      fillRow.className = "draw-colore-fill-row";
      const lbl = doc.createElement("span");
      lbl.className = "kit-color-group-title";
      lbl.textContent = t("draw.cornice.fill");
      const segm = createSegm({
        label: t("draw.cornice.fill"),
        choices: [
          { value: "vuoto", label: t("draw.cornice.fill.vuoto") },
          { value: "tinta", label: t("draw.cornice.fill.tinta") },
          { value: "pieno", label: t("draw.cornice.fill.pieno") },
        ],
        value: ctx.shapeFill,
        lifetime: innerLife,
        onChange: (val) => {
          ctx.shapeFill = val as Riempimento;
          ctx.syncShapeFill?.();
        },
      });
      fillRow.append(lbl, segm.element);
      hostWrap.append(fillRow);
    }

    hostWrap.append(picker.element);
  };

  rebuild();

  const sheet = openFloatingSheet({
    anchor: anchor ?? ctx.stage,
    side: "basso",
    content: hostWrap,
    label: t("draw.cornice.color.sheet_label"),
    className: "draw-colore-foglio",
    lifetime: life,
  });

  return sheet;
}
