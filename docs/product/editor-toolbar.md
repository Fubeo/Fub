# La barra di formato

> **Per chi:** chi scrive nelle note e chi aggiunge un comando o un gruppo
> alla barra di formato.
> **Risultato:** sapere che cosa mostra la barra sopra il foglio, come segue
> il blocco del cursore e come si sceglie la sua forma.

## La barra che segue il blocco

Sopra il foglio, in Scrittura e in Sorgente, la barra di formato dice dove
sta il cursore. Nella forma compatta, di serie, tiene poche cose fisse:
annulla e ripeti; lo stile del blocco, che lo dice a parole («Testo»,
«Titolo 2», «Compito») e apre «Trasforma in» (Testo, Titolo 2 e 3,
Citazione, Elenco puntato, Elenco di attività, e «Altri titoli ▸»; in
Scrittura ogni voce dice la sua scorciatoia della serie Ctrl Alt, da Ctrl
Alt 0 per il testo a Ctrl Alt 8 per il codice, come il prototipo);
grassetto, corsivo, link (fa ciò che fa Ctrl K: la finestra «Collegamento»
in Scrittura, il wikilink in Sorgente, con la scelta della nota se è vuoto), elenco e compito; i comandi che un plugin mette
nella barra. A destra «+ Inserisci» apre gli stessi blocchi del «/», coi
nomi scritti e divisi per sezione (ciascuna col suo titolo), con un campo
per cercarli: ogni voce ha la figura in un riquadro, la spiegazione sotto il
nome e a destra come la si scrive; il piede lo ricorda. Si inseriscono sotto
il blocco del cursore.

Accanto ai pulsanti fissi compare il gruppo del blocco del cursore, col suo
nome sul velo d'accento:

| Blocco | Gesti |
| --- | --- |
| Compito | Scadenza (il calendario, che scrive `📅 AAAA-MM-GG`), Promemoria |
| Riquadro | il tipo, Ripiegabile (scrive o toglie il `+` dopo il tipo); di riquadri annidati, quello più interno che contiene il cursore. Le colonne non hanno un gruppo |
| Base | A tutta pagina |
| Trasclusione | Apri l'origine (la nota, al titolo o al blocco), Modifica qui (una sezione) o Scrivi qui (un blocco sincronizzato) |
| Scheda (un file mostrato nella nota) | Apri, Attiva, Annota, Mostra come, Larghezza, Affianca, Togli dalla nota: [Schede vive](live-cards.md) |
| Tabella | Riga (sotto la riga attiva), Ordina (crescente, sulla colonna attiva), In foglio |
| Codice | il linguaggio, Copia |
| Diagramma (un recinto `mermaid` disegnato) | Stile (il menu dello stile, sotto il pulsante), Sorgente (lo apre o lo chiude), Ingrandisci |
| Immagine | Larghezza, Testo alternativo |

Il gruppo lo dichiara la superficie, con i comandi e i gesti che già ha: chi
non scrive (sola lettura) vede soltanto quelli che non scrivono. Fra due
blocchi, in un paragrafo e con una selezione su più blocchi il gruppo non
c'è. Cambia soltanto quando il cursore cambia blocco, dopo una pausa breve:
chi scrive di fila non fa lavoro per battuta. Mentre il fuoco è nella barra o
in un suo menu il gruppo resta quello da cui si è partiti; un gruppo nuovo
si annuncia una volta a chi usa un lettore di schermo. La barra ha un solo
punto di tabulazione, e le frecce vi si muovono dentro. Nella finestra
stretta ciò che non entra scende in «…», per ultimo il gruppo del blocco; al
telefono la barra sta sopra la tastiera e i gesti si dicono con la figura.
Al tocco (nessun puntatore che passi sopra le cose; un tablet col mouse segue
il mouse, anche collegato a nota aperta) il gruppo del blocco del
cursore è il secondo livello di presenza: sta nella barra sopra la tastiera
su un velo d'accento, e quando la riga non basta scendono in «…» prima i
fissi, annulla e ripeti compresi; la scena `mobile-tocco-02-cursore` del
banco lo fotografa.

Conta anche la larghezza del foglio, non solo quella della finestra: due
fogli affiancati sono stretti anche in una finestra larga. Sotto i 620 px il
testo tiene 60 px a sinistra, per la maniglia dei blocchi, e 24 a destra, e
la copertina segue; da 540 «Inserisci» resta il suo «+», col nome nel
suggerimento; da 400 la barra toglie annulla e ripeti (restano dalla tastiera),
da 340 anche gli elenchi (restano nel «/» e in «Inserisci»):
questi due gruppi non scendono in «…». La sbirciata, sotto i 620 px, lascia
a vista solo una striscia di 40 px della nota. Al telefono valgono le regole
sue.

Un'immagine, il richiamo di una nota o un collegamento scelto dalle proposte,
inseriti col cursore dentro un wikilink o un incorporamento, vanno subito dopo
la sua chiusura, senza spezzarlo. Lì il pulsante del link è spento.

## Le forme della barra

L'impostazione `editor.toolbar` sceglie la forma: `compatta` (di serie),
`completa` (tutti i pulsanti, la fila della pre-alpha) o `nascosta` (resta
la mini-barra sul testo scelto, che di serie compare anche con la barra
compatta e non con quella completa). Il comando «Mostra o nascondi la barra di
formato», nel menu Vista, alterna `nascosta` e l'ultima forma visibile. Una
sola fonte: `chrome.formatbar.visible` spento da un Fub di prima vale
`nascosta` finché `editor.toolbar` non c'è, e non si riscrive mai. La
bolla della selezione e la mini-barra restano intere in ogni forma. Le scene
`barra-blocco-*` del banco la fotografano, e `mobile-keyboard` al telefono.

I menu sul testo scelto (la mini-barra) e il «/» sono in
[Tasto destro, mini-barra e «/»](editor-menus.md); le modalità della nota in
[Scrittura](editor-writing.md).

## Dove sta nel codice

- `apps/client/src/panels/format-bar.ts`: la barra che segue il blocco (lo
  stile, il gruppo del blocco, «+ Inserisci», le forme e `toolbarFormOf`);
  `apps/client/src/editors/core/registry.ts`: la porta `blockGroup`;
  `apps/client/src/editors/text/profiles/markdown/block-groups.ts`: i gruppi della nota;
  `apps/client/src/desktop-shell.ts`: `data-toolbar` e `shell.toolbar.toggle`;
  `crates/fub-host/src/settings/editor_specs.rs`: `editor.toolbar`;
  `apps/client/src/theme/scrittoio/skin/menus.css`: la sua veste;
- `apps/client/bench/scene/shell-scrittura.mjs`: le scene `barra-blocco-*`;
  `mobile-keyboard` in `altre-pagine.mjs`.
