// **Il presidio delle aree**: ogni scena ha la sua, e i file di una PR danno
// le aree giuste. Nel dubbio la risposta è «tutte»: un'area in più costa dei
// minuti, una in meno lascia passare un difetto fino a `main`.
import { describe, expect, it } from "vitest";
import { AREE, areeDagliArgomenti, areeDeiFile, areeDelFile, areeDellaScena, nelleAree } from "./aree.mjs";
import { GESTURE_SCENE, SCENE } from "./scene.mjs";

const client = (path: string): string => `apps/client/${path}`;

describe("le aree delle scene", () => {
  // La CI sceglie alcuni job con `contains(aree, 'grafo')`.
  it("nessun nome di area sta dentro un altro", () => {
    expect(AREE.filter((a) => AREE.some((b) => a !== b && b.includes(a)))).toEqual([]);
    expect(AREE.filter((a) => ["tutte", "nessuna", "elenco"].includes(a))).toEqual([]);
  });

  it("ogni scena ha almeno un'area, e la conosce l'elenco", () => {
    const senza = [...SCENE, ...GESTURE_SCENE].filter((s) => {
      const aree = areeDellaScena(s);
      return aree === null || aree.length === 0 || aree.some((a) => !AREE.includes(a));
    });
    expect(senza.map((s) => s.id), "una scena senza riga in SCENE_PER_AREA").toEqual([]);
  });

  it("ogni area ha almeno una scena", () => {
    const viste = new Set(SCENE.flatMap((s) => areeDellaScena(s) ?? []));
    expect(AREE.filter((a) => !viste.has(a))).toEqual([]);
  });

  it("una scena che nessuna riga nomina gira sempre, tranne con «nessuna»", () => {
    const ignota = { id: "zzz" };
    expect(areeDellaScena(ignota)).toBeNull();
    expect(nelleAree(ignota, ["foglio"])).toBe(true);
    expect(nelleAree(ignota, [])).toBe(false);
  });
});

describe("le aree dei file di una PR", () => {
  it("i file di un'area danno quell'area", () => {
    expect(areeDeiFile([client("src/editors/grid/surface.ts"), client("src/theme/scrittoio/skin/grid.css")])).toBe("foglio");
    expect(areeDeiFile([client("src/grafo/vista.ts"), client("src/editors/documenti/surface.ts")])).toBe("documenti,grafo");
  });

  it("un file condiviso, o uno che nessuna riga nomina, le dà tutte", () => {
    for (const path of ["src/ui/node.ts", "package-lock.json", "vite.config.ts", "bench/stage.mjs", "src/mai-visto.ts"]) {
      expect(areeDeiFile([client("src/editors/grid/surface.ts"), client(path)]), path).toBe("tutte");
    }
    expect(areeDeiFile([".github/workflows/ci.yml"])).toBe("tutte");
    expect(areeDeiFile(['"apps/client/src/citt\\303\\240.ts"'])).toBe("tutte");
  });

  it("un elenco di tutte le aree segue il file che gli sta accanto, e da solo vale tutto", () => {
    const elenco = client("src/theme/scrittoio/skin/order.ts");
    expect(areeDelFile(elenco)).toBe("elenco");
    expect(areeDeiFile([elenco, client("src/editors/grid/surface.ts")])).toBe("foglio");
    expect(areeDeiFile([elenco])).toBe("tutte");
    expect(areeDeiFile([elenco, client("src/editors/grid/surface.test.ts")])).toBe("tutte");
  });

  it("ciò che i banchi del browser non vedono non dà nessuna area", () => {
    expect(areeDeiFile([])).toBe("nessuna");
    expect(
      areeDeiFile([
        "docs/TODO.md",
        "crates/fub-kernel/src/lib.rs",
        client("src/editors/grid/surface.test.ts"),
      ]),
    ).toBe("nessuna");
  });

  it("una foto di riferimento dà l'area della sua scena, se nessuna delle sue è già guardata", () => {
    const foto = client("bench/baseline/grid-workbook-dark.png");
    const diDueAree = client("bench/baseline/schede-pdf-01-riposo-dark.png");
    expect(areeDeiFile([foto])).toBe("foglio");
    expect(areeDeiFile([diDueAree])).toBe("nota,pdf");
    // Le foto che il runner scrive dopo un cambio del PDF non aggiungono le note.
    expect(areeDeiFile([client("src/editors/pdf/surface.ts"), diDueAree])).toBe("pdf");
    expect(areeDeiFile([client("src/editors/pdf/surface.ts"), foto])).toBe("foglio,pdf");
    expect(areeDeiFile([client("bench/baseline/mai-vista-light.png")])).toBe("tutte");
    expect(areeDeiFile([client("bench/scene.mjs"), foto])).toBe("tutte");
  });

  it("i motori fuori dal client danno l'area che li usa", () => {
    expect(areeDeiFile(["crates/fub-docx-wasm/src/api.rs"])).toBe("documenti");
    expect(areeDeiFile(["crates/fub-canvas-core/src/lib.rs"])).toBe("disegno");
  });
});

describe("l'opzione --aree dei banchi", () => {
  it("senza l'opzione, o con «tutte», non filtra", () => {
    expect(areeDagliArgomenti([])).toBeNull();
    expect(areeDagliArgomenti(["--aree=tutte"])).toBeNull();
    expect(SCENE.every((s) => nelleAree(s, null))).toBe(true);
  });

  it("con un elenco tiene le scene di quelle aree", () => {
    const chieste = areeDagliArgomenti(["--light=dark", "--aree=foglio,pdf"]);
    expect(chieste).toEqual(["foglio", "pdf"]);
    expect(nelleAree({ id: "grid-workbook" }, chieste)).toBe(true);
    expect(nelleAree({ id: "schede-pdf-01-riposo" }, chieste)).toBe(true);
    expect(nelleAree({ id: "startup" }, chieste)).toBe(false);
  });

  it("con «nessuna» non tiene niente", () => {
    expect(areeDagliArgomenti(["--aree=nessuna"])).toEqual([]);
    expect(SCENE.some((s) => nelleAree(s, []))).toBe(false);
  });

  it("un nome sbagliato, o vuoto, è un errore e non un verde su niente", () => {
    expect(() => areeDagliArgomenti(["--aree=fogli"])).toThrow(/vuole «tutte»/);
    expect(() => areeDagliArgomenti(["--aree="])).toThrow(/vuole «tutte»/);
  });
});
