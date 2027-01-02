// **Le regole dei passi ripetuti**: la parte pura del banco delle scene
// grandi (`large.mjs`).
//
// Sta a parte per la ragione per cui `motion-rules.mjs` sta a parte da
// `motion.mjs`: qui non c'è né browser né server, e un test la legge
// (`large-rules.test.ts`).
//
// # Perché si ripete
//
// Un passo che risponde a un comando (un tasto, la scelta) è un evento solo:
// se il banco lo misura una volta, un compito del runner che cade proprio in
// quel fotogramma (il garbage collector, lo scheduler della macchina
// condivisa) lo porta sopra la soglia senza che l'editor sia lento. Sui
// runner GitHub è successo: il tasto V a 49 900 elementi misurava 57 ms in un
// giro e 184 nel successivo, con tre compiti lunghi nella finestra; e un
// compito del runner di 74 ms, fuori da ogni passo, ha fatto rossa una
// scelta. Così le corse si fanno `REPEATS` volte, ognuna dallo stesso stato,
// e ogni passo si giudica sulla **mediana** delle sue misure, come
// l'assestamento peggiore di ogni giro e il compito lungo peggiore fuori dai
// passi (`worst`, 0 per un giro che non ne ha): un campione storto su tre non
// la sposta, una lentezza vera sì, perché tocca tutti i giri. La soglia
// resta quella.
//
// Se i campioni dello stesso passo hanno soglie diverse (un giro ridisegna la
// vista e un altro no), si prende la mediana dello **scarto** di ciascuno
// dalla sua soglia: con soglie uguali è lo stesso confronto della mediana
// con la soglia.

/// Quante volte si fa una corsa di passi che rispondono a un comando. Dispari,
/// perché la mediana sia una misura vera.
export const REPEATS = 3;

/// La mediana di un elenco di numeri finiti, non vuoto. Con un numero pari di
/// valori, la media dei due di mezzo.
export function median(values) {
  if (values.length === 0 || !values.every(Number.isFinite)) throw new RangeError("la mediana vuole numeri finiti, almeno uno");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/// Il giudizio di un passo misurato una o più volte: `samples` sono i tempi,
/// in millisecondi, `limits` la soglia, una per tutti o una per campione.
/// Passa se la mediana degli scarti dalla soglia non è sopra zero.
export function judgeSamples(samples, limits) {
  const each = typeof limits === "number" ? samples.map(() => limits) : limits;
  if (each.length !== samples.length) throw new RangeError("una soglia per campione, o una per tutti");
  const excess = median(samples.map((ms, i) => ms - each[i]));
  return { medianMs: median(samples), samplesMs: [...samples], limitsMs: each, pass: excess <= 0 };
}

/// Il più grande di un elenco di tempi, 0 se è vuoto: il compito lungo
/// peggiore di un giro fuori dai passi, o il suo assestamento peggiore. Un
/// giro senza conta 0, e la mediana dei giri si confronta con la soglia come
/// quella di un passo.
export function worst(values) {
  return values.reduce((a, b) => Math.max(a, b), 0);
}

// # I giri di conferma dei compiti lunghi
//
// Il compito lungo peggiore fuori dai passi, a 49 900 elementi, non ha tre
// giri uguali. In 151 corse di CI fra il 30 dicembre 2026 e il 1° gennaio
// 2027 il primo giro della scelta passava i 50 ms 54 volte (il lavoro che si
// fa una volta, a pagina fredda), gli altri due 5 volte su 302; per il tratto
// 42 volte e 7 su 302.
// Col primo giro già sopra, la mediana di tre la decide un solo giro caldo
// storto: 75, 58 e 0 ms, o 211, 0 e 60, su commit di soli documenti. Non sono
// pause senza codice: il compito è quello dei pannelli (`panelsTask`), che
// negli altri giri caldi delle stesse corse ne dura da 12 a 24.
//
// Così, quando la mediana dei primi giri è sopra la soglia ma i giri non sono
// d'accordo, se ne fanno altri `CONFIRM_REPEATS` e giudica la mediana di
// tutti, con la stessa soglia. Una lentezza vera torna in quasi ogni giro e
// resta rossa; tre giri tutti sopra lo sono subito, e un verde non costa
// niente. Passi, assestamenti e pause si giudicano sempre sui primi giri.

/// Quanti giri in più, quando i primi non sono d'accordo. Pari, perché con
/// `REPEATS` la mediana resti una misura vera.
export const CONFIRM_REPEATS = 4;

/// Se i primi giri sono rossi ma discordi: la mediana è sopra la soglia, e
/// almeno uno non la passa.
export function needsConfirm(samples, limit) {
  return !judgeSamples(samples, limit).pass && samples.some((ms) => ms <= limit);
}

/// Il giudizio dei primi giri, e dei giri di conferma se servivano. Quelli
/// fatti senza bisogno (Annulla segue il tratto) non contano: un esito già
/// deciso non cambia.
export function judgeConfirmed(samples, extra, limit) {
  return judgeSamples(needsConfirm(samples, limit) ? [...samples, ...extra] : samples, limit);
}

// # L'apertura, in proporzione alla macchina
//
// L'apertura si misura una volta per disegno, e il suo tempo dipende dal
// processore del runner più di ogni altro passo: lo stesso `main` ha aperto
// il disegno di 49 900 elementi in 7,7 s su un runner e in 11,6 su un altro
// (Xeon Platinum 8370C), e sopra la soglia di 10 s anche su un EPYC 7763
// (11,1) e su un Xeon Platinum 8573C (10,1): rosso in quasi metà delle corse,
// senza che l'editor fosse cambiato. Sulle stesse macchine il rapporto con
// l'apertura del disegno di 5 000 elementi, misurata poco prima nella stessa
// corsa, resta fra 4,97 e 5,17 (e fra 2,27 e 2,46 per 20 000 elementi).
//
// Così l'apertura dei disegni grandi ha per soglia la più larga fra quella
// fissa del suo disegno e `ratio` volte l'apertura di 5 000 elementi della
// stessa corsa, mai oltre `capMs`. Una macchina lenta apre piano anche il
// disegno piccolo e la soglia la segue; un'apertura che cresce più del
// disegno (un costo quadratico) passa il rapporto e fa rosso. Il disegno di
// 5 000 elementi tiene la sua soglia fissa, che ferma una lentezza uguale
// dappertutto.

/// Il disegno che fa da metro, e per gli altri il rapporto e il tetto.
export const OPEN_BASE = 5_000;
export const OPEN_SCALE = new Map([
  [20_000, { ratio: 3, capMs: 9_000 }],
  [49_900, { ratio: 6, capMs: 16_000 }],
]);

/// La soglia dell'apertura di un disegno di `elements` elementi, con la soglia
/// fissa `fixedMs` e l'apertura del disegno di `OPEN_BASE` elementi della
/// stessa corsa (`baseMs`, `null` se non c'è).
export function openLimit(elements, fixedMs, baseMs) {
  const scale = OPEN_SCALE.get(elements);
  if (!scale || !(Number.isFinite(baseMs) && baseMs > 0)) return { limitMs: fixedMs, scaled: false };
  const scaledMs = Math.min(scale.capMs, scale.ratio * baseMs);
  return scaledMs > fixedMs ? { limitMs: Math.round(scaledMs), scaled: true, ratio: scale.ratio } : { limitMs: fixedMs, scaled: false };
}
