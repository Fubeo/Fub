# Riquadri e lettura

> **Per chi:** chi legge note lunghe o documenti e vuole riprendere da dove
> aveva lasciato, oppure scegliere di ripartire sempre dall'inizio.
> **Risultato:** capire come Fub ricorda il punto di lettura per ogni file del
> vault e quali preferenze governano la ripresa.
> **Fonte autorevole:** `apps/client/src/state/resume.ts`,
> `crates/fub-host/src/settings/legato_specs.rs` e
> `crates/fub-host/tests/legato_settings.rs`.

## Riprendere da dove eri

Quando chiudi o cambi una nota o un documento, Fub salva il punto di lettura
(`SurfaceScrollPoint`) nello stato di vista del vault (`resume.spots`, fino a
400 file più recenti). Alla riapertura:

- con **Riapri un file** (`files.resume`, preferenza di macchina) impostata su
  **Dove l'avevi lasciato** (`spot`, predefinita), il riquadro torna al punto
  salvato;
- con **Dall'inizio** (`top`), una superficie montata da capo parte sempre in
  cima (le schede già aperte e parcheggiate restano dove le avevi lasciate);
- un'apertura con pagina esplicita (`#page=N`) o un salto a un titolo/blocco
  (`reveal`) vince sempre sulla ripresa: anche se arriva quando il file è già
  aperto, la ferma e toglie l'avviso.

Il punto è del file e non del suo nome (`apps/client/src/state/file-names.ts`, la
stessa regola della pagina letta di un PDF). Rinominato o spostato, da solo o con
la cartella, il file lo porta con sé, anche se è successo a Fub chiuso e
l'apertura del vault lo riconosce; un file che prende il nome di prima comincia
da capo. Cancellato il file, il punto se ne va: un file nuovo con quel nome non lo
eredita, e un ripristino dal cestino col suo nome lo ridà finché il vault resta
aperto. Se all'apertura i punti salvati non si leggono, Fub riprova prima di
scriverne di nuovi e li unisce: finché non ci riesce non tocca quelli sul disco.

L'impostazione **Dillo quando riprende** (`files.resume-note`, predefinita
accesa) controlla il breve avviso sul fondo del foglio quando la ripresa sposta
la vista, con il comando per tornare in cima.

## Catena e scorrimento legato

Quando lo stesso file è aperto in due o più riquadri (o un riquadro è già
collegato), nell'intestazione del riquadro compare il pulsante **catena**
(`.lk-btn`):

- con **Lo stesso file in due riquadri** (`panes.link`, preferenza di macchina)
  su **Con la catena** (`chain`, predefinita), i riquadri scorrono indipendenti
  finché non fai clic sulla catena;
- su **Da sé** (`auto`), i riquadri sullo stesso file scorrono insieme subito;
  un clic sulla catena li separa per la sessione corrente finché restano almeno
  due riquadri su quel file.

La catena c'è in ogni riquadro che mostra il file, e se ne va quando il file
resta in uno solo e il riquadro non è collegato. In un riquadro largo al
massimo 240 px coprirebbe il nome: diventa la voce **Fai scorrere insieme i
riquadri di questo file** in cima al menu «…», con la spunta quando scorrono
insieme, e «…» prende il segno del comando acceso.

## L'avviso di ripresa

Quando **Dillo quando riprende** (`files.resume-note`) è acceso e la ripresa
sposta il riquadro a fuoco lontano dall'inizio (e il file non è già aperto in
un altro riquadro), in basso al centro compare la pillola **«Ripreso… ·
Dall'inizio»** (`.rp-pill`). Si chiude da sola dopo 4 secondi (estesi di 1,5 s
se il puntatore o il fuoco sono sopra), oppure appena scorri dopo 600 ms
dall'arrivo; il pulsante **Dall'inizio** riporta il riquadro in cima.

## Avanzamento di lettura nei PDF lunghi

Su un PDF di almeno **12 pagine**, una riga sottile sotto il nome del file nella
testata del riquadro (`.rp-bar`) dice fin dove sei arrivato a leggere: la pagina
più lontana a cui ti sei fermato, sulle pagine del file. Una pagina conta quando
si vede e il foglio sta fermo da 160 ms: quelle attraversate scorrendo no, e
tornare indietro non abbassa la riga. Nel riquadro senza fuoco la riga è più
chiara. La percentuale sta nel suggerimento della testata, col percorso (sul
formato e sulla cartella: sul nome resta quello della rinomina), e nella tavola dei file aperti (**Ctrl Tab**), nell'anteprima accanto al numero delle
pagine («240 pagine · letto il 16%», `.sw-read`); la tavola la sa dei PDF già
mostrati da quando il vault è aperto, perché il numero delle pagine lo dice solo
il lettore.

**Quanto hai letto nei PDF lunghi** (`files.read-progress`, accesa di serie)
toglie o rimette tutte e due subito; spenta, Fub continua a ricordare la pagina.

La pagina sta nello stato di vista del vault, `resume.read`, per al più 400 file:
oltre, escono quelli letti da più tempo. Segue il file quando cambia nome o
cartella; di un file eliminato resta, così un ripristino la ritrova.
