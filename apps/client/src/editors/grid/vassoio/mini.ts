// La mini-barra sopra il menu del tasto destro del foglio col vassoio: i
// controlli di sempre (`MINI_CONTROLS` di `comandi/context.ts`, descritti nella
// scheda Home di «Comandi») nella veste della barretta del documento (`dxMini`,
// `PLAN-ui/src/docx-cmd.js`; `.of-mini` di `office.css` 124-125). Il
// simulatore del foglio non ne ha una.
//
// Si costruisce a ogni apertura, con lo stato di quel momento: un gesto la
// chiude col menu, quindi niente da tenere aggiornato.
import type { GridCommandState } from "../../../host/contract";
import { officeIcon, officeList, officePopNow, officePopOff } from "../../../kit/office-bar";
import { officePopOffWithin } from "../../../kit/office-bar/popover";
import { composingKey } from "../../../kit/ime";
import { adopt } from "../../../kit/owned";
import { groupControls, type ButtonControl, type SelectControl } from "../../../kit/ribbon/types";
import { iconEl } from "../../../ui/icons";
import { openLifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";
import { commandUnavailable } from "../palette/commands";
import { MINI_CONTROLS } from "../comandi/context";
import { useRibbonIcons } from "../comandi/icons";
import { t as ribbonT, type RibbonKey } from "../comandi/strings";
import { RIBBON_TABS } from "../comandi/tabs";
import { numberFormatOf, type RibbonView } from "../comandi/tabs/base";
import { bare } from "./pop-comune";
import type { TrayContext } from "./sezioni";
import { t } from "./strings-menu";
import { isTab } from "../../../kit/sign-key";

type Control = ButtonControl<RibbonView, RibbonKey> | SelectControl<RibbonView, RibbonKey>;

/** Prima di questi controlli la barra stacca: il carattere, poi il numero. */
const RULE_BEFORE = new Set(["home.percent"]);

/** Il segno dei pulsanti senza figura, nella veste del vassoio. */
const GLYPH_LOOK: Readonly<Record<string, string>> = { "home.bold": "", "home.italic": "of-gl-i" };

const text = (label: RibbonKey | { readonly raw: string }): string => (typeof label === "string" ? ribbonT(label) : label.raw);

function controlOf(id: string): Control | null {
  for (const group of RIBBON_TABS[0]?.groups ?? []) {
    for (const control of groupControls(group)) {
      if ((control.kind === "button" || control.kind === "select") && control.id === id) return control as Control;
    }
  }
  return null;
}

/** Monta la mini-barra in `host` e rende come toglierla. */
export function mountTrayMini(ctx: TrayContext, host: HTMLElement): () => void {
  const { engine } = ctx;
  if (ctx.life.closed || !engine.commandable()) return () => {};
  const doc = host.ownerDocument;
  const life = openLifetime();
  // Le figure dei decimali sono quelle di `comandi/icons.ts`.
  life.add(useRibbonIcons());

  const states = new Map<string, GridCommandState>(engine.commands().map((state) => [state.id, state]));
  const writable = engine.writable?.() ?? true;
  const view = ctx.view();
  const percent = numberFormatOf(view.style?.number_format) === "Percentage";

  const bar = doc.createElement("div");
  bar.className = "of-mini";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("mini"));

  const give = (id: string, params: Readonly<Record<string, unknown>>): void => {
    if (!ctx.life.closed) ctx.give(id, JSON.stringify(params));
    // Le voci del menu parlerebbero della selezione com'era.
    queueMicrotask(closeContextMenu);
  };

  const shell = (control: Control): HTMLButtonElement => {
    const state = states.get(control.id)!;
    const reason = commandUnavailable(control.id, state, writable);
    const name = text(control.label);
    const button = doc.createElement("button");
    button.type = "button";
    button.dataset.c = control.id;
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-disabled", String(reason !== null));
    button.toggleAttribute("data-off", reason !== null);
    button.dataset.tip = reason === null ? name : `${name}: ${bare(reason)}`;
    return button;
  };

  const press = (control: ButtonControl<RibbonView, RibbonKey>): HTMLButtonElement => {
    const button = shell(control);
    button.className = "gb of-b";
    const figure = control.icon ? iconEl(control.icon) : null;
    if (figure) button.append(figure);
    else {
      const glyph = doc.createElement("span");
      glyph.className = `of-gl ${GLYPH_LOOK[control.id] ?? "of-gl-n"}`.trim();
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = (typeof control.glyph === "function" ? control.glyph() : control.glyph) ?? "";
      button.append(glyph);
    }
    // La percentuale si toglie come nel vassoio: premuta, torna a Generale.
    const isPercent = control.id === "home.percent";
    const pressed = isPercent ? percent : control.pressed?.(view);
    if (pressed !== undefined) button.setAttribute("aria-pressed", String(pressed));
    life.listen(button, "click", () => {
      if (button.hasAttribute("data-off")) return;
      if (isPercent && percent && states.has("home.numberFormat")) return give("home.numberFormat", { format: "General" });
      const params = typeof control.params === "function" ? control.params(view) : control.params;
      give(control.id, params ?? {});
    });
    return button;
  };

  const field = (control: SelectControl<RibbonView, RibbonKey>): HTMLButtonElement => {
    const button = shell(control);
    button.className = "gb of-f";
    button.style.setProperty("--w", `${control.width ?? 96}px`);
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    const options = control.options(view);
    const now = control.value(view);
    const value = doc.createElement("span");
    value.className = "of-fv";
    const chosen = options.find((option) => option.value === now);
    value.textContent = chosen ? text(chosen.label) : (now ?? "");
    button.append(value);
    const caret = officeIcon("caret-down", 12);
    if (caret) button.append(caret);
    // Il valore si legge nel nome: il testo del pulsante lo copre `aria-label`.
    if (value.textContent) button.setAttribute("aria-label", `${text(control.label)}: ${value.textContent}`);
    life.listen(button, "click", () => {
      if (button.hasAttribute("data-off")) return;
      const list = officeList(
        button,
        options.map((option) => ({
          t: text(option.label),
          check: option.value === now,
          run: () => {
            const params = control.params(option.value);
            if (params) give(control.id, params);
          },
        })),
        // Accanto al menu, che sta sopra l'app: dentro l'app ne resterebbe sotto.
        { label: text(control.label), host: host.parentElement ?? doc.body },
      );
      // Un clic nell'elenco non è «fuori» dal menu.
      if (list) list.dataset.menuKeep = "";
    });
    return button;
  };

  for (const id of MINI_CONTROLS) {
    const control = controlOf(id);
    if (!control || !states.has(id) || control.when?.(view) === false) continue;
    if (RULE_BEFORE.has(id) && bar.childElementCount > 0) {
      const rule = doc.createElement("i");
      rule.className = "gsep";
      bar.append(rule);
    }
    bar.append(control.kind === "select" ? field(control) : press(control));
  }

  // Il mouse non toglie il fuoco al menu, come nel prototipo.
  life.listen(bar, "mousedown", (event) => event.preventDefault());
  // Con l'elenco aperto Esc e Tab parlano a lui, non al menu sotto: la
  // trappola del menu ascolta il documento in cattura, quindi si passa prima,
  // dalla finestra.
  const win = doc.defaultView;
  if (win) {
    life.listen(
      win,
      "keydown",
      (event) => {
        const list = officePopNow();
        if ((event.key !== "Escape" && !isTab(event)) || composingKey(event) || !list || list.dataset.menuKeep === undefined) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        officePopOff(true);
      },
      { capture: true },
    );
  }

  // Montata due volte nello stesso posto resta una.
  host.querySelector(":scope > .of-mini")?.remove();
  host.classList.add("context-strip-mini");
  host.append(bar);
  life.add(() => {
    officePopOffWithin(bar);
    bar.remove();
    if (!host.querySelector(":scope > .of-mini")) host.classList.remove("context-strip-mini");
  });
  // Il vassoio che si smonta col menu aperto porta via anche lei.
  const release = adopt(ctx.life, () => life.close());
  life.add(release);
  return () => life.close();
}
