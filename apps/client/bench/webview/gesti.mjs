// I gesti dell'app vera: l'app di release nella WebKitGTK, guidata da WebDriver
// come il giro (`giro.mjs`), ma qui non si guarda: si fa. Ogni gesto scrive,
// rinomina, cestina, riapre con la tastiera e il mouse, e l'esito si legge
// **sul disco** o nella pagina. È la prova che i test con l'host finto non
// danno: se l'interfaccia e l'host si aspettano due forme diverse dello stesso
// dato, i test dell'una e dell'altro sono verdi e il gesto non fa niente.
//
//   node bench/webview/gesti.mjs --app=<fub> --out=<cartella>
//        [--only=<parte del nome>] [--native-driver=/usr/bin/WebKitWebDriver] [--port=4610]
//
// Scrive `gesti.json` e, per un gesto rosso, la finestra com'era. Esce con 1 se
// un gesto non riesce. I gesti vanno in ordine sullo stesso vault: uno rosso
// può farne cadere uno dopo che usa la stessa nota. Con `--only` girano soltanto
// quelli scelti, e chi ne presuppone un altro lo dice con `needs`.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { KEY, openSession, waitForDriver } from "./driver.mjs";
import { drag } from "./gesture.mjs";
import { CORPUS, STILL_SCRIPT, clickSteady } from "./giro.mjs";
import { spawnDriver, stopDriver } from "./processi.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../..");

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const HOME = "\uE011";
const END = "\uE010";
const DELETE = "\uE017";
const TAB = "\uE004";

/// Le note delle prove, accanto alla copia di `CORPUS`.
export const NOTES = {
  "Prove/Alfa.md": "---\naliases: [Sinonimo raro]\nstato: aperto\nvoti: 3\nquando: 2026-08-12T10:30:00+02:00\n---\n# Alfa\n\nTesto di Alfa.\n",
  "Prove/Beta.md": "---\nstato: chiuso\nvoti: 12000\nvedi: \"[[Alfa]]\"\n---\n# Beta\n\n[[Alfa]] e [testo](Alfa.md) e ![[Alfa#Alfa]] e [[Alfa|altro]].\n",
  "Prove/Gamma.md": "# Gamma\n\n- [ ] Innaffiare 🔁 every day 📅 2026-12-30\n- [ ] Una volta\n",
  "Prove/Cestinata.md": "---\nstato: a\n---\n# Cestinata\n\nCon [[Gamma]].\n",
  "Prove/Descritta.md": "---\nicon: 🐙\ncover: \"#a3c4f3\"\ndescription: Una riga che la descrive\n---\n# Descritta\n\nTesto.\n",
  "Prove/Fresca.md": "---\nstato: a\n---\n# Fresca\n\nPrima riga.\n",
  "Prove/Schede.md": "# Schede\n\nPrima.\n\n[[Descritta]]\n\nDopo.\n",
  "Prove/Elimina.md": "# Elimina\n",
  "Prove/Lunga.md": `# Lunga\n\n${Array.from({ length: 400 }, (_, i) => `Riga ${i}`).join("\n\n")}\n`,
  "Prove/Contesa.md": "# Contesa\n\nprima riga\n",
  "Prove/Zebra uno.md": "---\nk: zebrato\n---\n# Zebra uno\n\nzebrato e [[Zebra due|zebrato]].\n",
  "Prove/Zebra due.md": "# Zebra due\r\n\r\nuno zebrato 🦓 zebrato\r\n",
  "Traslochi/Nota.md": "# Nota\n\nprima riga\n",
  "Prove/Scala.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100mm\" height=\"80mm\" viewBox=\"0 0 100 80\"><defs><symbol id=\"s\" overflow=\"visible\"><rect width=\"20\" height=\"10\" fill=\"#8ac\" stroke=\"#234\"/></symbol></defs><use href=\"#s\" x=\"10\" y=\"10\"/><use href=\"#s\" x=\"50\" y=\"30\"/></svg>\n",
  "Prove/Forme.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100mm\" height=\"80mm\" viewBox=\"0 0 100 80\"><!-- di un altro programma --><rect id=\"a\" x=\"10\" y=\"10\" width=\"20\" height=\"10\" fill=\"#88aacc\"/><rect id=\"b\" x=\"50\" y=\"30\" width=\"20\" height=\"10\" fill=\"#cc8844\"/></svg>\n",
  "Prove/Piano.canvas": `${JSON.stringify({
    nodes: [
      { id: "uno", type: "text", x: 0, y: 0, width: 260, height: 120, text: "Prima scheda" },
      { id: "due", type: "text", x: 420, y: 0, width: 260, height: 120, text: "Seconda scheda", color: "4", altro: { mio: true } },
    ],
    edges: [{ id: "filo", fromNode: "uno", fromSide: "right", toNode: "due", toSide: "left", label: "poi" }],
  }, null, 2)}\n`,
  "Prove/Tavola.base": "# commento a mano\nfilters:\n  and:\n    - condition: {file: path, op: in_folder, value: Prove}\nviews:\n  - type: table # la vista\n    name: Tutte\n    order:\n      - file.name\n      - stato\n      - voti\n      - quando\n",
};

const WRITING = ".pane.focus .pane-editor .cm-content";
const DRAWING = ".pane.focus .draw-editor .draw-surface";
const BOARD = ".pane.focus .canvas-viewport";
const treeRow = (path) => `li[role="treeitem"][data-path="${path}"] > .tree-row`;
const paneName = (path) => `.ph-name[data-path="${path}"]`;
const baseCell = (doc, column) => `.pane.focus .base-cell[data-column="${column}"] input[aria-label="${doc} ${column}"]`;

/// Vero se `text` contiene ogni parte; altrimenti dice quale manca.
export function wants(text, ...parts) {
  for (const part of parts) {
    if (!text.includes(part)) throw new Error(`manca ${JSON.stringify(part)} in ${JSON.stringify(text).slice(0, 400)}`);
  }
  return true;
}

/// Ripete `test` finché non dà un valore vero; l'errore dice che cosa si
/// aspettava e l'ultimo motivo.
export async function until(what, test, ms = 15_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    let last;
    try {
      last = await test();
      if (last) return last;
    } catch (error) {
      last = error?.message ?? error;
    }
    if (Date.now() > deadline) throw new Error(`${what}: non arriva (ultimo: ${String(last).slice(0, 300)})`);
    await pause(150);
  }
}

/// I mattoni dei gesti: la finestra, il vault sul disco e le mosse comuni.
function hands(session, vault, out) {
  const file = (path) => join(vault, path);
  const h = {
    session, out, file,
    bytes: (path) => readFileSync(file(path)),
    text: (path) => readFileSync(file(path), "utf8"),
    write: (path, text) => writeFileSync(file(path), text),
    has: (css) => session.execute("return !!document.querySelector(arguments[0]);", [css]),
    textOf: (css) => session.execute("return document.querySelector(arguments[0])?.textContent ?? '';", [css]),
    /// Sul disco c'è ogni parte.
    disk: (path, ...parts) => until(`${path} sul disco`, () => wants(h.text(path), ...parts)),
    async open(path) {
      if (!(await h.has(treeRow(path)))) {
        await clickSteady(session, treeRow(path.split("/")[0]));
        await until(`la riga di ${path}`, () => h.has(treeRow(path)));
      }
      // La cartella che si apre fa scorrere le righe: un clic a metà si perde.
      await until("l'albero fermo", () => session.execute(STILL_SCRIPT));
      await clickSteady(session, treeRow(path));
      await until(`${path} aperto`, () => h.has(paneName(path)));
      await pause(800);
    },
    focus: (css) => session.execute("document.querySelector(arguments[0]).focus();", [css]),
    box: (css) => session.execute("const r = document.querySelector(arguments[0]).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };", [css]),
    /// Preme il mouse in mezzo a `box`, `times` volte di fila.
    press: (box, times = 1) => session.actions([{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions: [
      { type: "pointerMove", x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), duration: 0, origin: "viewport" },
      ...Array.from({ length: times }, () => [{ type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }]).flat(),
    ] }]),
    focusRow: (path) => session.execute("document.querySelector(arguments[0]).closest('li').focus();", [treeRow(path)]),
    async rename(path, name) {
      await until(`la riga di ${path}`, () => h.has(treeRow(path)));
      await h.focusRow(path);
      await session.keys(KEY.f2);
      await until("il campo del nome", () => session.execute("return document.activeElement instanceof HTMLInputElement;"));
      await h.retype(name);
    },
    /// Riscrive il campo che ha il fuoco e conferma.
    async retype(text) {
      await session.keys(KEY.control + "a");
      await session.keys(text);
      await session.keys(KEY.enter);
    },
    async launcher(text) {
      await session.keys(KEY.control + "o");
      await until("il lanciatore", () => h.has(".launcher-input"));
      await session.keys(text);
    },
    async closeTab(path) {
      await session.keys(KEY.control + "w");
      await until(`${path} chiuso`, async () => !(await h.has(paneName(path))));
    },
  };
  return h;
}

/// I gesti, in ordine. `run` riceve i mattoni e può rendere una nota per il
/// referto; `needs` è il gesto senza il quale questo non ha senso.
export const GESTURES = [
  { id: "nota-scrivi", name: "nota: ciò che si scrive arriva sul disco", async run(h) {
    await h.open("Prove/Alfa.md");
    await h.session.click(WRITING);
    await h.session.keys(KEY.control + END);
    await h.session.keys("Parole nuove");
    await h.disk("Prove/Alfa.md", "Parole nuove", "stato: aperto");
  } },
  { id: "nota-da-fuori", name: "nota: un cambio da fuori si vede", needs: "nota-scrivi", async run(h) {
    h.write("Prove/Alfa.md", `${h.text("Prove/Alfa.md")}\nDa fuori\n`);
    await until("il testo nuovo", async () => (await h.textOf(WRITING)).includes("Da fuori"));
  } },
  { id: "attivita-ricorrente", name: "attività ricorrente: spuntarla crea la prossima", async run(h) {
    await h.open("Prove/Gamma.md");
    const box = `${WRITING} input[type=checkbox]`;
    await until("la casella", () => h.has(box));
    await h.session.click(box);
    await h.disk("Prove/Gamma.md", "- [x] Innaffiare", "- [ ] Innaffiare 🔁 every day 📅 2026-12-31");
  } },
  { id: "rinomina", name: "rinomina: i collegamenti la seguono", async run(h) {
    await h.rename("Prove/Alfa.md", "Alfa nuova");
    await until("il file col nome nuovo", () => existsSync(h.file("Prove/Alfa nuova.md")));
    await h.disk("Prove/Beta.md", "[[Alfa nuova]] e", "Alfa%20nuova.md", "![[Alfa nuova#", "[[Alfa nuova|altro]]", "vedi: \"[[Alfa nuova]]\"");
  } },
  { id: "rinomina-maiuscola", name: "rinomina: cambia solo una maiuscola", needs: "rinomina", async run(h) {
    await h.rename("Prove/Alfa nuova.md", "alfa nuova");
    await until("il file con la minuscola", () => readdirSync(h.file("Prove")).includes("alfa nuova.md"));
    await h.disk("Prove/Beta.md", "[[alfa nuova]] e");
  } },
  { id: "pagina-larga", name: "nota: le classi di pagina arrivano al riquadro", async run(h) {
    await h.open("Prove/Descritta.md");
    if (await h.has(".pane.focus.fub-note--wide")) throw new Error("la pagina è già larga");
    h.write("Prove/Descritta.md", h.text("Prove/Descritta.md").replace("---\n", "---\ncssclasses: [wide, serif]\n"));
    await until("la pagina larga", () => h.has(".pane.focus.fub-note--wide.fub-note--serif"));
  } },
  { id: "lanciatore-alias", name: "lanciatore: l'alias trova la nota e si vede", needs: "rinomina-maiuscola", async run(h) {
    await h.launcher("Sinonimo");
    await until("la nota con il suo alias", async () => wants(await h.textOf(".launcher-results"), "Sinonimo raro", "alfa nuova"));
    await h.session.keys(KEY.escape);
  } },
  { id: "lanciatore-tolta", name: "lanciatore: una nota tolta da fuori non resta", async run(h) {
    await until("la riga di Prove/Elimina.md", async () => {
      if (await h.has(treeRow("Prove/Elimina.md"))) return true;
      await clickSteady(h.session, treeRow("Prove"));
      return false;
    });
    rmSync(h.file("Prove/Elimina.md"));
    await until("la riga tolta", async () => !(await h.has(treeRow("Prove/Elimina.md"))));
    await h.launcher("Elimina");
    await pause(1_200);
    const results = await h.textOf(".launcher-results");
    await h.session.keys(KEY.escape);
    if (results.includes("Prove")) throw new Error(`c'è ancora: ${results.slice(0, 200)}`);
  } },
  { id: "base-numero", name: "Base: una cella si scrive nella nota", async run(h) {
    await h.open("Prove/Tavola.base");
    await until("la cella", () => h.has(baseCell("Prove/Beta.md", "voti")));
    await h.session.click(baseCell("Prove/Beta.md", "voti"));
    await h.retype("3.14");
    await h.disk("Prove/Beta.md", "voti: 3.14");
  } },
  { id: "base-data", name: "Base: una data si corregge e tiene l'ora", needs: "rinomina-maiuscola", async run(h) {
    await h.open("Prove/Tavola.base");
    const cell = baseCell("Prove/alfa nuova.md", "quando");
    await until("la cella", () => h.has(cell));
    await h.session.click(cell);
    await h.retype("2026-09-01");
    await until("la data nuova", () => /^quando: .*2026-09-01T10:30/m.test(h.text("Prove/alfa nuova.md")));
  } },
  { id: "base-conflitto", name: "Base: un cambio da fuori mentre si scrive chiede", needs: "base-numero", async run(h) {
    await h.open("Prove/Tavola.base");
    await h.session.click(baseCell("Prove/Beta.md", "voti"));
    await h.session.keys(KEY.control + "a");
    await h.session.keys("77");
    h.write("Prove/Beta.md", h.text("Prove/Beta.md").replace("voti: 3.14", "voti: 5"));
    await pause(1_500);
    await h.session.keys(KEY.enter);
    await until("la domanda", () => h.has(".pane.focus .conflict-banner button"));
    wants(h.text("Prove/Beta.md"), "voti: 5");
    await h.session.click(".pane.focus .conflict-banner button");
    await h.disk("Prove/Beta.md", "voti: 77");
  } },
  { id: "base-commenti", name: "Base: scrivere nelle celle non tocca il file .base", needs: "base-numero", async run(h) {
    if (h.text("Prove/Tavola.base") !== NOTES["Prove/Tavola.base"]) throw new Error("il file .base è cambiato");
  } },
  { id: "foglio", name: "foglio: una cella si salva", async run(h) {
    const path = "Fogli/Conti con formule.xlsx";
    const before = h.bytes(path);
    await h.open(path);
    const cell = ".pane.focus .grid-cell[data-row=\"8\"][data-column=\"4\"]";
    await until("la griglia", () => h.has(cell));
    await h.session.click(cell);
    await h.session.keys("4321");
    await h.session.keys(KEY.enter);
    await until("il file salvato", () => !h.bytes(path).equals(before), 20_000);
    cpSync(h.file(path), join(h.out, "foglio.xlsx"));
  } },
  { id: "documento", name: "documento Word: le lettere si salvano", async run(h) {
    const path = "Documenti/Senza perdite.docx";
    const before = h.bytes(path);
    await h.open(path);
    await pause(2_500);
    await h.session.execute("(document.querySelector('.pane.focus [contenteditable=true], .pane.focus textarea') ?? document.querySelector('.pane.focus canvas'))?.focus?.();");
    await h.session.keys("Zebra");
    await until("il file salvato", () => !h.bytes(path).equals(before), 20_000);
    cpSync(h.file(path), join(h.out, "documento.docx"));
  } },
  { id: "chiudi-subito", name: "scheda chiusa subito dopo aver scritto: niente va perso", async run(h) {
    await h.open("Prove/Lunga.md");
    await h.session.click(WRITING);
    await h.session.keys(KEY.control + HOME);
    await h.session.keys("SUBITO ");
    await h.session.keys(KEY.control + "w");
    await h.disk("Prove/Lunga.md", "SUBITO");
  } },
  { id: "cestino", name: "cestino: «Annulla» rimette la nota com'era", async run(h) {
    const path = "Prove/Cestinata.md";
    const before = h.text(path);
    await h.open(path);
    await h.focusRow(path);
    await h.session.keys(DELETE);
    await until("la nota nel cestino", () => !existsSync(h.file(path)));
    await until("l'avviso", () => h.has(".toast .toast-action"));
    await h.session.execute("[...document.querySelectorAll('.toast .toast-action')].pop().click();");
    await until("la nota tornata", () => existsSync(h.file(path)));
    if (h.text(path) !== before) throw new Error("la nota è tornata diversa");
    await until("la sua riga", () => h.has(treeRow(path)));
  } },
  { id: "pdf-zoom", name: "PDF: lo zoom resta dopo aver chiuso e riaperto", async run(h) {
    const path = "PDF/Scena.pdf";
    const before = h.bytes(path);
    const zoom = () => h.textOf(".pane.focus .pdv-zoom");
    await h.open(path);
    const first = await until("lo zoom", zoom);
    await h.session.execute("document.querySelector('.pane.focus .pdv-zoom').nextElementSibling.click();");
    const chosen = await until("lo zoom nuovo", async () => { const now = await zoom(); return now !== first && now; });
    await pause(1_200);
    await h.closeTab(path);
    await h.open(path);
    await until(`lo zoom ${chosen}`, async () => (await zoom()) === chosen);
    if (!h.bytes(path).equals(before)) throw new Error("il PDF è cambiato");
    return `${first} → ${chosen}`;
  } },
  { id: "scheda-nota", name: "link da solo: la scheda mostra descrizione e copertina", async run(h) {
    await h.open("Prove/Schede.md");
    await until("la scheda", async () => wants(await h.textOf(".pane.focus .cm-fub-note-card"), "Descritta", "Una riga che la descrive"));
    const cover = await h.session.execute("const c = document.querySelector('.pane.focus .cm-fub-note-card-cover'); return c && getComputedStyle(c).backgroundColor;");
    if (cover !== "rgb(163, 196, 243)") throw new Error(`la copertina: ${cover}`);
  } },
  { id: "nota-comando", name: "nota appena aperta: un comando agisce sul testo che si vede", async run(h) {
    const path = "Prove/Fresca.md";
    await h.open(path);
    await h.session.keys(`${KEY.control}${KEY.shift}p`);
    await until("il lanciatore dei comandi", () => h.has(".launcher-input"));
    await h.session.keys("Heading 2");
    await until("il comando", async () => (await h.textOf(".launcher-results [data-kind=command]")).includes("Heading 2"));
    await h.session.keys(KEY.enter);
    await h.disk(path, "stato: a", "\n# Fresca\n", "\n## Prima riga.");
  } },
  { id: "icona-albero", name: "albero: l'icona scritta nella nota si vede", async run(h) {
    await h.open("Prove/Descritta.md");
    await until("l'icona", async () => (await h.textOf(treeRow("Prove/Descritta.md"))).includes("🐙"));
  } },
  { id: "cartella-spostata", name: "cartella rinominata da fuori mentre si scrive: la nota la segue", async run(h) {
    await h.open("Traslochi/Nota.md");
    await h.session.click(WRITING);
    await h.session.keys(KEY.control + END);
    await h.session.keys("PRIMA");
    renameSync(h.file("Traslochi"), h.file("Arrivati"));
    await until("la nota nella cartella nuova", () => h.has(paneName("Arrivati/Nota.md")));
    await h.session.keys(" DOPO");
    await h.disk("Arrivati/Nota.md", "prima riga", "PRIMA DOPO");
    if (existsSync(h.file("Traslochi"))) throw new Error("la cartella di prima è rinata");
  } },
  { id: "sostituisci-vault", name: "sostituisci in tutto il vault: scrive, e «Annulla» rimette i byte di prima", async run(h) {
    const notes = ["Prove/Zebra uno.md", "Prove/Zebra due.md"];
    const before = notes.map(h.bytes);
    const same = () => notes.every((path, i) => h.bytes(path).equals(before[i]));
    const button = (css, label) => h.session.execute(
      "[...document.querySelectorAll(arguments[0])].find((b) => b.textContent.startsWith(arguments[1])).click();", [css, label]);
    await h.session.keys(`${KEY.control}${KEY.shift}f`);
    await until("la ricerca", () => h.has(".search-input"));
    await h.focus(".search-input");
    await h.session.keys("zebrato");
    await button(".search-action", "Options");
    await button(".search-action", "Replace");
    await until("il campo della sostituzione", () => h.has(".search-replace input"));
    await h.focus(".search-replace input");
    await h.session.keys("$&rigato");
    await button(".search-replace button", "Preview");
    await until("l'anteprima", () => h.has(".search-replace-apply"));
    await h.session.click(".search-replace-apply");
    // Il testo si scrive com'è (`$&` non è un segno) e gli a capo restano.
    await h.disk(notes[1], "uno $&rigato 🦓 $&rigato\r\n");
    await h.disk(notes[0], "[[Zebra due|$&rigato]]");
    await until("l'offerta di annullare", () => h.has(".toast .toast-action"));
    await h.session.click(".toast .toast-action");
    await until("i byte di prima", same);
    // Subito all'albero, che serve ai gesti dopo: i risultati rifatti per
    // l'annulla arrivano adesso, e non si riprendono la barra.
    await h.session.keys(`${KEY.control}${KEY.shift}e`);
    await pause(1_000);
    if (!await h.has("#sidebar[data-panel=files]")) throw new Error("la ricerca si è ripresa la barra laterale");
  } },
  { id: "apri-e-basta", name: "disegno e lavagna: aprirli non cambia il file", async run(h) {
    for (const path of ["Disegni/Mappa del quartiere.svg", "Prove/Scala.svg", "Lavagne/Città con BOM.canvas"]) {
      const before = h.bytes(path);
      await h.open(path);
      await pause(2_000);
      await h.closeTab(path);
      await pause(800);
      if (!h.bytes(path).equals(before)) throw new Error(`${path} è cambiato`);
    }
  } },
  { id: "disegno-togli", name: "disegno: un oggetto tolto si salva, e «Annulla» lo rimette", async run(h) {
    const path = "Prove/Forme.svg";
    const shapes = () => h.text(path).match(/<rect\b/g)?.length ?? 0;
    await h.open(path);
    // Un SVG di un altro programma: Modifica lo dice, e il pulsante lo adotta.
    await h.session.keys(`${KEY.control}e`);
    await until("il pulsante che adotta", () => h.has(".pane.focus .vector-notice-action:not([hidden])"));
    await h.session.click(".pane.focus .vector-notice-action");
    await until("la tela", () => h.box(DRAWING).then((box) => box.width > 0));
    await h.press(await h.box(`${DRAWING} [data-scene-id="a"]`));
    await pause(500);
    await h.session.keys(DELETE);
    await until("un rettangolo in meno sul disco", () => shapes() === 1);
    wants(h.text(path), 'width="100mm"', 'viewBox="0 0 100 80"', "<!-- di un altro programma -->");
    await h.session.keys(`${KEY.control}z`);
    await until("il rettangolo di nuovo sul disco", () => shapes() === 2);
  } },
  { id: "disegno-rettangolo", name: "disegno: un rettangolo tirato col mouse si salva", needs: "disegno-togli", async run(h) {
    const path = "Prove/Forme.svg";
    const before = h.text(path).match(/<(rect|path)\b/g).length;
    await h.focus(DRAWING);
    await h.session.keys("m");
    const box = await h.box(DRAWING);
    // A sinistra del foglio: in mezzo c'è la barra della forma scelta.
    await h.session.actions(drag({ x: Math.round(box.x + 50), y: Math.round(box.y + box.height / 2), dx: 90, dy: 60, ms: 300 }));
    await until("una forma in più sul disco", () => h.text(path).match(/<(rect|path)\b/g).length > before);
    await h.closeTab(path);
  } },
  { id: "lavagna-scrivi", name: "lavagna: il testo di una scheda si salva, il resto resta", async run(h) {
    const path = "Prove/Piano.canvas";
    const before = JSON.parse(h.text(path));
    await h.open(path);
    await h.focus(BOARD);
    await h.session.keys(TAB);
    await h.session.keys(KEY.enter);
    await until("la scheda che si scrive", () => h.has(`${BOARD} .cm-content, ${BOARD} textarea`));
    await h.session.keys(" con altre parole");
    await h.session.keys(KEY.escape);
    await h.disk(path, "Prima scheda con altre parole");
    const after = JSON.parse(h.text(path));
    before.nodes[0].text = "Prima scheda con altre parole";
    // La scheda può crescere col testo: conta che il resto sia quello di prima.
    before.nodes[0].height = after.nodes[0].height;
    if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`è cambiato altro: ${JSON.stringify(after)}`);
  } },
  { id: "lavagna-nuova", name: "lavagna: il doppio clic nel vuoto fa nascere una scheda", needs: "lavagna-scrivi", async run(h) {
    const path = "Prove/Piano.canvas";
    const box = await h.box(BOARD);
    await h.press({ ...box, y: box.y + box.height / 4 }, 2);
    await until("la scheda nuova che si scrive", () => h.has(`${BOARD} .cm-content, ${BOARD} textarea`));
    await h.session.keys("Nata qui");
    await h.closeTab(path);
    await h.disk(path, "Nata qui", "Seconda scheda", '"filo"');
  } },
  { id: "riapri", name: "scheda chiusa: si riapre", async run(h) {
    await h.open("Prove/Gamma.md");
    await h.closeTab("Prove/Gamma.md");
    await h.session.keys(`${KEY.control}${KEY.shift}t`);
    await until("la scheda riaperta", () => h.has(paneName("Prove/Gamma.md")));
  } },
  { id: "nota-contesa", name: "nota cambiata da fuori mentre si scrive: Fub chiede, e nessuno dei due testi si perde", async run(h) {
    const path = "Prove/Contesa.md";
    await h.open(path);
    await h.session.click(WRITING);
    await h.session.keys(KEY.control + END);
    await h.session.keys("MIO");
    h.write(path, "# Contesa\n\nprima cambiata\n");
    await until("la domanda", () => h.has(".pane.focus .conflict-banner:not([hidden]) .conflict-actions button.primary"));
    // La risposta passa da una conferma del sistema, che WebDriver non vede.
    await h.session.keys(" ANCORA");
    await pause(3_000);
    wants(await h.textOf(WRITING), "prima riga", "MIO ANCORA");
    if (h.text(path) !== "# Contesa\n\nprima cambiata\n") throw new Error(`il disco è cambiato senza chiedere: ${h.text(path)}`);
  } },
];

/// I gesti scelti con `--only`, con quelli da cui dipendono, nell'ordine
/// dell'elenco. Senza scelta, tutti.
export function chosen(only, gestures = GESTURES) {
  if (!only) return gestures;
  const wanted = new Set();
  const take = (gesture) => {
    if (!gesture || wanted.has(gesture.id)) return;
    wanted.add(gesture.id);
    take(gestures.find((g) => g.id === gesture.needs));
  };
  gestures.filter((g) => g.id.includes(only) || g.name.includes(only)).forEach(take);
  return gestures.filter((g) => wanted.has(g.id));
}

const ERRORS_SCRIPT = `
  const seen = (window.__fubGesti = []);
  addEventListener("error", (event) => seen.push(String(event.message ?? event.error)));
  addEventListener("unhandledrejection", (event) => seen.push("promessa rifiutata: " + String(event.reason?.message ?? event.reason)));
`;

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key, value = "true"] = arg.replace(/^--/, "").split("=");
    return [key, value];
  }));
  const out = resolve(args.out ?? join(here, "../.output/gesti"));
  const app = resolve(args.app ?? join(repo, "target/release/fub"));
  const port = Number(args.port ?? 4610);
  const gestures = chosen(args.only);
  if (!gestures.length) throw new Error(`nessun gesto si chiama «${args.only}»`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const root = mkdtempSync(join(tmpdir(), "fub-gesti-"));
  const vault = join(root, "vault");
  const config = join(root, "config");
  cpSync(join(repo, CORPUS), vault, { recursive: true });
  rmSync(join(vault, "README.md"), { force: true });
  rmSync(join(vault, ".gitattributes"), { force: true });
  for (const [path, text] of Object.entries(NOTES)) {
    mkdirSync(dirname(join(vault, path)), { recursive: true });
    writeFileSync(join(vault, path), text);
  }
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "settings.json"), `${JSON.stringify({ version: 2, values: { "appearance.theme": "light" } }, null, 2)}\n`);

  const base = `http://127.0.0.1:${port}`;
  const driver = spawnDriver(args.driver ?? "tauri-driver", [
    "--port", String(port), "--native-port", String(port + 1),
    ...(args["native-driver"] ? ["--native-driver", args["native-driver"]] : []),
  ], { env: { ...process.env, FUB_VAULT: vault, FUB_CONFIG_DIR: config }, onStderr: () => {} });
  const results = [];
  const record = (row) => {
    results.push(row);
    console.log(`${row.ok ? "✓" : "✗"} ${row.name}${row.note ? ` (${row.note})` : ""}${row.error ? `: ${row.error}` : ""}`);
  };
  let session = null;
  let errors = [];
  try {
    await waitForDriver(base);
    session = await openSession(base, app);
    // L'albero c'è già sotto lo strato d'avvio, ma lì niente prende il fuoco.
    await session.waitFor("return !!document.querySelector('#file-list .tree-row') && !document.querySelector('#app[inert]');", [], 120_000);
    await session.execute(ERRORS_SCRIPT);
    const h = hands(session, vault, out);
    for (const { id, name, run } of gestures) {
      const started = Date.now();
      try {
        const note = await run(h);
        record({ id, name, ok: true, ms: Date.now() - started, ...(note ? { note } : {}) });
      } catch (error) {
        record({ id, name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error).slice(0, 600) });
        const picture = await session.screenshot().catch(() => null);
        if (picture) writeFileSync(join(out, `${id}.png`), picture);
        await session.keys(KEY.escape).catch(() => null);
      }
    }
    errors = (await session.execute("return window.__fubGesti ?? [];")) ?? [];
  } catch (error) {
    record({ id: "avvio", name: "l'app parte", ok: false, error: String(error?.message ?? error).slice(0, 600) });
  } finally {
    await session?.close();
    await stopDriver(driver, { graceMs: 5_000, log: console.log });
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  writeFileSync(join(out, "gesti.json"), `${JSON.stringify({ commit: args.commit ?? null, results, errors }, null, 2)}\n`);
  for (const error of errors) console.log(`errore della pagina: ${error.slice(0, 300)}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`gesti: ${results.length - failed}/${results.length} riusciti, ${errors.length} errori della pagina`);
  if (failed || errors.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
