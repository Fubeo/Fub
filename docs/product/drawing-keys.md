# Disegni, tasti del motore

> **Per chi:** chi disegna nello spazio Completo e usa i comandi del motore
> con la tastiera.
> **Risultato:** sapere quale tasto fa partire un comando, chi vince quando due
> tasti coincidono, e quando un tasto non parte.

Col Completo aperto, ogni comando del motore che ha un tasto lo fa partire con
quel tasto. Vale questo ordine:

- **Di Fub restano solo i tasti della finestra**: salva (`Ctrl+S`), chiudi
  (`Ctrl+W`, `Ctrl+Maiusc+W`), le schede (`Ctrl+Tab`, `Ctrl+Pag Su/Giù`), la
  tavolozza (`Ctrl+P`, `Ctrl+Maiusc+P`, `Ctrl+K`), apri (`Ctrl+O`), nuova nota
  (`Ctrl+N`), le impostazioni (`Ctrl+,`) e le zone (`F6`). Restano all'editor,
  come in VectorCraft, annulla e ripeti (`Ctrl+Z`, `Ctrl+Maiusc+Z`), copia,
  taglia e incolla (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`, `Ctrl+Maiusc+V` incolla sul
  posto: il browser li manda agli appunti del Completo) e la vista: `Ctrl+Y`
  contorni, `Ctrl+'` griglia, `Ctrl+Maiusc+'` aggancio alla griglia, `Ctrl+0` adatta
  la tavola di adesso e `Ctrl+Alt+0` tutto, `Ctrl+1` 100%, `Ctrl+=` e `Ctrl+-`
  zoom, `Ctrl+Maiusc+H` nasconde le tavole, `Ctrl+Alt+Maiusc+U` cambia l'unità del
  documento,
  `Ctrl+Maiusc+/` cerca i comandi. Ogni altro tasto con `Ctrl` o `Alt` è del
  motore, anche dove lo Standard o la shell ne fanno altro: per esempio `Ctrl+G`
  raggruppa, `Ctrl+2` blocca, `Ctrl+3` nasconde, `Ctrl+D` ripete la
  trasformazione, `Ctrl+F` incolla davanti, `Ctrl+B` incolla dietro, `Ctrl+/`
  aggiunge un riempimento. I tasti dell'editor di Fub senza un pari in
  VectorCraft (immagine, collegamento, isola, allinea con `Alt`) non valgono.
  Senza motore (non ancora caricato) i tasti sono quelli dello Standard.
- **Le voci del menu che non sono comandi del motore** prendono anch'esse il
  tasto di VectorCraft e partono come dal menu, solo se la voce è accesa:
  `Ctrl+R` righelli, `Ctrl+U` guide sensibili, `Ctrl+H` bordi,
  `Ctrl+Maiusc+B` riquadro di selezione, `Ctrl+Maiusc+D` griglia di
  trasparenza, `Ctrl+Alt+'` aggancio ai punti, `Ctrl+Maiusc+1` toglie la
  rotazione della vista, `Ctrl+4` ripete l'elaborazione tracciati,
  `Ctrl+Maiusc+E` applica l'ultimo effetto e `Ctrl+Alt+Maiusc+E` lo riapre
  con la sua finestra; `Ctrl+Maiusc+L`, `C` e `R` allineano i testi scelti
  a sinistra, al centro e a destra, spenti senza un testo (il testo
  giustificato il file non lo scrive); `Ctrl+Maiusc+U` sottolinea il testo
  scelto o toglie il sottolineato (Grassetto e Corsivo stanno solo nel menu
  Testo: passano alla faccia della famiglia, e una famiglia senza quella
  faccia resta com'è). I tasti delle voci di vista che
  l'editor tiene (sopra) restano suoi.
- **Due comandi del motore con lo stesso tasto**: vince l'ultimo assegnato, e
  l'altro resta senza tasto.
- **Un comando con parametri** apre la sua finestra; **gli altri girano
  subito**. Se la parte del disegno che li fa non è ancora arrivata, il comando
  aspetta e lo dice, e parte appena è pronta.

## Gli strumenti del motore

Ogni strumento del motore prende nel Completo la lettera di VectorCraft, anche
dove nello Standard la stessa lettera sceglie uno strumento di Fub: per esempio
Selezione (`V`), Selezione diretta (`A`), Penna (`P`), Aggiungi e Togli punto
(`+` e `-`), Testo (`T`), Segmento (`\`), Rettangolo (`M`), Ellisse (`L`),
Pennello (`B`), Matita (`N`), Forbici (`C`), Sfumatura (`G`), Mano (`H`),
Larghezza (`Maiusc+W`), Ruota vista (`Maiusc+H` senza selezione) e Zoom (`Z`).
L'elenco intero è nella finestra «Tasti del disegno» del menu ≡; il cassetto
degli strumenti mostra la lettera accanto al nome. Col motore presente nessuna
lettera sceglie uno strumento di Fub, e `Maiusc+H`/`Maiusc+V` non capovolgono.
La lettera da sola e quella con `Maiusc` sono due tasti. Il Completo si apre sempre sulla Selezione di
VectorCraft, qualunque strumento fosse acceso prima, e ci torna dopo `Esc` su un
tracciato e all'uscita dal testo, come VectorCraft. Senza motore (non ancora
caricato) restano i tasti di Fub.

Un tasto **non parte** mentre si scrive: in un campo di testo, mentre un IME
compone, e con una lettera, una cifra o un segno quando lo strumento vuole il
testo. Mentre lo strumento Testo scrive sul foglio, un tasto con `Ctrl`, `⌘` o
`Alt` chiude il testo e parte; in un campo di un pannello e con un IME no.
In un elenco a discesa le lettere e le frecce scelgono la voce, e in un cursore a
scorrimento le frecce cambiano il valore: lì non scelgono uno strumento e non
spostano la selezione.

Un tasto con un segno vale anche per la sua **posizione**, quella della
tastiera americana su cui VectorCraft lo scrive, con o senza `Maiusc`. Prima
conta il carattere che il tasto scrive, poi la posizione. Sulla tastiera
italiana `Ctrl+[` (Indietro di un posto) è `Ctrl+È`, `Ctrl+Maiusc+.` è il tasto
del punto anche se con Maiusc dà `:`, Segmento (`\`) è `Ù`, `/` (Nessun colore) è
il tasto del meno; `+` (Aggiungi punto) resta il tasto `+`, perché lo scrive.
Lo zoom vale per il carattere: sulla tastiera italiana `Ctrl++` e `Ctrl+-`
ingrandiscono e rimpiccioliscono, e Avanti di un posto (`Ctrl+]`) e Aggiungi
riempimento (`Ctrl+/`), che cadrebbero lì, non mostrano un tasto: se ne sceglie
uno in Impostazioni › Scorciatoie.
`Ctrl+'` è la griglia anche lì, dove l'apostrofo sta al posto del `-` americano.
Il menu ≡ e la ricerca dei comandi scrivono il segno che il tasto porta sulla
tastiera di chi disegna: lo impara da ogni tasto premuto, o lo chiede al
sistema dove la WebView lo dice; prima, per la lingua italiana, usa la
tastiera italiana, e per le altre lingue il segno americano. Su macOS `Ctrl`
e `⌘` restano quelli di sempre: `⌘` è il tasto di Fub, `Ctrl` è Control.

Il menu ≡ e la ricerca dei comandi mostrano il tasto che fa partire il comando, cioè lo
stesso di questa regola: un comando il cui tasto è di Fub, o che ha perso un
conflitto, non ne mostra nessuno. Finché l'indice dei comandi non è arrivato,
nessun tasto è mostrato.

## I tasti senza Ctrl col motore

Col motore presente i tasti senza `Ctrl` o `Alt` sono quelli di VectorCraft:

- le frecce spostano la selezione (`Maiusc` per il passo grande, `Alt` per
  spostare una copia), col comando Sposta leggermente del motore. Ogni
  pressione è un passo, anche quando si preme in fretta; tenute giù, le frecce
  continuano finché il tasto non si lascia, e con `Alt` lasciano una copia per
  volta;
- `Canc` e `Backspace` cancellano la selezione (o i punti scelti con la
  Selezione diretta);
- `D` riempimento e contorno predefiniti, `X` scambia il lato attivo,
  `Maiusc+X` scambia i colori, `/` nessun colore, `,` l'ultimo colore, `.`
  l'ultima sfumatura, `Maiusc+D` la modalità di disegno. Un comando a cui si dà
  un altro tasto in Impostazioni › Scorciatoie lascia la sua lettera;
- `Esc` e `Invio` vanno prima allo strumento; senza niente da chiudere `Esc`
  toglie la selezione;
- la lettera di uno strumento lo sceglie (sopra);
- dal foglio `Tab` nasconde la barra, la colonna e i pannelli che si vedono, e
  il `Tab` dopo rimostra quelli che aveva nascosto (tutti e tre se non se ne
  vedeva nessuno); `Maiusc+Tab` mostra o nasconde i soli pannelli. Nello
  Scrittoio i pannelli sono l'ispettore. Fuori dal foglio `Tab` va avanti fra i
  comandi; uscendo dal Completo torna tutto. `Fine` e poi `Tab` (o `Maiusc+Tab`)
  esce dal foglio verso il comando dopo (o prima): senza, il fuoco da tastiera
  non uscirebbe mai dal foglio. Il suggerimento del foglio per i lettori di
  schermo lo dice;
- `Spazio` tenuto, col puntatore sul foglio, trascina la vista come la Mano.

I pulsanti, i menu e la finestra «Tasti del disegno» del menu ≡ mostrano questi
tasti, compresi quelli cambiati in Impostazioni › Scorciatoie; un comando che col
motore non ha un tasto non ne mostra. Senza motore mostrano quelli di Fub.

Mentre lo strumento Testo scrive, le lettere, le frecce, lo `Spazio`, `Invio` e
`Canc` sono del testo. I tasti che aveva solo lo Standard (`Tab` fra gli oggetti,
`Pag Su/Giù`, `Home` e `Fine`, `Spazio` premuto per afferrare, `F2`, `?`, le cifre,
`Maiusc+1` e `Maiusc+2`, `[` e `]` per ruotare, `#` e `%` per la griglia) non
valgono.

## La riga dei suggerimenti

Con il fuoco nel disegno, la riga al centro della banda in basso (la stessa
della nota, [regole in editor-writing](editor-writing.md#la-riga-dei-suggerimenti))
dice i tasti della modalità di adesso, come il simulatore (`svgHints`,
`svxHints`); il testo lo sceglie `editors/spatial/hints.ts`:

| Dove si è | Che cosa dice la riga |
| --- | --- |
| Visualizzazione | «La rotella ingrandisce · 0 adatta · Ctrl E modifica» |
| Modifica, Semplice | «V scegli · R rettangolo · E gomma · # griglia · Ctrl E torna a guardare» |
| Modifica, Completo | «V selezione · A punti · P penna · Ctrl senza agganci · Ctrl Y contorni» |
| un tracciato aperto con la Penna | «Invio finisci · Backspace togli l'ultimo punto · un clic sul primo punto chiude» |
| i punti di un oggetto scelto (Selezione diretta) | Completo: «Invio fine · Canc togli il punto · Alt spezza la maniglia · doppio clic: spigolo o curva»; Semplice: «… · trascina un punto per spostarlo» |
| Sorgente | «Ciò che scrivi qui cambia il disegno · Ctrl E modifica» |

Due differenze dal simulatore, volute: in Visualizzazione la rotella ingrandisce
da sola e «0» adatta (lo fa la vista dell'immagine), quindi la riga dice
questi e non «Ctrl + rotella» e «Maiusc 1»; «Ctrl U sorgente accanto» compare
solo se la persona ha dato un tasto a «Sorgente accanto», che di serie non ne
ha. La scheda di un disegno dentro una nota non apre la sua riga: lì parla la
nota.

Una voce c'è solo se il suo tasto fa davvero quella cosa adesso
(`tools/editor/fatti-suggerimenti.ts`): la lettera di uno strumento solo se lo
strumento c'è (di Fub nello spazio di adesso, o pronto nel motore del
Completo); «# griglia» solo se lo spazio ha la griglia; Invio e ⌫ del
tracciato solo se lo strumento del motore li prende (`claims_keys`). In sola
lettura e col fuoco in un campo dove si scrive la riga lascia la parola agli
altri.

## Cambiare i tasti

In **Impostazioni › Scorciatoie**, la sezione **«Disegno completo»** elenca i
comandi del motore che hanno un tasto da scegliere. Il riquadro «Comandi e
tasti del Disegno completo» si apre a richiesta: solo allora arriva la parte
del disegno che conosce i comandi, e un'Impostazioni aperta senza aprirlo
non la carica.

- **Ogni riga** mostra il nome del comando, dove sta nel menu, e il tasto
  che vale, scritto come le altre scorciatoie (`Mod-Shift-K`). Sotto dice se un
  tasto di Fub lo copre (vince Fub, il comando resta senza) o se un altro
  comando lo ha preso dopo (vince l'ultimo assegnato). La diagnosi cambia
  mentre si scrive, prima di salvare.
- **Cambiare un tasto** lo salva quando si esce dal campo; un campo vuoto vuol
  dire «nessun tasto». Un tasto che non si sa premere (una lettera senza
  modificatori, un modificatore che non esiste) lo dice e non salva niente. «Azzera»
  torna al tasto del motore.
- **L'insieme di tasti** sceglie fra quelli del motore: «Di serie» e
  «Classico». Con dei tasti cambiati la scelta mostra «Personalizzato», e
  sceglierne un altro chiede conferma, perché toglie i tasti cambiati.
- **«Importa un insieme…»** legge un file d'insieme del motore
  (`vectorcraft-shortcuts`, versione 1) scelto con la finestra dei file. I
  tasti dei comandi che questo Fub non ha restano fuori, e lo dice. Un file
  rotto, di una versione più nuova o con un tasto che non si sa premere dice
  perché e **non cambia niente**. Con dei tasti cambiati, chiede conferma.
- **«Esporta l'insieme…»** salva lo stesso formato con la finestra di
  salvataggio, per un altro computer o per il motore.

I tasti cambiati valgono **subito** nel disegno aperto, senza riaprirlo, e sono
di questa macchina: l'impostazione `draw.keys` (feature `draw`), un JSON con la
sua versione, `{"v":1,"insieme":null,"tasti":{"<comando>":"Mod-j"}}`, dove
`null` è «nessun tasto». Un valore che non si legge vale come i tasti del
motore; uno scritto da un Fub più nuovo vale per i tasti che si capiscono. In
tutti e due i casi la sezione lo dice, spegne i controlli e offre solo
«Azzera i tasti del Disegno completo», per non riscriverlo perdendo ciò che
non capisce.
