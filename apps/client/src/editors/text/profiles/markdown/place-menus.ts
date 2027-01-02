// I menu del tasto destro sulle cose dentro il testo della Scrittura che non
// sono un link, un tag o un blocco (C8–C11, C21, C22 del prototipo,
// `ctxMenu` e `ctxOther`): il commento, la persona, la scadenza di un
// compito, il valore di una cella, la scheda di un PDF e quella di un
// documento di Word. Ogni voce usa un gesto che la superficie ha già: la
// discussione dei commenti, il calendario della scadenza, il promemoria, le
// voci del gruppo «Scheda» della barra, l'apertura di un foglio sulla cella.
// Le voci del prototipo senza un gesto vero non ci sono (lo dice la tabella
// dei gesti, `docs/misure/gesti-editor/formule-lanciatore-menu-pagina.md`).
import type { EditorState } from "@codemirror/state";
import { MENU_RULE, type SurfaceMenu, type SurfaceMenuClipboard, type SurfaceMenuEntry, type SurfaceMenuItem } from "../../../core/editor-menu";
import { resolvedLanguage, t } from "../../../../i18n/strings";
import { markdownBlockGroup, type BlockGroupHost } from "./block-groups";
import { cellValueRef, type CellRef, type CellValues } from "./cell-value";
import type { Discussion } from "./comments/model";
import type { LiveCard, LiveCards } from "./live-cards";
import { pdfPassage } from "./media";
import { addProperty, clearProperties } from "./properties";
import { touchesHeader } from "./commands";
import { frontmatterRange } from "./render";
import { linkAt, selectionWithin, type MarkdownLinkAt } from "./menu";
import { DUE_ACTION, REMINDER_ACTION } from "./slash";
import { dueTaskAt, writeDue } from "./task-due-write";
import { fileText } from "../../line-breaks";

/// Ciò che i menu delle cose nel testo chiedono alla superficie: i gesti del
/// gruppo dei blocchi, più quelli dei commenti, delle persone e delle azioni.
export interface PlaceMenuHost extends BlockGroupHost {
  /// La nota di adesso, per i link e la sbirciata.
  docId(): string;
  /// La pagina è una persona (la sua icona lo dice): il link è una menzione.
  isPerson(page: string): boolean;
  /// Sbircia la nota di un link; senza, la voce non c'è.
  peek?(page: string): void;
  /// Le discussioni della nota.
  readonly comments: {
    at(pos: number): Discussion | null;
    open(anchor: number): void;
    resolve(anchor: number): void;
  };
  /// Esegue un'azione dell'editor al cursore (il calendario, il promemoria).
  runAction(id: string): boolean;
  readonly cellValues: CellValues | null;
  readonly liveCards: LiveCards | null;
}

/// Una voce del gruppo «Scheda» della barra, col nome e l'icona del menu:
/// lo stesso gesto, scritto una volta sola (`block-groups.ts`).
function groupItem(items: readonly SurfaceMenuEntry[], id: string, look: Partial<SurfaceMenuItem>): SurfaceMenuItem[] {
  const found = items.find((entry): entry is SurfaceMenuItem => typeof entry !== "string" && entry.id === id);
  return found ? [{ ...found, ...look }] : [];
}

/// Il nome di un file senza le cartelle.
const fileName = (page: string): string => page.split("/").pop() || page;

/// Il menu di ciò che sta sotto il puntatore e che il cursore cambierebbe:
/// il valore di una cella (col cursore accanto torna l'embed scritto) e la
/// scheda di un PDF o di un documento. Va chiesto prima di spostare il cursore.
export function elementMenu(host: PlaceMenuHost, element: Element): SurfaceMenu | null {
  const value = element.closest<HTMLElement>(".cm-fub-cell-value");
  if (value && host.cellValues) return valueMenu(host, host.cellValues, value);
  const card = host.liveCards?.at(element) ?? null;
  if (card && !card.inColumn) return cardMenu(host, card);
  return null;
}

/// Il menu di ciò che sta in `pos` senza una selezione: la persona, il
/// commento, la scadenza. `link` è il link in `pos`, se c'è: un link che non
/// è una persona ha il suo menu, che viene prima del commento.
export function pointMenu(host: PlaceMenuHost, pos: number, link: MarkdownLinkAt | null): SurfaceMenu | null {
  if (link) return link.kind === "wikilink" && !link.embed && link.page !== "" && host.isPerson(link.page) ? personMenu(host, link) : null;
  const discussion = host.comments.at(pos);
  if (discussion) return commentMenu(host, discussion);
  return dueMenu(host, pos);
}

/// C8: il commento. «Risolvi» è il pulsante della discussione, con il suo
/// avviso e «Annulla»; il testo commentato si copia com'è scritto.
function commentMenu(host: PlaceMenuHost, discussion: Discussion): SurfaceMenu {
  const passage = discussion.thread.passage;
  const anchor = passage?.contentFrom ?? discussion.thread.from;
  const writable = host.editable();
  return {
    target: { kind: "comment", ...(discussion.quote ? { name: discussion.quote } : {}) },
    context: [
      { id: "markdown.comment.open", label: t("editor_menu.comment.open"), icon: "fmt-comment", run: () => host.comments.open(anchor) },
      ...(writable ? [{ id: "markdown.comment.resolve", label: t("editor_menu.comment.resolve"), run: () => host.comments.resolve(anchor) }] : []),
      ...(passage ? [{
        id: "markdown.comment.copy",
        label: t("editor_menu.comment.copy"),
        icon: "copy",
        run: () => host.copy(host.read((state) => fileText(state, passage.contentFrom, passage.contentTo))),
      }] : []),
    ],
    note: { kind: "note", id: host.docId() },
  };
}

/// C9: la persona, che nel file è un link alla sua nota. «Togli la menzione»
/// lascia il nome come testo.
function personMenu(host: PlaceMenuHost, link: Extract<MarkdownLinkAt, { kind: "wikilink" }>): SurfaceMenu {
  // Il nome come si legge: l'alias, o la pagina senza le cartelle.
  const name = link.text && link.text !== link.page ? link.text : fileName(link.page);
  const first = name.trim().split(/\s+/)[0] || name;
  const source = host.read((state) => state.doc.sliceString(link.from, link.to));
  return {
    target: { kind: "person", name },
    context: [
      { id: "markdown.person.open", label: t("editor_menu.person.open", { name: first }), icon: "fmt-expand", run: () => host.openLink(link.page, null, null) },
      ...(host.peek ? [{ id: "markdown.link.peek", label: t("editor_menu.link.peek"), icon: "eye", run: () => host.peek!(link.page) }] : []),
      ...(host.editable() ? [MENU_RULE, {
        id: "markdown.person.remove",
        label: t("editor_menu.person.remove"),
        icon: "fmt-clear",
        run: () => void host.write((state) =>
          state.doc.sliceString(link.from, link.to) === source ? { changes: { from: link.from, to: link.to, insert: name }, userEvent: "input" } : null),
      }] : []),
    ],
    note: { kind: "note", id: host.docId() },
  };
}

/// Una scadenza come si legge, «16 novembre 2026»; una data che non esiste
/// resta com'è scritta.
function dueName(date: string | null, written: string): string {
  if (date === null) return written;
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(resolvedLanguage(), { day: "numeric", month: "long", year: "numeric" }).format(new Date(year, month - 1, day));
}

/// C10: la scadenza di un compito. «Cambia la data…» apre il calendario
/// (#134), «Aggiungi un promemoria…» la scelta del promemoria, sul compito
/// del cursore.
function dueMenu(host: PlaceMenuHost, pos: number): SurfaceMenu | null {
  const found = host.read((state) => {
    const task = dueTaskAt(state, pos);
    const due = task?.due;
    if (!task || !due || pos < due.source[0] || pos > due.source[1]) return null;
    return { task, name: dueName(due.date, state.doc.sliceString(due.source[0], due.source[1])) };
  });
  if (!found) return null;
  const writable = host.editable();
  return {
    target: { kind: "due", name: found.name },
    context: writable ? [
      { id: DUE_ACTION, label: t("editor_menu.due.change"), icon: "fmt-date", run: () => void host.runAction(DUE_ACTION) },
      { id: REMINDER_ACTION, label: t("editor_menu.due.reminder"), icon: "fmt-alarm", run: () => void host.runAction(REMINDER_ACTION) },
      MENU_RULE,
      {
        id: "markdown.due.remove",
        label: t("editor_menu.due.remove"),
        icon: "fmt-clear",
        run: () => void host.write((state) => {
          const task = dueTaskAt(state, Math.min(pos, state.doc.length));
          return task && task.boxFrom === found.task.boxFrom ? writeDue(state, task, null) : null;
        }),
      },
    ] : [],
    note: { kind: "note", id: host.docId() },
  };
}

/// La lettura di adesso di una cella: il testo del valore, se c'è.
function valueText(values: CellValues, ref: CellRef): string | null {
  const watch = values.watch(ref, () => {});
  const reading = watch.current();
  watch.stop();
  return reading?.state === "value" && !reading.error ? reading.text : null;
}

/// C11: il valore di una cella in mezzo al testo. «Ferma il valore» scrive
/// il valore di adesso al posto dell'embed: diventa testo e non segue più il
/// foglio.
function valueMenu(host: PlaceMenuHost, values: CellValues, root: HTMLElement): SurfaceMenu | null {
  let at = -1;
  host.view((view) => {
    at = view.posAtDOM(root);
    return true;
  });
  const embed = at < 0 ? null : host.read((state): { link: MarkdownLinkAt; ref: CellRef } | null => {
    const link = linkAt(state, at);
    if (link?.kind !== "wikilink" || !link.embed) return null;
    const ref = cellValueRef(link.page, link.heading);
    return ref ? { link, ref } : null;
  });
  if (!embed) return null;
  const { link, ref } = embed;
  const text = valueText(values, ref);
  const shown = (state: EditorState) => state.doc.sliceString(link.from, link.to);
  const source = host.read(shown);
  return {
    target: { kind: "value", name: `${fileName(ref.page)} · ${ref.part}` },
    context: [
      { id: "markdown.value.open", label: t("editor_menu.value.open"), icon: "fmt-open", run: () => values.open(ref) },
      ...(text === null ? [] : [{ id: "markdown.value.copy", label: t("editor_menu.value.copy"), icon: "copy", run: () => host.copy(text) }]),
      ...(host.editable() ? [{
        id: "markdown.value.freeze",
        label: t("editor_menu.value.freeze"),
        icon: "fmt-text",
        ...(text === null ? { enabled: false, description: t("editor_menu.value.freeze.none") } : {}),
        // Soltanto se l'embed è ancora quello: una modifica nel frattempo non
        // si sovrascrive.
        run: () => void host.write((state) =>
          text !== null && shown(state) === source ? { changes: { from: link.from, to: link.to, insert: text }, userEvent: "input" } : null),
      }] : []),
    ],
    note: { kind: "note", id: host.docId() },
  };
}

/// Il testo scelto dentro la scheda, se c'è.
function chosenIn(card: LiveCard): string | null {
  const selection = card.root.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.anchorNode || !card.root.contains(selection.anchorNode)) return null;
  const text = selection.toString();
  return text.trim() === "" ? null : text;
}

/// C21 e C22: la scheda di un PDF o di un documento. Le voci che la scheda
/// ha nella barra (Apri, Attiva, Annota, Mostra come, Togli dalla nota) sono
/// le stesse, coi nomi del menu.
function cardMenu(host: PlaceMenuHost, card: LiveCard): SurfaceMenu | null {
  const page = card.embed.page;
  const kind = card.kind ?? (/\.pdf$/i.test(page) ? "pdf" : /\.(?:docx?|odt|rtf)$/i.test(page) ? "document" : null);
  if (kind !== "pdf" && kind !== "document") return null;
  const range = card.range();
  if (!range) return null;
  const lineFrom = host.read((state) => state.doc.lineAt(Math.min(range.from, state.doc.length)).from);
  const group = markdownBlockGroup(host, lineFrom);
  if (!group || group.id !== "card") return null;
  const items = group.items;
  const name = fileName(page);
  const open = groupItem(items, "markdown.link.open", { label: t("editor_menu.card.open"), icon: "fmt-open" });
  const show = groupItem(items, "markdown.card.show", {});
  const remove = groupItem(items, "markdown.card.remove", { icon: "trash", danger: true });
  const removal: SurfaceMenuEntry[] = remove.length > 0 ? [MENU_RULE, ...remove] : [];
  const note = { kind: "note" as const, id: host.docId() };
  if (kind === "document") {
    const source = `![[${page}${card.embed.subpath ?? ""}]]`;
    return {
      target: { kind: "document", name },
      context: [
        ...groupItem(items, "markdown.card.activate", { label: t("editor_menu.card.edit"), icon: "pen" }),
        ...open,
        ...show,
        { id: "markdown.card.copy_link", label: t("editor_menu.link.copy"), icon: "fmt-link", run: () => host.copy(source) },
        ...removal,
      ],
      note,
    };
  }
  // La pagina dove si è nella scheda (stato della vista), o quella dell'embed.
  const number = (card.path === null ? null : host.liveCards?.pageOf(card.path, card.embed.subpath) ?? null)
    ?? pdfPassage(card.embed.subpath)?.page ?? 1;
  const pageLink = `[[${page}#page=${number}]]`;
  const chosen = chosenIn(card);
  const blocked = card.extractBlocked();
  return {
    target: { kind: "pdf", name: `${name} · ${t("editor_menu.card.page", { page: String(number) })}` },
    context: [
      ...(chosen === null ? [] : [
        { id: "markdown.card.copy", label: t("editor_menu.card.copy"), icon: "copy", chord: "Mod-c", run: () => host.copy(chosen) },
        { id: "markdown.card.copy_cited", label: t("editor_menu.card.copy_cited"), icon: "fmt-quote", run: () => host.copy(`${chosen} ${pageLink}`) },
        MENU_RULE,
      ]),
      ...(host.editable() ? [{
        id: "markdown.card.extract",
        label: t("editor_menu.card.extract"),
        icon: "fmt-quote",
        ...(blocked === null ? {} : { enabled: false, description: blocked }),
        run: () => void host.liveCards?.extract(card),
      }] : []),
      ...groupItem(items, "markdown.card.annotate", {}),
      { id: "markdown.card.page_link", label: t("editor_menu.card.page_link"), icon: "fmt-link", run: () => host.copy(pageLink) },
      MENU_RULE,
      ...open,
      ...show,
      ...removal,
    ],
    note,
  };
}

/// Le righe delle proprietà scritte (Sorgente, o lo YAML aperto): il menu delle
/// proprietà con gli appunti. Le voci dei blocchi riscriverebbero lo YAML.
export function writtenPropertiesMenu(host: PlaceMenuHost, pos: number, clipboard: SurfaceMenuClipboard): SurfaceMenu | null {
  const here = host.read((state) => {
    const range = frontmatterRange(state.doc);
    const end = range ? state.doc.lineAt(range.to - 1).to : -1;
    return pos <= end && touchesHeader(state) && selectionWithin(state, { from: 0, to: end });
  });
  return here ? { ...propertiesMenu(host), clipboard, commands: host.editable(), note: { kind: "note", id: host.docId() } } : null;
}

/// Le proprietà rese: aggiungere, copiare, svuotare.
export function propertiesMenu(host: PlaceMenuHost): SurfaceMenu {
  const writable = host.editable();
  const command = (run: typeof addProperty) => () => void host.view((view) => host.editable() && run(view));
  return {
    target: { kind: "properties" },
    context: [
      ...(writable ? [{ id: "markdown.property.add", label: t("editor.properties.add"), chord: "Mod-;", run: command(addProperty) }] : []),
      {
        id: "markdown.property.copy",
        label: t("editor_menu.properties.copy"),
        run: () => {
          const text = host.read((state) => {
            const range = frontmatterRange(state.doc);
            return range ? fileText(state, range.from, range.to) : null;
          });
          if (text !== null) host.copy(text);
        },
      },
      ...(writable ? [{ id: "markdown.property.clear", label: t("editor.properties.clear"), danger: true, run: command(clearProperties) }] : []),
    ],
  };
}
