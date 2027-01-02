// La testata della pagina (E3, H12, H13), la stessa in Scrittura e in
// Lettura: in quest'ordine la copertina, l'icona, il titolo, le proprietà in
// evidenza, «Altre N proprietà», «Aggiungi una proprietà» e la riga dei dati.
// In Sorgente non c'è: il frontmatter si legge com'è.
//
// Il titolo è il nome del file, e per la pagina di una cartella
// (`X/_index.md`, decisione 0229) il nome della cartella: in Scrittura si
// scrive in riga, e cambiarlo è una rinomina. Una nota con `title:` nel
// frontmatter mostra quello, e cambiarlo riscrive `title:` (`title-source.ts`). Icona, copertina, larghezza e
// carattere stanno nel frontmatter, scritti col codice delle proprietà
// (toppe mirate: commenti e ordine del YAML restano). Il file resta
// Markdown, e Sorgente mostra le stesse righe.
//
// Qui c'è soltanto il DOM e i suoi gesti, detti a un `PageHost`: chi ospita la
// testata (l'adattatore di CodeMirror, `../blocks/page.ts`, o la Lettura,
// `mountReadingHeader`) sa scrivere, rinominare e portare il cursore.
import type { EditorState } from "@codemirror/state";
import { createList, openPopover, textField, type PopoverHandle } from "../../../../../kit";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { iconEl } from "../../../../../ui/icons";
import { drawPageMark, pageMarkLabel, pageMarkValue } from "../../../../../ui/page-mark";
import type { NoticeMessage } from "../../../../../ui/notify";
import { markPresence } from "../../../../core/presence";
import type { PropertiesDisplay } from "../../../properties-display";
import { lastEntry, listItems, propertyBlock, type PropertyBlock, type PropertyEntry, type PropertyWrite } from "../properties";
import type { PropertyType } from "../../../../../host/enums.generated";
import { addedType, declaredType, emptyWriteFor, NO_TYPES, type PropertyTypes } from "./properties/kind";
import { entryStamp, propertyActions, type WriteOutcome } from "./properties/row";
import type { NewOption, RelationPort } from "./properties/values";
import { liveStrings } from "../strings";
import { coverElement, coverYOf } from "./cover";
import { foldedHeading } from "./title";
import { titleEntry } from "./title-source";
import { featuredProperties, propertiesElement, samePageProperties, type PageProperties } from "./featured";
import type { NoteType, NoteTypeList, NoteTypeState } from "../../../../../state/note-types";
import type { RelationLinkers } from "../../../../../state/relation-linkers";
import { openIconPicker } from "./icon-picker";
import { openTypeChooser, TYPE_KEY, typeIconElement, typeNoticeElement, typeStamp } from "./note-type";
import { errorText } from "../../../../../host/errors";
import { composingKey } from "../../../../../kit/ime";
import { declareField, declareUnsent } from "../../../../../state/open-fields";
import { focusableElements } from "../../../../../ui/a11y";
import { PAGE_FONTS, pageClassesWith } from "./classes";

export type { PageProperties } from "./featured";

export { PAGE_FONTS, pageClassesWith, type PageFont } from "./classes";

/// Ciò che la testata sa della pagina da chi la ospita.
/// Com'è andata una rinomina dal titolo: `null` riuscita senza un conto,
/// `{ links }` riuscita con quanti link che nominavano la pagina sono stati
/// aggiornati, una frase se non è andata.
export type PageRenameAnswer = string | { readonly links: number } | null;

export interface PageOptions {
  /// Il nome della pagina: il titolo.
  readonly page?: () => string | null;
  /// Dice all'utente com'è andata un'azione che non si vede nel testo.
  readonly notify?: (message: NoticeMessage, tone: "info" | "guasto") => void;
  /// La nota è la pagina di una cartella (`X/_index.md`).
  readonly folderPage?: () => boolean;
  /// Rinomina la pagina: `null` (o quanti link ha aggiornato) se è andata,
  /// altrimenti il perché no.
  readonly rename?: (name: string) => Promise<PageRenameAnswer>;
  /// Il nome che la pagina prende rinominata col titolo `name`
  /// (`Archivio/Nuova` → `Nuova`).
  readonly renamedPage?: (name: string) => string;
  /// Monta un'immagine (l'HTML della resa) e ne dà lo smontaggio.
  readonly mountImage?: (root: HTMLElement, html: string) => () => void;
  /// «Nuova sottopagina»: `null` se è andata, altrimenti il perché no.
  readonly subpage?: (name: string) => Promise<string | null>;
  /// Il registro dei tipi delle proprietà del vault (`properties.types`).
  readonly propertyTypes?: () => PropertyTypes;
  /// Dichiara il tipo di una proprietà nel registro del vault
  /// (`property.type.set`): `null` se è andata, altrimenti il perché no.
  readonly setPropertyType?: (key: string, type: PropertyType) => Promise<string | null>;
  /// Aggiunge un'opzione di Selezione o di Stato nel registro del vault
  /// (`property.option.set`): `null` se è andata, altrimenti il perché no.
  readonly addPropertyOption?: (key: string, option: NewOption) => Promise<string | null>;
  /// Le persone il cui nome combacia con il testo, per l'editor delle
  /// persone.
  readonly searchPeople?: (text: string) => Promise<string[]>;
  /// La cartella delle persone, `""` se spenta: dove nasce una persona nuova.
  readonly peopleFolder?: () => string;
  /// Le note delle Relazioni (T35): cercarle nel bersaglio, crearle, aprirle.
  readonly relations?: RelationPort;
  /// Il tipo (E5) che il valore `raw` di `tipo` nomina, se si sa già; `null`
  /// finché non si sa. Chi risponde rifà la testata quando lo sa.
  readonly noteType?: (raw: string) => NoteTypeState | null;
  /// I tipi del vault, per «Scegli il tipo».
  readonly listTypes?: () => Promise<NoteTypeList>;
  /// Apre la nota di un tipo.
  readonly openType?: (doc: string) => void;
  /// «In evidenza» in una nota con un tipo: scrive nel tipo, con l'annulla.
  readonly featureInType?: (type: NoteType, key: string, on: boolean) => void;
  /// «Collegata da»: le note che legano questa con una Relazione, se si
  /// sanno già (`page/linkers.ts`); `null` finché non si sanno. Chi risponde
  /// rifà la testata quando arrivano.
  readonly relationLinkers?: () => RelationLinkers | null;
}

/// Ciò che la testata mostra, letto dallo stato e dalle opzioni.
export interface PageData {
  /// Il titolo grande: `title:` del frontmatter, se è un testo, se no il nome
  /// della pagina.
  readonly title: string;
  /// Da dove viene il titolo: cambiarlo rinomina il file (`file`) o riscrive
  /// `title:` (`property`).
  readonly titleFrom: "file" | "property";
  /// Il nome della pagina (del file, o della cartella di cui è la pagina).
  readonly page: string;
  /// L'impronta della voce `title` (`entryStamp`), quando il titolo viene da
  /// lì: la scrittura dal titolo non copre un valore cambiato intanto.
  readonly titleStamp: string | null;
  readonly folder: boolean;
  readonly icon: string | null;
  readonly cover: string | null;
  /// `cover-y:`, da 0 a 100; `null` il centro.
  readonly coverY: number | null;
  readonly classes: readonly string[];
  readonly description: boolean;
  readonly readOnly: boolean;
  readonly renamable: boolean;
  readonly subpages: boolean;
  /// Il frontmatter non si legge: la testata lo dice e non ci scrive.
  readonly unreadable: boolean;
  /// Le proprietà della testata; `null` in `source`, dove resta lo YAML.
  readonly properties: PageProperties | null;
  /// Il tipo che la nota nomina (E5): `null` se non ne nomina uno, o finché
  /// non si sa.
  readonly noteType: NoteTypeState | null;
}

/// La testata di questo stato. `block` è il frontmatter già letto, se chi
/// chiama lo ha; `factTags` dice che la riga dei dati mostra le etichette (se
/// no, `tags:` è una proprietà come le altre).
export function pageData(
  state: EditorState,
  options: PageOptions,
  display: PropertiesDisplay,
  block: PropertyBlock | null = propertyBlock(state),
  open = false,
  factTags = false,
): PageData {
  const entries = block?.entries ?? [];
  const value = (key: string) => lastEntry(entries, key)?.value ?? null;
  const raw = value(TYPE_KEY);
  const noteType = raw === null ? null : options.noteType?.(raw) ?? null;
  const typed = noteType?.state === "typed" ? noteType.type : null;
  const split = featuredProperties(entries, factTags, typed ? typed.featured : null);
  const unreadable = block?.unreadable ?? false;
  const page = options.page?.() ?? "";
  const folder = options.folderPage?.() ?? false;
  const own = titleEntry(block, folder);
  return {
    title: own ? own.value.trim() : page,
    titleFrom: own ? "property" : "file",
    page,
    titleStamp: own ? entryStamp(own) : null,
    folder,
    // Un'emoji o una figura (`icon: fub:book`); un path o un indirizzo
    // scritto da un'altra app non è un'icona (`page-mark.ts`).
    icon: pageMarkValue(value("icon")),
    cover: value("cover")?.trim() || null,
    coverY: coverYOf(value("cover-y")),
    classes: listItems(value("cssclasses")),
    description: entries.some((entry) => entry.key === "description"),
    readOnly: state.readOnly,
    renamable: options.rename !== undefined,
    subpages: options.subpage !== undefined,
    unreadable,
    // Un frontmatter che non si legge la testata lo dice anche in `source`:
    // gli strumenti tacciono, e la ragione si legge lì.
    properties: display === "source" && !unreadable ? null : {
      display: display === "hidden" ? "hidden" : "visible",
      featured: split.featured,
      rest: split.rest,
      unreadable,
      open,
      types: options.propertyTypes?.() ?? NO_TYPES,
      type: typed,
      linkers: options.relationLinkers?.() ?? [],
    },
    noteType: noteType?.state === "untyped" ? null : noteType,
  };
}

/// La stessa testata, a parte la riga dei dati.
export function samePage(a: PageData, b: PageData): boolean {
  return a.title === b.title && a.titleFrom === b.titleFrom && a.page === b.page && a.titleStamp === b.titleStamp
    && a.folder === b.folder && a.icon === b.icon && a.cover === b.cover
    && a.coverY === b.coverY && a.description === b.description
    && a.readOnly === b.readOnly && a.renamable === b.renamable && a.subpages === b.subpages
    && a.unreadable === b.unreadable && typeStamp(a.noteType) === typeStamp(b.noteType)
    && a.classes.length === b.classes.length && a.classes.every((name, i) => name === b.classes[i])
    && samePageProperties(a.properties, b.properties);
}

/// Chi ospita la testata: Scrittura (l'editor) o Lettura.
export interface PageHost {
  /// Scrittura: il titolo è un campo, gli strumenti compaiono al passaggio.
  /// Lettura: la testata si guarda.
  readonly writing: boolean;
  readonly mountImage?: (root: HTMLElement, html: string) => () => void;
  /// Scrive (o toglie, con `null`) una proprietà della pagina, con un passo
  /// d'annullamento suo. `gone` è una proprietà che dipende dal valore di
  /// prima e se ne va con lui, nello stesso passo.
  writeProperty(key: string, value: PropertyWrite | null, gone?: string): void;
  /// Lo stesso, da un editor delle proprietà: scrive solo se la voce vale
  /// ancora `expected` (`entryStamp`), se no dice `conflict` (T8).
  writePropertyChecked(key: string, value: PropertyWrite | null, expected: string | null): WriteOutcome;
  /// «Togli dalla nota»: come `writePropertyChecked` con `null`, con
  /// l'avviso «Tolta» e il suo «Annulla». Senza, si toglie senza avviso.
  removeProperty?(key: string, expected: string | null): WriteOutcome;
  /// La voce di `key` adesso.
  currentProperty(key: string): PropertyEntry | undefined;
  /// Rinomina la chiave nella nota: `null` se è andata, se no il perché no.
  renameProperty(key: string, name: string): string | null;
  /// «Metti in evidenza» o «Togli dall'evidenza».
  featureProperty(key: string, on: boolean): void;
  /// Dichiara il tipo nel registro del vault.
  setPropertyType?(key: string, type: PropertyType): Promise<string | null>;
  /// Aggiunge un'opzione di Selezione o di Stato nel registro del vault.
  addPropertyOption?(key: string, option: NewOption): Promise<string | null>;
  /// Le persone per l'editor delle persone.
  searchPeople?(text: string): Promise<string[]>;
  /// La cartella delle persone, dove nasce una persona nuova.
  peopleFolder?(): string;
  /// Le note delle Relazioni: cercarle, crearle, aprirle.
  readonly relations?: RelationPort;
  /// «Scegli il tipo»: i tipi del vault, e la scelta scritta nella nota.
  listTypes?(): Promise<NoteTypeList>;
  chooseType?(type: NoteType): void;
  /// Apre la nota di un tipo (un tipo che non si legge si corregge lì).
  openType?(doc: string): void;
  /// Le classi della pagina adesso, per il menu «…».
  classes(): readonly string[];
  /// Rinomina col titolo scritto; `null` (o quanti link ha aggiornato) se
  /// è andata.
  rename?(name: string): Promise<PageRenameAnswer>;
  /// Il titolo che la pagina mostra dopo una rinomina riuscita col titolo
  /// `name`: per `Archivio/Nuova` è `Nuova`.
  renamedTitle?(name: string): string;
  /// Il titolo che viene da `title:` (UX-413): riscrive la voce, se vale
  /// ancora `expected` (`entryStamp`), con un passo d'annullamento, e l'H1
  /// ripiegato nello stesso gesto. Il file non cambia nome.
  writeTitle?(name: string, expected: string | null): WriteOutcome;
  notify?(message: NoticeMessage, tone: "info" | "guasto"): void;
  /// «Nuova sottopagina»: crea, scrive il link e dice com'è andata.
  subpage?(name: string): Promise<void>;
  /// Il valore di una proprietà premuto: lo YAML si apre su quella voce.
  openProperty(at: number): void;
  /// «Aggiungi una descrizione»: la voce `description:` da scrivere.
  addDescription(): void;
  /// ↓ dall'ultima voce della testata, Invio ed Esc dal titolo: al testo.
  toBody(): void;
  /// Dopo una scelta in un riquadro: il fuoco torna al testo.
  focusText(): void;
  /// Il titolo è cambiato fuori dal testo (una rinomina riuscita).
  refresh(): void;
  /// Annulla e ripeti della nota, da Ctrl+Z e Ctrl+Maiusc+Z (o Ctrl+Y) nel
  /// titolo che non ha una modifica sua: un passo per tasto.
  undo?(): void;
  redo?(): void;
  /// L'altezza della testata è cambiata.
  measure(): void;
  /// «Altre N proprietà» aperto o chiuso.
  readonly more: { readonly open: boolean; set(open: boolean): void };
  /// Un riquadro della testata (icona, copertina, sottopagina, «…») si è
  /// aperto o chiuso: chi ospita non rifà la testata sotto un riquadro aperto.
  popover?(open: boolean): void;
}

/// La testata di `data`, in `root` (svuotata) o in un elemento nuovo. Ogni
/// ascoltatore e ogni riquadro aperto vivono in `life`.
export function renderPageHeader(data: PageData, host: PageHost, life: Lifetime, root: HTMLElement = document.createElement("div")): HTMLElement {
  const editable = host.writing && !data.readOnly;
  // In un frontmatter che non si legge non si scrive niente: niente
  // strumenti, niente icona da cambiare, niente copertina da spostare.
  const writable = editable && !data.unreadable;
  root.replaceChildren();
  root.removeAttribute("aria-busy");
  root.className = "cm-fub-page";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", liveStrings.t("page.label"));
  if (data.cover) root.dataset.cover = "true";
  else delete root.dataset.cover;
  let popover: PopoverHandle | null = null;
  const closePopover = () => {
    popover?.close();
    popover = null;
  };
  life.add(closePopover);
  const opener = (open: typeof openCoverDialog) => (anchor: HTMLElement) => {
    closePopover();
    host.popover?.(true);
    popover = open(host, anchor, data, life, () => {
      popover = null;
      host.popover?.(false);
    });
  };
  const iconButton = opener((host, anchor, data, life, closed) => openIconPicker(host, anchor, data, life, closed, root));
  const coverButton = opener(openCoverDialog);
  const subpageButton = opener(openSubpageDialog);
  // Gli strumenti che la riga ha nascosto perché non ci stavano: il menu «⋯»
  // li offre in cima, e li apre dallo stesso «⋯».
  let crowded: () => readonly PageMenuAction[] = () => [];
  const moreButton = opener((host, anchor, data, life, closed) => openPageMenu(host, anchor, data, life, closed, crowded()));

  if (data.cover) {
    root.append(coverElement(data.cover, data.coverY, {
      editable: writable,
      mountImage: host.mountImage,
      change: coverButton,
      reposition: (y) => host.writeProperty("cover-y", y),
      measure: () => host.measure(),
    }, life));
  }

  // Un valore che questa versione non sa disegnare (un nome sconosciuto, una
  // parola) non si mostra, e torna «Aggiungi un'icona» per sceglierne un'altra.
  const label = pageMarkLabel(data.icon);
  const typed = data.noteType?.state === "typed" ? data.noteType.type : null;
  // Senza un'icona sua la nota mostra quella del suo tipo; sceglierne una la
  // scrive nella nota.
  const typeIcon = !(data.icon && label !== null) && typed?.icon ? typed : null;
  if (typeIcon) root.append(typeIconElement(typeIcon, host.writing, writable, iconButton, life));
  else if (data.icon && label !== null) {
    const icon = document.createElement(host.writing ? "button" : "span");
    icon.className = "cm-fub-page-icon";
    drawPageMark(icon, data.icon);
    if (icon instanceof HTMLButtonElement) {
      icon.type = "button";
      icon.setAttribute("aria-label", liveStrings.t("page.icon.change", { icon: label }));
      icon.disabled = !writable;
      life.listen(icon, "click", () => iconButton(icon));
    } else {
      icon.setAttribute("role", "img");
      icon.setAttribute("aria-label", label);
    }
    root.append(icon);
  }

  if (writable) {
    const tools = document.createElement("div");
    tools.className = "cm-fub-page-tools";
    markPresence(tools, "hover");
    // Come nel prototipo: la figura davanti, poi il nome.
    const actions = new Map<HTMLButtonElement, PageMenuAction>();
    const tool = (icon: string | null, text: string, run: (button: HTMLButtonElement) => void): HTMLButtonElement => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cm-fub-page-tool";
      if (text) actions.set(button, { id: `tool-${actions.size}`, label: text, run });
      const figure = icon ? iconEl(icon) : null;
      figure?.setAttribute("aria-hidden", "true");
      // Senza la figura (il set non la porta) resta il nome, o «⋯».
      const name = document.createElement("span");
      name.textContent = text || (figure ? "" : "⋯");
      button.replaceChildren(...(figure ? [figure] : []), ...(name.textContent ? [name] : []));
      life.listen(button, "click", () => run(button));
      tools.append(button);
      return button;
    };
    if (label === null && !typeIcon) tool("fmt-icon", liveStrings.t("page.icon.add"), iconButton).dataset.tool = "icon";
    if (!data.cover) tool("fmt-cover", liveStrings.t("page.cover.add"), coverButton);
    if (!data.description) tool("fmt-text", liveStrings.t("page.description.add"), () => host.addDescription());
    if (data.subpages) tool("notes", liveStrings.t("page.subpage.add"), subpageButton);
    const more = tool("fmt-more", "", moreButton);
    more.classList.add("cm-fub-page-more");
    more.setAttribute("aria-label", liveStrings.t("page.more"));
    more.setAttribute("aria-haspopup", "menu");
    root.append(tools);
    toolActions.set(more, () => [...actions.values()]);
    crowded = () => [...actions].filter(([button]) => button.hidden).map(([, action]) => action);
    fitTools(tools, more, life);
  }

  root.append(host.writing ? titleField(data, host, root, life) : titleHeading(data));

  // Un tipo che non c'è, non si legge o non è un nome: la testata lo dice,
  // e dove si scrive offre «Scegli il tipo». La nota non cambia da sola.
  const listTypes = host.listTypes;
  const chooseType = host.chooseType;
  // «Scegli il tipo»: dall'avviso e dal valore di `tipo` (T35).
  // Un secondo clic mentre l'elenco arriva: vale la risposta dell'ultimo.
  let asked = 0;
  const openChooser = writable && listTypes && chooseType ? (anchor: HTMLElement) => {
    closePopover();
    host.popover?.(true);
    const question = ++asked;
    void listTypes().then((list) => {
      if (question !== asked) return;
      if (life.closed || !anchor.isConnected) {
        host.popover?.(false);
        return;
      }
      popover = openTypeChooser(anchor, list, (type) => {
        chooseType(type);
        host.focusText();
      }, life, () => {
        popover = null;
        host.popover?.(false);
      });
    }, (error: unknown) => {
      if (question !== asked) return;
      host.popover?.(false);
      host.notify?.(liveStrings.t("page.type.list_failed", { reason: errorText(error, "specie") }), "guasto");
    });
  } : undefined;
  const notice = typeNoticeElement(data.noteType, {
    open: host.openType ? (doc) => host.openType!(doc) : undefined,
    choose: openChooser,
  }, life);
  if (notice) root.append(notice);

  if (data.properties) {
    const section = propertiesElement(data.properties, {
      editable: writable,
      types: data.properties.types,
      open: (at) => host.openProperty(at),
      add: (anchor) => propertyActions.run((actions) => actions.openAddPropertyMenu(anchor, {
        types: data.properties!.types,
        current: (key) => host.currentProperty(key),
        declares: host.setPropertyType !== undefined,
        choose: (key, type) => void addNamedProperty(host, root, data.properties!.types, key, type),
        editing: (open) => host.popover?.(open),
      }, life), () => !life.closed),
      more: host.more,
      measure: () => host.measure(),
      write: (key, value, expected) => host.writePropertyChecked(key, value, expected),
      remove: host.removeProperty ? (key, expected) => host.removeProperty!(key, expected) : undefined,
      current: (key) => host.currentProperty(key),
      renameKey: (key, name) => host.renameProperty(key, name),
      feature: (key, on) => host.featureProperty(key, on),
      setType: host.setPropertyType ? (key, type) => host.setPropertyType!(key, type) : undefined,
      addOption: host.addPropertyOption ? (key, option) => host.addPropertyOption!(key, option) : undefined,
      searchPeople: host.searchPeople ? (text) => host.searchPeople!(text) : undefined,
      peopleFolder: host.peopleFolder ? () => host.peopleFolder!() : undefined,
      relations: host.relations,
      chooseType: openChooser,
      notify: host.notify ? (message, tone) => host.notify!(message, tone) : undefined,
      editing: (open) => host.popover?.(open),
    }, life);
    if (section) root.append(section);
  }

  // ↑ ↓ fra il titolo e le voci della testata; dall'ultima, il testo.
  if (host.writing) {
    life.listen(root, "keydown", (event) => {
      if (composingKey(event) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const stops = pageStops(root);
      const index = stops.indexOf(event.target as HTMLElement);
      if (index === -1) return;
      event.preventDefault();
      event.stopPropagation();
      const next = stops[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) next.focus();
      else if (event.key === "ArrowDown") host.toBody();
    });
    // Per il Tab la testata viene prima del testo (`../../../tab-exit.ts`):
    // Tab dalla sua ultima voce torna al testo, con la selezione di prima, invece di
    // saltarlo verso le voci dopo nel contenuto.
    life.listen(root, "keydown", (event) => {
      if (event.key !== "Tab" || event.shiftKey || event.defaultPrevented) return;
      if (composingKey(event) || event.altKey || event.ctrlKey || event.metaKey) return;
      const stops = focusableElements(root);
      if (stops.length === 0 || event.target !== stops[stops.length - 1]) return;
      event.preventDefault();
      host.focusText();
    });
  }
  return root;
}

/// La scelta del menu «Aggiungi una proprietà»: la voce vuota del tipo entra
/// nella nota (un passo d'annullamento), il tipo nuovo va nel registro del
/// vault, poi l'editor del valore si apre, come `addP` nel prototipo (2819).
/// Una voce che la nota ha già non si riscrive: si apre la sua.
async function addNamedProperty(host: PageHost, root: HTMLElement, types: PropertyTypes, key: string, chosen: PropertyType | null): Promise<void> {
  if (!host.currentProperty(key)) {
    const type = addedType(types, key, chosen);
    if (host.writePropertyChecked(key, emptyWriteFor(type), null) !== "written") return;
    // Il testo è ciò che una voce vuota dice da sé; gli altri tipi nuovi si
    // dichiarano, e valgono per tutto il vault (il piede del menu lo dice).
    if (type !== "text" && declaredType(types, key) !== type && host.setPropertyType) {
      const problem = await host.setPropertyType(key, type).catch((error: unknown) => errorText(error, "specie"));
      if (problem !== null) host.notify?.(liveStrings.t("page.properties.type.failed", { key, reason: problem }), "guasto");
    }
  }
  // La testata si è rifatta con la scrittura (e col registro nuovo): l'editor
  // si apre sulla riga nuova.
  revealProperty(root, key);
}

/// Porta in vista la riga di `key` («Altre N» si apre, se ci sta dietro) e
/// ne apre l'editor; un sì/no prende soltanto il fuoco, il clic lo
/// cambierebbe.
function revealProperty(root: HTMLElement, key: string): void {
  if (!root.isConnected) return;
  const find = () => [...root.querySelectorAll<HTMLElement>(".cm-fub-page-prop")].find((row) => row.dataset.key === key);
  let row = find();
  if (!row) {
    root.querySelector<HTMLElement>(".cm-fub-page-props-more[aria-expanded=false]")?.click();
    row = find();
  }
  const value = row?.querySelector<HTMLElement>(".cm-fub-page-prop-value");
  if (!value) return;
  if (row!.dataset.kind === "checkbox") value.focus();
  else value.click();
}

/// I posti della testata dove si ferma ↑ ↓: il titolo, i valori delle
/// proprietà, «Altre N» e «Aggiungi una proprietà».
export function pageStops(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-page-nav]")];
}

/// Il titolo in Lettura: il nome, come intestazione.
function titleHeading(data: PageData): HTMLElement {
  const title = document.createElement("div");
  title.className = "cm-fub-page-title";
  title.setAttribute("role", "heading");
  title.setAttribute("aria-level", "1");
  title.textContent = data.title;
  return title;
}

/// Ctrl (o Cmd)+Z annulla; con Maiusc, o Ctrl+Y, ripete.
function historyKey(event: KeyboardEvent): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && !event.shiftKey ? "redo" : null;
}

/// L'avviso di una rinomina riuscita, come il prototipo (riga 4441): il nome
/// nuovo del file (o della cartella, per la pagina di una cartella) e, se ce
/// ne sono, quanti link che la nominano sono stati aggiornati. Senza link, o
/// senza un conto, la frase resta quella corta.
export function renamedNotice(name: string, links: number): string {
  if (links <= 0) return liveStrings.t("page.renamed", { name });
  return liveStrings.plural(links, "page.renamed.links.one", "page.renamed.links", { name, count: links });
}

/// La nota appena nata col nome di serie (UX-412): il cursore va nel titolo,
/// col nome scelto, così ciò che si scrive per primo è il nome. Finché il
/// fuoco resta lì anche Tab porta al testo, come Invio. Torna `false` se il
/// titolo non si scrive (sola lettura, nessuna rinomina).
export function focusTitleForNaming(root: Element): boolean {
  const title = root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title");
  if (!title || title.readOnly) return false;
  title.dataset.naming = "";
  title.focus({ preventScroll: true });
  title.select();
  return true;
}

/// L'avviso del titolo scritto in `title:`: la riga finita nel file, e il nome
/// del file che resta.
function titleWrittenNotice(name: string, page: string): string {
  return liveStrings.t("page.title.written", { name, file: `${page}.md` });
}

/// Il titolo su una riga sola: ogni a capo (incollato, trascinato, dettato),
/// con gli spazi attorno, diventa uno spazio. Il nome di un file e `title:`
/// non hanno righe.
export function oneLineTitle(text: string): string {
  return text.replace(/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g, " ");
}

/// Il campo del titolo alto quanto le righe in cui va a capo, come il titolo
/// del prototipo (`.ptitle`, un blocco che cresce col testo). Torna `true`
/// se l'altezza è cambiata. Fuori dal documento non c'è niente da misurare.
export function fitPageTitle(title: HTMLTextAreaElement): boolean {
  if (!title.isConnected) return false;
  const before = title.style.height;
  title.style.height = "auto";
  title.style.height = `${title.scrollHeight}px`;
  return title.style.height !== before;
}

/// Una rinomina partita dal titolo e non ancora tornata. Sta con la testata e
/// non col campo: la nota può cambiare intanto e la testata si ridisegna, e il
/// campo nuovo la segue al posto di quello vecchio.
interface TitleRename {
  readonly name: string;
  /// Il nome di prima: un titolo che lo ripete (`Nota.md` su `Nota`) non ha
  /// rinominato niente.
  readonly from: string;
  /// Un rifiuto lascia nel campo il testo scritto, e non avvisa: lo dice chi
  /// l'ha chiesta.
  keep: boolean;
  readonly answer: Promise<PageRenameAnswer>;
}
const RENAMES = new WeakMap<HTMLElement, TitleRename>();

/// Il titolo che ogni campo ha già scritto, o quello con cui è nato.
const WRITTEN = new WeakMap<HTMLTextAreaElement, string>();

/// Nel campo del titolo c'è del testo che nessuno ha ancora scritto.
export function pageTitleTyped(title: HTMLTextAreaElement): boolean {
  return title.value !== WRITTEN.get(title);
}

/// Il titolo in Scrittura: un campo che va a capo come il titolo del
/// prototipo, su più righe se il nome è lungo, ma senza a capo veri. Invio o
/// l'uscita rinominano (o, per il titolo che viene da `title:`, riscrivono la
/// voce), Esc torna al nome di prima; Invio ed Esc portano al testo.
function titleField(data: PageData, host: PageHost, root: HTMLElement, life: Lifetime): HTMLTextAreaElement {
  // Un `textarea` e non un `input`: un `input` sta su una riga e taglia il
  // nome lungo; un `contenteditable` dentro il testo di CodeMirror
  // perderebbe valore, selezione, sola lettura e segnaposto del campo.
  const title = document.createElement("textarea");
  const fromProperty = data.titleFrom === "property";
  title.rows = 1;
  title.className = "cm-fub-page-title";
  title.dataset.pageNav = "";
  title.dataset.titleFrom = data.titleFrom;
  /// Il campo dice `name`, e non ha niente da scrivere.
  const settle = (name: string): void => {
    WRITTEN.set(title, name);
    title.value = name;
  };
  const current = (): string => WRITTEN.get(title)!;
  settle(data.title);
  title.spellcheck = false;
  title.autocomplete = "off";
  title.setAttribute("aria-label", liveStrings.t("page.title"));
  // Svuotato, il campo dice cosa manca, come il prototipo (`.ptitle:empty`).
  title.placeholder = liveStrings.t("page.title.placeholder");
  title.title = liveStrings.t(fromProperty ? "page.title.property" : data.folder ? "page.title.folder" : "page.title.file");
  title.readOnly = data.readOnly || (fromProperty ? data.unreadable || !host.writeTitle : !data.renamable || !host.rename);
  const locked = title.readOnly;
  /// La scrittura del titolo in volo; la ragione se non riesce.
  let writing: Promise<string | null> | null = null;
  // L'altezza segue le righe: quando cambia, chi ospita rimisura la testata.
  const fit = (): void => {
    if (fitPageTitle(title)) host.measure();
  };
  const restore = (): void => {
    title.value = current();
    fit();
  };
  // A larghezza nuova (il riquadro stretto, la finestra) il nome va a capo
  // altrove; la prima osservazione arriva quando il campo entra nella pagina.
  if (typeof ResizeObserver !== "undefined") {
    let width = -1;
    const observer = new ResizeObserver(() => {
      const next = title.clientWidth;
      if (next === width) return;
      width = next;
      fit();
    });
    observer.observe(title);
    life.add(() => observer.disconnect());
  }
  // Il carattere del titolo può arrivare dopo il primo disegno, e le righe
  // cambiano con lui.
  void title.ownerDocument.fonts?.ready.then(() => {
    if (!life.closed) fit();
  });
  // Un a capo non entra: incollato o trascinato diventa uno spazio, e il
  // cursore resta dopo il testo entrato.
  life.listen(title, "input", () => {
    const value = title.value;
    const flat = oneLineTitle(value);
    if (flat !== value) {
      const caret = oneLineTitle(value.slice(0, title.selectionEnd)).length;
      title.value = flat;
      title.setSelectionRange(caret, caret);
    }
    fit();
  });
  // Il fuoco che arriva dal mouse (un clic sul titolo, «Nuova nota» cliccata)
  // si vede dal cursore d'accento, come nel prototipo; quello che arriva
  // dalla tastiera (Tab, Ctrl+N, la freccia dal testo) anche dall'alone dei
  // campi, perché chi non usa il mouse veda dov'è. Decide l'ultimo gesto
  // prima del fuoco, come fa il browser per `:focus-visible` sui pulsanti.
  let byPointer = false;
  const doc = title.ownerDocument;
  life.listen(doc, "pointerdown", () => { byPointer = true; }, { capture: true });
  life.listen(doc, "keydown", () => { byPointer = false; }, { capture: true });
  life.listen(title, "focus", () => {
    if (byPointer) title.dataset.pointer = "";
    else delete title.dataset.pointer;
  });
  life.listen(title, "blur", () => { delete title.dataset.pointer; });
  // Il titolo della nota non si trascina come testo o blocco.
  life.listen(title, "dragstart", (event) => { event.preventDefault(); });
  // Il titolo di `title:`: una scrittura nel frontmatter, con l'H1 ripiegato,
  // e il file tiene il suo nome.
  let refused = false;
  const writeTitle = (name: string, keep: boolean): string | null => {
    // La scrittura ridisegna la testata prima di tornare: il campo dice già il
    // titolo nuovo, e quello rifatto non ci rimette il testo battuto.
    const before = current();
    const text = title.value;
    settle(name);
    const outcome = host.writeTitle!(name, data.titleStamp);
    if (outcome !== "written") {
      settle(before);
      title.value = text;
      refused = outcome === "refused";
      // Aprire le proprietà ha ridisegnato la testata: il testo che nessuno ha
      // scritto passa al campo che ora si vede.
      const shown = keep && life.closed ? root.querySelector<HTMLTextAreaElement>("textarea.cm-fub-page-title") : null;
      if (shown && shown !== title && !shown.readOnly) {
        shown.value = text;
        if (fitPageTitle(shown)) host.measure();
      }
    }
    if (outcome === "written") {
      host.notify?.(titleWrittenNotice(name, data.page), "info");
      return null;
    }
    const reason = liveStrings.t(outcome === "conflict" ? "page.title.conflict" : "page.title.refused");
    if (keep) return reason;
    // Aprire lo YAML può aver già ridisegnato la testata (`life.closed`):
    // il campo vecchio non si tocca più, ma l'avviso va detto comunque.
    if (!life.closed) restore();
    if (host.notify) {
      host.notify(reason, "guasto");
      return null;
    }
    return reason;
  };
  const typed = (): string => oneLineTitle(title.value).trim();
  /// Il campo dice davvero un titolo diverso: non è il testo con cui è nato,
  /// e togliere o aggiungere spazi ai bordi non conta come rinomina.
  const changed = (): boolean => {
    if (!pageTitleTyped(title)) return false;
    const name = typed();
    const base = current();
    return name !== "" && name !== base && name !== oneLineTitle(base).trim();
  };
  const writable = (): boolean => writing === null && !title.readOnly && Boolean(fromProperty ? host.writeTitle : host.rename);
  /// Scrive il titolo. Con `keep` un rifiuto non rimette quello di prima e non
  /// avvisa: torna la ragione, e il testo resta nel campo.
  const commit = async (keep = false): Promise<string | null> => {
    if (!writable()) {
      const run = RENAMES.get(root);
      if (run && keep) run.keep = true;
      return writing;
    }
    if (!changed()) {
      restore();
      return null;
    }
    const name = typed();
    if (fromProperty) return writeTitle(name, keep);
    const run: TitleRename = {
      name,
      from: current(),
      keep,
      answer: host.rename!(name).catch((error: unknown) =>
        liveStrings.t("page.rename_failed", { name, reason: errorText(error, "specie") })),
    };
    RENAMES.set(root, run);
    // Prima di chi la segue: a rinomina tornata nessun campo nuovo la trova.
    void run.answer.then(() => RENAMES.delete(root));
    writing = follow(run);
    return writing;
  };
  const follow = async (run: TitleRename): Promise<string | null> => {
    title.readOnly = true;
    root.setAttribute("aria-busy", "true");
    const problem = await run.answer;
    writing = null;
    root.removeAttribute("aria-busy");
    // La testata si è ridisegnata: l'esito è del campo nuovo.
    if (life.closed) return typeof problem === "string" ? problem : null;
    title.readOnly = locked;
    if (typeof problem === "string") {
      if (run.keep) return problem;
      restore();
      host.notify?.(problem, "guasto");
      return problem;
    }
    // Il nome che la pagina ha preso, non il testo battuto: `Archivio/Nuova` ha
    // già spostato il file, e riscriverlo lo sposterebbe di nuovo.
    settle(host.renamedTitle?.(run.name) ?? run.name);
    fit();
    // L'estensione scritta nel titolo il file ce l'ha già: non si dice doppia.
    const stem = data.folder ? run.name : run.name.replace(/(?<=[^/])\.md$/i, "");
    if (stem !== run.from) host.notify?.(renamedNotice(data.folder ? stem : `${stem}.md`, problem?.links ?? 0), "info");
    host.refresh();
    return null;
  };
  const going = RENAMES.get(root);
  if (going && !fromProperty) {
    title.value = going.name;
    writing = follow(going);
  }
  life.add(declareField({
    name: () => data.page,
    holds: () => writing !== null || (writable() && changed()),
    text: () => (writing === null ? typed() : null),
    // La rinomina, non il campo: un ridisegno della testata lo rifà.
    mark: () => RENAMES.get(root) ?? null,
    at: () => title,
    commit: async () => {
      const problem = await commit(true);
      if (problem !== null) throw new Error(problem);
    },
  }));
  life.listen(title, "keydown", (event) => {
    if (composingKey(event)) return;
    // Il titolo senza una modifica sua non ha niente da annullare: Ctrl+Z vale
    // per la nota, come col fuoco nel testo, invece di non fare niente (o di
    // lasciar fare a WebKit un annulla suo, un passo sì e uno no). Chi ha
    // scritto nel titolo annulla prima ciò che ha scritto lì (IMP-6105).
    const history = historyKey(event);
    if (history && title.value === current()) {
      const run = history === "undo" ? host.undo : host.redo;
      if (run) {
        event.preventDefault();
        event.stopPropagation();
        run();
      }
      return;
    }
    // Tab porta al testo solo nella nota appena nata, dove il titolo è il
    // primo passo (`focusTitleForNaming`); altrove resta il giro dei controlli.
    const naming = event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
      && title.dataset.naming !== undefined;
    if (event.key === "Enter" || naming) {
      event.preventDefault();
      event.stopPropagation();
      refused = false;
      void commit();
      // Rifiutato, il cursore è già sulla voce da correggere.
      if (!refused) host.toBody();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      restore();
      host.toBody();
    }
  });
  life.listen(title, "blur", () => {
    delete title.dataset.naming;
    void commit();
  });
  return title;
}

/// La copertina: un'immagine del vault (il path, come in `![](…)`), un colore
/// (`#a3c4f3`) o un indirizzo; «Togli la copertina» se ce n'è una.
function openCoverDialog(host: PageHost, anchor: HTMLElement, data: PageData, life: Lifetime, closed: () => void): PopoverHandle {
  const own = openLifetime();
  const body = document.createElement("div");
  body.className = "cm-fub-page-picker";
  const apply = () => {
    const value = field.value().trim();
    popover.close();
    host.writeProperty("cover", value || null, "cover-y");
    host.focusText();
  };
  const field = textField({
    label: liveStrings.t("page.cover.field"),
    value: data.cover ?? "",
    lifetime: own,
    onSubmit: apply,
  });
  const actions = document.createElement("div");
  actions.className = "cm-fub-page-actions";
  const use = document.createElement("button");
  use.type = "button";
  use.className = "cm-fub-page-tool";
  use.textContent = liveStrings.t("page.cover.apply");
  own.listen(use, "click", apply);
  actions.append(use);
  if (data.cover) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "cm-fub-page-tool";
    remove.textContent = liveStrings.t("page.cover.remove");
    own.listen(remove, "click", () => {
      popover.close();
      host.writeProperty("cover", null, "cover-y");
      host.focusText();
    });
    actions.append(remove);
  }
  body.append(field.element, actions);
  // Un clic fuori lascia la copertina di prima: chi chiude Fub si ferma sul testo.
  own.add(declareUnsent({
    name: () => liveStrings.t("page.cover.dialog"),
    field: () => field.input,
    holds: () => field.value().trim() !== (data.cover ?? "").trim(),
    gesture: "confirm",
  }));
  const popover = openPopover({
    anchor,
    content: body,
    label: liveStrings.t("page.cover.dialog"),
    placement: "bottom",
    align: "start",
    className: "cm-fub-page-popover",
    lifetime: life,
    onClose: () => {
      own.close();
      closed();
    },
  });
  field.focus();
  return popover;
}

/// «Nuova sottopagina»: il nome, e che cosa succederà alla pagina. Se la
/// pagina non è ancora quella di una cartella, il riquadro lo dice prima di
/// «Crea»: è la domanda. A cose fatte chi ospita scrive il link.
function openSubpageDialog(host: PageHost, anchor: HTMLElement, data: PageData, life: Lifetime, closed: () => void): PopoverHandle {
  const own = openLifetime();
  const body = document.createElement("div");
  body.className = "cm-fub-page-picker";
  let busy = false;
  const create = async () => {
    const name = field.value().trim();
    if (busy || !host.subpage || name === "") return;
    busy = true;
    popover.close();
    await host.subpage(name);
  };
  const field = textField({
    label: liveStrings.t("page.subpage.field"),
    lifetime: own,
    onSubmit: () => void create(),
  });
  const note = document.createElement("p");
  note.className = "cm-fub-page-note";
  note.textContent = liveStrings.t(data.folder ? "page.subpage.inside" : "page.subpage.move", { page: data.page });
  const actions = document.createElement("div");
  actions.className = "cm-fub-page-actions";
  const make = document.createElement("button");
  make.type = "button";
  make.className = "cm-fub-page-tool";
  make.textContent = liveStrings.t("page.subpage.create");
  own.listen(make, "click", () => void create());
  actions.append(make);
  body.append(field.element, note, actions);
  own.add(declareUnsent({
    name: () => liveStrings.t("page.subpage.dialog"),
    field: () => field.input,
    holds: () => field.value().trim() !== "",
    gesture: "confirm",
  }));
  const popover = openPopover({
    anchor,
    content: body,
    label: liveStrings.t("page.subpage.dialog"),
    placement: "bottom",
    align: "start",
    className: "cm-fub-page-popover",
    lifetime: life,
    onClose: () => {
      own.close();
      closed();
    },
  });
  field.focus();
  return popover;
}

interface PageMenuItem {
  readonly id: string;
  readonly label: string;
  readonly role: "menuitem" | "menuitemcheckbox" | "menuitemradio" | "separator";
  readonly checked: boolean;
  readonly run: () => void;
}

/// Uno strumento della testata, come voce del menu «⋯» quando la riga non
/// ha posto per lui: `run` riceve il pulsante da cui aprire il suo riquadro.
interface PageMenuAction {
  readonly id: string;
  readonly label: string;
  readonly run: (anchor: HTMLButtonElement) => void;
}

/// Le azioni degli strumenti di una testata, dal suo pulsante «⋯».
const toolActions = new WeakMap<Element, () => readonly PageMenuAction[]>();

/// La riga degli strumenti è una riga sola, alta 28 px come nel prototipo:
/// quando i pulsanti non ci stanno, si nascondono dalla fine (non «⋯», che
/// resta l'ultimo) e il menu «⋯» li offre. Si rifà a ogni cambio di
/// larghezza; un pulsante nascosto torna appena c'è posto.
///
/// La riga nasce fuori dal documento (la testata si costruisce prima che
/// CodeMirror la monti): lì non ha larghezza, e la prima misura la fa
/// l'osservatore, appena la riga ha un posto, prima del disegno. Misurarla
/// staccata non serve e costa: WebKit, per `scrollWidth`, rifà prima lo stile e
/// il layout di tutto il documento, a metà dell'aggiornamento dell'editor.
export function fitTools(tools: HTMLElement, more: HTMLButtonElement, life: Lifetime): void {
  const fit = () => {
    const buttons = [...tools.querySelectorAll<HTMLButtonElement>(":scope > .cm-fub-page-tool")].filter((button) => button !== more);
    for (const button of buttons) button.hidden = false;
    for (let index = buttons.length - 1; index >= 0 && tools.scrollWidth > tools.clientWidth + 1; index -= 1) {
      buttons[index]!.hidden = true;
    }
  };
  const observable = typeof ResizeObserver === "function";
  if (tools.isConnected || !observable) fit();
  if (!observable) return;
  let width = -1;
  const observer = new ResizeObserver(() => {
    const next = tools.clientWidth;
    if (next === width) return;
    width = next;
    fit();
  });
  observer.observe(tools);
  life.add(() => observer.disconnect());
}

/// Il menu «…»: larghezza piena, testo piccolo, carattere. Scrive
/// `cssclasses` e lascia le classi che non sono sue.
function openPageMenu(host: PageHost, anchor: HTMLElement, data: PageData, life: Lifetime, closed: () => void, crowded: readonly PageMenuAction[] = []): PopoverHandle {
  const own = openLifetime();
  const write = (change: Parameters<typeof pageClassesWith>[1]) => () => {
    popover.close();
    const next = pageClassesWith(host.classes(), change);
    host.writeProperty("cssclasses", next.length ? next : null);
    host.focusText();
  };
  const font = PAGE_FONTS.find((name) => data.classes.includes(name)) ?? null;
  const items: PageMenuItem[] = [
    ...crowded.map((action): PageMenuItem => ({
      id: action.id,
      label: action.label,
      role: "menuitem",
      checked: false,
      run: () => {
        // Chiuso il menu, una testata rimasta indietro si rifà: l'azione è
        // quella della testata nuova, sul suo pulsante.
        const page = anchor.closest(".cm-fub-page");
        popover.close();
        const more = anchor.isConnected ? anchor : page?.querySelector(".cm-fub-page-more");
        if (!(more instanceof HTMLButtonElement)) return;
        toolActions.get(more)?.().find(({ label }) => label === action.label)?.run(more);
      },
    })),
    { id: "wide", label: liveStrings.t("page.wide"), role: "menuitemcheckbox", checked: data.classes.includes("wide"), run: write({ toggle: "wide" }) },
    { id: "small", label: liveStrings.t("page.small"), role: "menuitemcheckbox", checked: data.classes.includes("small"), run: write({ toggle: "small" }) },
    { id: "font-default", label: `${liveStrings.t("page.font")}: ${liveStrings.t("page.font.default")}`, role: "menuitemradio", checked: font === null, run: write({ font: null }) },
    ...PAGE_FONTS.map((name): PageMenuItem => ({
      id: `font-${name}`,
      label: `${liveStrings.t("page.font")}: ${liveStrings.t(`page.font.${name}`)}`,
      role: "menuitemradio",
      checked: font === name,
      run: write({ font: name }),
    })),
  ];
  const list = document.createElement("div");
  list.className = "cm-fub-block-menu";
  list.setAttribute("aria-label", liveStrings.t("page.more"));
  const handle = createList<PageMenuItem>({
    container: list,
    role: "menu",
    items,
    key: (item) => item.id,
    render: (item, row) => {
      // Il segno della scelta in vigore: l'aria lo dice con `aria-checked`.
      const check = document.createElement("span");
      check.className = "cm-fub-page-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = item.checked ? "✓" : "";
      const text = document.createElement("span");
      text.textContent = item.label;
      row.replaceChildren(check, text);
      row.setAttribute("role", item.role);
      if (item.role === "menuitem") row.removeAttribute("aria-checked");
      else row.setAttribute("aria-checked", String(item.checked));
    },
    onActivate: (item) => item.run(),
    focus: "roving",
    lifetime: own,
  });
  handle.setActive(items[0]!.id);
  const popover = openPopover({
    anchor,
    content: list,
    label: liveStrings.t("page.more"),
    placement: "bottom",
    align: "end",
    className: "cm-fub-block-popover",
    lifetime: life,
    onClose: () => {
      own.close();
      closed();
    },
  });
  anchor.setAttribute("aria-expanded", "true");
  own.add(() => anchor.setAttribute("aria-expanded", "false"));
  return popover;
}

/// La testata della Lettura: si mette in cima alla resa di `reading`, prima
/// di tutto, e ci resta quando la resa si rifà da sé (un embed arrivato:
/// `data-md-pinned`, `mount.ts`). Il frontmatter reso
/// (`block-frontmatter-unparsed`) lo nasconde la pelle quando le proprietà
/// stanno nella testata (`data-page-props` sul contenitore); in `source` e
/// quando non si legge resta, sotto il titolo. Dà lo smontaggio.
export function mountReadingHeader(
  reading: HTMLElement,
  state: EditorState,
  options: PageOptions,
  display: PropertiesDisplay,
  more: PageHost["more"],
  factTags = false,
): () => void {
  const life = openLifetime();
  const block = propertyBlock(state);
  const data = pageData(state, options, display, block, false, factTags);
  const noop = () => {};
  const root = renderPageHeader(data, {
    writing: false,
    mountImage: options.mountImage,
    writeProperty: noop,
    writePropertyChecked: () => "refused",
    currentProperty: (key) => lastEntry(block?.entries ?? [], key),
    renameProperty: () => null,
    featureProperty: noop,
    // I nomi delle note legate si aprono anche in Lettura.
    relations: options.relations,
    openType: options.openType,
    classes: () => data.classes,
    openProperty: noop,
    addDescription: noop,
    toBody: noop,
    focusText: noop,
    refresh: noop,
    measure: noop,
    more,
  }, life);
  root.dataset.mdPinned = "";
  // Il primo H1 che dice il nome si ripiega nel titolo (T7): la pelle lo
  // nasconde nella resa finché la testata lo dice. La testata resta in cima
  // anche quando la resa si rifà da sé, e il segno con lei.
  if (foldedHeading(state.doc, block ? Math.min(state.doc.length, block.to + 1) : 0, data.title)) root.dataset.titleFold = "";
  reading.prepend(root);
  if (block && data.properties && !block.unreadable) reading.dataset.pageProps = "header";
  return () => {
    life.close();
    root.remove();
    delete reading.dataset.pageProps;
  };
}
