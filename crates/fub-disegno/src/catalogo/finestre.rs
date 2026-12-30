//! Le finestre scritte da Fub per i comandi del Disegno completo: i campi, i
//! valori di partenza e i limiti che lo schema del motore dice solo a parole.

/// Una finestra che Fub scrive da sé, perché lo schema del motore descrive i
/// parametri a parole (i predefiniti e i limiti fra parentesi, opzioni che
/// la finestra non chiede): i campi nel dialetto di [`fub_motori::Modulo`],
/// i valori di partenza e i limiti, presi dal codice del comando del motore.
pub struct FinestraScritta {
    /// L'id del comando.
    pub id: &'static str,
    /// I campi che la finestra chiede, nell'ordine in cui li mostra.
    pub schema: &'static str,
    /// Il valore di partenza di ogni campo, come il motore lo prende senza.
    pub predefiniti: &'static [(&'static str, &'static str)],
    /// Il minimo e il massimo di un numero, che il motore fa rispettare.
    pub limiti: &'static [(&'static str, Option<f64>, Option<f64>)],
}

/// Le finestre dei tracciati (T12, giro 3), delle trasformazioni (T13,
/// giro 3) e di Modifica colori (T14, giro 1). Tracciati: Semplifica, Leviga, Sposta
/// tracciato, Espandi e Dividi in trattini. Semplifica chiede il cursore
/// (`level`), non la tolleranza in punti: 50 è la tolleranza di serie, 1 pt.
/// Espandi non chiede come espandere le sfumature (`gradient`, `steps`): vale
/// quello del motore, strisce piene.
pub const FINESTRE_SCRITTE: &[FinestraScritta] = &[
    // Inserisci… (menu File): la finestra è la scelta di un'immagine del vault, che apre il
    // client (`vault-images.ts`); il motore, che il vault non lo vede, il comando lo rifiuta.
    // Nessun campo da chiedere.
    FinestraScritta {
        id: "file.place",
        schema: "{}",
        predefiniti: &[],
        limiti: &[],
    },
    // Inserisci carattere (menu Testo, K6 T16): il carattere speciale da aggiungere in fondo ai
    // testi scelti, fra quelli di `special_char` del motore. Il motore prende anche un testo
    // libero (`text`, la finestra Glifi) e gli id: la finestra non li chiede, la selezione basta.
    FinestraScritta {
        id: "type.insert",
        schema: "{char: bullet|copyright|ellipsis|paragraph|registered|section|trademark|emDash|enDash|discretionaryHyphen|nonBreakingHyphen|doubleLeftQuote|doubleRightQuote|singleLeftQuote|singleRightQuote|emSpace|enSpace|hairSpace|sixthSpace|thinSpace|nonBreakingSpace|figureSpace|punctuationSpace|thirdSpace|quarterSpace|tab|forcedLineBreak|paragraphReturn}",
        predefiniti: &[("char", "bullet")],
        limiti: &[],
    },
    // Ridisponi tutte le tavole (Oggetto › Tavole da disegno): la griglia, il
    // verso, le colonne (le righe per colonna), la distanza e se il disegno
    // va con le sue tavole. `patterns` resta alle preferenze del motore.
    FinestraScritta {
        id: "artboard.rearrange",
        schema: "{layout: gridByRow|gridByColumn|row|column, order: leftToRight|rightToLeft, columns, spacing, moveArtwork}",
        predefiniti: &[
            ("layout", "gridByRow"),
            ("order", "leftToRight"),
            ("columns", "2"),
            ("spacing", "20"),
            ("moveArtwork", "true"),
        ],
        limiti: &[
            ("columns", Some(1.0), Some(1000.0)),
            ("spacing", Some(-100_000.0), Some(100_000.0)),
        ],
    },
    // Le finestre di Disponi (K6 T13): la misura di ciascun oggetto scelto, e
    // l'opacità casuale fra un minimo e un massimo (il seme dà la stessa scelta).
    FinestraScritta {
        id: "addon.arrange.size",
        schema: "{width, height, proportional}",
        predefiniti: &[
            ("width", "100"),
            ("height", "50"),
            ("proportional", "false"),
        ],
        limiti: &[
            ("width", Some(0.001), Some(1_000_000.0)),
            ("height", Some(0.001), Some(1_000_000.0)),
        ],
    },
    FinestraScritta {
        id: "addon.arrange.randomizeOpacity",
        schema: "{min, max, seed}",
        predefiniti: &[("min", "30"), ("max", "100"), ("seed", "0")],
        limiti: &[
            ("min", Some(0.0), Some(100.0)),
            ("max", Some(0.0), Some(100.0)),
        ],
    },
    FinestraScritta {
        id: "object.path.simplify",
        schema: "{level, cornerAngle, straightLines}",
        predefiniti: &[
            ("level", "50"),
            ("cornerAngle", "30"),
            ("straightLines", "false"),
        ],
        limiti: &[
            ("level", Some(0.0), Some(100.0)),
            ("cornerAngle", Some(0.0), Some(180.0)),
        ],
    },
    FinestraScritta {
        id: "object.path.smooth",
        schema: "{level}",
        predefiniti: &[("level", "50")],
        limiti: &[("level", Some(0.0), Some(100.0))],
    },
    FinestraScritta {
        id: "object.path.offsetPath",
        schema: "{offset, joins: miter|round|bevel, miterLimit}",
        predefiniti: &[("offset", "10"), ("joins", "miter"), ("miterLimit", "4")],
        limiti: &[
            ("offset", Some(-100_000.0), Some(100_000.0)),
            ("miterLimit", Some(1.0), Some(500.0)),
        ],
    },
    FinestraScritta {
        id: "object.expand",
        schema: "{object, fill, stroke}",
        predefiniti: &[("object", "true"), ("fill", "true"), ("stroke", "true")],
        limiti: &[],
    },
    // Opzioni spazi vuoti della Pittura dinamica, come in VectorCraft: rileva gli spazi, quanto
    // grandi (piccoli 3 pt, medi 6, grandi 12, o i punti scritti fino a 72), il colore che li
    // mostra e «Chiudi gli spazi con tracciati». `custom` lo traduce la famiglia `trame` nei
    // punti; i valori di partenza veri sono quelli del gruppo scelto, che il client legge.
    FinestraScritta {
        id: "livePaint.gapOptions",
        schema: "{detect, size: small|medium|large|custom, points, color, closeGaps}",
        predefiniti: &[
            ("detect", "false"),
            ("size", "small"),
            ("points", "3"),
            ("color", "#ff4f4f"),
            ("closeGaps", "false"),
        ],
        limiti: &[("points", Some(0.01), Some(72.0))],
    },
    // Opzioni fusione, come in VectorCraft: la spaziatura (colore uniforme, passi o
    // distanza), i passi da 1 a 1000 (5 di serie) e la distanza in punti (10 di serie),
    // l'orientamento (sulla pagina o sul tracciato); l'andamento, la rampa (0..100) e lo
    // spostamento del colore (-100..100) della fusione scelta. Senza una fusione scelta
    // valgono per le fusioni nuove, e il ponte lascia l'andamento e il colore.
    FinestraScritta {
        id: "object.blend.options",
        schema: "{spacing: smooth|steps|distance, steps, distance, orientation: page|path, easingType: easeIn|easeOut|easeInOut|easeOutIn, ramp, colorShift}",
        predefiniti: &[
            ("spacing", "smooth"),
            ("steps", "5"),
            ("distance", "10"),
            ("orientation", "page"),
            ("easingType", "easeIn"),
            ("ramp", "0"),
            ("colorShift", "0"),
        ],
        limiti: &[
            ("steps", Some(1.0), Some(1000.0)),
            ("distance", Some(0.01), Some(10000.0)),
            ("ramp", Some(0.0), Some(100.0)),
            ("colorShift", Some(-100.0), Some(100.0)),
        ],
    },
    // Crea trama sfumatura, come in VectorCraft: righe e colonne da 1 a 50 (4 di serie),
    // l'aspetto (piatto, chiaro al centro o al bordo) e quanto è chiara la luce, da 0 a 100.
    // `at`, `tolerance` e `ids` restano allo strumento Trama e al motore.
    FinestraScritta {
        id: "object.mesh.create",
        schema: "{rows, cols, appearance: flat|center|edge, highlight}",
        predefiniti: &[
            ("rows", "4"),
            ("cols", "4"),
            ("appearance", "flat"),
            ("highlight", "100"),
        ],
        limiti: &[
            ("rows", Some(1.0), Some(50.0)),
            ("cols", Some(1.0), Some(50.0)),
            ("highlight", Some(0.0), Some(100.0)),
        ],
    },
    // Pulisci (K6 T12): i tre interruttori del motore, tutti veri di serie. Il comando vale su
    // tutto il disegno, non sulla selezione: il motore non legge la selezione (`clean_up`).
    FinestraScritta {
        id: "object.path.cleanUp",
        schema: "{strayPoints, unpaintedObjects, emptyTextPaths}",
        predefiniti: &[
            ("strayPoints", "true"),
            ("unpaintedObjects", "true"),
            ("emptyTextPaths", "true"),
        ],
        limiti: &[],
    },
    // Imposta angoli (K6 T12, giro angoli) chiede il raggio, da 0 a 1000000 punti: il motore lo
    // disegna non più grande di quanto entra nei due segmenti vicini. Rimuovi angoli non chiede niente.
    FinestraScritta {
        id: "addon.pathtools.cornerSet",
        schema: "{radius}",
        predefiniti: &[("radius", "10")],
        limiti: &[("radius", Some(0.0), Some(1000000.0))],
    },
    // Aggiungi punti ai segmenti (K6 T12): quanti punti per segmento, da 1 a 100 (il motore lo
    // dice con `count`). Una distanza il motore non la conosce: la finestra non la chiede.
    FinestraScritta {
        id: "addon.pathtools.addPoints",
        schema: "{count}",
        predefiniti: &[("count", "1")],
        limiti: &[("count", Some(1.0), Some(100.0))],
    },
    FinestraScritta {
        id: "addon.pathtools.divideDashes",
        schema: "{dash, gap, fit, removeGaps}",
        predefiniti: &[
            ("dash", "10"),
            ("gap", "0"),
            ("fit", "false"),
            ("removeGaps", "true"),
        ],
        limiti: &[
            ("dash", Some(0.01), Some(1_000_000.0)),
            ("gap", Some(0.0), Some(1_000_000.0)),
        ],
    },
    // Le trasformazioni (T13, giro 3): lo schema del motore porta anche
    // `ids`, `objects`, `patterns`…, che la finestra non chiede e lascia al
    // comando (la selezione, le impostazioni). La scala sta fra 0,01 % e
    // 10000 %.
    FinestraScritta {
        id: "object.move",
        schema: "{dx, dy}",
        predefiniti: &[("dx", "0"), ("dy", "0")],
        limiti: &[],
    },
    FinestraScritta {
        id: "object.rotate",
        schema: "{angle}",
        predefiniti: &[("angle", "0")],
        limiti: &[],
    },
    FinestraScritta {
        id: "object.scale",
        schema: "{sx}",
        predefiniti: &[("sx", "100")],
        limiti: &[("sx", Some(0.01), Some(10_000.0))],
    },
    FinestraScritta {
        id: "object.reflect",
        schema: "{axis: \"vertical\"|\"horizontal\"}",
        predefiniti: &[("axis", "vertical")],
        limiti: &[],
    },
    FinestraScritta {
        id: "object.shear",
        schema: "{angle, axis?: \"horizontal\"|\"vertical\"}",
        predefiniti: &[("angle", "0"), ("axis", "horizontal")],
        limiti: &[],
    },
    // Trasforma singolarmente (T13, giro 7): ogni oggetto scelto si scala, si sposta e
    // gira attorno al suo centro (`reference` 4, quello del motore senza). La scala sta
    // fra 0,01 % e 10000 %, come Scala; lo zero lo rifiuta il motore.
    FinestraScritta {
        id: "object.transformEach",
        schema: "{scaleH, scaleV, moveH, moveV, rotate}",
        predefiniti: &[
            ("scaleH", "100"),
            ("scaleV", "100"),
            ("moveH", "0"),
            ("moveV", "0"),
            ("rotate", "0"),
        ],
        limiti: &[
            ("scaleH", Some(0.01), Some(10_000.0)),
            ("scaleV", Some(0.01), Some(10_000.0)),
        ],
    },
    // Modifica colori (T14, giro 1): Satura, Regola bilanciamento colore e
    // Sovrastampa nero. Satura chiede solo l'intensità, da -100 %
    // a 100 % (il motore porta un numero fuori al suo estremo). Regola
    // bilanciamento colore chiede i tre canali RGB, da -100 % a 100 % in più
    // per canale, e se cambiare riempimenti e tratti: il metodo è quello dei
    // canali dati (`rgb`), e ogni colore tiene il suo modello (`convert`
    // falso), come nel motore senza.
    FinestraScritta {
        id: "edit.colors.saturate",
        schema: "{intensity}",
        predefiniti: &[("intensity", "0")],
        limiti: &[("intensity", Some(-100.0), Some(100.0))],
    },
    FinestraScritta {
        id: "edit.colors.adjustBalance",
        schema: "{r, g, b, fill, stroke}",
        predefiniti: &[
            ("r", "0"),
            ("g", "0"),
            ("b", "0"),
            ("fill", "true"),
            ("stroke", "true"),
        ],
        limiti: &[
            ("r", Some(-100.0), Some(100.0)),
            ("g", Some(-100.0), Some(100.0)),
            ("b", Some(-100.0), Some(100.0)),
        ],
    },
    // Sovrastampa nero chiede se aggiungere o togliere, da quanto nero, su che
    // cosa e quali neri: non gli oggetti (`ids`), che sono quelli scelti.
    FinestraScritta {
        id: "edit.colors.overprintBlack",
        schema: "{remove, percentage, fill, stroke, includeCmyBlacks, includeSpotBlacks}",
        predefiniti: &[
            ("remove", "false"),
            ("percentage", "100"),
            ("fill", "true"),
            ("stroke", "true"),
            ("includeCmyBlacks", "false"),
            ("includeSpotBlacks", "false"),
        ],
        limiti: &[("percentage", Some(0.0), Some(100.0))],
    },
    // Nuovo livello… e Opzioni livello… (T15, giro 3) chiedono solo ciò che il
    // formato della scena scrive: il nome, l'occhio e il lucchetto. Il colore,
    // il modello, la stampa, l'anteprima e le immagini attenuate non hanno un
    // attributo nel file, e il comando li rifiuta. Il nome di serie di un
    // livello nuovo lo dà Fub (il primo «Livello N» libero); i livelli che le
    // opzioni cambiano (`ids`) li dà il pannello, non la finestra.
    FinestraScritta {
        id: "layer.new",
        schema: "{name?, visible, locked}",
        predefiniti: &[("visible", "true"), ("locked", "false")],
        limiti: &[],
    },
    FinestraScritta {
        id: "layer.setProps",
        schema: "{name?, visible?, locked?}",
        predefiniti: &[],
        limiti: &[],
    },
    // Metodo forma (T13) dal menu chiede il metodo: i membri delle forme
    // composte scelte lo prendono tutti. I pulsanti della sezione «Elaborazione
    // tracciati» lo mandano senza finestra, col metodo del pulsante.
    // Media e Media e unisci (T12): l'asse, e il punto che l'unione lascia.
    // Il motore media su entrambi gli assi senza `axis`; `to` lo vuole.
    FinestraScritta {
        id: "path.average",
        schema: "{axis: \"both\"|\"horizontal\"|\"vertical\"}",
        predefiniti: &[("axis", "both")],
        limiti: &[],
    },
    FinestraScritta {
        id: "path.averageJoin",
        schema: "{to: \"corner\"|\"smooth\"}",
        predefiniti: &[("to", "corner")],
        limiti: &[],
    },
    FinestraScritta {
        id: "addon.color.select",
        schema: "{kind: spotColors|colorEffects|rgbImages|cmykImages|grayImages}",
        predefiniti: &[("kind", "spotColors")],
        limiti: &[],
    },
    // Predefinito illuminazione 3D: dal menu si sceglie solo il preset; il
    // posto dell'effetto 3D nella pila (`index`, `item`) lo trova il client
    // fra gli effetti degli oggetti scelti.
    FinestraScritta {
        id: "effect.lightingPreset",
        schema: "{preset: standard|diffuse|topLeft|right}",
        predefiniti: &[("preset", "standard")],
        limiti: &[],
    },
    FinestraScritta {
        id: "object.compoundShape.setMode",
        schema: "{mode: add|subtract|intersect|exclude}",
        predefiniti: &[("mode", "add")],
        limiti: &[],
    },
    // Trova e sostituisci (T16): in tutti i testi del disegno. La finestra non
    // chiede gli oggetti (`ids`), che la persona non vede per nome.
    // Dividi in griglia (K6 T12): righe e colonne intere da 1 a 500, la spaziatura in punti. Le guide
    // (`addGuides` del motore) non si chiedono: il formato non le scrive più.
    FinestraScritta {
        id: "object.path.splitIntoGrid",
        schema: "{rows, columns, gutter}",
        predefiniti: &[("rows", "2"), ("columns", "2"), ("gutter", "12")],
        limiti: &[
            ("rows", Some(1.0), Some(500.0)),
            ("columns", Some(1.0), Some(500.0)),
            ("gutter", Some(0.0), Some(1_000_000.0)),
        ],
    },
    FinestraScritta {
        id: "edit.findReplace",
        schema: "{find, replace, matchCase, wholeWord}",
        predefiniti: &[
            ("replace", ""),
            ("matchCase", "false"),
            ("wholeWord", "false"),
        ],
        limiti: &[],
    },
    // Trova successivo (menu Modifica): le parole da cercare. La finestra le ricorda, così la
    // volta dopo basta Invio.
    FinestraScritta {
        id: "edit.findNext",
        schema: "{find, matchCase, wholeWord}",
        predefiniti: &[("matchCase", "false"), ("wholeWord", "false")],
        limiti: &[],
    },
    // Il clic di uno strumento Grafico (VectorCraft, la finestra `graph`): larghezza e altezza del
    // grafico che parte dal punto del clic. Il tipo e il punto vengono dallo strumento.
    FinestraScritta {
        id: "graph.create",
        schema: "{width, height}",
        predefiniti: &[("width", "200"), ("height", "150")],
        limiti: &[
            ("width", Some(1.0), Some(1_000_000.0)),
            ("height", Some(1.0), Some(1_000_000.0)),
        ],
    },
    // Dati del grafico: il client apre al suo posto la tabella dei dati (`grafico-dati-finestra.ts`),
    // che manda il testo CSV e i due scambi. Lo schema del motore, con le righe e le serie annidate,
    // non è una finestra.
    FinestraScritta {
        id: "graph.setData",
        schema: "{csv?: text, transpose?: bool, switchXY?: bool}",
        predefiniti: &[],
        limiti: &[],
    },
    // Tipo di grafico: il tipo e le opzioni del grafico scelto, che la finestra legge prima di
    // aprirsi (`graph.setType` senza valori). I minimi e i massimi degli assi, la scala a parte del
    // secondo asse e le opzioni della torta restano al motore: un numero vuoto non si manda.
    FinestraScritta {
        id: "graph.setType",
        schema: "{type: column|stackedColumn|bar|stackedBar|line|area|scatter|pie|radar, valueAxis: left|right|both, columnWidth: number, clusterWidth: number, legend: bool, legendAcrossTop: bool, dropShadow: bool, firstRowInFront: bool, firstColumnInFront: bool, markPoints: bool, connectPoints: bool, edgeToEdge: bool, filledLines: bool, ticks: number, tickLength: none|short|full, tickMarks: number, categoryTickLength: none|short|full, categoryTickMarks: number, ticksBetweenLabels: bool, prefix?: text, suffix?: text}",
        predefiniti: &[
            ("type", "column"),
            ("valueAxis", "left"),
            ("columnWidth", "90"),
            ("clusterWidth", "80"),
            ("legend", "true"),
            ("legendAcrossTop", "false"),
            ("dropShadow", "false"),
            ("firstRowInFront", "false"),
            ("firstColumnInFront", "false"),
            ("markPoints", "true"),
            ("connectPoints", "true"),
            ("edgeToEdge", "false"),
            ("filledLines", "false"),
            ("ticks", "0"),
            ("tickLength", "short"),
            ("tickMarks", "1"),
            ("categoryTickLength", "none"),
            ("categoryTickMarks", "1"),
            ("ticksBetweenLabels", "false"),
        ],
        limiti: &[
            ("columnWidth", Some(1.0), Some(1000.0)),
            ("clusterWidth", Some(1.0), Some(1000.0)),
            ("ticks", Some(0.0), Some(100.0)),
            ("tickMarks", Some(1.0), Some(20.0)),
            ("categoryTickMarks", Some(1.0), Some(20.0)),
        ],
    },
];

/// La finestra scritta da Fub per il comando `id`, se ne ha una.
pub fn finestra_scritta(id: &str) -> Option<&'static FinestraScritta> {
    FINESTRE_SCRITTE.iter().find(|f| f.id == id)
}
