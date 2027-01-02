// **Aprire un testo per scriverlo non lo sposta**, fuori dalle note: il nome
// nella testata, la cella e la linguetta di un foglio, il gruppo e la scheda
// della lavagna. Per le note c'è `cursore-fermo.mjs`. Le celle di una Base sono
// già campi, e non aprono niente; il titolo di una scheda mostra il suo `#`
// quando il cursore ci arriva, come nelle note, e qui si prova il paragrafo.
// I casi di `SCHEDE` aprono una scheda con elenchi, compiti e citazioni, una con
// blocchi di codice e una che mostra una nota coi compiti, e guardano ogni parola
// invece della prima.
//
//     npm run bench:forma                          # tutti, a 1280 e a 700 px
//     node bench/forma-ferma.mjs --only=foglio     # quelli col nome che comincia così (più d'uno con le virgole)
//     node bench/forma-ferma.mjs --larga=700 --light=dark
//
// Per ogni caso si apre il campo col gesto vero e si controlla, a schermo, che:
//
// 1. la prima e l'ultima lettera restino dov'erano, entro `SOGLIA`;
// 2. il carattere resti lo stesso: famiglia, corpo e peso;
// 3. i vicini (ogni altro testo del riquadro) non si muovano;
// 4. con Esc torni tutto com'era.
//
// Nelle schede col codice si guarda anche «Copia codice»: nascosto finché il
// puntatore non è sul blocco, e poi dentro il blocco.
//
// La soglia è quella di `cursore-fermo.mjs`: 2 px, sotto il tratto di una
// lettera e sopra gli arrotondamenti di mezzo pixel.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTPUT, openPage, openStage } from "./stage.mjs";
import { apriNota, fotogrammi } from "./gesti/aiuti.mjs";
import { openBase, openWorkbook } from "./scene/gesti-documenti.mjs";
import { openBoard } from "./scene/gesti-scrittura.mjs";
import { editExcalidraw } from "./scene/gesti-disegno.mjs";

const SOGLIA = 2;
const opzione = (nome) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(`--${nome}=`.length);
const solo = opzione("only")?.split(",");
const larghe = opzione("larga") ? [Number(opzione("larga"))] : [1280, 700];
const luce = opzione("light") ?? "light";
const cartella = join(OUTPUT, "forma-ferma");

const BASE = { scena: openBase, query: "base=1&tipi=1" };
const FOGLIO = { scena: (p) => openWorkbook(p), query: "workbook=1" };
const EXCALIDRAW = { scena: (p) => editExcalidraw(p, "Disegni/Mappa.excalidraw.md"), query: "excalidraw=1" };
const LAVAGNA = { scena: (p) => openBoard(p, "Lavagne/Statistica.canvas"), query: "lavagna=1" };

/// `dove` è l'elemento che si preme, `testo` ciò che ci si legge. `gesti` sono
/// i clic: di serie un doppio clic.
const CASI = [
  { nome: "titolo del foglio", partenza: FOGLIO, dove: ".pane.focus .sheet-title", testo: "Conti" },
  { nome: "foglio testo", partenza: FOGLIO, dove: ".pane.focus .grid-cell-text", testo: "Importo" },
  { nome: "foglio numero", partenza: FOGLIO, dove: ".pane.focus .cell-number:not(.cell-formula) .grid-cell-text", testo: null },
  { nome: "foglio linguetta", partenza: FOGLIO, dove: ".pane.focus .xl-st-name", testo: "Conti" },
  { nome: "lavagna gruppo", partenza: LAVAGNA, dove: ".pane.focus .canvas-group-label", testo: "Media" },
  { nome: "lavagna scheda", partenza: LAVAGNA, dove: ".pane.focus .canvas-card-body *", testo: "Quanto i dati" },
  { nome: "excalidraw testo", partenza: EXCALIDRAW, dove: ".pane.focus .exv-svg text", testo: "Idea" },
];

/// Le misure del testo che si legge, o del campo che ha preso il suo posto.
function misura(page, { dove, testo }, letto = null) {
  return page.evaluate(({ dove, testo, cercato }) => {
    const visibile = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const nodi = (radice) => {
      const giro = document.createTreeWalker(radice, NodeFilter.SHOW_TEXT);
      const trovati = [];
      while (giro.nextNode()) if (giro.currentNode.data.trim() && visibile(giro.currentNode.parentElement)) trovati.push(giro.currentNode);
      return trovati;
    };
    // Un testo disegnato (`<text>`) ha il corpo nelle misure del disegno: si
    // porta a quelle dello schermo, come il campo che lo scrive.
    const carattere = (e) => {
      const s = getComputedStyle(e);
      const scala = e.closest("text")?.getScreenCTM()?.a ?? 1;
      return { famiglia: s.fontFamily, corpo: `${Math.round(parseFloat(s.fontSize) * scala * 100) / 100}px`, peso: s.fontWeight };
    };
    const delNodo = (nodo) => {
      const da = nodo.data.search(/\S/);
      const a = nodo.data.trimEnd().length;
      const r = document.createRange();
      r.setStart(nodo, da); r.setEnd(nodo, a);
      const righe = r.getClientRects();
      const prima = righe[0], ultima = righe[righe.length - 1];
      return { letto: nodo.data.trim(), x: prima.left, fine: ultima.right, y: (prima.top + prima.bottom) / 2, ...carattere(nodo.parentElement) };
    };
    const vicini = (escluso) => nodi(document.querySelector(".pane.focus"))
      .filter((n) => !escluso?.contains(n) && !n.parentElement.closest(".sr-only, [aria-live], .cm-editor"))
      .map((n) => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return { testo: n.data.trim().slice(0, 40), x: b.left, y: b.top }; });
    if (cercato === null) {
      const el = [...document.querySelectorAll(dove)].find((e) => visibile(e) && nodi(e)[0]?.data.includes(testo ?? ""));
      if (!el) return null;
      return { ...delNodo(nodi(el)[0]), vicini: vicini(el) };
    }
    const campo = document.activeElement;
    if (!campo || !campo.matches("input, textarea, [contenteditable='true'], [contenteditable='plaintext-only']")) return { campo: campo?.tagName ?? null };
    if (campo.isContentEditable) {
      const nodo = nodi(campo).find((n) => n.data.trim() === cercato) ?? nodi(campo)[0];
      return nodo ? { ...delNodo(nodo), vicini: vicini(campo) } : { campo: "vuoto" };
    }
    const s = getComputedStyle(campo);
    const r = campo.getBoundingClientRect();
    // La lavagna si guarda ingrandita o rimpicciolita: le misure dello stile si
    // portano alla scala dello schermo.
    const scala = campo.offsetWidth ? r.width / campo.offsetWidth : 1;
    const px = (v) => (parseFloat(v) || 0) * scala;
    const penna = document.createElement("canvas").getContext("2d");
    penna.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    if ("letterSpacing" in penna && s.letterSpacing !== "normal") penna.letterSpacing = s.letterSpacing;
    const letto = campo.value.trim();
    const larga = penna.measureText(s.textTransform === "uppercase" ? letto.toUpperCase() : letto).width * scala;
    const sinistra = r.left + px(s.borderLeftWidth) + px(s.paddingLeft);
    const destra = r.right - px(s.borderRightWidth) - px(s.paddingRight);
    const x = s.textAlign === "right" || s.textAlign === "end" ? destra - larga
      : s.textAlign === "center" ? (sinistra + destra - larga) / 2
      : sinistra - campo.scrollLeft * scala;
    const alto = r.top + px(s.borderTopWidth) + px(s.paddingTop);
    const basso = r.bottom - px(s.borderBottomWidth) - px(s.paddingBottom);
    const riga = campo.tagName === "TEXTAREA" ? alto + px(s.lineHeight) / 2 : (alto + basso) / 2;
    return { letto, x, fine: x + larga, y: riga, ...carattere(campo), vicini: vicini(campo) };
  }, { dove, testo, cercato: letto });
}

const px = (n) => Math.round(n * 10) / 10;

/// I vicini che si sono mossi: gli stessi testi, nello stesso ordine.
function mossi(prima, dopo) {
  const resto = [...dopo];
  const fuori = [];
  for (const v of prima) {
    const lontano = (d) => Math.hypot(d.x - v.x, d.y - v.y);
    // Fra testi uguali è lui il più vicino; nessuno: coperto dal campo, o
    // tolto apposta.
    const d = resto.filter((r) => r.testo === v.testo).sort((a, b) => lontano(a) - lontano(b))[0];
    if (!d || (resto.filter((r) => r.testo === v.testo).length < prima.filter((r) => r.testo === v.testo).length && lontano(d) > SOGLIA)) continue;
    resto.splice(resto.indexOf(d), 1);
    if (Math.abs(d.x - v.x) > SOGLIA || Math.abs(d.y - v.y) > SOGLIA) fuori.push(`«${v.testo}» ${px(d.x - v.x)}, ${px(d.y - v.y)}`);
  }
  return fuori;
}

async function prova(page, base, caso, larga) {
  const difetti = [];
  await apriNota(page, base, luce, { ...caso.partenza, finestra: { width: larga, height: 1000 } });
  if (!await page.evaluate(async () => (await import("/src/theme/loader.ts")).count("pelle") > 0)) throw new Error("la pelle del tema non è montata: guarda src/theme/gate.test.ts");
  const prima = await misura(page, caso);
  if (!prima) return { nome: caso.nome, difetti: [`«${caso.dove}» non si vede`] };
  await page.mouse.dblclick(prima.x + Math.min(12, (prima.fine - prima.x) / 2), prima.y);
  await fotogrammi(page, 20);
  const nome = `${larga}-${caso.nome.replaceAll(" ", "-")}`;
  await page.screenshot({ path: join(cartella, `${nome}.png`) });
  const dopo = await misura(page, caso, prima.letto);
  if (dopo.letto === undefined) return { nome: caso.nome, difetti: [`non si è aperto un campo col testo (${dopo.campo})`] };
  const numeri = { letto: prima.letto, campo: dopo.letto, dx: px(dopo.x - prima.x), dy: px(dopo.y - prima.y) };
  if (Math.abs(numeri.dy) > SOGLIA) difetti.push(`il testo si sposta di ${numeri.dy} px in verticale`);
  if (prima.letto === dopo.letto) {
    numeri.dfine = px(dopo.fine - prima.fine);
    if (Math.abs(numeri.dx) > SOGLIA) difetti.push(`la prima lettera si sposta di ${numeri.dx} px`);
    if (Math.abs(numeri.dfine) > SOGLIA) difetti.push(`l'ultima lettera si sposta di ${numeri.dfine} px`);
  }
  for (const che of ["famiglia", "corpo", "peso"]) if (prima[che] !== dopo[che]) difetti.push(`${che}: ${prima[che]} → ${dopo[che]}`);
  const spostati = mossi(prima.vicini, dopo.vicini);
  if (spostati.length > 0) difetti.push(`${spostati.length} vicini si muovono: ${spostati.slice(0, 3).join("; ")}`);
  await page.keyboard.press("Escape");
  await fotogrammi(page, 20);
  const uscito = await misura(page, caso);
  if (!uscito || uscito.letto !== prima.letto || Math.abs(uscito.x - prima.x) > SOGLIA || Math.abs(uscito.y - prima.y) > SOGLIA) difetti.push("con Esc non torna com'era");
  else if (mossi(prima.vicini, uscito.vicini).length > 0) difetti.push("con Esc i vicini non tornano al loro posto");
  return { nome: caso.nome, difetti, numeri };
}

/// Le schede guardate parola per parola, ognuna con le specie di riga che hanno
/// un rientro o una distanza loro. Il cursore entra nella prima riga, che non ha
/// segni: le altre non hanno ragione di muoversi. Le parole sono tutte diverse:
/// ognuna si ritrova dal suo nome.
const RIGHE = [
  "capo", "a capo semplice", "- voce lunga che non sta tutta sulla riga della scheda e scende", "- altra", "  - dentro", "    1. fondo", "",
  "9. nove", "10. dieci", "", "- [ ] compito che prende anche lui due righe intere, forse tre", "- [x] fatto", "", "- [ ] staccato", "",
  "> citata", "> seguente", ">", "> - elencata", "> - ultima", "", "fine",
].join("\n");

const CODICE = [
  "capo", "", "```js", "const primo = 1;", "", "  rientrata();", "lunghissima(argomento, secondo, terzo, quarto);", "```", "", "dopo il codice un paragrafo che scende sulla riga successiva",
  "```", "attaccato", "```", "sotto", "", "- voce", "", "  ```", "  annidato", "  ```", "", "- altra", "", "> ```", "> citato", "> ```", "",
  "    quattro spazi", "    ancora", "", "# Titolo", "", "~~~", "tilde", "~~~", "", "fine",
].join("\n");

const COMPITI = [
  "capo", "", "- [ ] compito che prende anche lui due righe intere, forse tre", "- [x] fatto", "  - [ ] dentro", "  - puntata", "- [/] mezzo", "",
  "- [ ] staccato", "", "  secondo paragrafo", "", "fine",
].join("\n");
/// Le voci di `COMPITI` come le dà il kernel (`Block::List` in
/// `crates/fub-format-markdown/src/render.rs`): la casella, poi il paragrafo.
const compito = (segno, testo, dopo = "") => `<li class="task" data-task="${segno}"><input type="checkbox" disabled${segno === "x" ? " checked" : ""}><p>${testo}</p>${dopo}</li>`;
const COMPITI_RESI = `<p>capo</p><ul>${compito("", "compito che prende anche lui due righe intere, forse tre")}${
  compito("x", "fatto", `<ul>${compito("", "dentro")}<li><p>puntata</p></li></ul>`)}${compito("/", "mezzo")}${
  compito("", "staccato", "<p>secondo paragrafo</p>")}</ul><p>fine</p>`;

/// `nota`: la scheda mostra una nota, con questa resa del kernel, invece di
/// portare il testo nella lavagna. `clic` è la parola su cui si apre.
const SCHEDE = [
  { nome: "lavagna righe", testo: RIGHE, pronta: "li" },
  { nome: "lavagna codice", testo: CODICE, pronta: "pre" },
  { nome: "lavagna codice dentro", testo: CODICE, pronta: "pre", clic: "primo" },
  { nome: "lavagna codice stretta", testo: CODICE, pronta: "pre", width: 180 },
  { nome: "lavagna nota", testo: COMPITI, pronta: "li.task", nota: COMPITI_RESI },
  { nome: "lavagna nota stretta", testo: COMPITI, pronta: "li.task", nota: COMPITI_RESI, width: 180 },
];
const LETTA = ".pane.focus :is(.canvas-markdown, .canvas-card-note-content)";
const APERTA = ".pane.focus .canvas-card-note:not([hidden]) .cm-content";

/// Dove comincia ogni parola della scheda, letta o aperta.
function parole(page) {
  return page.evaluate(([letta, aperta]) => {
    const radice = document.querySelector(aperta) ?? document.querySelector(letta);
    const giro = document.createTreeWalker(radice, NodeFilter.SHOW_TEXT);
    const viste = {};
    while (giro.nextNode()) if (!giro.currentNode.parentElement.closest("button")) for (const m of giro.currentNode.data.matchAll(/\p{L}{4,}/gu)) {
      const r = document.createRange();
      r.setStart(giro.currentNode, m.index); r.setEnd(giro.currentNode, m.index + m[0].length);
      const b = r.getClientRects()[0];
      if (b) viste[m[0]] ??= { x: b.left, y: (b.top + b.bottom) / 2 };
    }
    return viste;
  }, [LETTA, APERTA]);
}

/// «Copia codice» nella scheda letta: nascosto finché il puntatore non è sul
/// blocco, poi visibile e dentro il blocco, senza spostare il codice.
async function copiaCodice(page, foto) {
  const guarda = () => page.evaluate((letta) => {
    const blocco = document.querySelector(`${letta} pre`);
    const bottone = blocco?.querySelector(".markdown-code-copy");
    if (!bottone) return null;
    const b = bottone.getBoundingClientRect();
    const r = blocco.getBoundingClientRect();
    return {
      opaco: Number(getComputedStyle(bottone).opacity),
      preme: getComputedStyle(bottone).pointerEvents !== "none",
      dentro: b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom,
    };
  }, LETTA);
  const fuori = await guarda();
  if (!fuori) return ["«Copia codice» non c'è"];
  const difetti = fuori.opaco === 0 ? [] : ["«Copia codice» si vede senza il puntatore sul blocco"];
  if (fuori.preme) difetti.push("«Copia codice» prende i clic anche nascosto");
  await page.hover(`${LETTA} pre code`);
  await page.waitForTimeout(300);
  const sopra = await guarda();
  await page.screenshot({ path: join(cartella, `${foto}-copia.png`) });
  if (!sopra.preme) difetti.push("«Copia codice» non si può premere");
  if (sopra.opaco !== 1) difetti.push("«Copia codice» non compare col puntatore sul blocco");
  if (!sopra.dentro) difetti.push("«Copia codice» esce dal blocco");
  await page.mouse.move(2, 2);
  return difetti;
}

async function provaRighe(page, base, { nome, testo, pronta, nota, clic = "capo", width = 300 }, larga) {
  const scheda = nota === undefined ? { type: "text", text: testo } : { type: "file", file: "Compiti.md" };
  const tela = JSON.stringify({ nodes: [{ id: "righe", x: 0, y: 0, width, height: 640, ...scheda }], edges: [] });
  await apriNota(page, base, luce, { query: LAVAGNA.query, finestra: { width: larga, height: 1000 }, scena: async (p) => {
    await p.evaluate(async ({ tela, testo, nota }) => {
      if (nota !== undefined) {
        const { api } = await import("/bench/fake-ipc.ts");
        const chiedi = api.queryIndex;
        api.queryIndex = (domanda, ...resto) => domanda.kind === "render_embed" && domanda.page === "Compiti.md"
          ? Promise.resolve({ kind: "render_embed", value: { doc_id: "Compiti.md", html: nota, parts: [] } })
          : chiedi(domanda, ...resto);
        window.bench.writeFromOutside("Compiti.md", testo);
      }
      window.bench.writeFromOutside("Lavagne/Statistica.canvas", tela);
    }, { tela, testo, nota });
    await openBoard(p, "Lavagne/Statistica.canvas");
    await p.waitForSelector(`${LETTA} ${pronta}`);
  } });
  await fotogrammi(page, 20);
  const foto = `${larga}-${luce}-${nome.replaceAll(" ", "-")}`;
  await page.screenshot({ path: join(cartella, `${foto}-letta.png`) });
  const prima = await parole(page);
  const difetti = pronta === "pre" ? await copiaCodice(page, foto) : [];
  await page.mouse.dblclick(prima[clic].x + 6, prima[clic].y);
  await page.waitForSelector(APERTA);
  await fotogrammi(page, 30);
  await page.screenshot({ path: join(cartella, `${foto}.png`) });
  const dopo = await parole(page);
  for (const [parola, da] of Object.entries(prima)) {
    const a = dopo[parola];
    if (!a) difetti.push(`«${parola}» non si vede più`);
    else if (Math.abs(a.x - da.x) > SOGLIA || Math.abs(a.y - da.y) > SOGLIA) difetti.push(`«${parola}» si sposta di ${px(a.x - da.x)}, ${px(a.y - da.y)}`);
  }
  return { nome, difetti, numeri: { parole: Object.keys(prima).length } };
}

await mkdir(cartella, { recursive: true });
const palco = await openStage({ port: Number(opzione("port") ?? process.env.FUB_BENCH_PORT ?? 1431), watch: false });
const referto = [];
try {
  for (const larga of larghe) {
    const page = await openPage(palco.browser, luce, { clock: false });
    for (const caso of [...CASI, ...SCHEDE]) {
      if (solo && !solo.some((s) => caso.nome.startsWith(s))) continue;
      const esito = await (caso.partenza ? prova(page, palco.base, caso, larga) : provaRighe(page, palco.base, caso, larga))
        .catch((e) => ({ nome: caso.nome, difetti: [`il gesto è fallito: ${String(e).slice(0, 200)}`] }));
      referto.push({ larga, ...esito });
      console.log(`${esito.difetti.length === 0 ? "ok  " : "ROSSO"} ${larga} ${esito.nome}  ${JSON.stringify(esito.numeri ?? {})}`);
      for (const difetto of esito.difetti) console.log(`        ${difetto}`);
    }
    await page.context().close();
  }
} finally {
  await palco.close();
}
await writeFile(join(cartella, "referto.json"), `${JSON.stringify(referto, null, 2)}\n`);
const rossi = referto.filter((r) => r.difetti.length > 0);
console.log(`${referto.length - rossi.length} su ${referto.length} a posto`);
if (rossi.length > 0 || referto.length === 0) process.exit(1);
