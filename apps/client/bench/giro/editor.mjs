// **Il giro, gruppo «editor»** (compiti 12–15): i quattro editor dei file
// degli altri. Una frase in un documento Word, salvata; una formula in un
// foglio Excel che dà il risultato e «Ordina» dal menu «Comandi»; un
// rettangolo in un disegno SVG che finisce nel testo del disegno; una parola
// cercata in un PDF, e la pagina 3.
//
// La forma di un compito e ciò che `giro` e `host` portano sono in
// `bench/giro.mjs`. I compiti stanno sulla stessa pagina, uno dopo l'altro,
// ma ognuno apre il suo file: dipendono l'uno dall'altro soltanto per la
// cartella «Documenti» dell'albero, che il primo apre e l'ultimo trova aperta.
//
// Il Word è quello vero: la lettera del corpus del banco (`?documento=lettera`)
// nel motore dei documenti. Gli altri sono quelli del banco: il disegno è quello dei
// connettori (`?connectors=6`) col motore spento, cioè gli strumenti semplici
// del client; il PDF lo legge pdf.js come nell'app. La cartella di Excel
// (`?workbook=1`) e il manuale in PDF li accende `?giro=editor`
// (`bench/giro-fixture.ts`): il finto della griglia è un registratore, e qui
// risponde alla formula e all'ordine del compito, e a nient'altro. Il giro
// prova perciò la shell e i suoi gesti, non i calcoli del motore: che la
// formula e l'ordine partano come la persona li ha chiesti lo dice il registro
// delle chiamate, che il risultato si veda lo dice la pagina.
//
// Il primo compito carica la pagina con le query del gruppo, come «guasti»: da
// lì il vault riparte com'è nel banco.

/// Le query del gruppo: il Word, la cartella di Excel, il disegno, il PDF.
const QUERY = "documento=lettera&workbook=1&connectors=6&giro=editor";

/// Il Word e la frase che il primo compito ci aggiunge, in fondo al documento.
const WORD = "Documenti/Lettera di prestito.docx";
const WORD_FOLDER = "Documenti";
const FRASE = "Una frase scritta dal giro.";

/// La cartella di Excel, la formula e l'ordine (`giro-fixture.ts`): B2 è 800,
/// B3 −120, B4 la somma; B7 si scrive (la riga 6 è nascosta).
const EXCEL = "Dati/Conti.xlsx";
const EXCEL_FOLDER = "Dati";
const FORMULA = "=B2*12";
const B7 = { row: 6, column: 1 };
const ORDINE = ["Home", "Modifica", "Ordina e filtra"];
const ORDINA = "Ordina dalla Z alla A";

/// Il disegno dei connettori, alla radice del vault.
const DISEGNO = "Connettori.svg";

/// Il manuale in PDF: la parola che si cerca sta soltanto a pagina 3.
const PDF = "Documenti/Manuale di Fub.pdf";
const CERCATA = "segnalibro";
const PAGINE = 4;

function verifica(condizione, messaggio) {
  if (!condizione) throw new Error(messaggio);
}

/// Il salvataggio parte poco dopo l'ultimo gesto: lo si aspetta finito.
async function salvato(pagina) {
  await pagina.waitForFunction(() => document.querySelector("#save-state")?.dataset.state === "salvato", null, {
    timeout: 10_000,
  });
}

/// Apre una cartella dell'albero, se è chiusa.
async function apriCartella(pagina, cartella) {
  const voce = `#file-list li[role="treeitem"][data-path="${cartella}"]`;
  if ((await pagina.getAttribute(voce, "aria-expanded")) !== "true") {
    await pagina.click(`${voce} > .tree-row.folder`);
    await pagina.waitForSelector(`${voce}[aria-expanded="true"]`);
  }
}

/// Apre un file dall'albero con un clic, e aspetta che la sua linguetta sia
/// quella attiva del riquadro a fuoco.
async function apriDallAlbero(pagina, cartella, file) {
  if (cartella !== null) await apriCartella(pagina, cartella);
  await pagina.click(`#file-list .tree-row[data-path="${file}"]`);
  await pagina.waitForSelector(`.pane.focus .sheet-title[data-path="${file}"]`);
}

/// Com'è il documento adesso: la nota grigia in cima al menu ⋯ del foglio
/// (la riga in fondo non dice più lo stato, come nel simulatore). Apre il
/// menu, legge la nota e lo richiude con Esc.
async function bandaDiStato(pagina) {
  await pagina.click(".pane.focus [data-pane-menu]");
  await pagina.waitForSelector("#context-menu");
  const nota = await pagina.evaluate(() => document.querySelector("#context-menu .menu-note")?.textContent ?? "");
  await pagina.keyboard.press("Escape");
  await pagina.waitForSelector("#context-menu", { state: "detached" });
  return nota;
}

/// Aspetta che la nota del menu ⋯ dica ciò che `vale` cerca, rileggendola.
async function aspettaNota(pagina, vale, attesa = 10_000) {
  const fine = Date.now() + attesa;
  let nota = "";
  while (Date.now() < fine) {
    nota = await bandaDiStato(pagina);
    if (vale(nota)) return nota;
    await pagina.waitForTimeout(200);
  }
  throw new Error(`la nota del menu ⋯ dice «${nota}»`);
}

/// Il testo di un documento com'è adesso nel finto host: ciò che c'era prima
/// di un gesto, per confrontarlo dopo.
function leggi(pagina, id) {
  return pagina.evaluate(async (doc) => {
    const { api } = await import("/bench/fake-ipc.ts");
    return (await api.readDocument(doc)).text;
  }, id);
}

/// Le chiamate del finto a `porta` che riguardano `doc` (il primo argomento).
async function chiamateSu(host, porta, doc) {
  return (await host.chiamate(porta)).filter((args) => args[0] === doc);
}

// ---------------------------------------------------------------------------
// Il Word.
// ---------------------------------------------------------------------------

/// Il Word com'è adesso nel finto: la revisione, il testo di ogni paragrafo
/// del corpo, e il nome di ogni parte del pacchetto.
function leggiWord(pagina) {
  return pagina.evaluate(async (doc) => {
    const { api } = await import("/bench/fake-ipc.ts");
    const { revision, bytes } = await api.readPackage(doc, "giro");
    const file = new Uint8Array(bytes);
    const vista = new DataView(file.buffer, file.byteOffset, file.byteLength);
    // L'indice dello zip: il record in fondo, poi una voce per parte.
    let fine = file.length - 22;
    while (fine >= 0 && vista.getUint32(fine, true) !== 0x06054b50) fine -= 1;
    if (fine < 0) throw new Error("il Word salvato non è uno zip");
    const parti = [];
    let documento = null;
    for (let n = vista.getUint16(fine + 10, true), at = vista.getUint32(fine + 16, true); n > 0; n -= 1) {
      const lungo = vista.getUint16(at + 28, true);
      const nome = new TextDecoder().decode(file.subarray(at + 46, at + 46 + lungo));
      parti.push(nome);
      if (nome === "word/document.xml") {
        const locale = vista.getUint32(at + 42, true);
        const da = locale + 30 + vista.getUint16(locale + 26, true) + vista.getUint16(locale + 28, true);
        const dati = file.slice(da, da + vista.getUint32(at + 20, true));
        documento = vista.getUint16(at + 10, true) === 0
          ? new TextDecoder().decode(dati)
          : await new Response(new Blob([dati]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      }
      at += 46 + lungo + vista.getUint16(at + 30, true) + vista.getUint16(at + 32, true);
    }
    if (documento === null) throw new Error("il Word salvato non ha il documento");
    const xml = new DOMParser().parseFromString(documento, "application/xml");
    // Il motore scrive accanto a una casella di testo la copia di riserva per
    // i Word vecchi, con le stesse parole: qui si legge solo la casella.
    for (const riserva of [...xml.getElementsByTagName("mc:Fallback")]) riserva.remove();
    const paragrafi = [...xml.getElementsByTagName("w:p")].map((p) => [...p.getElementsByTagName("w:t")].map((t) => t.textContent).join(""));
    return { revisione: revision, paragrafi, parti };
  }, WORD);
}

/// Il Word prima della frase.
let primaDelWord = null;

const word = {
  id: "word",
  nome: "un documento Word: si scrive una frase, si salva, il finto ha il salvataggio",
  async fai(pagina, giro) {
    await giro.apri(QUERY);
    await pagina.waitForFunction(() => !document.querySelector(".avvio"), null, { timeout: 30_000 });
    primaDelWord = await leggiWord(pagina);
    await apriDallAlbero(pagina, WORD_FOLDER, WORD);
    await pagina.waitForSelector(".pane.focus .dx:not([data-loading]) canvas.dx-tile", { timeout: 120_000 });
    // In fondo al documento, come chi continua a scrivere.
    await pagina.focus(".pane.focus .dx-ime");
    await pagina.keyboard.press("Control+End");
    await pagina.keyboard.type(` ${FRASE}`);
    // La copia per i lettori di schermo ha un paragrafo per riga: la frase può andare a capo.
    await pagina.waitForFunction(
      (frase) => [...document.querySelectorAll(".pane.focus .dx-flow p")].map((p) => p.textContent).join(" ").includes(frase),
      FRASE,
    );
    await pagina.keyboard.press("Control+S");
    await salvato(pagina);
  },
  async controlla(pagina) {
    const ora = await leggiWord(pagina);
    verifica(ora.revisione !== primaDelWord.revisione, "il Word non si è salvato: la revisione nel finto è quella di prima");
    // Il file che si è salvato ha la frase in un paragrafo solo, e gli altri
    // paragrafi sono quelli di prima; nessuna parte del pacchetto si perde.
    const conFrase = ora.paragrafi.filter((p) => p.includes(FRASE));
    verifica(conFrase.length === 1, `la frase è in ${conFrase.length} paragrafi del file salvato, non in uno`);
    const senza = ora.paragrafi.map((p) => p.replace(` ${FRASE}`, ""));
    const prima = primaDelWord.paragrafi;
    const primo = senza.findIndex((p, i) => p !== prima[i]);
    verifica(
      primo < 0 && senza.length === prima.length,
      `il salvataggio ha cambiato altri paragrafi del Word: erano ${prima.length}, sono ${senza.length}; il primo diverso era ${JSON.stringify(prima[primo])}, è ${JSON.stringify(senza[primo])}`,
    );
    const perse = primaDelWord.parti.filter((nome) => !ora.parti.includes(nome));
    verifica(perse.length === 0, `il salvataggio ha perso le parti ${perse.join(", ")}`);
    verifica(!(await pagina.isVisible(".pane.focus .tab.dirty")), "la linguetta del Word si dice ancora non salvata");
  },
};

// ---------------------------------------------------------------------------
// Il foglio Excel.
// ---------------------------------------------------------------------------

/// Il testo di una cella del foglio a fuoco, per riga e colonna da zero.
function cella(pagina, riga, colonna) {
  return pagina.evaluate(
    ([r, c]) => document.querySelector(`.pane.focus .grid-cell[data-row="${r}"][data-column="${c}"]`)?.textContent?.trim() ?? null,
    [riga, colonna],
  );
}

/// Aspetta che una cella mostri `testo`.
async function aspettaCella(pagina, riga, colonna, testo) {
  await pagina.waitForFunction(
    ([r, c, t]) => document.querySelector(`.pane.focus .grid-cell[data-row="${r}"][data-column="${c}"]`)?.textContent?.trim() === t,
    [riga, colonna, testo],
  );
}

/// Il centro di una cella quando sta ferma: la griglia arriva prima della
/// barra multifunzione e dell'avviso sopra di lei, che la spingono in giù.
async function centroDellaCella(pagina, riga, colonna) {
  const centro = await pagina.waitForFunction(
    ([r, c]) => {
      const box = document.querySelector(`.pane.focus .grid-cell[data-row="${r}"][data-column="${c}"]`)?.getBoundingClientRect();
      if (!box) return null;
      const ora = `${box.x},${box.y},${box.width},${box.height}`;
      const prima = window.__giroCella;
      window.__giroCella = ora;
      return prima === ora ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    },
    [riga, colonna],
    { polling: 100 },
  );
  return centro.jsonValue();
}

/// I giornali che la shell ha salvato sulla cartella, letti.
async function giornaliSalvati(host) {
  return (await chiamateSu(host, "writeDocument", EXCEL)).map((args) => JSON.parse(args[1]));
}

const excel = {
  id: "excel",
  nome: "un foglio Excel: una formula dà il risultato; «Ordina» dal menu «Comandi» cambia l'ordine",
  async fai(pagina, giro) {
    await apriDallAlbero(pagina, EXCEL_FOLDER, EXCEL);
    await pagina.waitForSelector('.pane.focus .grid-surface[data-grid-protocol="v2"] [role="gridcell"]');
    await pagina.waitForSelector(".pane.focus .grid-tray .of-sec");
    await aspettaNota(pagina, (nota) => nota.includes("Pronto"));

    // La formula in B7: il clic sulla cella, la formula, Invio.
    const b7 = await centroDellaCella(pagina, B7.row, B7.column);
    await pagina.mouse.click(b7.x, b7.y);
    await pagina.keyboard.type(FORMULA);
    await pagina.keyboard.press("Enter");
    await aspettaCella(pagina, B7.row, B7.column, "9600");
    await salvato(pagina);
    await giro.foto("formula");

    // A2:B3 scelto trascinando, poi «Comandi» › Home › Modifica › Ordina e
    // filtra › «Ordina dalla Z alla A».
    const da = await centroDellaCella(pagina, 1, 0);
    const a = await centroDellaCella(pagina, 2, 1);
    await pagina.mouse.move(da.x, da.y);
    await pagina.mouse.down();
    await pagina.mouse.move(a.x, a.y, { steps: 6 });
    await pagina.mouse.up();
    await pagina.waitForFunction(() => document.querySelectorAll(".pane.focus .grid-cell.selected").length >= 4);
    await pagina.click('.pane.focus .grid-tray [data-c="commands"]');
    await pagina.waitForSelector("#context-menu .menu-items [role^=menuitem]");
    for (const voce of ORDINE) {
      const riga = pagina.locator(".context-menu .menu-items [role^=menuitem]", {
        has: pagina.locator(".menu-label", { hasText: new RegExp(`^${voce}$`) }),
      }).last();
      await riga.click();
      await pagina.waitForSelector(`.context-submenu[aria-label="${voce}"]`);
    }
    await giro.foto("comandi");
    await pagina.locator(`.context-submenu[aria-label="${ORDINE.at(-1)}"] [role^=menuitem]`, { hasText: ORDINA }).click();
    await pagina.waitForSelector("#context-menu", { state: "detached" });
    await aspettaCella(pagina, 1, 0, "Spesa");
    await salvato(pagina);
  },
  async controlla(pagina, host) {
    // La shell ha chiesto la formula com'è stata scritta, nella cella giusta.
    const modifiche = await host.chiamate("applyGridBytes");
    verifica(modifiche.length === 1, `le modifiche chieste al provider sono ${modifiche.length}, non una`);
    const [patch] = modifiche[0][1].patches;
    verifica(
      modifiche[0][1].patches.length === 1 && patch.cell.row === "r6" && patch.cell.column === "c1" && patch.after === FORMULA,
      `la modifica chiesta è ${JSON.stringify(modifiche[0][1].patches)}`,
    );
    // E «Ordina» sull'intervallo scelto: i comandi che la griglia chiede da
    // sé (le funzioni proposte nel menu) non contano.
    const ordini = (await host.chiamate("gridBytesCommand")).filter((args) => args[1].command.id.startsWith("data.sort"));
    verifica(ordini.length === 1, `gli ordini chiesti sono ${ordini.length}, non uno`);
    const { command } = ordini[0][1];
    verifica(
      command.id === "data.sortDescending" && command.selection === "A2:B3",
      `l'ordine chiesto è «${command.id}» su ${command.selection}, non dalla Z alla A su A2:B3`,
    );
    // La pagina: «Spesa» sopra «Affitto» coi loro importi, e le formule che
    // li leggono ricalcolate.
    const viste = [];
    for (const [r, c] of [[1, 0], [1, 1], [2, 0], [2, 1], [3, 1], [B7.row, B7.column]]) viste.push(await cella(pagina, r, c));
    verifica(
      JSON.stringify(viste) === JSON.stringify(["Spesa", "-120", "Affitto", "800", "680", "-1440"]),
      `dopo l'ordine A2, B2, A3, B3, B4 e B7 mostrano ${JSON.stringify(viste)}`,
    );
    // Il salvataggio: il giornale con la formula, poi con l'ordine.
    const giornali = await giornaliSalvati(host);
    const comandi = giornali.flatMap((g) => g.commands ?? []).map((c) => c.id);
    verifica(comandi.includes("range.setValues") && comandi.includes("data.sortDescending"), `i salvataggi della cartella hanno ${JSON.stringify(comandi)}`);
    verifica(!(await pagina.isVisible(".pane.focus .tab.dirty")), "la linguetta della cartella si dice ancora non salvata");
  },
};

// ---------------------------------------------------------------------------
// Il disegno SVG.
// ---------------------------------------------------------------------------

/// Gli id dei rettangoli nel testo del disegno.
function rettangoli(svg) {
  return [...svg.matchAll(/<rect\b[^>]*\bid="([^"]+)"[^>]*>/g)].map((m) => ({ id: m[1], tag: m[0] }));
}

function attributo(tag, nome) {
  const valore = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag)?.[1];
  return valore === undefined ? Number.NaN : Number(valore);
}

/// Il trascinamento del rettangolo, in pixel della pagina, e la scala della
/// pagina del disegno sullo schermo: li guarda `controlla`.
let tratto = null;
/// Il testo del disegno prima del rettangolo.
let primaDelRettangolo = "";

/// Aspetta che la pagina del disegno non si muova più.
async function paginaFerma(pagina) {
  const pagine = pagina.locator(".draw-editor .draw-surface .draw-page");
  let prima = "";
  for (let i = 0; i < 50; i += 1) {
    const ora = JSON.stringify(await pagine.boundingBox());
    if (ora !== "null" && ora === prima) return;
    prima = ora;
    await pagina.waitForTimeout(100);
  }
  throw new Error("la pagina del disegno non sta ferma");
}

/// Aspetta che il testo del disegno nel finto host non sia più `prima`: il
/// salvataggio parte poco dopo il gesto, e fino ad allora dice ancora «salvato».
async function disegnoScritto(pagina, prima) {
  for (let i = 0; i < 100; i += 1) {
    if ((await leggi(pagina, DISEGNO)) !== prima) return;
    await pagina.waitForTimeout(100);
  }
  throw new Error("il rettangolo non arriva nel testo del disegno");
}

const svg = {
  id: "svg",
  nome: "un disegno SVG: il rettangolo fa una forma, e la forma è nel testo del disegno",
  async fai(pagina, giro) {
    primaDelRettangolo = await leggi(pagina, DISEGNO);
    await apriDallAlbero(pagina, null, DISEGNO);
    // Si apre in Visualizzazione, come nel simulatore: si disegna in Modifica.
    await pagina.waitForSelector(".vector-surface .vector-draw", { state: "attached" });
    if (await pagina.$eval(".pane.focus .vector-surface .vector-draw", (d) => d.hidden).catch(() => false)) await pagina.keyboard.press("Control+e");
    await pagina.waitForSelector(".draw-editor .draw-surface");
    // Il disegno è pronto quando la sua pagina sta ferma: l'inquadratura è fatta.
    // La nota del menu ⋯ non conta gli oggetti: con la banda del disegno in
    // vista non ne ripete niente (`status.ts`).
    await paginaFerma(pagina);
    // Lo strumento si prende dalla barra fluttuante: il vassoio si apre sulla
    // scheda della selezione e quel tasto lì non si vede.
    const rettangolo = '.pane.focus [data-fb-id="tool:rectangle"]';
    await pagina.click(`${rettangolo}:visible`);
    await pagina.waitForSelector(`${rettangolo}[aria-pressed="true"]:visible`);
    // Un rettangolo nel bianco della pagina, a destra dei fili.
    const carta = await pagina.locator(".draw-editor .draw-surface .draw-page").boundingBox();
    verifica(carta !== null, "la pagina del disegno non si vede");
    const da = { x: carta.x + carta.width * 0.52, y: carta.y + carta.height * 0.52 };
    const a = { x: carta.x + carta.width * 0.74, y: carta.y + carta.height * 0.8 };
    await pagina.mouse.move(da.x, da.y);
    await pagina.mouse.down();
    await pagina.mouse.move((da.x + a.x) / 2, (da.y + a.y) / 2, { steps: 5 });
    await pagina.mouse.move(a.x, a.y, { steps: 5 });
    await pagina.mouse.up();
    await disegnoScritto(pagina, primaDelRettangolo);
    await salvato(pagina);
    // La pagina sullo schermo è larga quanto il `viewBox` del disegno, alla
    // scala dello zoom.
    const viewBox = /\bviewBox="[-\d.]+ [-\d.]+ ([\d.]+) /.exec(primaDelRettangolo);
    verifica(viewBox !== null, "il disegno non ha un viewBox");
    tratto = { larghezza: a.x - da.x, altezza: a.y - da.y, scala: carta.width / Number(viewBox[1]) };
  },
  async controlla(pagina, host) {
    const ora = await host.testo(DISEGNO);
    const scritture = await chiamateSu(host, "writeDocument", DISEGNO);
    verifica(scritture.length > 0, "il disegno non si è salvato: nessuna scrittura nel finto");
    verifica(scritture.at(-1)[1] === ora, "il disegno nel finto non è quello dell'ultimo salvataggio");
    const prima = new Set(rettangoli(primaDelRettangolo).map((r) => r.id));
    const nuovi = rettangoli(ora).filter((r) => !prima.has(r.id));
    verifica(nuovi.length === 1, `nel testo del disegno ci sono ${nuovi.length} rettangoli nuovi, non uno`);
    const [nuovo] = nuovi;
    const larghezza = attributo(nuovo.tag, "width");
    const altezza = attributo(nuovo.tag, "height");
    const attesa = { larghezza: tratto.larghezza / tratto.scala, altezza: tratto.altezza / tratto.scala };
    verifica(
      Math.abs(larghezza - attesa.larghezza) < attesa.larghezza * 0.05 && Math.abs(altezza - attesa.altezza) < attesa.altezza * 0.05,
      `il rettangolo è ${larghezza} × ${altezza}, il trascinamento ${attesa.larghezza.toFixed(0)} × ${attesa.altezza.toFixed(0)}`,
    );
    // Ciò che c'era resta: le forme di prima e la pagina.
    const perse = [...prima].filter((id) => !rettangoli(ora).some((r) => r.id === id));
    verifica(perse.length === 0, `il salvataggio ha perso i rettangoli ${perse.join(", ")}`);
    const banda = await bandaDiStato(pagina);
    verifica(banda.includes("Salvato"), `la nota del menu ⋯ dice «${banda.replace(/\s+/g, " ")}»`);
  },
};

// ---------------------------------------------------------------------------
// Il PDF.
// ---------------------------------------------------------------------------

/// Il contatore dei risultati della ricerca nella nuova barra PDF.
function risultatiDelPdf(pagina) {
  return pagina.evaluate(() => document.querySelector(".pane.focus .pdv-hits:not([hidden])")?.textContent?.trim() ?? "");
}

/// La pagina che il visore dice di mostrare, disegnata.
async function aspettaPagina(pagina, numero) {
  await pagina.waitForFunction(
    ([n, tot]) => {
      const inp = document.querySelector(".pane.focus .pdv-pg input");
      const totEl = document.querySelector(".pane.focus .pdv-pg span");
      const pageEl = document.querySelector(`.pane.focus .pdv-page[data-n="${n}"]`);
      return inp?.value === String(n) && totEl?.textContent?.includes(String(tot)) && (pageEl?.querySelector("canvas.pdv-base")?.width ?? 0) > 0;
    },
    [numero, PAGINE],
  );
}

const pdf = {
  id: "pdf",
  nome: "un PDF: la ricerca trova una parola, si va a pagina 3",
  async fai(pagina, giro) {
    await apriDallAlbero(pagina, WORD_FOLDER, PDF);
    // Il PDF è pronto quando la prima pagina è disegnata e il contatore è pronto.
    await aspettaPagina(pagina, 1);
    await pagina.click(".pane.focus .pdv-find input");
    await pagina.keyboard.type(CERCATA);
    await pagina.waitForFunction(() => {
      const el = document.querySelector(".pane.focus .pdv-hits:not([hidden])");
      return Boolean(el && el.textContent && el.textContent.trim().length > 0);
    });
    const trovata = await risultatiDelPdf(pagina);
    verifica(trovata === "1 di 1", `cercando «${CERCATA}» il visore dice «${trovata}»`);
    await giro.foto("ricerca");
    // La ricerca porta già alla pagina della prima corrispondenza (pagina 3).
    await aspettaPagina(pagina, 3);
  },
  async controlla(pagina) {
    const banda = await bandaDiStato(pagina);
    verifica(banda.toLowerCase().includes(`pagina 3 di ${PAGINE}`), `la nota del menu ⋯ dice «${banda.replace(/\s+/g, " ")}»`);
    // La parola cercata resta nel campo.
    const campo = await pagina.inputValue(".pane.focus .pdv-find input");
    verifica(campo === CERCATA, `il campo della ricerca dice «${campo}»`);
  },
};

export const editor = {
  id: "editor",
  nome: "i quattro editor dei file degli altri",
  // Il primo compito carica la pagina da sé, con le query del gruppo.
  prepara: async () => {},
  compiti: [word, excel, svg, pdf],
};
