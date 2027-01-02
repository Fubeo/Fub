# Menu dell'albero, delle schede e del riquadro

I menu fuori dal testo: l'esploratore, la barra delle schede, il «⋯» del
riquadro e le schede dell'ispettore. Hanno l'anatomia dei menu degli editor
([Tasto destro, mini-barra e «/»](editor-menus.md#lanatomia-del-menu)).

## Le voci

I menu dell'esploratore, della barra delle schede e del riquadro hanno la
stessa anatomia: una testata, le voci nei loro gruppi, i sottomenu dove le
voci sono parenti, «Sposta nel cestino» in rosso per ultimo.

| Dove | Voci |
|---|---|
| Nota | Apri a lato, Apri in una nuova finestra, Rinomina, Sposta in…, Duplica, Copia ▸ (il link, il percorso, il file), Appuntata, Organizza ▸ (icona, segnalibri, converti in cartella, usa come pagina della cartella, ordine, mostra nella cartella del sistema, apri con un'altra app), Sposta nel cestino |
| Altro file | Apri, Apri a lato, Apri con un'altra app, Rinomina, Sposta in…, Copia ▸, Mostra le note che lo usano, Sposta nel cestino |
| Cartella | Nuova nota qui, Nuovo ▸ (l'elenco del «+», sotto), Importa ▸, Rinomina, Sposta in…, Cerca nella cartella, Esporta in PDF…, Organizza ▸ (icona, usa come spazio, segnalibri, ordine, copia il percorso, esporta la cartella, mostra nella cartella del sistema), Sposta nel cestino |
| Titolo e spazio vuoto | Nuova nota, Nuovo ▸ (l'elenco del «+»), Ordina ▸, Comprimi tutto, Importa ▸ |
| Scelta multipla | Sposta in…, In una cartella nuova…, Copia i link, Esporta in PDF…, Sposta nel cestino |
| Scheda | Chiudi, Chiudi le altre, Chiudi anche ▸ (a destra, non appuntate, tutte), Appuntata, Dividi a destra, Apri in una nuova finestra, Pila ▸, Copia il percorso, Mostra nell'esploratore |
| Riquadro (⋯) di una nota | Scrittura: Blocchi: maniglie e selezione, Barra di formato ▸, Riga dei suggerimenti, Clic su un link ▸. Questa pagina: Larghezza piena, Carattere ▸, Concentrazione, Macchina da scrivere. Poi, senza titolo: Rinomina (apre il campo del nome nel titolo del foglio, lo stesso del doppio clic e di F2), Sposta in… (il selettore delle cartelle dell'albero), Copia il link alla nota, Cronologia delle versioni, Esporta in PDF…, Esporta… (gli altri formati, mai il PDF), Presenta come slide, Registra audio. In fondo: Pagina ▸ (zoom), Riquadro ▸ (Dividi a destra, Dividi in basso, Sorgente accanto, Chiudi la scheda, Chiudi il riquadro) |
| Riquadro (⋯) di un altro file | Dividi a destra, Dividi in basso, Sorgente accanto, Affianca la Lettura, Collega il riquadro, Pagina ▸ (zoom e adatta), Esporta ▸ (i formati, poi «Altro formato…»), Stampa, Presenta come slide, Registra audio, Chiudi la scheda, Chiudi il riquadro |

Il menu di una scheda agisce sempre su quella scheda: se mentre è aperto una
sincronizzazione ne chiude o ne sposta un'altra, ogni voce ritrova la sua, e se
la sua non c'è più non fa niente (`placeOfTab` in
`apps/client/src/state/layout.ts`). Un file che si importa in un disegno porta
per prima «Importa in un disegno…».

## Il menu «Nuovo»

Il «+» del titolo dell'albero, anche al telefono, apre sotto di sé il menu
«Nuovo»: Nota (con la scorciatoia di «Nuova nota»), Documento (.docx), Foglio
(.xlsx), Disegno (.svg), Lavagna (.canvas), una riga, Nota da un modello… e
Cartella. Il «+» è un interruttore: il secondo clic chiude il menu (come
«Ordina» accanto). Lo stesso elenco è «Nuovo ▸» nel menu di una cartella, nel
menu del titolo dell'albero e nel menu File dell'app; la ricerca del menu
dell'app trova le sue voci come «Nuovo › Cartella», ma non «Nuovo › Nota», che
è «Nuova nota». Il «+» si chiama come il suo menu, «Nuovo…» (nome e
suggerimento): una sola parola per creare, la stessa del menu.

Nella palette dei comandi «Nuova nota» è una voce sola, quella della shell, con
Ctrl+N e la cartella scelta nell'albero: il comando del kernel con lo stesso
nome resta per la tastiera e le impostazioni, ma la voce della shell lo copre
(`covers` in `ui/commands.ts`, letto da `paletteCommands()`).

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
   modello» della cornice, che ha il titolo e la frase del comando del nucleo
   che lancia e negli elenchi dei comandi è una riga sola con lui (`mirrors` in
   `apps/client/src/ui/commands.ts`), nella radice del vault.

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

## La barra dell'ispettore e «Altre schede»

In cima all'ispettore le schede della nota vengono prima (le view che seguono
il documento, `follows` `document`, e le schede del documento a fuoco, come i
commenti), poi una riga sottile e le schede del vault (compiti, query,
calendario, tag…). Senza una nota aperta le schede della nota non si vedono,
se ce n'è almeno una del vault: la scheda accesa che esce dal contesto lascia
il posto alla prima che resta, senza che il cambio si ricordi, e la scelta
della persona torna con la nota. Se tutte le schede seguono la nota, restano e
dicono che non c'è.

Una scheda non scende sotto 24 px: quelle che non ci stanno vanno nel menu
«Altre schede» (il «⋯» in fondo alla barra), coi gruppi nominati «Di questa
nota» e «Del vault» quando ci sono entrambi, e la scheda accesa resta sempre in
vista. Le frecce passano per tutte le schede che il contesto ammette, anche
quelle del menu. Il `tablist` porta solo le schede (`display: contents` dentro
il pozzetto): la riga è decorativa e «Altre schede» è un bottone fratello. La
barra sta in `apps/client/src/ui/inspector-tabs.ts`; quale scheda è accesa lo
decide `ui/views.ts`.

## Note da un modello

Fub riconosce un modello dalla cartella dei modelli, sottocartelle comprese:
l'impostazione del vault `template.folder` («Cartella dei modelli»), di serie
`Templates`. Spazi e barre ai capi non contano; vuota vale `Templates`, perché
la radice farebbe di ogni nota un modello. Una cartella che non c'è non è un
errore: non ci sono modelli, la palette non ne propone e la vista «Modelli» lo
dice nominando la cartella. Chi viene da Obsidian la prende dal plugin
«Template» con «Importa le impostazioni di Obsidian»
([import-and-export.md](import-and-export.md)). La giornaliera senza un
modello scelto (`daily.template` vuoto) usa `Daily` della cartella dei
modelli, e se `Daily` non c'è nasce vuota. Un modello scelto che non c'è più
non ferma la nota del giorno, ma l'avviso lo nomina. La regola è
`templates_folder` in
`crates/fub-features/src/template/names.rs`; il client legge la stessa
impostazione per le sue proposte (`settingFolder` in
`apps/client/src/state/palette-host.ts`).

Nella palette, il campo «Modello» di «Nuova nota da un modello», della
giornaliera, della nota univoca, dell'estrazione e di «Inserisci un modello al
cursore» mostra sotto di sé l'elenco dei modelli della cartella, col nome e la
sottocartella. Si sceglie col clic, o con le frecce e Invio; scrivendo parte
del nome l'elenco si stringe, e un modello in `<cartella dei modelli>/Libri/`
si trova scrivendo «scheda» senza la cartella. Una cartella vuota lo dice
nominandola. Il campo resta libero: un modello fuori dalla cartella si scrive
per intero, e lo risolve il nucleo. A dire che il campo nomina un modello è
il comando stesso, con la forma `note_in_folder` del parametro (vedi
[param-shapes.md](../reference/param-shapes.md)); il campo è in
`apps/client/src/ui/palette-shapes.ts`, la domanda in
`apps/client/src/state/palette-host.ts` (`listFolderNotes`). Se le
impostazioni non si leggono, il campo non propone niente e resta libero.

«Nuova nota» chiede le proprietà iniziali a righe, un nome e un valore per
riga, con il bottone secondario «Aggiungi una proprietà» (la velatura e la
misura delle azioni secondarie del dialogo). Il testo JSON resta, chiuso, sotto
«Scrivile come testo (avanzato)», per chi vuole un numero o un elenco; righe e
testo insieme, un valore senza nome o un nome ripetuto si dicono sotto i campi
senza creare la nota.

Un modello che non c'è si dice già all'«Anteprima…», non dopo «Applica»: la
nota da un modello, l'inserimento al cursore, l'estrazione e la nota univoca
leggono il modello anche per il piano. Il rifiuto è un `NotFound` con la
frase «Il modello «Modelli/Riunione.md» non c'è nel vault: controlla il nome o
scegline uno fra quelli proposti.», col nome nel vault e mai col percorso sul
disco (`read_template` in `crates/fub-features/src/template/create.rs`). La
palette resta aperta con la frase sotto i campi: corretto il nome, si ripreme
«Anteprima…»; un «Applica» rifiutato (il modello tolto fra l'anteprima e il
sì) torna premibile. Nell'interfaccia italiana un template è sempre un
«modello»: lo controllano `italian_calls_a_template_modello`
(`crates/fub-host/tests/catalogs.rs`) sui testi del nucleo e il glossario
`apps/client/src/i18n/gergo.ts` su quelli della finestra.

Una nota che nasce da un modello non è un modello. Molti vault segnano i
modelli anche nelle proprietà, perché una Base o una ricerca li separi
(`categoria: modello`, `tags: [template]`): la nota nuova perde **solo quel
valore**. Un testo che è il segno diventa vuoto e la proprietà resta (chi usa
`categoria` per i modelli la usa anche per le note, e trova il posto dove
scrivere la sua); un elenco perde solo le voci che lo sono; le altre
proprietà arrivano intatte, e un valore come `categoria: riunione` si copia.
Inserito al cursore, il modello non porta nella nota una proprietà che era
soltanto il segno. I valori che segnano un modello sono l'impostazione del
vault `template.marks` («Valori che segnano un modello», di serie
`modello, template`; maiuscole, spazi e il `#` dei tag non contano; vuota,
si copia tutto). Le proprietà si riscrivono col comando delle proprietà,
dopo la creazione; un segno che non si toglie lo dice l'esito, e la nota
resta. La regola è in `crates/fub-features/src/template/marks.rs`.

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

## Le pillole dei file aperti

Sul computer i file aperti di un riquadro vivono come pillole nella testata (`.ph-tabs`), senza una barra separata delle linguette. Con un solo file aperto non compaiono né il numero né le pillole. Con `chrome.tabs = "head"` (predefinito) la fila è chiusa e si apre o richiude cliccando sul numero `.ph-count` (o premendo Esc dentro le pillole); con `chrome.tabs = "tabs"` è sempre aperta. La scelta del clic vale solo per quel riquadro finché non cambia l'impostazione. Sul telefono resta la striscia `.pane-tabs`; la finestra documento separata ha un file solo e la stessa testata, con la linguetta solo per chi ascolta.

Una scheda in cui c'è del testo battuto e non confermato (il titolo a metà, un
commento non inviato) non si chiude e non si copre: il fuoco torna nel campo e
un avviso dice come confermarlo, o che Esc lo lascia. Lo stesso fa un clic fuori da
un riquadro o da una finestra. La regola:
[Quando la pagina se ne va](../architecture/page-leaving.md#la-scheda-e-il-riquadro).

## Pagina nel menu del riquadro

Zoom (ingrandisci, riduci, ripristina) e adattamento della carta (larghezza e pagina intera, dove la superficie li offre) stanno nel sottomenu «Pagina» dentro il menu `⋯` del riquadro (`pane-menu.ts` e il ramo generico di `openPaneMenu`).

## Dove si trova

- `apps/client/src/panels/explorer-rows.ts`, `explorer-entries.ts` ed
  `explorer-selection.ts`: i menu dell'albero e della scelta;
- `apps/client/src/panels/document-tabs.ts`, `document-head.ts` e
  `pane-menu.ts`: i menu delle schede e del riquadro;
- `apps/client/src/ui/commands.ts` (`newEntries`): l'elenco del menu «Nuovo»;
- `apps/client/src/ui/inspector-tabs.ts`: i gruppi, il contesto e «Altre
  schede» dell'ispettore;
- `apps/client/src/ui/menu.ts`: il menu, il fuoco, la tastiera e il moto.
