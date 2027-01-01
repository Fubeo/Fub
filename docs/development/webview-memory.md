# La memoria nella WebView (R1)

Questa pagina dice come lo scenario R1 del [banco WebView](webview-measurements.md)
misura la memoria dell'app vera, e perché la misura è fatta così.

> **Per chi:** chi legge o cambia R1, la raccolta forzata `bench-gc` o le
> sue soglie.
> **Risultato:** sa leggere il referto di R1 e cosa lo rende rosso.

R1 legge `/proc/<pid>/smaps_rollup` dei processi che discendono dal driver,
tolti i driver (`memory.mjs`): la PSS divide le pagine condivise fra chi le
usa, quindi la somma non conta due volte le librerie. Ogni lettura è la
mediana di tre a mezzo secondo. Il referto dà anche la RSS, i gruppi per
processo (`app` è l'host Rust con la finestra, `webview` i processi
WebKitWebProcess, poi `rete` e `gpu`) e la superficie che ogni file ha
aperto.

La procedura è fissa:

1. **vuota**: chiuse le schede che l'app riapre, 10 s di quiete, una lettura;
2. **aperte**: un file per modalità, senza chiudere i precedenti, una lettura
   3 s dopo ognuno;
3. **chiuse**: chiuse tutte le schede, una lettura dopo 10 s e una dopo 60 s
   (**chiuse.tardi**);
4. **giri**: quindici volte tutti i file aperti e poi tutto chiuso; dopo ogni
   chiusura la **quiete**: una lettura a 2 s, poi una ogni secondo finché due
   di fila restano entro 4 MiB, al più fino a 10 s ma sempre con almeno due
   letture, e il giro vale la più bassa. `--rounds=N` cambia il numero dei
   giri: il **giro lungo** della notte su `main` sul PC Debian
   (`.claude/strumenti/notte.sh`) ne fa centoventi, circa un'ora d'uso, e
   avvisa quando la memoria o gli elementi della pagina crescono giro dopo
   giro.

Ogni momento si legge in tutto e per gruppo di processi
(`R1.vuota.app.MiB`, `R1.vuota.webview.MiB` e così via), e il referto tiene
anche ogni processo con la sua PSS e la sua RSS.

Il **residuo dopo la chiusura** (`R1.residuo.MiB`, e `R1.residuo.app.MiB`,
`R1.residuo.webview.MiB` per processo) è «chiuse.tardi» meno «vuota»: la
memoria che le schede chiuse tengono ancora un minuto dopo. Lo fanno le cache
(caratteri, immagini decodificate, tessere), la memoria di JavaScript che la
WebView non ha ancora raccolto e le pagine che l'allocatore ha liberato ma non
ha restituito al sistema. I giri dicono se cresce: `R1.giri.primo.MiB` e
`R1.giri.ultimo.MiB` sono il residuo dopo il primo e dopo l'ultimo giro, e
`R1.giri.pendenza.MiB` la mediana delle pendenze fra ogni coppia di giri (lo
stimatore di Theil e Sen), in MiB per giro; gli stessi valori ci sono per
ogni gruppo. Una pendenza vicina a zero è memoria
che torna o si riusa; una pendenza positiva è memoria che ogni giro lascia.
`R1.giri.pendenza.senzaGradini.MiB` è la stessa pendenza senza le due salite
più alte, oltre 40 MiB fra un giro e il successivo: ciò che cresce a ogni giro.
Per ogni gruppo c'è anche la pendenza della sola memoria anonima
(`R1.giri.app.anon.pendenza.MiB`: heap, JIT) e della sola memoria condivisa
(`R1.giri.app.shmem.pendenza.MiB`: i buffer che WebKitGTK passa fra i
processi), dalle righe `Pss_Anon` e `Pss_Shmem` di `smaps_rollup`; il referto
le tiene anche per ogni processo. Dicono dove cresce un gruppo: sul runner
(WebKitGTK 2.52) il processo dell'app saliva di circa 6 MiB per giro prima del
limite alle [arene](#le-arene-del-processo-dellapp).
Dopo ogni giro il banco conta anche gli elementi della pagina e le animazioni
vive (`pageCount` in `memory.mjs`): `R1.giri.elementi.primo`,
`R1.giri.elementi.ultimo` e `R1.giri.elementi.pendenza`, in elementi per
giro, e `R1.giri.animazioni.ultimo`. La memoria sale e scende col GC e con le
cache di WebKit, questi numeri no: una pendenza della memoria con gli elementi
fermi è memoria del motore (JavaScriptCore, cache, allocatore), una pendenza
degli elementi è una scheda chiusa che lascia qualcosa nel documento. Sul PC
Debian, a `main` del 12 dicembre 2026, gli elementi restano 2193 in tutti e
quindici i giri, senza animazioni vive.
Il giro vale la lettura più bassa della sua quiete perché la WebView
raccoglie quando vuole ciò che la lavagna lascia aprendosi: sul runner
300–400 MiB, che senza la raccolta forzata una lettura sola trovava raccolti
o no a caso, e la pendenza saltava fra −20 e +56 MiB per giro sullo stesso
albero ([#284](https://github.com/Fubeo/Fub/issues/284)). Ciò che un giro
lascia davvero non scende, e la lettura più bassa lo tiene. Ne servono almeno
due perché la seconda raccolta forzata libera ancora circa 50 MiB che la prima
lascia, sul runner come sul PC: la quiete di solito si ferma alla terza
lettura, verso i 7 s. Il referto tiene
per ogni giro la prima lettura (`soon`), tutte le letture della quiete col
loro tempo dalla chiusura (`reads`), quando la memoria si è fermata
(`stillAtMs`, `null` se non si è fermata) e quanto è durato il
giro (`ms`); `durationMs` è la durata di tutto R1.

Prima di ogni lettura a schede chiuse (vuota, chiuse, chiuse.tardi e ogni
lettura dei giri) il banco chiede alla WebView una **raccolta
forzata** e aspetta che finisca: una raccolta piena e sincrona di
JavaScriptCore, il rilascio che WebKit fa da sé sotto memoria scarsa e
`malloc_trim`. Senza, la lettura diceva se la WebView aveva già raccolto da
sé, non quanto restava. Le letture a schede aperte non la chiedono. WebKitGTK
4.1 non ha un'API del processo dell'app per farlo (la libreria non esporta
una raccolta a comando né un evento di memoria scarsa): la fa un'estensione
web, `apps/client/bench/webview/raccolta.rs`, che
il banco costruisce con `rustc` in una cartella della corsa e che dà alla
pagina `window.__fubBenchGc`. Il gancio che la carica sta nell'app soltanto
con la feature `bench-gc` di `fub-app`, spenta di serie: l'app che si
distribuisce non sa caricare un'estensione, e con `FUB_BENCH_GC` nell'ambiente
scrive soltanto un avviso nel log. La build del banco è

```bash
cargo build --release --locked -p fub-app --features tauri/custom-protocol,bench-gc
```

e la fanno così `misura.sh` e il job `webview` della CI. In quella build l'app
carica l'estensione soltanto se trova nell'ambiente all'avvio `FUB_BENCH_GC`
con la cartella assoluta dell'estensione (`crates/fub-app/src/bench_gc.rs`):
allora la finestra principale riparte in un processo nuovo, che carica
l'estensione. Senza la variabile non succede niente. Niente comando IPC,
niente porte, niente file del vault; soltanto Linux. R1 gira su un driver
suo, con la variabile accesa, e gli altri scenari tornano su un driver
senza, così l'avvio misurato da S6 non cambia. Con l'app aperta sui sette
file il banco chiede una raccolta in più e controlla che schede e scheda
attiva restino quelle. Il referto di R1 dice in `gc` se la raccolta c'era, e
quante ce ne sono state. Chiesta a un'app costruita senza `bench-gc`, o se
l'estensione non si costruisce, R1 misura lo stesso ma è rossa, e il referto
dice «gancio assente: l'app non è costruita con bench-gc». `--gc=no` misura
senza raccolta, come prima. Ogni lettura
porta anche la PSS finita nello swap (`swap`): su una macchina sotto carico
la PSS può scendere perché il sistema ha spostato pagine, non perché la
memoria è tornata. I valori di R1 (partenza, residui, pendenze) sommano le due.

La memoria della WebView sale e scende a dente di sega, di circa 150 MiB, col
ritmo del suo GC. Con dieci giri e la retta dei minimi quadrati, una lettura
alta in cima o bassa in fondo spostava la pendenza di decine di MiB: sul
runner andava da -25 a 70 MiB per giro sullo stesso albero (#284). La mediana
delle pendenze e la raccolta forzata la tengono entro pochi MiB. Fino al 20
novembre 2026 i giri erano trenta, e ognuno rileggeva per un minuto intero
tenendo la più bassa: R1 durava 40 minuti sul runner. In dieci corse di
`main` dal 18 al 20 novembre, con la raccolta forzata, la pendenza della
prima lettura a 10 s differiva da quella della più bassa del minuto di meno
di mezzo MiB per giro, e quella dei primi quindici giri è andata da 3,8 a
9,5 MiB per giro (trenta giri: da 3,4 a 11,0). Quindici giri con la quiete
che finisce quando la memoria è ferma lasciano alla soglia lo stesso margine.
In 89 corse del runner del 29 e 30 dicembre 2026 la WebView è salita al più
due volte per corsa di un gradino di 41–110 MiB, a un giro qualsiasi: quando
cade a metà corsa la pendenza arriva a 19,6 MiB per giro senza che i giri
lascino di più (#577), e scartare i primi giri non basta. Senza i due gradini
più alti la pendenza va da 0,8 a 10,2. La CI guarda tutte e due: 15 MiB per
giro senza gradini e 30 con i gradini, la seconda rete per una perdita che
cresce a scatti. Su quelle corse, con una perdita aggiunta di 16 MiB per giro
la prima soglia diventa rossa in 88 corse su 89, con 20 in tutte. Una perdita
rada a scatti (64 MiB ogni cinque giri) in quindici giri somiglia
all'assestamento e può passare: la cerca il giro lungo della notte.
La tolleranza, fissata in K0, sta in `budgets.json`: come obiettivo (il
cancello di K3) residuo entro 50 MiB e pendenza entro 1 MiB per giro, sul
runner una volta e mezza il peggiore visto.

## Le arene del processo dell'app

Con la glibc ogni thread può avere la sua arena, fino a otto per core, e
un'arena tiene per sé le pagine liberate. Nell'app i documenti si aprono su
thread diversi: a schede chiuse la memoria in uso resta la stessa, circa
110 MiB, ma quella libera e trattenuta cresce a ogni giro. All'avvio, prima di
ogni thread, `crates/fub-app/src/allocatore.rs` limita le arene del processo
dell'app a due: ciò che libera un documento serve a quello dopo. I processi di
WebKitGTK non cambiano. Chi avvia Fub con `MALLOC_ARENA_MAX` o con
`glibc.malloc.arena_max` in `GLIBC_TUNABLES` sceglie da sé, e Fub non tocca
niente. Il log dice `malloc arenas` all'avvio.

Tre corse insieme di 20 giri sul server a 16 thread, il 30 dicembre 2026, con
lo stesso eseguibile (processo dell'app):

| Arene | Memoria anonima alla fine | Pendenza per giro | Un giro, mediana |
|---|---:|---:|---:|
| tante (`MALLOC_ARENA_MAX=160`; di serie qui 128) | 232-250 MiB | 1,5 MiB | 27,6 s |
| due, da `allocatore.rs` | 166-171 MiB | 0,1 MiB | 26,6 s |
| due, da `MALLOC_ARENA_MAX=2` | 156-174 MiB | -0,3 MiB | 26,8 s |

Le arene passano da 137 a 3. `malloc_trim` da solo non basta: rende le pagine
libere, non riunisce le arene, e quelle a pezzi restano.
