// La mini-barra sul testo scelto, «Formato rapido»: `dxMini` del simulatore
// (`PLAN-ui/src/docx-cmd.js` 546-576) con gli stessi pulsanti, nomi e posto.
// Nasce quando il mouse lascia una scelta, la segue a ogni ridisegno e se ne
// va quando la scelta si chiude, si scorre, si prende uno strumento o un
// oggetto, o il fuoco lascia il riquadro.
//
// Differenze dal simulatore, coi loro motivi: l'ultimo passo del trascinamento
// torna dal motore dopo il rilascio, quindi la barra aspetta lo stato riletto;
// con `editor.minibar` su «menu» o «off» non c'è; «Cita nella nota» arriva con
// la sua parte (`docs/TODO.md`).
import type { DocSelection } from "../engine/protocol";
import { animate } from "../../../moto";
import { officeIcon, officePopNow } from "../../../kit/office-bar";
import { readBinding } from "../../../ui/commands";
import { onLanguage } from "../../../i18n/strings";
import { openLifetime } from "../../../ui/lifetime";
import { dismissTooltip } from "../../../ui/tooltip";
import type { Disposer, DxPartContext } from "../context";
import { isCollapsed } from "../input/selection";
import type { TextColors } from "./spec";
import type { BarStateSource } from "./state";
import { barText as t, type BarKey } from "./strings";

/** Lo spazio sopra la scelta che fa stare la barra lì; sennò va sotto. */
const ROOM_ABOVE = 48;

export interface MiniDeps {
  readonly source: BarStateSource;
  readonly colors: TextColors;
  editable(): boolean;
  send(command: string): void;
  /** Apre un commento nuovo; assente dove i commenti non hanno un pannello. */
  readonly comment?: () => void;
  /** Il modulo del link, dov'era il suo pulsante. */
  link(at: DOMRect): void;
}

/** Un pulsante: chi è, che comando del motore dà (per sapere se è spento) e che stato mostra premuto. */
interface MiniButton {
  readonly id: string;
  readonly name: BarKey;
  readonly chord?: string;
  readonly icon?: string;
  readonly glyph?: readonly [text: BarKey, cls: string];
  readonly command?: string;
  readonly pressed?: string;
}

const BUTTONS: readonly (MiniButton | "|")[] = [
  { id: "b", name: "bold", chord: "Mod-b", glyph: ["glyph.bold", ""], command: "format.bold", pressed: "bold" },
  { id: "i", name: "italic", chord: "Mod-i", glyph: ["glyph.italic", "of-gl-i"], command: "format.italic", pressed: "italic" },
  { id: "u", name: "underline", chord: "Mod-u", glyph: ["glyph.underline", "of-gl-u"], command: "format.underline", pressed: "underline" },
  "|",
  { id: "hl", name: "mini.hl", icon: "highlighter", command: "format.highlight" },
  { id: "ink", name: "ink", icon: "drop", command: "format.color" },
  "|",
  { id: "cm", name: "comment", chord: "Mod-Alt-m", icon: "comment" },
  { id: "link", name: "link", chord: "Mod-k", icon: "link", command: "insert.link" },
];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, hi));

/** La mini-barra è voluta sul testo scelto: la shell scrive la scelta su `#app`. */
const wantedHere = (root: HTMLElement): boolean => {
  const mode = root.closest<HTMLElement>("#app")?.dataset["minibar"];
  return mode !== "menu" && mode !== "off";
};

export function mountMini(ctx: DxPartContext, deps: MiniDeps): Disposer {
  const { chrome, stage, content, root } = ctx.layers;
  const buttons = deps.comment ? BUTTONS : BUTTONS.filter((item) => item === "|" || item.id !== "cm");
  const life = openLifetime();
  let bar: HTMLElement | null = null;
  // Il mouse ha lasciato una scelta nuova: `before` è quella di prima del
  // gesto, che finché il motore non risponde è ancora quella del riquadro.
  // La voglia dura fino al gesto dopo (un tasto, un clic altrove, il fuoco
  // che esce): un cursore chiuso nel frattempo non la spegne, perché il
  // doppio clic mette prima il cursore e poi chiede la parola.
  let wanted = false;
  let before: DocSelection | null = null;
  let frame = 0;

  const drop = (): void => {
    const el = bar;
    if (!el) return;
    bar = null;
    for (const b of el.querySelectorAll<HTMLElement>("button")) dismissTooltip(b);
    el.remove();
  };
  const off = (): void => {
    wanted = false;
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
    drop();
  };

  const run = (id: string, button: HTMLElement): void => {
    const format = deps.source.read().cmd?.format ?? {};
    if (id === "link") {
      // Il riquadro prende il posto della barra, che se ne va.
      const at = button.getBoundingClientRect();
      off();
      deps.link(at);
    } else if (id === "cm") {
      off();
      deps.comment?.();
    } else if (id === "hl") {
      deps.colors.highlight(format["highlight"] ? "none" : deps.colors.memo.hl);
    } else if (id === "ink") {
      const last = deps.colors.memo.ink;
      const same = String(format["color"] ?? "").toLowerCase() === last.replace("#", "").toLowerCase();
      deps.colors.ink(same ? "" : last);
    } else {
      const item = BUTTONS.find((b) => b !== "|" && b.id === id) as MiniButton | undefined;
      if (item?.command) deps.send(item.command);
    }
  };

  const build = (): HTMLElement => {
    const el = document.createElement("div");
    el.className = "of-mini";
    el.setAttribute("role", "toolbar");
    el.setAttribute("aria-label", t("mini"));
    for (const item of buttons) {
      if (item === "|") {
        const rule = document.createElement("i");
        rule.className = "gsep";
        el.append(rule);
        continue;
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "gb of-b";
      b.dataset["m"] = item.id;
      // Nasce solo dal mouse e vive col fuoco nel testo: da tastiera ci sono il
      // vassoio e le scorciatoie, e Tab non si ferma su una barra che sparirebbe.
      b.tabIndex = -1;
      b.setAttribute("aria-label", t(item.name));
      if (item.glyph) {
        const glyph = document.createElement("span");
        glyph.className = `of-gl ${item.glyph[1]}`.trim();
        glyph.setAttribute("aria-hidden", "true");
        glyph.textContent = t(item.glyph[0]);
        b.append(glyph);
      } else if (item.icon) {
        const icon = officeIcon(item.icon, 16);
        if (icon) b.append(icon);
      }
      b.addEventListener("click", () => {
        if (!b.hasAttribute("data-off") && deps.editable()) run(item.id, b);
      });
      el.append(b);
    }
    // Il fuoco e la scelta restano al documento.
    el.addEventListener("mousedown", (e) => e.preventDefault());
    return el;
  };

  const sync = (el: HTMLElement): void => {
    const cmd = deps.source.read().cmd;
    for (const item of buttons) {
      if (item === "|") continue;
      const b = el.querySelector<HTMLElement>(`[data-m="${item.id}"]`)!;
      const dead = item.command !== undefined && cmd?.disabled.includes(item.command) === true;
      b.toggleAttribute("data-off", dead);
      b.setAttribute("aria-disabled", String(dead));
      const key = item.chord ? readBinding(item.chord) : "";
      b.dataset["tip"] = dead ? `${t(item.name)}: ${t("off.engine")}` : key ? `${t(item.name)}|${key}` : t(item.name);
      if (item.pressed) b.setAttribute("aria-pressed", String(cmd?.format[item.pressed] === true));
    }
  };

  const place = (): void => {
    frame = 0;
    if (!wanted || life.closed) return;
    const selection = ctx.pane.selection();
    if (selection === before) return;
    const s = ctx.state.get();
    const cmd = deps.source.read().cmd;
    // Appena aperto il documento lo stato non è ancora arrivato: non è un no, e la barra lo aspetta.
    if (cmd === null) return;
    if (!deps.editable() || !ctx.pane.focused() || s.tool !== null || s.selectedObject !== null) {
      off();
      return;
    }
    if (isCollapsed(selection)) {
      drop();
      return;
    }
    const first = content.querySelector<HTMLElement>(".dx-sels")?.firstElementChild;
    // Un riquadro del vassoio aperto, una scelta di soli spazi: la barra torna quando c'è di nuovo posto per lei.
    if (!first || cmd.blank || officePopNow() !== null || !wantedHere(root)) {
      drop();
      return;
    }
    const fresh = bar === null;
    const el = bar ?? build();
    if (fresh) {
      bar = el;
      chrome.append(el);
    }
    sync(el);
    const r = first.getBoundingClientRect();
    const b = chrome.getBoundingClientRect();
    const w = el.offsetWidth;
    const up = r.top - b.top > ROOM_ABOVE;
    el.style.left = `${clamp(r.left + r.width / 2 - b.left - w / 2, 8, Math.max(8, b.width - w - 8))}px`;
    el.style.top = `${clamp(up ? r.top - b.top - 42 : r.bottom - b.top + 8, 6, Math.max(6, b.height - 44))}px`;
    if (fresh) animate(el, { from: { opacity: 0, y: up ? 6 : -6, scale: 0.94 }, spring: "snap", fadeRate: 1.5, whenReduced: "none" });
  };
  /** Al prossimo fotogramma, quando la carta ha ridisegnato la scelta. */
  const later = (): void => {
    if (wanted && frame === 0) frame = requestAnimationFrame(place);
  };

  life.listen(stage, "pointerdown", () => {
    off();
    before = ctx.pane.selection();
  });
  life.listen(stage, "pointerup", (e) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    wanted = true;
    // Nasce a stato riletto: prima non si sa se la scelta ha del testo.
    deps.source.refresh();
  });
  // Una scelta che arriva da tastiera o da un comando del vassoio non è del
  // mouse: dopo un clic che non l'ha mostrata, la voglia finisce lì. Con la
  // barra già fuori invece la scelta che cambia la porta con sé.
  const forget = (): void => {
    if (bar === null) off();
  };
  life.listen(root, "keydown", forget);
  life.listen(document, "pointerdown", (e) => {
    if (!(e.target instanceof Node && stage.contains(e.target))) forget();
  }, { capture: true });
  life.listen(ctx.pane.scroller, "scroll", () => {
    // Lo scorrimento ai bordi del trascinamento arriva anche dopo il rilascio: la barra non c'è ancora.
    if (bar) off();
  }, { passive: true });
  life.listen(root, "focusout", (e) => {
    if (e.relatedTarget instanceof Node && !root.contains(e.relatedTarget)) off();
  });
  life.add(deps.source.subscribe(later));
  life.add(ctx.pane.subscribe(() => {
    if (bar) later();
  }));
  life.add(ctx.state.subscribe(later));
  // Con un'altra lingua la barra in vista rinasce con le parole nuove.
  life.add(onLanguage(() => {
    if (!bar) return;
    drop();
    later();
  }));
  life.add(off);
  return () => life.close();
}
