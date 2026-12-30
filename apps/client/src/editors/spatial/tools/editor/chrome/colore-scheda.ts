// La scheda del colore della cornice (`svzColorPop` di `PLAN-ui/sorgenti/svg-v28.js`,
// Piano 8 T16): costruita estendendo `kit/color/picker.ts` dentro `openFloatingSheet`,
// con Tavolozza (colori di sempre, Nessuno nel Completo),
// «In questo disegno» (fino a 12 colori con conteggi riempimenti/contorni + tutti i campioni + «+»),
// Recenti (fino a 8), «Colore a piacere» apribile con opacità 0–100% e contrasto,
// e nel Completo schede Riempimento/Contorno + Scambia + Pieno/Lineare/Radiale + piede.

import { createColorPicker, type ColorChoice } from "../../../../../kit/color/picker";
import { createSegm } from "../../../../../kit/segm";
import { animate } from "../../../../../moto";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { strumentoConRiempimento } from "../../../motore/stile-forme";
import { currentColorSheet, saveColorSheet } from "../../../preferences";
import { toScene } from "../../../view";
import { t } from "../../../strings";
import { drawPickerText } from "../../color-text";
import { gesture } from "../../edit";
import { customColor, PALETTE, RECENT_COLORS, swatchOf } from "../../palette";
import { addSwatchOps, documentSwatches, paperColor } from "../../swatches";
import { coloriUsatiNelDisegno } from "../colori-usati";
import type { EditorContext } from "../context";
import type { Riempimento } from "../types";
import { apriContagocce } from "./colore-contagocce";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

/// Le schede e le file a scelta: il rettangolo della scelta di ogni gruppo
/// prima di rifare la scheda, per far scorrere la pastiglia da lì
/// (`svcGlideFrom` di `svg-v28.js` 217–233, la molla `soft`).
function glideFrom(host: HTMLElement): () => void {
  const groups = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".kit-color-tabs, .kit-color-seg")];
  const was = new Map<string, DOMRect>();
  for (const group of groups()) {
    const pressed = group.querySelector<HTMLElement>(':scope > [aria-pressed="true"]');
    if (pressed) was.set(group.getAttribute("aria-label") ?? "", pressed.getBoundingClientRect());
  }
  return () => {
    for (const group of groups()) {
      const before = was.get(group.getAttribute("aria-label") ?? "");
      const pressed = group.querySelector<HTMLElement>(':scope > [aria-pressed="true"]');
      if (!before || !pressed) continue;
      const after = pressed.getBoundingClientRect();
      const box = group.getBoundingClientRect();
      if (Math.abs(after.left - before.left) < 1 || after.width === 0) continue;
      const pill = group.ownerDocument.createElement("i");
      pill.className = "kit-color-glide";
      pill.setAttribute("aria-hidden", "true");
      pill.style.left = `${after.left - box.left - group.clientLeft}px`;
      pill.style.top = `${after.top - box.top - group.clientTop}px`;
      pill.style.width = `${after.width}px`;
      pill.style.height = `${after.height}px`;
      group.prepend(pill);
      group.classList.add("kit-color-gliding");
      const motion = animate(pill, {
        from: { x: before.left - after.left, scaleX: before.width / after.width },
        spring: "soft",
        whenReduced: "none",
      });
      void motion.finished.then(() => {
        pill.remove();
        if (!group.querySelector(":scope > .kit-color-glide")) group.classList.remove("kit-color-gliding");
      });
    }
  };
}

/// Il campione «Riempimento e contorno» della barra che pulsa quando cambia
/// (`svcFsPulse` di `svg-v28.js` 131–140, la molla `snap`): lo scambio fa
/// passare i due quadrati uno al posto dell'altro, l'alternanza fa venire
/// avanti quello che si colora. Si guarda al fotogramma dopo, quando la barra
/// è ridisegnata.
export function pulsaRiempimentoContorno(root: HTMLElement, how: "swap" | "fill" | "stroke", vita: Lifetime): void {
  const view = root.ownerDocument.defaultView;
  const run = (): void => {
    for (const fill of root.querySelectorAll<HTMLElement>(".svz-fs-f")) {
      const stroke = fill.nextElementSibling;
      if (!(stroke instanceof HTMLElement)) continue;
      if (how === "swap") {
        animate(fill, { from: { x: 7, y: 7 }, spring: "snap", whenReduced: "none" });
        animate(stroke, { from: { x: -7, y: -7 }, spring: "snap", whenReduced: "none" });
      } else {
        animate(how === "fill" ? fill : stroke, { from: { scale: 0.72 }, spring: "snap", whenReduced: "none" });
      }
    }
  };
  if (!view) return run();
  // Il fotogramma dopo: la barra ha già i colori nuovi. Chi chiude la scheda prima lo toglie.
  const fotogramma = view.requestAnimationFrame(run);
  vita.add(() => view.cancelAnimationFrame(fotogramma));
}

/// «2 riemp. · 3 contorni»: quante volte un colore è usato. La scrive anche
/// la testa del Design.
export function formatUses(fills: number, strokes: number): string {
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
/// «+» Salva come campione: nel Completo col motore lo scrive `swatch.new`, come
/// Risorse › Campioni (`completo/campioni-sezione.ts`), e il nome libero lo sceglie il
/// motore; la scheda si rifà (`rifai`) quando il campione arriva nel modello. Senza
/// motore, e nel Semplice, un campione di Fub (`addSwatchOps`) in un passo di annulla:
/// il cambio parziale della decisione 0231.
export function salvaCampione(
  ctx: Pick<EditorContext, "engine" | "completoMotore" | "status" | "newIds" | "commit">,
  colore: string,
  completo: boolean,
  vita: Lifetime,
  rifai: () => void,
): void {
  const model = ctx.engine.model;
  if (!model) return;
  const nome = t("draw.cornice.color.swatch_default");
  const motore = completo ? (ctx.completoMotore?.() ?? null) : null;
  if (motore?.conMotore?.() && motore.eseguiComando) {
    const prima = documentSwatches(model).length;
    // Si ascolta finché il campione arriva, o finché la scheda si chiude.
    const lifeAttesa = vita.child();
    const arrivato = (): void => {
      const ora = ctx.engine.model;
      if (!ora || documentSwatches(ora).length <= prima) return;
      lifeAttesa.close();
      rifai();
    };
    lifeAttesa.add(ctx.status.subscribe(arrivato));
    motore.eseguiComando("swatch.new", { name: nome, color: colore });
    return;
  }
  const ids = ctx.newIds();
  const { ops } = addSwatchOps(model, colore, nome, () => ids.next("resource"));
  ctx.commit({ name: t("draw.cornice.color.save_swatch") }, gesture(ops));
  rifai();
}

/// Chi ha il fuoco nella scheda, prima di rifarla: la funzione che torna lo dà
/// allo stesso controllo della scheda nuova, o al colore scelto se non c'è più.
/// Senza, il fuoco cadrebbe sulla pagina, e con lui i tasti della scheda.
function segnaFuoco(corpo: HTMLElement): () => void {
  const attivo = corpo.ownerDocument.activeElement;
  if (!(attivo instanceof HTMLElement) || !corpo.contains(attivo)) return () => {};
  const nome = (el: HTMLElement): string =>
    [el.classList[0], el.dataset.color, el.dataset.target, el.tagName === "BUTTON" ? el.textContent : ""].join("|");
  const gruppo = (el: HTMLElement): string => el.closest(".kit-color-group")?.querySelector(".kit-color-group-title")?.textContent ?? "";
  const [suoNome, suoGruppo] = [nome(attivo), gruppo(attivo)];
  return () => {
    const uguali = [...corpo.querySelectorAll<HTMLElement>("button, input, select, [tabindex]")].filter((el) => nome(el) === suoNome);
    const suo = uguali.find((el) => gruppo(el) === suoGruppo) ?? uguali[0] ?? corpo.querySelector<HTMLElement>('.kit-color-swatch[aria-pressed="true"], button');
    suo?.focus({ preventScroll: true });
  };
}

export function apriColoreDelDisegno(
  ctx: EditorContext,
  anchor?: HTMLElement | null,
  onClose?: () => void,
): FloatingSheetHandle {
  const life = ctx.life.child();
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

  // Il colore di prima di un trascinamento: a gesto finito va fra i recenti
  // con quello scelto, e quelli di passaggio no.
  let primaDelTrascino: string | null = null;

  const applyColor = (next: string, provvisorio = false) => {
    if (provvisorio) {
      primaDelTrascino ??= effectiveColor();
    } else {
      const usati = [next, primaDelTrascino ?? effectiveColor()].flatMap((each) => customColor(each) ?? []);
      primaDelTrascino = null;
      if (next !== "none") ctx.rememberColors(...usati);
    }
    if (!full) {
      if (next === "none") return;
      ctx.setColor(next, true);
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
        ctx.setColor(next, true);
      }
    }
    ctx.syncPenOptions();
  };

  /// Il contrasto si misura con la carta che sta al centro della vista.
  const carta = (): string | null => {
    const model = ctx.engine.model;
    if (model === null) return "#ffffff";
    const box = ctx.stage.getBoundingClientRect();
    return paperColor(model, toScene(ctx.camera, [box.width / 2, box.height / 2]));
  };

  let innerLife: Lifetime | null = null;
  // Il codice appena scritto era fuori dallo schermo: la scheda rifatta lo dice.
  let fuoriSchermo = false;
  const rebuild = () => {
    // Lo strumento può essere cambiato con la scheda aperta.
    if (!conRiempimento()) target = "stroke";
    const glide = hostWrap.isConnected ? glideFrom(hostWrap) : null;
    const fuoco = segnaFuoco(hostWrap);
    const keep = hostWrap.parentElement?.scrollTop ?? 0;
    innerLife?.close();
    innerLife = openLifetime();
    life.add(() => innerLife?.close());
    hostWrap.replaceChildren();

    const model = ctx.engine.model;
    const savedSwatches = model ? documentSwatches(model) : [];
    const usedList = model ? coloriUsatiNelDisegno(model, (node) => ctx.engine.revision(node), 12) : [];

    // 1. Tavolozza: gli 8 colori di sempre. Il «Colore del testo» del prototipo
    // (`currentColor`) non c'è: il formato dei disegni non lo ammette.
    const recommended: ColorChoice[] = PALETTE.map((s) => ({ color: s.color, name: t(s.label) }));

    // 2. «In questo disegno»: fino a 12 colori usati, e tutti i campioni salvati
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
    const cartaDiGiorno = isNight ? null : carta();
    // Penna ed evidenziatore hanno la loro opacità, quella della fila.
    const inchiostro = ctx.motoreTool === null && (ctx.tool === "pen" || ctx.tool === "highlighter") ? ctx.tool : null;
    const activeOpacityPct = Math.round(
      (inchiostro !== null ? ctx.inkOpacity[inchiostro] : full && target === "fill" ? ctx.fillOpacity : ctx.strokeOpacity) * 100,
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
      documentColors: docChoices,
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
            fillDisabledReason: t("draw.cornice.color.no_fill"),
            swapLabel: t("draw.cornice.color.swap"),
            tastoAlterna: conRiempimento() ? t("draw.cornice.color.key_toggle") : undefined,
            tastoScambia: t("draw.cornice.color.key_swap"),
            onTarget: (next) => {
              if (next !== target) pulsaRiempimentoContorno(ctx.host, next, life);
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
              pulsaRiempimentoContorno(ctx.host, "swap", life);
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
            nota: t("draw.cornice.color.type.note"),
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
                if (currentHex === "none") {
                  ctx.announce(t("draw.cornice.color.save_swatch_none"));
                  return;
                }
                salvaCampione(ctx, currentHex, full, life, rebuild);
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
        expanded: currentColorSheet().open,
        onToggle: (on) => {
          saveColorSheet({ open: on });
        },
      },
      formato: {
        value: currentColorSheet().format,
        onChange: (format) => {
          saveColorSheet({ format });
        },
      },
      contagocce: {
        tasti: t("draw.cornice.color.key_dropper"),
        pick: () =>
          apriContagocce(ctx, {
            origin: hostWrap.querySelector<HTMLElement>(".kit-color-dropper") ?? hostWrap,
            target: () => (full ? target : "stroke"),
            hint: t("draw.cornice.color.pick_hint"),
            nothing: t("draw.cornice.color.pick_nothing"),
          }),
      },
      avvisoFuoriSchermo: t("draw.cornice.color.gamut_warn"),
      fuoriSchermo,
      avvisoContrasto: {
        paperHex: isNight ? "#1b221e" : (cartaDiGiorno ?? "#ffffff"),
        active: target === "stroke" && (isNight || cartaDiGiorno !== null),
        message: (ratio) => t("draw.cornice.color.contrast_warn", { ratio }),
      },
      notaCarta: isNight ? t("draw.cornice.color.night_note") : undefined,
      opacita: {
        label: t("draw.cornice.color.opacity"),
        value: activeOpacityPct,
        // Come nella fila: un tratto a zero non si vedrebbe.
        min: inchiostro !== null ? 1 : 0,
        onChange: (pct) => {
          const frac = Math.round(Math.max(0, Math.min(100, pct))) / 100;
          if (inchiostro !== null) {
            ctx.inkOpacity[inchiostro] = frac;
          } else if (!full) {
            ctx.fillOpacity = frac;
            ctx.strokeOpacity = frac;
          } else if (target === "fill") {
            ctx.fillOpacity = frac;
          } else {
            ctx.strokeOpacity = frac;
          }
          ctx.syncPenOptions();
        },
        onCommit: () => {
          if (inchiostro !== null) ctx.repenSelection({ opacity: ctx.inkOpacity[inchiostro] });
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
                if (inchiostro !== null) ctx.inkOpacity[inchiostro] = 1;
                ctx.setColor("#000000");
                ctx.syncShapeFill?.();
                ctx.syncPenOptions();
                rebuild();
              },
            },
          ]
        : undefined,
      onInput: (color) => {
        applyColor(color, true);
      },
      onChange: (color, portato) => {
        fuoriSchermo = portato === true;
        applyColor(color);
        // Un codice scritto parte anche uscendo dal campo: si rifà dopo, quando
        // il fuoco o il clic sono arrivati al pulsante che cercavano.
        if (doc.activeElement?.classList.contains("kit-color-input")) rifaiDopo();
        else rebuild();
      },
      lifetime: innerLife,
    });

    // Nel Semplice, mostra Riempimento Vuoto/Tinta/Pieno solo se NON aperto dalla fila opzioni (che lo ha già)
    const openedFromOptions = Boolean(anchor && anchor.closest(".draw-opzioni"));
    if (!full && conRiempimento() && !openedFromOptions) {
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
    if (hostWrap.parentElement) hostWrap.parentElement.scrollTop = keep;
    fuoco();
    glide?.();
  };

  // Il puntatore premuto nella scheda: finché non si alza, il pulsante sotto
  // deve restare quello, o il suo clic si perde.
  let premuto = false;
  let daRifare = false;
  const rifaiDopo = (): void => {
    daRifare = true;
    if (!premuto) programma();
  };
  const programma = (): void => {
    const timer = setTimeout(() => {
      if (!daRifare || life.closed) return;
      daRifare = false;
      rebuild();
    }, 0);
    life.add(() => clearTimeout(timer));
  };
  life.listen(hostWrap, "pointerdown", () => void (premuto = true), { capture: true });
  for (const fine of ["pointerup", "pointercancel"] as const) {
    life.listen(
      doc,
      fine,
      () => {
        premuto = false;
        if (daRifare) programma();
      },
      { capture: true },
    );
  }

  rebuild();

  // I tasti della scheda (`svzColorPop` di `svg-v28.js` 361–369): X alterna
  // Riempimento e Contorno, Maiusc X li scambia, I apre il contagocce (e il
  // «Colore a piacere» che lo contiene). Nei campi si scrive.
  life.listen(hostWrap, "keydown", (event) => {
    const el = event.target;
    if (el instanceof HTMLElement && el.closest("input, select, textarea")) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "x" && full && conRiempimento()) {
      event.preventDefault();
      event.stopPropagation();
      const sel = event.shiftKey ? ".kit-color-swap" : `.kit-color-tab[data-target="${target === "fill" ? "stroke" : "fill"}"]`;
      hostWrap.querySelector<HTMLButtonElement>(sel)?.click();
      hostWrap.querySelector<HTMLElement>('.kit-color-tab[aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (key === "i" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const toggle = hostWrap.querySelector<HTMLButtonElement>(".kit-color-free-toggle");
      if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
      hostWrap.querySelector<HTMLButtonElement>(".kit-color-dropper")?.click();
    }
  });

  const sheet = openFloatingSheet({
    anchor: anchor ?? ctx.stage,
    side: "basso",
    content: hostWrap,
    label: t("draw.cornice.color.sheet_label"),
    className: "draw-colore-foglio",
    onClose: () => {
      onClose?.();
      // Chiusa la scheda finiscono anche i suoi ascolti, non solo col disegno.
      life.close();
    },
    lifetime: life,
  });

  return sheet;
}
