// **Il presidio del banco** (§31.1): l'elenco delle scene è chiuso, e il
// catalogo che dice «ogni componente» lo dimostra invece di affermarlo.
//
// # Le due direzioni, e perché servono tutte e due
//
// Una scena senza baseline e una baseline senza scena sono due difetti diversi,
// e nessuno dei due si vede guardando l'altro. Senza la prima verifica, una
// scena nuova che nessuno ha fotografato passa per verde — il fotografo la
// salta e non se ne lamenta nessuno. Senza la seconda, una scena cancellata
// lascia in repo la foto di qualcosa che non esiste più, e quella foto invecchia
// diventando il ritratto di un'interfaccia che non c'è: la prossima persona che
// la guarda cerca di capire cosa è cambiato in una schermata che è stata
// rimossa.
//
// Che l'elenco si possa svuotare in silenzio è la lezione della
// [0109](../../docs/decisions/0192-impostazioni-locale-e-temi.md):
// un elenco vuoto e un elenco che passa danno lo stesso verde. Qui c'è un
// pavimento, e sta scritto.
//
// # Le scene arrivano da un `.mjs`, e i tipi da un `.d.mts`
//
// `scene.mjs` è di Node, e `tsconfig.json` i `.mjs` del banco li tiene fuori
// apposta. Da questo lato del confine la forma la dichiara `scene.d.mts` — che
// nessun compilatore confronta con l'originale, e che i test qui sotto
// verificano a mano su ogni scena: è per questo che «ha un titolo» e «`prepare`
// è una funzione» sono asserzioni e non assunzioni.
//
// # Perché `import.meta.glob` e non `node:fs`
//
// Stessa ragione del presidio del §1.3: `tsconfig.json` dichiara `types` senza
// Node apposta, e un presidio non deve essere il primo a rinunciare alla riga
// che tiene. Le baseline si contano come Vite le vede, cioè come file.
import { describe, expect, it } from "vitest";

import { SCENE as scene, photoFilename as foto, photoLights, sceneUrl, scrimClickPoint } from "./scene.mjs";
import { DUE_LUCI, STRETTE } from "./scene/foto.mjs";
import { SAMPLES } from "../src/dev/catalogo/samples";
import sourceNode from "../src/ui/node.ts?raw";

/// Le baseline in repo, per nome. Il valore non interessa (sono PNG): interessa
/// **quali** ci sono, e questa è la sola domanda che si possa fare a un `glob`
/// senza leggere mezzo megabyte di immagini.
const baseline = Object.keys(
  import.meta.glob("./baseline/*.png", { eager: true, query: "?url", import: "default" }),
).map((p) => p.slice(p.lastIndexOf("/") + 1));

/// Il pavimento dell'elenco. Non è il numero di scene di oggi trasformato in
/// legge: è il numero sotto cui l'elenco ha smesso di coprire la cornice, i
/// fogli, il lanciatore, le preferenze, il telefono e la finestra documento.
/// Alzarlo è una riga, e va fatta apposta.
const MINIMUM = 50;

describe("l'elenco delle scene", () => {
  it("non è vuoto, e non si svuota in silenzio", () => {
    expect(scene.length).toBeGreaterThanOrEqual(MINIMUM);
  });

  it("ha un id per scena, scritto come nome di file, e nessuno ripetuto", () => {
    const ids = scene.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, `«${id}» non è un id`).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it("dice per ogni scena cosa si sta guardando e come ci si arriva", () => {
    for (const s of scene) {
      expect(s.title, `${s.id} non ha title`).toBeTruthy();
      expect(typeof s.prepare, `${s.id} non dichiara come si prepara`).toBe("function");
      // La condizione d'arrivo, quando c'è, la valuta `waitForFunction`: una
      // stringa o un selettore la farebbero valutare come un'altra cosa.
      if (s.ready !== undefined) expect(typeof s.ready, `${s.id}: ready non è una funzione`).toBe("function");
      if (s.readyTimeout !== undefined) expect(s.readyTimeout, s.id).toBeGreaterThan(0);
    }
  });

  it("fotografa lo strato d'avvio nei suoi stati, ciascuno con la sua condizione d'arrivo", () => {
    // L'avvio fermo non finisce mai, quindi `data-bench` non arriva: senza
    // `ready` la scena aspetterebbe 30 s e cadrebbe.
    const avvio = scene.filter((s) => s.id.startsWith("avvio-"));
    expect(avvio.map((s) => s.id).sort()).toEqual(["avvio-attesa", "avvio-guasto", "avvio-lento", "avvio-telefono"]);
    for (const s of avvio) {
      expect(s.ready, s.id).toBeTypeOf("function");
      expect(s.query, s.id).toMatch(/(^|&)avvio=(attesa|guasto)(&|$)/);
    }
  });

  it("apre ogni scena sulla sua pagina", () => {
    // Le pagine sono cinque: la shell, il catalogo del kit, il catalogo del
    // tema, il telefono e la finestra documento. Una scena dice quale con
    // l'id, e l'indirizzo non la smentisce.
    const shell = /^http:\/\/banco\/index\.html\?light=dark/;
    const kit = /^http:\/\/banco\/bench\/kit\.html\?light=dark/;
    const catalog = /^http:\/\/banco\/bench\/catalog\.html\?light=dark/;
    const mobile = /^http:\/\/banco\/mobile\.html\?light=dark/;
    const documentWindow = /^http:\/\/banco\/document\.html\?light=dark/;
    const pageOf = (id: string): RegExp => {
      if (/^kit(-|$)/.test(id)) return kit;
      if (/^catalog(-|$)/.test(id)) return catalog;
      if (/^mobile(-|$)|-telefono$/.test(id)) return mobile;
      if (/^window(-|$)/.test(id)) return documentWindow;
      return shell;
    };
    for (const s of scene) {
      expect(sceneUrl("http://banco", s, "dark"), s.id).toMatch(pageOf(s.id));
    }
    // Ogni pagina ha le sue scene: senza queste righe il ramo qui sopra
    // passerebbe anche il giorno in cui nessuno lo percorre.
    expect(scene.filter((s) => s.page === "kit").length).toBeGreaterThanOrEqual(4);
    expect(scene.filter((s) => s.page === "catalog").length).toBe(3);
    expect(scene.filter((s) => s.page === "mobile").length).toBeGreaterThanOrEqual(6);
    expect(scene.filter((s) => s.page === "document").length).toBeGreaterThanOrEqual(1);
  });

  it("una finestra dichiarata è una finestra vera, non più piccola della minima", () => {
    for (const s of scene) {
      if (!s.viewport) continue;
      // Un telefono non ha la finestra minima del desktop: è proprio la
      // misura che le sue scene guardano, in piedi e sdraiato.
      if (s.page === "mobile") continue;
      expect(s.viewport.width, s.id).toBeGreaterThanOrEqual(800);
      expect(s.viewport.height, s.id).toBeGreaterThanOrEqual(500);
    }
  });

  it("le scene del telefono dichiarano una finestra da telefono", () => {
    // Senza una finestra dichiarata il banco le aprirebbe a 1280×800, dove la
    // shell mobile è un desktop stretto e la barra inferiore non esiste.
    for (const s of scene) {
      if (s.page !== "mobile") continue;
      expect(s.viewport, `${s.id} non dichiara la finestra`).toBeDefined();
      const short = Math.min(s.viewport!.width, s.viewport!.height);
      const long = Math.max(s.viewport!.width, s.viewport!.height);
      expect(short, s.id).toBeGreaterThanOrEqual(320);
      expect(short, s.id).toBeLessThan(600);
      expect(long, s.id).toBeLessThanOrEqual(960);
    }
  });

  it("mette in fondo le scene che accendono il tocco", () => {
    // Acceso, il tocco emulato lascia `(hover: none)` alla pagina per sempre:
    // una scena col puntatore dopo di lui vedrebbe un telefono.
    const first = scene.findIndex((s) => s.touch === true);
    expect(first).toBeGreaterThan(0);
    expect(scene.slice(first).every((s) => s.touch === true)).toBe(true);
  });
});

describe("le baseline", () => {
  // Le scrive solo il runner (su un'altra macchina i caratteri resi non
  // coincidono al pixel), quindi fra una spinta che aggiunge scene e il suo
  // artefatto una scena nuova non ha ancora foto: quello stato è dichiarato
  // qui, non taciuto, e il rosso lo dà `npm run bench:verify` in CI, che senza
  // baseline non passa e fa partire `baseline.yml` (#483: un presidio globale
  // «tutte o nessuna» faceva cadere anche il client, e il bot non committava).
  // Ciò che questo presidio non lascia esistere è la via di mezzo dentro una
  // scena che ne vuole due — una luce sì e l'altra no — che è il modo in cui
  // una scena smette di coprire senza che nessuno lo dica.
  const gaps = baselineGaps(scene, baseline);

  it("ogni scena ha le foto delle sue luci, o non ne ha ancora nessuna", () => {
    expect(gaps.halves, "una scena con una luce sola: l'altra va fotografata dal runner").toEqual([]);
  });

  it("non ne avanza nessuna senza la sua scena", () => {
    expect(gaps.orphans, "una foto senza scena, o in una luce che la scena non chiede").toEqual([]);
  });

  // Le schermate da guardare in due luci e le finestre strette sono elenchi per
  // id: un nome che non c'è più toglierebbe una foto senza dirlo.
  it("i suoi elenchi nominano scene che esistono, e ognuna una volta", () => {
    const ids = new Set(scene.map((s) => s.id));
    expect([...DUE_LUCI, ...STRETTE].filter((id) => !ids.has(id))).toEqual([]);
    expect([...STRETTE].filter((id) => DUE_LUCI.has(id))).toEqual([]);
  });

  it("guarda ogni pagina del banco, tranne il telefono", () => {
    for (const page of ["shell", "kit", "document", "catalog"]) {
      const lights = scene.filter((s) => s.page === page).flatMap((s) => photoLights(s));
      expect(lights, page).toContain("dark");
      expect(lights, page).toContain("light");
    }
    expect(scene.filter((s) => s.page === "mobile").flatMap((s) => photoLights(s))).toEqual([]);
  });

  it("una scena nuova ha una foto sola, sempre nella stessa luce", () => {
    const nuova = { id: "mai-vista", page: "shell" };
    expect(photoLights(nuova)).toHaveLength(1);
    expect(photoLights(nuova)).toEqual(photoLights(nuova));
    expect(photoLights({ id: "mai-vista-stretta", page: "shell" })).toEqual([]);
  });

  // La regola su un elenco finto, perché sulle foto vere i suoi tre casi non
  // si vedono mai tutti: oggi ogni scena ha le sue foto. `startup` e `explore`
  // ne vogliono due, `sola` una, `mobile-finta` nessuna.
  describe("la regola, su un elenco finto", () => {
    const known = [
      { id: "startup" },
      { id: "explore" },
      { id: "sola" },
      { id: "mobile-finta", page: "mobile" },
    ] as unknown as typeof scene;
    const old = ["startup-dark.png", "startup-light.png"];

    it("ammette una scena nuova senza nessuna foto: le porta il runner", () => {
      expect(baselineGaps(known, old)).toEqual({ halves: [], orphans: [] });
    });

    it("non ammette una foto sola per la scena che ne vuole due", () => {
      expect(baselineGaps(known, [...old, "explore-light.png"]).halves).toEqual(["explore"]);
      expect(baselineGaps(known, ["startup-dark.png"]).halves).toEqual(["startup"]);
    });

    it("ammette una foto sola per la scena che ne vuole una", () => {
      const [light] = photoLights({ id: "sola" });
      expect(baselineGaps(known, [...old, `sola-${light}.png`])).toEqual({ halves: [], orphans: [] });
    });

    it("non ammette una foto in una luce che la scena non chiede", () => {
      const other = photoLights({ id: "sola" })[0] === "dark" ? "light" : "dark";
      const extra = [`sola-${other}.png`, "mobile-finta-dark.png"];
      expect(baselineGaps(known, [...old, ...extra])).toEqual({ halves: [], orphans: extra });
    });

    it("non ammette una foto rimasta senza la sua scena", () => {
      expect(baselineGaps(known, [...old, "tolta-dark.png", "tolta-light.png"]).orphans).toEqual([
        "tolta-dark.png",
        "tolta-light.png",
      ]);
    });
  });
});

/// Il presidio delle baseline come funzione, per provarlo anche su un elenco
/// finto. `halves`: le scene che hanno le foto di alcune delle loro luci e non
/// di altre (una scena nuova non ne ha nessuna, ed è ammessa: #483). `orphans`:
/// le foto che non sono di nessuna scena, o in una luce che la scena non chiede.
function baselineGaps(scenes: typeof scene, present: readonly string[]) {
  const halves = scenes
    .filter((s) => {
      const here = photoLights(s).map((l) => present.includes(foto(s, l)));
      return here.includes(true) && here.includes(false);
    })
    .map(({ id }) => id);
  const expected = new Set(scenes.flatMap((s) => photoLights(s).map((l) => foto(s, l))));
  const orphans = present.filter((n) => !expected.has(n));
  return { halves, orphans };
}

// ---------------------------------------------------------------------------
// «Ogni componente in ogni stato» — dimostrato, non affermato.
// ---------------------------------------------------------------------------

/// I `case` dello `switch` di `render()`, che sono l'unica definizione
/// verificabile a macchina di «ogni componente»: `UiKind` è un'unione del
/// contratto, ma ciò che si **disegna** è ciò che quel corpo sa disegnare.
/// Si ritaglia il corpo della funzione perché in `ui/node.ts` di `switch` ce ne
/// sono quattro, e gli altri tre commutano su altro (l'aggiornamento in loco, i
/// figli, il fuoco): prendere tutti i `case` del file vorrebbe dire pretendere
/// dal catalogo dei componenti che non esistono.
function kindsDrawn(source: string): string[] {
  const start = source.indexOf("function draw(");
  expect(start, "`draw()` is no longer in `ui/node.ts`").toBeGreaterThan(-1);
  // La funzione finisce alla prima graffa in colonna zero dopo il suo inizio:
  // è la forma di questo file, e se cambia questo presidio si accorge subito
  // che sta leggendo un pezzo di qualcos'altro.
  const end = source.indexOf("\n}", start);
  const body = source.slice(start, end);
  return [...body.matchAll(/^\s*case "([a-z_]+)":/gm)].map((m) => m[1]!);
}

describe("the component catalog", () => {
  const drawn = kindsDrawn(sourceNode);
  const covered = new Set(SAMPLES.flatMap((c) => c.covers));

  it("really reads the body of `draw()`", () => {
    // Se il ritaglio sbaglia, l'elenco è corto o vuoto e tutto il resto passa a
    // vuoto: il presidio che non trova niente e quello che trova tutto giusto
    // danno lo stesso verde, e questa riga è la differenza.
    expect(drawn.length).toBeGreaterThan(25);
  });

  it("every drawn kind has a sample", () => {
    const uncovered = drawn.filter((s) => !covered.has(s as never));
    expect(uncovered, "kind without a sample in the catalog").toEqual([]);
  });

  it("does not promise kinds that nobody draws", () => {
    const invented = [...covered].filter((s) => !drawn.includes(s));
    expect(invented, "catalog covers a kind that `draw()` does not know").toEqual([]);
  });

  it("gives every sample at least one state, and a title", () => {
    for (const c of SAMPLES) {
      expect(c.title).toBeTruthy();
      expect(c.states.length, `"${c.title}" shows no state`).toBeGreaterThan(0);
      expect(c.covers.length, `"${c.title}" does not say what it covers`).toBeGreaterThan(0);
    }
  });

  it("does not let two samples cover the same kind", () => {
    const all = SAMPLES.flatMap((c) => c.covers);
    expect(new Set(all).size, "two samples contend for one kind").toBe(all.length);
  });
});

// Il clic che richiude il cassetto dell'albero lascia lì il puntatore. Sul
// bordo destro c'è la striscia da cui l'ispettore chiuso si affaccia
// (`frame/peek.ts`): un puntatore fermo lì lo fa comparire sopra la nota, e la
// foto a 800 e 900 px lo prendeva o no secondo il tempo.
describe("il clic che richiude il cassetto dell'albero", () => {
  const scrim = { x: 48, y: 40, width: 752, height: 724 };
  const drawer = { x: 48, y: 40, width: 320, height: 724 };
  const edges = [
    { x: 790, y: 40, width: 10, height: 724 },
    { x: 48, y: 40, width: 10, height: 724 },
  ];
  const inside = (point: { x: number; y: number }, box: { x: number; y: number; width: number; height: number }) => {
    const x = scrim.x + point.x;
    const y = scrim.y + point.y;
    return x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
  };

  it("non cade sul bordo dell'ispettore né sul cassetto", () => {
    const point = scrimClickPoint(scrim, [drawer, ...edges]);
    for (const box of [drawer, ...edges]) expect(inside(point, box)).toBe(false);
    expect(point.y).toBe(8);
    expect(point.x).toBeGreaterThan(0);
    expect(point.x).toBeLessThan(scrim.width);
  });

  it("ignora ciò che non attraversa la riga del clic, come il cassetto del telefono", () => {
    const sheet = { x: 0, y: 400, width: 800, height: 364 };
    const point = scrimClickPoint(scrim, [sheet, edges[0]!]);
    expect(inside(point, edges[0]!)).toBe(false);
    expect(point.y).toBe(8);
  });

  it("lancia se la riga è tutta coperta", () => {
    expect(() => scrimClickPoint(scrim, [{ ...scrim }])).toThrow(/tutto coperto/);
  });
});

// Una regola di rete tolta a metà scena spegne l'intercettazione di Chromium:
// le richieste ferme in quell'istante non partono più, e un `import()` resta
// appeso (#926, `trattieniCompleto` in `scene/gesti-disegno.mjs`). La toglie
// solo `prepareScene`, prima di aprire la pagina della scena dopo.
describe("le regole di rete delle scene", () => {
  const gesti = import.meta.glob<string>("./scene/*.mjs", { eager: true, query: "?raw", import: "default" });
  it.each(Object.entries(gesti))("%s non ne toglie a metà scena", (_, testo) => {
    const codice = testo.replace(/^\s*\/\/.*$/gm, "");
    expect(codice).not.toMatch(/\.unroute(All)?\(/);
  });
});
