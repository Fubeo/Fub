// **L'estrazione dei valori attesi dal prototipo.** A mano, fuori dalla CI.
//
//     node bench/conformita/estrai.mjs editor
//     node bench/conformita/estrai.mjs editor --rev=origin/piano/editor-completo
//
// Il prototipo non sta in `main`: sta sul ramo del suo piano (`PROTOTIPO.ramo`
// nella mappa). Questo script lo prende da git alla revisione `--rev` (per
// difetto `origin/<ramo>`, quindi prima `git fetch`), lo apre in Playwright,
// lo porta in ogni stato della mappa coi suoi pulsanti (luce, larghezza, moto
// ridotto) e con il `prepara` della vista, legge gli stili calcolati di ogni
// pezzo e scrive `bench/conformita/<prototipo>.json`. Quel file è generato:
// la sua intestazione dice il comando, il ramo, il commit e il file sorgente,
// e non si modifica a mano.
//
// Un selettore che nel prototipo non trova un elemento visibile ferma
// l'estrazione: la mappa è sbagliata, e un valore atteso mancante sarebbe un
// confronto che non si fa.
//
// Ogni passo ha un tempo massimo (`LIMITE_PASSO_MS`): un passo che non
// finisce ferma l'estrazione con un errore che dice vista, stato e passo,
// invece di lasciarla appesa. Una riga per vista e stato dice a che punto è.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { CONTESTO_DI_BASE, espandi, espressioniFub, sentinelle, traduzioneDi, validaTraduzioni } from "./confronto.mjs";
import { gesto, leggi, riposo } from "./leggi.mjs";
import { apriPrototipo } from "./servi.mjs";

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));

/// La finestra del browser del prototipo: abbastanza larga perché la misura
/// «piena» del riquadro `#win` non scenda sotto le soglie dei suoi
/// `@container` (1180 px, l'ispettore).
const FINESTRA_PROTOTIPO = { width: 1680, height: 1000 };

/// Il tempo massimo di un passo dell'estrazione (aprire il prototipo,
/// scegliere luce e larghezza, preparare la vista, leggere un pezzo). Un
/// passo sano dura pochi secondi anche a PC carico; i passi di Playwright
/// hanno già i loro 30 s, ma un `page.evaluate` che aspetta una promessa
/// della pagina non ne ha nessuno, e senza questo limite l'estrazione resta
/// appesa senza dire dove.
const LIMITE_PASSO_MS = 120_000;

/// Fa `lavoro()` entro `LIMITE_PASSO_MS`, o lancia un errore che dice dove si
/// è fermata l'estrazione.
async function entro(dove, lavoro) {
  let timer;
  const scaduto = new Promise((_, rifiuta) => {
    timer = setTimeout(
      () => rifiuta(new Error(`estrazione ferma da ${LIMITE_PASSO_MS / 1000} s: ${dove}`)),
      LIMITE_PASSO_MS,
    );
  });
  try {
    return await Promise.race([lavoro(), scaduto]);
  } finally {
    clearTimeout(timer);
  }
}

const [nome, ...opzioni] = process.argv.slice(2);
if (!nome || nome.startsWith("--")) {
  console.error("uso: node bench/conformita/estrai.mjs <prototipo> [--rev=<revisione git>] [--paralleli=<n>]");
  process.exit(2);
}
const mappa = await import(pathToFileURL(here(`./mappa-${nome}.mjs`)).href);
const { PROTOTIPO, STATI, VISTE, PEZZI, TRADUZIONI } = mappa;
const erroriTraduzioni = validaTraduzioni(TRADUZIONI, PEZZI);
if (erroriTraduzioni.length) {
  for (const e of erroriTraduzioni) console.error(`TRADUZIONI: ${e}`);
  process.exit(2);
}
const rev = opzioni.find((o) => o.startsWith("--rev="))?.slice("--rev=".length) ?? `origin/${PROTOTIPO.ramo}`;
/// Quanti giri (una vista in uno stato) si leggono insieme, ognuno nel suo
/// contesto del browser: 314 giri da 2 s l'uno, uno alla volta, fanno più di
/// 10 minuti senza che niente si veda muovere (controllo del 2026-11-29).
const paralleli = Number(opzioni.find((o) => o.startsWith("--paralleli="))?.slice("--paralleli=".length) ?? 4);
if (!Number.isInteger(paralleli) || paralleli < 1) {
  console.error("--paralleli=<n>: un intero da 1 in su");
  process.exit(2);
}
/// Dove stanno i selettori del prototipo: dentro `#win` di default, o dentro
/// lo schermo di `PROTOTIPO.radice` (un `<iframe>` con un suo documento).
const radiceSchermo = PROTOTIPO.radice ?? "#win";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", cwd: here(".") }).trim();
/// La radice del repository: `git archive` legge i percorsi da lì.
const radice = git("rev-parse", "--show-toplevel");
const commit = git("rev-parse", `${rev}^{commit}`);
const cartella = PROTOTIPO.file.split("/")[0];
const temp = await mkdtemp(join(tmpdir(), "fub-conformita-"));

/// Aspetta che la finestra del prototipo arrivi alla larghezza scelta, poi le
/// fa rifare le misure. `.win` scorre sulla sua `max-width` per 0,28 s anche
/// col moto ridotto (le sue regole spengono le transizioni di `.win *`, non
/// della finestra stessa), e il prototipo calcola alcune misure in JS dalla
/// larghezza del momento: l'altezza della lavagna (`renderCv`, 300 px per
/// larghezza/720) si ricalcola solo a un `resize` o a un `renderMargin`.
/// Letta a metà corsa, `schede.lavagna.zona` a 700 px veniva 279 o 260 px
/// secondo il momento; a larghezza ferma è 224 (controllo del 2026-11-28).
async function larghezzaFerma(page) {
  await page.evaluate(async (radice) => {
    const win = document.querySelector(radice);
    if (!win) return;
    // Lo stile calcolato fa partire la transizione, se non è ancora partita.
    void getComputedStyle(win).maxWidth;
    await Promise.all(win.getAnimations().map((a) => a.finished.catch(() => null)));
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, radiceSchermo);
}

/// Aspetta che nel prototipo non scorra più niente: animazioni d'entrata e
/// transizioni dei passaggi del mouse cambiano proprio gli stili che si
/// leggono.
async function fermo(page) {
  await page.evaluate(async () => {
    const vive = document.getAnimations().filter((a) => a.playState === "running");
    await Promise.race([
      Promise.all(vive.map((a) => a.finished.catch(() => null))),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

try {
  // `git archive` della sola cartella del prototipo, scompattata in una
  // cartella temporanea: il file si apre da lì con le sue risorse vicine.
  const tar = execFileSync("git", ["archive", commit, cartella], { cwd: radice, maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", temp], { input: tar });
  const sorgente = join(temp, PROTOTIPO.file);
  const raw = await readFile(sorgente);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  // Un prototipo aperto via `file://` senza `<meta charset>` viene letto da
  // Chromium come Latin-1 e rompe le espressioni regolari con caratteri UTF-8.
  if (!/charset\s*=/i.test(raw.subarray(0, 1024).toString("utf8"))) {
    await writeFile(sorgente, Buffer.concat([Buffer.from('<meta charset="utf-8">\n'), raw]));
  }

  const browser = await chromium.launch({
    args: ["--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb"],
  });
  const valori = {};
  try {
    // Le coppie vista e stato da leggere, per contarle nella riga di
    // avanzamento.
    const giri = Object.entries(VISTE).flatMap(([idVista, vista]) =>
      vista.stati.flatMap((idStato) => {
        const pezzi = PEZZI.filter((p) => p.vista === idVista && (p.stati ?? vista.stati).includes(idStato));
        return pezzi.length ? [{ idVista, vista, idStato, pezzi }] : [];
      }),
    );
    // Ogni giro in un contesto suo, `paralleli` alla volta: i giri non si
    // toccano, e i valori si scrivono alla fine nell'ordine dei giri, così il
    // file non cambia con l'ordine in cui finiscono.
    const letture = new Array(giri.length);
    let fatti = 0;
    const leggiGiro = async (n) => {
      const { idVista, vista, idStato, pezzi } = giri[n];
      const stato = STATI[idStato];
      const qui = `vista «${idVista}» [${idStato}]`;
      const inizio = Date.now();
      const context = await browser.newContext({
        viewport: FINESTRA_PROTOTIPO,
        deviceScaleFactor: 1,
        reducedMotion: "reduce",
        locale: "it-IT",
      });
      try {
        const page = await context.newPage();
        await entro(`${qui}, apertura del prototipo`, () => apriPrototipo(page, PROTOTIPO, sorgente));
        // I comandi di luce, larghezza e moto sono quelli dell'editor, salvo
        // che la mappa dica i suoi (`PROTOTIPO.comandi`, per un prototipo con
        // altri controlli).
        await entro(`${qui}, luce, larghezza e moto`, async () => {
          if (PROTOTIPO.comandi) {
            await PROTOTIPO.comandi(page, stato.prototipo);
          } else {
            await page.click(`[data-set="light"][data-v="${stato.prototipo.luce}"]`);
            await page.click(`[data-set="width"][data-v="${stato.prototipo.larghezza}"]`);
            await page.click('[data-set="motion"][data-v="ridotto"]');
            await larghezzaFerma(page);
          }
        });
        // Uno stato può montare il prototipo altrove prima della vista (i
        // fogli stretti della cornice, `editor/comuni.mjs`).
        if (stato.prototipo.monta) await entro(`${qui}, montaggio dello stato`, () => stato.prototipo.monta(page));
        await entro(`${qui}, prepara della vista`, () => vista.prototipo.prepara(page));
        await entro(`${qui}, attesa delle animazioni`, () => fermo(page));
        const leggiPezzo = (pezzo) =>
          entro(`${qui}, pezzo ${pezzo.id}`, async () => {
            const proprieta = espandi(pezzo.proprieta);
            if (pezzo.gesto) await gesto(page, radiceSchermo, pezzo.gesto.tipo, pezzo.gesto.prototipo);
            await fermo(page);
            const [letti] = await leggi(page, radiceSchermo, [{ selettore: pezzo.prototipo, proprieta, marca: pezzo.id }]);
            if (pezzo.gesto) await riposo(page);
            if (!letti) {
              // Perché non lo vede: quanti elementi risponde il selettore, e
              // com'è ciascuno (misura, `hidden`, display, chi lo nasconde).
              const visti = await page.evaluate(({ sel, radice }) => {
                // Nello stesso documento della lettura (`leggiNellaPagina`):
                // l'`<iframe>` dello schermo, e senza lo pseudo-elemento.
                const c = radice ? document.querySelector(radice) : null;
                const base = !radice ? document : c instanceof HTMLIFrameElement ? c.contentDocument : c;
                const tutti = base ? [...base.querySelectorAll(sel.replace(/::(?:before|after)$/, ""))] : [];
                return tutti.slice(0, 4).map((e) => {
                  const r = e.getBoundingClientRect();
                  const nascosto = e.closest("[hidden]");
                  return `${Math.round(r.width)}×${Math.round(r.height)} display=${getComputedStyle(e).display}${nascosto ? ` dentro [hidden] ${nascosto.tagName.toLowerCase()}.${nascosto.className}` : ""}`;
                }).concat(tutti.length > 4 ? [`… ${tutti.length} in tutto`] : [], tutti[0]?.parentElement ? (() => {
                  // Il genitore del primo: la sua misura e i fratelli in vista.
                  const g = tutti[0].parentElement;
                  const fratelli = [...g.children].filter((f) => f.getBoundingClientRect().width > 0).map((f) => f.dataset.c ?? f.className);
                  const n = g.parentElement?.parentElement;
                  const zii = n ? [...n.children].map((f) => `${f.className}:${Math.round(f.getBoundingClientRect().width)}`).join(" ") : "";
                  return [`genitore ${g.className} ${Math.round(g.getBoundingClientRect().width)} px nella finestra ${innerWidth} px, in vista: ${fratelli.join(" ")}; due piani sopra (${n?.className}): ${zii}`];
                })() : []);
              }, { sel: pezzo.prototipo, radice: radiceSchermo }).catch(() => []);
              throw new Error(
                `${pezzo.id} [${idStato}]: «${pezzo.prototipo}» non trova un elemento visibile nel prototipo` +
                  (visti.length ? ` (trovati: ${visti.join("; ")})` : " (nessun elemento risponde)"),
              );
            }
            return letti;
          });
        // Prima la tavolozza vera, poi le sentinelle al posto dei token della
        // traduzione (`confronto.mjs` spiega perché): la seconda lettura dice
        // di quali token è fatto ogni colore. Le sentinelle sono le stesse per
        // ogni contesto; ogni pezzo le legge con la traduzione del suo.
        const crudi = [];
        for (const pezzo of pezzi) crudi.push(await leggiPezzo(pezzo));
        await entro(`${qui}, sentinelle dei token`, async () => {
          await page.evaluate(({ radice: r, sent }) => {
            const contenitore = document.querySelector(r);
            // Lo schermo in un iframe (`PROTOTIPO.radice` su un `<iframe>`): le
            // sentinelle vanno sulla radice del suo documento.
            const win = contenitore instanceof HTMLIFrameElement ? contenitore.contentDocument.documentElement : contenitore;
            for (const [t, [r2, g, b]] of Object.entries(sent)) win.style.setProperty(t, `rgb(${r2}, ${g}, ${b})`);
          }, { radice: radiceSchermo, sent: sentinelle(TRADUZIONI[CONTESTO_DI_BASE]) });
          await fermo(page);
        });
        for (const [i, pezzo] of pezzi.entries()) {
          const finti = await leggiPezzo(pezzo);
          const fub = {};
          for (const [p, v] of Object.entries(crudi[i])) {
            const espr = espressioniFub(v, finti[p], traduzioneDi(pezzo, TRADUZIONI));
            if (espr) fub[p] = espr;
          }
          letture[n] ??= [];
          letture[n].push([pezzo.id, idStato, {
            prototipo: pezzo.prototipo,
            contesto: pezzo.contesto ?? CONTESTO_DI_BASE,
            proprieta: crudi[i],
            fub,
          }]);
        }
      } finally {
        await context.close();
      }
      fatti++;
      console.log(`[${fatti}/${giri.length}] ${qui}: ${pezzi.length} pezzi in ${((Date.now() - inizio) / 1000).toFixed(1)} s`);
    };
    // Il primo errore ferma i giri che non sono ancora partiti; quelli in
    // corso finiscono (o scadono) prima che l'estrazione si fermi.
    let prossimo = 0;
    let fermati = false;
    const operaio = async () => {
      while (!fermati && prossimo < giri.length) {
        const n = prossimo++;
        try {
          await leggiGiro(n);
        } catch (errore) {
          fermati = true;
          throw errore;
        }
      }
    };
    const esiti = await Promise.allSettled(Array.from({ length: Math.min(paralleli, giri.length) }, operaio));
    const caduto = esiti.find((e) => e.status === "rejected");
    if (caduto) throw caduto.reason;
    for (const giro of letture) {
      for (const [id, idStato, lettura] of giro ?? []) {
        valori[id] ??= {};
        valori[id][idStato] = lettura;
      }
    }
  } finally {
    await browser.close();
  }

  const uscita = {
    _intestazione:
      `File generato: non modificarlo a mano. Lo rigenera, da apps/client, ` +
      `\`node bench/conformita/estrai.mjs ${nome}\` (dopo \`git fetch\`), che legge ` +
      `${PROTOTIPO.file} dal ramo ${PROTOTIPO.ramo} al commit ${commit}.`,
    prototipo: nome,
    ramo: PROTOTIPO.ramo,
    commit,
    file: PROTOTIPO.file,
    sha256,
    traduzioni: TRADUZIONI,
    valori,
  };
  const destinazione = here(`./${nome}.json`);
  await writeFile(destinazione, `${JSON.stringify(uscita, null, 2)}\n`);
  const n = Object.values(valori).reduce((s, v) => s + Object.keys(v).length, 0);
  console.log(`${n} letture di ${Object.keys(valori).length} pezzi dal prototipo ${nome} @ ${commit.slice(0, 9)} → ${destinazione}`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
