// Foglietti nota sulle pagine PDF: posa, apertura in lettura/modifica, colore, ritiro se vuoti (T23).
// Portato da `PLAN-ui/src/pdf-tools.js` (righe 558-611).
import { t } from "../../i18n/strings";
import { animate } from "../../moto/animate";
import { motionLevel } from "../../moto/level";
import { keepFieldHistory } from "../../ui/field-history";
import { iconEl } from "../../ui/icons";
import { notify } from "../../ui/notify";
import { PDF_NOTE, PDF_NOTE_COLOR_ATTR, type PdfNoteColorIt } from "./annotations";
import { chooseHand, PDF_HAND } from "./hand";
import { pageX } from "./layout";
import { goToPage } from "./pages";
import type { Lifetime } from "../../ui/lifetime";
import { declareField } from "../../state/open-fields";
import type { PdfViewState } from "./state";
import { topMark, type PdfPointHit, type PdfToolContext } from "./tools/context";

const NOTE_COLORS: readonly (readonly [PdfNoteColorIt, "pen_case.note_color.yellow" | "pen_case.note_color.mint" | "pen_case.note_color.pink" | "pen_case.note_color.blue" | "pen_case.note_color.lilac" | "pen_case.note_color.peach"])[] = [
  ["giallo", "pen_case.note_color.yellow"],
  ["menta", "pen_case.note_color.mint"],
  ["rosa", "pen_case.note_color.pink"],
  ["azzurro", "pen_case.note_color.blue"],
  ["lilla", "pen_case.note_color.lilac"],
  ["pesca", "pen_case.note_color.peach"],
];

interface OpenNoteState {
  readonly el: HTMLDivElement;
  readonly page1Based: number;
  readonly id: string;
  /// Appena posato, e ancora soltanto nostro: chiuso vuoto se ne va. Con
  /// parole arrivate da un'altra parte è un foglietto come gli altri (`follow`).
  fresh: boolean;
  /// Il testo e il colore che il file aveva l'ultima volta che il foglietto li
  /// ha presi: un cambio arrivato da fuori li porta avanti se qui non si è
  /// scritto (`follow`).
  initialText: string;
  initialColor: PdfNoteColorIt;
  color: PdfNoteColorIt;
  textarea: HTMLTextAreaElement | null;
  /// La chiusura si è fermata qui perché il file non l'ha preso: Esc non lo
  /// riscrive, lascia il testo di prima.
  refused: boolean;
  stop: () => void;
}

const OPEN_NOTES = new WeakMap<PdfViewState, OpenNoteState>();

/// Il testo e il colore scritti in un foglietto che il file non ha ancora (il
/// PDF bloccato dal guscio, una scrittura in volo o rifiutata): restano qui, per
/// vista e per segno, finché un salvataggio riesce. Così chiudere un
/// foglietto durante un blocco non butta quello che si è scritto.
interface NoteDraft {
  readonly page: number;
  readonly fresh: boolean;
  readonly text: string;
  readonly color: PdfNoteColorIt;
  /// Il testo e il colore che il file aveva quando si è cominciato a scrivere.
  readonly was: string;
  readonly wasColor: PdfNoteColorIt;
}
const NOTE_DRAFTS = new WeakMap<PdfViewState, Map<string, NoteDraft>>();

function keepDraft(state: PdfViewState, id: string, draft: NoteDraft): void {
  let drafts = NOTE_DRAFTS.get(state);
  if (!drafts) NOTE_DRAFTS.set(state, (drafts = new Map()));
  drafts.set(id, draft);
}

/// L'ultimo testo scritto da questa vista in ogni foglietto: ritrovarlo nel file
/// non è un cambio fatto altrove.
const OWN_TEXTS = new WeakMap<PdfViewState, Map<string, string>>();

/// Il testo da scrivere: quello della bozza, o tutti e due se intanto il
/// foglietto ha preso altre parole da un altro riquadro o programma.
function bothTexts(state: PdfViewState, id: string, draft: NoteDraft, now: string): string {
  if (draft.text === draft.was) return now;
  const known = now === draft.was || now === draft.text || now === OWN_TEXTS.get(state)?.get(id);
  if (known || now.trim() === "") return draft.text;
  return draft.text.trim() === "" ? now : `${now}\n\n${draft.text}`;
}

/// Una bozza che non può più entrare nel file lo dice, una volta, e ridice il
/// testo: intero, perché l'avviso e il suo storico sono l'unico posto da cui
/// copiarlo.
function giveUp(state: PdfViewState, draft: Pick<NoteDraft, "text" | "was">, reason: string): void {
  const doc = state.title;
  const words = draft.text.trim() !== "" && draft.text !== draft.was;
  notify(words ? t("pdf.ann.lost_text", { doc, text: draft.text, reason }) : t("pdf.ann.lost", { doc, reason }), "guasto");
}

const markIsThere = (state: PdfViewState, page: number, id: string): boolean =>
  state.annotations?.store.items(page).some((mark) => mark.id === id) ?? false;

/// Le bozze tenute da parte il cui foglietto non c'è più.
function dropOrphans(state: PdfViewState): void {
  const drafts = NOTE_DRAFTS.get(state);
  for (const [id, draft] of [...(drafts ?? [])]) {
    // Una che si sta scrivendo toglie e rimette il suo segno; quella del
    // foglietto aperto la dice lui.
    if (SAVING.has(draft) || OPEN_NOTES.get(state)?.id === id || markIsThere(state, draft.page, id)) continue;
    drafts!.delete(id);
    giveUp(state, draft, t("pdf.ann.lost_note"));
  }
}

/// Il segno del foglietto aperto non c'è più: tolto da un altro foglio, o col suo file.
function dropOpen(state: PdfViewState): void {
  const open = OPEN_NOTES.get(state);
  if (!open) return;
  const kept = NOTE_DRAFTS.get(state)?.get(open.id);
  // Se la bozza di questo foglietto si sta scrivendo, `complete` toglie e
  // rimette il segno nello stesso giro sincrono: il foglietto non è sparito.
  if (kept && SAVING.has(kept)) return;
  NOTE_DRAFTS.get(state)?.delete(open.id);
  closeNote(state, true);
  const draft = open.textarea && changed(open) ? { text: open.textarea.value, was: open.initialText } : kept;
  if (draft) giveUp(state, draft, t("pdf.ann.lost_note"));
}

/// La vista se ne va, e le bozze con lei: chi può si scrive, delle altre si dice.
export function leaveNotes(state: PdfViewState): void {
  closeNote(state);
  dropOrphans(state);
  for (const [id, draft] of [...(NOTE_DRAFTS.get(state) ?? [])]) {
    const locked = state.annotations?.store.isLocked() ?? false;
    void saveDraft(state, id, draft)
      .catch(() => false)
      .then((saved) => {
        // `delete` dice se la bozza c'era ancora: un altro giro può averla già detta.
        if (!saved && NOTE_DRAFTS.get(state)?.delete(id)) giveUp(state, draft, t(locked ? "pdf.ann.lost_locked" : "pdf.ann.lost_file"));
      });
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/// Un segno così lontano dalla finestra che il suo foglietto non ha più dove stare.
function isFar(state: PdfViewState, y: number, zp: number): boolean {
  const ch = state.ch || state.els.stage.clientHeight || 600;
  return y + PDF_NOTE * zp < -ch * 0.5 || y > ch * 1.5;
}

/// Porta in vista la pagina di un segno lontano, o il suo foglietto si
/// richiuderebbe appena aperto.
function bringNear(state: PdfViewState, page: number, id: string): void {
  const box = state.layout.pages[page - 1];
  const size = state.doc.pages[page - 1];
  const mark = state.annotations?.store.items(page).find((m) => m.id === id);
  if (!box || !size?.[0] || !mark) return;
  const zp = box.width / size[0];
  if (isFar(state, box.top + (mark.y ?? 0) * zp - state.els.scroll.scrollTop, zp)) goToPage(state, page, mark.y ?? 0);
}

function placeNote(state: PdfViewState, open: OpenNoteState): void {
  const store = state.annotations?.store;
  const mark = store?.items(open.page1Based).find((m) => m.id === open.id);
  if (!mark) {
    dropOpen(state);
    return;
  }
  const idx = open.page1Based - 1;
  const box = state.layout.pages[idx];
  const size = state.doc.pages[idx];
  if (!box || !size || !size[0]) return;
  const zp = box.width / size[0];
  const x = pageX(state.layout, idx, state.cw) + (mark.x ?? 0) * zp - state.els.scroll.scrollLeft;
  const y = box.top + (mark.y ?? 0) * zp - state.els.scroll.scrollTop;
  const ch = state.ch || state.els.stage.clientHeight || 600;
  const cw = state.cw || state.els.stage.clientWidth || 800;
  if (isFar(state, y, zp)) {
    closeNote(state, false);
    return;
  }
  const w = open.el.offsetWidth || 232;
  const h = open.el.offsetHeight || 204;
  const bar = state.mode === "edit" ? 60 : 8;
  const padL = PDF_HAND.side === "sinistra" ? bar : 8;
  const padR = PDF_HAND.side === "destra" ? bar : 8;
  // A destra del segno se ci sta, altrimenti a sinistra (come il simulatore).
  const s = PDF_NOTE * zp;
  const right = x + s + 8 + w <= cw - padR || x - 8 - w < padL;
  const left = clamp(right ? x + s + 8 : x - 8 - w, padL, Math.max(padL, cw - w - padR));
  const top = clamp(y - 4, 8, Math.max(8, ch - h - 8));
  open.el.style.setProperty("left", `${Math.round(left)}px`);
  open.el.style.setProperty("top", `${Math.round(top)}px`);
  // Il foglietto si apre dal suo segno: l'origine delle trasformazioni sta al centro del segno.
  open.el.style.setProperty(
    "transform-origin",
    `${(x + s / 2 - Math.round(left)).toFixed(1)}px ${(y + s / 2 - Math.round(top)).toFixed(1)}px`,
  );
}

/// C'è un foglietto aperto su questa vista?
export function noteIsOpen(state: PdfViewState): boolean {
  return OPEN_NOTES.has(state);
}

/// Le bozze che si stanno scrivendo.
const SAVING = new WeakMap<NoteDraft, Promise<boolean>>();

/// Scrive una bozza; `false` se il file non l'ha presa, e la bozza resta. Una
/// già partita non si riscrive: si aspetta quella.
function saveDraft(state: PdfViewState, id: string, draft: NoteDraft): Promise<boolean> {
  const existing = SAVING.get(draft);
  if (existing) return existing;
  // La bozza deve entrare in `SAVING` prima che `writeDraft` inizi: fino al
  // primo `await`, `complete` toglie e rimette il segno nello stesso giro
  // sincrono, e l'ascolto `ann` controlla `SAVING` subito in `dropOrphans`.
  let resolve!: (saved: boolean) => void;
  let reject!: (error: unknown) => void;
  const saving = new Promise<boolean>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // I chiamanti con `void saveDraft(...)` non ascoltano un rifiuto; chi fa `await` lo riceve comunque.
  void saving.catch(() => {});
  SAVING.set(draft, saving);
  const finish = (saved: boolean): void => {
    SAVING.delete(draft);
    if (saved || markIsThere(state, draft.page, id)) return;
    if (OPEN_NOTES.get(state)?.id === id) dropOpen(state);
    else dropOrphans(state);
  };
  void writeDraft(state, id, draft).then(
    (saved) => {
      finish(saved);
      resolve(saved);
    },
    (error: unknown) => {
      finish(false);
      reject(error);
    },
  );
  return saving;
}

async function writeDraft(state: PdfViewState, id: string, draft: NoteDraft): Promise<boolean> {
  if (!state.annotations?.store.writable()) return false;
  const mark = state.annotations.store.items(draft.page).find((each) => each.id === id);
  if (!mark) return false;
  const now = mark.text ?? "";
  const text = bothTexts(state, id, draft, now);
  const met = text !== draft.text;
  // Il colore scelto altrove resta, se qui non lo si è cambiato.
  const patch = { text, c: draft.color === draft.wasColor ? mark.c : draft.color };
  let own = OWN_TEXTS.get(state);
  if (!own) OWN_TEXTS.set(state, (own = new Map()));
  own.set(id, text);
  // Il testo e il colore di un foglietto nuovo sono parte della sua nascita:
  // annullando se ne va intero. Con parole d'altri dentro non è più solo nostro.
  const saved = text === now && patch.c === mark.c
    ? true
    : await (draft.fresh && !met
      ? state.annotations.complete(draft.page, id, patch)
      : state.annotations.set(draft.page, [{ id, patch }]));
  if (saved && met && draft.text !== draft.was && draft.text.trim() !== "") notify(t("pdf.ann.both_texts", { doc: state.title }));
  const drafts = NOTE_DRAFTS.get(state);
  if (saved && drafts?.get(id) === draft) drafts.delete(id);
  return saved;
}

/// Il foglietto aperto ha un testo o un colore che il file non ha.
function changed(open: OpenNoteState): boolean {
  return open.textarea !== null && (open.textarea.value !== open.initialText || open.color !== open.initialColor);
}

/// Ciò che i foglietti tengono, per chi porta via la pagina: scrive come
/// chiudendoli. Uno che il file rifiuta si riapre col suo testo.
function declareNotes(state: PdfViewState, life: Lifetime): void {
  life.add(declareField({
    name: () => state.title,
    at: () => state.els.root,
    holds: () => {
      const open = OPEN_NOTES.get(state);
      return (open !== undefined && changed(open)) || (NOTE_DRAFTS.get(state)?.size ?? 0) > 0;
    },
    text: () => {
      const open = OPEN_NOTES.get(state);
      const drafts = [...(NOTE_DRAFTS.get(state) ?? [])].map(([id, { text, color }]) => [id, text, color]);
      if (open?.textarea && changed(open)) drafts.push([open.id, open.textarea.value, open.color]);
      return JSON.stringify(drafts);
    },
    commit: async () => {
      closeNote(state);
      for (const id of [...(NOTE_DRAFTS.get(state)?.keys() ?? [])]) {
        let tried: NoteDraft | undefined;
        for (let draft = NOTE_DRAFTS.get(state)?.get(id); draft && draft !== tried; draft = NOTE_DRAFTS.get(state)?.get(id)) {
          tried = draft;
          // Il foglietto tolto da un'altra parte non ha più dove scrivere.
          if (!markIsThere(state, draft.page, id)) {
            dropOrphans(state);
            break;
          }
          if (await saveDraft(state, id, draft)) continue;
          // Intanto la bozza non c'è più o cambia: si guarda cosa resta.
          if (NOTE_DRAFTS.get(state)?.get(id) !== draft) continue;
          bringNear(state, draft.page, id);
          openNote(state, draft.page, id, draft.fresh);
          const open = OPEN_NOTES.get(state);
          if (open) {
            open.refused = true;
            // In sola lettura non c'è un campo: il fuoco va al foglietto, che
            // risponde a Esc.
            if (!open.textarea) {
              open.el.tabIndex = -1;
              open.el.focus({ preventScroll: true });
            }
          }
          throw new Error(t("document.held_refused"));
        }
      }
    },
  }));
}

export function closeNote(state: PdfViewState, skipSave = false): void {
  const open = OPEN_NOTES.get(state);
  if (!open) return;
  OPEN_NOTES.delete(state);
  open.stop();
  // Togliere il foglietto col fuoco dentro lascerebbe la tastiera a nessuno.
  const focused = open.el.contains(document.activeElement);
  open.el.remove();
  if (focused) state.els.scroll.focus({ preventScroll: true });

  if (skipSave || !state.annotations) return;
  // Senza campo vale la bozza o ciò che il file ha ora: il testo dell'apertura può essere vecchio.
  const stored = state.annotations.store.items(open.page1Based).find((m) => m.id === open.id)?.text ?? "";
  const nextText = open.textarea ? open.textarea.value : (NOTE_DRAFTS.get(state)?.get(open.id)?.text ?? stored);
  if (open.fresh && nextText.trim() === "" && stored.trim() === "") {
    NOTE_DRAFTS.get(state)?.delete(open.id);
    void state.annotations.retract(open.page1Based, open.id);
    return;
  }
  // Un foglietto in sola lettura non ha cambiato niente: la bozza, se c'è, resta.
  if (!open.textarea) return;
  if (changed(open)) {
    const draft: NoteDraft = { page: open.page1Based, fresh: open.fresh, text: nextText, color: open.color, was: open.initialText, wasColor: open.initialColor };
    // Col PDF bloccato la scrittura sarebbe rifiutata: il testo resta da parte.
    keepDraft(state, open.id, draft);
    void saveDraft(state, open.id, draft);
  } else {
    NOTE_DRAFTS.get(state)?.delete(open.id);
  }
}

export function openNote(state: PdfViewState, page1Based: number, id: string, fresh = false): void {
  closeNote(state);
  const store = state.annotations?.store;
  const mark = store?.items(page1Based).find((m) => m.id === id);
  if (!mark) return;

  const edit = state.mode === "edit" && (store?.writable() ?? false);
  const storedColor = (mark.c as PdfNoteColorIt) || "giallo";
  // Un testo scritto e non ancora preso dal file riparte da dov'era.
  const draft = NOTE_DRAFTS.get(state)?.get(id);
  if (!draft) OWN_TEXTS.get(state)?.delete(id);
  const initialText = draft?.was ?? mark.text ?? "";
  // Un foglietto nuovo non ancora preso dal file resta nuovo anche se chi riapre non lo sa.
  const isFresh = fresh || (draft?.fresh ?? false);
  const color = draft?.color ?? storedColor;
  const shownText = draft?.text ?? initialText;
  const showColor = (c: PdfNoteColorIt): void => {
    el.setAttribute(PDF_NOTE_COLOR_ATTR, c);
    for (const each of el.querySelectorAll<HTMLButtonElement>("[data-c]")) each.setAttribute("aria-pressed", String(each.dataset.c === c));
  };

  const el = document.createElement("div");
  el.className = "pdk-note";
  el.setAttribute(PDF_NOTE_COLOR_ATTR, color);
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", t("pen_case.note.dialog", { n: page1Based }));

  // Intestazione `.pdk-nh`
  const header = document.createElement("div");
  header.className = "pdk-nh";
  const pageSpan = document.createElement("span");
  pageSpan.textContent = t("pen_case.note.page", { n: page1Based });
  header.append(pageSpan);

  let delBtn: HTMLButtonElement | null = null;
  if (edit) {
    delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "pdk-nb";
    delBtn.dataset.pdkNote = "del";
    delBtn.setAttribute("aria-label", t("pen_case.note.delete"));
    const trash = iconEl("trash");
    if (trash) delBtn.append(trash);
    delBtn.addEventListener("click", () => {
      NOTE_DRAFTS.get(state)?.delete(id);
      closeNote(state, true);
      if (open.fresh) void state.annotations?.retract(page1Based, id);
      else void state.annotations?.del(page1Based, new Set([id]));
      state.els.scroll.focus({ preventScroll: true });
    });
    header.append(delBtn);
  }

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pdk-nb";
  closeBtn.dataset.pdkNote = "close";
  closeBtn.setAttribute("aria-label", t("pen_case.note.close"));
  const closeSvg = iconEl("close");
  if (closeSvg) closeBtn.append(closeSvg);
  closeBtn.addEventListener("click", () => {
    closeNote(state);
    state.els.scroll.focus({ preventScroll: true });
  });
  header.append(closeBtn);
  el.append(header);

  let textarea: HTMLTextAreaElement | null = null;
  let grow = (): void => {};
  if (edit) {
    textarea = document.createElement("textarea");
    textarea.rows = 1;
    textarea.placeholder = t("pen_case.note.placeholder");
    textarea.setAttribute("aria-label", t("pen_case.note.text_label"));
    textarea.spellcheck = false;
    textarea.value = shownText;
    el.append(textarea);
    // Cresce col testo fino a 260 px, poi scorre (come il simulatore).
    const area = textarea;
    grow = (): void => {
      area.style.height = "auto";
      area.style.height = `${Math.min(260, area.scrollHeight)}px`;
      const cur = OPEN_NOTES.get(state);
      if (cur) placeNote(state, cur);
    };
    area.addEventListener("input", () => {
      // Ci si torna a scrivere: Esc lo salva, come sempre.
      const cur = OPEN_NOTES.get(state);
      if (cur) cur.refused = false;
      grow();
    });
    queueMicrotask(grow);

    const footer = document.createElement("div");
    footer.className = "pdk-nf";
    footer.setAttribute("role", "group");
    footer.setAttribute("aria-label", t("pen_case.note.color_group"));
    for (const [c, key] of NOTE_COLORS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pdk-nc";
      btn.dataset.c = c;
      btn.setAttribute(PDF_NOTE_COLOR_ATTR, c);
      btn.setAttribute("aria-pressed", String(c === color));
      btn.setAttribute("aria-label", t(key));
      btn.addEventListener("click", (e) => {
        const cur = OPEN_NOTES.get(state);
        if (!cur) return;
        cur.color = c;
        // Il colore scelto è anche quello del prossimo foglietto.
        chooseHand({ style: { note: { c } } });
        showColor(c);
        // Col mouse si torna a scrivere; dalla tastiera si resta sui colori.
        if (e.detail && textarea) textarea.focus({ preventScroll: true });
      });
      footer.append(btn);
    }
    el.append(footer);
  }
  const body = edit ? null : document.createElement("div");
  const showBody = (text: string): void => {
    if (!body) return;
    body.className = text ? "pdk-nt" : "pdk-nt none";
    body.textContent = text || t("pen_case.note.empty");
  };
  if (body) {
    showBody(shownText);
    el.append(body);
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (OPEN_NOTES.get(state)?.refused) {
        NOTE_DRAFTS.get(state)?.delete(id);
        closeNote(state, true);
        if (open.fresh) void state.annotations?.retract(page1Based, id);
      } else {
        closeNote(state);
      }
      state.els.scroll.focus({ preventScroll: true });
    } else {
      // Gli altri tasti restano al foglietto: Spazio su un colore non scorre il PDF.
      keepFieldHistory(e);
      e.stopPropagation();
    }
  };
  el.addEventListener("keydown", onKeyDown);

  const onScroll = (): void => {
    const cur = OPEN_NOTES.get(state);
    if (cur) placeNote(state, cur);
  };
  state.els.scroll.addEventListener("scroll", onScroll, { passive: true });

  // Un blocco arrivato a foglietto aperto lo rende di sola lettura senza
  // toglierne il testo; lo sblocco lo rende di nuovo scrivibile.
  const lockable: HTMLButtonElement[] = [...el.querySelectorAll<HTMLButtonElement>(".pdk-nc")];
  if (delBtn) lockable.push(delBtn);
  const applyLock = (): void => {
    if (!textarea) return;
    const readOnly = !(state.annotations?.store.writable() ?? false);
    if (textarea.readOnly === readOnly) return;
    textarea.readOnly = readOnly;
    for (const btn of lockable) btn.disabled = readOnly;
  };
  /// Il foglietto cambiato altrove: ciò che qui non si è toccato lo segue. Un
  /// testo a metà resta com'è, e alla chiusura i due si tengono (`bothTexts`).
  const follow = (): void => {
    const now = state.annotations?.store.items(page1Based).find((each) => each.id === id);
    if (!now || OPEN_NOTES.get(state) !== open || NOTE_DRAFTS.get(state)?.has(id)) return;
    const text = now.text ?? "";
    if (text.trim() !== "") open.fresh = false;
    if (!textarea || textarea.value === open.initialText || textarea.value === text) {
      if (textarea && textarea.value !== text) {
        const at = textarea.selectionStart;
        textarea.value = text;
        textarea.setSelectionRange(at, at);
        grow();
      }
      open.initialText = text;
      showBody(text);
    }
    const c = (now.c as PdfNoteColorIt) || "giallo";
    if (open.color === open.initialColor || open.color === c) {
      if (open.color !== c) showColor((open.color = c));
      open.initialColor = c;
    }
  };
  const stopAnn = state.onEvent("ann", () => {
    if (!markIsThere(state, page1Based, id)) return dropOpen(state);
    applyLock();
    follow();
  });

  const open: OpenNoteState = {
    el,
    page1Based,
    id,
    fresh: isFresh,
    initialText,
    initialColor: draft?.wasColor ?? storedColor,
    color,
    textarea,
    refused: false,
    stop: () => {
      el.removeEventListener("keydown", onKeyDown);
      state.els.scroll.removeEventListener("scroll", onScroll);
      stopAnn();
    },
  };

  OPEN_NOTES.set(state, open);
  state.els.stage.append(el);
  placeNote(state, open);
  // Nasce dal segno raddrizzandosi, con la molla Scatto (`pdkNoteOpen` del simulatore, pdf-tools.js 575).
  if (motionLevel() !== "reduced") animate(el, { from: { opacity: 0, scale: 0.86, rotate: -3 }, spring: "snap" });
  if (textarea) textarea.focus({ preventScroll: true });
}

/// Un clic su un foglietto lo riapre, anche in Lettura (`.pdk-n` riceve il
/// puntatore fuori da Modifica): il foglietto chiuso non resta muto.
export function installNoteClicks(state: PdfViewState, life: Lifetime): void {
  declareNotes(state, life);
  life.add(state.onEvent("ann", () => dropOrphans(state)));
  const onClick = (e: MouseEvent): void => {
    if (state.mode === "edit") return;
    const g = (e.target as Element | null)?.closest?.<SVGGElement>(".pdk-n[data-id]");
    const id = g?.getAttribute("data-id");
    if (!g || !id) return;
    for (const rec of state.pages.values()) {
      if (!rec.el.contains(g)) continue;
      e.preventDefault();
      openNote(state, rec.i + 1, id);
      return;
    }
  };
  life.listen(state.els.scroll, "click", onClick);
  // In Visualizzazione un clic altrove chiude il foglietto aperto; in Modifica lo fa lo strumento.
  life.listen(state.els.root, "pointerdown", (e) => {
    if (state.mode !== "edit" && !(e.target as Element | null)?.closest?.(".pdk-note, .pdk-n")) closeNote(state);
  }, { capture: true });
}

/// Posa un foglietto alla coordinata cliccata (strumento Nota, T23).
export function down(ctx: PdfToolContext, _e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const page1Based = hit.pageIndex + 1;
  // Su un foglietto che c'è già lo riapre, non ne posa un altro sopra
  // (`pdkNoteNew` del simulatore).
  const existing = topMark(ctx.annotations.store.items(page1Based), hit.x, hit.y, 4 / hit.zp);
  if (existing?.k === "note") {
    openNote(ctx.state, page1Based, existing.id);
    return;
  }
  const color = PDF_HAND.style.note.c;
  void ctx.annotations
    .add(page1Based, {
      k: "note",
      c: color,
      x: clamp(hit.x - PDF_NOTE / 2, 0, hit.w - PDF_NOTE),
      y: clamp(hit.y - PDF_NOTE / 2, 0, hit.h - PDF_NOTE),
      text: "",
    })
    .then((created) => {
      if (created && ctx.state.on) {
        openNote(ctx.state, page1Based, created.id, true);
      }
    });
}
