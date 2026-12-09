// Il menu ⋯ del riquadro di una nota Markdown (P1–P13): le voci e l'ordine del
// prototipo dell'editor (`PLAN-ui/editor.html`, `pageMenu`, righe 4309–4327).
//
//   Scrittura      Blocchi ✓ · Barra di formato ▸ · Riga dei suggerimenti ✓ ·
//                  Clic su un link ▸
//   Questa pagina  Larghezza piena ✓ · Carattere ▸ · Concentrazione ·
//                  Macchina da scrivere ✓
//   ─              Rinomina · Sposta in… (il prototipo non le ha: chi cerca
//                  dove si rinomina la nota guarda qui, UX-2802) · Copia il
//                  link alla nota · Esporta in PDF… · Esporta… · e le voci
//                  dell'app che il prototipo non ha: Presenta come slide,
//                  Registra audio
//   ─              Riquadro ▸ (dividere, la sorgente accanto, le chiusure)
//
// Le caselle lasciano il menu aperto, come nel prototipo (`keep`). Le scelte
// di Scrittura sono impostazioni (`state/editor-blocks.ts` ne ricorda
// l'ultimo valore); Larghezza piena e Carattere sono di questa nota e si
// scrivono in `cssclasses` con le azioni della superficie
// (`markdown.page.*`). «Cronologia delle versioni» non c'è: l'app non ha
// ancora la scheda Cronologia da aprire. Le altre superfici tengono il menu
// di `document.ts`.
import type { SurfacePaperFit } from "../editors/core/registry";
import type { SurfaceEditorActions } from "../editors/core/editor-actions";
import { PAGE_FONTS, PAGE_WIDE_ACTION, pageFontAction, type PageFont } from "../editors/text/profiles/markdown/page/page-action-ids";
import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import {
  blocksPreferred,
  HINTS_KEY,
  setWritingChoice,
  TYPEWRITER_KEY,
  writingChoices,
  type WritingChoice,
} from "../state/editor-blocks";
import { toggleBlocks } from "../state/blocks-choice";
import { writeChrome } from "../state/machine-chrome";
import { LINK_CLICK_KEY, type LinkClick } from "../state/note-peek";
import { displayBinding } from "../ui/commands";
import type { MenuItem } from "../ui/menu";
import { notify, withCode } from "../ui/notify";
import { currentToolbarForm, TOOLBAR_SETTING, type ToolbarForm } from "./format-bar";

/// Ciò che il riquadro dà al menu della nota.
export interface NotePaneMenu {
  /// Le azioni della superficie montata: Larghezza piena e Carattere.
  readonly actions: SurfaceEditorActions | undefined;
  /// «Concentrazione», col tasto del comando della shell; `null` se non c'è.
  readonly focus: MenuItem | null;
  /// «Rinomina»: apre il campo del nome nel titolo del foglio, lo stesso del
  /// doppio clic e di F2 (`state/title-rename.ts`); `null` se la cornice non
  /// ha un titolo da rinominare.
  readonly rename: (() => void) | null;
  /// «Sposta in…»: lo stesso selettore delle cartelle dell'albero; `null` se
  /// la nota adesso non si sposta.
  readonly move: (() => void) | null;
  /// Copia il link alla nota.
  readonly copyLink: () => void;
  /// «Cronologia delle versioni»: la scheda dell'ispettore; senza, la voce
  /// non c'è.
  readonly history?: () => void;
  /// Apre lo spazio «Esporta in PDF»; `null` se la nota non si stampa.
  readonly exportPdf: (() => void) | null;
  /// «Esporta…» negli altri formati: i loro nomi e chi apre la scelta.
  readonly exportOther: { readonly formats: readonly string[]; readonly run: () => void } | null;
  /// Le voci dell'app accanto all'esportazione: slide e registratore.
  readonly more: readonly MenuItem[];
  /// Le voci del riquadro: dividere, la sorgente accanto, le chiusure.
  readonly pane: readonly MenuItem[];
  /// Zoom e adatta (larghezza, pagina) spostati dalla banda (T11).
  readonly page?: readonly MenuItem[];
}

/// Le voci di zoom e adattamento carta per il sottomenu «Pagina» (T11):
/// usate sia dal menu delle note Markdown sia dal ramo generico di `openPaneMenu`.
export function pageZoomFitItems(
  paperFit: SurfacePaperFit | null | undefined,
  offered: (id: string, label: string) => MenuItem[],
): MenuItem[] {
  const zoom: MenuItem[] = [
    ...offered("shell.zoom.in", t("menu.view.zoom_in")),
    ...offered("shell.zoom.out", t("menu.view.zoom_out")),
    ...offered("shell.zoom.reset", t("menu.view.zoom_reset")),
  ];
  const offers = paperFit?.offers() ?? [];
  const fit: MenuItem[] = [];
  if (paperFit && offers.includes("width")) {
    fit.push({
      label: t("frame.status.fit.width"),
      description: t("frame.status.fit.hint"),
      choice: "checkbox",
      checked: paperFit.current() === "width",
      run: () => paperFit.set(paperFit.current() === "width" ? null : "width"),
    });
  }
  if (paperFit && offers.includes("page")) {
    fit.push({
      label: t("frame.status.fit.page"),
      description: t("frame.status.fit.hint"),
      choice: "checkbox",
      checked: paperFit.current() === "page",
      run: () => paperFit.set(paperFit.current() === "page" ? null : "page"),
    });
  }
  if (fit.length > 0 && zoom.length > 0) fit[0] = { ...fit[0]!, separator: true };
  return [...zoom, ...fit];
}

const TOOLBAR_FORMS: readonly ToolbarForm[] = ["compatta", "completa", "nascosta"];
const LINK_CLICKS: readonly LinkClick[] = ["apri", "sbircia"];

/// Scrive una scelta di Scrittura; non riuscita, lo dice con il nome della voce.
/// Dà se è riuscita, perché la spunta di una casella torni indietro se no.
function choose(choice: WritingChoice, what: string): Promise<boolean> {
  return setWritingChoice(choice).then(() => true, (error: unknown) => {
    notify(t("pane.menu.setting_failed", { what, reason: errorText(error) }), "guasto");
    return false;
  });
}

/// Una casella che resta aperta: commuta lo stato che il menu mostra, lo
/// scrive, e se la scrittura non riesce lo rimette com'era (anche la spunta,
/// tramite il `false` che dà al menu).
function toggle(get: () => boolean, set: (on: boolean) => void, write: (on: boolean) => Promise<boolean>): () => Promise<boolean> {
  return () => {
    const on = !get();
    set(on);
    return write(on).then((ok) => {
      if (!ok && get() === on) set(!on);
      return ok;
    });
  };
}

/// Il gruppo «Scrittura».
function writingItems(): MenuItem[] {
  const group = t("pane.menu.writing");
  const now = writingChoices();
  // Le caselle restano aperte: ogni clic commuta lo stato che il menu mostra,
  // non quello letto all'apertura.
  const blocks = blocksPreferred();
  let hints = now.hints;
  const chord = displayBinding("Mod-a");
  const toolbar = currentToolbarForm();
  return [{
    label: t("pane.menu.blocks"),
    description: t(blocks ? "pane.menu.blocks.on" : "pane.menu.blocks.off", { chord }),
    icon: "blocks",
    group,
    heading: true,
    choice: "checkbox",
    checked: blocks,
    keep: true,
    // La stessa strada del comando e della scorciatoia: parte dalla
    // preferenza vera, non da quella letta all'apertura, che un'altra strada
    // può aver cambiato col menu aperto.
    run: () => toggleBlocks(),
  }, {
    label: t("pane.menu.toolbar"),
    description: t(`pane.menu.toolbar.${toolbar}`),
    icon: "sliders",
    group,
    items: TOOLBAR_FORMS.map((form) => ({
      label: t(`pane.menu.toolbar.${form}`),
      description: t(`pane.menu.toolbar.${form}.desc`),
      choice: "radio",
      checked: form === toolbar,
      // La barra cambia quando la shell rilegge `editor.toolbar`
      // (`setting_changed`), come col comando del menu Vista.
      run: () => void writeChrome(TOOLBAR_SETTING, form).catch((error: unknown) =>
        notify(t("pane.menu.setting_failed", { what: t("pane.menu.toolbar"), reason: errorText(error) }), "guasto")),
    })),
  }, {
    label: t("pane.menu.hints"),
    description: t("pane.menu.hints.desc"),
    icon: "keyboard",
    group,
    choice: "checkbox",
    checked: hints,
    keep: true,
    run: toggle(() => hints, (on) => { hints = on; }, (on) => choose({ key: HINTS_KEY, value: on }, t("pane.menu.hints"))),
  }, {
    label: t("pane.menu.link_click"),
    description: t(`pane.menu.link_click.${now.linkClick}`),
    icon: "link",
    group,
    items: LINK_CLICKS.map((click) => ({
      label: t(`pane.menu.link_click.${click}`),
      description: t(`pane.menu.link_click.${click}.desc`),
      choice: "radio",
      checked: click === now.linkClick,
      run: () => choose({ key: LINK_CLICK_KEY, value: click }, t("pane.menu.link_click")),
    })),
  }];
}

/// Il gruppo «Questa pagina». Larghezza piena e Carattere ci sono soltanto
/// dove la nota si scrive adesso e le sue proprietà si riscrivono: una voce
/// che adesso non si può fare non c'è (`docs/product/editor-menus.md`).
function pageItems(menu: NotePaneMenu): MenuItem[] {
  const group = t("pane.menu.this_page");
  const actions = menu.actions;
  const ready = (id: string): boolean => actions !== undefined && actions.has(id) && actions.editable() && actions.state(id).enabled;
  const items: MenuItem[] = [];
  if (actions && ready(PAGE_WIDE_ACTION)) {
    const wide = actions.state(PAGE_WIDE_ACTION).active === true;
    items.push({
      label: t("pane.menu.wide"),
      icon: "page-width",
      choice: "checkbox",
      checked: wide,
      keep: true,
      run: () => {
        if (actions.run(PAGE_WIDE_ACTION)) return true;
        notify(t("pane.menu.page_unwritable"), "info");
        return false;
      },
    });
  }
  const fonts: readonly (PageFont | null)[] = [null, ...PAGE_FONTS];
  if (actions && fonts.every((font) => ready(pageFontAction(font)))) {
    const current = PAGE_FONTS.find((font) => actions.state(pageFontAction(font)).active === true) ?? null;
    const name = (font: PageFont | null) => t(`pane.menu.font.${font ?? "default"}`);
    items.push({
      label: t("pane.menu.font"),
      description: name(current),
      icon: "typeface",
      items: fonts.map((font) => ({
        label: name(font),
        choice: "radio",
        checked: font === current,
        run: () => {
          if (!actions.run(pageFontAction(font))) notify(t("pane.menu.page_unwritable"), "info");
          // Come il prototipo, la riga scritta si mostra com'è nel file.
          else if (font !== current) notify(font ? withCode((m) => t("pane.menu.font.written", m), { line: `cssclasses: [${font}]` }) : t("pane.menu.font.cleared"), "info");
        },
      })),
    });
  }
  if (menu.focus) items.push({ ...menu.focus, icon: "target" });
  let typewriter = writingChoices().typewriter;
  items.push({
    label: t("pane.menu.typewriter"),
    description: t("pane.menu.typewriter.desc"),
    icon: "alarm",
    choice: "checkbox",
    checked: typewriter,
    keep: true,
    run: toggle(() => typewriter, (on) => { typewriter = on; }, (on) => choose({ key: TYPEWRITER_KEY, value: on }, t("pane.menu.typewriter"))),
  });
  return items.map((item, index) => ({ ...item, group, ...(index === 0 ? { heading: true } : {}) }));
}

/// Le voci del menu ⋯ di una nota Markdown, nell'ordine del prototipo.
export function notePaneItems(menu: NotePaneMenu): MenuItem[] {
  const out: MenuItem[] = [
    // Le icone del lanciatore per le stesse due azioni (`ACTION_ICON`).
    ...(menu.rename ? [{ label: t("pane.menu.rename"), description: t("pane.menu.rename.desc"), icon: "pen", run: menu.rename }] : []),
    ...(menu.move ? [{ label: t("pane.menu.move"), icon: "folder", run: menu.move }] : []),
    { label: t("pane.menu.copy_link"), icon: "link", run: menu.copyLink },
    ...(menu.history ? [{ label: t("pane.menu.history"), icon: "history", run: menu.history }] : []),
    ...(menu.exportPdf ? [{ label: t("pane.export_pdf"), description: t("pane.menu.export_pdf.desc"), icon: "open-out", run: menu.exportPdf }] : []),
    ...(menu.exportOther ? [{
      label: t("pane.menu.export_more"),
      description: menu.exportOther.formats.join(", "),
      icon: "code",
      run: menu.exportOther.run,
    }] : []),
    ...menu.more,
  ];
  out[0] = { ...out[0]!, separator: true };
  return [
    ...writingItems(),
    ...pageItems(menu),
    ...out,
    ...(menu.page && menu.page.length > 0 ? [{ separator: true, label: t("finestra.status.page_menu"), icon: "page-width", items: menu.page }] : []),
    ...(menu.pane.length > 0 ? [{ separator: !(menu.page && menu.page.length > 0), label: t("pane.menu.head"), icon: "layout-dashboard", items: menu.pane }] : []),
  ];
}
