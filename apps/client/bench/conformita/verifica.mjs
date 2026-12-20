// **La verifica della conformità al prototipo**: gli stili calcolati
// dell'app, pezzo per pezzo, contro quelli estratti dal prototipo.
//
//     npm run bench:conformita                          # tutte le mappe, tutte e due le luci
//     npm run bench:conformita -- --light=dark          # una luce
//     npm run bench:conformita -- --only=lanciatore     # i pezzi il cui id comincia così
//     npm run bench:conformita -- --viste=anteprima,tabella  # i pezzi di queste viste
//     npm run bench:conformita -- --prototipo=editor    # una mappa
//     npm run bench:conformita -- --aree=foglio,nota    # i pezzi delle scene di quelle aree (`aree.mjs`)
//     npm run bench:conformita -- --attese              # anche i pezzi che attendono
//
// Un pezzo con `attende` (la PR o il ramo che lo porta dal prototipo) ha i
// suoi valori attesi già estratti, ma nell'app non si legge: il suo
// selettore, e a volte la sua scena, nascono con quel lavoro. La riga di
// riepilogo li conta. Con `--attese` si leggono lo stesso: serve a misurare
// quei lavori prima di unirli, su un ramo locale che li contiene. Chi unisce
// il lavoro toglie `attende` dai suoi pezzi.
//
// Per ogni mappa `mappa-<prototipo>.mjs` legge i valori attesi da
// `<prototipo>.json` (generato da `estrai.mjs`) e le eccezioni da
// `eccezioni-<prototipo>.json`; apre ogni vista nella scena del banco che la
// mappa nomina, alla finestra dello stato, legge gli stessi stili sugli
// elementi corrispondenti e li confronta con le tolleranze di
// `confronto.mjs`.
//
// È rosso, ed esce con 1, se:
//
// - una proprietà differisce e nessuna eccezione la copre;
// - un selettore dell'app non trova un elemento visibile;
// - i valori attesi non sono quelli della mappa (un pezzo, uno stato, un
//   selettore o una proprietà nuova senza rigenerare `<prototipo>.json`);
// - un'eccezione è scritta male o non copre più niente;
// - una proprietà di `DA_COPRIRE` ora coincide col prototipo (va tolta da lì).
//
// I colori fatti di token del prototipo si confrontano con la loro
// espressione coi token di Fub, risolta nell'app (`confronto.mjs`, «I token»).
//
// Il riassunto conta a parte le differenze da coprire e quelle escluse (le
// voci di `DA_COPRIRE` con `escluso`, fuori dal lavoro che corregge le altre).
//
// Il referto intero va in `bench/.output/conformita/<prototipo>.json`.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { areeDagliArgomenti, nelleAree } from "../aree.mjs";
import { SCENE, sceneUrl } from "../scene.mjs";
import { OUTPUT, openPage, openStage, prepareScene, portFromArgs } from "../stage.mjs";
import {
  CONTESTO_DI_BASE,
  TOLLERANZA,
  applicaEccezioni,
  confrontaPezzo,
  coperture,
  espandi,
  scriviDifferenza,
  scriviMancante,
  validaEccezioni,
  validaTraduzioni,
} from "./confronto.mjs";
import { gesto, leggi, riposo, risolvi } from "./leggi.mjs";

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const REFERTO = join(OUTPUT, "conformita");

const opzione = (nome) =>
  process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(`--${nome}=`.length);
const luce = opzione("light");
const solo = opzione("only");
const soloViste = opzione("viste")?.split(",").filter(Boolean);
const soloPrototipo = opzione("prototipo");
/// Le aree della PR: un pezzo è dell'area della scena in cui lo si legge.
const aree = areeDagliArgomenti(process.argv);
const ancheAttese = process.argv.includes("--attese");
const workersArg = opzione("workers");
const WORKERS = workersArg === undefined ? 1 : Number(workersArg);

/// Il tempo massimo di una vista in uno stato (aprire la scena, prepararla,
/// leggere i suoi pezzi). Una vista sana dura pochi secondi anche a PC
/// carico; una scena che non si ferma, o un `page.evaluate` che aspetta una
/// promessa mai risolta, senza limite terrebbe ferma la verifica, e la corsia
/// del cluster con lei. Oltre, la vista è rossa da sola e le altre si leggono.
const LIMITE_VISTA_MS = 180_000;

if (!Number.isInteger(WORKERS) || WORKERS < 1) {
  console.error(`--workers=${workersArg}: vuole un intero >= 1`);
  process.exit(2);
}
if (luce && luce !== "dark" && luce !== "light") {
  console.error(`--light vuole dark o light, non «${luce}»`);
  process.exit(2);
}

const prototipi = (await readdir(here(".")))
  .map((f) => /^mappa-(.+)\.mjs$/.exec(f)?.[1])
  .filter(Boolean)
  .filter((p) => !soloPrototipo || p === soloPrototipo)
  .sort();
if (prototipi.length === 0) {
  console.error("nessuna mappa da verificare: un controllo senza mappe sarebbe un verde vuoto");
  process.exit(1);
}

/// Controlla che i valori attesi siano quelli della mappa: stessi pezzi, stessi
/// stati, stessi selettori del prototipo, stesse proprietà.
function controllaAttesi(nome, attesi, pezzi, viste) {
  const errori = [];
  const rigenera = `rigenera con \`node bench/conformita/estrai.mjs ${nome}\``;
  for (const pezzo of pezzi) {
    const vista = viste[pezzo.vista];
    if (!vista) {
      errori.push(`${pezzo.id}: la vista «${pezzo.vista}» non è nella mappa`);
      continue;
    }
    for (const stato of pezzo.stati ?? vista.stati) {
      const v = attesi.valori[pezzo.id]?.[stato];
      if (!v) {
        errori.push(`${pezzo.id} [${stato}]: nessun valore atteso: ${rigenera}`);
        continue;
      }
      if (v.prototipo !== pezzo.prototipo) {
        errori.push(`${pezzo.id} [${stato}]: estratto da «${v.prototipo}», la mappa dice «${pezzo.prototipo}»: ${rigenera}`);
      }
      if (v.contesto !== (pezzo.contesto ?? CONTESTO_DI_BASE)) {
        errori.push(`${pezzo.id} [${stato}]: estratto nel contesto «${v.contesto}», la mappa dice «${pezzo.contesto ?? CONTESTO_DI_BASE}»: ${rigenera}`);
      }
      const voluti = espandi(pezzo.proprieta);
      const letti = Object.keys(v.proprieta);
      if (voluti.length !== letti.length || voluti.some((p) => !letti.includes(p))) {
        errori.push(`${pezzo.id} [${stato}]: le proprietà estratte non sono quelle della mappa: ${rigenera}`);
      }
    }
  }
  for (const id of Object.keys(attesi.valori)) {
    if (!pezzi.some((p) => p.id === id)) {
      errori.push(`${id}: ha valori estratti ma non è più nella mappa: ${rigenera}`);
    }
  }
  return errori;
}

if (aree) console.log(`le aree chieste: ${aree.join(", ") || "nessuna, niente da confrontare"}`);
const stage = await openStage({ port: portFromArgs() });
let rosso = false;
try {
  for (const nome of prototipi) {
    const { STATI, VISTE, PEZZI = [], TRADUZIONI, DA_COPRIRE = [] } = await import(pathToFileURL(here(`./mappa-${nome}.mjs`)).href);
    if (PEZZI.length === 0) continue;
    const attesi = JSON.parse(await readFile(here(`./${nome}.json`), "utf8"));
    const eccezioni = JSON.parse(await readFile(here(`./eccezioni-${nome}.json`), "utf8"));

    const errori = [
      ...controllaAttesi(nome, attesi, PEZZI, VISTE),
      ...validaEccezioni(eccezioni, PEZZI).map((e) => `eccezioni-${nome}.json: ${e}`),
    ];
    errori.push(...validaTraduzioni(TRADUZIONI, PEZZI).map((e) => `TRADUZIONI: ${e}`));
    if (JSON.stringify(attesi.traduzioni) !== JSON.stringify(TRADUZIONI)) {
      errori.push(`le TRADUZIONI dei token non sono quelle dell'estrazione: rigenera con \`node bench/conformita/estrai.mjs ${nome}\``);
    }
    const copertura = coperture(DA_COPRIRE, PEZZI);
    errori.push(...copertura.errori.map((e) => `DA_COPRIRE: ${e}`));

    const scelti = PEZZI.filter(
      (p) =>
        (ancheAttese || !p.attende) &&
        (!solo || p.id.startsWith(solo)) &&
        (!soloViste || soloViste.includes(p.vista)) &&
        (aree === null || !VISTE[p.vista] || nelleAree({ id: VISTE[p.vista].app.scena }, aree)),
    );
    // Un nome di vista sbagliato in `--viste` non deve passare per «niente da
    // confrontare».
    for (const v of soloViste ?? []) if (!VISTE[v]) errori.push(`--viste: la vista «${v}» non è nella mappa ${nome}`);
    const attese = ancheAttese ? [] : PEZZI.filter((p) => p.attende);
    const statiFatti = new Set();
    const differenze = [];
    const mancanti = [];
    let confronti = 0;

    const compiti = [];
    for (const [idVista, vista] of Object.entries(VISTE)) {
      // Una vista coi soli pezzi che attendono non apre la scena: può non
      // esserci ancora.
      if (!scelti.some((p) => p.vista === idVista)) continue;
      const scena = SCENE.find((s) => s.id === vista.app.scena);
      if (!scena) {
        errori.push(`vista «${idVista}»: la scena «${vista.app.scena}» non è in bench/scene.mjs`);
        continue;
      }
      for (const idStato of vista.stati) {
        const stato = STATI[idStato];
        if (!stato) {
          errori.push(`vista «${idVista}»: lo stato «${idStato}» non è in STATI`);
          continue;
        }
        if (luce && stato.luce !== luce) continue;
        const pezzi = scelti.filter((p) => p.vista === idVista && (p.stati ?? vista.stati).includes(idStato));
        if (pezzi.length === 0) continue;
        compiti.push({ idVista, vista, scena, idStato, stato, pezzi, index: compiti.length });
      }
    }

    const risultati = new Array(compiti.length);
    let cursor = 0;
    const leggiVista = async (page, { idVista, vista, scena, idStato, stato, pezzi }) => {
      const esitoCompito = { errori: [], differenze: [], mancanti: [], confronti: 0, statiFatti: [] };
      try {
        await page.setViewportSize(stato.finestra);
        await prepareScene(page, vista.app.query ? { ...scena, query: vista.app.query } : scena, stato.luce, stage.base, sceneUrl);
        if (stato.app?.monta) await stato.app.monta(page);
        if (vista.app.prepara) await vista.app.prepara(page);
        for (const pezzo of pezzi) {
          const proprieta = espandi(pezzo.proprieta);
          if (pezzo.gesto) await gesto(page, null, pezzo.gesto.tipo, pezzo.gesto.app);
          const [trovati] = await leggi(page, null, [{ selettore: pezzo.app, proprieta }]);
          const estratto = attesi.valori[pezzo.id]?.[idStato] ?? null;
          const atteso = estratto && { ...estratto.proprieta };
          // I colori fatti di token: l'atteso è l'espressione coi token di
          // Fub, risolta qui sotto l'elemento (`confronto.mjs`, «I token»).
          const voci = Object.entries(estratto?.fub ?? {}).map(([proprieta, espressioni]) => ({ proprieta, espressioni }));
          if (trovati && voci.length) {
            const risolti = await risolvi(page, pezzo.app, voci);
            voci.forEach((v, i) => {
              atteso[v.proprieta] = v.espressioni.map((come, j) => ({ come, valore: risolti[i][j] }));
            });
          }
          // A riposo solo dopo aver risolto i token: un elemento che c'è
          // solo col puntatore sopra (le maniglie accese) sparirebbe prima.
          if (pezzo.gesto) await riposo(page);
          const esito = confrontaPezzo(pezzo, idStato, atteso, trovati);
          esitoCompito.differenze.push(...esito.differenze);
          esitoCompito.mancanti.push(...esito.mancanti);
          esitoCompito.confronti += proprieta.length;
          esitoCompito.statiFatti.push(`${pezzo.id} ${idStato}`);
        }
      } catch (errore) {
        // Una vista che non si apre (una `page.goto` oltre i 30 s a PC
        // carico, una scena che non si ferma) è rossa da sola: le altre si
        // leggono lo stesso, e il referto dice quale vista manca invece di
        // perdere i confronti già fatti (corsa del 2026-11-29, carico 100).
        esitoCompito.errori.push(`vista «${idVista}» in ${idStato}: ${String(errore?.message ?? errore).split("\n")[0]}`);
      }
      return esitoCompito;
    };
    const worker = async () => {
      while (cursor < compiti.length) {
        const compito = compiti[cursor++];
        const page = await openPage(stage.browser, compito.stato.luce);
        const lettura = leggiVista(page, compito);
        // Scaduto il tempo, la pagina si chiude sotto la lettura, che finisce
        // con un errore che nessuno aspetta più.
        lettura.catch(() => {});
        let timer;
        const scaduto = new Promise((_, rifiuta) => {
          timer = setTimeout(() => rifiuta(new Error(`ferma da ${LIMITE_VISTA_MS / 1000} s, il tempo massimo di una vista`)), LIMITE_VISTA_MS);
        });
        try {
          risultati[compito.index] = await Promise.race([lettura, scaduto]);
        } catch (errore) {
          const { idVista, idStato } = compito;
          risultati[compito.index] = { errori: [`vista «${idVista}» in ${idStato}: ${errore.message}`], differenze: [], mancanti: [], confronti: 0, statiFatti: [] };
        } finally {
          clearTimeout(timer);
          await page.context().close();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, compiti.length) }, worker));
    for (const r of risultati) {
      errori.push(...r.errori);
      differenze.push(...r.differenze);
      mancanti.push(...r.mancanti);
      confronti += r.confronti;
      for (const k of r.statiFatti) statiFatti.add(k);
    }

    // Le eccezioni che non coprono più niente sono rosse solo se la corsa
    // ha guardato dove dicono: con `--light` o `--only` una parte resta fuori.
    const { rosse, giustificate, inutili } = applicaEccezioni(differenze, [...eccezioni, ...copertura.voci]);
    const inutiliGuardate = inutili.filter((e) =>
      [...statiFatti].some((k) => {
        const [id, stato] = k.split(" ");
        return id === e.pezzo && (!e.stati || e.stati.includes(stato));
      }),
    );
    const daCoprire = giustificate.filter((d) => d.eccezione.daCoprire && d.eccezione.escluso === undefined);
    const esclusi = giustificate.filter((d) => d.eccezione.daCoprire && d.eccezione.escluso !== undefined);
    const volute = giustificate.filter((d) => !d.eccezione.daCoprire);
    const pezziInteri = DA_COPRIRE.filter((d) => !d.proprieta && d.escluso === undefined).length;
    const pezziInteriEsclusi = DA_COPRIRE.filter((d) => !d.proprieta && d.escluso !== undefined).length;

    const pezziGuardati = new Set([...statiFatti].map((k) => k.split(" ")[0])).size;
    console.log(
      `conformità a ${nome} (${attesi.ramo} @ ${attesi.commit.slice(0, 9)}): ` +
        `${pezziGuardati} pezzi, ${statiFatti.size} letture, ${confronti} proprietà; ` +
        `${volute.length} differenze con eccezione, ${daCoprire.length} da coprire, ${pezziInteri} pezzi interi da coprire, ` +
        `${esclusi.length} escluse, ${pezziInteriEsclusi} pezzi interi esclusi`,
    );
    const perRagione = Map.groupBy(
      DA_COPRIRE.filter((d) => d.escluso !== undefined),
      (d) => d.escluso,
    );
    if (perRagione.size) {
      console.log(
        `  esclusi: ` +
          [...perRagione]
            .map(([ragione, voci]) => {
              const sue = esclusi.filter((d) => d.eccezione.escluso === ragione).length;
              return `${ragione} (${voci.length} voci, ${sue} differenze)`;
            })
            .join("; "),
      );
    }
    if (attese.length) {
      const perLavoro = Map.groupBy(attese, (p) => p.attende);
      console.log(
        `  attendono (non letti, --attese per leggerli): ` +
          [...perLavoro].map(([lavoro, pezzi]) => `${lavoro} ${pezzi.length}`).join(", "),
      );
    }
    console.log(
      `  tolleranze: ${TOLLERANZA.lunghezza} px, ±${TOLLERANZA.canale} per canale, ±${TOLLERANZA.alfa} di alfa`,
    );
    for (const e of errori) console.log(`ROSSO ${e}`);
    for (const m of mancanti) console.log(`ROSSO ${scriviMancante(m)}`);
    for (const d of rosse) console.log(`ROSSO ${scriviDifferenza(d)}`);
    for (const e of inutiliGuardate) {
      if (e.daCoprire) {
        console.log(`ROSSO ${e.pezzo} ${e.proprieta} ora coincide col prototipo: toglilo da DA_COPRIRE in mappa-${nome}.mjs`);
      } else {
        console.log(`ROSSO eccezione non più usata: ${e.pezzo} ${e.proprieta}${e.stati ? ` [${e.stati.join(", ")}]` : ""} (${e.riferimento}): toglila`);
      }
    }
    // Una mappa coi pezzi che attendono tutti il loro lavoro (quella dei
    // documenti, prima dei task che li portano) non è un verde vuoto: il
    // riepilogo li ha contati «attendono». Basta però un pezzo scelto e non
    // confrontato (stati filtrati via, per esempio) perché lo sia.
    if (statiFatti.size === 0 && (scelti.length > 0 || attese.length === 0) && !solo && !soloViste && !aree) {
      console.log(`ROSSO ${nome}: nessun pezzo confrontato`);
      rosso = true;
    }
    if (errori.length || mancanti.length || rosse.length || inutiliGuardate.length) rosso = true;

    await mkdir(REFERTO, { recursive: true });
    await writeFile(
      join(REFERTO, `${nome}.json`),
      `${JSON.stringify({ prototipo: nome, commit: attesi.commit, errori, mancanti, rosse, eccezioni: volute, daCoprire, esclusi, inutili: inutiliGuardate }, null, 2)}\n`,
    );
  }
} finally {
  await stage.close();
}
if (rosso) {
  console.log("conformità al prototipo: ROSSO");
  process.exit(1);
}
console.log("conformità al prototipo: verde");
