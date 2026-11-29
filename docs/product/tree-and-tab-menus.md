# Menu dell'albero, delle schede e del riquadro

I menu fuori dal testo: l'esploratore, la barra delle schede e il «⋯» del
riquadro. Hanno l'anatomia dei menu degli editor
([Tasto destro, mini-barra e «/»](editor-menus.md#lanatomia-del-menu)).

## Le voci

I menu dell'esploratore, della barra delle schede e del riquadro hanno la
stessa anatomia: una testata, le voci nei loro gruppi, i sottomenu dove le
voci sono parenti, «Sposta nel cestino» in rosso per ultimo.

| Dove | Voci |
|---|---|
| Nota | Apri a lato, Apri in una nuova finestra, Rinomina, Sposta in…, Duplica, Copia ▸ (il link, il percorso, il file), Appuntata, Organizza ▸ (icona, segnalibri, converti in cartella, ordine, mostra nella cartella del sistema, apri con un'altra app), Sposta nel cestino |
| Altro file | Apri, Apri a lato, Apri con un'altra app, Rinomina, Sposta in…, Copia ▸, Mostra le note che lo usano, Sposta nel cestino |
| Cartella | Nuova nota qui, Nuovo ▸ (l'elenco del «+», sotto), Importa ▸, Rinomina, Sposta in…, Cerca nella cartella, Esporta in PDF…, Organizza ▸ (icona, usa come spazio, segnalibri, ordine, copia il percorso, esporta la cartella, mostra nella cartella del sistema), Sposta nel cestino |
| Titolo e spazio vuoto | Nuova nota, Nuovo ▸ (l'elenco del «+»), Ordina ▸, Comprimi tutto, Importa ▸ |
| Scelta multipla | Sposta in…, In una cartella nuova…, Copia i link, Esporta in PDF…, Sposta nel cestino |
| Scheda | Chiudi, Chiudi le altre, Chiudi anche ▸ (a destra, non appuntate, tutte), Appuntata, Dividi a destra, Apri in una nuova finestra, Pila ▸, Copia il percorso, Mostra nell'esploratore |
| Riquadro (⋯) di una nota | Scrittura: Blocchi: maniglie e selezione, Barra di formato ▸, Riga dei suggerimenti, Clic su un link ▸, Larghezza piena, Carattere ▸, Concentrazione, Macchina da scrivere. Questa pagina: Copia il link alla nota, Esporta in PDF…, Esporta… (gli altri formati, mai il PDF), Presenta come slide, Registra audio, Riquadro ▸ (Dividi a destra, Dividi in basso, Sorgente accanto, Chiudi la scheda, Chiudi il riquadro) |
| Riquadro (⋯) di un altro file | Dividi a destra, Dividi in basso, Sorgente accanto, Esporta ▸ (i formati, poi «Altro formato…»), Stampa, Presenta come slide, Registra audio, Chiudi la scheda, Chiudi il riquadro |

## Il menu «Nuovo»

Il «+» del titolo dell'albero, anche al telefono, apre sotto di sé il menu
«Nuovo»: Nota (con la scorciatoia di «Nuova nota»), Documento (.docx), Foglio
(.xlsx), Disegno (.svg), Lavagna (.canvas), una riga, Nota da un modello… e
Cartella. Il «+» è un interruttore: il secondo clic chiude il menu (come
«Ordina» accanto). Lo stesso elenco è «Nuovo ▸» nel menu di una cartella, nel
menu del titolo dell'albero e nel menu File dell'app; la ricerca del menu
dell'app trova le sue voci come «Nuovo › Cartella», ma non «Nuovo › Nota», che
è «Nuova nota».

Dal menu di una cartella ogni file, la nota da un modello compresa, nasce in
quella cartella: «Nota da un modello…» apre allora il modulo di
`note.from_template` con la cartella già scritta. Dal «+», dal titolo e dal
menu File ogni file nasce dove nasce un file nuovo, con una regola sola per
ogni porta, Ctrl+N e «Nuova cartella» della palette compresi
(`apps/client/src/state/new-place.ts`):

1. la cartella scelta nell'albero: l'ultima cliccata, segnata a sinistra
   della riga ([la cartella scelta](explorer-and-folders.md#la-cartella-scelta));
2. per una nota, la cartella delle nuove note (di serie accanto alla nota
   aperta: `files.new-note-folder` vale `./`);
3. la radice di ciò che si vede: lo spazio attivo, o il vault. Senza una
   cartella scelta la nota da un modello parte dal comando «Nuova nota da un
   modello» della cornice, nella radice del vault.

«Cartella»
mostra l'albero, se il pannello era chiuso o su Cerca, e ci apre il campo del
nome.

Ogni voce c'è soltanto se si può fare: la nota e la cartella sempre; il
documento, il foglio, il disegno e la lavagna se il kernel dichiara
`document.create`, `sheet.create`, `drawing.create` o `canvas.create` e il loro
editor è acceso; «Nota da un modello…» se la cornice ha il comando «Nuova
nota da un modello» e il kernel dichiara `note.from_template`. L'elenco si rilegge a ogni
apertura. Una voce che a menu aperto non si può più fare resta fino alla
chiusura e, scelta, lo dice con un avviso: «il componente che lo fa non è più
acceso» se se ne sono andati il suo comando o il suo editor, «non si può creare
da questa finestra» se c'è tutto ma manca chi lo fa partire. Ctrl+N fa ancora
una nota diretta, senza menu, ed Esc chiude il menu e torna al «+». L'elenco
sta in `apps/client/src/ui/commands.ts` (`newEntries`).

Si trovano scrivendo: Espandi tutto nel titolo dell'albero; Copia i file e
Deseleziona nella scelta; gli spostamenti fra riquadri e pile di una scheda;
apri e chiudi la sorgente nel riquadro. «Mostra le note che lo usano» apre il
file e la scheda dei collegamenti dell'ispettore. Il tasto destro su una nota
della scelta multipla apre il menu della scelta; fuori dalla scelta vale il
menu della nota.

## Apri con un'altra app

Senza app Craft installate «Apri con un'altra app» passa il file all'app
predefinita del sistema. Con almeno una installata (Fub lo chiede all'host
all'apertura del vault, e di nuovo quando cambia `craft.editor-paths` o si
accende o spegne il componente «File delle app Craft») la voce diventa un
sottomenu ▸: per prima «L'app predefinita del sistema», poi le app Craft che
aprono quel file, nell'ordine della
[tabella delle app](../reference/external-editors.md), chieste all'host
quando il sottomenu si apre. Un'app che apre il file ma non è installata si
vede spenta con la riga «Non installata»; una che Fub ha avviato e che non è
uscita porta la riga «Già aperta», e la scelta le passa il file. Un file che
nessuna app Craft apre (una nota, un file senza estensione) ha il sottomenu
con la sola app di sistema. Un'apertura che non riesce dice la frase
dell'host. Vale nel menu della nota (dentro Organizza ▸), in quello di un
altro file e in quello di un'immagine, di un PDF, di un audio o di un video
aperti; col dito il sottomenu si apre al posto del menu, con la voce per
tornare. Scegliere un'app Craft per un documento che ha una scheda aperta lo
presta all'app ([Il prestito](craft-files.md#il-prestito)).

## Dove si trova

- `apps/client/src/panels/explorer.ts`, `explorer-selection.ts` e
  `document.ts`: i menu dell'albero, della scelta, delle schede e del
  riquadro;
- `apps/client/src/ui/commands.ts` (`newEntries`): l'elenco del menu «Nuovo»;
- `apps/client/src/ui/menu.ts`: il menu, il fuoco, la tastiera e il moto.
