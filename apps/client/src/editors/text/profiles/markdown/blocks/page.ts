// La testata della pagina in Scrittura: l'adattatore di CodeMirror per
// `../page/header.ts`. Qui stanno il widget di blocco in cima alla nota, il
// campo che lo rifà quando cambiano frontmatter, titolo o riga dei dati, i
// tasti che entrano e escono dalla testata e i gesti che scrivono nel testo
// (una proprietà, la voce della descrizione, il link a una sottopagina).
// La testata vera, il suo DOM e i suoi riquadri sono gli stessi della Lettura.
import { EditorSelection, EditorState, type Extension, Prec, StateEffect, StateField, Transaction, type TransactionSpec } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { isolateHistory, redo, undo } from "@codemirror/commands";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { propertiesDisplay } from "../../../properties-display";
import {
  frontmatterOpen,
  headerShowsProperties,
  lastEntry,
  openPropertyAt,
  propertyBlock,
  propertyList,
  hasAnchors,
  moveEntryBefore,
  renamePropertyKey,
  removeProperties,
  setProperty,
  type PropertyWrite,
  type PropertyBlock,
} from "../properties";
import { blocksOptions, type BlocksOptions } from "./handles";
import { headerHiddenUntil } from "./header-guard";
import { atTextStart } from "../block-prefix";
import { fileText, withLineBreaks } from "../../../line-breaks";
import { factsFocus, noteFactsElement, noteFactsOf, sameLabels, type NoteFactsLabels } from "../note-facts";
import { fitPageTitle, pageData as pageDataOf, pageStops, pageTitleTyped, renderPageHeader, samePage, type PageData, type PageHost } from "../page/header";
import { firstHeading, retitled, sameTitle, type FirstHeading } from "../page/title";
import { TITLE_KEY } from "../page/title-source";
import { freshTitle } from "./fresh-title";
import { buildBlocks } from "./model";
import { closerOf, isListItem, wholeTree } from "./pieces";
import { FEATURED_LIMIT, featuredProperties } from "../page/featured";
import { entryStamp, type WriteOutcome } from "../page/properties/row";
import { liveStrings } from "../strings";
import { typedChanges, TYPE_KEY } from "../page/note-type";
import type { NoteType } from "../../../../../state/note-types";
import { errorText } from "../../../../../host/errors";
import { offerUndo, undoOffers } from "../undo-offer";
import { textLeadIn } from "../../../tab-exit";

export { PAGE_FONTS, pageClassesWith, type PageData, type PageFont } from "../page/header";

/// La riga dei dati mostra le etichette: allora `tags:` non è una riga della
/// testata.
function factTags(state: EditorState): boolean {
  return (noteFactsOf(state)?.tags.length ?? 0) > 0;
}

/// La testata di questo stato, con le opzioni dei Blocchi.
export function pageData(state: EditorState, options: BlocksOptions = state.facet(blocksOptions)): PageData {
  const block = propertyBlock(state);
  return pageDataOf(state, options, state.facet(propertiesDisplay), block, block ? frontmatterOpen(state, block) : false, factTags(state));
}

/// Dove comincia il testo della pagina: dopo il frontmatter, se c'è.
function bodyStart(state: EditorState, block: PropertyBlock | null = propertyBlock(state)): number {
  if (!block) return 0;
  return Math.min(state.doc.length, block.to + 1);
}

/// Dove comincia il testo che si vede: dopo il frontmatter e dopo l'H1
/// ripiegato nel titolo (con le righe vuote che lo seguono), se c'è.
function textStart(state: EditorState): number {
  const fold = state.field(titleFold, false);
  if (fold?.heading && !fold.revealed) return Math.min(state.doc.length, fold.heading.hideTo + 1);
  return bodyStart(state, state.field(pageHeader, false)?.block ?? propertyBlock(state));
}

/// L'H1 ripiegato col nome `before` diventa il nome `after`, con un passo
/// d'annullamento suo (T7, A-15): così titolo e H1 restano uguali dopo una
/// rinomina dal titolo. Se l'H1 non si ripiega più (cambiato nel frattempo)
/// non scrive niente. Vale in ogni modalità: chi chiama è la rinomina.
export function retitleView(view: EditorView, before: string, after: string): boolean {
  if (view.state.readOnly) return false;
  const change = retitled(view.state.doc, bodyStart(view.state), before, after);
  if (!change) return false;
  view.dispatch({ changes: change, annotations: isolateHistory.of("full"), userEvent: "input" });
  return true;
}

/// Scrive una proprietà della pagina con un passo d'annullamento suo.
/// Non scrive mai ciò che non saprebbe riscrivere: in un frontmatter che YAML
/// non legge non scrive niente; una voce con un commento, un'ancora, un
/// alias o in una forma che la riscrittura perderebbe non la tocca, e apre lo
/// YAML su di lei; un valore uguale a quello che c'è non lo riscrive.
/// `gone` è una voce che valeva per il valore di prima (`cover-y` per
/// `cover`): se ne va nella stessa scrittura, se la testata la sa riscrivere.
function writeProperty(view: EditorView, key: string, value: PropertyWrite | null, gone?: string): void {
  if (view.state.readOnly) return;
  const block = propertyBlock(view.state);
  if (block?.unreadable) return;
  const entry = block ? lastEntry(block.entries, key) : undefined;
  if (entry) {
    const shown = value === null ? null : Array.isArray(value) ? value.join(", ") : typeof value === "object" ? ("date" in value ? value.date : "number" in value ? value.number : null) : String(value);
    const same = shown !== null && entry.value === shown;
    if (same) return;
    if (!entry.simple) {
      openPropertyAt(view, entry.from);
      return;
    }
  }
  const stale = gone !== undefined && block ? lastEntry(block.entries, gone) : undefined;
  const written = value === null ? null : setProperty(view.state, key, value);
  const removed = removeProperties(view.state, [...(value === null ? [key] : []), ...(stale?.simple ? [gone!] : [])], written !== null);
  const changes = written ? [written, ...removed] : removed;
  if (changes.length > 0) view.dispatch({ changes, annotations: isolateHistory.of("full"), userEvent: "input" });
}

/// La scrittura di un editor delle proprietà (T8): come `writeProperty`, ma
/// solo se la voce vale ancora ciò che l'editor ha visto aprendosi
/// (`expected`, `entryStamp`); se no non scrive e lo dice, e chi scriveva non
/// perde niente. Una voce che la testata non sa riscrivere apre lo YAML.
///
/// `also` è un'altra modifica dello stesso gesto, fuori dal frontmatter (l'H1
/// ripiegato che segue il titolo), nello stesso passo d'annullamento.
function writePropertyChecked(
  view: EditorView,
  key: string,
  value: PropertyWrite | null,
  expected: string | null,
  also: (state: EditorState) => { from: number; to: number; insert: string } | null = () => null,
): WriteOutcome {
  if (view.state.readOnly) return "refused";
  const block = propertyBlock(view.state);
  if (block?.unreadable) return "refused";
  const entry = block ? lastEntry(block.entries, key) : undefined;
  if (entryStamp(entry) !== expected) return "conflict";
  if (entry && !entry.simple) {
    openPropertyAt(view, entry.from);
    return "refused";
  }
  const change = setProperty(view.state, key, value);
  if (!change || fileText(view.state, change.from, change.to) === change.insert) return "written";
  const other = also(view.state);
  view.dispatch({ changes: other ? [change, other] : change, annotations: isolateHistory.of("full"), userEvent: "input" });
  return "written";
}

/// Il titolo che viene da `title:` (UX-413): la voce riscritta, e l'H1
/// ripiegato che diceva il titolo di prima dice quello nuovo, nello stesso
/// passo. Il file non cambia nome.
function writeTitleInNote(view: EditorView, name: string, expected: string | null): WriteOutcome {
  const before = view.state.field(pageHeader, false)?.data.title ?? "";
  return writePropertyChecked(view, TITLE_KEY, name, expected, (state) =>
    before === "" ? null : retitled(state.doc, bodyStart(state), before, name));
}

/// «Togli dalla nota» (testata #21): toglie la voce come
/// `writePropertyChecked` con `null`, e l'avviso «Tolta «chiave».» ha
/// «Annulla», che la rimette al suo posto (`undo-offer.ts`), come nel
/// prototipo (2814).
function removePropertyInNote(view: EditorView, key: string, expected: string | null): WriteOutcome {
  if (view.state.readOnly) return "refused";
  const block = propertyBlock(view.state);
  if (!block || block.unreadable) return "refused";
  const entry = lastEntry(block.entries, key);
  if (entryStamp(entry) !== expected) return "conflict";
  if (!entry) return "written";
  if (!entry.simple) {
    openPropertyAt(view, entry.from);
    return "refused";
  }
  const change = setProperty(view.state, key, null);
  if (!change) return "written";
  // Con l'ultima voce se ne va il frontmatter, ma si rimette la voce.
  const text = fileText(view.state, entry.from, Math.min(entry.to + 1, view.state.doc.length));
  view.dispatch({
    changes: change,
    effects: offerUndo.of({
      message: liveStrings.t("page.properties.removed", { key }),
      hint: liveStrings.t("page.properties.removed.undo", { key }),
      at: change.from,
      text,
      restore: (target, at) => restoreEntry(target, key, text, at),
    }),
    annotations: isolateHistory.of("full"),
    userEvent: "input",
  });
  return "written";
}

/// «Annulla» di «Togli dalla nota» quando la nota è cambiata dopo: la voce
/// torna dov'era se quel punto è ancora l'inizio di una riga del frontmatter,
/// se no in fondo al frontmatter (o in un frontmatter nuovo). Una chiave
/// scritta di nuovo nel frattempo non si raddoppia: vince quella nuova.
function restoreEntry(view: EditorView, key: string, text: string, at: number): boolean {
  const state = view.state;
  const block = propertyBlock(state);
  if (block && (block.unreadable || lastEntry(block.entries, key))) return true;
  const line = text.endsWith("\n") ? text : `${text}\n`;
  if (!block) {
    const start = state.doc.sliceString(0, 1) === "﻿" ? 1 : 0;
    view.dispatch({ changes: { from: start, insert: withLineBreaks(state, `---\n${line}---\n`) }, userEvent: "input.restore" });
    return true;
  }
  const closing = state.doc.line(block.closing).from;
  const inside = at > state.doc.lineAt(block.from).to && at <= closing && state.doc.lineAt(at).from === at;
  view.dispatch({ changes: { from: inside ? at : closing, insert: withLineBreaks(state, line) }, userEvent: "input.restore" });
  return true;
}

/// Rinomina la chiave nella nota, valore e posto restano: `null` se è
/// andata (o non c'era niente da fare), se no il perché no.
function renamePropertyInNote(view: EditorView, key: string, name: string): string | null {
  const next = name.trim();
  if (next === key) return null;
  if (next === "") return liveStrings.t("page.properties.rename.empty");
  const refused = liveStrings.t("page.properties.refused", { key });
  const block = propertyBlock(view.state);
  if (view.state.readOnly || !block || block.unreadable) return refused;
  if (lastEntry(block.entries, next)) return liveStrings.t("page.properties.rename.taken", { key: next });
  const change = renamePropertyKey(view.state, key, next);
  if (!change) return refused;
  view.dispatch({ changes: change, annotations: isolateHistory.of("full"), userEvent: "input" });
  return null;
}

/// «Metti in evidenza»: in una nota senza tipo la voce va fra le prime
/// quattro del frontmatter, al posto della quarta, che scende fra le altre
/// (A-15). «Togli dall'evidenza»: in fondo al frontmatter. In una nota con un
/// tipo (E5) l'evidenza è del tipo: si scrive nel suo file, per tutte le sue
/// note, e la nota non cambia.
function featurePropertyInNote(view: EditorView, key: string, on: boolean): void {
  const state = view.state;
  if (state.readOnly) return;
  const type = state.field(pageHeader, false)?.data.properties?.type ?? null;
  if (type) {
    state.facet(blocksOptions).featureInType?.(type, key, on);
    return;
  }
  const block = propertyBlock(state);
  if (!block || block.unreadable) return;
  const split = featuredProperties(block.entries, factTags(state));
  const featured = split.featured.some((entry) => entry.key === key);
  if (featured === on) return;
  const target = on ? split.featured[FEATURED_LIMIT - 1]?.key ?? null : null;
  if (on && target === null) return;
  const entry = lastEntry(block.entries, key);
  if (entry && hasAnchors(state, block)) {
    openPropertyAt(view, entry.from);
    return;
  }
  const changes = moveEntryBefore(state, key, target);
  if (changes) view.dispatch({ changes, annotations: isolateHistory.of("full"), userEvent: "input" });
}

/// «Scegli il tipo»: `tipo` diventa il link al tipo e le sue proprietà che
/// mancano arrivano vuote, in un passo d'annullamento solo. Niente si toglie;
/// un `tipo` con un commento o un'ancora si apre nello YAML, da cambiare lì.
function chooseTypeInNote(view: EditorView, type: NoteType): void {
  if (view.state.readOnly) return;
  const block = propertyBlock(view.state);
  const typed = block && !block.unreadable ? lastEntry(block.entries, TYPE_KEY) : undefined;
  if (typed && !typed.simple) {
    openPropertyAt(view, typed.from);
    return;
  }
  const changes = typedChanges(view.state, type);
  if (changes) view.dispatch({ changes, annotations: isolateHistory.of("full"), userEvent: "input" });
}

/// Una voce `key:` da scrivere: se c'è già il cursore va alla sua fine,
/// altrimenti nasce prima della chiusura (o col frontmatter, in cima) e il
/// cursore ci entra, dopo i due punti. Lo YAML si apre lì.
export function addPropertyKey(view: EditorView, key: string): void {
  const state = view.state;
  if (state.readOnly) return;
  const block = propertyBlock(state);
  const entry = block ? lastEntry(block.entries, key) : undefined;
  if (entry) {
    openPropertyAt(view, entry.from);
    return;
  }
  const line = `${key}: `;
  if (!block) {
    const at = state.doc.sliceString(0, 1) === "﻿" ? 1 : 0;
    view.dispatch({ changes: { from: at, insert: `---\n${line}\n---\n` }, selection: { anchor: at + 4 + line.length }, scrollIntoView: true, userEvent: "input" });
  } else {
    const closing = state.doc.line(block.closing);
    view.dispatch({ changes: { from: closing.from, insert: `${line}\n` }, selection: { anchor: closing.from + line.length }, scrollIntoView: true, userEvent: "input" });
  }
  view.focus();
}

/// Dove va il link alla sottopagina: in una riga vuota fra due blocchi, se il
/// cursore ci sta, altrimenti in un paragrafo suo dopo il blocco del cursore
/// (dopo tutto l'elenco, da una sua voce). Una riga vuota dentro un codice o un
/// riquadro è del blocco: il link non ci entra. Dai vicini lo stacca sempre una
/// riga vuota, se no li attaccherebbe in un paragrafo solo.
export function subpageLink(state: EditorState, name: string): { from: number; insert: string; cursor: number } {
  const link = `[[${name}]]`;
  const { doc } = state;
  const filled = (number: number) => number >= 1 && number <= doc.lines && doc.line(number).text.trim() !== "";
  const line = doc.lineAt(Math.max(state.selection.main.head, bodyStart(state)));
  const tree = wholeTree(state);
  const tops = buildBlocks(state, tree).blocks.filter((block) => block.parent === -1);
  let at = tops.findIndex((block) => block.from <= line.to && line.from <= block.to);
  let from: number;
  let lead: string;
  if (at >= 0) {
    while (isListItem(tops[at]) && isListItem(tops[at + 1])) at++;
    const closer = closerOf(state, tops[at]!, tree);
    from = tops[at]!.to;
    lead = closer ? `\n${closer}\n\n` : "\n\n";
  } else if (line.text.trim() === "") {
    from = line.from;
    lead = filled(line.number - 1) ? "\n" : "";
  } else {
    // Righe che il modello non legge come blocchi: fin dove non c'è un vuoto.
    let end = line;
    while (filled(end.number + 1)) end = doc.line(end.number + 1);
    from = end.to;
    lead = "\n\n";
  }
  const insert = `${lead}${link}`;
  const after = filled(doc.lineAt(from).number + 1) ? "\n" : "";
  return { from, insert: withLineBreaks(state, insert + after), cursor: from + insert.length };
}

/// Rilegge la testata: dopo una rinomina il titolo è cambiato fuori dal testo.
const refreshPage = StateEffect.define<null>();

/// Rilegge la testata da fuori: è cambiato qualcosa che il testo non dice
/// (il registro dei tipi delle proprietà). Senza testata non fa niente.
export function refreshPageHeader(view: EditorView): boolean {
  if (view.state.field(pageHeader, false) === undefined) return false;
  view.dispatch({ effects: refreshPage.of(null) });
  return true;
}

/// «Altre N proprietà» aperto o chiuso: dura quanto l'editor, e una testata
/// rifatta (una battuta nel frontmatter) lo ritrova.
const setPageMore = StateEffect.define<boolean>();
const pageMore = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) => transaction.effects.reduce((open, effect) => effect.is(setPageMore) ? effect.value : open, value),
});

/// Il fuoco al testo, sulla prima riga che si vede dopo il frontmatter (e
/// dopo l'H1 ripiegato nel titolo).
function toBody(view: EditorView): void {
  view.dispatch({ selection: EditorSelection.cursor(textStart(view.state)), scrollIntoView: true, userEvent: "select" });
  view.focus();
}

/// L'immagine della copertina, tenuta fra un disegno della testata e il
/// successivo. Ogni proprietà scritta rifà la testata: senza, la copertina
/// rimontava la sua immagine, che si risolve e si carica di nuovo in modo
/// asincrono, e per un attimo tornava al colore di fondo. La testata nuova
/// riprende la stessa immagine se la sorgente non è cambiata; quella che
/// nessuno riprende si smonta nel microtask dopo (il disegno nuovo arriva
/// nello stesso giro, subito dopo la chiusura del vecchio).
interface KeptCover {
  readonly html: string;
  readonly holder: HTMLElement;
  dispose: () => void;
}
const keptCovers = new WeakMap<HTMLElement, KeptCover>();

function keptCoverMount(
  root: HTMLElement,
  mount: ((target: HTMLElement, html: string) => () => void) | undefined,
): ((target: HTMLElement, html: string) => () => void) | undefined {
  if (!mount) return undefined;
  return (target, html) => {
    const kept = keptCovers.get(root);
    let cover: KeptCover;
    if (kept && kept.html === html) {
      keptCovers.delete(root);
      cover = kept;
    } else {
      // Un contenitore suo, che passa da una copertina all'altra; non conta
      // nell'impaginazione (CSSOM: il CSP non lo ferma).
      const holder = document.createElement("span");
      holder.style.display = "contents";
      cover = { html, holder, dispose: () => {} };
      cover.dispose = mount(holder, html);
    }
    target.append(cover.holder);
    return () => {
      const other = keptCovers.get(root);
      if (other && other !== cover) other.dispose();
      keptCovers.set(root, cover);
      queueMicrotask(() => {
        if (keptCovers.get(root) !== cover) return;
        keptCovers.delete(root);
        cover.dispose();
      });
    };
  };
}

/// Ciò che la testata chiede, fatto sull'editor. `root` è la testata
/// disegnata: un riquadro che si chiude la rifà, se nel frattempo è cambiata.
function hostFor(view: EditorView, root: HTMLElement): PageHost {
  const options = view.state.facet(blocksOptions);
  const subpage = options.subpage;
  // Il nome che la pagina prende davvero: `Archivio/Nuova` sposta il file e la
  // pagina si chiama `Nuova`.
  const renamedTitle = (name: string): string => options.renamedPage?.(name.trim()) ?? name.trim();
  return {
    writing: true,
    mountImage: keptCoverMount(root, options.mountImage),
    writeProperty: (key, value, gone) => writeProperty(view, key, value, gone),
    writePropertyChecked: (key, value, expected) => writePropertyChecked(view, key, value, expected),
    removeProperty: (key, expected) => removePropertyInNote(view, key, expected),
    currentProperty: (key) => {
      const block = propertyBlock(view.state);
      return block ? lastEntry(block.entries, key) : undefined;
    },
    renameProperty: (key, name) => renamePropertyInNote(view, key, name),
    featureProperty: (key, on) => featurePropertyInNote(view, key, on),
    setPropertyType: options.setPropertyType,
    addPropertyOption: options.addPropertyOption,
    searchPeople: options.searchPeople,
    peopleFolder: options.peopleFolder,
    relations: options.relations,
    listTypes: options.listTypes,
    chooseType: (type) => chooseTypeInNote(view, type),
    openType: options.openType,
    classes: () => propertyList(view.state, "cssclasses"),
    // La rinomina dal titolo porta con sé l'H1 ripiegato: riuscita, l'H1
    // diventa il nome nuovo nello stesso gesto; fallita, non cambia.
    rename: options.rename ? async (name) => {
      const before = options.page?.() ?? "";
      const problem = await options.rename!(name);
      if (typeof problem !== "string" && before !== "") retitleView(view, before, renamedTitle(name));
      return problem;
    } : undefined,
    renamedTitle,
    writeTitle: (name, expected) => writeTitleInNote(view, name, expected),
    notify: options.notify,
    subpage: subpage ? async (name) => {
      const problem = await subpage(name).catch((error: unknown) =>
        liveStrings.t("page.subpage.failed", { name, reason: errorText(error, "specie") }));
      if (problem) {
        view.state.facet(blocksOptions).notify?.(problem, "guasto");
        return;
      }
      if (view.state.readOnly) {
        view.state.facet(blocksOptions).notify?.(liveStrings.t("page.subpage.unlinked", { name }), "guasto");
        return;
      }
      const at = subpageLink(view.state, name);
      view.dispatch({ changes: { from: at.from, insert: at.insert }, selection: EditorSelection.cursor(at.cursor), userEvent: "input", scrollIntoView: true });
      view.focus();
    } : undefined,
    openProperty: (at) => void openPropertyAt(view, at),
    addDescription: () => addPropertyKey(view, "description"),
    toBody: () => toBody(view),
    focusText: () => view.focus(),
    refresh: () => view.dispatch({ effects: refreshPage.of(null) }),
    undo: () => void undo({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) }),
    redo: () => void redo({ state: view.state, dispatch: (transaction) => view.dispatch(transaction) }),
    measure: () => view.requestMeasure(),
    more: {
      get open() { return view.state.field(pageMore, false) ?? false; },
      set: (open) => view.dispatch({ effects: setPageMore.of(open) }),
    },
    popover: (open) => {
      const shown = drawn.get(root);
      if (!shown) return;
      shown.popover = open;
      // Chiuso il riquadro, la testata rimasta indietro si rifà adesso.
      if (!open && shown.pending && !shown.closing && root.isConnected) {
        const data = view.state.field(pageHeader, false)?.data;
        if (data) draw(root, view, data);
      }
    },
  };
}

/// Una testata disegnata: ciò che mostra, la sua vita, quella della riga dei
/// dati, e se ha un riquadro aperto (allora non si rifà: `pending`).
interface Drawn {
  data: PageData;
  life: Lifetime;
  facts: Lifetime;
  popover: boolean;
  pending: boolean;
  closing: boolean;
}
const drawn = new WeakMap<HTMLElement, Drawn>();

/// Il controllo col fuoco, riconosciuto dopo un rifacimento: la classe, e il
/// testo che porta (lo stesso pulsante in una testata nuova).
function focusKey(element: Element): string {
  // Il nome e il valore di una proprietà: la riga, non il testo, che cambia
  // proprio con la scrittura.
  const row = element.closest<HTMLElement>(".cm-fub-page-prop");
  if (row) return `${element.className}\u0000prop\u0000${row.dataset.key ?? ""}`;
  // «Altre N proprietà» diventa «Meno proprietà» col gesto che la rifà: è lo
  // stesso pulsante, e il fuoco ci resta.
  if (element.classList.contains("cm-fub-page-props-more")) return element.className;
  return `${element.className}\u0000${element.getAttribute("aria-label") ?? element.textContent ?? ""}`;
}

/// Disegna `data` in `root`, al posto della testata che c'era. Ciò che si sta
/// facendo resta: il titolo che si scrive (valore, selezione, fuoco) e il
/// fuoco su un pulsante che c'è ancora. La vita vecchia si chiude prima di
/// togliere il campo, così la sua uscita non rinomina.
function draw(root: HTMLElement, view: EditorView, data: PageData): void {
  const before = drawn.get(root);
  const active = root.ownerDocument.activeElement;
  const focused = active instanceof HTMLElement && root.contains(active) ? active : null;
  const title = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title");
  const typed = title && before && pageTitleTyped(title)
    ? { value: title.value, start: title.selectionStart, end: title.selectionEnd, direction: title.selectionDirection }
    : null;
  const key = focused ? focusKey(focused) : null;
  if (before) {
    before.closing = true;
    before.facts.close();
    before.life.close();
  }
  const life = openLifetime();
  const facts = openLifetime();
  life.add(() => drawn.get(root)?.facts.close());
  drawn.set(root, { data, life, facts, popover: false, pending: false, closing: false });
  renderPageHeader(data, hostFor(view, root), life, root);
  placeFacts(root, view, facts);
  const field = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title");
  // Il titolo della nota appena nata resta da nominare (`focusTitleForNaming`).
  if (field && focused === title && title?.dataset.naming !== undefined) field.dataset.naming = "";
  if (field && typed && !field.readOnly) {
    field.value = typed.value;
    if (focused === title) field.setSelectionRange(typed.start, typed.end, typed.direction ?? undefined);
  }
  // Il campo rifatto prende subito l'altezza delle sue righe: la testata non
  // si accorcia di un fotogramma prima che l'osservatore la rimisuri.
  if (field) fitPageTitle(field);
  if (focused === title && field) {
    field.focus({ preventScroll: true });
  } else if (key) {
    const same = [...root.querySelectorAll<HTMLElement>("button, input, [tabindex]")].find((element) => focusKey(element) === key);
    (same ?? null)?.focus({ preventScroll: true });
  }
}

/// Mette in fondo alla testata la riga dei dati dello stato, al posto di
/// quella che c'era; la sua vita è `facts`, chiusa a ogni rifacimento.
function placeFacts(root: HTMLElement, view: EditorView, facts: Lifetime): void {
  const refocus = factsFocus(root);
  root.querySelector(":scope > .note-facts")?.remove();
  const row = noteFactsElement(view.state, facts);
  if (row) root.append(row);
  refocus();
}

class PageHeaderWidget extends WidgetType {
  constructor(readonly data: PageData, readonly facts: NoteFactsLabels | null) { super(); }

  override eq(other: PageHeaderWidget): boolean {
    return samePage(other.data, this.data) && sameLabels(other.facts, this.facts);
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    draw(root, view, this.data);
    return root;
  }

  /// La testata si aggiorna sul posto. Cambiata solo la riga dei dati, si
  /// rifà la riga. Cambiato altro (il frontmatter scritto da un altro
  /// riquadro, una rinomina), si rifà la testata e il titolo che si sta
  /// scrivendo resta; con un riquadro aperto (l'icona, la copertina) si
  /// aspetta che si chiuda, perché non sparisca sotto le mani.
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const before = drawn.get(dom);
    if (!before) return false;
    if (samePage(before.data, this.data)) {
      before.facts.close();
      before.facts = openLifetime();
      placeFacts(dom, view, before.facts);
      return true;
    }
    if (before.popover) {
      before.pending = true;
      return true;
    }
    draw(dom, view, this.data);
    return true;
  }

  override destroy(dom: HTMLElement): void {
    const shown = drawn.get(dom);
    if (shown) {
      shown.closing = true;
      shown.life.close();
    }
    drawn.delete(dom);
  }

  /// La testata è un modulo, non testo: tasti e puntatore restano suoi.
  override ignoreEvent(): boolean {
    return true;
  }
}

interface PageState {
  readonly data: PageData;
  readonly facts: NoteFactsLabels | null;
  /// Il frontmatter letto: si rilegge solo quando una modifica lo tocca.
  readonly block: PropertyBlock | null;
  readonly decorations: DecorationSet;
}

function compute(state: EditorState, block: PropertyBlock | null): PageState {
  const data = pageDataOf(state, state.facet(blocksOptions), state.facet(propertiesDisplay), block, block ? frontmatterOpen(state, block) : false, factTags(state));
  const facts = noteFactsOf(state);
  const widget = Decoration.widget({ widget: new PageHeaderWidget(data, facts), block: true, side: -1 });
  return { data, facts, block, decorations: Decoration.set([widget.range(0)]) };
}

/// Una modifica che può cambiare il frontmatter: dentro di lui o subito
/// dopo; senza frontmatter, sulla prima riga, o dovunque se la prima riga è
/// già un `---` che aspetta la sua chiusura.
function frontmatterTouched(block: PropertyBlock | null, transaction: Transaction): boolean {
  if (!transaction.docChanged) return false;
  if (block) return transaction.changes.touchesRange(0, block.to + 1) !== false;
  const first = transaction.startState.doc.line(1);
  if (first.text.replace(/^﻿/, "").trim() === "---") return true;
  return transaction.changes.touchesRange(0, first.to + 1) !== false;
}

/// Il titolo viene dalle opzioni, che il testo non avverte quando cambiano:
/// si rilegge a ogni transazione, che costa una chiamata e un confronto. Il
/// frontmatter si rilegge soltanto quando una modifica lo tocca: una battuta
/// nel testo non lo ripassa.
const pageHeader = StateField.define<PageState>({
  create: (state) => compute(state, propertyBlock(state)),
  update(value, transaction) {
    const state = transaction.state;
    const touched = frontmatterTouched(value.block, transaction);
    const block = touched ? propertyBlock(state) : value.block;
    const options = state.facet(blocksOptions);
    // Un cursore che entra nel frontmatter o ne esce apre e chiude lo YAML;
    // ogni altro movimento lascia la testata com'è.
    const opened = value.data.properties !== null && block !== null && frontmatterOpen(state, block) !== value.data.properties.open;
    const still = !touched && !opened && transaction.effects.length === 0
      && transaction.startState.facet(propertiesDisplay) === state.facet(propertiesDisplay)
      && transaction.startState.readOnly === state.readOnly
      && transaction.startState.facet(blocksOptions) === options
      && (options.page?.() ?? "") === value.data.page
      && (options.folderPage?.() ?? false) === value.data.folder;
    if (still) return transaction.docChanged ? { ...value, decorations: value.decorations.map(transaction.changes) } : value;
    const next = compute(state, block);
    if (samePage(next.data, value.data) && sameLabels(next.facts, value.facts)) {
      return { data: value.data, facts: value.facts, block, decorations: value.decorations.map(transaction.changes) };
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/// L'H1 ripiegato nel titolo (T7): il primo H1 che dice il nome della
/// pagina non si vede, perché il titolo lo dice già. Il file non cambia. Si
/// rivede quando una selezione ci entra (una ricerca, Ctrl-Home in una nota
/// senza frontmatter), come il frontmatter: niente si scrive al buio.
interface TitleFold {
  readonly name: string;
  readonly heading: FirstHeading | null;
  readonly revealed: boolean;
  readonly decorations: DecorationSet;
}

/// Una selezione entra nell'H1 ripiegato (o nelle righe vuote che nasconde).
/// Un cursore all'inizio della sua riga sta *prima* del titolo, come quello
/// prima dell'apertura del frontmatter: non lo apre (`foldGuard`).
function foldRevealed(state: EditorState, heading: FirstHeading): boolean {
  return state.selection.ranges.some((range) => range.to > heading.from && range.from <= heading.hideTo);
}

/// Il cursore prima dell'H1 ripiegato: una nota appena aperta senza
/// frontmatter, Ctrl-Home, il testo che la protezione del frontmatter manda
/// sotto la chiusura. Ciò che vi si scrive andrebbe dentro il titolo nascosto,
/// e non si vedrebbe: scende sotto, dove comincia il testo che si vede. Un
/// cursore che ci arriva da solo scende con lui.
const foldGuard = EditorState.transactionFilter.of((transaction): TransactionSpec | readonly TransactionSpec[] => {
  const fold = transaction.startState.field(titleFold, false);
  const heading = fold?.heading;
  if (!heading || fold.revealed) return transaction;
  const start = transaction.startState.doc;
  const below = heading.hideTo < start.length ? heading.hideTo + 1 : heading.hideTo;
  if (!transaction.docChanged) {
    const main = transaction.newSelection.main;
    // Fino all'inizio del testo del titolo: il resto della resa viva salta
    // i segni `# ` nascosti, e il cursore può arrivare qui già spostato.
    if (!transaction.selection || transaction.newSelection.ranges.length !== 1 || !main.empty
      || main.head < heading.from || main.head > heading.textFrom) return transaction;
    return [transaction, { selection: EditorSelection.cursor(below), sequential: true }];
  }
  // Solo ciò che si batte o s'incolla: la testata che crea il frontmatter
  // in cima (`input`) scrive prima dell'H1, ed è giusto così.
  if (!transaction.isUserEvent("input.type") && !transaction.isUserEvent("input.paste") && !transaction.isUserEvent("input.drop")) {
    // Un'altra modifica (il testo appeso da un altro riquadro, la testata)
    // lascia il cursore prima dell'H1 ripiegato, dove il DOM non lo sa
    // mettere: scende sotto nella stessa modifica, come col movimento, così
    // la selezione letta dal DOM non torna diversa a metà aggiornamento.
    let untouched = true;
    transaction.changes.iterChangedRanges((fromA, toA) => {
      if (toA > heading.from && fromA < heading.hideTo) untouched = false;
      if (fromA === toA && fromA > heading.from && fromA < heading.hideTo) untouched = false;
    });
    const main = transaction.newSelection.main;
    if (!untouched || transaction.newSelection.ranges.length !== 1 || !main.empty) return transaction;
    const from = transaction.changes.mapPos(heading.from, 1);
    const textFrom = transaction.changes.mapPos(heading.textFrom, 1);
    if (main.head < from || main.head > textFrom) return transaction;
    // Sotto il blocco nascosto nel testo nuovo: l'H1 e le righe vuote che lo
    // seguono, comprese quelle che la modifica ha appena aggiunto.
    const doc = transaction.newDoc;
    let line = doc.lineAt(transaction.changes.mapPos(heading.hideTo, -1));
    while (line.number < doc.lines && doc.line(line.number + 1).text.trim() === "") line = doc.line(line.number + 1);
    const after = line.number < doc.lines ? line.to + 1 : line.to;
    return [transaction, { selection: EditorSelection.cursor(after), sequential: true }];
  }
  let pure: string | null = null;
  let touched = false;
  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, text) => {
    if (toA < heading.from || fromA > heading.hideTo) return;
    touched = true;
    if (fromA === heading.from && toA === heading.from && pure === null) pure = text.toString();
    else pure = "";
  });
  if (!touched) return transaction;
  const inserted = pure as string | null;
  if (inserted === null || inserted === "") return transaction;
  const insert = heading.hideTo < start.length ? inserted : `\n${inserted}`;
  return {
    changes: { from: below, insert: withLineBreaks(transaction.startState, insert) },
    selection: { anchor: below + insert.length },
    scrollIntoView: true,
    userEvent: transaction.annotation(Transaction.userEvent) ?? "input",
  };
});

/// Il titolo che l'H1 ripiegato deve dire: quello della testata, cioè
/// `title:` se la nota lo ha (UX-413), se no il nome della pagina.
function foldName(state: EditorState): string {
  return state.field(pageHeader, false)?.data.title ?? state.facet(blocksOptions).page?.() ?? "";
}

function computeFold(state: EditorState): TitleFold {
  const name = foldName(state);
  const block = state.field(pageHeader, false)?.block ?? propertyBlock(state);
  const found = name === "" ? null : firstHeading(state.doc, bodyStart(state, block));
  const heading = found && sameTitle(found.text, name) ? found : null;
  const revealed = heading !== null && foldRevealed(state, heading);
  const decorations = heading && !revealed
    ? Decoration.set([Decoration.replace({ block: true }).range(heading.from, heading.hideTo)])
    : Decoration.none;
  return { name, heading, revealed, decorations };
}

/// Il nome viene dalle opzioni, che il testo non avverte quando cambiano: si
/// rilegge a ogni transazione (una chiamata e un confronto). Il primo H1 si
/// cerca di nuovo solo quando il testo cambia, e la ricerca guarda soltanto
/// le righe in cima al testo.
const titleFold = StateField.define<TitleFold>({
  create: computeFold,
  update(value, transaction) {
    const state = transaction.state;
    const name = foldName(state);
    if (!transaction.docChanged && name === value.name && transaction.effects.length === 0
      && transaction.startState.facet(blocksOptions) === state.facet(blocksOptions)) {
      if (!transaction.selection || !value.heading) return value;
      if (foldRevealed(state, value.heading) === value.revealed) return value;
    }
    return computeFold(state);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    headerHiddenUntil.from(field, (value) => (value.heading && !value.revealed ? value.heading.hideTo : -1)),
  ],
});

/// Backspace all'inizio della prima riga sotto l'H1 ripiegato non la unisce
/// al titolo nascosto: il testo resta dov'è, come sotto il titolo di Notion.
const foldKeys = Prec.highest(keymap.of([{
  key: "Backspace",
  run: (view) => {
    const fold = view.state.field(titleFold, false);
    if (!fold?.heading || fold.revealed) return false;
    const main = view.state.selection.main;
    return main.empty && view.state.selection.ranges.length === 1 && atTextStart(view.state, Math.min(view.state.doc.length, fold.heading.hideTo + 1));
  },
}]));

/// La prima riga che si vede: dopo il frontmatter quando la testata lo
/// copre, altrimenti la prima del file.
function firstVisibleLine(state: EditorState): number {
  const fold = state.field(titleFold, false);
  const block = state.field(pageHeader, false)?.block ?? null;
  if (block && (block.unreadable || frontmatterOpen(state, block))) return 1;
  if (fold?.heading && !fold.revealed) return state.doc.lineAt(Math.min(state.doc.length, fold.heading.hideTo + 1)).number;
  if (!block) return 1;
  return state.doc.lineAt(Math.min(state.doc.length, block.to + 1)).number;
}

/// ↑ sulla prima riga torna su, nella testata: sull'ultima voce, che dal
/// titolo in giù è la più vicina al testo (come in Notion).
const toHeader = Prec.high(keymap.of([{
  key: "ArrowUp",
  run: (view) => {
    const main = view.state.selection.main;
    if (!main.empty || view.state.selection.ranges.length > 1) return false;
    if (view.state.doc.lineAt(main.head).number > firstVisibleLine(view.state)) return false;
    const header = view.dom.querySelector<HTMLElement>(".cm-fub-page");
    const stops = header ? pageStops(header) : [];
    const last = stops[stops.length - 1];
    if (!last) return false;
    last.focus();
    if (last instanceof HTMLInputElement || last instanceof HTMLTextAreaElement) last.select();
    return true;
  },
}]));

/// Le regole dei riquadri della testata, che si aprono fuori dal foglio. La
/// testata stessa la disegna la pelle (`skin/document-page.css`), in Scrittura e
/// in Lettura.
const theme = EditorView.baseTheme({
  ".cm-fub-page-picker": { display: "grid", gap: "0.5em", padding: "0.5em", width: "17em" },
  ".cm-fub-page-actions": { display: "flex", gap: "0.5em", justifyContent: "flex-end" },
});

/// Per il Tab la testata viene prima del testo: Maiusc+Tab che esce dal testo
/// arriva qui (`tab-exit.ts`), e Tab dall'ultima sua voce torna al testo.
const headerBeforeText = textLeadIn.of((view) => view.contentDOM.querySelector<HTMLElement>(":scope > .cm-fub-page"));

export const pageHeaderExtension: Extension = [undoOffers, pageMore, pageHeader, titleFold, Prec.high(foldGuard), headerShowsProperties.of(true), toHeader, foldKeys, freshTitle, headerBeforeText, theme];
