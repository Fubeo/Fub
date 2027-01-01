// Che cosa c'è dall'altra parte di un link della nota: una nota, un PDF,
// un'immagine, un foglio, un disegno, un file qualunque. Lo dicono con le
// stesse parole il menu del link (`link-menu.ts`) e la pastiglia di un embed in
// mezzo al testo (`inline-embed.ts`): «Link al PDF», «Apri il PDF», «PDF
// incorporato», «PDF che manca».
//
// La specie viene da ciò che il client sa già, senza domande nuove: il
// documento a cui l'indice ha risolto il link (`state/link-targets.ts`, la
// stessa risposta che fa il tratteggio del link che manca), e, finché non c'è,
// il nome scritto. Le estensioni sono quelle delle schede
// (`editors/core/cards/contract.ts`), dei formati (`ui/format-kind.ts`) e dei
// media (`editors/media/media-types.ts`).
import { noteCardKindOf, type CardKind } from "../../../core/card-kind";
import { formatKindOf } from "../../../../ui/format-kind";
import { mediaKindOfId } from "../../../media/media-types";
import { t, type Key } from "../../../../i18n/strings";

export type LinkTargetKind =
  | "note" | "pdf" | "image" | "sheet" | "document" | "drawing" | "canvas" | "photo" | "base" | "audio" | "video" | "file";

/// La specie di ciò a cui porta un link scritto come `written` (il nome di un
/// wikilink, senza `#…`, o il percorso di un link Markdown). `resolved` è il
/// documento a cui l'indice l'ha risolto, se lo si sa.
///
/// Col documento risolto conta la sua estensione, e una che Fub non conosce è
/// un file (`archivio.zip`). Senza, conta il nome scritto come lo legge il
/// kernel: un nome che finisce con l'estensione di un formato o di un allegato
/// noto nomina quel file (`[[Bando.pdf]]`), ogni altro nome è una pagina
/// (`[[Sig. Rossi]]` è la nota «Sig. Rossi»), ed è la nota che il clic crea.
export function linkTargetKind(written: string, resolved?: string | null): LinkTargetKind {
  if (resolved) return kindOfName(resolved, true);
  return kindOfName(written, false);
}

/// Se `name`, che nell'indice non c'è, può essere una nota da creare: un nome
/// vero, non un file di un'altra specie, né un percorso che esce dalla
/// cartella. È la regola di ogni «Crea la nota» che nasce da un link.
export function namesNote(name: string): boolean {
  if (name.trim() === "" || linkTargetKind(name) !== "note") return false;
  if (/\.(doc[xm]?|dot[xm]?|rtf|od[tsp]|ot[tsp]|xls[xmb]?|xlt[xm]?|pp[ts][xm]?|pot[xm]?|csv|tsv|canvas|zip)$/i.test(name)) return false;
  return !name.split(/[\\/]/).some((part) => part === ".." || part === ".");
}

function kindOfName(name: string, real: boolean): LinkTargetKind {
  const path = withoutSubpath(name);
  const extension = extensionOf(path);
  if (extension === null || extension === "md" || extension === "markdown") return "note";
  if (extension === "base") return "base";
  const media = mediaKindOfId(path);
  if (media === "audio" || media === "video") return media;
  const card: CardKind = noteCardKindOf(path);
  switch (card) {
    case "note":
    case "pdf":
    case "image":
    case "sheet":
    case "document":
    case "drawing":
    case "canvas":
      return card;
    case "craft":
      return formatKindOf(path) === "photo" ? "photo" : "drawing";
    case "web":
    case "file":
      if (formatKindOf(path) === "photo") return "photo";
      return real ? "file" : "note";
  }
}

function withoutSubpath(name: string): string {
  const hash = name.indexOf("#");
  return hash < 0 ? name : name.slice(0, hash);
}

/// L'estensione dell'ultimo segmento, in minuscolo; `null` se non c'è.
function extensionOf(path: string): string | null {
  const base = path.split("/").pop() ?? "";
  const point = base.lastIndexOf(".");
  if (point <= 0 || point === base.length - 1) return null;
  return base.slice(point + 1).toLowerCase();
}

/// Le parole di ogni specie. In italiano l'articolo cambia con il nome, quindi
/// ogni frase ha la sua voce nel catalogo e non si compone.
interface Words {
  /// La testata del menu di un link: «Link al PDF».
  readonly link: Key;
  /// La testata del menu e la didascalia della pastiglia di un embed: «PDF incorporato».
  readonly embed: Key;
  /// La testata quando l'indice dice che non c'è: «PDF che manca».
  readonly missing: Key;
  /// La voce che lo apre: «Apri il PDF». Per la nota «Apri», come nel prototipo.
  readonly open: Key;
}

const WORDS: Readonly<Record<LinkTargetKind, Words>> = {
  note: { link: "editor_menu.head.wikilink", embed: "link_target.embed.note", missing: "link_target.missing.note", open: "editor_menu.link.open_note" },
  pdf: { link: "link_target.link.pdf", embed: "link_target.embed.pdf", missing: "link_target.missing.pdf", open: "link_target.open.pdf" },
  image: { link: "link_target.link.image", embed: "link_target.embed.image", missing: "link_target.missing.image", open: "link_target.open.image" },
  sheet: { link: "link_target.link.sheet", embed: "link_target.embed.sheet", missing: "link_target.missing.sheet", open: "link_target.open.sheet" },
  document: { link: "link_target.link.document", embed: "link_target.embed.document", missing: "link_target.missing.document", open: "link_target.open.document" },
  drawing: { link: "link_target.link.drawing", embed: "link_target.embed.drawing", missing: "link_target.missing.drawing", open: "link_target.open.drawing" },
  canvas: { link: "link_target.link.canvas", embed: "link_target.embed.canvas", missing: "link_target.missing.canvas", open: "link_target.open.canvas" },
  photo: { link: "link_target.link.photo", embed: "link_target.embed.photo", missing: "link_target.missing.photo", open: "link_target.open.photo" },
  base: { link: "link_target.link.base", embed: "link_target.embed.base", missing: "link_target.missing.base", open: "link_target.open.base" },
  audio: { link: "link_target.link.audio", embed: "link_target.embed.audio", missing: "link_target.missing.audio", open: "link_target.open.audio" },
  video: { link: "link_target.link.video", embed: "link_target.embed.video", missing: "link_target.missing.video", open: "link_target.open.video" },
  file: { link: "link_target.link.file", embed: "link_target.embed.file", missing: "link_target.missing.file", open: "link_target.open.file" },
};

/// Come si chiama ciò a cui porta un link: la testata del menu (`link` o
/// `embed`, oppure `missing` quando l'indice ha detto che non c'è) e la voce
/// che lo apre.
export function linkTargetWords(kind: LinkTargetKind, how: { readonly embed: boolean; readonly missing: boolean }): { readonly head: string; readonly open: string } {
  const words = WORDS[kind];
  return { head: t(how.missing ? words.missing : how.embed ? words.embed : words.link), open: t(words.open) };
}

/// L'icona di ogni specie: per le specie che diventano schede, la stessa della
/// testata della scheda (`KIND_ICON` di `live-cards.ts`); la foto ha la sua,
/// quella dei formati (`ui/format-kind.ts`), dove la scheda usa il disegno.
export const LINK_TARGET_ICON: Readonly<Record<LinkTargetKind, string>> = {
  note: "notes",
  pdf: "book",
  image: "image",
  sheet: "format-sheet",
  document: "format-word",
  drawing: "format-drawing",
  canvas: "dashboard",
  photo: "format-photo",
  base: "collection",
  audio: "music",
  video: "image",
  file: "archive",
};
