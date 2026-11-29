// Ciò che l'albero lascia dietro un'altra voce, senza toccare il disco: gli
// XMP di una foto (`craft.tree-show-xmp`) e le annotazioni di un PDF dietro il
// loro PDF (`files.tree-show-annotations`, UX-411). E i nomi che, mostrati
// senza estensione, si confonderebbero con quelli accanto (UX-415).
//
// Regole pure del disegno: la ricerca, il selettore rapido, i backlink e i tag
// trovano ancora ogni file nascosto qui.
import { pageName } from "../rules/organizer";
import { formatKindOf, formatTagOf } from "../ui/format-kind";

/// Quali voci l'albero mostra di ciò che può nascondere.
export interface TreeShows {
  /// Gli XMP di LightCraft accanto alle foto.
  readonly xmp: boolean;
  /// Le annotazioni di un PDF (`X.pdf.fubann`) accanto al loro PDF.
  readonly annotations: boolean;
}

/// Che cosa l'albero mostra di serie: gli XMP sì, le annotazioni no.
export const TREE_SHOWS_BY_DEFAULT: TreeShows = { xmp: true, annotations: false };

const ANNOTATIONS = ".fubann";

/// Il PDF di cui `id` sono le annotazioni per nome: `X.pdf` per
/// `X.pdf.fubann`, lo stesso nome che il visore del PDF cerca accanto a sé
/// (`editors/media/media-surface.ts`). `null` se `id` non lo è; un nome che è
/// solo `.pdf` non è un PDF, come per `pdfOf`.
export function annotatedPdfOf(id: string): string | null {
  if (!id.endsWith(ANNOTATIONS)) return null;
  const pdf = id.slice(0, -ANNOTATIONS.length);
  const name = pdf.slice(pdf.lastIndexOf("/") + 1);
  return name.length > ".pdf".length && name.toLowerCase().endsWith(".pdf") ? pdf : null;
}

/// Vero se l'albero non disegna `id` in un livello che ha le voci `level`.
/// Le annotazioni stanno dietro il PDF solo se il PDF è lì accanto: senza
/// (rinominato, spostato, cestinato) restano una voce, e non si perdono.
export function hiddenInTree(id: string, level: ReadonlySet<string>, shows: TreeShows): boolean {
  if (!shows.xmp && formatTagOf(id) === "XMP") return true;
  if (shows.annotations) return false;
  const pdf = annotatedPdfOf(id);
  return pdf !== null && level.has(pdf);
}

/// Le note di un livello che vanno disegnate con l'estensione: quelle che non
/// sono note Markdown e il cui nome senza estensione è anche quello di
/// un'altra voce (`Indice letture.md` e `Indice letture.base`), o un nome che
/// l'albero mostra lì accanto (`shown`): una cartella dello stesso livello, un
/// file, o la cartella che le contiene (`Progetti/Progetti.base` sotto
/// «Progetti», UX-1809). Due righe con lo stesso nome che aprono cose diverse
/// sono una trappola; l'estensione, smorzata, dice quale è il documento. Una
/// nota Markdown resta col suo nome solo, come sempre.
export function namesWithExtension(ids: readonly string[], shown: readonly string[] = []): ReadonlySet<string> {
  const byName = new Map<string, string[]>();
  for (const id of ids) {
    const name = pageName(id).toLocaleLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), id]);
  }
  const taken = new Set(shown.filter((name) => name !== "").map((name) => name.toLocaleLowerCase()));
  const out = new Set<string>();
  for (const [name, group] of byName) {
    if (group.length < 2 && !taken.has(name)) continue;
    for (const id of group) if (!isMarkdownNote(id)) out.add(id);
  }
  return out;
}

function isMarkdownNote(id: string): boolean {
  return formatKindOf(id) === "note";
}

/// L'estensione di `id` col punto (`.base`), come la scrive il nome.
export function extensionOf(id: string): string {
  const name = id.slice(id.lastIndexOf("/") + 1);
  const point = name.lastIndexOf(".");
  return point <= 0 ? "" : name.slice(point);
}
