// La testa del Design, in cima al pannello delle proprietà (`svzQuick` e
// `svzDesignNone` di `svg-v27.js` nel simulatore):
//
// - **con qualcosa di scelto**, le azioni rapide: Duplica, Separa o
//   Raggruppa, Allinea al centro (da due oggetti), In primo piano, Ruota…,
//   Blocca e Nascondi; poi «Scegli quelli uguali» (stesso tipo, riempimento
//   e contorno), «Inverti la scelta» e «Tutto per questa scelta», che apre il
//   menu della selezione con tutte le sue voci;
// - **senza niente di scelto**, il foglio: le misure, quanti oggetti ha, i
//   colori usati (un clic ne cambia uno ovunque, in un passo di Annulla) e
//   le comodità da tastiera, apribili.
//
// Il blocco si rifà solo quando cambia ciò che mostra, e chi aveva il fuoco
// su un suo pulsante lo ritrova dopo.

import { createColorPicker, type ColorChoice } from "../../../../../kit/color/picker";
import { tastiDelMotore, tastoCheVale } from "../tasto-che-vale";
import { iconEl } from "../../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { plural, t } from "../../../strings";
import { drawPickerText } from "../../color-text";
import { gesture } from "../../edit";
import { PALETTE } from "../../palette";
import { SAME } from "../../selecting";
import { coloriUsatiNelDisegno, COLORI_USATI_DESIGN_MAX, ricoloraColoreOps, type ColoriUsatiEntry } from "../colori-usati";
import { formatUses } from "./colore-scheda";
import type { EditorContext } from "../context";
import type { CompletoMotore } from "./fila-motore";
import { openAllForSheet, type AllForEntry } from "../../../chrome/tutto-per";
import { openRotateDialog } from "../../../chrome/ruota";
import type { RigaTuttoPer } from "./command-search";
import { azioniVoci } from "./commands";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

export interface DesignTestaHandle {
  readonly element: HTMLElement;
  /// Porta il blocco alla selezione e al disegno di adesso.
  sync(): void;
  /// La lingua è cambiata: la prossima `sync` rifà tutto.
  relabel(): void;
}

/// Monta la testa del Design in cima al pannello delle proprietà.
/// Dove porta «Ruota…»: la finestrella dell'angolo nel Semplice, la finestra
/// di `object.rotate` nel Completo col motore, il campo della rotazione senza.
export function rotateRoute(workspace: string, motore: Pick<CompletoMotore, "conMotore" | "apriComando"> | null): "dialog" | "engine" | "field" {
  if (workspace === "simple") return "dialog";
  if (motore?.conMotore?.() === true && motore.apriComando !== undefined) return "engine";
  return "field";
}

/// Chi fa un'azione rapida: il motore nel Completo che ce l'ha, il client
/// altrimenti (la stessa azione sul modello).
export function actionRoute(workspace: string, motore: Pick<CompletoMotore, "conMotore" | "eseguiComando"> | null): "engine" | "client" {
  if (workspace === "simple") return "client";
  return motore?.conMotore?.() === true && motore.eseguiComando !== undefined ? "engine" : "client";
}

/// Le righe del motore come righe del foglio «Tutto per»: la sezione è dove il
/// comando abita nel menu («Altro» se non ha posto), «…» se apre una finestra.
export function allForFromEngine(righe: readonly RigaTuttoPer[]): AllForEntry[] {
  return righe.map((riga) => ({
    id: riga.key,
    group: riga.path === "" ? t("draw.design.allfor.other") : riga.path,
    label: riga.label,
    run: riga.run,
    ...(riga.finestra ? { opensDialog: true } : {}),
    ...(riga.hint === undefined ? {} : { shortcut: riga.hint }),
    ...(riga.disabled ? { disabled: true } : {}),
    ...(riga.description === undefined ? {} : { disabledReason: riga.description }),
  }));
}

export function createDesignTesta(ctx: EditorContext, lifetime: Lifetime): DesignTestaHandle {
  const life = openLifetime();
  lifetime.add(() => life.close());
  const doc = ctx.root.ownerDocument;
  const element = doc.createElement("div");
  element.className = "draw-design-testa";
  element.hidden = true;
  const scroller = ctx.panel.element.querySelector(".draw-properties-scroll") ?? ctx.panel.element;
  scroller.prepend(element);

  let shown = "";
  let tipsOpen = false;
  let recolorSheet: FloatingSheetHandle | null = null;
  // Gli ascoltatori dei pulsanti di adesso, e la scheda che ne è uscita: un
  // rifacimento li chiude tutti.
  let built = openLifetime();
  life.add(() => built.close());

  const heading = (title: string, note: string): HTMLElement => {
    const head = doc.createElement("div");
    head.className = "draw-design-testa-h";
    head.append(title);
    if (note !== "") {
      const span = doc.createElement("span");
      span.textContent = note;
      head.append(span);
    }
    return head;
  };

  const kbd = (text: string): HTMLElement => {
    const key = doc.createElement("kbd");
    key.textContent = text;
    return key;
  };

  /// Un pulsante del blocco: `key` lo ritrova dopo un rifacimento. Nella sola
  /// lettura un pulsante che cambia il disegno (`changes`) resta in vista ma
  /// spento, col perché nel suggerimento e detto a chi ascolta quando si preme.
  const button = (key: string, className: string, run: () => void, changes = true): HTMLButtonElement => {
    const control = doc.createElement("button");
    control.type = "button";
    control.className = className;
    control.dataset.designTesta = key;
    const why = changes && !ctx.editable() ? t("draw.disabled.read_only") : "";
    if (why !== "") {
      control.setAttribute("aria-disabled", "true");
      control.title = why;
    }
    built.listen(control, "click", () => {
      if (why !== "") ctx.announce(why);
      else run();
    });
    return control;
  };

  /// Nel Completo col motore un'azione rapida è il comando del motore (`id`,
  /// senza la sua finestra); nel Semplice, o col motore che non c'è, la stessa
  /// azione del client, che fa lo stesso sul modello.
  const engineOr = (id: string, client: () => void): (() => void) => () => {
    const motore = ctx.completoMotore?.() ?? null;
    if (actionRoute(ctx.workspace, motore) === "engine") motore?.eseguiComando?.(id);
    else client();
  };

  /// Il tasto che fa partire il comando adesso, come si legge; `null` se non ne ha.
  const keyOf = (binding: string, engine?: string): string | null => tastoCheVale(ctx, binding, engine)?.scritta ?? null;

  const quickButton = (key: string, icon: string, label: string, hint: string | null, run: () => void): HTMLButtonElement => {
    const control = button(key, "draw-design-testa-b", run);
    const glyph = iconEl(icon);
    if (glyph !== null) control.append(glyph);
    const text = doc.createElement("span");
    text.textContent = label;
    control.append(text);
    if (hint !== null) control.append(kbd(hint));
    return control;
  };

  const rotate = (from: HTMLElement): void => {
    // Nel Semplice «Ruota…» apre la finestrella dell'angolo (`svzRotateDlg`);
    // nel Completo col motore, la finestra di `object.rotate` del motore.
    // Senza motore porta al campo della rotazione del pannello, e dove il
    // pannello non lo mostra gira di 90° come la barretta.
    const motore = ctx.completoMotore?.() ?? null;
    const dove = rotateRoute(ctx.workspace, motore);
    if (dove === "dialog") openRotateDialog({ host: ctx.stage, returnFocus: from, onRotate: (deg) => ctx.rotateSelection(deg), lifetime: built });
    else if (dove === "engine") motore?.apriComando?.("object.rotate");
    else if (!ctx.panel.focusField("rotation")) ctx.rotateSelection(90);
  };

  // Nel Completo col motore le righe di «Tutto per» sono i comandi del motore
  // che vogliono una scelta (`tuttoPer`): arrivano dopo, per la scelta e la
  // revisione del disegno di quando si sono chieste, e rifanno il blocco.
  // Finché non arrivano, o se il motore non risponde, valgono quelle del client.
  let righeMotore: { readonly chiave: string; readonly righe: readonly RigaTuttoPer[] } | null = null;
  let chiesta = "";
  // Vero finché la risposta del motore non è arrivata: il conto di «Tutto
  // per» può ancora cambiare, e il pulsante lo dice con `aria-busy`.
  let inAttesa = false;
  const chiaveMotore = (): string => {
    const model = ctx.engine.model;
    return `${model === null ? 0 : ctx.engine.revision(model.root)}|${ctx.selection.join(" ")}`;
  };
  const chiediRighe = (): void => {
    const voci = ctx.workspace === "simple" ? null : (ctx.completoVoci?.() ?? null);
    if (voci?.tuttoPer === undefined || ctx.completoMotore?.()?.conMotore?.() !== true || ctx.selection.length === 0) return;
    const chiave = chiaveMotore();
    if (chiave === chiesta || righeMotore?.chiave === chiave) return;
    chiesta = chiave;
    inAttesa = true;
    const riprova = (): void => {
      chiesta = "";
      chiediRighe();
    };
    const fine = (righe: readonly RigaTuttoPer[] | null): void => {
      if (life.closed || chiesta !== chiave) return;
      inAttesa = false;
      if (righe !== null && chiaveMotore() === chiave) righeMotore = { chiave, righe };
      shown = "";
      sync();
    };
    void voci.tuttoPer([...ctx.selection], azioniVoci(ctx, riprova)).then(fine, () => fine(null));
  };
  const righeDelMotore = (): readonly RigaTuttoPer[] | null => {
    if (ctx.workspace === "simple" || righeMotore === null || righeMotore.chiave !== chiaveMotore()) return null;
    return ctx.completoMotore?.()?.conMotore?.() === true ? righeMotore.righe : null;
  };

  /// Le voci di «Tutto per questa scelta»: nel Completo col motore i suoi
  /// comandi che vogliono una scelta, dove abitano nel menu; altrimenti le
  /// azioni di Disponi del Design, poi quelle della selezione a gruppi, come
  /// nel menu della barra.
  const allForEntries = (): AllForEntry[] => {
    const motore = righeDelMotore();
    if (motore !== null && motore.length > 0) {
      return allForFromEngine(motore);
    }
    const units = ctx.selectedUnits();
    const out: AllForEntry[] = [];
    const arrangeGroup = t("draw.design.allfor.arrange");
    if (ctx.has("arrange")) {
      const push = (id: string, label: string, shortcut: string | undefined, run: () => void, opensDialog = false): void => {
        out.push({ id, group: arrangeGroup, label, run, ...(shortcut === undefined ? {} : { shortcut }), ...(opensDialog ? { opensDialog } : {}) });
      };
      push("duplicate", t("draw.design.duplicate"), keyOf("Mod-d", "edit.duplicate") ?? undefined, () => ctx.duplicateSelection());
      if (units.length === 1 && units[0]!.role === "group") push("ungroup", t("draw.design.ungroup"), keyOf("Mod-Shift-g", "object.ungroup") ?? undefined, () => ctx.ungroupSelection());
      else if (units.length > 1) push("group", t("draw.design.group"), keyOf("Mod-g", "object.group") ?? undefined, () => ctx.groupSelection());
      if (units.length > 1) push("align", t("draw.design.align_center"), undefined, () => ctx.runAction("align-center"));
      push("front", t("draw.design.front"), keyOf("Mod-Shift-]", "object.arrange.bringToFront") ?? undefined, () => ctx.runAction("order-front"));
    }
    out.push({ id: "rotate", group: arrangeGroup, label: t("draw.design.rotate").replace(/…$/, ""), opensDialog: ctx.workspace === "simple", ...(keyOf("[ ]") === null ? {} : { shortcut: "[ ]" }), run: () => rotate(allAnchor ?? ctx.stage) });
    if (ctx.has("selection")) {
      for (const group of ctx.selectionGroups()) {
        group.items.forEach((item, at) => {
          if (item.note === true || item.run === undefined) return;
          const run = item.run;
          out.push({
            id: `${group.title}:${at}`,
            group: group.title,
            label: item.label,
            run: () => void run(),
            ...(item.hint === undefined ? {} : { shortcut: item.hint }),
            ...(item.disabled === true ? { disabled: true } : {}),
            ...(item.description === undefined ? {} : { disabledReason: item.description }),
          });
        });
      }
    }
    return out;
  };
  let allAnchor: HTMLElement | null = null;
  const openAllFor = (anchor: HTMLElement): void => {
    allAnchor = anchor;
    const units = ctx.selectedUnits();
    const subjectLabel = units.length === 1 ? ctx.labelOf(units[0]!) : t("draw.design.allfor.objects", { count: units.length });
    openAllForSheet({ anchor, subjectLabel, entries: allForEntries(), lifetime: built });
  };

  const quick = (): HTMLElement[] => {
    const units = ctx.selectedUnits();
    const one = units.length === 1;
    const arrange = ctx.has("arrange");
    const selection = ctx.has("selection");
    const block = doc.createElement("div");
    block.className = "draw-design-testa-qa";
    block.setAttribute("role", "group");
    block.setAttribute("aria-label", t("draw.design.quick.label"));
    block.append(heading(t("draw.design.quick"), one ? "" : t("draw.design.count", { count: units.length })));
    const grid = doc.createElement("div");
    grid.className = "draw-design-testa-g";
    if (arrange) {
      grid.append(quickButton("duplicate", "draw-duplicate", t("draw.design.duplicate"), keyOf("Mod-d", "edit.duplicate"), engineOr("edit.duplicate", () => ctx.duplicateSelection())));
      if (one && units[0]!.role === "group") {
        grid.append(quickButton("ungroup", "draw-ungroup", t("draw.design.ungroup"), keyOf("Mod-Shift-g", "object.ungroup"), engineOr("object.ungroup", () => ctx.ungroupSelection())));
      } else if (units.length > 1) {
        grid.append(quickButton("group", "draw-group", t("draw.design.group"), keyOf("Mod-g", "object.group"), engineOr("object.group", () => ctx.groupSelection())));
      }
      if (units.length > 1) grid.append(quickButton("align", "draw-align-center", t("draw.design.align_center"), null, engineOr("align.horizontalCenter", () => ctx.runAction("align-center"))));
      grid.append(quickButton("front", "draw-order-front", t("draw.design.front"), keyOf("Mod-Shift-]", "object.arrange.bringToFront"), engineOr("object.arrange.bringToFront", () => ctx.runAction("order-front"))));
    }
    const rotateButton = quickButton("rotate", "draw-rotate", t("draw.design.rotate"), keyOf("[ ]"), () => rotate(rotateButton));
    grid.append(rotateButton);
    if (ctx.has("flags")) {
      grid.append(quickButton("lock", "draw-lock", t("draw.design.lock"), keyOf("Mod-Shift-l", "object.lock"), engineOr("object.lock", () => ctx.flagSelection("locked"))));
      grid.append(quickButton("hide", "draw-eye-off", t("draw.design.hide"), keyOf("Mod-Shift-h", "object.hide"), engineOr("object.hide", () => ctx.flagSelection("hidden"))));
    }
    block.append(grid);
    if (selection) {
      const similar = doc.createElement("div");
      similar.className = "draw-design-testa-simi";
      const same = button("same", "", engineOr("select.same.fillAndStroke", () => ctx.selectSimilar(SAME)), false);
      same.textContent = t("draw.design.same");
      const invert = button("invert", "", engineOr("select.inverse", () => ctx.invertSelection()), false);
      invert.textContent = t("draw.design.invert");
      similar.append(same, invert);
      block.append(similar);
      // Le righe del foglio, come `svzQuick`: quelle che la scelta può usare.
      const count = allForEntries().length;
      const all = button("all", "draw-design-testa-more", () => openAllFor(all), false);
      all.setAttribute("aria-haspopup", "menu");
      all.setAttribute("aria-label", t("draw.design.all.label", { count }));
      if (inAttesa) all.setAttribute("aria-busy", "true");
      const glyph = iconEl("draw-more");
      if (glyph !== null) all.append(glyph);
      const total = doc.createElement("b");
      total.textContent = String(count);
      all.append(t("draw.design.all"), total);
      block.append(all);
    }
    return [block];
  };

  const recolor = (from: string, to: string): void => {
    const model = ctx.engine.model;
    if (model === null || !ctx.editable()) return;
    const result = ricoloraColoreOps(model, from, to, ctx.newIds());
    if (result.ops.length === 0) {
      if (result.lockedSkipped > 0) ctx.announce(t("draw.design.recolor.locked", { count: result.lockedSkipped }));
      return;
    }
    if (ctx.commit({ name: t("draw.design.recolor.step", { from, to }) }, gesture(result.ops)) === null) return;
    const said = plural(result.changed, "draw.design.recolored.one", "draw.design.recolored.other", { from, to, count: result.changed });
    ctx.announce(result.lockedSkipped > 0 ? `${said} ${t("draw.design.recolor.locked", { count: result.lockedSkipped })}` : said);
  };

  const openRecolor = (anchor: HTMLElement, entry: ColoriUsatiEntry, used: readonly ColoriUsatiEntry[]): void => {
    recolorSheet?.close();
    const sheetLife = openLifetime();
    built.add(() => sheetLife.close());
    // Due righe di campioni come nel simulatore: sopra gli altri colori del
    // disegno, sotto quelli di sempre. Il quadrato libero no: si sceglie e basta.
    const own: ColorChoice[] = used.filter((each) => each.color !== entry.color).map((each) => ({ color: each.color, name: each.color }));
    const always: ColorChoice[] = PALETTE.filter((swatch) => swatch.color.toLowerCase() !== entry.color).map((swatch) => ({ color: swatch.color, name: t(swatch.label) }));
    let sheet: FloatingSheetHandle | null = null;
    const picker = createColorPicker({
      value: entry.color,
      text: { ...drawPickerText(), recommended: t("draw.cornice.color.in_drawing"), documentColors: t("draw.cornice.color.palette") },
      recommended: own,
      documentColors: always,
      free: false,
      titolo: { heading: t("draw.design.recolor.title", { color: entry.color }), subtitle: t("draw.design.recolor.subtitle") },
      onChange: (color) => {
        sheet?.close();
        recolor(entry.color, color);
      },
      lifetime: sheetLife,
    });
    sheet = openFloatingSheet({
      anchor,
      content: picker.element,
      side: "destra",
      label: t("draw.design.recolor.sheet", { color: entry.color }),
      className: "draw-design-ricolora",
      lifetime: sheetLife,
      onClose: () => {
        sheetLife.close();
        if (recolorSheet === sheet) recolorSheet = null;
      },
    });
    recolorSheet = sheet;
  };

  const sheetPart = (): HTMLElement[] => {
    const model = ctx.engine.model;
    const page = ctx.scene.root.page;
    const block = doc.createElement("div");
    block.className = "draw-design-testa-sheet";
    block.append(heading(t("draw.design.sheet"), t("draw.design.sheet.none")));
    const row = (label: string, value: string): void => {
      const line = doc.createElement("div");
      line.className = "draw-design-testa-kv";
      const name = doc.createElement("span");
      name.textContent = label;
      const content = doc.createElement("b");
      content.textContent = value;
      line.append(name, content);
      block.append(line);
    };
    if (page !== null) row(t("draw.design.sheet.size"), ctx.measuresText([page.width, page.height]));
    row(t("draw.design.sheet.objects"), String(ctx.currentIndex().units.length));
    const used = model === null ? [] : coloriUsatiNelDisegno(model, (node) => ctx.engine.revision(node), COLORI_USATI_DESIGN_MAX);
    if (used.length > 0) {
      // Nella sola lettura i colori si leggono, ma non si cambiano: le righe
      // restano, spente col perché.
      block.append(heading(t("draw.design.colors"), ctx.editable() ? t("draw.design.colors.note") : ""));
      for (const entry of used) {
        const uses = formatUses(entry.fills, entry.strokes);
        const control = button(`color ${entry.color}`, "draw-design-testa-crow", () => openRecolor(control, entry, used));
        control.setAttribute("aria-haspopup", "dialog");
        control.setAttribute("aria-label", t("draw.design.colors.row", { color: entry.color, uses }));
        const chip = doc.createElement("i");
        chip.style.setProperty("--c", entry.color);
        const code = doc.createElement("code");
        code.textContent = entry.color;
        const count = doc.createElement("span");
        count.textContent = uses;
        control.append(chip, code, count);
        block.append(control);
      }
    }
    const tips = button(
      "tips",
      "draw-design-testa-sh",
      () => {
        tipsOpen = !tipsOpen;
        shown = "";
        sync();
      },
      false,
    );
    tips.setAttribute("aria-expanded", String(tipsOpen));
    const chevron = iconEl("chevron");
    if (chevron !== null) tips.append(chevron);
    const summary = doc.createElement("span");
    const search = keyOf("Mod-/");
    const duplicate = keyOf("Mod-d", "edit.duplicate");
    const turns = keyOf("[ ]");
    summary.textContent = [search, turns, duplicate].filter((key) => key !== null).join(" · ");
    tips.append(t("draw.design.tips"), summary);
    block.append(tips);
    if (tipsOpen) {
      const body = doc.createElement("div");
      body.className = "draw-design-testa-shb";
      const tip = (keys: string[], text: string): void => {
        const line = doc.createElement("p");
        for (const key of keys) line.append(kbd(key), " ");
        line.append(text);
        body.append(line);
      };
      if (search !== null) tip([search], t("draw.design.tips.search"));
      if (turns !== null) tip(["[", "]"], t("draw.design.tips.rotate"));
      if (duplicate !== null) tip([duplicate], t("draw.design.tips.duplicate"));
      const menu = doc.createElement("p");
      menu.textContent = t("draw.design.tips.menu");
      body.append(menu);
      block.append(body);
    }
    return [block];
  };

  /// Ciò che il blocco mostra, in una riga: se non cambia, non si rifà.
  const signature = (): string => {
    const units = ctx.selectedUnits();
    if (units.length > 0) {
      return ["quick", units.length, units.length === 1 ? units[0]!.role : "", ctx.has("arrange"), ctx.has("selection"), ctx.has("selection") ? allForEntries().length : 0, inAttesa, ctx.editable(), keyOf("Mod-Shift-l", "object.lock"), tastiDelMotore(ctx)].join("|");
    }
    const model = ctx.engine.model;
    const page = ctx.scene.root.page;
    const used = model === null ? [] : coloriUsatiNelDisegno(model, (node) => ctx.engine.revision(node), COLORI_USATI_DESIGN_MAX);
    return [
      "sheet",
      page === null ? "" : ctx.measuresText([page.width, page.height]),
      ctx.currentIndex().units.length,
      ctx.editable(),
      tastiDelMotore(ctx),
      tipsOpen,
      used.map((entry) => `${entry.color}:${entry.fills}:${entry.strokes}`).join(","),
    ].join("|");
  };

  function sync(): void {
    // Nella sola lettura il blocco resta: le azioni spente col perché, il
    // foglio senza scelta da leggere.
    const off = ctx.engine.model === null;
    element.hidden = off;
    if (off) {
      shown = "";
      return;
    }
    if (ctx.selectedUnits().length > 0) chiediRighe();
    const next = signature();
    if (next === shown) return;
    shown = next;
    const active = doc.activeElement;
    const focused = active instanceof HTMLElement && element.contains(active) ? active.dataset.designTesta ?? null : null;
    built.close();
    built = openLifetime();
    element.replaceChildren(...(ctx.selectedUnits().length > 0 ? quick() : sheetPart()));
    if (focused !== null) {
      const again = [...element.querySelectorAll<HTMLElement>("[data-design-testa]")].find((each) => each.dataset.designTesta === focused);
      again?.focus({ preventScroll: true });
    }
  }

  return {
    element,
    sync,
    relabel: () => {
      shown = "";
    },
  };
}
