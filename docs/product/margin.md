# Il margine a riquadri

> **Per chi:** chi usa la barra destra sul computer per tenere sott'occhio più
> viste insieme (struttura, cronologia, collegamenti, proprietà, calendario,
> compiti).
> **Risultato:** capire come il margine organizza le schede per tipo di file e
> per il Vault, e come ricorda la disposizione scelta.
> **Fonte autorevole:** `apps/client/src/ui/margin/model.ts`,
> `apps/client/src/ui/margin/vault-layout.ts`,
> `apps/client/src/ui/margin/render.ts`, `apps/client/src/ui/margin/count.ts`
> e `apps/client/src/ui/views.ts`.

## Schede del file e schede del Vault

Sul computer (`finePointer`), la barra destra (`#right-pane[data-margin="pila"]`)
mostra una pila di **riquadri** (`.box`), raggruppati in due famiglie di schede:

- **a sinistra**, le schede del file a fuoco (note `.md`, disegni `.svg`,
  documenti `.docx`, lavagne `.canvas`, ecc.): cambiano automaticamente quando
  cambia il tipo di file nel riquadro a fuoco;
- **a destra**, le schede del **Vault**: «Agenda» (Calendario e Compiti) e
  «Tag e ricerche» (Tag e Ricerche salvate). Restano sempre visibili nello
  stesso posto, indipendentemente dal file aperto.

I nomi di serie delle schede sono quelli del prototipo (per una nota «Nota»,
«Legami», «Grafo»); una scheda rinominata tiene il suo nome. «Nome e figura…»
nel menu di una scheda, o F2, la modifica sul posto; per le schede del file
basta anche un secondo clic su quella attiva. La
figura diventa un bottone che apre le figure in una griglia da sei, il nome
un campo che sta sopra il nome, largo quanto lui. Il campo resta
aperto mentre si sceglie la figura; nome e figura si salvano insieme con Invio,
uscendo dal campo o con un gesto altrove, ed Esc lascia tutto com'era.

Nei riquadri dei Tag e delle Ricerche salvate ogni voce è una riga sola, come
nel prototipo: figura, nome e conteggio. La riga intera cerca il tag o esegue
la ricerca; la spunta per scegliere più tag ed «Elimina» di una ricerca
compaiono al passaggio del puntatore (la spunta resta visibile finché c'è una
scelta). Il modulo per salvare una ricerca nuova sta nella sezione chiusa
«Nuova ricerca». I Compiti si dividono per scadenza nei cinque gruppi di
[Compiti e promemoria](tasks-and-reminders.md#come-sono-raggruppati). Nei Collegamenti ogni nota che cita quella aperta è una
riga con la sua figura, il nome e, sotto, la frase che la cita su una riga
sola; i titoli delle parti (In entrata, Dalle proprietà, In uscita) sono
piccoli come nel prototipo. Nelle Proprietà ogni proprietà è una riga: chiave
a sinistra e valore accanto, che si corregge sul posto (il campo mostra la
cornice solo quando lo si tocca; un elenco vi sta su una riga, `[mostra, tema]`, e si corregge nella stessa forma); «Rimuovi» compare al passaggio e il modulo
per una proprietà nuova sta nella sezione chiusa «Nuova proprietà».

Per un'immagine, un audio o un video le schede sono due, come nel prototipo.
«Proprietà del file» dice formato, misure (per una foto anche i megapixel),
durata, peso e cartella; per una foto aggiunge «Scatto», con macchina,
obiettivo, esposizione, data e autore letti dall'EXIF del file (JPEG, PNG,
WebP). Se il file non li porta, il riquadro lo dice. Le misure e la durata
arrivano appena il lettore le sa. «Nelle note» elenca le note che mostrano o
citano il file, con la frase dove lo fanno; un clic o Invio apre la nota, e
l'elenco si rilegge quando cambiano dei link. Senza note il riquadro mostra
come incorporarlo (`![[nome]]`).

Accanto al nome del riquadro sta una nota piccola, come nel prototipo: per il
Calendario il mese in tre lettere, per gli altri quante cose elenca (i titoli
della Struttura, le versioni, i collegamenti in entrata e in uscita, le
proprietà, i compiti aperti, i tag, le ricerche salvate, le copie di sicurezza,
le note del grafo locale). Il numero si ricava da ciò che la vista ha disegnato
(`apps/client/src/ui/margin/count.ts`): dove la lista è tagliata non compare,
invece di dire un numero più basso del vero, e uno zero non si scrive.

Ogni scheda può ospitare più riquadri impilati, ciascuno con la propria altezza
(`fit` quanto il contenuto, `fill` a filo del fondo — al più uno per scheda —
oppure un'altezza fissa in pixel fra `76` e `1600`). Nella scheda di serie di un
disegno i Livelli sono alti 240 px e la Cronologia prende lo spazio che avanza;
se non ne avanza, la pila scorre.

La disposizione si salva nello stato di vista del vault sotto la chiave
`margin.layout`. La prima volta, quando manca, la scheda scelta nel vecchio
ispettore (`inspector.tab`) si converte e si scrive subito; poi sul computer
`inspector.tab` non si legge più. Sul telefono resta la barra a scheda singola,
che si chiama ancora «Ispettore».

La disposizione appartiene al vault e non alla barra, che si rifà a ogni cambio
dei pannelli del documento (`apps/client/src/ui/margin/vault-layout.ts`). Si
legge una volta sola. Ogni modifica fatta mentre sta ancora arrivando
(riquadri, altezze, nomi, ordine, schede) si rifà su di lei: non la annulla e
non la sovrascrive, anche se intanto la barra si è rifatta. Se la lettura
**fallisce** non si scrive niente: le modifiche valgono in memoria, e si riprova
alla prossima modifica o quando la barra si rifà.

Ogni modifica si scrive subito, una scrittura alla volta, col nome del suo vault:
quello che si apre dopo non la riceve mai. Finché non è sul disco la disposizione
conta come un campo aperto ([Lasciare la pagina](../architecture/page-leaving.md)):
la chiusura della finestra, la chiusura, la riapertura e il cambio del vault la
aspettano, e la ricarica chiede. Se non si scrive, la prima chiusura si ferma e
dice perché; la seconda riprova e poi esce.

Senza un file a fuoco la parte del file dice «Nessun file a fuoco.»; con un
file di un tipo che non ha schede dice «Nessuna scheda per questo file.». Le
schede del Vault restano in tutti e due i casi.

## Riquadri: aggiungere, togliere, spostare

- Il **menu «+»** elenca i riquadri che la scheda può avere: un clic li accende
  o li spegne e il menu resta aperto. In fondo ci sono le schede nuove; senza un
  file a fuoco resta «Nuova scheda del Vault…». Un riquadro più alto di 280 px
  nasce a 240.
- La **testata** si trascina per riordinare, o sopra un'altra scheda dello
  stesso gruppo per spostarlo lì. Un clic sulla maniglia, o «⋯», apre il menu
  con altezza, posto e schede. Da tastiera Ctrl+Maiusc+↑/↓ riordina, tranne
  mentre si scrive in un campo.
- Spostarlo in una scheda che lo ha già apre quella scheda e lo mostra; qui non
  si toglie nulla.
- Il **bordo in basso** cambia l'altezza e si aggancia, a 7 px, alle guide:
  «a filo del fondo», «tutto il contenuto», «come «…»» (l'altezza di un altro
  riquadro), un terzo, metà e due terzi della barra. Con Alt non si aggancia; un
  doppio clic torna al contenuto, un clic senza muovere non cambia niente. Da
  tastiera: ↑/↓ di 16 px (64 con Maiusc),
  Inizio al minimo, Fine al contenuto, Invio o Spazio per il menu.

### Come si muovono

Un'altezza che cambia (tasti, menu, doppio clic) cresce o si stringe con la
molla Morbido e gli altri riquadri le vanno dietro. Un riquadro aggiunto si apre
fino alla sua altezza e va in vista; uno tolto o spostato si chiude, e la scheda
d'arrivo si accende per 900 ms. Mentre si trascina una testata le altezze stanno
ferme, e l'etichetta sotto il puntatore dice «Sposta in «…»».

La disposizione cambia e si salva subito, senza aspettare il moto: a chiudersi è
un'immagine inerte del riquadro, fuori dal fuoco, dai clic e dai lettori di
schermo. Un secondo gesto parte da ciò che si vede e conta le altezze a riposo;
«Annulla» a metà toglie l'immagine e rimette il riquadro. Cambiare scheda o
file, o rifare la barra, ferma tutto. Col moto ridotto si passa subito allo
stesso stato finale. Le corse stanno in `apps/client/src/ui/margin/motion.ts`.

## Schede: scorrerle, riordinarle, eliminarle

- Le frecce e la rotella passano alla scheda vicina e ai capi si fermano;
  Ctrl+Maiusc+←/→ riordina dentro il gruppo; Canc elimina e il
  fuoco passa alla scheda che resta scelta; Maiusc+F10 apre il menu. A ogni gruppo resta almeno una scheda. Cambiando scheda la pila entra
  scorrendo dal lato della scheda scelta, la luce scorre sulla scheda e le due
  larghezze si danno il cambio con la molla, salvo col moto ridotto. Aprendo
  nome e figura la luce si adatta al campo, che cresce col nome.
- Una scheda nuova del Vault nasce con la figura del Vault, una del file con
  quella della nota.
- Se la fila non ci sta si accorcia prima il nome della scheda scelta; poi le
  ultime vanno nel «⋯N» del loro gruppo, dal gruppo che ne mostra di più e a
  parità dal Vault. La scheda ricordata di ogni gruppo resta in fila. Le frecce
  e la rotella arrivano anche a quelle nel «⋯N».

## Annulla

Togliere un riquadro, eliminare una scheda e «Rimetti le schede di serie» danno
un avviso con «Annulla», che disfa quella sola azione sulla disposizione di
adesso: ciò che si è cambiato dopo resta. Per le schede di serie si uniscono i
riquadri uno per uno: torna ciò che c'era, resta ciò che dopo si è aggiunto,
tolto, spostato o ridimensionato. L'avviso vale anche dopo che la barra si è
rifatta; premuto in un altro vault cambia la disposizione del suo. Un riquadro la cui scheda non c'è più
torna nella scheda ricordata del suo gruppo. Dopo uno spostamento l'avviso dice
la scheda d'arrivo e «Mostra» la apre. La regola sta in
`apps/client/src/ui/margin/undo.ts`.

## Per chi monta un riquadro

- Una view dichiarata nella barra destra (`right_sidebar`) diventa un riquadro
  col suo id (`data-box`). Se segue il documento può stare nelle schede di ogni
  tipo di file; se non segue niente, solo in quelle del Vault.
- Un pannello di superficie (`SurfacePanels`) diventa un riquadro del gruppo
  del file a fuoco. Le view che la superficie copre (`covers`) non si vedono
  finché resta a fuoco: la scheda tiene il loro posto.
- Un riquadro la cui view manca (componente spento, Risorse del disegno senza
  il Completo) non si mostra, ma resta nella disposizione. Chi riordina, il
  menu e le guide contano soltanto i riquadri che si vedono.
- Una scheda di serie nuova è una riga di `DEFAULT_TABS` in
  `apps/client/src/ui/margin/model.ts`: chi ha già una disposizione salvata la
  riceve solo se il suo gruppo non aveva schede.
- `selectInspectorTab(id)` (`ui/views.ts`) porta in vista un riquadro: se si
  vede già resta la scheda di adesso, altrimenti apre la prima scheda del suo
  gruppo che lo contiene, o lo aggiunge a quella corrente. Il titolo si accende
  per un attimo, salvo col moto ridotto. Risponde `false`, senza cambiare scheda, se il
  riquadro non esiste o adesso non si può vedere: uno che segue il documento
  senza un file a fuoco, o quello di un altro tipo di file.
