// Caratteri gemelli metrici per i documenti (Piano 7 T8):
// mappa le famiglie proprietarie comuni (Calibri, Cambria, Arial, Helvetica,
// Times New Roman, Courier New) sui rispettivi gemelli open-source in TTF
// (`/fonts/documenti/`), con dedup delle richieste in volo e recupero da errori.

export type TwinFontStyle = "regular" | "bold" | "italic" | "boldItalic";

export type TwinFamily =
  | "Carlito"
  | "Caladea"
  | "Liberation Sans"
  | "Liberation Serif"
  | "Liberation Mono";

export interface TwinMatch {
  readonly requested: string;
  readonly twinFamily: TwinFamily;
  /// Percorso pubblico relativo a `/fonts/documenti/`.
  readonly file: string;
  readonly fellBackToRegular: boolean;
}

export const TWIN_FONT_TABLE: Readonly<Record<string, TwinFamily>> = {
  calibri: "Carlito",
  cambria: "Caladea",
  arial: "Liberation Sans",
  helvetica: "Liberation Sans",
  "times new roman": "Liberation Serif",
  "courier new": "Liberation Mono",
};

const FAMILY_FILES: Readonly<Record<TwinFamily, Readonly<Record<TwinFontStyle, string>>>> = {
  Carlito: {
    regular: "Carlito-Regular.ttf",
    bold: "Carlito-Bold.ttf",
    italic: "Carlito-Italic.ttf",
    boldItalic: "Carlito-BoldItalic.ttf",
  },
  Caladea: {
    regular: "Caladea-Regular.ttf",
    bold: "Caladea-Bold.ttf",
    italic: "Caladea-Italic.ttf",
    boldItalic: "Caladea-BoldItalic.ttf",
  },
  "Liberation Sans": {
    regular: "LiberationSans-Regular.ttf",
    bold: "LiberationSans-Bold.ttf",
    italic: "LiberationSans-Italic.ttf",
    boldItalic: "LiberationSans-BoldItalic.ttf",
  },
  "Liberation Serif": {
    regular: "LiberationSerif-Regular.ttf",
    bold: "LiberationSerif-Bold.ttf",
    italic: "LiberationSerif-Italic.ttf",
    boldItalic: "LiberationSerif-BoldItalic.ttf",
  },
  "Liberation Mono": {
    regular: "LiberationMono-Regular.ttf",
    bold: "LiberationMono-Bold.ttf",
    italic: "LiberationMono-Italic.ttf",
    boldItalic: "LiberationMono-BoldItalic.ttf",
  },
};

const BASE_PATH = "/fonts/documenti/";
const cache = new Map<string, Promise<Uint8Array>>();

/// Normalizza un nome di famiglia: trim, rimuove virgolette esterne, collassa
/// gli spazi multipli e porta in minuscolo.
export function normalizeFontFamily(name: string): string {
  return name
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function styleKey(bold: boolean, italic: boolean): TwinFontStyle {
  if (bold && italic) return "boldItalic";
  if (bold) return "bold";
  if (italic) return "italic";
  return "regular";
}

/// Risolve una famiglia sul proprio gemello metrico; varianti come «Calibri Light»
/// o «Arial Narrow» non hanno corrispondenza esatta e rendono `null`.
export function resolveTwin(
  family: string,
  bold = false,
  italic = false,
): TwinMatch | null {
  const normalized = normalizeFontFamily(family);
  const twinFamily = TWIN_FONT_TABLE[normalized];
  if (!twinFamily) return null;
  const styles = FAMILY_FILES[twinFamily];
  const wanted = styleKey(bold, italic);
  const file = styles[wanted] ?? styles.regular;
  return {
    requested: family,
    twinFamily,
    file,
    fellBackToRegular: !styles[wanted],
  };
}

/// Scarica (con dedup in volo e cache per file) i byte TTF del gemello metrico.
/// Se `fetch` fallisce o torna `!res.ok`, rimuove l'entry dalla cache così una
/// richiesta successiva può ritentare senza restare avvelenata.
export async function loadTwin(
  family: string,
  bold = false,
  italic = false,
  fetcher: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  const match = resolveTwin(family, bold, italic);
  if (!match) return null;

  let pending = cache.get(match.file);
  if (!pending) {
    pending = (async () => {
      const response = await fetcher(`${BASE_PATH}${match.file}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading ${match.file}`);
      }
      const buf = await response.arrayBuffer();
      return new Uint8Array(buf);
    })();
    cache.set(match.file, pending);
  }

  try {
    return await pending;
  } catch {
    if (cache.get(match.file) === pending) {
      cache.delete(match.file);
    }
    return null;
  }
}

export function clearTwinCacheForTests(): void {
  cache.clear();
}
