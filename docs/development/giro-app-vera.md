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

## I gesti

`bench/webview/gesti.mjs` usa la stessa app e lo stesso vault piccolo, con in
più qualche nota di prova, ma non fotografa: **fa**. Con la tastiera e il mouse
scrive in una nota, un foglio e un documento Word, spunta un'attività
ricorrente, rinomina una nota citata da altre, cerca un alias, corregge celle di
una Base, cestina e annulla, chiude e riapre schede e un PDF, toglie e aggiunge
una forma in un disegno, scrive e crea una scheda in una lavagna, sostituisce in
tutto il vault e annulla. Cambia anche i file da fuori mentre scrive: la nota
aperta, e la cartella che la contiene. L'esito si legge sul disco o nella pagina. Trova quello che i test con l'host finto non vedono:
l'interfaccia e l'host che si aspettano due forme diverse dello stesso dato.

```bash
xvfb-run -a node bench/webview/gesti.mjs --app=../../target/release/fub \
  --out=/tmp/gesti --native-driver=/usr/bin/WebKitWebDriver [--only=base]
```

Scrive `gesti.json` e, per ogni gesto rosso, la finestra com'era; esce con 1 se
un gesto non riesce o la pagina ha dato errori. `--only` sceglie per nome e
porta con sé i gesti da cui quelli dipendono. Lo lanciano `app-vera.sh`, sull'app
del ramo, e `aggiorna-pc.sh`, dopo ogni versione di `main`: un gesto rosso si
rifà una volta, e se resta rosso arriva all'agente. Un gesto nuovo è una voce di
`GESTURES`; `gesti.test.mjs` prova l'elenco e la scelta, non l'app.
