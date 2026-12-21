// **Il presidio del banco del moto**: l'elenco delle coreografie è chiuso, e i
// confronti delle quattro regole fanno ciò che dicono.
//
// Il banco vero (`motion.mjs`) apre un browser e non gira qui. Qui gira la sua
// parte pura, `motion-rules.mjs`, per la ragione di `scene.test.ts`: un elenco
// che si svuota e un elenco che passa danno lo stesso verde, e un confronto
// sbagliato dà verde a tutte le coreografie insieme.
//
// # Perché l'elenco è chiuso sui file e non sulle chiamate
//
// Si contano i file che importano `moto` e ne fanno partire una corsa. Un file
// nuovo deve avere una coreografia o una ragione scritta: è il punto in cui chi
// aggiunge un movimento incontra il banco. Contare le chiamate una per una
// legherebbe il presidio ai numeri di riga.
import { describe, expect, it } from "vitest";

import { GESTURE_SCENE, SCENE } from "./scene.mjs";
import {
  ALLOWED,
  CHOREOGRAPHIES as choreographies,
  BROWSER_ARGS,
  EXIT_LIMIT_MS,
  FRAME_STREAK,
  UNCOVERED as uncovered,
  atRest,
  cssName,
  family,
  foreignInKeyframes,
  foreignProperties,
  jumps,
  longExits,
  midpoint,
  perFrame,
  residue,
  prototypePaint,
  prototypeJump,
} from "./motion-rules.mjs";

/// Le scene da cui una coreografia può partire: quelle con le foto e quelle
/// dei gesti (la cartella grande che accetta i riempimenti, griglia T6).
const scenes = [...SCENE, ...GESTURE_SCENE];

/// I sorgenti della shell, dei pannelli, del kit, degli editor dei documenti (rich e il nuovo `documenti`), dei Blocchi e del menu, e della griglia, come Vite li vede: il percorso dalla
/// radice del client e il testo.
const sources = new Map(
  Object.entries(
    import.meta.glob(["../src/shells/scrittoio/**/*.ts", "../src/panels/**/*.ts", "../src/kit/**/*.ts", "../src/editors/rich/**/*.ts", "../src/editors/documenti/**/*.ts", "../src/editors/text/profiles/markdown/blocks/**/*.ts", "../src/editors/grid/**/*.ts", "../src/ui/motion.ts", "../src/ui/menu.ts", "../src/ui/menu-enter.ts"], {
      eager: true,
      query: "?raw",
      import: "default",
    }) as Record<string, string>,
  ).map(([path, text]) => [path.replace(/^\.\.\//, ""), text]),
);

/// Un file «si muove» se importa `moto` e chiama una delle sue partenze.
const IMPORTS_MOTO = /from\s+"(\.\.?\/)+moto(\/[\w-]+)?"/;
const STARTS = /\b(animate|springValue|flip|exitGhost|prepareExit|stagger|enter|drag|onFrame)\(/;
const moving = [...sources]
  .filter(([path, text]) => !path.endsWith(".test.ts") && IMPORTS_MOTO.test(text) && STARTS.test(text))
  .map(([path]) => path)
  .sort();

/// Sotto questo numero l'elenco ha smesso di coprire ciò che il piano chiama
/// per nome: linguette, binario, luce, popover, più le primitive del kit.
const MINIMUM = 10;

describe("l'elenco delle coreografie", () => {
  it("non è vuoto, e non si svuota in silenzio", () => {
    expect(choreographies.length).toBeGreaterThanOrEqual(MINIMUM);
  });

  it("ha un id per coreografia, scritto come un nome di file, e nessuno ripetuto", () => {
    const ids = choreographies.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, `«${id}» non è un id`).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it("dice per ognuna che cosa si muove, da dove si parte e come si arriva", () => {
    const known = new Set(scenes.map((s) => s.id));
    for (const c of choreographies) {
      expect(c.title, `${c.id} non ha un titolo`).toBeTruthy();
      expect(known.has(c.scene), `${c.id} parte da una scena che non c'è: ${c.scene}`).toBe(true);
      expect(typeof c.arrived, `${c.id} non dice come si riconosce l'arrivo`).toBe("function");
      if (c.mount) expect(c.act, `${c.id} parte al montaggio e dichiara un gesto`).toBeNull();
      else expect(typeof c.act, `${c.id} non ha un gesto`).toBe("function");
    }
  });

  it("ha un ritorno per ogni gesto che si disfa, e una ragione per ogni gesto che no", () => {
    for (const c of choreographies) {
      if (c.undo === null) {
        expect(c.irreversible, `${c.id} non si inverte e non dice perché`).toBeTruthy();
      } else {
        expect(typeof c.undo).toBe("function");
        expect(typeof c.returned, `${c.id} non dice come si riconosce il ritorno`).toBe("function");
      }
    }
  });

  it("nomina sorgenti che esistono, e ne ha almeno una se non è ferma", () => {
    for (const c of choreographies) {
      if (!c.still) expect(c.sources.length, `${c.id} non dice da dove parte`).toBeGreaterThan(0);
      for (const source of c.sources) {
        expect(sources.has(source), `${c.id} nomina un file che non c'è: ${source}`).toBe(true);
      }
    }
  });
});

describe("la copertura", () => {
  it("vede dei file che si muovono: il presidio non è cieco", () => {
    expect(moving).toContain("src/shells/scrittoio/sheets/tab-strip.ts");
    expect(moving).toContain("src/kit/popover.ts");
  });

  it("ha una coreografia, o una ragione scritta, per ogni file che fa partire una corsa", () => {
    const covered = new Set([...choreographies.flatMap((c) => c.sources), ...uncovered.map((u) => u.source)]);
    const missing = moving.filter((path) => !covered.has(path));
    expect(
      missing,
      "un movimento che il banco non guarda: aggiungi una coreografia a `motion-choreographies.mjs` (o al file della sua area in `moto-documenti/`, `moto-xlsx/`), o una riga a `UNCOVERED` con la ragione",
    ).toEqual([]);
  });

  it("non tiene fra gli scoperti un file che non c'è più, o che una coreografia già guarda", () => {
    const watched = new Set(choreographies.flatMap((c) => c.sources));
    for (const u of uncovered) {
      expect(u.reason, `${u.source} non dice perché`).toBeTruthy();
      expect(moving, `${u.source} non fa più partire corse`).toContain(u.source);
      expect(watched.has(u.source), `${u.source} ha già una coreografia`).toBe(false);
    }
  });
});

describe("la regola 3: solo le proprietà ammesse", () => {
  it("ammette `transform`, `opacity` e le proprietà singole, e nient'altro", () => {
    expect([...ALLOWED].sort()).toEqual(["opacity", "rotate", "scale", "transform", "translate"]);
  });

  it("non conta i nomi di servizio di un fotogramma chiave", () => {
    const frames = [
      { offset: 0, easing: "linear", composite: "replace", computedOffset: 0, transform: "none", opacity: "0" },
      { offset: 1, transform: "translateX(4px)", opacity: "1" },
    ];
    expect(foreignInKeyframes(frames)).toEqual([]);
  });

  it("nomina ogni proprietà estranea una volta, come la scrive il CSS", () => {
    const frames = [
      { offset: 0, backgroundColor: "red", width: "10px", opacity: "0" },
      { offset: 1, backgroundColor: "blue", width: "20px", opacity: "1" },
    ];
    expect(foreignInKeyframes(frames)).toEqual(["background-color", "width"]);
    expect(foreignProperties(["background-color", "backgroundColor", "translate"])).toEqual(["background-color"]);
  });

  it("legge allo stesso modo i nomi dei fotogrammi e quelli degli eventi", () => {
    expect(cssName("borderTopColor")).toBe("border-top-color");
    expect(cssName("border-top-color")).toBe("border-top-color");
    expect(cssName("cssFloat")).toBe("float");
    expect(cssName("--accent")).toBe("--accent");
  });

  it("distingue una transizione di colore da un'animazione di geometria", () => {
    expect(family("transform")).toBe("allowed");
    expect(family("backgroundColor")).toBe("paint");
    expect(family("box-shadow")).toBe("paint");
    expect(family("border-left-color")).toBe("paint");
    expect(family("width")).toBe("layout");
    expect(family("flex-basis")).toBe("layout");
    // Ciò che non si conosce costa come un layout: non passa per pittura.
    expect(family("--qualcosa")).toBe("layout");
  });

  it("durante un gesto è scritta a ogni fotogramma la proprietà estranea cambiata in due fotogrammi di fila", () => {
    expect(FRAME_STREAK).toBe(2);
    const slot = ".cm-fub-block-slot";
    expect(perFrame([
      { target: slot, property: "top", frames: 1 },
      { target: slot, property: "height", frames: 2 },
      { target: slot, property: "transform", frames: 30 },
      { target: slot, property: "translate", frames: 30 },
      { target: slot, property: "opacity", frames: 12 },
    ])).toEqual([{ target: slot, property: "height", frames: 2 }]);
  });
});

describe("la regola 4: i salti che vengono dal prototipo", () => {
  const tray = choreographies.find((choreography) => choreography.id === "vassoio-sezione")!;
  const bar = "#pane-main-tabpanel > div.pane-editor:nth-child(3) > div.grid-surface:nth-child(1) > div.gbar.of-bar:nth-child(2)";
  it("il vassoio dichiara la zona che segue le linguette e il nome che sparisce, e nient'altro", () => {
    expect(prototypeJump(tray, `${bar} > div.of-zone:nth-child(4) > div.of-sec.is-out:nth-child(1)`)).toBe(true);
    expect(prototypeJump(tray, `${bar} > div.of-zone:nth-child(4) > div.of-sec:nth-child(2) > button.gb.of-b:nth-child(1)`)).toBe(true);
    expect(prototypeJump(tray, `${bar} > div.of-tabs:nth-child(2) > button.of-tab:nth-child(3) > span:nth-child(2)`)).toBe(true);
    expect(prototypeJump(tray, `${bar} > div.of-tabs:nth-child(2) > i.of-thumb:nth-child(1)`)).toBe(false);
  });
  it("una coreografia che non li dichiara li conta tutti", () => {
    expect(prototypeJump({}, `${bar} > div.of-zone:nth-child(4) > div.of-sec.is-out:nth-child(1)`)).toBe(false);
  });
});

describe("la regola 3: la pittura che viene dal prototipo", () => {
  it("lascia passare l'inchiostro della linguetta della barra d'ufficio", () => {
    expect(prototypePaint("transizione CSS", "div.of-tabs:nth-child(2) > button.of-tab:nth-child(3)", "color")).toBe(true);
    expect(prototypePaint("transizione CSS", "div.of-tabs:nth-child(2) > button.of-tab:nth-child(3)", "background-color")).toBe(false);
  });

  const grip = "div.cm-fub-block-handles:nth-child(3) > button.cm-fub-block-grip:nth-child(2)";
  it("lascia passare il colore della maniglia, solo come transizione CSS", () => {
    expect(prototypePaint("transizione CSS", grip, "background-color")).toBe(true);
    expect(prototypePaint("transizione CSS", grip, "color")).toBe(true);
  });
  it("lascia passare la tessera rapida accesa del «/», e non il resto della voce", () => {
    const tile = "#slash-option-47 > span.kit-tile-icon:nth-child(1)";
    expect(prototypePaint("transizione CSS", tile, "background-color")).toBe(true);
    expect(prototypePaint("transizione CSS", tile, "box-shadow")).toBe(true);
    expect(prototypePaint("transizione CSS", tile, "color")).toBe(true);
    expect(prototypePaint("transizione CSS", tile, "width")).toBe(false);
    expect(prototypePaint("transizione CSS", "#slash-option-47 > span.kit-tile-label", "color")).toBe(false);
  });
  it("non lascia passare altro: geometria, scritture in linea, altri bersagli", () => {
    expect(prototypePaint("transizione CSS", grip, "width")).toBe(false);
    expect(prototypePaint("scrittura in linea a ogni fotogramma", grip, "color")).toBe(false);
    expect(prototypePaint("transizione CSS", "div > button.cm-fub-block-menu", "color")).toBe(false);
    expect(prototypePaint("transizione CSS", `${grip} > svg`, "color")).toBe(false);
  });
  it("lascia passare il simbolo della tavolozza e i colori del foglio d'esportazione, non la loro geometria", () => {
    const tile = "div.cm-fub-mx-quick:nth-child(1) > button.cm-fub-mx-tile:nth-child(3)";
    const slot = "div.export-doc:nth-child(1) > div.export-slot.is-out:nth-child(2)";
    const text = "div.export-slot:nth-child(2) > div.export-page:nth-child(1) > div.export-page-body:nth-child(2) > p:nth-child(4)";
    expect(prototypePaint("transizione CSS", tile, "background-color")).toBe(true);
    expect(prototypePaint("transizione CSS", tile, "transform")).toBe(false);
    expect(prototypePaint("transizione CSS", slot, "background-color")).toBe(true);
    expect(prototypePaint("transizione CSS", text, "color")).toBe(true);
    expect(prototypePaint("transizione CSS", text, "width")).toBe(false);
    expect(prototypePaint("transizione CSS", "div.export-page:nth-child(1)", "color")).toBe(false);
  });
});

describe("la regola 2: nessun residuo", () => {
  const notch = { path: "#rail-notch", property: "translate", value: "0px 54px" };

  it("non chiama residuo ciò che anche il moto ridotto lascia", () => {
    expect(residue([notch], [{ ...notch, value: " 0px 54px " }])).toEqual([]);
  });

  it("chiama residuo una proprietà che il moto ridotto non lascia", () => {
    const scale = { path: "#kit > button:nth-child(1)", property: "scale", value: "0.97" };
    expect(residue([notch, scale], [notch])).toEqual([{ ...scale, still: null }]);
  });

  it("chiama residuo anche un valore diverso: è un altro stato finale", () => {
    expect(residue([notch], [{ ...notch, value: "0px 14px" }])).toEqual([{ ...notch, still: "0px 14px" }]);
  });

  // La luce delle schede del margine la mette il margine montandosi, non il
  // gesto: la pagina ferma, arrivata a «pronta» un attimo prima, può non averla
  // ancora (la coreografia del ritiro del vecchio nastro dei fogli, una corsa su 40).
  it("non chiama residuo ciò che la pagina col movimento aveva già, uguale, prima del gesto", () => {
    const thumb = { path: "#mtabs > i.thumb", property: "opacity", value: "1" };
    expect(residue([thumb], [], [thumb])).toEqual([]);
    expect(residue([thumb], [{ ...thumb, value: "0" }], [{ ...thumb, value: " 1 " }])).toEqual([]);
  });

  it("chiama residuo ciò che il gesto ha cambiato anche se prima c'era già", () => {
    const thumb = { path: "#mtabs > i.thumb", property: "transform", value: "translate(40px, 0px)" };
    expect(residue([thumb], [], [{ ...thumb, value: "translate(2px, 0px)" }])).toEqual([{ ...thumb, still: null }]);
  });

  // La cascata d'avvio scala il riquadro; CodeMirror compensa sui suoi strati
  // e, a scala finita, ci lascia la scala neutra (CI di #308).
  const layer = "#pane-main-tabpanel > div.pane-editor.look-tema:nth-child(2) > div.cm-editor.ͼ1:nth-child(1) > div.cm-scroller:nth-child(2)";
  const selection = { path: `${layer} > div.cm-layer.cm-selectionLayer:nth-child(4)`, property: "transform", value: "scale(1, 1)" };
  const above = { path: `${layer} > div.cm-layer.cm-layer-above:nth-child(3)`, property: "transform", value: " scale(1) " };

  it("non chiama residuo la scala neutra che CodeMirror lascia sui suoi strati", () => {
    expect(residue([selection, above], [])).toEqual([]);
  });

  it("chiama residuo una scala non neutra sugli strati, e la neutra fuori da loro", () => {
    const scaled = { ...selection, value: "scale(0.98, 0.98)" };
    const moved = { ...selection, value: "translate(4px, 0px)" };
    const scroller = { path: layer, property: "transform", value: "scale(1, 1)" };
    const inside = { path: `${selection.path} > div.cm-selectionBackground`, property: "transform", value: "scale(1, 1)" };
    const named = { ...selection, property: "scale", value: "1" };
    expect(residue([scaled, moved, scroller, inside, named], []).map((entry) => entry.value)).toEqual([
      "scale(0.98, 0.98)",
      "translate(4px, 0px)",
      "scale(1, 1)",
      "scale(1, 1)",
      "1",
    ]);
  });
});

describe("la regola 4: l'inversione non riparte da zero", () => {
  const flying = { key: "pannello", left: 100, top: 50, width: 200, height: 80, opacity: 0.5 };

  it("accetta lo stesso riquadro, a meno dell'arrotondamento", () => {
    expect(jumps([flying], [{ ...flying, left: 100.6, opacity: 0.51 }])).toEqual([]);
  });

  it("accetta l'immagine che ne ha preso il posto", () => {
    const rest = { ...flying, key: "riposo", left: 400, opacity: 1 };
    const ghost = { ...flying, key: "immagine" };
    expect(jumps([flying], [rest, ghost])).toEqual([]);
  });

  it("chiama salto una corsa ripartita dalla posa di partenza", () => {
    const restarted = { ...flying, left: 112, opacity: 0 };
    expect(jumps([flying], [restarted])).toEqual([
      {
        key: "pannello",
        px: 12,
        opacity: 0.5,
        nearest: "pannello",
        was: { left: 100, top: 50, width: 200, height: 80, opacity: 0.5 },
        is: { left: 112, top: 50, width: 200, height: 80, opacity: 0 },
      },
    ]);
  });

  it("chiama salto ciò che sparisce senza lasciare un'immagine", () => {
    expect(jumps([flying], [])).toEqual([
      { key: "pannello", px: null, opacity: null, nearest: null, was: { left: 100, top: 50, width: 200, height: 80, opacity: 0.5 }, is: null },
    ]);
  });
});

describe("la metà corsa", () => {
  const frame = 1000 / 60;

  it("è la metà della corsa più breve, così tutte sono ancora in viaggio", () => {
    const half = midpoint([220, 600]);
    expect(half).toBeLessThan(220);
    expect(half / frame).toBeCloseTo(Math.round(110 / frame), 9);
  });

  it("senza corse vale il ripiego, e non scende mai sotto un fotogramma", () => {
    expect(midpoint([], 50)).toBeCloseTo(3 * frame, 9);
    expect(midpoint([4])).toBeCloseTo(frame, 9);
  });
});

describe("gli scatti delle regole 1 e 4", () => {
  // Col raster parziale lo stesso stato, raggiunto per due strade, dava ogni
  // tanto un pixel diverso di due livelli (le Preferenze, regola 4): il
  // confronto al pixel regge solo se ogni tessera toccata si rifà intera.
  it("vengono da un Chromium che rasterizza intera ogni tessera toccata", () => {
    expect(BROWSER_ARGS).toContain("--disable-partial-raster");
  });
});

describe("la regola 5: le uscite sono brevi", () => {
  it("tiene il limite del piano, e conta anche il ritardo", () => {
    expect(EXIT_LIMIT_MS).toBe(140);
    const runs = [
      { target: "#a", duration: 140, delay: 0 },
      { target: "#b", duration: 100, delay: 60 },
      { target: "#c", pseudo: "::after", duration: 220, delay: 0 },
    ];
    expect(longExits(runs)).toEqual([
      { target: "#b", length: 160 },
      { target: "#c::after", length: 220 },
    ]);
  });

  it("vale per qualche coreografia: un elenco di uscite vuoto non prova niente", () => {
    expect(choreographies.filter((c) => c.exit).length).toBeGreaterThanOrEqual(3);
    for (const c of choreographies.filter((c) => c.exit)) {
      expect(typeof c.undo, `${c.id} esce senza un gesto che disfa`).toBe("function");
    }
  });
});

describe("il riposo fra le corse", () => {
  it("non è a riposo finché un elemento porta data-pending, anche senza animazioni vive", () => {
    expect(atRest({ active: 0, live: [], pending: true }, true)).toBe(false);
    expect(atRest({ active: 1, live: [], pending: false }, true)).toBe(false);
    expect(atRest({ active: 0, live: [{ kind: "waapi" }], pending: false }, true)).toBe(false);
    expect(atRest({ active: 0, live: [], pending: false }, false)).toBe(false);
    expect(atRest({ active: 0, live: [], pending: false }, true)).toBe(true);
  });
});
