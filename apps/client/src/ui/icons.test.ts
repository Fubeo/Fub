import { describe, expect, it } from "vitest";

import {
  ICON_FILL,
  ICON_GRID,
  ICON_LINECAP,
  ICON_LINEJOIN,
  ICON_SIZE,
  ICON_STROKE,
  ICON_STROKE_WIDTH,
  icon,
  iconNames,
  registerIcon,
} from "./icons";

function svgParts(name: string): { attrs: string; body: string } {
  const html = icon(name);
  const match = html.match(/^<svg\s+([^>]+)>([\s\S]*)<\/svg>$/);
  expect(match, `icona ${name} non produce un SVG completo`).not.toBeNull();
  return { attrs: match?.[1] ?? "", body: match?.[2] ?? "" };
}

function attr(attrs: string, name: string): string {
  const match = attrs.match(new RegExp(`${name}=\"([^\"]+)\"`));
  expect(match, `manca l'attributo ${name}`).not.toBeNull();
  return match?.[1] ?? "";
}

/// I sorgenti arrivano dal glob raw di Vite: il test resta eseguibile nella webview
/// e il typecheck non deve dipendere dai tipi Node.
const sources = import.meta.glob("../**/*.{ts,tsx,js,mjs,html,css}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("il costrutto delle icone", () => {
  it("tutte le icone rispettano griglia e tratto dichiarati", () => {
    const names = iconNames();
    // Il set conta cinquantuno icone (§31.4, misurabile con questo test): la
    // ventottesima è la puntina delle tab appuntate, tre sono quelle che le
    // view di sincronizzazione e pubblicazione dichiarano, la casa è quella
    // della striscia degli spazi, quattro (informazioni, componente,
    // tastiera, schermo) sono delle schede delle impostazioni, e cinque
    // dicono il formato di un documento (Word, OpenDocument, foglio, disegno,
    // foto); le forbici e i due fogli sono Taglia e Copia nella riga degli
    // appunti dei menu. Le ultime otto sono di Scrittoio 2: le quattro
    // figure delle modalità (penna, blocchi, codice, occhio) e le quattro del
    // cassetto (scrivi, ordina, orologio, freccia in su); poi «…» della
    // testata del foglio, e le undici figure che una cartella o una nota
    // sceglie (libro, calendario, bandiera, idea, in arrivo, archivio,
    // immagine, cuore, lavoro, persone, musica); poi la casella spuntata dei
    // compiti, la figura della vista Compiti; infine i tre segni dei formati
    // di «Copia come» (Markdown, HTML, testo senza formattazione); poi le
    // dieci figure del tipo di una proprietà della testata (testo, numero,
    // selezione, stato, data, casella, persone, indirizzo, etichette,
    // elenco) e i cursori del piede dei loro editor; infine i tre segni di
    // «Copia come» della formula (LaTeX, immagine, equazione); poi le sette
    // del menu ⋯ della nota (link, cursori, larghezza della pagina, carattere,
    // bersaglio, sveglia, apri fuori); poi la cartella, che nel simulatore è
    // una figura sua e non più l'alias dello spazio; poi «Filtra le note»
    // della testa del pannello Note; infine le tre del menu Modalità del
    // simulatore (gufo della Lettura, pagina, matita); poi la tabella della
    // Base nello stesso menu; infine «Riproduci» e la freccia che ripiega
    // l'anteprima dal vivo delle impostazioni; il punto di domanda della ricerca
    // del disegno (la pastiglia «Aiuto»); infine la freccia «‹» che torna al primo
    // piano del menu ≡ del disegno.
    expect(names).toHaveLength(102);
    expect(new Set(names).size).toBe(names.length);

    for (const name of names) {
      const { attrs, body } = svgParts(name);
      expect(attr(attrs, "viewBox")).toBe(`0 0 ${ICON_GRID} ${ICON_GRID}`);
      expect(Number(attr(attrs, "width"))).toBe(ICON_SIZE);
      expect(Number(attr(attrs, "height"))).toBe(ICON_SIZE);
      expect(attr(attrs, "fill")).toBe(ICON_FILL);
      expect(attr(attrs, "stroke")).toBe(ICON_STROKE);
      expect(Number(attr(attrs, "stroke-width"))).toBe(ICON_STROKE_WIDTH);
      expect(attr(attrs, "stroke-linecap")).toBe(ICON_LINECAP);
      expect(attr(attrs, "stroke-linejoin")).toBe(ICON_LINEJOIN);
      expect(body).not.toMatch(/\b(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)=/);

      // Ogni coordinata disegnata resta nella viewBox; i flag numerici degli
      // archi sono anch'essi compresi e rendono il controllo totale sui path.
      for (const token of body.match(/-?(?:\d*\.\d+|\d+)/g) ?? []) {
        const coordinate = Number(token);
        expect(Math.abs(coordinate), `${name}: ${token} esce dalla griglia`).toBeLessThanOrEqual(ICON_GRID);
      }
    }
  });

  it("nessun SVG chrome è dichiarato fuori da icons.ts", () => {
    const offenders = Object.entries(sources)
      // I test e i loro aiuti (`test-support.ts`) non sono chrome: scrivono
      // documenti di prova, come le fixture della scena di FubDraw. Nemmeno
      // il painter di FubDraw lo è: il segnaposto di un'immagine che non si
      // carica è un documento dentro il disegno, non un'icona della shell.
      .filter(([path]) => path !== "./icons.ts" && !path.endsWith("/ui/icons.ts") && !/\.test\.|\/test-support\.ts$/.test(path))
      .filter(([path]) => !path.endsWith("/editors/spatial/painter/paint.ts"))
      // L'host finto risponde con il QR che l'host vero disegna per la
      // sessione live: un dato della porta, non chrome della shell.
      .filter(([path]) => !path.endsWith("/host/fake.ts"))
      // La finestra di una cartella porta i grafici come SVG del motore:
      // `workbook.ts` ne controlla la forma, è un dato del documento.
      .filter(([path]) => !path.endsWith("/editors/grid/workbook.ts"))
      // Il disegno nuovo e l'inchiostro di un documento di Word sono SVG del
      // documento (ADR 0226), non icone della shell.
      .filter(([path]) => !path.endsWith("/editors/rich/drawing-svg.ts") && !path.endsWith("/editors/rich/ink-shape.ts"))
      // Il worker finto dei documenti guarda che il disegno che riceve sia un
      // SVG, come il motore: un dato del documento.
      .filter(([path]) => !path.endsWith("/editors/documenti/engine/fake-worker.ts"))
      // Il disegno vuoto che la sezione «Motore del disegno» apre per parlare
      // col motore (K6 T11) è un documento, non un'icona.
      .filter(([path]) => !path.endsWith("/panels/settings-motore-corpo.ts"))
      // Il file delle annotazioni di un PDF, vuoto alla prima nota, è un
      // documento SVG del vault, non un'icona.
      .filter(([path]) => !path.endsWith("/editors/pdf/annotation-session.ts"))
      // Il pittore dei documenti di Word riconosce un'immagine SVG del
      // documento dai suoi byte: un dato del documento, non un'icona.
      .filter(([path]) => !path.endsWith("/editors/documenti/paint/images.ts"))
      // Marcuzzo è il logo, non un'icona: la copia byte per byte di
      // `assets/logo/marcuzzo.svg`, tenuta uguale da `marcuzzo.test.ts`.
      .filter(([path]) => path !== "./marcuzzo.ts" && !path.endsWith("/ui/marcuzzo.ts"))
      .filter(([, text]) => /<svg\b/i.test(text))
      .map(([path]) => path);
    expect(offenders, `SVG fuori dal modulo icone: ${offenders.join(", ")}`).toEqual([]);
  });
});

describe("le icone registrate", () => {
  it("si disegnano col costrutto del set finché il teardown non le ritira", () => {
    const retire = registerIcon("goccia-di-prova", ["M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"]);
    try {
      const { attrs, body } = svgParts("goccia-di-prova");
      expect(attr(attrs, "stroke")).toBe(ICON_STROKE);
      expect(body).toBe('<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>');
      expect(iconNames()).toContain("goccia-di-prova");
    } finally {
      retire();
    }
    expect(icon("goccia-di-prova")).toBe("");
    expect(iconNames()).not.toContain("goccia-di-prova");
  });

  it("non ridefiniscono un nome già disegnato", () => {
    expect(() => registerIcon("search", ["M0 0h1"])).toThrow(/already drawn/);
    expect(() => registerIcon("backlink", ["M0 0h1"])).toThrow(/already drawn/);
    const retire = registerIcon("doppia-di-prova", ["M0 0h1"]);
    try {
      expect(() => registerIcon("doppia-di-prova", ["M0 0h2"])).toThrow(/already drawn/);
    } finally {
      retire();
    }
  });

  it("accettano soltanto tracciati, niente markup", () => {
    expect(() => registerIcon("iniettata", ['M0 0"/><script>alert(1)</script><path d="'])).toThrow(/path data/);
    expect(() => registerIcon("vuota", [])).toThrow(/path data/);
    expect(() => registerIcon("Maiuscola", ["M0 0h1"])).toThrow(/lowercase id/);
  });
});

describe("le figure delle schede dell'ispettore", () => {
  const paths = (name: string): string[] => [...icon(name).matchAll(/ d="([^"]+)"/g)].map((match) => match[1]!);

  // UX-012: la Query era un fumetto come i Commenti, e la Struttura tre righe
  // come le Note a piè di pagina. Le due figure nuove sono quelle del
  // prototipo approvato (`i-filter`, `i-outline`), sulla griglia di 24.
  it("la Query è l'imbuto, non un fumetto", () => {
    expect(paths("query")).toEqual(["M3.75 5.25h16.5l-6.45 7.5v6.3l-3.6 1.95v-8.25z"]);
  });

  it("la Struttura sono righe a gradini, che rientrano verso destra", () => {
    expect(paths("outline")).toEqual(["M4.75 6.5h13.5M8.25 12h11M11.75 17.5h7.5"]);
  });

  it("le Note a piè di pagina non riusano le righe della Struttura", () => {
    const outline = new Set(paths("outline"));
    expect(paths("footnote").some((d) => outline.has(d))).toBe(false);
    // Il richiamo «1», il suo piede e la riga della nota in fondo, piena.
    expect(paths("footnote")).toEqual(["M9.75 6.25l2.5-1.75v8.25M9.75 12.75h5M5 19.25h14"]);
  });
});
