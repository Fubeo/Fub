# Disegno di Excalidraw

La superficie che apre i file di Excalidraw (`.excalidraw.md`, o una nota con
`excalidraw-plugin` nell'intestazione) come disegno; come la si sceglie è in
[superfici dell'editor](editor-surfaces.md).

Il disegno di Excalidraw (`spatial/exv-surface.ts`) mostra nella riga del
foglio le forme, le linee, i tratti e i testi (`exvWords`, «Disegno vuoto» se
non c'è niente) al posto delle parole. Un elemento con un collegamento porta un
tondo all'angolo in alto a destra, alla misura dello schermo: `[[nota]]` apre la
nota risolta dal disegno (a lato con Ctrl), una nota che manca ha il tondo
tratteggiato e si crea, un indirizzo `http(s)` ammesso da `isAllowedLink` si
apre fuori. Gli altri schemi non hanno tondo. I tondi si raggiungono col Tab e
si aprono con Invio o Spazio; aprire il disegno non scrive nulla. La riga dei
suggerimenti, col fuoco nel disegno, dice i tasti della modalità
(`exvHints` in `spatial/hints.ts`, come `exHints` del simulatore).

Il tratto si guarda a mano, come lo disegna Excalidraw, o pulito come il resto
di Fub: l'impostazione `draw.excalidraw-stroke` (`hand` o `clean`, di questa
macchina, dichiarata da `fub.draw` in `crates/fub-features/src/draw.rs`) si
sceglie in Impostazioni › Componenti › Da Obsidian e nella riga «Tratto» del
riquadro dello zoom. Cambia la mano dei bordi, i riempimenti a tratteggio e la
famiglia dei testi (anche quella del campo in cui si scrive); il file non
cambia. I disegni aperti la seguono subito (`spatial/excalidraw-stroke.ts`); una
scrittura che non riesce lo dice e torna al tratto di prima.

In Modifica gli strumenti dell'astuccio lavorano sul disegno
(`spatial/exv-edit.ts`, geometria in `spatial/exv-geom.ts`): scelta col clic,
Maiusc e la banda (una forma senza riempimento si prende dal bordo),
spostamento con le frecce agganciate che seguono le forme, rettangolo, rombo,
ellisse, freccia che si aggancia alle forme che tocca, linea, tratto a mano,
gomma, le maniglie che stirano la scelta dal lato opposto (Maiusc, o un testo
nella scelta, tiene le proporzioni), il testo: lo strumento o il doppio clic
aprono un riquadro sopra la tela, dentro una forma il testo va a capo sulla sua
larghezza e la forma cresce se non ci sta, e un testo libero a larghezza fissa va a
capo sulla sua e cresce in altezza. Il riquadro sta lettera su lettera sopra
il testo disegnato, girato come lui (`exv-type-place.ts`); il doppio clic mette il
cursore sulla lettera cliccata, Invio sceglie tutto. Esc, Ctrl Invio o un clic fuori lo
chiudono e lo scrivono, un testo svuotato si toglie. Ctrl D duplica di lato,
Ctrl C / Ctrl X / Ctrl V copiano, tagliano e incollano dove si è cliccato per
ultimo (la copia vale fra tutti i disegni aperti; id, gruppi, testi e agganci
si rifanno fra le copie), Ctrl G / Ctrl Maiusc G raggruppano e separano,
Ctrl [ / Ctrl ] (con Maiusc: in fondo, in cima) cambiano l'ordine e rifanno solo
le chiavi `index` che servono. Le frecce spostano di 1 px (Maiusc: 5 px; i
passi vicini fanno un passo solo nella cronologia), Ctrl Maiusc + freccia
allinea la scelta su quel lato, Maiusc H / Maiusc V capovolgono attorno al
centro della scelta, Invio scrive nella forma scelta, Ctrl Maiusc L chiude o
toglie il lucchetto (un elemento chiuso non si prende né si sposta),
Ctrl Alt C / Ctrl Alt V copiano lo stile di un elemento e lo incollano sulla
scelta, solo nei campi che valgono per ciascun tipo (`exvFits`). Il tasto
destro, o il tasto Menu / Maiusc F10, apre le azioni sulla scelta come
`exvMenu` del simulatore (taglia, copia, incolla, duplica, elimina, ordine,
allinea, gruppi, stile, capovolgi, lucchetto); senza scelta incolla, seleziona tutto e
toglie tutti i lucchetti, poi Adatta e Il file accanto; guardando dà solo
questi due. Maiusc 2 (e «Inquadra la scelta») porta la scelta a riempire la
tela, al più al 400%. Canc, Esc che annulla il gesto a metà,
Ctrl Z / Ctrl Y. Durante il gesto
cambiano solo gli elementi in memoria; il file si riscrive una volta al
rilascio (`exvWrite`), tocca `version`/`versionNonce`/`updated` degli elementi
cambiati e tiene ogni campo che Fub non conosce. La cronologia è della
superficie: i passi vicini (1,2 s) si uniscono, al massimo 200. Il blocco
`compressed-json` del plugin si legge e si riscrive compresso, a righe di 256
caratteri, con `spatial/lz-string.ts` (LZ-String in base64, uguale al carattere
alla libreria originale). In sola lettura, fuori da Modifica o con una scena
che Fub non sa leggere nessun gesto scrive.

Accanto al foglio il disegno di Excalidraw porta tre schede sue
(`spatial/exv-side.ts`, operazioni in `spatial/exv-side-ops.ts`, come
`obs-exv-side.js` del simulatore), che prendono il posto di Struttura, note e
proprietà della nota. **Livelli**: un elemento per riga, dall'alto, al più 60;
l'occhio nasconde solo alla vista (non scrive nel file), il lucchetto scrive
`locked`; il clic sceglie (Maiusc/Ctrl aggiunge), guardando inquadra. **Design**:
i colori del tratto e del fondo e i campi X, Y, L, A, angolo, spessore,
opacità e corpo del testo, con − e + (Maiusc: dieci passi) e scrittura libera;
le misure spostano e stirano la scelta come le maniglie, uno stile salta gli
elementi bloccati, un campo che non è un numero si segna e non scrive.
**Cronologia**: i passi della superficie; il clic su un passo ci torna con una
scrittura sola. In sola lettura le schede dicono perché non si modifica. Le tre
viste (`ex.layers`, `ex.design`, `ex.history`) stanno nella scheda di serie
`e1` «Disegno» del margine (`ui/margin/model.ts`), come `marginDefault` del
simulatore; l'astuccio degli strumenti c'è solo in Modifica. Un file nel formato
dei plugin più vecchi (`# Text Elements` e `# Drawing`, senza «Excalidraw
Data») si guarda ma non si riscrive (`legacy` in `exv-scene.ts`), con un avviso
che dice come aggiornarlo.
