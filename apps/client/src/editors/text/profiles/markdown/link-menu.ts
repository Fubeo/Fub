// Il menu del tasto destro su un link della nota (a una pagina, a un file per
// percorso o al web). La testata e la voce che apre dicono che cosa c'è
// dall'altra parte, con le parole di `link-target.ts`: «Link al PDF», «Apri il
// PDF». Quando l'indice ha detto che il destinatario non c'è, il menu lo dice
// («PDF che manca», «Nota che non c'è ancora») e offre solo quello che ha
// senso: creare la nota, cercare il nome nel vault, correggere il link.
// Niente «Apri» né «Sbircia» su un file che manca: il clic creerebbe una nota
// col nome del file.
import type { EditorView } from "@codemirror/view";
import { MENU_RULE, type SurfaceMenu, type SurfaceMenuEntry, type SurfaceMenuItem } from "../../../core/editor-menu";
import { t } from "../../../../i18n/strings";
import type { PeekLink } from "./link-gesture";
import { isAllowedLink } from "../../../../ui/sanitize";
import { decodeHref, routeHref } from "./link-syntax";
import { LINK_TARGET_ICON, linkTargetKind, linkTargetWords, namesNote } from "./link-target";
import type { MarkdownLinkAt } from "./menu";
import { followAnchor } from "./open-link";

/// Ciò che il menu chiede alla superficie: lo stato della nota e i gesti.
export interface LinkMenuHost {
  /// La nota in cui sta il link.
  readonly docId: string;
  /// Si può scrivere nella nota (Togli, Modifica, «Mostra come scheda»).
  readonly writable: boolean;
  /// Il documento a cui porta una pagina scritta in questa nota, come l'indice
  /// l'ha risolta: `null` manca, `undefined` non si sa ancora.
  target(page: string): string | null | undefined;
  openWikilink(page: string, heading: string | null, block: string | null): void;
  /// «Apri a lato», dove la shell lo sa fare.
  readonly openBeside?: (page: string, heading: string | null, block: string | null) => void;
  /// «Sbircia», dove la shell lo sa fare.
  readonly peek?: (link: PeekLink) => void;
  /// L'anteprima del link sotto il puntatore, dove si può.
  readonly preview?: () => void;
  /// Lo stesso di `target` per un link scritto come percorso, col suo `#…`.
  targetPath(path: string): string | null | undefined;
  openPath(path: string): void;
  /// «Apri a lato» di un percorso, dove la shell lo sa fare.
  readonly openPathBeside?: (path: string) => void;
  /// Un gesto sull'editor della nota: portare il cursore a un suo titolo.
  command(run: (view: EditorView) => boolean): void;
  openWeb(url: string): void;
  copy(text: string): void;
  /// Toglie il link e lascia il suo testo.
  removeLink(): void;
  /// «Mostra come scheda» per un embed solo nel suo paragrafo (UX-2805).
  readonly card: readonly SurfaceMenuItem[];
  /// La finestra del link con la parola data, dove la vista la ha.
  linkDialog(label: string): readonly SurfaceMenuItem[];
}

/// Il nome da cercare nel vault per un destinatario che manca: l'ultimo
/// segmento, senza l'estensione di un file. Un punto nel nome di una nota non
/// ne comincia una: «Rapporto 1.5» si cerca intero.
function searchName(page: string): string {
  const base = page.replace(/#.*$/, "").split("/").pop() ?? page;
  return namesNote(base) ? base.replace(/(?<=.)\.(?:md|markdown)$/i, "") : base.replace(/(?<=.)\.[^.]*$/, "");
}

function searchItem(page: string): SurfaceMenuItem {
  return { id: "markdown.link.search", label: t("editor_menu.search_vault"), icon: "search", find: { where: "vault", query: searchName(page) } };
}

function notFound(): SurfaceMenuItem {
  return { id: "markdown.link.not_found", label: t("link_target.not_found"), description: t("link_target.not_found.desc"), enabled: false };
}

export function linkMenu(link: MarkdownLinkAt, host: LinkMenuHost): SurfaceMenu {
  const form = link.kind === "link" ? link.form : undefined;
  // Un indirizzo è già il suo testo: toglierne il link non cambierebbe niente.
  const remove: SurfaceMenuEntry[] = link.embed || !host.writable || form === "address" ? [] : [MENU_RULE, {
    id: "markdown.link.remove",
    label: t("editor_menu.link.remove"),
    icon: "fmt-clear",
    run: host.removeLink,
  }];
  const note = { kind: "note" as const, id: host.docId };
  const chord = host.peek ? {} : { chord: "Alt-Enter" };
  if (link.kind === "wikilink") {
    const page = link.page || host.docId.replace(/\.md$/i, "");
    const written = `${link.page}${link.heading ? `#${link.heading}` : ""}${link.block ? `#^${link.block}` : ""}`;
    const resolved = link.page ? host.target(link.page) : host.docId;
    const missing = resolved === null;
    const kind = linkTargetKind(page, resolved);
    const words = linkTargetWords(kind, { embed: link.embed, missing });
    const target = { kind: "wikilink" as const, name: link.text, label: words.head, icon: LINK_TARGET_ICON[kind] };
    const edit = host.writable && !link.embed ? host.linkDialog(t(missing ? "link_target.fix" : "editor_menu.link.edit")) : [];
    const copy: SurfaceMenuItem = { id: "markdown.link.copy", label: t("editor_menu.link.copy"), icon: "copy", run: () => host.copy(`[[${written}]]`) };
    const search = searchItem(page);
    if (missing && kind === "note") {
      // Il clic su un wikilink che manca crea la nota: qui lo si dice.
      return {
        target,
        context: [
          { id: "markdown.link.create", label: t("link_target.create_note"), icon: "plus", chord: "Alt-Enter", run: () => host.openWikilink(page, link.heading, link.block) },
          search,
          MENU_RULE,
          copy,
          ...edit,
          ...remove,
        ],
        note,
      };
    }
    if (missing) {
      return {
        target,
        context: [
          notFound(),
          search,
          MENU_RULE,
          copy,
          ...edit,
          ...remove,
        ],
        note,
      };
    }
    return {
      target,
      context: [
        { id: "markdown.link.open", label: words.open, ...chord, run: () => host.openWikilink(page, link.heading, link.block) },
        ...(host.openBeside
          ? [{ id: "markdown.link.beside", label: t("editor_menu.link.beside"), icon: "split", run: () => host.openBeside!(page, link.heading, link.block) }]
          : []),
        ...(host.peek
          ? [{ id: "markdown.link.peek", label: t("editor_menu.link.peek"), icon: "eye", chord: "Alt-Enter", run: () => host.peek!({ kind: "wiki", page, heading: link.heading, block: link.block }) }]
          : []),
        ...(host.preview ? [{ id: "markdown.link.preview", label: t("editor_menu.link.preview"), run: host.preview }] : []),
        ...host.card,
        MENU_RULE,
        copy,
        ...edit,
        ...remove,
      ],
      note,
    };
  }
  const editWith = (label: "link_target.fix" | "editor_menu.link.edit"): readonly SurfaceMenuItem[] =>
    host.writable && !link.embed && form === undefined ? host.linkDialog(t(label)) : [];
  const edit = editWith("editor_menu.link.edit");
  const external = /^[a-z][a-z0-9+.-]*:/i.test(link.url);
  if (external) {
    let site = link.text || link.url;
    try {
      site = new URL(link.url).hostname || site;
    } catch {
      // Un indirizzo che non si legge resta com'è scritto.
    }
    return {
      target: { kind: "link", name: site },
      context: [
        // `mailto:` e simili li apre il programma di sistema, non il browser.
        { id: "markdown.link.web", label: t(/^https?:/i.test(link.url) ? "editor_menu.link.browser" : "editor_menu.link.open_note"), chord: "Alt-Enter", run: () => host.openWeb(link.url) },
        { id: "markdown.link.copy", label: t("editor_menu.link.copy_url"), icon: "copy", run: () => host.copy(link.url) },
        ...edit,
        ...remove,
      ],
      note,
    };
  }
  // Un titolo di questa nota, o un indirizzo che il clic non segue
  // (`//esempio.it`, senza protocollo): non sono file da cercare nel vault.
  const route = routeHref(link.url);
  if (route.kind !== "path") {
    return {
      target: { kind: "link", name: link.text || link.url },
      context: [
        ...(route.kind === "fragment" && isAllowedLink(link.url)
          ? [{ id: "markdown.link.open", label: t("editor_menu.link.open_note"), ...chord, run: () => host.command((view) => followAnchor(view, route.id)) }]
          : []),
        { id: "markdown.link.copy", label: t("editor_menu.link.copy_url"), icon: "copy", run: () => host.copy(link.url) },
        ...edit,
        ...remove,
      ],
      note,
    };
  }
  // Un percorso nomina un file vero: la sua estensione dice la specie.
  const path = decodeHref(link.url);
  const resolved = host.targetPath(path);
  const missing = resolved === null;
  const kind = linkTargetKind(path, resolved ?? path);
  const words = linkTargetWords(kind, { embed: link.embed, missing });
  const target = { kind: "link" as const, name: link.text || link.url, label: words.head, icon: LINK_TARGET_ICON[kind] };
  const copy: SurfaceMenuItem = { id: "markdown.link.copy", label: t("editor_menu.link.copy"), icon: "copy", run: () => host.copy(link.url) };
  if (missing) {
    // Un percorso che manca non crea niente, nemmeno quando nomina una nota.
    return { target, context: [notFound(), searchItem(path), MENU_RULE, copy, ...editWith("link_target.fix"), ...remove], note };
  }
  return {
    target,
    context: [
      { id: "markdown.link.open", label: words.open, ...chord, run: () => host.openPath(path) },
      ...(host.openPathBeside
        ? [{ id: "markdown.link.beside", label: t("editor_menu.link.beside"), icon: "split", run: () => host.openPathBeside!(path) }]
        : []),
      ...(host.peek
        ? [{ id: "markdown.link.peek", label: t("editor_menu.link.peek"), icon: "eye", chord: "Alt-Enter", run: () => host.peek!({ kind: "path", path }) }]
        : []),
      copy,
      ...edit,
      ...remove,
    ],
    note,
  };
}
