// La scheda sui collegamenti: sostando su un `[[wikilink]]` (in Live) o su un
// collegamento interno (in Lettura) si vede che cosa c'è dall'altra parte,
// senza lasciare il punto in cui si sta leggendo.
//
// # Da dove viene ciò che si mostra
//
// Dal canale dati, come gli embed: `resolve` dice quale documento è (o che non
// c'è), `render_embed` ne rende il ritaglio — la nota intera, o la sezione o il
// blocco nominati — e passa dall'unico varco dell'HTML. Niente sessioni, niente
// buffer, niente scritture: guardare non cambia niente.
//
// # Che cosa si può fare dalla scheda
//
// Aprire, aprire di fianco, aprire in una linguetta: gli stessi tre gesti del
// lanciatore (`openNote`). Un collegamento che non trova la nota offre invece
// «Crea», e la nota nasce nello spazio attivo; se il collegamento dice una
// cartella nasce in quella, o non la troverebbe. Per un percorso o un file di
// un'altra specie non c'è niente da creare: si dice soltanto che manca.
//
// # In Scrittura, con Ctrl
//
// Sul testo che si scrive la scheda al passaggio starebbe in mezzo: si apre
// solo con Ctrl (Cmd sul Mac) tenuto, o premuto, sopra il link, come il
// prototipo; il passaggio da solo mostra la banda delle scorciatoie. In
// Lettura basta il passaggio.
//
// # Tastiera
//
// La scheda si apre anche col fuoco, ma solo se è arrivato dalla tastiera
// (`kit/hover-card`): in Lettura i collegamenti sono fermate del Tab. In Live il
// collegamento è testo dell'editor e non prende il fuoco: lì Alt+Invio lo apre
// (`open-link.ts`) e Maiusc+Alt+Invio, col cursore nel collegamento, apre la
// scheda col fuoco sulla prima azione. Esc riporta il fuoco nel testo.
import { errorText } from "../../../host/errors";
import { renderEmbed, resolvedReference } from "../../../host/query";
import type { LinkTarget } from "../../../host/contract";
import { t } from "../../../i18n/strings";
import { decodeHref } from "../../../editors/text/profiles/markdown/link-syntax";
import { linkTargetKind, linkTargetWords, namesNote } from "../../../editors/text/profiles/markdown/link-target";
import { childName, pageName } from "../../../rules/mirrored";
import { attachHoverCard } from "../../../kit/hover-card";
import { activeDoc } from "../../../state/layout";
import { leavesFor } from "../../../state/leave-pane";
import { state } from "../../../state/store";
import { createNote } from "../../../state/vault";
import type { Lifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import { setSanitizedHtml } from "../../../ui/sanitize";
import { openNote } from "../launcher/actions";
import type { OpenWay } from "../launcher/model";
import { byId } from "../frame/dom";
import { composingKey } from "../../../kit/ime";

/// I collegamenti che hanno una scheda: il wikilink della Live, e i collegamenti
/// interni della Lettura (wikilink e percorsi del vault).
export const LINK_SELECTOR = ".cm-fub-wikilink[data-wikilink-page], a.wikilink[data-wikilink-page], a.internal-path[data-path]";

/// Quanta nota si mostra: oltre, la scheda scorre.
const CARD_HEIGHT = "min(280px, 50vh)";

/// Che cosa dice un collegamento: la sua destinazione per il canale dati, e il
/// punto della nota (titolo, blocco) se ne nomina uno.
export interface LinkRef {
  readonly target: LinkTarget;
  readonly heading: string | null;
  readonly block: string | null;
}

export function linkOf(el: HTMLElement): LinkRef | null {
  const page = el.dataset.wikilinkPage;
  if (page !== undefined) {
    if (page.trim() === "") return null;
    const heading = el.dataset.wikilinkHeading ?? null;
    const block = el.dataset.wikilinkBlock ?? null;
    return { target: { kind: "wiki", value: { page, heading, block } }, heading, block };
  }
  const path = el.dataset.path;
  if (path) return { target: { kind: "path", value: path }, ...pathPoint(path) };
  return null;
}

/// Il punto che un percorso dice dopo il `#`, letto come fa il kernel: la parte
/// dopo `^` è un blocco, il resto un titolo, decodificati.
function pathPoint(path: string): Pick<LinkRef, "heading" | "block"> {
  const at = path.indexOf("#");
  const point = (at < 0 ? "" : path.slice(at + 1)).replace(/(?:%[0-9a-f]{2})+/giu, (code) => {
    try {
      return decodeURIComponent(code);
    } catch {
      return code;
    }
  });
  const caret = point.indexOf("^");
  const heading = (caret < 0 ? point : point.slice(0, caret)).trim();
  const block = caret < 0 ? "" : point.slice(caret + 1).trim();
  return { heading: heading || null, block: block || null };
}

/// La nota in cui un collegamento è scritto: quella riportata, se sta in una
/// trasclusione, altrimenti quella del suo riquadro, che può non avere il fuoco.
export function linkOrigin(el: HTMLElement): string | undefined {
  const embedded = el.closest<HTMLElement>("[data-links-from]")?.dataset.linksFrom;
  return embedded ?? activeDoc(el.closest<HTMLElement>("[data-pane]")?.dataset.pane) ?? undefined;
}

export function mountLinkCards(lifetime: Lifetime): void {
  const panes = byId("panes");
  if (!panes) return;
  const card = attachHoverCard({
    delegate: { root: panes, selector: LINK_SELECTOR },
    lifetime,
    gate: (target, event) => !writing(target) || event.ctrlKey || event.metaKey,
    placement: "bottom",
    align: "start",
    label: (target) => t("link_card.label", { page: nameOf(target) }),
    load: async (target, signal) => {
      const link = linkOf(target);
      if (!link) return null;
      const resolved = await resolvedReference(link.target, linkOrigin(target));
      if (signal.aborted) return null;
      if (!resolved) return missing(link);
      const content = await renderEmbed(resolved.doc, link.heading, link.block).catch((error: unknown) => {
        // Un punto che non c'è (un titolo cambiato, `#page=3`): il clic apre la
        // nota in cima, e la scheda la mostra intera.
        if (signal.aborted || (link.heading === null && link.block === null)) throw error;
        return renderEmbed(resolved.doc);
      });
      if (signal.aborted) return null;
      return found(resolved.doc, content.html);
    },
  });
  // Il link sotto il puntatore, per Ctrl premuto quando ci si è già sopra.
  let under: HTMLElement | null = null;
  lifetime.listen(panes, "pointerover", (event) => {
    const over = event.target instanceof Element ? event.target.closest<HTMLElement>(LINK_SELECTOR) : null;
    under = event.pointerType === "touch" ? null : over;
  });
  lifetime.listen(panes, "pointerleave", () => { under = null; });
  lifetime.listen(panes.ownerDocument, "keydown", (event) => {
    if ((event.key !== "Control" && event.key !== "Meta") || event.repeat) return;
    if (under?.isConnected && writing(under) && linkOf(under)) card.show(under);
  });
  lifetime.listen(panes, "keydown", (event) => {
    if (event.key !== "Enter" || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (composingKey(event) || event.defaultPrevented) return;
    const target = linkAtCaret(panes);
    if (!target) return;
    event.preventDefault();
    card.show(target, { focus: true });
  });
}

/// Un link del testo che si scrive (la Scrittura), non della Lettura.
function writing(link: HTMLElement): boolean {
  return link.closest(".cm-content") !== null;
}

/// Il collegamento della Live in cui sta il cursore, se c'è: la selezione del
/// documento è quella dell'editor che ha il fuoco.
export function linkAtCaret(root: HTMLElement): HTMLElement | null {
  const selection = root.ownerDocument.getSelection();
  const node = selection?.focusNode;
  const start = node instanceof Element ? node : node?.parentElement;
  if (!start || !root.contains(start) || !start.closest(".cm-content")) return null;
  const link = start.closest(LINK_SELECTOR);
  return link instanceof HTMLElement && linkOf(link) ? link : null;
}

/// Il nome con cui un collegamento nomina la sua nota, per l'etichetta della scheda.
function nameOf(el: HTMLElement): string {
  return pageName(el.dataset.wikilinkPage ?? readable(el.dataset.path ?? el.textContent ?? ""));
}

/// Un percorso da leggere: senza `#…` e senza la codifica di un `href`. A
/// risolverlo com'è scritto pensa il kernel.
function readable(path: string): string {
  return decodeHref(path.replace(/#.*$/u, ""));
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label: string, run: () => unknown, primary = false): HTMLButtonElement {
  const button = el("button", primary ? "link-card-action link-card-primary" : "link-card-action", label);
  button.type = "button";
  button.addEventListener("click", () => {
    void Promise.resolve(run()).catch((error: unknown) =>
      notify(t("preview.open_failed", { page: label, reason: errorText(error) }), "guasto"));
  });
  return button;
}

function head(title: string, where: string): HTMLElement {
  const header = el("header", "link-card-head");
  header.append(el("span", "link-card-title", title));
  if (where !== "") header.append(el("span", "link-card-where", where));
  return header;
}

function folderOf(doc: string): string {
  return doc.split("/").filter(Boolean).slice(0, -1).join(" › ");
}

function found(doc: string, html: string): HTMLElement {
  const card = el("div", "link-card");
  const body = el("div", "link-card-body markdown-rendered");
  body.style.maxHeight = CARD_HEIGHT;
  setSanitizedHtml(body, html);
  // Un collegamento dentro la scheda non si segue: è uno sguardo, e un secondo
  // livello di schede non ci sta. Senza `href` non è più una fermata del Tab né
  // un bersaglio di clic (e il corpo, non essendo inerte, resta scorrevole).
  for (const link of body.querySelectorAll("a")) {
    link.removeAttribute("href");
    link.tabIndex = -1;
  }
  // Nemmeno il corpo è una fermata del Tab. Chromium la dà da sé a un
  // contenitore che scorre, quindi c'era o no secondo se il testo superava
  // l'altezza della scheda, cioè secondo i caratteri già caricati: l'ordine del
  // Tab cambiava da un'apertura all'altra. La nota intera è un Invio più in là,
  // su «Apri»; il corpo resta scorrevole con la rotella e col dito.
  body.tabIndex = -1;
  // Lo stesso per i blocchi che scorrono di lato (codice, tabelle larghe,
  // formule): Chromium li fa fermate del Tab quando una riga esce.
  for (const wide of body.querySelectorAll<HTMLElement>("pre, .markdown-table-scroll, .math-block")) wide.tabIndex = -1;
  const way = (how: OpenWay) => () => openNote(doc, how);
  card.append(
    head(pageName(doc), folderOf(doc)),
    body,
    actionsOf(
      action(t("link_card.open"), way("here"), true),
      action(t("link_card.split"), way("split")),
      action(t("link_card.tab"), way("tab")),
    ),
  );
  return card;
}

function missing(link: LinkRef): HTMLElement {
  const wiki = link.target.kind === "wiki";
  const written = link.target.kind === "wiki" ? link.target.value.page : link.target.kind === "path" ? readable(link.target.value) : "";
  const card = el("div", "link-card");
  const kind = linkTargetKind(written);
  const name = kind === "note" ? written.replace(/\.(?:md|markdown)$/iu, "") : written;
  card.append(
    head(childName(name), folderOf(name)),
    el("p", "link-card-note", kind === "note" ? t("link_card.missing") : linkTargetWords(kind, { embed: false, missing: true }).head),
  );
  // Un percorso non crea niente, come nel menu del link e nella sbirciata: si
  // cerca o si corregge.
  if (!wiki || !namesNote(name)) return card;
  card.append(actionsOf(action(t("link_card.create"), async () => {
    if (!await leavesFor(null)) return;
    const doc = await createNote(name, name.includes("/") ? undefined : state.activeSpace ?? undefined);
    if (doc) await openNote(doc, "here");
  }, true)));
  return card;
}

function actionsOf(...buttons: HTMLButtonElement[]): HTMLElement {
  const row = el("footer", "link-card-actions");
  row.append(...buttons);
  return row;
}
