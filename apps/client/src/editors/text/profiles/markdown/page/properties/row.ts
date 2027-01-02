// Una riga delle proprietà della testata (T8): la figura del tipo e il nome,
// che aprono il menu della proprietà, poi il valore, che apre l'editor del
// suo tipo. In sola lettura e in Lettura la riga si guarda soltanto.
import { lazyPart } from "../../../../../../ui/lazy-part";
import type { Lifetime } from "../../../../../../ui/lifetime";
import type { PropertyEntry } from "../../properties";
import { liveStrings } from "../../strings";
import { openWebLink } from "../../../../../../ui/web-viewer";
import { TYPE_KEY } from "../note-type";
import { relationLink } from "../../../../../../rules/relation-link";
import type { LinkerGroup } from "../../../../../../state/relation-linkers";
import { emptyValue, KIND_ICONS, linkName, optionOf, outsideOptions, rowIcon, rowKind, type PropertyTypes, type RowKind } from "./kind";
import { chipElement, figure, longDate, optionElement, personElement, relationElement, relationItems, typeName, type PropertyRowHost } from "./values";

export type { PropertyRowHost, WriteOutcome } from "./values";
export { entryStamp } from "./values";

/// Gli editor dei valori e il menu della proprietà (`property-actions.ts`): arrivano
/// con un `import()`, fuori dal chunk che apre la nota. Una riga che si può
/// modificare li chiede a thread libero, e di nuovo quando il puntatore o il
/// fuoco ci arrivano; un clic che arriva prima li aspetta e non si perde.
export const propertyActions = lazyPart(() => import("./property-actions"));

/// Un indirizzo che il browser apre: http o https.
const WEB = /^https?:\/\/\S+$/i;

/// Ciò che il valore mostra, secondo il tipo.
function fillValue(value: HTMLElement, entry: PropertyEntry, kind: RowKind, types: PropertyTypes): string {
  if (emptyValue(entry) && kind.kind !== "checkbox") {
    value.dataset.empty = "true";
    value.textContent = liveStrings.t("page.properties.empty");
    return value.textContent;
  }
  // Selezione e Stato: un'opzione del registro è la sua pastiglia, col suo
  // colore (e il pallino, per lo Stato). Fuori dalle opzioni resta testo.
  if (kind.kind === "select" || kind.kind === "status") {
    const option = optionOf(types, entry.key, entry.value);
    if (option) {
      value.replaceChildren(optionElement(option.name, option.color, kind.kind === "status"));
      return option.name;
    }
  }
  const web = kind.kind === "url" && WEB.test(entry.value.trim()) ? entry.value.trim() : null;
  if (web) {
    // Nella riga che si scrive il valore è già un pulsante: il link è un
    // testo dentro. In Lettura e in sola lettura è un link vero.
    const link = document.createElement(value instanceof HTMLButtonElement ? "span" : "a");
    link.className = "cm-fub-prop-url";
    link.textContent = web;
    if (link instanceof HTMLAnchorElement) {
      link.href = web;
      link.rel = "noopener noreferrer";
      link.addEventListener("click", (event) => {
        event.preventDefault();
        openWebLink(web, false);
      });
    }
    value.replaceChildren(link);
    return web;
  }
  switch (kind.kind) {
    case "checkbox": {
      const on = /^true$/i.test(entry.value.trim());
      const box = document.createElement("span");
      box.className = "cm-fub-prop-check";
      box.dataset.checked = String(on);
      box.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.textContent = liveStrings.t(on ? "page.properties.yes" : "page.properties.no");
      value.replaceChildren(box, text);
      return text.textContent;
    }
    case "date":
    case "date_time": {
      const text = document.createElement("span");
      text.textContent = longDate(entry.value);
      value.replaceChildren(...[figure(KIND_ICONS[kind.kind])].filter((node): node is SVGElement => node !== null), text);
      return text.textContent;
    }
    case "list":
    case "tags": {
      const items = entry.items ?? [entry.value];
      value.replaceChildren(...items.map((item) => chipElement(item, kind.kind as "list" | "tags")));
      return items.join(", ");
    }
    case "people": {
      // Dichiarata Persone, anche un link solo (`"[[Anna]]"`) è una persona.
      const items = relationItems(entry);
      value.replaceChildren(...items.map(personElement));
      return items.map(linkName).join(", ");
    }
    case "relation": {
      // I nomi delle note in fila, divisi da virgole, come i link nel testo
      // (`wl` nel prototipo): un testo solo che va a capo.
      const items = relationItems(entry);
      const line = document.createElement("span");
      line.className = "cm-fub-prop-rels";
      items.forEach((item, index) => {
        if (index > 0) line.append(", ");
        line.append(relationElement(item, value instanceof HTMLButtonElement ? "button" : "page"));
      });
      value.replaceChildren(line);
      return items.map((item) => /^\[\[[^[\]]+\]\]$/.test(item.trim()) ? linkName(item) : item).join(", ");
    }
    default:
      value.textContent = entry.value;
      return entry.value;
  }
}

/// Una riga: la figura del tipo e il nome, il valore. Il nome lungo si taglia
/// e si legge intero al passaggio; il valore va a capo.
export function propertyRow(entry: PropertyEntry, host: PropertyRowHost, life: Lifetime, featured: boolean | null = null): HTMLElement {
  const kind = rowKind(entry, host.types);
  const row = document.createElement("div");
  row.className = "cm-fub-page-prop";
  row.dataset.key = entry.key;
  row.dataset.kind = kind.kind;
  const type = typeName(kind.declared ?? kind.kind);
  const key = document.createElement(host.editable ? "button" : "span");
  key.className = "cm-fub-page-prop-key";
  key.title = entry.key;
  const name = document.createElement("span");
  name.className = "cm-fub-page-prop-name";
  name.textContent = entry.key;
  key.replaceChildren(...[figure(rowIcon(kind))].filter((node): node is SVGElement => node !== null), name);
  const value = document.createElement(host.editable ? "button" : "span");
  value.className = "cm-fub-page-prop-value";
  const shown = fillValue(value, entry, kind, host.types);
  if (kind.mismatch) {
    row.dataset.mismatch = kind.mismatch;
    const mark = document.createElement("span");
    mark.className = "cm-fub-prop-mismatch";
    mark.textContent = liveStrings.t("page.properties.mismatch", { type: typeName(kind.mismatch).toLocaleLowerCase() });
    value.append(mark);
  } else if (outsideOptions(entry, kind, host.types)) {
    // Fuori dalle opzioni (un'opzione rinominata, un valore scritto a mano):
    // resta testo, segnato come un valore che non torna col tipo.
    row.dataset.outside = "";
    const mark = document.createElement("span");
    mark.className = "cm-fub-prop-mismatch";
    mark.textContent = liveStrings.t("page.properties.options.outside");
    value.append(mark);
  }
  // Un indirizzo del web è un link: il clic lo apre, la matita lo modifica.
  const link = kind.kind === "url" && entry.simple && WEB.test(entry.value.trim()) ? entry.value.trim() : null;
  if (key instanceof HTMLButtonElement && value instanceof HTMLButtonElement) {
    propertyActions.warm();
    const intent = () => void propertyActions.load().catch(() => {});
    life.listen(row, "pointerenter", intent);
    life.listen(row, "focusin", intent);
    const alive = () => !life.closed;
    const openMenu = () => propertyActions.run((actions) => actions.openPropertyMenu(entry, kind, key, host, life, featured), alive);
    key.type = "button";
    key.setAttribute("aria-haspopup", "menu");
    key.setAttribute("aria-label", liveStrings.t("page.properties.key", { key: entry.key, type }));
    life.listen(key, "click", openMenu);
    value.type = "button";
    value.dataset.pageNav = "";
    if (kind.kind === "checkbox") {
      value.setAttribute("role", "checkbox");
      value.setAttribute("aria-checked", String(/^true$/i.test(entry.value.trim())));
      value.setAttribute("aria-label", entry.key);
    } else if (link) {
      value.setAttribute("aria-label", liveStrings.t("page.properties.url.open", { key: entry.key, value: link }));
    } else {
      value.setAttribute("aria-haspopup", kind.kind === "text" || kind.kind === "number" || kind.kind === "url" ? "false" : kind.kind === "select" || kind.kind === "status" ? "listbox" : "dialog");
      value.setAttribute("aria-label", liveStrings.t("page.properties.edit", { key: entry.key, value: shown }));
    }
    // `tipo` si sceglie con «Scegli il tipo», che porta anche le proprietà
    // del tipo; le altre Relazioni col loro editor.
    const chooseType = entry.key === TYPE_KEY && kind.kind === "relation" && host.chooseType ? host.chooseType.bind(host) : null;
    const edit = (caret: number | null = null) => chooseType ? chooseType(value) : propertyActions.run((actions) => actions.openEditor(entry, kind, value, host, life, caret), alive);
    const relations = kind.kind === "relation" ? host.relations : undefined;
    if (relations && relationItems(entry).some((item) => /^\[\[[^[\]]+\]\]$/.test(item.trim()))) value.setAttribute("aria-keyshortcuts", "Alt+Enter");
    life.listen(value, "click", (event) => {
      // Il nome di una nota legata la apre; il resto del valore la modifica.
      const named = relations ? (event.target as Element | null)?.closest<HTMLElement>(".cm-fub-prop-rel") : null;
      if (named?.dataset.link) {
        relations!.open(named.dataset.link);
        return;
      }
      if (!entry.simple) {
        host.open(entry.from);
        return;
      }
      if (link) openWebLink(link, false);
      else if (kind.kind === "checkbox") propertyActions.run((actions) => actions.toggleCheckbox(entry, host), alive);
      else edit(event.detail > 0 ? letterAt(value, entry.value, event.clientX, event.clientY) : null);
    });
    // Il menu della proprietà anche dal valore, da tastiera; F2 modifica
    // anche un link; Alt+Invio apre la prima nota di una Relazione, come
    // «Apri la nota» di un link nel testo.
    life.listen(value, "keydown", (event) => {
      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        event.preventDefault();
        openMenu();
      } else if (event.key === "F2" && link) {
        event.preventDefault();
        edit();
      } else if (event.key === "Enter" && event.altKey && relations) {
        const first = value.querySelector<HTMLElement>(".cm-fub-prop-rel")?.dataset.link;
        if (!first) return;
        event.preventDefault();
        event.stopPropagation();
        relations.open(first);
      }
    });
    if (link) {
      value.dataset.link = "";
      const pen = document.createElement("button");
      pen.type = "button";
      pen.className = "cm-fub-prop-url-edit";
      pen.title = liveStrings.t("page.properties.url.edit", { key: entry.key });
      pen.setAttribute("aria-label", pen.title);
      pen.setAttribute("aria-keyshortcuts", "F2");
      const drawn = figure("pen");
      if (drawn) pen.append(drawn);
      life.listen(pen, "click", () => edit());
      const cell = document.createElement("div");
      cell.className = "cm-fub-prop-url-cell";
      cell.append(value, pen);
      row.append(key, cell);
      return row;
    }
  } else if (kind.kind === "relation" && host.relations) {
    // In Lettura e in sola lettura i nomi sono link veri: il clic (o Invio)
    // apre la nota.
    openNamedNotes(value, host.relations, life);
  }
  row.append(key, value);
  return row;
}

/// La lettera di `text` sotto il punto cliccato, se il valore la mostra com'è
/// scritta: il campo che si apre al suo posto mette lì il cursore. `null` se il
/// valore è mostrato in un altro modo (una data, un vuoto).
function letterAt(value: HTMLElement, text: string, x: number, y: number): number | null {
  const node = value.firstChild;
  if (!(node instanceof Text) || node.data !== text || text === "") return null;
  const range = document.createRange();
  let last = 0;
  let bottom = Infinity;
  for (let i = 0; i < text.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const box = range.getBoundingClientRect();
    // Oltre la fine della riga cliccata: il cursore resta in fondo a quella.
    if (box.top >= bottom && bottom > y) return last;
    if (box.height > 0) bottom = box.bottom;
    if (box.bottom <= y || box.right <= x) last = i + 1;
    else return box.top <= y && x > box.left + box.width / 2 ? i + 1 : i;
  }
  return last;
}

/// I nomi delle note dentro `value` (`.cm-fub-prop-rel`, link veri) aprono la
/// nota al clic (e a Invio, che sul link è un clic).
function openNamedNotes(value: HTMLElement, relations: NonNullable<PropertyRowHost["relations"]>, life: Lifetime): void {
  life.listen(value, "click", (event) => {
    const named = (event.target as Element | null)?.closest<HTMLElement>(".cm-fub-prop-rel");
    if (!named?.dataset.link) return;
    event.preventDefault();
    relations.open(named.dataset.link);
  });
}

/// Una riga «Collegata da · chiave» (`state/relation-linkers.ts`): le note
/// che legano questa con la Relazione `group.key`, calcolate dall'indice e
/// non scritte nel file. Sempre di sola lettura, anche in Scrittura: niente
/// menu né editor; i nomi sono link veri che aprono la nota, e «e altre N»
/// è testo.
export function linkerRow(group: LinkerGroup, host: PropertyRowHost, life: Lifetime): HTMLElement {
  const row = document.createElement("div");
  row.className = "cm-fub-page-prop";
  row.dataset.kind = "relation";
  row.dataset.linkers = "";
  row.dataset.key = group.key;
  const key = document.createElement("span");
  key.className = "cm-fub-page-prop-key";
  const name = document.createElement("span");
  name.className = "cm-fub-page-prop-name";
  name.textContent = liveStrings.t("page.properties.linked_from", { key: group.key });
  // Tutta l'etichetta: nella colonna stretta (700 px) si taglia, e la chiave
  // è la parte che conta.
  key.title = name.textContent;
  key.replaceChildren(...[figure(KIND_ICONS.relation)].filter((node): node is SVGElement => node !== null), name);
  const value = document.createElement("span");
  value.className = "cm-fub-page-prop-value";
  const line = document.createElement("span");
  line.className = "cm-fub-prop-rels";
  group.docs.forEach((doc, index) => {
    if (index > 0) line.append(", ");
    line.append(relationElement(relationLink(doc), "page"));
  });
  if (group.more > 0) {
    const more = document.createElement("span");
    more.className = "cm-fub-prop-rel-text";
    more.textContent = liveStrings.plural(group.more, "page.properties.linked_from.more.one", "page.properties.linked_from.more", { count: String(group.more) });
    line.append(group.docs.length > 0 ? " " : "", more);
  }
  value.replaceChildren(line);
  if (host.relations) openNamedNotes(value, host.relations, life);
  row.append(key, value);
  return row;
}
