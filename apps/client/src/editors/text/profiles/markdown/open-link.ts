// `Alt-Invio` e i clic sui link del testo che si scrive: la regola del clic
// (`link-gesture.ts`) applicata alla Scrittura e alla Sorgente. `Alt-Invio`
// vale in Scrittura e in Sorgente — la tastiera non ha bisogno della resa — ed
// è la sbirciata.

import { syntaxTree } from "@codemirror/language";
import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { wikilink } from "../../../../rules/syntax";
import { isAllowedLink } from "../../../../ui/sanitize";
import { openWebLink } from "../../../../ui/web-viewer";
import { decodeDestination, normalizeLabel, routeHref } from "./link-syntax";
import type { LivePreviewCallbacks } from "./livepreview";
import { isStrictlyInsideCode } from "./parser";
import { linkReferences, renderMarkdownState } from "./render";
import { followPath, followWikilink, textLinkGesture, type PeekLink, type WikilinkGesture } from "./link-gesture";
import { ATTR_TAG } from "./livepreview-model";

export type LinkAtCursor =
  | { kind: "wikilink"; page: string; heading: string | null; block: string | null }
  | { kind: "url"; href: string };

// L'indirizzo nudo non ha un nodo nell'albero: lo si cerca sulla riga.
const BARE_URL = /(?:https?:\/\/|mailto:)[^\s<>()[\]]+/gi;
const FOOTNOTE_REFERENCE = /^\[\^[^\]\r\n]+\]$/;

/// Il link che contiene la posizione `pos`, estremi compresi. Puro sullo stato.
///
/// I link Markdown si leggono dall'albero sintattico, come li legge la resa:
/// destinazioni con parentesi bilanciate o fra `<…>`, link per riferimento
/// risolti con le definizioni del documento (D14).
export function linkAt(state: EditorState, pos: number): LinkAtCursor | null {
  if (isStrictlyInsideCode(state, pos)) return null;
  const line = state.doc.lineAt(pos);
  const column = pos - line.from;
  const covers = (from: number, to: number) => from <= column && column <= to;

  for (const found of wikilink(line.text)) {
    if (covers(found.from, found.to)) {
      return { kind: "wikilink", page: found.page, heading: found.heading, block: found.block };
    }
  }
  const node = enclosingLink(state, pos);
  if (node) {
    const href = hrefOf(state, node);
    return href ? { kind: "url", href } : null;
  }
  BARE_URL.lastIndex = 0;
  for (let m; (m = BARE_URL.exec(line.text)); ) {
    if (!covers(m.index, m.index + m[0].length)) continue;
    // La punteggiatura in coda a un indirizzo nudo è della frase, non del link.
    return { kind: "url", href: m[0].replace(/[.,;:!?'"]+$/u, "") };
  }
  return null;
}

function enclosingLink(state: EditorState, pos: number): SyntaxNode | null {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name === "Link" || node.name === "Image" || node.name === "Autolink") return node;
    }
  }
  return null;
}

/// Dove porta il nodo di un link: la destinazione scritta, quella della sua
/// definizione, o l'indirizzo di un autolink. `null` se non porta da nessuna parte.
function hrefOf(state: EditorState, node: SyntaxNode): string | null {
  const source = (from: number, to: number) => state.doc.sliceString(from, to);
  const url = node.getChild("URL");
  if (node.name === "Autolink") {
    const label = source(url?.from ?? node.from, url?.to ?? node.to).replace(/^<|>$/g, "");
    return label.includes("@") && !/^[a-z][\w+.-]*:/i.test(label) ? `mailto:${label}` : label;
  }
  if (FOOTNOTE_REFERENCE.test(source(node.from, node.to))) return null;
  const marks = node.getChildren("LinkMark");
  const opener = marks[0];
  const closer = marks.find((mark) => source(mark.from, mark.from + 1) === "]");
  if (!opener || !closer) return null;
  if (marks.some((mark) => mark.from > closer.from && source(mark.from, mark.from + 1) === "(")) {
    return url ? decodeDestination(source(url.from, url.to)) || null : null;
  }
  const reference = node.getChild("LinkLabel");
  const label = reference ? source(reference.from + 1, reference.to - 1) || source(opener.to, closer.from) : source(opener.to, closer.from);
  return linkReferences(state).get(normalizeLabel(label))?.href || null;
}

/// Porta il cursore al titolo di questa nota che ha l'ancora `written`, com'è
/// scritta dopo il `#`. `false` se non c'è.
export function followAnchor(view: EditorView, written: string): boolean {
  let id = written;
  try { id = decodeURIComponent(id); } catch { return false; }
  const position = renderMarkdownState(view.state).anchors.get(id);
  if (position === undefined) return false;
  view.dispatch({ selection: { anchor: position }, effects: EditorView.scrollIntoView(position, { y: "start" }), userEvent: "select" });
  return true;
}

/// Segue un `href` dall'editor come lo segue la Lettura: un'ancora porta il
/// cursore al suo titolo, un percorso relativo apre il documento del vault,
/// una pagina web va al visore o al browser (D15).
function followHref(view: EditorView, href: string, callbacks: LivePreviewCallbacks, gesture: WikilinkGesture): boolean {
  if (!isAllowedLink(href)) return false;
  const route = routeHref(href);
  if (route.kind === "fragment") return followAnchor(view, route.id);
  if (route.kind === "path") {
    if (!callbacks.openPath || route.path === "") return false;
    void followPath(callbacks, route.path, gesture);
    return true;
  }
  if (route.kind === "web") openWebLink(href, false);
  else window.open(href, "_blank", "noopener,noreferrer");
  return true;
}

/// Ciò che si segue col clic: un link che si può sbirciare, un altro indirizzo
/// (una pagina web, un titolo di questa nota), un tag.
type ClickTarget = PeekLink | { readonly kind: "href"; readonly href: string } | { readonly kind: "tag"; readonly tag: string };

/// Il link o il tag della Scrittura sotto il puntatore (una decorazione del
/// testo, non un blocco reso: quelli li apre la resa, `mount.ts`), letto dagli
/// attributi che la Scrittura gli dà.
function targetUnder(view: EditorView, event: MouseEvent): ClickTarget | null {
  const target = event.target instanceof Element ? event.target : null;
  const wiki = target?.closest<HTMLElement>(".cm-fub-wikilink[data-wikilink-page]");
  if (wiki && view.contentDOM.contains(wiki) && !wiki.closest(".cm-markdown-block")) {
    return {
      kind: "wiki",
      page: wiki.dataset.wikilinkPage ?? "",
      heading: wiki.dataset.wikilinkHeading ?? null,
      block: wiki.dataset.wikilinkBlock ?? null,
    };
  }
  const tag = target?.closest<HTMLElement>(`.cm-fub-tag[${ATTR_TAG}]`);
  if (tag && view.contentDOM.contains(tag) && !tag.closest(".cm-markdown-block")) return { kind: "tag", tag: tag.getAttribute(ATTR_TAG)! };
  const link = target?.closest<HTMLElement>(".cm-fub-link[data-fub-href]");
  if (!link || !view.contentDOM.contains(link) || link.closest(".cm-markdown-block")) return null;
  const href = link.getAttribute("data-fub-href") ?? "";
  if (!isAllowedLink(href)) return null;
  const route = routeHref(href);
  return route.kind === "path" && route.path !== "" ? { kind: "path", path: route.path } : { kind: "href", href };
}

export function openLinkKeymap(callbacks: LivePreviewCallbacks): Extension {
  return [
    Prec.high(keymap.of([{
      key: "Alt-Enter",
      run(view: EditorView) {
        const main = view.state.selection.main;
        const found = linkAt(view.state, main.head);
        if (!found) return false;
        if (found.kind === "wikilink") {
          void followWikilink(callbacks, found.page, found.heading, found.block, "peek");
          return true;
        }
        // Come un wikilink: Alt-Invio sbircia il documento.
        return followHref(view, found.href, callbacks, "peek");
      },
    }])),
    // Il `mousedown` e non il `click`: il cursore non deve spostarsi né
    // aggiungere una seconda selezione (Ctrl col clic, in CodeMirror) sul link
    // che si sta seguendo.
    Prec.high(EditorView.domEventHandlers({
      mousedown(event, view) {
        const gesture = textLinkGesture(event);
        if (!gesture) return false;
        const link = targetUnder(view, event);
        if (!link) return false;
        if (link.kind === "path" && !callbacks.openPath) return false;
        if (link.kind === "href" || link.kind === "tag") {
          // Non c'è niente da sbirciare: Alt col clic resta del cursore.
          if (gesture === "peek") return false;
          if (link.kind === "tag") callbacks.searchTag(link.tag);
          else if (!followHref(view, link.href, callbacks, gesture)) return false;
          event.preventDefault();
          return true;
        }
        event.preventDefault();
        if (link.kind === "wiki") void followWikilink(callbacks, link.page, link.heading, link.block, gesture);
        else void followPath(callbacks, link.path, gesture);
        return true;
      },
    })),
  ];
}
