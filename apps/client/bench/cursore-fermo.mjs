// **Il cursore sta dove si è cliccato**: per ogni elemento che la Scrittura
// rende, un clic vero su una lettera precisa, e poi i numeri.
//
//     npm run bench:cursore                         # tutti, a 1280 e a 700 px
//     node bench/cursore-fermo.mjs --only=riquadro  # quelli col nome che comincia così (più d'uno con le virgole)
//     node bench/cursore-fermo.mjs --larga=700
//
// Un elemento aperto resta lo stesso elemento: entrando compaiono i segni, e
// cornice, carattere, interlinea e testo restano dove sono. Per ogni caso
// (`cursore-fermo-casi.mjs`) si controlla che:
//
// 1. il cursore finisca sulla lettera cliccata, e si veda lì accanto;
// 2. la lettera non si sia mossa più di `SOGLIA`. In orizzontale si toglie la
//    larghezza dei segni comparsi prima di lei sulla stessa riga: `**` occupa
//    il suo posto, e il testo dopo scorre di tanto e non di più;
// 3. la cornice dell'elemento sia la stessa (`cornice`);
// 4. la lettera battuta compaia accanto a quella cliccata, a schermo e nel
//    file, e il resto del file non cambi;
// 5. uscendo la nota torni com'era, riga per riga;
// 6. entrando e uscendo con le frecce il cursore passi per l'elemento, si veda
//    sempre, e il testo sopra non si muova.
//
// La soglia è 2 px: meno del tratto di una lettera del testo (circa 9 px di
// larghezza, 28 di interlinea), sotto quanto un occhio vede muoversi, sopra gli
// arrotondamenti di mezzo pixel dei bordi e delle righe miste.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTPUT, openPage, openStage } from "./stage.mjs";
import { apriNota, fotogrammi } from "./gesti/aiuti.mjs";
import { CASI } from "./cursore-fermo-casi.mjs";

const SOGLIA = 2;
// Lo spazio sotto una resa che resta accanto alla sorgente: il suo respiro può
// cambiare un poco, mai di una riga vuota.
const VUOTO = 8;
const SOPRA = "Il paragrafo sopra.";
const SOTTO = "Il paragrafo di fondo.";
const opzione = (nome) => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(`--${nome}=`.length);
const solo = opzione("only")?.split(",");
const larghe = opzione("larga") ? [Number(opzione("larga"))] : [1280, 700];
const luce = opzione("light") ?? "light";
const cartella = join(OUTPUT, "cursore-fermo");

const intero = (caso) => caso.capo ? `${caso.testo}\n\n${SOPRA}\n\n${SOTTO}` : `${SOPRA}\n\n${caso.testo}\n\n${SOTTO}`;

/// Mette nella nota il testo del caso, col cursore in fondo, fuori
/// dall'elemento, e aspetta che la pagina stia ferma.
async function prepara(page, caso) {
  await page.evaluate(async ({ testo, fine }) => {
    const { findTextEditorOrThrow } = await import("/src/editors/text/test-support.ts");
    const view = findTextEditorOrThrow(document.querySelector(".pane.focus .pane-editor .cm-editor").parentElement);
    window.__cursore = view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: testo }, selection: { anchor: fine } });
    view.scrollDOM.scrollTop = 0;
    view.focus();
  }, { testo: intero(caso), fine: intero(caso).length });
  if (caso.aspetta) await page.waitForSelector(caso.aspetta, { timeout: 15_000 });
  // «1 commento» sotto il titolo arriva o se ne va poco dopo il testo, e può
  // mandare a capo la sua riga: contato prima, non sposta la nota a metà misura.
  await page.waitForFunction((atteso) => (document.querySelector(".pane.focus .note-fact-comments") !== null) === atteso, caso.testo.includes("{>>"), { timeout: 15_000 });
  await ferma(page);
}

/// Aspetta che le righe della nota non si muovano più.
async function ferma(page) {
  await page.evaluate(() => new Promise((fatto) => {
    let prima = "";
    let uguali = 0;
    const inizio = performance.now();
    const guarda = () => {
      const ora = [...document.querySelectorAll(".pane.focus .cm-content > *")].map((e) => { const r = e.getBoundingClientRect(); return `${r.top},${r.height}`; }).join("|");
      // Un'immagine che si sta caricando tiene ferma la pagina solo per ora.
      const carica = [...document.querySelectorAll(".pane.focus .cm-content img")].some((img) => !img.complete);
      uguali = ora === prima && !carica ? uguali + 1 : 0;
      prima = ora;
      const passati = performance.now() - inizio;
      if ((uguali >= 6 && passati > 160) || passati > 4_000) fatto();
      else requestAnimationFrame(guarda);
    };
    guarda();
  }));
}

/// Ciò che si misura: la lettera `k` di `ago`, i segni a vista che la
/// precedono sulla sua riga dello schermo, la cornice, il cursore, le righe.
function misura(page, { ago, k = 2, cornice, nascosto }, quale) {
  return page.evaluate(({ ago, k, cornice, nascosto, sotto }) => {
    const view = window.__cursore;
    const radice = view.contentDOM;
    const trova = (testo, dopo) => {
      const giro = document.createTreeWalker(radice, NodeFilter.SHOW_TEXT);
      for (let nodo = giro.nextNode(); nodo; nodo = giro.nextNode()) {
        const i = nodo.data.indexOf(testo);
        if (i === -1 || nodo.parentElement.closest(".cm-fub-link-tooltip")) continue;
        const tratto = document.createRange();
        tratto.setStart(nodo, i + dopo);
        tratto.setEnd(nodo, i + dopo + 1);
        const r = tratto.getClientRects()[0];
        if (r && r.width > 0) return { x: r.left, y: r.top, w: r.width, h: r.height, nodo };
      }
      return null;
    };
    const largo = (nodo, da, quanti) => {
      const tratto = document.createRange();
      tratto.setStart(nodo, da);
      tratto.setEnd(nodo, da + quanti);
      return tratto.getBoundingClientRect().width;
    };
    const lettera = ago ? trova(ago, k) : null;
    let segni = 0;
    if (lettera) {
      // La larghezza dei soli segni (il `>` sta nel rientro, e non ne ha): quelli con la classe dei segni a vista,
      // sulla stessa riga dello schermo e prima della lettera. Lo spazio che
      // chiude `## ` è un segno anche lui; il bersaglio di `[[nota|alias]]`,
      // che a riposo non si legge, lo nomina il caso (`nascosto`).
      const riga = lettera.nodo.parentElement.closest(".cm-line");
      for (const segno of riga?.querySelectorAll(".cm-fub-near") ?? []) {
        if (segno.parentElement.closest(".cm-fub-near")) continue;
        for (const r of segno.getClientRects()) {
          if (r.right <= lettera.x + 1 && Math.abs(r.top + r.height / 2 - lettera.y - lettera.h / 2) < lettera.h / 2) segni += r.width;
        }
        if (/^(#+|\[!.*\][+-]?)$/.test(segno.textContent)) {
          const giro = document.createTreeWalker(riga, NodeFilter.SHOW_TEXT);
          let ultimo = segno;
          while (ultimo.lastChild) ultimo = ultimo.lastChild;
          giro.currentNode = ultimo;
          const dopo = giro.nextNode();
          if (dopo?.data.startsWith(" ")) segni += largo(dopo, 0, 1);
        }
      }
      const coperto = nascosto && trova(nascosto, 0);
      if (coperto) segni += largo(coperto.nodo, coperto.nodo.data.indexOf(nascosto), nascosto.length);
    }
    const pezzi = cornice ? [...radice.querySelectorAll(cornice)] : [];
    const quadri = pezzi.map((e) => e.getBoundingClientRect());
    const testa = view.state.selection.main.head;
    const c = view.coordsAtPos(testa, view.state.selection.main.assoc || 1);
    const fondo = trova(sotto, 0);
    return {
      lettera: lettera && { x: lettera.x, y: lettera.y, w: lettera.w, h: lettera.h, stile: (() => { const s = getComputedStyle(lettera.nodo.parentElement); return `${s.fontFamily.slice(0, 24)} ${s.fontSize} ${s.fontWeight} ${s.fontStyle} ${s.color}`; })() },
      segni,
      cornice: quadri.length === 0 ? null : {
        sinistra: Math.min(...quadri.map((q) => q.left)), destra: Math.max(...quadri.map((q) => q.right)),
        alto: Math.min(...quadri.map((q) => q.top)), basso: Math.max(...quadri.map((q) => q.bottom)),
        fondo: getComputedStyle(pezzi[0]).backgroundColor,
      },
      cursore: c && { x: c.left, y: c.top, h: c.bottom - c.top },
      testa, riga: view.state.doc.lineAt(testa).number,
      testo: view.state.doc.toString(),
      fondo: fondo?.y ?? null,
      righe: [...radice.children].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.top)}+${Math.round(r.height)}`; }).join(" "),
    };
  }, { ago, k, cornice: cornice?.[quale], nascosto, sotto: SOTTO });
}

const px = (n) => Math.round(n * 10) / 10;

/// La lettera `k` di un campo di testo: un campo non ha nodi da misurare, e
/// la sua lettera sta dove comincia il testo più la larghezza di chi la precede.
function nelCampo(page, k, h) {
  return page.evaluate(({ k, h }) => {
    const campo = document.activeElement;
    if (campo?.value === undefined) return null;
    const s = getComputedStyle(campo);
    const r = campo.getBoundingClientRect();
    const penna = document.createElement("canvas").getContext("2d");
    penna.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    // Un campo di una riga la tiene a metà; uno di più righe comincia in alto.
    const riga = campo.tagName === "INPUT" ? campo.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) : parseFloat(s.lineHeight) || h;
    return {
      x: r.left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft) + penna.measureText(campo.value.slice(0, k)).width,
      y: r.top + parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop) + (riga - h) / 2, w: 1, h,
      stile: `${s.fontFamily.slice(0, 24)} ${s.fontSize} ${s.fontWeight} ${s.fontStyle} ${s.color}`,
    };
  }, { k, h });
}

/// Una cella: il clic la sceglie, il doppio clic ci scrive dentro. Un campo
/// (una proprietà) si apre col primo clic. Il cursore è quello della pagina,
/// perché cella e campo hanno il loro piccolo editor.
async function nellaCella(page, { ago, k = 2, campo }, prima, punto) {
  const difetti = [];
  if (!campo) await page.mouse.dblclick(punto.x, punto.y);
  await page.mouse.move(2, 2);
  await ferma(page);
  const aperta = await misura(page, { ago, k }, 1);
  if (!aperta.lettera) aperta.lettera = await nelCampo(page, k, prima.lettera.h);
  if (!aperta.lettera) return [`«${ago}» non si vede più nella cella aperta`];
  const [dx, dy] = [aperta.lettera.x - prima.lettera.x, aperta.lettera.y - prima.lettera.y];
  if (Math.abs(dx) > SOGLIA || Math.abs(dy) > SOGLIA) difetti.push(`nella cella aperta la lettera si sposta di ${px(dx)},${px(dy)} px`);
  if (aperta.lettera.stile !== prima.lettera.stile) difetti.push(`nella cella aperta la lettera cambia carattere: ${prima.lettera.stile} → ${aperta.lettera.stile}`);
  await page.keyboard.type("q");
  await ferma(page);
  const scritta = await page.evaluate(() => document.activeElement?.value ?? document.activeElement?.textContent ?? "");
  const attesa = `${ago.slice(0, k)}q${ago.slice(k)}`;
  if (!scritta.includes(attesa)) difetti.push(`la lettera battuta non è dove doveva (${scritta.slice(0, 40)} invece di ${attesa})`);
  await page.keyboard.press("Escape");
  await ferma(page);
  return difetti;
}

async function prova(page, caso, difetti) {
  const no = (vero, frase) => { if (!vero) difetti.push(frase); };
  const { k = 2 } = caso;
  await prepara(page, caso);
  const prima = await misura(page, caso, 0);
  const inizio = prima.testo.indexOf(caso.testo);
  const fine = inizio + caso.testo.length;
  let punto;
  let resto = null;
  if (caso.clicSu) {
    const r = await page.locator(caso.clicSu).first().boundingBox();
    punto = { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 200) };
    if (caso.resta) resto = await page.locator(caso.resta).first().boundingBox();
  } else {
    if (!prima.lettera) return { nome: caso.nome, difetti: [`«${caso.ago}» a riposo non si vede`] };
    punto = { x: prima.lettera.x + prima.lettera.w * 0.25, y: prima.lettera.y + prima.lettera.h / 2 };
  }
  const scatto = (quando) => page.screenshot({ path: join(cartella, `${caso.nome.replace(/\W+/g, "-")}-${page.viewportSize().width}-${quando}.png`), clip: { x: 0, y: 0, width: page.viewportSize().width, height: 560 } });
  await scatto("a-riposo");
  await page.mouse.click(punto.x, punto.y, { clickCount: caso.clic ?? 1 });
  await page.mouse.move(2, 2);
  await ferma(page);
  const dopo = await misura(page, caso, 1);
  const numeri = {};
  if (caso.cella || caso.campo) {
    difetti.push(...await nellaCella(page, caso, prima, punto));
  } else if (caso.ago) {
    const atteso = prima.testo.indexOf(caso.ago) + k;
    no(dopo.testa === atteso, `il cursore è a ${dopo.testa - atteso} caratteri dalla lettera cliccata`);
  } else {
    no(dopo.testa >= inizio && dopo.testa <= fine, "il cursore non è dentro l'elemento");
    no(dopo.cursore && Math.abs(dopo.cursore.y - punto.y) < 400, "il cursore è lontano dal punto cliccato");
  }
  if (caso.ago && !caso.campo) {
    no(dopo.lettera !== null, `«${caso.ago}» non si vede più`);
    if (dopo.lettera) {
      const dx = dopo.lettera.x - prima.lettera.x - dopo.segni + prima.segni;
      const dy = dopo.lettera.y - prima.lettera.y;
      Object.assign(numeri, { dx: px(dx), dy: px(dy), segni: px(dopo.segni) });
      if (!caso.sorgente) {
        // Una riga che i segni mandano a capo sposta la lettera: si guarda
        // allora che il cursore la segua (sopra), non quanto si è mossa.
        const aCapo = dopo.segni > 0 && Math.abs(dy) > SOGLIA && caso.testo.length > 120;
        no(aCapo || Math.abs(dx) <= SOGLIA, `la lettera si è spostata di ${px(dx)} px di lato (tolti i segni)`);
        no(aCapo || Math.abs(dy) <= SOGLIA, `la lettera si è spostata di ${px(dy)} px in altezza`);
        no(dopo.lettera.stile === prima.lettera.stile, `la lettera cambia carattere: ${prima.lettera.stile} → ${dopo.lettera.stile}`);
      }
      if (!caso.cella && dopo.cursore) {
        no(Math.abs(dopo.cursore.x - dopo.lettera.x) <= 3 && dopo.cursore.y < dopo.lettera.y + dopo.lettera.h && dopo.cursore.y + dopo.cursore.h > dopo.lettera.y, "il cursore non si vede accanto alla lettera");
      }
    }
  }
  if (caso.cornice) {
    no(prima.cornice && dopo.cornice, "la cornice manca");
    if (prima.cornice && dopo.cornice) {
      for (const lato of ["sinistra", "destra", "alto", "basso"]) {
        const d = px(dopo.cornice[lato] - prima.cornice[lato]);
        no(Math.abs(d) <= (lato === "basso" ? caso.sotto ?? SOGLIA : SOGLIA), `la cornice si sposta di ${d} px (${lato})`);
      }
      no(prima.cornice.fondo === dopo.cornice.fondo, `la cornice cambia fondo: ${prima.cornice.fondo} → ${dopo.cornice.fondo}`);
    }
  }
  if (resto) {
    const ora = await page.locator(caso.resta).first().boundingBox().catch(() => null);
    no(ora, "la resa accanto alla sorgente non c'è");
    if (ora) {
      numeri.resa = `${px(ora.x - resto.x)},${px(ora.y - resto.y)}`;
      no(Math.abs(ora.x - resto.x) <= SOGLIA, `la resa si sposta di ${px(ora.x - resto.x)} px di lato`);
      if (prima.fondo !== null && dopo.fondo !== null) {
        numeri.vuoto = px(dopo.fondo - ora.y - ora.height - (prima.fondo - resto.y - resto.height));
        no(Math.abs(numeri.vuoto) <= (caso.vuoto ?? VUOTO), `lo spazio fra la resa e il testo sotto cambia di ${numeri.vuoto} px`);
      }
    }
  }
  numeri.sotto = dopo.fondo === null || prima.fondo === null ? null : px(dopo.fondo - prima.fondo);
  if (!caso.sorgente) no(Math.abs(numeri.sotto ?? 0) <= (caso.sotto ?? SOGLIA), `il testo sotto si sposta di ${numeri.sotto} px`);
  await scatto("aperto");

  // La lettera battuta.
  if (!caso.cella && !caso.campo) {
    await page.keyboard.type("q");
    await ferma(page);
    const battuta = await misura(page, { ...caso, ago: caso.ago ? `${caso.ago.slice(0, k)}q` : null, k }, 1);
    const attesoTesto = `${prima.testo.slice(0, dopo.testa)}q${prima.testo.slice(dopo.testa)}`;
    no(battuta.testo === attesoTesto, "la lettera battuta non è finita dove stava il cursore, o il file è cambiato altrove");
    if (caso.ago && !caso.sorgente && dopo.lettera) {
      no(battuta.lettera && Math.abs(battuta.lettera.x - dopo.lettera.x) <= SOGLIA && Math.abs(battuta.lettera.y - dopo.lettera.y) <= SOGLIA, "la lettera battuta non compare dove si è cliccato");
    }
    await page.keyboard.press("Control+z");
    await ferma(page);
  }

  // Uscendo, tutto com'era.
  await page.evaluate(() => { const v = window.__cursore; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); });
  if (caso.aspetta) await page.waitForSelector(caso.aspetta, { timeout: 15_000 });
  await ferma(page);
  const fuori = await misura(page, caso, 0);
  no(fuori.testo === prima.testo, "dopo annulla e uscita il file non è quello di prima");
  no(fuori.righe === prima.righe, `uscendo la nota non torna com'era: ${prima.righe} → ${fuori.righe}`);

  // Le frecce: giù dal paragrafo sopra fino a quello sotto, e ritorno.
  if (!caso.cella && !caso.campo) {
    for (const [tasto, da, verso] of [["ArrowDown", SOPRA.length, 1], ["ArrowUp", prima.testo.length, -1]]) {
      await page.evaluate((at) => { const v = window.__cursore; v.dispatch({ selection: { anchor: at } }); v.focus(); }, da);
      await ferma(page);
      let testa = da;
      let dentro = false;
      let arrivato = false;
      for (let passo = 0; passo < 24 && !arrivato; passo++) {
        await page.keyboard.press(tasto);
        await fotogrammi(page, 3);
        const ora = await misura(page, caso, 1);
        if (ora.testa === testa || (ora.testa - testa) * verso < 0) { difetti.push(`${tasto}: il cursore si ferma o torna indietro a ${ora.testa} (da ${testa})`); break; }
        if (!ora.cursore || ora.cursore.h < 8) difetti.push(`${tasto}: il cursore non si vede a ${ora.testa}`);
        testa = ora.testa;
        if (testa >= inizio && testa <= fine) dentro = true;
        arrivato = verso === 1 ? testa > fine + 1 : testa < inizio - 1;
      }
      no(dentro, `${tasto}: il cursore salta l'elemento`);
    }
  }
  return { nome: caso.nome, difetti, numeri };
}

await mkdir(cartella, { recursive: true });
const palco = await openStage({ port: Number(opzione("port") ?? process.env.FUB_BENCH_PORT ?? 1431), watch: false });
const referto = [];
try {
  for (const larga of larghe) {
    const page = await openPage(palco.browser, luce, { clock: false });
    await apriNota(page, palco.base, luce, { testo: `${SOPRA}\n\n${SOTTO}§`, finestra: { width: larga, height: 1000 }, query: "properties=0" });
    // Una pelle rifiutata lascia la pagina in piedi con altre misure: i numeri
    // non direbbero niente dell'aspetto vero.
    if (!await page.evaluate(async () => (await import("/src/theme/loader.ts")).count("pelle") > 0)) throw new Error("la pelle del tema non è montata: guarda src/theme/gate.test.ts");
    for (const caso of CASI) {
      if (solo && !solo.some((s) => caso.nome.startsWith(s))) continue;
      let esito;
      const difetti = [];
      try {
        esito = await prova(page, caso, difetti);
      } catch (e) {
        esito = { nome: caso.nome, difetti: [...difetti, `il gesto è fallito: ${String(e).slice(0, 200)}`] };
      }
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
