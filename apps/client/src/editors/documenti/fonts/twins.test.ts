import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearTwinCacheForTests,
  loadTwin,
  normalizeFontFamily,
  resolveTwin,
  TWIN_FONT_TABLE,
} from "./twins";

describe("editors/documenti/fonts/twins (Piano 7 T8)", () => {
  beforeEach(() => {
    clearTwinCacheForTests();
  });

  it("normalizza nomi e mappa tutte e 6 le famiglie della tabella escludendo varianti diverse", () => {
    expect(normalizeFontFamily("  'Times   New Roman'  ")).toBe("times new roman");
    expect(normalizeFontFamily('"Calibri"')).toBe("calibri");
    expect(Object.keys(TWIN_FONT_TABLE).sort()).toEqual([
      "arial",
      "calibri",
      "cambria",
      "courier new",
      "helvetica",
      "times new roman",
    ]);

    expect(resolveTwin("Calibri")).toEqual({
      requested: "Calibri",
      twinFamily: "Carlito",
      file: "Carlito-Regular.ttf",
      fellBackToRegular: false,
    });
    expect(resolveTwin("Cambria", true, false)?.file).toBe("Caladea-Bold.ttf");
    expect(resolveTwin("Arial", false, true)?.file).toBe("LiberationSans-Italic.ttf");
    expect(resolveTwin("Helvetica", true, true)?.file).toBe("LiberationSans-BoldItalic.ttf");
    expect(resolveTwin("  'Times   New Roman'  ")?.twinFamily).toBe("Liberation Serif");
    expect(resolveTwin("Courier New", true, false)?.file).toBe("LiberationMono-Bold.ttf");

    // Varianti escluse: nessuna corrispondenza metrica garantita.
    expect(resolveTwin("Calibri Light")).toBeNull();
    expect(resolveTwin("Arial Narrow")).toBeNull();
    expect(resolveTwin("Unknown Font")).toBeNull();
  });

  it("deduplica chiamate concorrenti in un solo fetch e recupera dopo un errore di rete", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
    );

    const p1 = loadTwin("Calibri", false, false, fetcher);
    const p2 = loadTwin("calibri", false, false, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/fonts/documenti/Carlito-Regular.ttf");

    resolveFetch(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    const [b1, b2] = await Promise.all([p1, p2]);
    expect(Array.from(b1 ?? [])).toEqual([1, 2, 3, 4]);
    expect(Array.from(b2 ?? [])).toEqual([1, 2, 3, 4]);

    // Errore di rete -> torna null, non avvelena la cache, tentativo dopo riesce.
    const flaky = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(new Uint8Array([9, 8]), { status: 200 }));

    expect(await loadTwin("Cambria", false, false, flaky)).toBeNull();
    const recovered = await loadTwin("Cambria", false, false, flaky);
    expect(Array.from(recovered ?? [])).toEqual([9, 8]);
    expect(flaky).toHaveBeenCalledTimes(2);
  });
});

/// I moduli di Node, importati col nome calcolato: il client non ha i tipi di
/// Node (come in `editors/spatial/tools/gesti-vettori.test.ts`).
interface NodeModules {
  readonly fs: { existsSync(path: string): boolean; readFileSync(path: string, encoding?: "utf8"): string & Uint8Array };
  readonly crypto: { createHash(kind: "sha256"): { update(data: Uint8Array): { digest(form: "hex"): string } } };
  readonly url: { fileURLToPath(url: string): string };
}
async function nodeModules(): Promise<NodeModules> {
  const prefix = "node:";
  const fs = (await import(/* @vite-ignore */ `${prefix}fs`)) as NodeModules["fs"];
  const crypto = (await import(/* @vite-ignore */ `${prefix}crypto`)) as NodeModules["crypto"];
  const url = (await import(/* @vite-ignore */ `${prefix}url`)) as NodeModules["url"];
  return { fs, crypto, url };
}

/// La cartella dei caratteri, dall'indirizzo di questo file: `fileURLToPath`
/// lo rende un percorso anche su Windows (`C:\\…`, senza la barra davanti), e
/// sotto happy-dom `URL` non risolve gli indirizzi `file:`.
function folder(url: NodeModules["url"]): string {
  return `${url.fileURLToPath(import.meta.url).replace(/[\\/]src[\\/]editors[\\/]documenti[\\/]fonts[\\/][^\\/]+$/, "")}/public/fonts/documenti/`;
}

describe("i file dei caratteri gemelli", () => {
  const styles = [[false, false], [true, false], [false, true], [true, true]] as const;

  it("ogni file della tabella c'è, con l'impronta che dice PROVENIENZA.md", async () => {
    const { fs, crypto, url } = await nodeModules();
    const FOLDER = folder(url);
    const provenance = fs.readFileSync(`${FOLDER}PROVENIENZA.md`, "utf8");
    const files = new Set<string>();
    for (const family of Object.keys(TWIN_FONT_TABLE)) {
      for (const [bold, italic] of styles) files.add(resolveTwin(family, bold, italic)!.file);
    }
    expect(files.size).toBe(20);
    for (const file of files) {
      expect(fs.existsSync(`${FOLDER}${file}`), file).toBe(true);
      const sha = crypto.createHash("sha256").update(fs.readFileSync(`${FOLDER}${file}`)).digest("hex");
      const line = provenance.split("\n").find((row: string) => row.startsWith(`| \`${file}\` |`));
      expect(line, file).toContain(sha);
    }
  });
});
