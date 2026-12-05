// La specie di una scheda dal suo file: la usano la lavagna, che sceglie il
// renderer di ogni scheda (`cards/contract.ts` la riesporta), e la nota, che
// la chiede per la pastiglia di un link o di un incorporato. Sta fuori dal
// componente delle schede perché la nota la legge già all'avvio, e quel
// componente si può spegnere e non arriva all'avvio.
//
// La specie viene dall'estensione del file, come fa la shell in
// `ui/format-kind.ts`: il client non sa il provider di un file senza
// chiederlo. Solo funzioni pure, niente DOM.

import { formatKindOf } from "../../ui/format-kind";
import { mediaKindOfId } from "../media/media-types";
import type { CanvasNode } from "../canvas/model";

/// La specie di una scheda, che sceglie il renderer.
///
/// `drawing` è solo della nota (T46): lì un `.svg` è un disegno che si
/// modifica sul posto (`noteCardKindOf`); sulla lavagna resta `image`.
/// Anche `canvas` è solo della nota (T47): lì un `.canvas` è una zona lavagna;
/// sulla lavagna una lavagna resta una scheda di file.
export type CardKind = "note" | "document" | "sheet" | "pdf" | "image" | "web" | "craft" | "drawing" | "canvas" | "file";

/// La specie di una scheda dalla sua forma: `null` per testo e gruppi, che
/// la tela disegna da sé.
///
/// Per un file conta l'estensione del percorso, in minuscolo, senza
/// `subpath`: un punto nel nome di una cartella o dopo il `#` non conta.
/// L'SVG è un'immagine ferma, anche se `formatKindOf` lo dice disegno. Un
/// file di VectorCraft, PhotoCraft o FigCraft è `craft` (T18): le estensioni
/// sono quelle che `ui/format-kind.ts` dà alle tre app (`CRAFT_EXTENSIONS`).
export function cardKindOf(node: CanvasNode): CardKind | null {
  switch (node.type) {
    case "text":
    case "group":
      return null;
    case "link":
      return "web";
    case "file":
      return fileKindOf(typeof node.file === "string" ? node.file : "");
  }
}

/// La specie di un file incorporato in una nota (T41, T46, T47): quella della
/// lavagna (`cardKindOf`), tranne l'SVG, che nella nota è `drawing`, il
/// disegno che si modifica sul posto, e la lavagna, che nella nota è
/// `canvas`, la zona lavagna. Se è davvero un disegno di Fub lo dice la
/// scheda, dal contenuto: un SVG estraneo resta un'immagine ferma.
export function noteCardKindOf(path: string): CardKind {
  const extension = extensionOf(withoutSubpath(path));
  if (extension === "svg") return "drawing";
  if (extension === "canvas") return "canvas";
  return fileKindOf(path);
}

function fileKindOf(file: string): CardKind {
  const path = withoutSubpath(file);
  const extension = extensionOf(path);
  if (extension === null) return "file";
  if (extension === "md" || extension === "markdown") return "note";
  if (CRAFT_EXTENSIONS.includes(extension)) return "craft";
  switch (formatKindOf(path)) {
    case "word":
    case "odt":
      return "document";
    case "sheet":
      return "sheet";
    default:
      break;
  }
  switch (mediaKindOfId(path)) {
    case "pdf":
      return "pdf";
    case "image":
      return "image";
    default:
      return "file";
  }
}

/// Le estensioni dei file delle tre app Craft che hanno un'anteprima da
/// mostrare: un disegno di VectorCraft, un progetto di FigCraft, un'immagine
/// di PhotoCraft. Sono quelle che `ui/format-kind.ts` dà alle loro specie (un
/// test le tiene allineate). L'XMP di LightCraft no: sono i dati di una foto,
/// senza un'immagine sua, e resta una scheda di file.
export const CRAFT_EXTENSIONS: readonly string[] = ["vectorcraft", "figcraft", "pcraft"];

/// Il percorso senza `#…`: `Nota.md#1.2 Titolo` → `Nota.md`.
function withoutSubpath(file: string): string {
  const hash = file.indexOf("#");
  return hash < 0 ? file : file.slice(0, hash);
}

/// L'estensione dell'ultimo segmento, in minuscolo; `null` se non c'è (un
/// nome senza punto, o un nome nascosto come `.md`).
function extensionOf(path: string): string | null {
  const base = path.split("/").pop() ?? "";
  const point = base.lastIndexOf(".");
  if (point <= 0 || point === base.length - 1) return null;
  return base.slice(point + 1).toLowerCase();
}
