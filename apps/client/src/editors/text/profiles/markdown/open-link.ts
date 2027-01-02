// `Alt-Invio` e i clic sui link del testo che si scrive: la regola del clic
// (`link-gesture.ts`) applicata alla Scrittura e alla Sorgente. `Alt-Invio`
// vale in Scrittura e in Sorgente — la tastiera non ha bisogno della resa — ed
// è la sbirciata.

import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { wikilink } from "../../../../rules/syntax";
import { isAllowedLink } from "../../../../ui/sanitize";
import { openWebLink } from "../../../../ui/web-viewer";
import { routeHref } from "./link-syntax";
import type { LivePreviewCallbacks } from "./livepreview";
import { isStrictlyInsideCode } from "./parser";
import { renderMarkdownState } from "./render";
import { followPath, followWikilink, textLinkGesture, type PeekLink, type WikilinkGesture } from "./link-gesture";
import { ATTR_TAG } from "./livepreview-model";
import { bareUrlAt, enclosingLink, hrefOf } from "./written-link";

export type LinkAtCursor =
  | { kind: "wikilink"; page: string; heading: string | null; block: string | null }
  | { kind: "url"; href: string };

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
  const bare = bareUrlAt(line.text, column);
  return bare ? { kind: "url", href: bare.url } : null;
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
