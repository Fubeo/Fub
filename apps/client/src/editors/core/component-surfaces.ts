// Gli editor legati a un componente (K2), descritti senza il loro codice:
// proprietario, famiglia, profili e formati, e le estensioni dei file che
// aprono. La shell li legge all'avvio per registrare in modo pigro e per
// riconoscere un file di un componente spento; il codice dell'editor arriva con
// un `import()` soltanto quando il componente è acceso e un file lo chiede.
//
// I valori sono quelli che le superfici dichiaravano accanto al loro codice
// (`editors/canvas/surface.ts`, `editors/spatial/modes.ts`,
// `editors/rich/surface.ts`), che ora li prendono da qui.

/// I pezzi di interfaccia del client che una riga di `components_map` carica
/// (il campo `ui`). `editors/text` è del nucleo: c'è sempre.
export const UI_TEXT = "editors/text";
export const UI_CANVAS = "editors/canvas";
export const UI_MEDIA = "editors/media";
export const UI_RICH = "editors/rich";
export const UI_GRID = "editors/grid";
export const UI_SPATIAL = "editors/spatial";
export const UI_CRAFT = "editors/craft";

export const CANVAS_OWNER = "fub.shell.canvas";
export const CANVAS_FAMILY = "canvas" as const;
export const CANVAS_PROFILE = "canvas";
export const CANVAS_SOURCE_PROFILE = "source";
export const CANVAS_FORMAT = "canvas";
export const SVG_FORMAT = "svg";
export const FUBANN_FORMAT = "fubann";

/// I profili dei disegni di FubDraw nella famiglia `canvas`.
export const VECTOR_PROFILE = "vector";
export const PDF_PROFILE = "pdf";
/// I disegni di Excalidraw: note Markdown (`formatId` resta `markdown`) che
/// la fine del nome fa aprire come disegno (`suffixes` del registro).
export const EXV_FAMILY = "excalidraw";
export const EXV_PROFILE = "exv";
export const EXV_SUFFIX = ".excalidraw.md";

/// Una nota con `excalidraw-plugin:` nell'intestazione è un disegno anche con
/// un altro nome, come per il plugin di Obsidian. Guarda solo l'intestazione.
export function excalidrawByHeader(text: string): boolean {
  if (!text.startsWith("---")) return false;
  const end = text.indexOf("\n---", 3);
  return end >= 0 && /(^|\n)excalidraw-plugin:/.test(text.slice(0, end));
}

export const RICH_OWNER = "fub.shell.rich";
export const RICH_FAMILY = "rich";
export const RICH_PROFILE = "document";
/// I formati che la superficie dei documenti apre, con il loro profilo. Se un
/// documento si scrive lo dice la sua proiezione (`readonly`), non il formato.
export const RICH_FORMATS: Readonly<Record<string, string>> = {
  docx: RICH_PROFILE,
  odt: RICH_PROFILE,
  rtf: RICH_PROFILE,
  doc: RICH_PROFILE,
};

export const GRID_OWNER = "fub.shell.grid";
export const GRID_FAMILY = "grid";
export const GRID_PROFILE = "workbook";
export const GRID_FORMAT = "xlsx";

export const VIEWER_OWNER = "fub.shell.viewer";
/// Il profilo PDF del visore (`editors/pdf/`): il solo profilo che il
/// componente `fub.pdf` accende o spegne (vista PDF, pdf.js e worker).
/// Immagini, audio e video sono del nucleo (`editors/media/`).
export const MEDIA_PDF_PROFILE = "media-pdf";

/// Le estensioni dei file che ciascun pezzo apre, come le dichiarano i formati
/// dell'host (`fub-format-*`) e la tabella dei media della shell. Un SVG non
/// c'è: senza i disegni lo scrive il testo, accanto alla sua anteprima.
const FILES: ReadonlyArray<readonly [extension: string, uis: readonly string[]]> = [
  ["canvas", [UI_CANVAS]],
  ["pdf", [UI_MEDIA]],
  // Le annotazioni di un PDF sono un disegno sopra le pagine del PDF: servono
  // tutti e due.
  ["fubann", [UI_SPATIAL, UI_MEDIA]],
  ["docx", [UI_RICH]],
  ["odt", [UI_RICH]],
  ["rtf", [UI_RICH]],
  ["doc", [UI_RICH]],
  ["dot", [UI_RICH]],
  ["xlsx", [UI_GRID]],
  ["xlsm", [UI_GRID]],
  ["xltx", [UI_GRID]],
  ["xltm", [UI_GRID]],
  // I file delle app Craft (`fub.craft`), in sola lettura. Una foto RAW no:
  // non ha un formato del vault, e senza il componente resta un file senza
  // vista (`editors/core/bootstrap.ts`).
  ["vectorcraft", [UI_CRAFT]],
  ["pcraft", [UI_CRAFT]],
  ["figcraft", [UI_CRAFT]],
  ["xmp", [UI_CRAFT]],
];
const BY_EXTENSION = new Map(FILES);
/// Le fini di nome più lunghe di un'estensione, guardate prima di lei: un
/// disegno di Excalidraw è una nota per il vault e un disegno per la shell.
const BY_SUFFIX: ReadonlyArray<readonly [suffix: string, uis: readonly string[]]> = [[EXV_SUFFIX, [UI_SPATIAL]]];

/// I pezzi di interfaccia che servono a mostrare il file `id` nel suo editor:
/// vuoto per un file del nucleo. Il frammento di un PDF (`#page=3`) non conta.
export function uisForFile(id: string): readonly string[] {
  const path = id.split("#")[0] ?? id;
  const base = path.slice(path.lastIndexOf("/") + 1);
  const point = base.lastIndexOf(".");
  if (point <= 0) return [];
  const lower = base.toLowerCase();
  const compound = BY_SUFFIX.find(([suffix]) => lower.endsWith(suffix) && lower.length > suffix.length);
  if (compound) return compound[1];
  return BY_EXTENSION.get(base.slice(point + 1).toLowerCase()) ?? [];
}

/// Le estensioni delle note: il testo è del nucleo, e le apre sempre.
const NOTE_EXTENSIONS: readonly string[] = ["md"];

/// Un editor e le estensioni dei file che apre, per chi deve dire che cosa si
/// apre dentro Fub (il riquadro della pagina «Componenti»).
export interface EditorFiles {
  readonly ui: string;
  readonly extensions: readonly string[];
}

/// Le note, poi ogni pezzo che si può spegnere con le estensioni che apre da
/// solo, nell'ordine della tabella. Le annotazioni di un PDF non hanno un
/// editor loro: chiedono il disegno e il PDF insieme, e non fanno riga.
export function editorFiles(): readonly EditorFiles[] {
  const byUi = new Map<string, string[]>();
  for (const [extension, uis] of FILES) {
    if (uis.length !== 1) continue;
    const ui = uis[0]!;
    const list = byUi.get(ui) ?? [];
    list.push(extension);
    byUi.set(ui, list);
  }
  return [
    { ui: UI_TEXT, extensions: NOTE_EXTENSIONS },
    ...[...byUi].map(([ui, extensions]) => ({ ui, extensions })),
  ];
}
