# La conformità dell'editor al prototipo: le differenze del 2026-11-21

Le differenze, area per area, che il banco della conformità ha trovato il
2026-11-21 nei 37 pezzi nuovi della mappa (cornice, banda di stato, barra
di formato, ispettore, Base nella nota, Sorgente, lanciatore, «/»). Il
riepilogo, il metodo e i controlli dopo stanno in
[La conformità dell'editor al prototipo](2026-11-21-conformita-editor.md).

> **Per chi:** chi corregge uno di questi pezzi e vuole il valore del
> prototipo accanto a quello dell'app.


Le tabelle dicono il valore del prototipo e quello dell'app a 1280 di
giorno, e i colori anche di notte; le righe valgono in tutti e quattro gli
stati, salvo quelle segnate «(1280)», solo larghe.

### La cornice: barra del titolo

File: `apps/client/src/theme/scrittoio/skin/frame.css` (`.titlebar`,
`.pill`, `.vault-chip`, `.titlebar-btn`), misure in
`apps/client/src/theme/scrittoio/structure.css` (`--titlebar-h: 40px`,
`#pill`).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `cornice.barra` | height | 44px | 40px | medio |
| `cornice.barra` | padding | destra 8px, sinistra 10px | destra 0px, sinistra 0px | basso |
| `cornice.barra` | gap | 6px | normal | basso |
| `cornice.barra` | color | rgb(23, 34, 27); notte rgb(228, 233, 230) | rgb(87, 98, 91); notte rgb(158, 167, 161) | basso |
| `cornice.pillola` | padding | destra 6px, sinistra 11px | destra 4px, sinistra 12px | basso |
| `cornice.pillola` | margin (1280) | destra 256.5px, sinistra 256.5px | destra 0px, sinistra 0px | basso |
| `cornice.pillola` | border-radius | 9px | 8px | basso |
| `cornice.pillola` | box-shadow | var(--border) 0px 0px 0px 1px inset | none | medio |
| `cornice.pillola` | font-size | 13px | 14px | medio |
| `cornice.pillola` | line-height | 18.85px | 20.3px | basso |
| `cornice.pillola` | background-color | rgb(234, 240, 236); notte rgb(31, 41, 34) | rgb(220, 230, 221); notte rgb(15, 26, 19) | medio |
| `cornice.pillola` | height | 30px | 28px | medio |
| `cornice.pillola-testo` | font-size (1280) | 13px | 14px | medio |
| `cornice.pillola-testo` | line-height (1280) | 18.85px | 20.3px | basso |
| `cornice.vault` | padding | sinistra 8px | sinistra 6px | basso |
| `cornice.vault` | border-radius | 7px | 8px | basso |
| `cornice.pulsante` | gap | normal | 4px | basso |
| `cornice.pulsante` | border-radius | 7px | 8px | basso |
| `cornice.pulsante` | font-size | 13px | 12px | basso |
| `cornice.pulsante` | line-height | 18.85px | 17.4px | basso |

Viste in foto (`01-barra-titolo-*`, `07-barra-titolo-700-*`):

- **alta**: a 700 px l'app riduce la pillola a una lente sola e il vault
  alla sua icona; il prototipo tiene la pillola con «Cerca o esegui un
  comando…», il tasto `Ctrl O` e il nome del vault. Regola in
  `structure.css`: sotto 960 px sparisce il nome del vault, sotto 860 px
  `#pill` diventa largo quanto un pulsante e perde titolo e posto;
- media: la pillola del prototipo ha davanti il posto («Progetti ›»);
  l'app no;
- bassa: il tasto nella pillola, «Ctrl 0» in carattere fisso nel
  prototipo, «Ctrl+O» nell'app.

### La cornice: banda di stato

File: `apps/client/src/theme/scrittoio/skin/frame.css` (`.status-band`,
`.status-item[data-tone]::before`, `.status-mode`), altezza in
`structure.css` (`--status-h: 26px`).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `banda.fascia` | height | 32px | 26px | medio |
| `banda.fascia` | padding | destra 6px | destra 12px | basso |
| `banda.fascia` | gap | 14px | 12px | basso |
| `banda.salvato` | width | 7px | 6px | basso |
| `banda.salvato` | height | 7px | 6px | basso |
| `banda.salvato` | border-radius | 50% | 999px | basso |
| `banda.salvato` | background-color | rgb(0, 110, 70); notte rgb(83, 196, 142) | rgb(73, 112, 10); notte rgb(143, 187, 95) | medio |
| `banda.salvato` | margin | destra 6px | destra 0px | basso |
| `banda.modo` | padding | destra 8px, sinistra 8px | destra 6px, sinistra 6px | basso |
| `banda.modo` | gap | 6px | 4px | basso |
| `banda.modo` | border-radius | 7px | 6px | basso |
| `banda.modo` | font-weight | 500 | 400 | medio |
| `banda.modo` | color | rgb(23, 34, 27); notte rgb(228, 233, 230) | rgb(87, 98, 91); notte rgb(158, 167, 161) | medio |
| `banda.modo` | height | 26px | 22px | medio |
| `banda.modo-freccia` | width | 14px | 12px | basso |
| `banda.modo-freccia` | height | 14px | 12px | basso |

Il pallino «Tutto salvato» dell'app usa `--success` (#49700a di giorno),
il prototipo l'accento: la scelta del token va confermata prima di
correggerla. Viste in foto (`02-banda-*`, `07-banda-700-*`):

- media, **manca nell'app**: i suggerimenti dei tasti al centro della banda
  (`.hint`: «/ inserisce un blocco · @ persone e date · Ctrl O cerca o
  esegue · Esc seleziona il blocco»);
- bassa: l'app aggiunge «2 min di lettura», che il prototipo non ha;
- (già misurato sopra) il modo «Scrittura» nel prototipo è in colore
  testo e semigrassetto, con la matita piena; nell'app è attenuato.

### La barra di formato

File: `apps/client/src/theme/scrittoio/skin/menus.css`
(`.format-bar-follow`, righe 784–900).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `barra.superficie` | font-size | 13px | 12px | medio |
| `barra.superficie` | line-height | 18.85px | 17.4px | basso |
| `barra.superficie` | color | rgb(23, 34, 27); notte rgb(228, 233, 230) | rgb(87, 98, 91); notte rgb(158, 167, 161) | medio |
| `barra.superficie` | height | 34px | 36px | medio |
| `barra.pulsante` | font-size | 13px | 12px | medio |
| `barra.pulsante` | line-height | 18.85px | 15.6px | basso |
| `barra.pulsante` | opacity | 1 | 0.4 | basso |
| `barra.stile` | font-size | 13px | 12px | medio |
| `barra.stile` | line-height | 18.85px | 15.6px | basso |
| `barra.freccia` | width | 14px | 12px | basso |
| `barra.freccia` | height | 14px | 12px | basso |
| `barra.inserisci` | font-size | 13px | 12px | medio |
| `barra.inserisci` | line-height | 18.85px | 15.6px | basso |

L'opacità di `barra.pulsante` non è un difetto della pelle: nella scena
«Annulla» è spento perché la nota non ha ancora una storia, nel prototipo
è acceso. In foto (`03-barra-formato-*`) la barra è molto vicina al
prototipo; il pulsante dei compiti ha un'icona diversa (elenco numerato al
posto della casella): visibilità bassa.

### L'ispettore

File: `apps/client/src/theme/scrittoio/skin/frame.css` (`.inspector-tabs`,
riga 628) e `structure.css` (`#right-pane`, riga 639).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `ispettore.superficie` | width (1280) | 268px | 264px | medio |
| `ispettore.superficie` | padding (1280) | 4px 10px 10px 6px | 0px | medio |
| `ispettore.superficie` | background-color (1280) | rgba(0, 0, 0, 0) | rgb(231, 239, 233) | medio |
| `ispettore.schede` | margin (1280) | destra 0px, sotto 12px, sinistra 0px | destra 12px, sotto 6px, sinistra 12px | basso |
| `ispettore.schede` | border-radius (1280) | 10px | 8px | basso |
| `ispettore.schede` | background-color (1280) | rgb(234, 240, 236); notte rgb(31, 41, 34) | rgb(220, 230, 221); notte rgb(15, 26, 19) | medio |
| `ispettore.schede` | height (1280) | 32px | 30px | medio |
| `ispettore.scheda-scelta` | border-radius (1280) | 8px | 6px | basso |
| `ispettore.scheda-scelta` | box-shadow (1280) | filo 1 px + ombra 0 1 3 | ombra 0 1 1 + 0 6 20, senza filo | medio |
| `ispettore.scheda-scelta` | background-color (1280) | rgb(252, 254, 253); notte rgb(19, 28, 22) | rgb(255, 255, 255); notte rgb(30, 41, 35) | medio |
| `ispettore.scheda-scelta` | height (1280) | 28px | 26px | basso |
| `ispettore.scheda` | border-radius (1280) | 8px | 6px | basso |
| `ispettore.scheda` | height (1280) | 28px | 26px | basso |

Il fondo delle schede del prototipo (#eaf0ec, #1f2922) è `--tray-2`, lo
stesso vassoio che tre eccezioni di Esporta già giustificano: l'app usa
`--bg-hover`. Se la tabella del piano lo traduce allo stesso modo, la
differenza di fondo diventa un'eccezione, non un difetto. Viste in foto
(`04-ispettore-*`):

- media: le schede non sono le stesse né nello stesso ordine. Prototipo:
  Struttura, Collegamenti, Commenti (con il numero), Compiti, Versioni;
  app: Struttura, Collegamenti, Proprietà, Versioni, Commenti, senza
  Compiti (già in `DA_COPRIRE` come `compiti.ispettore`);
- bassa: la scena del banco apre l'ispettore su Collegamenti, il
  prototipo su Struttura: la scheda scelta si confronta su due schede
  diverse.

### La Base dentro una nota

File: `apps/client/src/theme/scrittoio/skin/editors.css` (`.base-tool`
riga 3614, `.base-table` riga 4085, `.base-add-row-button` riga 4193) e,
per la tabella, `apps/client/src/theme/scrittoio/skin/document.css`
(`.markdown-rendered table`, riga 2658).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `base.vista-scelta` | line-height | 18.2px | 18.85px | basso |
| `base.vista` | line-height | 18.2px | 18.85px | basso |
| `base.attrezzo` | padding | destra 8px, sinistra 8px | destra 6px, sinistra 6px | basso |
| `base.attrezzo` | line-height | 18.2px | 18.85px | basso |
| `base.attrezzo` | opacity | 1 | 0.5 | medio |
| `base.tabella` | font-size | 13px | 9.75px | alto |
| `base.tabella` | border-collapse | collapse | separate | alto |
| `base.nuova-riga` | font-weight | 400 | 500 | medio |
| `base.nuova-riga` | color | rgb(87, 98, 91); notte rgb(158, 167, 161) | rgb(23, 34, 27); notte rgb(228, 233, 230) | medio |

**La tabella a 9,75 px è un difetto vero.** La Base incorporata sta dentro
`.markdown-rendered`, e `.markdown-rendered table` (specificità 0,1,1)
batte `.base-table` (0,1,0): la tabella della Base prende `font-size:
0.75em`, `display: block` e i bordi separati delle tabelle Markdown. In
foto (`05-base-*`) le intestazioni e le date sono piccole, il resto delle
celle torna a 13 px per regola propria. La correzione sta nel selettore
delle tabelle Markdown (escludere le tabelle della Base) o in un selettore
della Base più forte.

Viste in foto:

- media: l'app mette sopra la tabella le pastiglie di filtro e ordine, una
  riga di spiegazione («Questa Base è un blocco dentro la nota…»), il
  pulsante «Apri come file» e «Risultati: 7 di 7»; il prototipo va dritto
  alla tabella;
- media: a 1280 la tabella dell'app esce a destra (l'ultima colonna è
  tagliata e scorre), quella del prototipo sta nella colonna;
- media, **manca nell'app** (già in `DA_COPRIRE`, #421): le pastiglie di
  Stato nelle celle, scritte come testo; la riga dei totali c'è.

### La Sorgente

File: `apps/client/src/theme/scrittoio/skin/document.css`
(`.pane-editor[data-markdown-mode="source"] .cm-content`).

| Pezzo | Proprietà | Prototipo | App | Visibilità |
|---|---|---|---|---|
| `sorgente.testo` | font-size (1280) | 13px | 14px | medio |
| `sorgente.testo` | white-space (1280) | pre-wrap | break-spaces | basso |

In foto (`06-sorgente-*`) i colori della sintassi coincidono; l'app ha un
trattino solitario in alto a destra del foglio e la riga del titolo su un
fondo proprio (la riga attiva): visibilità bassa.

### Lanciatore e «/»

I 10 pezzi nuovi (elenco, nome, posto e dati dell'anteprima del
lanciatore; nomi e icone delle tessere e delle righe del menu «/»; testo
del disegno; l'icona della testata) sono uguali al prototipo in tutti gli
stati.

### Telefono

Il banco non ha uno stato telefono: `STATI` della mappa ha solo 1280 e
700. I 15 pezzi del prototipo che compaiono solo stretti (fra cui
`.peek`, `.k-cols`, `.lift-more` e la banda del telefono) non sono
confrontati da nessuna parte.
