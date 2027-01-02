// Il campo nascosto che tiene il fuoco del documento (T24, da `dxImeWire` del prototipo): i tasti, le
// intenzioni (`beforeinput`: lettere, dettatura, tastiere a schermo), la composizione dell'IME. Il campo
// resta vuoto: il paragrafo del cursore sta nel motore, e il client non lo ha (il prototipo ce lo copiava
// per dare il contesto all'IME e alla dettatura).
import { t } from "../../../i18n/strings";
import { composingKey } from "../../../kit/ime";
import { TAB_EXIT_MS, watchTabFocus } from "../../core/tab-exit";
import type { Disposer, DxPartContext } from "../context";
import { inputAction, keyAction, type InputAction } from "./keys";
import { isCollapsed } from "./selection";
import { isTab } from "../../../kit/sign-key";

export interface ImeDeps {
  /** Esegue un'azione; `true` se l'ha presa. */
  run(action: InputAction): boolean;
  /** Toglie ciò che è scelto; falso se il motore lo rifiuta. */
  clear(): Promise<boolean>;
  /** I px di una pagina di scorrimento, per la Lettura. */
  page(): number;
}

/** I tasti che non ritirano l'uscita concessa da Esc: Esc, Tab e i modificatori. */
const TAB_EXIT_KEEPS: ReadonlySet<string> = new Set(["Escape", "Tab", "Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

export function mountIme(ctx: DxPartContext, deps: ImeDeps): Disposer {
  const ime = ctx.layers.ime;
  const pre = ctx.layers.content.querySelector<HTMLElement>(".dx-pre");
  let composing = false;
  /** Il testo scelto che la composizione ha sostituito; `null` se non c'era. */
  let cleared: Promise<boolean> | null = null;
  // L'uscita da tastiera, come nel testo di una nota (`core/tab-exit.ts`): Esc concede per due secondi il
  // Tab (e Maiusc+Tab) che porta il fuoco fuori dal documento, e lo dice al lettore di schermo; un tasto
  // qualunque dopo la ritira. Con `editor.tab-focus` acceso Tab esce sempre e nel testo non rientra.
  let tabLeaves = 0;
  let tabFocus = false;
  const said = document.createElement("span");
  said.className = "sr-only";
  said.setAttribute("role", "status");
  ime.after(said);
  const stopTabFocus = watchTabFocus((on) => {
    tabFocus = on;
  });
  const armTabExit = (): void => {
    if (tabFocus) return;
    tabLeaves = Date.now() + TAB_EXIT_MS;
    // Una frase uguale alla precedente si rilegge: cambia di uno spazio.
    const text = t("editor.tab_exit");
    said.textContent = said.textContent === text ? `${text} ` : text;
  };

  const sync = (): void => {
    const s = ctx.state.get();
    ime.setAttribute("aria-readonly", String(s.readonly || s.mode === "lettura"));
  };

  const onKey = (e: KeyboardEvent): void => {
    if (composingKey(e)) return;
    if (isTab(e) && !e.ctrlKey && !e.metaKey && !e.altKey && (tabFocus || Date.now() <= tabLeaves)) return;
    if (!TAB_EXIT_KEEPS.has(e.key)) tabLeaves = 0;
    const stop = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    // Prima i livelli aperti sopra il testo (un menu, la ricerca, l'oggetto scelto).
    if (ctx.keys.dispatch(e)) {
      stop();
      return;
    }
    const s = ctx.state.get();
    if (e.key === "Escape") {
      if (!ctx.escapeLeaves && s.selectedObject === null && !s.hf && s.tool === null) armTabExit();
      return;
    }
    const action = keyAction(e, s.mode === "lettura", deps.page());
    // Annulla e Ripeti si fermano qui anche quando non c'è niente da annullare: altrimenti la scorciatoia
    // di tutta l'app li prenderebbe per il campo di testo.
    if (action && (deps.run(action) || action.kind === "undo")) stop();
  };

  const onBeforeInput = (e: InputEvent): void => {
    const data = e.data ?? e.dataTransfer?.getData("text/plain") ?? null;
    const action = inputAction(e.inputType, data);
    if (action === undefined) return;
    e.preventDefault();
    if (action) deps.run(action);
  };

  const showPre = (text: string): void => {
    if (!pre) return;
    pre.hidden = text === "" && !composing;
    pre.textContent = text;
  };
  const onCompStart = (): void => {
    // La composizione sostituisce ciò che è scelto, come una lettera.
    cleared = isCollapsed(ctx.pane.selection()) ? null : deps.clear();
    composing = true;
    if (pre) {
      pre.style.cssText = ime.style.cssText;
      pre.hidden = false;
    }
  };
  const onCompUpdate = (e: CompositionEvent): void => showPre(e.data ?? "");
  const onCompEnd = (e: CompositionEvent): void => {
    composing = false;
    showPre("");
    if (pre) pre.hidden = true;
    ime.value = "";
    const { data } = e;
    if (!data) return;
    // Se ciò che era scelto non si è tolto, il testo non va altrove.
    deps.run({ kind: "cmd", command: "text.insert", params: { text: data }, edit: true, ...(cleared ? { onlyIf: cleared } : {}) });
  };
  const onBlur = (): void => {
    tabLeaves = 0;
  };

  ime.addEventListener("keydown", onKey);
  ime.addEventListener("beforeinput", onBeforeInput);
  ime.addEventListener("compositionstart", onCompStart);
  ime.addEventListener("compositionupdate", onCompUpdate);
  ime.addEventListener("compositionend", onCompEnd);
  ime.addEventListener("blur", onBlur);
  const stopState = ctx.state.subscribe((now, before) => {
    if (now.readonly !== before.readonly || now.mode !== before.mode) sync();
  });
  sync();
  return () => {
    stopState();
    stopTabFocus();
    said.remove();
    ime.removeEventListener("keydown", onKey);
    ime.removeEventListener("beforeinput", onBeforeInput);
    ime.removeEventListener("compositionstart", onCompStart);
    ime.removeEventListener("compositionupdate", onCompUpdate);
    ime.removeEventListener("compositionend", onCompEnd);
    ime.removeEventListener("blur", onBlur);
  };
}
