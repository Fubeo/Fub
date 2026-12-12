# Il margine a riquadri

> **Per chi:** chi usa la barra destra sul computer per tenere sott'occhio più
> viste insieme (struttura, cronologia, collegamenti, proprietà, calendario,
> compiti).
> **Risultato:** capire come il margine organizza le schede per tipo di file e
> per il Vault, e come ricorda la disposizione scelta.
> **Fonte autorevole:** `apps/client/src/ui/margin/model.ts`,
> `apps/client/src/ui/margin/render.ts` e `apps/client/src/ui/views.ts`.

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
«Legami», «Grafo»); una scheda rinominata tiene il suo nome. Un secondo clic
sulla scheda attiva (o «Rinomina» nel suo menu) la modifica sul posto: la
figura diventa un bottone che apre le figure in una griglia da sei, il nome
un campo. Il campo resta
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

Ogni scheda può ospitare più riquadri impilati, ciascuno con la propria altezza
(`fit` quanto il contenuto, `fill` a filo del fondo — al più uno per scheda —
oppure un'altezza fissa in pixel fra `76` e `1600`).

La disposizione si salva nello stato di vista del vault sotto la chiave
`margin.layout` (con migrazione una volta sola dal precedente `inspector.tab`).
Sul telefono resta la barra a scheda singola.
