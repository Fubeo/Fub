// Il cambio di nota di S2: venti passaggi fra note lontane di un vault di
// 10.000, in più giri, e il valore che la soglia guarda.
//
// Il p95 di venti passaggi è il secondo più lento: sul runner della CI, dove
// il disegno è in software, un solo fotogramma lungo lo porta da 400 a 800 ms
// sullo stesso codice (#601). Come per S1 (`typing.mjs`, #293), il referto dà
// la mediana dei p95 dei giri: un giro storto non la sposta, un cambio di nota
// davvero più lento sposta tutti i giri e la mediana con loro.

import { median } from "./typing.mjs";

/// Quanti giri fa S2. Dispari, perché la mediana sia un giro vero.
export const S2_ROUNDS = 3;

/// Quanti passaggi per giro, gli stessi venti di sempre.
export const S2_SWITCHES = 20;

/// La nota del passaggio `index` del giro `round`, fra 1 e 10.000: lontane
/// fra loro (il testo della nota prima non nomina quella dopo) e mai la
/// stessa in due giri, così nessun giro trova le note già lette.
export function s2NoteNumber(round, index) {
  return 1 + (((round * S2_SWITCHES + index) * 487) % 10_000);
}

/// I valori di S2 dai p95 dei giri, nell'ordine. Un giro senza passaggi
/// misurati non ha un p95: la misura non vale e il valore è `null`.
export function s2Values(rounds) {
  if (rounds.length === 0) throw new Error("S2 senza giri");
  if (rounds.some((r) => !r || r.count === 0 || typeof r.p95 !== "number")) return { "S2.noteSwitch.p95": null };
  return { "S2.noteSwitch.p95": median(rounds.map((r) => r.p95)) };
}

/// Una riga del referto coi giri: p95 e campioni di ciascuno.
export function s2Summary(rounds) {
  return `giri: p95 ${rounds.map((r) => r?.p95 ?? "—").join("/")} ms, campioni ${rounds.map((r) => r?.count ?? 0).join("/")}`;
}
