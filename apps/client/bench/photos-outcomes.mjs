// **Gli esiti del fotografo**, la parte pura di `photos.mjs`: che cosa è
// successo a una foto, quando si scatta una seconda volta, come si sommano i
// due scatti e che cosa dice il riepilogo. Sta qui perché il presidio
// (`photos-outcomes.test.ts`) la provi senza aprire un browser.
//
// # Il secondo scatto
//
// Una foto diversa dalla baseline, o una scena che non arriva allo scatto (un
// tempo scaduto, una scena che non sta ferma), si rifà **una volta**, da sola,
// in una pagina nuova. Se il secondo scatto è uguale alla baseline la foto è
// «instabile ma ripresa»: il banco non cade, ma lo dice nel riepilogo, nel
// foglio di contatto e in `instabili.json`, perché una scena che cambia fra due
// corse dello stesso codice è un difetto da trovare (una issue), non un rosso
// da rilanciare. Se anche il secondo è diverso, l'esito resta quello di oggi.
//
// Mai più di un secondo scatto: con tre o quattro tentativi una scena che si
// muove una volta su due passerebbe quasi sempre, e il banco smetterebbe di
// vederla. E mai su `--update`: lì non c'è un termine di paragone, e la foto
// scritta è quella che diventa la baseline.

/// Cosa è successo a una foto. Sono sei e sono tutte diverse fra loro: un
/// «manca la baseline» che si confondesse con un «è cambiata» renderebbe
/// `--update` la risposta a tutti e due, e la prima volta che qualcuno la
/// desse per la seconda ragione le baseline smetterebbero di essere un presidio.
export const OUTCOMES = Object.freeze({
  equal: "uguale",
  changed: "cambiata",
  withoutBaseline: "senza baseline",
  written: "scritta",
  /// La scena non è arrivata allo scatto: un tempo scaduto, una scena che non
  /// sta ferma.
  unstable: "instabile",
  /// Il primo scatto era diverso (o non c'era), il secondo è uguale.
  recovered: "instabile ma ripresa",
});

/// La classe di un esito nel foglio di contatto (`esito-senza-baseline`): il
/// colore che dice a colpo d'occhio quali foto guardare.
export function outcomeClass(outcome) {
  return `esito-${String(outcome).replace(/\s+/g, "-")}`;
}

/// Lo stile del foglio di contatto. Sta qui, accanto agli esiti e alla loro
/// classe, perché il presidio controlli che ogni classe del foglio abbia la
/// sua regola: il 20/11 le classi del foglio erano diventate `esito-…` e lo
/// stile diceva ancora `.result-…`, e il foglio è uscito senza colori (audit
/// del 20/11, P-66), senza che niente cadesse.
export const SHEET_STYLE = `  :root { color-scheme: dark; }
  body { margin: 0; background: #14171c; color: #e6e8eb;
         font: 15px/1.5 system-ui, sans-serif; }
  header { padding: 24px 32px; border-bottom: 1px solid #2a2f37; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .sommario { color: #9aa3ad; font-size: 13px; }
  .sommario b { color: #e6e8eb; }
  section { padding: 24px 32px; border-bottom: 1px solid #2a2f37; }
  h2 { margin: 0 0 12px; font-size: 15px; font-weight: 600; }
  h2 code { color: #9aa3ad; font-weight: 400; font-size: 13px; }
  .coppia { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  figure { margin: 0; min-width: 0; }
  figcaption { color: #9aa3ad; font-size: 12px; margin-bottom: 6px;
               font-family: ui-monospace, monospace; }
  img { width: 100%; height: auto; display: block; border: 1px solid #2a2f37; border-radius: 6px; }
  img.differenza { margin-top: 8px; border-color: #b4453f; }
  img.primo { margin-top: 8px; border-color: #c9a227; }
  .esito-uguale, .esito-scritta { color: #66b98a; }
  .esito-cambiata, .esito-senza-baseline, .esito-instabile { color: #e0776f; }
  .esito-instabile-ma-ripresa, .esito-sotto-soglia { color: #e0b84f; }
  .guasto { color: #e0776f; font-family: ui-monospace, monospace; font-size: 13px;
            border: 1px dashed #b4453f; border-radius: 6px; padding: 24px; margin: 0; }
`;

/// **Sotto la soglia, ma non rumore.** Una foto con meno di un millesimo di
/// pixel diversi è «uguale» e il banco non cade; ma un'icona nuova o cambiata
/// (14 × 14 punti, un centinaio di pixel) sta tutta lì sotto, e il 11/12 la
/// figura del «Rombo» nella barra di Excalidraw è entrata senza che nessuna
/// foto la mostrasse. Il rumore misurato fra due corse dello stesso codice è
/// lo 0,003% dei pixel (vedi la soglia in `photos.mjs`): da 0,005% in su la
/// foto resta uguale, ma si dice (riepilogo, pagina della corsa, foglio di
/// contatto con la differenza, `sottosoglia.json`), così chi approva la PR la
/// guarda.
export const NEAR_THRESHOLD = 0.00005;

/// La classe del foglio per una foto uguale ma sotto la soglia.
export const NEAR_CLASS = "esito-sotto-soglia";

/// Se una foto uguale ha una differenza sotto la soglia ma sopra il rumore.
export function isNear(row) {
  return row.outcome === OUTCOMES.equal && (row.totale ?? 0) > 0 && (row.different ?? 0) / row.totale >= NEAR_THRESHOLD;
}

/// La classe di una riga del foglio: quella del suo esito, o quella delle
/// foto sotto la soglia.
export function rowClass(row) {
  return isNear(row) ? NEAR_CLASS : outcomeClass(row.outcome);
}

/// Le foto sotto la soglia, nella forma di `sottosoglia.json`.
export function nearRecord(report) {
  return report.filter(isNear).map((r) => ({ scena: r.scene.id, luce: r.light, foto: r.name, pixel: r.different }));
}

/// Gli esiti che fanno cadere il banco in verifica.
const FAILING = new Set([OUTCOMES.changed, OUTCOMES.withoutBaseline, OUTCOMES.unstable]);

/// Se una foto si rifà: soltanto in verifica, e soltanto se era diversa dalla
/// baseline o non è arrivata allo scatto. Una foto senza baseline non si rifà:
/// un secondo scatto non le darebbe un termine di paragone.
export function needsSecondShot(row, { update }) {
  if (update) return false;
  return row.outcome === OUTCOMES.changed || row.outcome === OUTCOMES.unstable;
}

/// L'esito di una foto scattata due volte.
///
/// - Il secondo uguale: «instabile ma ripresa», con il motivo del primo.
/// - Il secondo non arrivato allo scatto: vale il primo, che almeno ha una
///   foto (e, se era cambiata, la sua differenza).
/// - Altrimenti vale il secondo: è il più recente, e la foto in `attuale/` e
///   la differenza in `differenze/` sono le sue.
export function combineShots(first, second) {
  if (second.outcome === OUTCOMES.equal) {
    return {
      ...second,
      outcome: OUTCOMES.recovered,
      first: { outcome: first.outcome, reason: first.reason ?? null, different: first.different ?? 0 },
    };
  }
  if (second.outcome === OUTCOMES.unstable) return first;
  return second;
}

/// Quante foto fanno cadere il banco.
export function failures(report) {
  return report.filter((r) => FAILING.has(r.outcome)).length;
}

/// Le foto instabili ma riprese, nella forma di `instabili.json`: ciò che serve
/// per aprire la issue senza riaprire il foglio di contatto.
export function unstableRecord(report) {
  return report
    .filter((r) => r.outcome === OUTCOMES.recovered)
    .map((r) => ({
      scena: r.scene.id,
      luce: r.light,
      foto: r.name,
      primo: { esito: r.first.outcome, motivo: r.first.reason, pixel: r.first.different },
    }));
}

/// Le righe del riepilogo in verifica, e se il banco cade. Una riga per le
/// instabili ma riprese anche quando tutto il resto è uguale: è l'unico posto
/// del verde in cui si vedono.
export function verifySummary(report, { updateHint }) {
  const count = (outcome) => report.filter((r) => r.outcome === outcome).length;
  const errors = failures(report);
  const recovered = report.filter((r) => r.outcome === OUTCOMES.recovered);
  const lines = [
    `${count(OUTCOMES.equal) + recovered.length}/${report.length} foto uguali alle baseline` +
      (errors ? ` · ${errors} da guardare` : ""),
  ];
  if (recovered.length) {
    lines.push(
      `${recovered.length} instabili ma riprese al secondo scatto (non fanno cadere il banco, ma vanno trovate: instabili.json): ` +
        recovered.map((r) => `${r.name} (${r.first.reason ?? r.first.outcome})`).join(", "),
    );
  }
  const near = report.filter(isNear);
  if (near.length) {
    lines.push(
      `${near.length} uguali ma sotto la soglia, non rumore (non fanno cadere il banco; da guardare nel foglio: sottosoglia.json): ` +
        near.map((r) => `${r.name} (${r.different} pixel)`).join(", "),
    );
  }
  if (errors) {
    lines.push(`Se il cambiamento è quello che volevi, il gesto è «${updateHint}» — dopo aver guardato il foglio.`);
  }
  return { lines, exitCode: errors ? 1 : 0 };
}

/// Il riepilogo per la pagina della corsa di GitHub (`GITHUB_STEP_SUMMARY`):
/// vuoto se non c'è niente da dire.
export function stepSummary(report) {
  const recovered = report.filter((r) => r.outcome === OUTCOMES.recovered);
  const failing = report.filter((r) => FAILING.has(r.outcome));
  const near = report.filter(isNear);
  if (!recovered.length && !failing.length && !near.length) return "";
  const out = ["### Banco visivo", ""];
  for (const r of failing) out.push(`- ✗ \`${r.name}\`: ${r.outcome}${r.reason ? ` · ${r.reason}` : ""}`);
  for (const r of recovered) {
    out.push(`- ⚠ \`${r.name}\`: instabile ma ripresa · al primo scatto ${r.first.reason ?? r.first.outcome}`);
  }
  for (const r of near) out.push(`- · \`${r.name}\`: uguale, ma ${r.different} pixel diversi sotto la soglia`);
  out.push("");
  return out.join("\n");
}
