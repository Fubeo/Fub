# Il giro dell'app vera

Compagna di [Misure nella WebView](webview-measurements.md): stesso driver, stessa app di release, ma foto al posto dei tempi.

`bench/webview/giro.mjs` non misura tempi: guida l'app di release nella
WebKitGTK, con lo stesso driver, su un vault piccolo (la copia di
`tests/fixtures/prealpha-corpus`, un file per formato) e fotografa ogni
tappa in tutte e due le luci: l'avvio, una nota in Scrittura e in Lettura,
un documento, un foglio, un disegno, una lavagna, un PDF, le Impostazioni e
il menu di Fub. Scrive le foto, le tappe che non sono arrivate, gli errori
della pagina e il testo degli avvisi in pila in `giro.json`; la pila degli
avvisi resta fuori dalle foto, perché arriva quando vuole (un dizionario che
manca sul PC, un salvataggio).

Un'app che non risponde entro due minuti si riavvia una volta, come nel banco
degli scenari, su un vault e impostazioni rifatti da capo, e `giro.json` lo dice
(`retries`). La luce dopo parte solo quando i processi di quella prima sono
usciti: Fub ha un'istanza sola, e la nuova cederebbe a quella ancora viva.

```bash
xvfb-run -a node bench/webview/giro.mjs --app=../../target/release/fub \
  --out=/tmp/giro --native-driver=/usr/bin/WebKitWebDriver
node bench/webview/giro.mjs --confronta=/tmp/giro-main --con=/tmp/giro --out=/tmp/confronto
```

Il confronto usa le soglie del banco visivo: per ogni foto che cambia scrive
prima | dopo | differenza, poi dice le tappe che non arrivano più, gli errori
nuovi della pagina e gli avvisi nuovi (`confronto.json`). Lo usano due strumenti dell'agente
(`.claude/strumenti/`): `app-vera.sh` prova così ogni ramo che tocca il
client o l'app contro il suo punto di partenza su `main`, insieme agli
scenari S1, S2 e S6; `aggiorna-pc.sh`, dopo ogni versione di `main`
installata sul PC delle prove, rifà giro e scenari e confronta i numeri con
le versioni di prima (la guardia della reattività). `giro.test.mjs` prova il
confronto.
