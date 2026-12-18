// La nota delle scene della Live (`?live=<caso>`): i casi del piano «Live e
// Blocchi», ognuno con il suo testo e il punto del cursore.
//
// La nota sta in `Guida/Live.md` e la ha soltanto la scena che la chiede: le
// altre scene vedono l'albero delle loro baseline. Il cursore non è nel testo
// — un segnaposto nel file sarebbe un byte in più nella resa — ma accanto, come
// offset: la scena lo legge da `__fubLiveBench` e lo mette con una transazione.
//
// I casi `battuta-<n>` sono le note sintetiche del banco d'interazione
// (`interaction.mjs --only=battuta`): `n` sezioni con un po' di tutto, da 18
// righe l'una. Cinquanta sezioni fanno 901 righe, quattrocento 7.201.

import RICH_BENCH from "../src/__fixtures__/rich-bench.json";
import EXPORT_PAGES from "../src/__fixtures__/export-pages-print.json";

/// Dove sta la nota nel vault del banco.
export const LIVE_DOC = "Guida/Live.md";

/// Un caso: il testo della nota e dove sta il cursore (`null`: la nota si
/// guarda senza fuoco, dall'alto).
/// `head`, se c'è, fa del cursore una selezione da `cursor` a `head`.
/// `files`, se c'è, mette nel vault altre note che il caso riporta (la
/// trasclusione viva).
/// `print`, se c'è, è la resa per la stampa che il kernel darebbe alla nota
/// (una fixture del provider): senza, la stampa usa la resa finta.
export type LiveCase = Readonly<{ text: string; cursor: number | null; head?: number; files?: Readonly<Record<string, string>>; print?: string }>;

/// La trasclusione viva (T29): la nota riporta le «Decisioni» della riunione,
/// che stanno in un'altra nota del vault e si scrivono da qui.
export const TRANSCLUSION_ORIGIN = "Riunioni/2026-11-04.md";
const TRANSCLUSION_NOTE = [
  "# Mostra di primavera",
  "",
  "Le decisioni della riunione del 4 novembre, riportate qui come stanno:",
  "",
  "![[Riunioni/2026-11-04#Decisioni]]",
  "",
  "Il resto del lavoro si divide la settimana prossima.",
].join("\n");
const TRANSCLUSION_MEETING = [
  "# Riunione del 4 novembre",
  "",
  "## Presenti",
  "",
  "Anna, Luca, Sara.",
  "",
  "## Decisioni",
  "",
  "- Le didascalie le scrive Anna, entro il 20 novembre.",
  "- I prestiti passano tutti da Luca.",
  "",
  "## Prossima riunione",
  "",
  "Il 18 novembre.",
  "",
].join("\n");

/// Il salto degli incorporati (UX-019): una nota lunga con la trasclusione e
/// una scheda di foglio lontane dall'inizio (`workbook=1`), che la nota
/// disegna solo quando lo scorrimento ci arriva. La sonda scorre fino a
/// ognuna, si ferma e guarda se il testo sotto resta dove sta.
const embedJumpProse = (from: number, n: number): string[] =>
  Array.from({ length: n }, (_, i) => [
    `Paragrafo ${from + i}: una riga di prosa abbastanza lunga da andare a capo nel foglio, come il testo vero di una nota.`,
    "",
  ]).flat();
const EMBED_JUMP_NOTE = [
  "# Nota lunga con incorporati",
  "",
  ...embedJumpProse(1, 24),
  "![[Riunioni/2026-11-04#Decisioni]]",
  "",
  "Sotto la nota riportata: questa riga non deve spostarsi.",
  "",
  ...embedJumpProse(25, 24),
  "![[Conti.xlsx#Conti!A1:C4]]",
  "",
  "Sotto la scheda del foglio: questa riga non deve spostarsi.",
  "",
  ...embedJumpProse(49, 24),
].join("\n");

/// Le miniature dei documenti (T23, `?documenti=wordcraft`): tre documenti del
/// corpus del banco (`fake-ipc-banco-documenti.ts`, che li serve con
/// `?documento=`), uno rotto, ciascuno nella sua scheda.
export const DOCUMENT_THUMBS = ["Lettera di prestito.docx", "Verbale di consegna.odt", "Preventivo allestimento.docx"].map((name) => `Documenti/${name}`);
// Affiancati in tre colonne, perché si vedano tutti e tre nella finestra.
const DOCUMENT_THUMBS_NOTE = [
  "# I documenti della mostra",
  "",
  "La lettera, il verbale e il preventivo che non si apre:",
  "",
  "> [!columns]",
  ...DOCUMENT_THUMBS.flatMap((path, i) => [...(i > 0 ? [">"] : []), "> > [!column]", `> > ![[${path}]]`]),
  "",
  "Da rimandare al prestatore entro venerdì.",
].join("\n");

/// La scheda di documento (T44): il verbale in ODT del banco, con la
/// proiezione vera di `fub-format-rich` (`tests/ts_bench.rs`), incorporato da
/// solo nel paragrafo; e un documento lungo, di cento pagine, che la scheda
/// tronca con «Apri».
export const DOCUMENT_CARD_FILE = "Riunioni/Verbale.odt";
export const DOCUMENT_CARD_LONG = "Riunioni/Relazione annuale.docx";
const DOCUMENT_CARD_NOTE = [
  "# Riunione di ottobre",
  "",
  "Il verbale, così come l'ha scritto Bea:",
  "",
  "![[Verbale.odt]]",
  "",
  "La relazione dell'anno, da rileggere prima dell'assemblea:",
  "",
  "![[Relazione annuale.docx#Bilancio]]",
  "",
  "Da chiedere: chi porta le cartoline.",
].join("\n");

/// Il documento lungo: cento pagine, dieci paragrafi l'una, coi titoli dei
/// capitoli. Una proiezione `fub-rich` come quella del codec, senza i pezzi
/// opachi (un paragrafo nuovo non ne ha).
function longDocument(pages: number): string {
  const blocks: unknown[] = [];
  for (let page = 1; page <= pages; page++) {
    if (page % 10 === 1) {
      blocks.push({ t: "para", role: { kind: "heading", level: 1 }, c: [{ t: "text", x: page === 1 ? "Bilancio" : `Capitolo ${Math.ceil(page / 10)}` }] });
    }
    for (let line = 1; line <= 10; line++) {
      blocks.push({ t: "para", role: { kind: "body" }, c: [{ t: "text", x: `Pagina ${page}, paragrafo ${line}: le entrate e le uscite dell'anno, voce per voce, con le note del tesoriere.` }] });
    }
  }
  return JSON.stringify({ format: "fub-rich", version: 4, blocks });
}

/// Come il kernel rende un documento incorporato (`render_embed`): il modello
/// comune di `fub-format-rich` passato dalla resa del Markdown. Qui dalla
/// proiezione: titoli, paragrafi, elenchi e tabelle, il testo dei pezzi.
export function documentEmbedHtml(projection: string): string {
  type Run = { readonly t: string; readonly x?: string; readonly m?: readonly string[] };
  type Para = { readonly t: "para"; readonly role?: { readonly kind: string; readonly level?: number; readonly ordered?: boolean }; readonly c?: readonly Run[] };
  type Table = { readonly t: "table"; readonly rows: readonly { readonly cells: readonly { readonly blocks: readonly Para[] }[] }[] };
  const esc = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const runs = (para: Para): string => (para.c ?? []).map((run) => {
    const text = esc(run.x ?? "");
    return run.m?.includes("i") ? `<em>${text}</em>` : run.m?.includes("b") ? `<strong>${text}</strong>` : text;
  }).join("");
  const blocks = (JSON.parse(projection) as { blocks: readonly (Para | Table)[] }).blocks;
  const out: string[] = [];
  // L'elenco aperto: le voci consecutive dello stesso tipo ci entrano.
  const open: { list: { readonly tag: string; readonly items: string[] } | null } = { list: null };
  const flush = (): void => {
    const list = open.list;
    if (list) out.push(`<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`);
    open.list = null;
  };
  for (const block of blocks) {
    if (block.t === "table") {
      flush();
      const rows = block.rows.map((row) => `<tr>${row.cells.map((cell) => `<td>${cell.blocks.map(runs).join("<br>")}</td>`).join("")}</tr>`);
      out.push(`<table><tbody>${rows.join("")}</tbody></table>`);
      continue;
    }
    const role = block.role ?? { kind: "body" };
    if (role.kind === "list") {
      const tag = role.ordered ? "ol" : "ul";
      if (open.list?.tag !== tag) flush();
      open.list ??= { tag, items: [] };
      open.list.items.push(runs(block));
      continue;
    }
    flush();
    if (role.kind === "heading") {
      const level = Math.min(6, role.level ?? 1);
      out.push(`<h${level}>${runs(block)}</h${level}>`);
    } else {
      out.push(`<p>${runs(block)}</p>`);
    }
  }
  flush();
  return out.join("\n");
}

/// Le schede vive (T41): il contratto in PDF e la cartella di Excel del banco
/// (`pdf-scena`, `workbook=1`) incorporati da soli nel paragrafo, poi un
/// file che non c'è più e un formato che la nota non sa mostrare.
const LIVE_CARDS_NOTE = [
  "# Affitto di via Roma",
  "",
  "Il contratto, così com'è arrivato dall'agenzia:",
  "",
  "![[contratto-affitto.pdf]]",
  "",
  "I conti della casa, da tenere aggiornati:",
  "",
  "![[Conti.xlsx#Conti!A1:C4]]",
  "",
  "Il budget dell'anno scorso, un intervallo che non c'è più:",
  "",
  "![[Conti.xlsx#Budget!A1:E7]]",
  "",
  "La versione vecchia, spostata chissà dove:",
  "",
  "![[Contratto vecchio.pdf]]",
  "",
  "Le foto dell'appartamento, in un archivio:",
  "",
  "![[foto-appartamento.zip]]",
  "",
  "Da chiedere all'agenzia: chi paga la caldaia.",
].join("\n");

/// Gli estratti (T49), sulla cartella e sul contratto del banco (`pdf-scena`,
/// `workbook=1`): i conti della casa come scheda di foglio, da cui «Estrai»
/// porta sotto le celle scelte; poi un passo del contratto scritto come lo
/// scrive Obsidian, che senza il motore dei PDF è la citazione con la fonte e
/// «Vai alla pagina».
const EXCERPTS_NOTE = [
  "# Affitto di via Roma",
  "",
  "I conti della casa, da tenere aggiornati:",
  "",
  "![[Conti.xlsx#Conti!A1:C4]]",
  "",
  "Dal contratto, la clausola sulla caldaia:",
  "",
  "![[contratto-affitto.pdf#page=1&selection=4,0,4,163]]",
  "",
  "Da chiedere all'agenzia: chi paga la manutenzione.",
].join("\n");

/// I valori di cella nel testo (T53), sulla cartella del banco (`Conti`: 800
/// in B2, 680 in B4, il #DIV/0! di C4, D2 vuota): il paragrafo del
/// prototipo, poi i casi limite — la cella vuota, l'errore di formula, il
/// foglio che non c'è, il file mancante — e una cella da sola chiesta come
/// valore (`|value`).
const CELL_VALUES_NOTE = [
  "# Il budget della casa",
  "",
  "Finora abbiamo speso ![[Conti.xlsx#Conti!B4]] su ![[Conti.xlsx#Conti!B2]] previsti. I preventivi arrivati stanno nella tabella; il budget intero è un pezzo di **Conti.xlsx**.",
  "",
  "La quota della caldaia è ![[Conti.xlsx#Conti!D2]], la media dei mesi dà ![[Conti.xlsx#Conti!C4]] e il budget vecchio diceva ![[Conti.xlsx#Budget!C7]].",
  "",
  "I conti dell'anno scorso dicevano ![[Conti 2024.xlsx#Budget!C7]], ma il file non c'è più.",
  "",
  "![[Conti.xlsx#Conti!B3|value]]",
  "",
  "Da chiedere all'agenzia: chi paga la caldaia.",
].join("\n");

/// I grafici (T54), sulla cartella del banco: il grafico «Vendite» del foglio
/// come scheda (il finto lo disegna col disegno vero di GridCraft,
/// `fake-ipc.ts`), un grafico che il file non ha, e una tabella Markdown col
/// recinto che «Grafico da questa tabella» le ha scritto sotto.
const CHARTS_NOTE = [
  "# Le spese della casa",
  "",
  "Il grafico del foglio, che segue i conti:",
  "",
  "![[Conti.xlsx#Vendite]]",
  "",
  "Un grafico che il foglio non ha più:",
  "",
  "![[Conti.xlsx#Grafico spese]]",
  "",
  "I preventivi, e sotto il grafico scritto dalla tabella:",
  "",
  "| Voce | Importo |",
  "| --- | --- |",
  "| Caldaia | 1.240,50 € |",
  "| Imbianchino | 860 |",
  "| Trasloco | 420 |",
  "",
  "```mermaid",
  "pie title Importo",
  "  %% fub:table-chart",
  "  %% Valori della tabella sopra al 19 nov 2026: il grafico non la segue. Si aggiorna dal menu della tabella, «Rigenera il grafico dalla tabella».",
  '  "Caldaia" : 1240.5',
  '  "Imbianchino" : 860',
  '  "Trasloco" : 420',
  "```",
  "",
  "Da chiedere all'agenzia: chi paga la caldaia.",
].join("\n");

/// La misura e il posto delle schede (T42): il contratto e i conti affiancati
/// in un `[!columns]`, i conti a tutta pagina e bassi (`|900x260`), il
/// contratto come riga (`|row`).
const LIVE_CARDS_SIZE_NOTE = [
  "# Affitto di via Roma",
  "",
  "Il contratto e i conti, uno accanto all'altro:",
  "",
  "> [!columns]",
  "> > [!column]",
  "> > ![[contratto-affitto.pdf]]",
  ">",
  "> > [!column]",
  "> > ![[Conti.xlsx]]",
  "",
  "I conti a tutta pagina, bassi:",
  "",
  "![[Conti.xlsx|900x260]]",
  "",
  "Il contratto, solo come riga:",
  "",
  "![[contratto-affitto.pdf|row]]",
  "",
  "Da chiedere all'agenzia: chi paga la caldaia.",
].join("\n");

/// Il blocco sincronizzato (T30): la nota riporta un blocco della riunione
/// col suo id, che si scrive dove sta, e uno il cui blocco non c'è più.
const SYNCED_NOTE = [
  "# Mostra di primavera",
  "",
  "Chi fa che cosa, come deciso alla riunione:",
  "",
  "![[Riunioni/2026-11-04#^didascalie]]",
  "",
  "Il resto del lavoro si divide la settimana prossima.",
  "",
  "![[Riunioni/2026-11-04#^sparito]]",
].join("\n");
const SYNCED_MEETING = [
  "# Riunione del 4 novembre",
  "",
  "Le didascalie le scrive Anna, entro il 20 novembre; i prestiti passano tutti da Luca. ^didascalie",
  "",
  "Il 18 novembre la prossima.",
  "",
].join("\n");

const FENCE = "```";

/// La nota con tutti i costrutti che la Live rende: è la nota delle foto 01–07,
/// 12–15.
const NOTE = [
  "# Viaggio a Lisbona",
  "",
  "Il **treno** parte alle *otto*, il ~~bus~~ no. Energia: E = mc^2^, acqua: H~2~O, ==da ricordare==, `codice`, [sito](https://example.com/guide/lisbona?lingua=it) e [[Itinerario]] #viaggio.",
  "",
  "## Cose da fare",
  "",
  "- [ ] Prenotare l'albergo",
  "- [x] Comprare i biglietti",
  "- Valigia",
  "  - Spazzolino",
  "1. Primo giorno",
  "2. Secondo giorno",
  "",
  "> Una città che si guarda dall'alto.",
  "",
  "> [!tip] Consiglio",
  "> Il tram 28 al mattino presto.",
  "",
  `${FENCE}js`,
  "const giorni = 3;",
  "console.log(giorni);",
  FENCE,
  "",
  "| Giorno | Posto |",
  "| --- | --- |",
  "| 1 | Alfama |",
  "| 2 | Belém |",
  "",
  "Formula $E = mc^2$ e nota[^1]. Premi <kbd>Ctrl</kbd>+<kbd>S</kbd>, <u>sottolineato</u>, <mark>evidenziato HTML</mark>.",
  "",
  "---",
  "",
  "[^1]: Una nota a piè di pagina.",
].join("\n");

/// Il segnaposto del cursore nei testi qui sotto: non arriva mai nel file.
const CARET = "§";

/// Un testo con il segnaposto diventa testo e offset.
function at(text: string): LiveCase {
  const cursor = text.indexOf(CARET);
  if (cursor === -1 || text.indexOf(CARET, cursor + 1) !== -1) {
    throw new RangeError("un caso della Live ha un segnaposto del cursore, uno solo");
  }
  return { text: text.slice(0, cursor) + text.slice(cursor + 1), cursor };
}

/// Il cursore nella nota, `offset` caratteri dopo l'inizio di `needle`.
/// La nota `before + chosen + after` con `chosen` selezionato.
function selected(before: string, chosen: string, after: string): LiveCase {
  return { text: before + chosen + after, cursor: before.length, head: before.length + chosen.length };
}

function inNote(needle: string, offset: number, note = NOTE): LiveCase {
  const i = note.indexOf(needle);
  if (i === -1) throw new RangeError(`«${needle}» non è nella nota della Live`);
  return { text: note, cursor: i + offset };
}

const LONG =
  "Una voce d'elenco molto lunga che va a capo più volte nella misura stretta del foglio, per vedere dove ricomincia la seconda riga del testo e se resta allineata.";

/// Una sezione della nota sintetica della battuta: diciotto righe.
function section(i: number): string {
  return [
    `## Sezione ${i}`,
    "",
    `Testo **forte** e *corsivo* con [[Nota ${i}]], #tag${i} e \`codice\`, x^2^ e ==evidenza==.`,
    "",
    `- [ ] compito ${i}`,
    `- voce ${i}`,
    "",
    `${FENCE}js`,
    `const v${i} = ${i};`,
    FENCE,
    "",
    `> [!note] Callout ${i}`,
    "> corpo",
    "",
    "| a | b |",
    "| --- | --- |",
    `| ${i} | ${i + 1} |`,
    "",
  ].join("\n");
}

/// La nota sintetica di `sections` sezioni, con il cursore sul primo «Testo
/// **forte**» dopo la metà: è il punto in cui si scrive.
export function typingNote(sections: number): LiveCase {
  const text = `${Array.from({ length: sections }, (_, i) => section(i)).join("\n")}\nFine.`;
  return { text, cursor: text.indexOf("Testo **forte**", Math.floor(text.length / 2)) };
}

/// La scheda di un file Craft nella nota (T56): il logo dello studio di
/// VectorCraft del banco (`craft-scheda=<caso>`, `craft-fixture.ts`), da solo
/// nel paragrafo.
const CRAFT_CARD_NOTE = [
  "# Il marchio nuovo",
  "",
  "Il logo dello studio, come l'ha disegnato Teo:",
  "",
  "![[logo-studio.vectorcraft]]",
  "",
  "Da chiedere: la versione in bianco e nero.",
].join("\n");

/// Le specie della nota della battuta con le schede, in giro: il foglio e il
/// contratto del banco (`workbook=1`, `pdf-scena`), il verbale in ODT, la
/// pianta di Fub in SVG e il percorso della visita (una zona lavagna).
const TYPING_CARD_EMBEDS = [
  "Conti.xlsx#Conti!A1:C4",
  "contratto-affitto.pdf",
  "Verbale.odt",
  "Pianta del soggiorno.svg",
  "Percorso della visita.canvas",
];

/// Il file della nota della battuta che non c'è (T56): una scheda «File
/// mancante» in mezzo alle altre.
export const TYPING_CARD_MISSING = "Contratto vecchio.pdf";

/// La nota della battuta con le schede (T43, T56, A-5): `sections` sezioni
/// come in `typingNote` e, a metà, `cards` schede in righe di quattro colonne
/// (`[!columns]`, alte 120 px), le specie in giro; con `missing` la seconda
/// scheda della seconda riga nomina un file che non c'è. Il cursore è nella
/// sezione subito dopo le schede: le schede stanno tutte nella vista di
/// CodeMirror, montate e vive (al più `MAX_LIVE_CARDS`), mentre si scrive.
export function typingCardsNote(sections: number, cards: number, missing = false): LiveCase {
  const row = (from: number): string => {
    const columns: string[] = [];
    for (let i = from; i < Math.min(cards, from + 4); i += 1) {
      const target = missing && i === 5 ? TYPING_CARD_MISSING : TYPING_CARD_EMBEDS[i % TYPING_CARD_EMBEDS.length];
      columns.push(`> > [!column]\n> > ![[${target}|160x120]]`);
    }
    return `> [!columns]\n${columns.join("\n>\n")}\n`;
  };
  const rows = Array.from({ length: Math.ceil(cards / 4) }, (_, r) => row(r * 4));
  const middle = Math.floor(sections / 2);
  const parts = Array.from({ length: sections }, (_, i) => (i === middle ? `${rows.join("\n")}\n${section(i)}` : section(i)));
  const text = `${parts.join("\n")}\nFine.`;
  return {
    text,
    cursor: text.indexOf(`Testo **forte** e *corsivo* con [[Nota ${middle}]]`),
    files: {
      [DOCUMENT_CARD_FILE]: RICH_BENCH.odt,
      [DRAWING_CARD_FILE]: DRAWING_CARD_SVG,
      [CANVAS_CARD_FILE]: CANVAS_CARD_BOARD,
    },
  };
}

/// La battuta coi valori di cella nel testo (T53, A-5): `sections` sezioni e
/// `values` valori della cartella del banco in mezzo alle frasi, due per
/// sezione finché ce ne sono. Il cursore a metà, come le altre battute.
export function typingValuesNote(sections: number, values: number): LiveCase {
  const cells = ["Conti!B2", "Conti!B3", "Conti!B4", "Conti!C2"];
  let left = values;
  const parts = Array.from({ length: sections }, (_, i) => {
    const here = Math.min(2, left);
    left -= here;
    if (here === 0) return section(i);
    const one = `![[Conti.xlsx#${cells[(2 * i) % cells.length]}]]`;
    const two = `![[Conti.xlsx#${cells[(2 * i + 1) % cells.length]}]]`;
    return `${section(i)}\nSpesi ${one}${here === 2 ? ` su ${two} previsti` : ""}, per ora.\n`;
  });
  const text = `${parts.join("\n")}\nFine.`;
  return { text, cursor: text.indexOf("Testo **forte**", Math.floor(text.length / 2)) };
}

/// La nota lunga del banco dell'apertura (`interaction.mjs --only=apertura`):
/// `paragraphs` paragrafi di prosa semplice, «Paragrafo N: …», separati da una
/// riga vuota. Quattromila fanno circa 765 KB, come la nota con cui il
/// collaudo sull'app vera ha misurato l'apertura. Nessun cursore: la nota si
/// guarda dall'alto, come dopo un clic nell'albero.
export function longNote(paragraphs: number): LiveCase {
  const body =
    "una riga di prosa senza segni, abbastanza lunga da andare a capo nel foglio come il testo vero di una nota, " +
    "con qualche parola in più perché il paragrafo pesi circa centonovanta byte.";
  const text = Array.from({ length: paragraphs }, (_, i) => `Paragrafo ${i + 1}: ${body}`).join("\n\n");
  return { text: `${text}\n`, cursor: null };
}

/// La nota dei commenti (T22): due discussioni aperte, una con la risposta, e
/// l'archivio dei risolti in fondo, che in Scrittura e in Lettura non si vede.
const COMMENTS = [
  "# La mostra di primavera",
  "",
  "Il {==Museo Rossi==}{>>@Anna Bianchi 2026-11-08 17:40: Il prestito delle tre tele va confermato per iscritto.<<}{>>@Luca Ferri 2026-11-09 09:12: Ho scritto alla direttrice, risponde entro venerdì.<<} presta le tre tele del secondo piano; il trasporto è assicurato dal museo.",
  "",
  "L'allestimento comincia il 3 marzo. Le {==didascalie in due lingue==}{>>@Marta Rinaldi 2026-11-09 11:48: Chi le traduce? Serve un nome entro gennaio.<<} si stampano a febbraio, con il catalogo.",
  "",
  "L'inaugurazione è il 21 marzo alle 18.",
  "",
  "%%fub:risolto 2026-11-10 10:05: il budget del catalogo%%",
  "%%> @Anna Bianchi 2026-11-07 16:20: Restiamo sotto i 4.000 euro?%%",
  "%%> @Luca Ferri 2026-11-08 09:00: Sì, con la carta riciclata.%%",
  "",
].join("\n");

/// Un diagramma di flusso piccolo: un nodo, una scelta e una pillola, come le
/// miniature del menu.
const FLOW = ["flowchart TD", "  A[Prenota il treno] --> B{Posti liberi?}", "  B -->|sì| C([Parti])", "  B -->|no| D[Cambia giorno]"];
const fence = (...lines: string[]) => ["```mermaid", ...lines, "```"].join("\n");

const DIAGRAM_NOTE = [
  "# Il viaggio",
  "",
  "Come si decide la partenza:",
  "",
  fence("---", "title: La partenza", "---", ...FLOW),
  "",
  "Il resto del piano segue.",
].join("\n");

const DIAGRAM_STYLES = ["armonia", "acquerello", "aurora", "blueprint", "inchiostro"]
  .map((style) => `## ${style}\n\n${fence(`%% stile: ${style}`, "flowchart LR", "  A[Prenota] --> B{Posti?}", "  B --> C([Parti])")}`)
  .join("\n\n");

/// Il tracciato (E26, T59): il flusso del prototipo (`DG0`), con un ritorno e
/// le etichette sui collegamenti, giù e poi a destra, in uno stile.
const TRACE_FLOW = [
  "  A[Richiesta di prestito] --> B{Polizza consegnata?}",
  "  B -->|sì| C[Ritiro delle opere]",
  "  B -->|no| D[Sollecito al prestatore]",
  "  D --> B",
  "  C --> E[Allestimento in sala]",
  "  E --> F([Apertura, 20 marzo])",
];
const diagramTrace = (style: string) => [
  `Il flusso in ${style}, giù e poi a destra:`,
  "",
  fence("---", "title: Il percorso di un prestito", "---", `%% stile: ${style}`, "flowchart TD", ...TRACE_FLOW),
  "",
  fence(`%% stile: ${style}`, "flowchart LR", ...TRACE_FLOW),
].join("\n");

/// I casi limite del tracciato: etichette lunghe, un collegamento a tratti e
/// uno senza punta, e un diagramma di sequenza.
const DIAGRAM_TRACE_CASES = [
  "Un'etichetta lunga, un tratteggio, un collegamento senza punta:",
  "",
  fence(
    "flowchart TD",
    "  A[Domanda] -->|una risposta lunga che non sta sul tratto corto| B[Esito]",
    "  A -.->|forse| C[Rinvio]",
    "  B --- D[Archivio]",
    "  C --> D",
  ),
  "",
  fence(
    "sequenceDiagram",
    "  Museo->>Prestatore: Richiesta di prestito",
    "  Prestatore-->>Museo: Polizza",
    "  Museo-)Corriere: Ritiro",
  ),
].join("\n");

const DIAGRAM_CASES = [
  "Un diagramma con un errore mostra il sorgente:",
  "",
  fence("flowchart TD", "  A[Uno] --> --> B"),
  "",
  "Uno stile che non esiste vale come lo stile generale:",
  "",
  fence("%% stile: nebbia", "flowchart LR", "  A[Prenota] --> B{Posti?}", "  B --> C([Parti])"),
  "",
  "Fine.",
].join("\n");

/// Gli stili scritti nel diagramma (#528): Mermaid li mette come attributo sui
/// nodi dell'SVG dove misura. L'etichetta grande deve stare nel suo riquadro.
const DIAGRAM_NODE_STYLES = [
  "Un nodo con riempimento e bordo, e una linea rossa:",
  "",
  fence("flowchart LR", "  A[Prenota] --> B[Parti]", "  style A fill:#f9f,stroke-width:4px", "  linkStyle 0 stroke:#f00"),
  "",
  "Una classe, e un'etichetta grande:",
  "",
  fence("flowchart LR", "  A[Valigia]:::verde --> B[Un testo lungo da misurare]", "  classDef verde fill:#0f0,color:#00f", "  style B font-size:30px"),
  "",
  "Fine.",
].join("\n");

/// I diagrammi e le formule nell'esportazione in PDF (T75): un flusso col
/// titolo, una formula più larga della colonna, un diagramma con un errore
/// (sulla carta il riquadro «non disegnato» col problema) e uno in Aurora.
const EXPORT_DIAGRAMS_NOTE = [
  "# Il viaggio",
  "",
  "Come si decide la partenza:",
  "",
  fence("---", "title: La partenza", "---", ...FLOW),
  "",
  "Il costo del viaggio, tratta per tratta:",
  "",
  "```math",
  String.raw`C_{\text{totale}} = \sum_{i=1}^{n} \left( p_i \cdot d_i + t_i \cdot \frac{h_i}{24} + s_i + \frac{a_i \cdot b_i}{c_i + d_i} + \frac{e_i \cdot f_i}{g_i + h_i} + q_i \right) + \frac{k}{m} + r + \frac{u_1 + u_2 + u_3}{v}`,
  "```",
  "",
  "Il ritorno, ancora da scrivere:",
  "",
  fence("flowchart TD", "  A[Uno] --> --> B"),
  "",
  fence("%% stile: aurora", "flowchart LR", "  A[Prenota] --> B{Posti?}", "  B --> C([Parti])"),
  "",
  "Il resto del piano segue.",
].join("\n");

/// Il clic sulla pagina dell'esportazione (T76): paragrafi, una pagina nuova
/// messa a mano con `<!-- pagina -->` prima del ritorno, un diagramma.
const EXPORT_BLOCKS_NOTE = [
  "# Il viaggio",
  "",
  "Prima tappa: Torino, poi le colline. Il treno parte presto e arriva prima di pranzo, con il tempo di lasciare i bagagli.",
  "",
  "Seconda tappa: il lago. Due giorni di cammino, una notte in rifugio, il ritorno in battello se il tempo tiene.",
  "",
  fence(...FLOW),
  "",
  "<!-- pagina -->",
  "## Il ritorno",
  "",
  "Si torna in treno, la sera, con le foto da scegliere.",
].join("\n");

/// I casi, per nome. Il nome è quello della query (`?live=…`).
/// I tipi di nota del vault delle scene `tipo-*` (E5): uno con le proprietà
/// coi loro tipi e una cartella, uno con un'icona emoji, uno senza icona; due
/// note che li nominano, per i conteggi del cassetto.
const TYPE_FILES: Readonly<Record<string, string>> = {
  "Tipi/Libro.md": "---\nicon: book\nproperties:\n  autore: testo\n  letto: casella\n  generi: elenco\nfeatured: [autore, letto]\nfolder: Biblioteca\n---\n# {{title}}\n\nNote di lettura.\n",
  "Tipi/Progetto.md": "---\nicon: 🌱\nproperties:\n  stato: stato\n  scadenza: data\n  persone: persone\nfeatured: [stato, scadenza, persone]\nfolder: Progetti\n---\n## Obiettivo\n\n## Prossimi passi\n",
  "Tipi/Riunione.md": "---\nproperties:\n  data: data\n  presenti: persone\n---\n## Ordine del giorno\n",
  "Biblioteca/Dune.md": "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Frank Herbert\n---\nIl deserto.\n",
  "Progetti/Mostra di primavera.md": "---\ntipo: \"[[Tipi/Progetto]]\"\nstato: In corso\n---\nLe sale e le opere.\n",
};

/// Il tipo «Viaggio» della nota delle scene `testata-*` (T6): la nota lo
/// nomina, e senza il suo file la testata mostrerebbe l'avviso del tipo che
/// non c'è, che quelle scene non vogliono fotografare. In evidenza `tipo` e
/// tre proprietà del tipo, così «Altre 2» resta com'era.
const TRAVEL_TYPE_FILES: Readonly<Record<string, string>> = {
  "Tipi/Viaggio.md": "---\nicon: 🧳\nproperties:\n  stato: stato\n  partenza: data\n  persone: persone\n  luogo: testo\n  budget: numero\nfeatured: [stato, partenza, persone]\n---\n## Itinerario\n",
};

/// Il tipo «Progetto» della nota delle scene `proprieta-*` (T8): la nota lo
/// nomina, e senza il suo file la testata mostrerebbe l'avviso del tipo che
/// non c'è. È il «Progetto» dei tipi (E5): in evidenza `tipo` e le tre che
/// la nota mette prima, così le righe e «Altre 4» restano com'erano. L'icona
/// del tipo non si vede, la nota ha la sua.
const PROJECT_TYPE_FILES: Readonly<Record<string, string>> = {
  "Tipi/Progetto.md": TYPE_FILES["Tipi/Progetto.md"]!,
};

/// Lo stesso tipo per le scene `opzioni-*` (T9), con in evidenza le tre
/// proprietà che la nota mette prima: Stato, Selezione e Url restano in
/// vista e la fase fuori dalle opzioni resta dietro «Altre».
const OPTIONS_TYPE_FILES: Readonly<Record<string, string>> = {
  "Tipi/Progetto.md": "---\nicon: 🌱\nproperties: [stato, sala, sito, fase]\nfeatured: [stato, sala, sito]\nfolder: Progetti\n---\n## Obiettivo\n",
};

/// La zona lavagna (T47, il passo 18 del prototipo): il percorso della visita,
/// quattro schede legate da fili e un giro di penna, incorporato nella nota
/// fra due paragrafi. Le schede e i fili sono quelli del prototipo (`CV0`,
/// `CVW`); il giro di penna sta dove il prototipo scrive «qui la cassa?».
export const CANVAS_CARD_FILE = "Mostra/Percorso della visita.canvas";
const CANVAS_CARD_NOTE = [
  "# La visita",
  "",
  "Il percorso della visita è una lavagna, e si sistema senza uscire dalla nota.",
  "",
  `![[Percorso della visita.canvas|640x300]]`,
  "",
  "Da chiedere: dove mettere la cassa.",
].join("\n");
const CANVAS_CARD_PEN = "pf1 size=3 thinning=0.5 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=1 capEnd=1 sim=0 pen=ballpoint";
const CANVAS_CARD_BOARD = `${JSON.stringify({
  nodes: [
    { id: "in", type: "text", text: "Ingresso\n\nvia Roma", x: 28, y: 44, width: 132, height: 84 },
    { id: "sg", type: "text", text: "Sala grande\n\n12 opere · Le barche in fondo", x: 232, y: 30, width: 190, height: 84, color: "4" },
    { id: "sp", type: "text", text: "Sala piccola\n\nil video, 6 minuti", x: 250, y: 190, width: 156, height: 84, color: "5" },
    { id: "us", type: "text", text: "Uscita\n\nlibri e cartoline", x: 520, y: 118, width: 150, height: 84 },
  ],
  edges: [
    { id: "e1", fromNode: "in", fromSide: "right", toNode: "sg", toSide: "left" },
    { id: "e2", fromNode: "sg", fromSide: "bottom", toNode: "sp", toSide: "top" },
    { id: "e3", fromNode: "sg", fromSide: "right", toNode: "us", toSide: "left" },
    { id: "e4", fromNode: "sp", fromSide: "right", toNode: "us", toSide: "left" },
  ],
  "fub:ink": {
    v: 1,
    strokes: [{
      id: "s-cassa-1",
      tool: "pen",
      brush: CANVAS_CARD_PEN,
      color: "#e69f00",
      anchor: { kind: "free" },
      ink: "1 s100 cxy 50289,23316 354,-316 480,-286 592,-246 685,-200 758,-147 808,-91 834,-30 834,30 808,91 758,147 685,200 592,246 480,286 354,316 216,337 73,347 -73,347 -216,337 -354,316 -480,286 -592,246 -685,200 -758,147 -808,91 -834,30 -834,-30 -808,-91 -758,-147 -685,-200 -592,-246 -480,-286 -354,-316 -216,-337 -73,-347 73,-347 216,-337",
    }],
  },
}, null, 2)}\n`;

/// La scheda di disegno (T46): uno schizzo di Fub che si disegna sul posto e,
/// più giù, un SVG fatto altrove, che resta un'immagine ferma.
export const DRAWING_CARD_FILE = "Schizzi/Pianta del soggiorno.svg";
const DRAWING_CARD_FOREIGN = "Schizzi/Logo della festa.svg";
const DRAWING_CARD_NOTE = [
  "# Il soggiorno nuovo",
  "",
  "La pianta come l'abbiamo pensata sabato: il divano sotto la finestra.",
  "",
  `![[${DRAWING_CARD_FILE}]]`,
  "",
  "Il logo della festa, arrivato dalla tipografia:",
  "",
  `![[${DRAWING_CARD_FOREIGN}]]`,
  "",
  "Da chiedere: le misure della porta.",
].join("\n");
const DRAWING_CARD_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 640 360" width="640" height="360">',
  "  <title>Pianta del soggiorno</title>",
  '  <g id="l0a1b2c3d" fub:role="layer" fub:name="Livello 1">',
  '    <rect id="o1a2b3c4d" x="80" y="40" width="480" height="280" fill="none" stroke="#2f3a4a" stroke-width="4"/>',
  '    <rect id="o2a2b3c4d" x="120" y="250" width="200" height="50" rx="10" fill="#cfe3f7" stroke="#2f3a4a" stroke-width="2"/>',
  '    <ellipse id="o3a2b3c4d" cx="430" cy="170" rx="60" ry="40" fill="#f7e2b5" stroke="#2f3a4a" stroke-width="2"/>',
  '    <line id="o4a2b3c4d" x1="250" y1="40" x2="390" y2="40" stroke="#7fb3e6" stroke-width="8"/>',
  '    <path id="o5a2b3c4d" d="M 520 300 Q 545 250 560 300" fill="none" stroke="#2f3a4a" stroke-width="2"/>',
  '    <text id="o6a2b3c4d" x="160" y="232" font-size="18" fill="#2f3a4a">divano</text>',
  '    <text id="o7a2b3c4d" x="402" y="176" font-size="18" fill="#2f3a4a">tavolo</text>',
  "  </g>",
  "</svg>",
  "",
].join("\n");
const DRAWING_CARD_FOREIGN_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" width="320" height="120">',
  '  <rect width="320" height="120" rx="16" fill="#e8563f"/>',
  '  <text x="160" y="74" font-size="40" text-anchor="middle" fill="#ffffff" font-family="sans-serif">FESTA</text>',
  "</svg>",
  "",
].join("\n");

/// La scheda PDF (T45): il manuale di quattro pagine del giro (`giro=editor`,
/// `giro-fixture.ts`), un PDF vero col testo che pdf.js stende, mostrato dalla
/// pagina 2 (`#page=2`).
const LIVE_CARDS_PDF_NOTE = [
  "# Imparare Fub",
  "",
  "Il manuale, dalla pagina sulle note:",
  "",
  "![[Manuale di Fub.pdf#page=2]]",
  "",
  "Da rileggere prima della riunione di giovedì.",
].join("\n");

/// La nota delle voci del valutatore (UX-016…UX-021, UX-102): un link a una
/// nota che c'è e uno a una che non c'è, un blocco di codice, una tabella, i
/// titoli del filo a margine, un'entità HTML, una trasclusione e un disegno
/// incorporato con del testo sotto, per misurare se salta.
const UX_NOTE = [
  "# Collaudo dell'editor",
  "",
  "Vedi [[Nota B]] e anche [[Inesistente]].",
  "",
  "Testo con <b>tag</b> &amp; fine, &lt;segni&gt; e l&#39;apostrofo.",
  "",
  "## Codice",
  "",
  `${FENCE}js`,
  "const giorni = 3;",
  FENCE,
  "",
  "## Tabella",
  "",
  "| Giorno | Posto |",
  "| --- | --- |",
  "| 1 | Alfama |",
  "",
  "## Incorporati",
  "",
  `![[${DRAWING_CARD_FILE}]]`,
  "",
  "![[Nota B]]",
  "",
  "La riga sotto gli incorporati.",
].join("\n");
const UX_NOTE_B = ["# Nota B", "", "Il primo paragrafo della nota B.", "", "Il secondo paragrafo, un po' più lungo del primo.", ""].join("\n");

export const LIVE_CASES: Readonly<Record<string, LiveCase>> = {
  valutatore: { text: UX_NOTE, cursor: null, files: { "Nota B.md": UX_NOTE_B, [DRAWING_CARD_FILE]: DRAWING_CARD_SVG } },
  commenti: { text: COMMENTS, cursor: null },
  "commenti-scelta": {
    text: COMMENTS,
    cursor: COMMENTS.indexOf("inaugurazione"),
    head: COMMENTS.indexOf("inaugurazione") + "inaugurazione".length,
  },
  panoramica: { text: NOTE, cursor: null },
  "riga-attiva": inNote("Il **treno**", 6),
  "titolo-attivo": inNote("## Cose da fare", 8),
  "compito-attivo": inNote("- [ ] Prenotare", 15),
  "codice-attivo": inNote("const giorni", 6),
  "callout-attivo": inNote("> Il tram 28", 6),
  "elenco-attivo": inNote("1. Primo giorno", 5),
  "html-attivo": inNote("Premi <kbd>", 3),
  "apice-digitando": at("Energia: E = mc§\n\nAltro testo sotto."),
  "pedice-digitando": at("Acqua: H§\n\nAltro testo sotto."),
  "apice-chiuso": at("Energia: E = mc§\n\nAltro testo sotto."),
  "grassetto-digitando": at("Una parola §\n\nAltro testo sotto."),
  "panoramica-fondo": { text: `Testo in cima.\n\n${NOTE}`, cursor: null },
  "tabella-attiva": inNote("| 1 | Alfama", 4),
  "callout-titolo": inNote("[!tip] Consiglio", 3),
  "elenco-a-capo": {
    text: `Testo.\n\n- ${LONG}\n  - Sottovoce: ${LONG}\n1. ${LONG}\n- [ ] ${LONG}\n\n> ${LONG}`,
    cursor: null,
  },
  "recinto-digitando": at("Prima riga.\n\n§\n\nDopo."),
  "link-in-modifica": at(
    "Vedi [la guida completa](https://example.com/una/strada/molto/lunga/che/occupa/spazio?utm=1) per i dettagli, e §poi basta.",
  ),
  "wikilink-alias": at(
    "Vedi [[Itinerario dettagliato#Giorno 2|il secondo giorno]] domani, §ok.\n\nVedi [[Itinerario dettagliato#Giorno 2|il secondo giorno]] domani.",
  ),
  "riga-vuota": at("# Nota nuova\n\n§"),
  // Il «/» a fondo nota: quaranta paragrafi che vanno a capo, poi la riga
  // vuota del cursore, l'ultima. La scena la guarda scorsa fino in fondo.
  "fondo-nota": at(
    `# Nota lunga\n\n${Array.from({ length: 40 }, (_, i) => `Paragrafo ${i + 1}: una riga di prosa abbastanza lunga da andare a capo nel foglio, come il testo vero di una nota.`).join("\n\n")}\n\n§`,
  ),
  // La Base nella nota (T18, con `?base=nota`): una riga vuota fra due
  // paragrafi per «/base», e la Base già incorporata, larga fino al margine.
  "base-slash": at("# Letture\n\nI libri dell'anno, in una tabella.\n\n§\n\nSotto, il testo che segue."),
  "base-incorporata": {
    text: "# Letture\n\nI libri dell'anno, in una tabella.\n\n![[Opere.base#Tabella]]\n\nSotto, il testo che segue.",
    cursor: null,
  },
  // La formula che si modifica toccandola (T60): una in riga col cursore
  // davanti, un blocco `$$` da cliccare; poi una formula con un errore.
  "formula-toccata": at(
    "# Il moto\n\nLa velocità media è §$v = \\frac{s}{t}$, e lo spazio cresce con $t^{2}$.\n\n$$\n\\frac{a+b}{c} + x^{2} + \\sqrt{y}\n$$\n\nSotto, il testo che segue.",
  ),
  "formula-errore": at("# Il moto\n\nUna formula rotta: §$\\frac{a}$ da correggere.\n\nSotto, il testo che segue."),
  "immagine-selezionata": selected("Sopra, il testo.\n\n", "![Lo schema del viaggio|240](../Risorse/schema.png)", "\n\nSotto, il testo che segue."),
  // La testata della pagina dei Blocchi (H12, H13): icona, copertina e
  // proprietà; la seconda con la pagina a tutta larghezza.
  pagina: inNote("Il **treno**", 6, "---\nicon: 🧳\ncover: ../Risorse/schema.png\ntags: [viaggio]\n---\n" + NOTE),
  "pagina-larga": inNote("Il **treno**", 6, "---\nicon: 🧳\ncssclasses: [wide]\n---\n" + NOTE),
  // La testata in Scrittura e in Lettura (T6, E3), da guardare con
  // `?properties=visible`: copertina, icona, titolo, quattro proprietà in
  // evidenza e «Altre 2»; poi senza frontmatter, illeggibile, con la
  // copertina che non si trova. Il cursore resta fuori: la testata a riposo.
  testata: {
    text: "---\nicon: 🧳\ncover: ../Risorse/schema.png\ntipo: Viaggio\nstato: In corso\npartenza: 2027-03-20\npersone: [Anna, Luca]\nluogo: Lisbona\nbudget:\ntags: [viaggio]\n---\n" + NOTE,
    cursor: null,
    files: TRAVEL_TYPE_FILES,
  },
  "testata-vuota": { text: NOTE, cursor: null },
  // Gli editor dei tipi (T8): una voce per tipo, le prime quattro come nella
  // riga «Le proprietà» del prototipo.
  proprieta: {
    text: "---\nicon: 📚\ntipo: Progetto\nstato: In corso\nscadenza: 2027-03-20\npersone: [\"[[Anna Bianchi]]\", \"[[Luca Ferri]]\"]\nluogo: Biblioteca civica\nbudget: 4800\nfatto: false\nluoghi: [Torino, Lisbona, Porto]\n---\n" + NOTE,
    cursor: null,
    files: PROJECT_TYPE_FILES,
  },
  // Selezione, Stato e Url (T9), col registro dei tipi di `?tipi=1`: uno
  // Stato, una Selezione, un indirizzo e uno Stato fuori dalle sue opzioni.
  opzioni: {
    text: "---\nicon: 📚\ntipo: Progetto\nstato: In viaggio\nsala: Grande\nsito: https://example.org/mostra\nfase: Rivista\n---\n" + NOTE,
    cursor: null,
    files: OPTIONS_TYPE_FILES,
  },
  // I tipi di nota (T33, E5): tre tipi nella cartella `Tipi`, due note che
  // li usano; la nota della Live è un libro, poi una nota il cui tipo non
  // c'è più. Con `?live=tipo` anche «Nuova nota» chiede il tipo, e il
  // cassetto ha la sezione «Tipi».
  tipo: {
    text: "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Frank Herbert\nletto: true\ngeneri: [fantascienza, classici]\npagine: 412\neditore: Chilton\n---\n" + NOTE,
    cursor: null,
    files: TYPE_FILES,
  },
  // La pagina del tipo (T33): lo stesso vault; la scena apre `Tipi/Libro.md`.
  "tipo-pagina": {
    text: "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Frank Herbert\nletto: true\n---\n" + NOTE,
    cursor: null,
    files: TYPE_FILES,
  },
  "tipo-mancante": {
    text: "---\ntipo: \"[[Tipi/Romanzo]]\"\nautore: Frank Herbert\nletto: true\n---\n" + NOTE,
    cursor: null,
    files: TYPE_FILES,
  },
  // `tipo` scritto come in Obsidian (UX-3800): non porta a nessun tipo e non
  // nomina la cartella dei tipi, quindi è una proprietà come le altre.
  "tipo-proprieta": {
    text: "---\ntipo: cliente\nforma: srl\npartita iva: \"01234567890\"\n---\n" + NOTE,
    cursor: null,
    files: TYPE_FILES,
  },
  // La Relazione (T35, passo 4 del prototipo), col registro di `?tipi=1`
  // (`libri` è una Relazione verso la cartella `Biblioteca`): il tipo come
  // nome della nota, due libri legati, uno rotto; altri libri da legare.
  relazioni: {
    text: "---\nicon: 📚\ntipo: \"[[Tipi/Riunione]]\"\nlibri: [\"[[Biblioteca/Dune]]\", \"[[Biblioteca/Solaris]]\", \"[[Il libro perduto]]\"]\nluogo: Biblioteca civica\n---\n" + NOTE,
    cursor: null,
    files: {
      ...TYPE_FILES,
      "Tipi/Riunione.md": "---\nicon: 🗓️\nproperties:\n  libri: relazione\n  luogo: testo\nfeatured: [libri, luogo]\n---\n## Ordine del giorno\n",
      "Biblioteca/Solaris.md": "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Stanisław Lem\n---\nL'oceano.\n",
      "Biblioteca/Ubik.md": "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Philip K. Dick\n---\nIl tempo.\n",
      "Biblioteca/La mano sinistra del buio.md": "---\ntipo: \"[[Tipi/Libro]]\"\nautore: Ursula K. Le Guin\n---\nIl ghiaccio.\n",
    },
  },
  "testata-illeggibile": { text: "---\nicon: 🧳\nuna riga che non è una chiave\nstato: In corso\n---\n" + NOTE, cursor: null },
  "testata-senza-immagine": { text: "---\ncover: ../Risorse/non-c-e.png\nstato: In corso\n---\n" + NOTE, cursor: null },
  // I colori del contenuto (K1): i nove del testo e i nove del fondo, uno per
  // riga, col cursore fuori.
  colori: at([
    "# I colori",
    "",
    ...["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"].map((name) =>
      `<span class="fub-color-${name}">Testo ${name}</span> e <mark class="fub-bg-${name}">fondo ${name}</mark>`),
    "",
    '- <mark class="fub-color-red fub-bg-yellow">Tutti e due</mark> in una voce',
    "",
    "§",
  ].join("\n")),
  // Il ripiegabile (K2): uno chiuso, uno aperto con un altro dentro.
  ripiegabile: at([
    "# I ripiegabili",
    "",
    "<details>",
    "<summary>Chiuso: gli ingredienti</summary>",
    "",
    "- farina",
    "- acqua",
    "",
    "</details>",
    "",
    "<details open>",
    "<summary>Aperto: il procedimento</summary>",
    "",
    "Si impasta **a lungo**, poi si lascia riposare.",
    "",
    "<details>",
    "<summary>Dentro: i tempi</summary>",
    "",
    "Due ore.",
    "",
    "</details>",
    "",
    "</details>",
    "",
    "§",
  ].join("\n")),
  // Le colonne (K3): due e tre colonne, e sotto il testo che le segue.
  colonne: at([
    "# Le colonne",
    "",
    "> [!columns]",
    "> > [!column]",
    "> > ## Pro",
    "> > - si scrive **affiancato**",
    "> > - resta Markdown",
    ">",
    "> > [!column]",
    "> > ## Contro",
    "> > Negli altri programmi si legge come due citazioni annidate.",
    "",
    "> [!columns]",
    "> > [!column]",
    "> > Primo",
    ">",
    "> > [!column]",
    "> > Secondo, un po' più lungo del primo",
    ">",
    "> > [!column]",
    "> > Terzo",
    "",
    "Il testo dopo le colonne.",
    "",
    "§",
  ].join("\n")),
  // I promemoria (T36), col banco fermo a mercoledì 19 agosto 2026, 9:30:
  // oggi soltanto l'ora, un altro giorno anche il giorno, un altro anno
  // anche l'anno; il compito fatto grigio; uno che non si legge resta testo;
  // la scadenza accanto. Il cursore resta sotto, fuori dai compiti.
  promemoria: at([
    "# La settimana",
    "",
    "- [ ] Chiamare Anna ⏰ 2026-08-19 15:30",
    "- [ ] Mandare il preventivo ⏰ 2026-08-21 09:00 📅 2026-08-24",
    "- [ ] Rinnovare il dominio ⏰ 2027-01-04",
    "- [x] Prenotare il treno ⏰ 2026-08-14 09:00",
    "- [ ] Ritirare il pacco ⏰ 2026-02-30",
    "",
    "Le altre cose della settimana.§",
  ].join("\n")),
  // L'indice (K4): i titoli della nota, rientrati per livello.
  indice: at([
    "# Il viaggio",
    "",
    "```toc",
    "```",
    "",
    "## Prima di partire",
    "",
    "La valigia, i documenti, le chiavi.",
    "",
    "### Che cosa portare",
    "",
    "Poco, e leggero.",
    "",
    "## Il *mare*",
    "",
    "Le spiagge a sud.",
    "",
    "## Il ritorno",
    "",
    "§",
  ].join("\n")),
  // I diagrammi (E26): uno a riposo col titolo nel frontmatter, poi i cinque
  // stili, uno per diagramma, e i casi limite (uno stile che non esiste, un
  // errore). Il cursore resta fuori: si vede il disegno, non il sorgente.
  diagramma: { text: DIAGRAM_NOTE, cursor: null },
  "diagramma-stili": { text: DIAGRAM_STYLES, cursor: null },
  "diagramma-casi": { text: DIAGRAM_CASES, cursor: null },
  "diagramma-nodi": { text: DIAGRAM_NODE_STYLES, cursor: null },
  ...Object.fromEntries(["armonia", "acquerello", "aurora", "blueprint", "inchiostro"]
    .map((style) => [`diagramma-tracciato-${style}`, { text: diagramTrace(style), cursor: null }])),
  "diagramma-tracciato-casi": { text: DIAGRAM_TRACE_CASES, cursor: null },
  // Lo spazio «Esporta in PDF» con la sezione Diagrammi (T75).
  "esporta-diagrammi": { text: EXPORT_DIAGRAMS_NOTE, cursor: null },
  // Il clic su un blocco della pagina (T76).
  "esporta-blocchi": { text: EXPORT_BLOCKS_NOTE, cursor: null },
  // Le pagine coi blocchi che «Sintassi di Fub» non ha (ripiegabile, figura,
  // formula, trasclusione, citazione, la scheda di una nota), con la resa
  // vera del provider (`crates/fub-format-markdown/tests/ts_bench_print.rs`).
  "esporta-pagine": {
    text: EXPORT_PAGES.source,
    cursor: null,
    print: EXPORT_PAGES.print,
    files: {
      [TRANSCLUSION_ORIGIN]: TRANSCLUSION_MEETING,
      "Allestimento.md": "---\nicon: 🧰\ndescription: Pianta della sala, luci e percorso.\n---\n# Allestimento\n",
    },
  },
  // Il sorgente aperto (T58): il cursore nel recinto, dopo «Posti liberi?».
  "diagramma-sorgente": { text: DIAGRAM_NOTE, cursor: DIAGRAM_NOTE.indexOf("Posti liberi?") + "Posti liberi?".length },
  "salto-incorporati": { text: EMBED_JUMP_NOTE, cursor: null, files: { [TRANSCLUSION_ORIGIN]: TRANSCLUSION_MEETING } },
  trasclusione: { text: TRANSCLUSION_NOTE, cursor: null, files: { [TRANSCLUSION_ORIGIN]: TRANSCLUSION_MEETING } },
  sincronizzato: { text: SYNCED_NOTE, cursor: null, files: { [TRANSCLUSION_ORIGIN]: SYNCED_MEETING } },
  "schede-vive": { text: LIVE_CARDS_NOTE, cursor: null, files: { "Casa/foto-appartamento.zip": "" } },
  // Gli estratti (T49).
  estratti: { text: EXCERPTS_NOTE, cursor: null },
  "scheda-documento": {
    text: DOCUMENT_CARD_NOTE,
    cursor: null,
    files: { [DOCUMENT_CARD_FILE]: RICH_BENCH.odt, [DOCUMENT_CARD_LONG]: longDocument(100) },
  },
  "schede-documenti": {
    text: DOCUMENT_THUMBS_NOTE,
    cursor: null,
    files: Object.fromEntries(DOCUMENT_THUMBS.map((path) => [path, ""])),
  },
  "schede-misura": { text: LIVE_CARDS_SIZE_NOTE, cursor: null },
  // La scheda di disegno (T46): il banco accende la feature `draw` perché fra
  // i file c'è un `.svg` (`fake-ipc.ts`).
  "scheda-disegno": {
    text: DRAWING_CARD_NOTE,
    cursor: null,
    files: { [DRAWING_CARD_FILE]: DRAWING_CARD_SVG, [DRAWING_CARD_FOREIGN]: DRAWING_CARD_FOREIGN_SVG },
  },
  "schede-pdf": { text: LIVE_CARDS_PDF_NOTE, cursor: null },
  // La scheda di un file Craft (T56): il file lo mette `craft-scheda`.
  "scheda-craft": { text: CRAFT_CARD_NOTE, cursor: null },
  // La zona lavagna (T47).
  "scheda-lavagna": { text: CANVAS_CARD_NOTE, cursor: null, files: { [CANVAS_CARD_FILE]: CANVAS_CARD_BOARD } },
  "battuta-50": typingNote(50),
  "battuta-400": typingNote(400),
  // La battuta con le schede (T43, T56): venti schede, una col file che non
  // c'è; poi quaranta (il limite delle vive, `MAX_LIVE_CARDS`) e sessanta,
  // oltre il limite.
  "battuta-schede-20": typingCardsNote(50, 20, true),
  "battuta-schede-40": typingCardsNote(50, 40),
  "battuta-schede-60": typingCardsNote(50, 60),
  // I valori di cella nel testo (T53): la nota del prototipo e la battuta
  // con cento valori.
  "valori-cella": { text: CELL_VALUES_NOTE, cursor: null },
  "battuta-valori-100": typingValuesNote(50, 100),
  // I grafici (T54): dal foglio e da una tabella.
  grafici: { text: CHARTS_NOTE, cursor: null },
  // I pezzi della Live che le altre note non hanno, come nella nota del
  // prototipo (`B0`, righe 2716-2741 di `editor.html`): un compito con una
  // persona e una scadenza lontana (il banco è fermo al 19 agosto 2026, il
  // prototipo al 9 novembre: nove giorni dopo, grigia), un ripiegabile aperto
  // e la scheda di una nota. Il cursore resta sotto, fuori da tutto.
  "pezzi-live": {
    ...at([
      "# La mostra",
      "",
      "- [ ] Mandare l'elenco delle opere a [[Persone/Luca Ferri|Luca Ferri]] 📅 2026-08-28",
      "- [x] Fissare la data con la biblioteca",
      "",
      "<details open>",
      "<summary>Dove stanno i preventivi</summary>",
      "",
      "Le lettere dei fornitori sono in Risorse/Preventivi.",
      "",
      "</details>",
      "",
      "[[Allestimento]]",
      "",
      "§",
    ].join("\n")),
    files: {
      "Persone/Luca Ferri.md": "# Luca Ferri\n",
      "Allestimento.md": "---\nicon: 🧰\ndescription: Pianta della sala, luci e percorso.\ncover: true\ndate: 2026-08-18\n---\n# Allestimento\n",
    },
  },
  "lunga-4000": longNote(4000),
};

/// Le proprietà del frontmatter di un file della Live (`files` del caso), come
/// le leggerebbe l'indice: righe `chiave: valore` semplici, i valori come
/// testo. Un file senza frontmatter non ne ha (`{}`, così chi le sparge nella
/// risposta lascia la voce com'è).
export function frontmatterProperties(text: string | undefined): { properties?: { key: string; value: string }[] } {
  const block = text === undefined ? null : /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!block) return {};
  const properties = block[1]!.split("\n").flatMap((line) => {
    const pair = /^([\w-]+):\s*(.+)$/.exec(line);
    return pair ? [{ key: pair[1]!, value: pair[2]!.trim() }] : [];
  });
  return properties.length === 0 ? {} : { properties };
}

/// Il caso della query, o niente. `sonda` prende il testo da `text` (vedi
/// `probeCase`).
export function liveCase(name: string | null, text: string | null = null): LiveCase | null {
  if (name === null) return null;
  if (name === "sonda") return probeCase(text);
  const found = LIVE_CASES[name];
  if (!found) throw new RangeError(`la Live del banco non ha il caso «${name}»`);
  return found;
}

/// Il caso delle sonde dei gesti (`bench/gesti/`): `?live=sonda&testo=…` porta
/// il testo della nota nell'indirizzo, col segnaposto del cursore. Due
/// segnaposti fanno una selezione, dal primo al secondo; nessuno, la nota senza
/// fuoco. Ogni sonda parte così da una nota sua, appena aperta e senza storia
/// da annullare.
function probeCase(text: string | null): LiveCase {
  if (text === null) throw new RangeError("il caso «sonda» della Live vuole il testo in `testo`");
  const first = text.indexOf(CARET);
  if (first === -1) return { text, cursor: null };
  const second = text.indexOf(CARET, first + 1);
  if (second === -1) return at(text);
  const plain = text.slice(0, first) + text.slice(first + 1, second) + text.slice(second + 1);
  return { text: plain, cursor: first, head: second - 1 };
}
