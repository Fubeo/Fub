// Il debito di contrasto dichiarato del banco dell'accessibilità, in un file
// suo: lo leggono `a11y.mjs`, che lo applica scena per scena, e
// `a11y-riunisci.mjs`, che in CI controlla sulle parti riunite che ogni voce
// si veda ancora (`problems`, qui perché il suo presidio la provi senza
// browser). Solo dati e funzioni pure: il job che riunisce non installa niente.
/// Debito storico dichiarato. Non è un'esenzione dalle altre regole:
/// ogni violazione fuori dal debito resta bloccante e viene riportata.
export const DEBT = [
  // Il rosso puro delle intestazioni della cartella d'esempio è del file, non
  // della pelle: una cartella di Excel si mostra coi colori che ha, e Fub non
  // li riscrive. Si vede da quando la carta del foglio è misurabile (G1). Nel
  // suo aspetto predefinito, `file`, il foglio sta sulla carta bianca del file
  // in tutte e due le luci (N8); l'aspetto adattato lo porterebbe a 4,5:1.
  ...["dark", "light"].map((light) => ({
    light,
    front: "#ff0000",
    behind: "#ffffff",
    voce: "G1",
    cosa: "Il colore del testo di una cella viene dal file. Si mostra com'è, anche quando non raggiunge 4,5:1 sulla carta.",
  })),
];

/** La chiave di una voce del debito, uguale nelle parti e in chi le riunisce. */
export function debtKey(d) {
  return `${d.light} ${d.front} su ${d.behind}`;
}

/** I problemi delle parti riunite di una luce; vuoto se sono verdi. */
export function problems(records, light, parts, debt = DEBT) {
  const mine = records.filter((r) => r.luci?.length === 1 && r.luci[0] === light && r.parte?.n === parts);
  const out = [];
  for (let k = 1; k <= parts; k++) {
    const of = mine.filter((r) => r.parte.k === k);
    if (of.length === 0) out.push(`manca la parte ${k}/${parts} (${light}): il suo job non è arrivato in fondo`);
    else if (of.length > 1) out.push(`la parte ${k}/${parts} (${light}) c'è ${of.length} volte`);
    else if (!of[0].verde) out.push(`la parte ${k}/${parts} (${light}) è rossa: il dettaglio è nel suo job`);
  }
  if (out.length > 0) return out;
  const seen = new Set(mine.flatMap((r) => r.debitoVisto ?? []));
  for (const d of debt.filter((x) => x.light === light)) {
    if (!seen.has(debtKey(d))) {
      out.push(`la voce del debito ${debtKey(d)} non si vede più in nessuna parte: se è riparata, si toglie da a11y-debito.mjs`);
    }
  }
  return out;
}
