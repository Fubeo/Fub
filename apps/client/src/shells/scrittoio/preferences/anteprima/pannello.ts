// Il pannello dell'anteprima dal vivo (simulatore, `settings-preview.js`,
// «il pannello»: `pvMount`, `pvShow`, `pvPaint`, `pvCap`, `pvFocus`, `pvTry`,
// `pvClock`, `pvPlay`). Accanto alle voci quando c'è posto, in fascia sopra
// quando il foglio è stretto (lo decide la pelle). Mostra la scena della pagina
// o della voce sotto mano, si ridipinge coi valori (comprese le bozze e la
// scelta che il puntatore sta provando) ed evidenzia `item.hl`.
//
// Differenze dall'app:
// - lo stato non è un oggetto globale (`PV`): ogni pagina disegnata ha il suo
//   pannello, e il suo orologio si ferma con lei (`dispose`);
// - la didascalia prende titolo e prosa dalla riga che la pagina ha già
//   disegnato, il valore e il predefinito dalla voce vera;
// - le classi corte del simulatore (`grow`, `idle`, `folded`, `live`)
//   prendono il prefisso `pv-`: l'anatomia vuole hook unici.
import type { SettingEntry } from "../../../../host/contract";
import { t } from "../../../../i18n/strings";
import { placeOf, type LayoutItem } from "../../../../panels/settings-layout";
import { isModified, optionLabel } from "../../../../panels/settings-model";
import { reducedMotion } from "../../../../theme/reduced-motion";
import { icon } from "../../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { setTooltip } from "../../../../ui/tooltip";
import type { PreviewGet } from "./finestrina";
import { getScene, type PreviewValues } from "./scene";
import "./scena-win";
import "../scene/index";

export interface PreviewPanelHandle {
  readonly element: HTMLElement;
  /// I valori nuovi, dopo una scrittura.
  update(entries: readonly SettingEntry[]): void;
  /// La voce sotto mano, o nessuna.
  focus(key: string | null): void;
  /// Un valore in prova senza sceglierlo; `undefined` lo toglie.
  tryValue(key: string, value: unknown): void;
  dispose(): void;
}

const PANELS = new WeakMap<HTMLElement, PreviewPanelHandle>();
/// Ripiegata resta ripiegata finché la finestra è aperta, come nel simulatore.
let folded = false;
/// Il ritardo prima che il puntatore porti una voce nuova nell'anteprima.
const HOVER_DELAY_MS = 90;
/// Il passo dell'orologio dell'anteprima (la griglia, il cursore morbido).
const CLOCK_MS = 1100;

function itemOf(key: string | null): LayoutItem | undefined {
  return key ? placeOf(key)?.item : undefined;
}

function valueLabel(entry: SettingEntry, value: unknown, unit = ""): string {
  const kind = entry.spec.kind;
  if (kind.kind === "choice") {
    const option = kind.options.find((candidate) => candidate.value === value);
    return option ? optionLabel(option) : String(value ?? "");
  }
  if (kind.kind === "toggle") return t(value ? "settings.on" : "settings.off");
  if (kind.kind === "number") return `${String(value)}${unit}`;
  if (Array.isArray(value)) return value.join(", ");
  return String(value ?? "");
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createPreviewPanel(pageScene: string, entries: readonly SettingEntry[]): PreviewPanelHandle {
  const panel = document.createElement("aside");
  panel.className = "set-pv";
  panel.setAttribute("aria-label", t("settings.preview.label"));
  panel.innerHTML =
    `<div class="pv-top"><span class="pv-tag"></span><span class="pv-try" hidden></span><span class="pv-grow"></span><span class="pv-scale"></span>` +
    `<button type="button" class="pv-play" hidden>${icon("play")}<span></span></button>` +
    `<button type="button" class="pv-fold" aria-expanded="true">${icon("caret-up")}</button></div>` +
    `<div class="pv-stage" aria-hidden="true"></div><div class="pv-cap" aria-live="off"></div>`;
  const $ = <T extends HTMLElement>(selector: string): T => panel.querySelector<T>(selector)!;
  const stage = $(".pv-stage");
  const cap = $(".pv-cap");
  const tag = $(".pv-try");
  const scaleEl = $(".pv-scale");
  const play = $<HTMLButtonElement>(".pv-play");
  const fold = $<HTMLButtonElement>(".pv-fold");
  $(".pv-tag").textContent = t("settings.preview.tag");
  tag.textContent = t("settings.preview.try");
  play.querySelector("span")!.textContent = t("settings.preview.play");

  let byKey = new Map(entries.map((entry) => [entry.spec.key, entry]));
  let values: PreviewValues = Object.fromEntries(entries.map((entry) => [entry.spec.key, entry.value]));
  let scene: string | null = null;
  let sceneRoot: HTMLElement | null = null;
  let focusKey: string | null = null;
  let trying: readonly [string, unknown] | null = null;
  let tick = 0;
  let clock = 0;
  let disposed = false;

  const get: PreviewGet = (key) => (trying && trying[0] === key ? trying[1] : values[key]);
  /// La scena di una voce: la sua, o quella della sua pagina (una voce trovata
  /// con la ricerca può stare su un'altra pagina), o quella di adesso.
  const sceneOf = (key: string | null): string | undefined => {
    const place = key ? placeOf(key) : undefined;
    return place ? place.item.scene ?? place.page.scene ?? pageScene : undefined;
  };

  const paintFold = (): void => {
    panel.classList.toggle("pv-folded", folded);
    fold.setAttribute("aria-expanded", String(!folded));
    const label = t(folded ? "settings.preview.unfold" : "settings.preview.fold");
    fold.setAttribute("aria-label", label);
    setTooltip(fold, label);
  };

  const caption = (): void => {
    const item = itemOf(focusKey);
    const entry = focusKey ? byKey.get(focusKey) : undefined;
    if (!item || !entry || !focusKey) {
      tag.hidden = true;
      const idle = document.createElement("p");
      idle.className = "pv-idle";
      idle.textContent = t("settings.preview.idle");
      cap.replaceChildren(idle);
      return;
    }
    const value = get(focusKey);
    const isTrying = trying !== null && trying[0] === focusKey && !same(trying[1], values[focusKey]);
    tag.hidden = !isTrying;
    const row = panel.parentElement?.querySelector<HTMLElement>(`.setting-row[data-setting-key="${CSS.escape(focusKey)}"]`);
    const title = document.createElement("b");
    title.textContent = row?.querySelector(".setting-text > label")?.textContent ?? entry.spec.label;
    const parts: HTMLElement[] = [title];
    if (item.form !== "action") {
      const shown = document.createElement("span");
      shown.className = "pv-val";
      shown.textContent = valueLabel(entry, value, item.unit);
      parts.push(shown);
    }
    const description = row?.querySelector(".setting-description");
    if (description) {
      const prose = document.createElement("p");
      // In fascia stretta l'esempio prende il posto della descrizione.
      if (item.ex) prose.className = "pv-desc-ex";
      prose.append(...[...description.childNodes].map((node) => node.cloneNode(true)));
      parts.push(prose);
    }
    if (item.ex) {
      const io = document.createElement("div");
      io.className = "pv-io";
      const box = (label: string, code: string): HTMLElement => {
        const span = document.createElement("span");
        const small = document.createElement("small");
        small.textContent = label;
        const text = document.createElement("code");
        text.textContent = code;
        span.append(small, text);
        return span;
      };
      const arrow = document.createElement("i");
      arrow.textContent = "→";
      io.append(box(t("settings.preview.write"), item.ex[0]), arrow, box(t("settings.preview.get"), value ? item.ex[1] : item.exOff ?? item.ex[0]));
      parts.push(io);
    }
    if (isModified(entry) && !isTrying) {
      const note = document.createElement("span");
      note.className = "pv-note";
      note.textContent = t("settings.preview.default", { value: valueLabel(entry, entry.spec.kind.default, item.unit) });
      parts.push(note);
    }
    if (item.live || item.restart) {
      const note = document.createElement("span");
      note.className = item.live ? "pv-note pv-note-live" : "pv-note";
      note.textContent = t(item.live ? "settings.preview.live" : "settings.preview.restart");
      parts.push(note);
    }
    cap.replaceChildren(...parts);
  };

  const paint = (): void => {
    if (disposed || !scene || !sceneRoot) return;
    const item = itemOf(focusKey);
    for (const el of stage.querySelectorAll<HTMLElement>("[data-for]")) {
      el.hidden = !focusKey || !(el.dataset.for ?? "").split(" ").includes(focusKey);
    }
    getScene(scene)?.paint(sceneRoot, {
      get,
      focus: focusKey,
      item,
      tick,
      setScale: (scale) => {
        scaleEl.textContent = scale > 0.995 ? t("settings.preview.scale.real") : t("settings.preview.scale", { percent: String(Math.round(scale * 100)) });
      },
    });
    for (const el of stage.querySelectorAll(".pv-hl")) el.classList.remove("pv-hl");
    if (item?.hl && sceneOf(focusKey) === scene) {
      for (const el of stage.querySelectorAll(item.hl)) el.classList.add("pv-hl");
    }
    stage.classList.toggle("pv-quiet", !!item && (sceneOf(focusKey) ?? "none") === "none");
    play.hidden = !item?.play;
    caption();
  };

  const stopClock = (): void => {
    window.clearInterval(clock);
    clock = 0;
  };
  const runClock = (): void => {
    const need = !disposed && !folded && (scene === "griglia" || focusKey === "editor.soft-cursor");
    if (!need) return stopClock();
    if (clock) return;
    clock = window.setInterval(() => {
      if (!panel.isConnected) return stopClock();
      tick++;
      paint();
    }, CLOCK_MS);
  };

  const show = (name: string): void => {
    const target = getScene(name) ? name : "win";
    if (target !== scene || !sceneRoot) {
      scene = target;
      tick = 0;
      panel.dataset.scene = target;
      sceneRoot = getScene(target)!.render();
      stage.replaceChildren(sceneRoot);
      scaleEl.textContent = "";
      if (!reducedMotion() && typeof sceneRoot.animate === "function") sceneRoot.animate([{ opacity: 0 }, { opacity: 1 }], 140);
    }
    paint();
    runClock();
  };

  const focus = (key: string | null): void => {
    if (key === focusKey) return;
    focusKey = key;
    tick = 0;
    const next = sceneOf(key);
    if (next && next !== "none" && next !== scene) show(next);
    else {
      paint();
      runClock();
    }
  };

  const tryValue = (key: string, value: unknown): void => {
    const next = value === undefined ? null : ([key, value] as const);
    if (!trying && !next) return;
    if (trying && next && trying[0] === key && same(trying[1], value)) return;
    trying = next;
    paint();
  };

  const update = (next: readonly SettingEntry[]): void => {
    byKey = new Map(next.map((entry) => [entry.spec.key, entry]));
    values = Object.fromEntries(next.map((entry) => [entry.spec.key, entry.value]));
    paint();
  };

  /// «Riproduci»: il foglio che si apre, col passo scelto per le animazioni.
  const replay = (): void => {
    const sheet = stage.querySelector<HTMLElement>(".pw-sheet");
    if (!sheet || typeof sheet.animate !== "function") return;
    const motion = get("appearance.motion");
    const none = motion === "reduced" || (motion === "system" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    const calm = motion === "calm";
    for (const animation of sheet.getAnimations()) animation.cancel();
    if (none) sheet.animate([{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: 180 });
    else {
      sheet.animate([{ opacity: 0, transform: "translateY(2.2em) scale(0.96)" }, { opacity: 1, transform: "none" }], {
        duration: calm ? 260 : 480,
        easing: calm ? "cubic-bezier(0.2, 0.7, 0.2, 1)" : "cubic-bezier(0.34, 1.56, 0.64, 1)",
      });
    }
  };

  play.addEventListener("click", replay);
  fold.addEventListener("click", () => {
    folded = !folded;
    paintFold();
    runClock();
  });
  // Il foglio in scala segue il riquadro; un carattere arrivato ridisegna.
  // happy-dom non ha `ResizeObserver`: lì il foglio resta alla misura di prima.
  let resize: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    resize = new ResizeObserver(() => {
      if (scene === "foglio" && panel.isConnected) paint();
    });
    resize.observe(stage);
  }
  const own = openLifetime();
  if (document.fonts) {
    own.listen(document.fonts, "loadingdone", () => {
      if (panel.isConnected) paint();
    });
  }

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    stopClock();
    resize?.disconnect();
    own.close();
  };

  const handle: PreviewPanelHandle = { element: panel, update, focus, tryValue, dispose };
  PANELS.set(panel, handle);
  paintFold();
  show(pageScene);
  return handle;
}

/// Il pannello che la pagina disegnata ha adesso, se ne ha uno.
export function previewIn(body: ParentNode): PreviewPanelHandle | undefined {
  const panel = body.querySelector<HTMLElement>(":scope > .set-pv");
  return panel ? PANELS.get(panel) : undefined;
}

/// Mette una pagina nel corpo delle impostazioni: chiude il pannello di prima
/// e dice al corpo se la pagina nuova ne ha uno (`pv-host`, il `has-pv` del
/// simulatore). Una classe e non un `:has(> .set-pv)`: un `:has()` fuori dal
/// soggetto fa ricalcolare lo stile di tutta la pagina a ogni nodo che entra o
/// esce, anche in un disegno di 50.000 oggetti.
export function replaceBody(body: HTMLElement, nodes: readonly Node[]): void {
  previewIn(body)?.dispose();
  body.replaceChildren(...nodes);
  body.classList.toggle("pv-host", previewIn(body) !== undefined);
}

/// Il valore che una scelta sotto il puntatore porterebbe, nel tipo della voce.
function optionValue(entry: SettingEntry | undefined, option: HTMLElement): unknown {
  const raw = option.dataset.choice ?? option.dataset.themeId;
  if (raw === undefined) return undefined;
  if (entry?.spec.kind.kind === "number") return Number(raw);
  return raw;
}

/// Puntatore, fuoco e scrittura dentro la pagina portano le voci
/// nell'anteprima (simulatore, `setHover` e i suoi ascoltatori). Gli
/// ascoltatori stanno sul corpo, che sopravvive ai disegni: il pannello è
/// sempre quello di adesso.
export function bindPreview(body: HTMLElement, lifetime: Lifetime, entryOf: (key: string) => SettingEntry | undefined): void {
  let timer = 0;
  lifetime.add(() => window.clearTimeout(timer));
  const keyOf = (target: EventTarget | null): string | undefined =>
    target instanceof Element ? target.closest<HTMLElement>(".setting-row[data-setting-key]")?.dataset.settingKey : undefined;

  lifetime.listen(body, "pointerover", (event) => {
    const panel = previewIn(body);
    if (!panel) return;
    const key = keyOf(event.target);
    window.clearTimeout(timer);
    if (!key || !placeOf(key)) return;
    const option = (event.target as Element).closest<HTMLElement>("[data-choice], [data-theme-id]");
    const value = option ? optionValue(entryOf(key), option) : undefined;
    const go = (): void => {
      panel.focus(key);
      panel.tryValue(key, value);
    };
    timer = window.setTimeout(go, HOVER_DELAY_MS);
  });
  lifetime.listen(body, "pointerleave", () => {
    window.clearTimeout(timer);
    const panel = previewIn(body);
    if (!panel) return;
    panel.tryValue("", undefined);
  });
  lifetime.listen(body, "focusin", (event) => {
    const key = keyOf(event.target);
    if (!key || !placeOf(key)) return;
    window.clearTimeout(timer);
    previewIn(body)?.focus(key);
  });
  // Un testo mentre si scrive è un valore in prova: si vede prima di salvarlo.
  lifetime.listen(body, "input", (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || field.type === "checkbox" || field.type === "radio") return;
    const key = keyOf(field);
    if (!key) return;
    const entry = entryOf(key);
    previewIn(body)?.tryValue(key, entry?.spec.kind.kind === "number" ? Number(field.value) : field.value);
  });
  lifetime.listen(body, "focusout", (event) => {
    const key = keyOf(event.target);
    if (key) previewIn(body)?.tryValue(key, undefined);
  });
}
