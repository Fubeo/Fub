// Le bozze dei campi e il ripristino del fuoco durante i ridisegni delle
// Impostazioni (`piano/cornice-impostazioni`, T4).
import { t } from "../i18n/strings";

export interface FocusSnapshot {
  controlId: string;
  choice: string | null;
  rowKey: string | null;
  selectionStart: number | null;
  selectionEnd: number | null;
  scrollTop: number | null;
}

export interface Draft {
  id: string;
  value: string;
  base: string;
}

const DRAFT_INPUT_TYPES = new Set(["text", "number", "search", "url", "email"]);

/// I controlli in cui si scrive del testo: le caselle, i numeri, le aree.
export function isDraftControl(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && DRAFT_INPUT_TYPES.has(target.type);
}

/// Chi scrive ha toccato questi controlli: un valore messo dal codice non è
/// una bozza.
export const typedControls = new WeakSet<HTMLInputElement | HTMLTextAreaElement>();

/// Il valore salvato che il controllo mostrava quando è stato disegnato
/// (`saved`), e quello da cui la bozza è partita (`base`).
export const savedValues = new WeakMap<
  HTMLInputElement | HTMLTextAreaElement,
  { saved: string; base: string }
>();

/// Le righe la cui scrittura ha appena avuto un esito: il prossimo ridisegno
/// non porta oltre il loro testo.
export const writtenRows = new Set<string>();

/// Vero mentre il corpo si svuota: un browser che toglie il controllo col
/// fuoco può dargli un `blur`, e quello non è un'uscita di chi scrive.
let replacingBody = false;

export function isReplacingBody(): boolean {
  return replacingBody;
}

export function setReplacingBody(value: boolean): void {
  replacingBody = value;
}

function hasTextSelection(el: Element | null | undefined): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === "text");
}

export function focusSnapshot(scrollEl: HTMLElement, withScroll = true): FocusSnapshot {
  const focused = document.activeElement;
  return {
    controlId: focused instanceof HTMLElement ? focused.id : "",
    choice: focused instanceof HTMLElement ? focused.dataset.choice ?? null : null,
    rowKey:
      focused instanceof HTMLElement
        ? focused.closest("[data-setting-key]")?.getAttribute("data-setting-key") ?? null
        : null,
    selectionStart: hasTextSelection(focused) ? focused.selectionStart : null,
    selectionEnd: hasTextSelection(focused) ? focused.selectionEnd : null,
    scrollTop: withScroll ? scrollEl.scrollTop : null,
  };
}

/// Rimette il focus sullo stesso controllo della stessa riga dopo il rebuild.
export function restoreFocus(
  snapshot: FocusSnapshot,
  bodyEl: HTMLElement,
  scrollEl: HTMLElement,
): void {
  if (snapshot.scrollTop !== null) scrollEl.scrollTop = snapshot.scrollTop;
  if (snapshot.rowKey === null || snapshot.rowKey === "") {
    const own = snapshot.controlId ? bodyEl.querySelector<HTMLElement>(`[id="${snapshot.controlId}"]`) : null;
    if (own && document.activeElement !== own) own.focus({ preventScroll: true });
    return;
  }
  const selector = `[data-setting-key="${snapshot.rowKey}"]`;
  const scope = bodyEl.querySelector(selector);
  const choices = [...(scope?.querySelectorAll<HTMLElement>("[data-choice]") ?? [])];
  const next =
    (snapshot.controlId ? scope?.querySelector<HTMLElement>(`[id="${snapshot.controlId}"]`) : null) ??
    (snapshot.choice !== null ? choices.find((choice) => choice.dataset.choice === snapshot.choice) : null) ??
    scope?.querySelector<HTMLElement>('.setting-control [role="radio"][tabindex="0"]') ??
    scope?.querySelector<HTMLElement>(".setting-control input, .setting-control select, .setting-control button") ??
    scope?.querySelector<HTMLElement>("input, select, button") ??
    null;
  if (next && document.activeElement !== next) next.focus({ preventScroll: true });
  if (
    hasTextSelection(next) &&
    snapshot.selectionStart !== null &&
    snapshot.selectionEnd !== null
  ) {
    try {
      next.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
    } catch {
      // Un tipo di input che non ammette selezione: il focus basta.
    }
  }
}

/// Il testo non salvato dei controlli di adesso sotto `root`, prima che cambi.
export function takeDrafts(root: HTMLElement): Draft[] {
  const drafts: Draft[] = [];
  for (const el of root.querySelectorAll("input, textarea")) {
    if (!isDraftControl(el) || el.id === "" || !typedControls.has(el)) continue;
    const state = savedValues.get(el);
    if (!state || el.value === state.saved) continue;
    const key = el.closest("[data-setting-key]")?.getAttribute("data-setting-key") ?? null;
    if (key !== null && writtenRows.has(key)) continue;
    drafts.push({ id: el.id, value: el.value, base: state.base });
  }
  return drafts;
}

/// Rimette ogni bozza sul controllo nuovo con lo stesso `id`.
export function restoreDrafts(
  drafts: readonly Draft[],
  root: HTMLElement,
  viewParts: WeakSet<Node>,
): void {
  for (const draft of drafts) {
    const el = root.querySelector(`[id="${draft.id}"]`);
    if (!isDraftControl(el)) continue;
    const saved = el.value;
    if (saved === draft.value) continue;
    el.value = draft.value;
    savedValues.set(el, { saved, base: draft.base });
    typedControls.add(el);
    if (el instanceof HTMLInputElement) keepConfirmGesture(el);
    if (saved !== draft.base) showSavedChanged(el, viewParts);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/// Il valore salvato di ogni controllo appena disegnato sotto `root` che non
/// porta già una bozza.
export function rememberSavedValues(root: HTMLElement): void {
  for (const el of root.querySelectorAll("input, textarea")) {
    if (isDraftControl(el) && !savedValues.has(el)) savedValues.set(el, { saved: el.value, base: el.value });
  }
}

function keepConfirmGesture(el: HTMLInputElement): void {
  let changed = false;
  el.addEventListener("change", () => {
    changed = true;
  });
  const settle = () => {
    if (changed || replacingBody || !el.isConnected || el.disabled) return;
    if (el.value === savedValues.get(el)?.saved) return;
    changed = true;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  el.addEventListener("blur", settle);
  el.addEventListener("keyup", (event) => {
    if (event.key === "Enter") settle();
  });
}

export function showSavedChanged(
  el: HTMLInputElement | HTMLTextAreaElement,
  viewParts: WeakSet<Node>,
): void {
  const note = document.createElement("div");
  note.className = "setting-source";
  note.textContent = t("settings.draft.saved_changed");
  viewParts.add(note);
  note.id = `${el.id}-changed`;
  note.setAttribute("role", "status");
  const text = el.closest("[data-setting-key]")?.querySelector(".setting-text");
  if (text) text.append(note);
  else el.insertAdjacentElement("afterend", note);
  const existing = el.getAttribute("aria-describedby");
  el.setAttribute("aria-describedby", [note.id, ...(existing ? [existing] : [])].join(" "));
}

/// La riga tenuta perché ci si sta scrivendo: il valore salvato che la sua
/// bozza ora contraddice si ricorda, e se è cambiato da fuori una riga lo dice.
export function noteSavedValues(
  rowEl: HTMLElement,
  fresh: HTMLElement,
  drafts: readonly Draft[],
  viewParts: WeakSet<Node>,
): void {
  for (const draft of drafts) {
    const el = rowEl.querySelector(`[id="${draft.id}"]`);
    const now = fresh.querySelector(`[id="${draft.id}"]`);
    if (!isDraftControl(el) || !isDraftControl(now)) continue;
    savedValues.set(el, { saved: now.value, base: draft.base });
    if (now.value !== draft.base && !document.getElementById(`${el.id}-changed`)) {
      showSavedChanged(el, viewParts);
    }
  }
}
