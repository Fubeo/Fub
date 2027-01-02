# Fuoco e tastiera nella shell

> **Domanda:** dove va il fuoco dopo un gesto della shell dello Scrittoio, e
> quali tasti valgono fuori dal foglio, nei campi e dietro una modale?
> **Fonti autorevoli:** `apps/client/src/ui/keyboard.ts`,
> `apps/client/src/ui/menu.ts`, `apps/client/src/panels/`,
> `apps/client/src/state/`, `apps/client/src/desktop-shell.ts`.
> **Contesto:** [Comportamenti della shell](shell-behaviours.md) descrive il
> resto di ciò che la shell fa sopra le porte generiche; nessuno di questi
> comportamenti ha una porta IPC propria.

## Le regole

- **Fuoco dopo un ridisegno.** Se un giro di disegno dei riquadri toglie o
  riappende ciò che aveva il fuoco (la superficie della scheda chiusa con la
  ×, l'editor che una divisione sposta), il fuoco torna nel riquadro col
  fuoco: all'elemento di prima se è ancora lì, altrimenti alla superficie
  della scheda attiva, alla linguetta attiva o al riquadro vuoto
  (`keepFocusInPanes` in `state/document-controller-draw.ts`). Un fuoco andato
  altrove intanto non si tocca. Il divisore fra riquadri mosso con le
  frecce si rifà a ogni passo e il fuoco passa a quello nuovo nello stesso
  posto (`layoutTree`). Il lanciatore, aprendosi, chiude il menu aperto
  sotto: un Esc lo chiude, e il fuoco torna a chi aveva aperto il menu.
- **Fuoco dopo una scelta che apre un documento.** Il lanciatore e il
  selettore rapido, chiudendosi per aprire una nota, un titolo, una riga o
  una persona, non rendono il fuoco a chi l'aveva: lo prende il documento
  aperto, come `closePalette(ran)` nel simulatore. `takeFocusReturn` di
  `ui/a11y.ts` toglie il ritorno alla trappola prima che si rilasci. Il
  `focus()` sull'editor di prima, in WebKit, ricalcolava stile e layout con lo
  strato ancora nella pagina: circa 10 ms prima che l'apertura cominciasse.
  Se il documento non prende il fuoco (in Lettura, o un'apertura fallita),
  finito il gesto torna a chi l'aveva. Esc, il velo e i comandi lo rendono
  subito. Le guardie sono `launcher-focus.test.ts` e
  `quick-switcher.dom.test.ts`.
- **Fuoco dopo un clic fuori da un menu.** Un menu (`showContextMenu` di
  `ui/menu.ts`: cartella, «Nuovo», «Ordina», vault, riquadro, «…») chiuso
  da un clic su ciò che prende il fuoco (il testo di una nota, un campo, un
  altro pulsante) lascia il fuoco lì: né il menu né i suoi sottomenu lo
  riportano al pulsante d'origine (`keepFocusWhereItIs` in `ui/a11y.ts`).
  Torna al pulsante con Esc, con una voce scelta e con un clic su ciò che il
  fuoco non lo prende. Guardie: `ui/menu.test.ts` e le prove `shell-*.e2e.test.ts`.
- **Tab in un menu.** Come vuole WAI-ARIA per i menu, Tab e Maiusc+Tab in un
  menu (o in un suo sottomenu) lo chiudono tutto e il fuoco va avanti, o
  indietro, dal pulsante che l'aveva aperto (`onTab` di `trapFocus`). Fa
  eccezione il menu con il campo di ricerca, che è un dialogo: lì Tab gira fra
  il campo e le voci. Guardia: `ui/menu.test.ts`.
- **Fuoco dopo il centro avvisi.** «Avvisi» e il pannello Attività, aperti
  col clic, alla chiusura rendono il fuoco a ciò che lo aveva prima del clic
  (la palette, il testo), non al pulsante che il clic ha messo a fuoco
  (`focusBeforePress` in `ui/a11y.ts`); aperti da tastiera, lo rendono al
  pulsante. Guardie: `ui/notify.dom.test.ts`, `panels/activity.test.ts`.
- **Fuoco dopo un avviso in basso.** La crocetta, un gesto («Annulla») e
  «+N altri» rendono il fuoco a ciò che lo aveva prima di entrare negli avvisi,
  mai a `body`, e lo fanno prima del gesto: una finestra che il gesto apre sa
  così dove tornare. Un avviso che se ne va senza tenere il fuoco non lo
  sposta. Guardia: `ui/notify.dom.test.ts`.
- **Fuoco dopo una cartella nuova annullata.** Esc, o un nome vuoto, sul
  campo della cartella nuova lo tolgono e il fuoco torna alla riga
  dell'albero da cui si era partiti (o alla cartella madre), mai a `body`;
  una cartella creata prende il fuoco lei. Un nome rifiutato lascia il campo
  aperto e a fuoco, col nome scelto da correggere. Guardia:
  `shell-file.e2e.test.ts`.
- **Fuoco dopo un cambio di scheda da tastiera.** Un comando che cambia la
  scheda attiva (Ctrl+W, Ctrl+Tab e Ctrl+Maiusc+Tab, Ctrl+PagGiù/PagSu,
  Ctrl+1…9, Ctrl+Maiusc+T, Ctrl+\ e «Dividi sotto», Ctrl+Maiusc+W,
  Alt+←/→ fra le schede), dalla tastiera, dalla palette o da un menu, porta a
  giro di disegno finito il fuoco nella superficie della scheda che diventa
  attiva: il testo col suo cursore, il foglio di un disegno, la pagina in
  Lettura. Se la superficie non lo prende va sulla linguetta attiva, mai sul
  `body` (`focusShownAfter` e `focusPaneSurface` in
  `state/document-controller-draw.ts`). Vale anche se il fuoco era sulla
  linguetta o nell'albero; un fuoco andato intanto altrove fuori dai riquadri
  (un dialogo, il lanciatore) non si tocca. Un clic su una linguetta lascia
  invece il fuoco sulla linguetta, da cui le frecce della striscia
  continuano. WebKitGTK passa Maiusc+Tab come `Unidentified` col tasto
  fisico in `code`: la tastiera dell'app rilegge dal tasto fisico Tab, Invio
  ed Esc (`namedKey` in `ui/commands.ts`), e Ctrl+Maiusc+Tab arriva al suo
  comando.
- **Maiusc e una cifra.** Con Maiusc una cifra scrive un segno, che cambia con
  la tastiera: sul tasto 8 «*» o «(». Una scorciatoia si cerca in tre passi
  (`ui/key-place.ts`): ciò che il tasto ha scritto; lo stesso segno senza contare
  Maiusc (Ctrl+/ sulla tastiera italiana è Ctrl+Maiusc+7); la cifra del tasto
  fisico, così `Mod-Shift-8` risponde su ogni tastiera. Un passo vale solo se
  nessun comando ha preso il tasto in quello prima: il segno vince sul posto.
  Una superficie che confronta una scorciatoia sola (`matchesBinding`) lascia il
  tasto alla shell se un suo comando vuole quel segno. In una nota una
  scorciatoia di Fub con Maiusc e una cifra vince su quelle di CodeMirror:
  Ctrl+Maiusc+7 italiano numera l'elenco e non commenta la riga col suo Ctrl+/,
  che resta sulla tastiera americana; col pannello del «/» aperto Ctrl+/ è del
  pannello su ogni tastiera. Maiusc e il tasto di «=», dove scrive «+» (la
  tastiera americana), è prima `Mod-Shift-=` (l'apice di un documento Word) e, se
  nessuno lo vuole, lo zoom; sulla tastiera italiana «+» ha un tasto suo. Contano i tasti della fila
  in alto, non il tastierino; la lavagna legge la stessa tabella. Due scorciatoie che
  sulla tastiera italiana o americana si battono uguali (`Mod-/` e
  `Mod-Shift-7`) sono un conflitto, e la scheda «Scorciatoie» lo dice
  (`ui/key-conflicts.ts`).
- **Comandi nei campi e nelle modali.** Un comando può dichiarare `inFields: true`
  (attivo nei campi, salvo su Mac senza ⌘/Ctrl dove Opzione compone caratteri) o
  `inModals: true` (attivo sulle modali); gli altri cedono (`ui/keyboard.ts`).
- **Fuoco dopo un'apertura.** Quando `openDocument` finisce, il fuoco va
  all'editor del documento aperto, ma solo se nel frattempo nessuno l'ha
  portato altrove: se sta ancora dov'era al gesto, da nessuna parte o in un
  riquadro. Un documento lento da aprire (un `.docx` da impaginare) non toglie
  il fuoco al lanciatore, a un dialogo o a un campo aperti intanto, e il loro
  Invio non finisce nel documento. Se il fuoco sta già dentro il documento
  aperto (la superficie si monta prima che l'apertura finisca, e il Tab della
  lavagna vuota porta al suo primo pulsante), resta dov'è.
- **I comandi sul posto non prendono il fuoco.** Un pulsante della cornice
  che agisce sull'app senza aprire niente lascia il fuoco dov'era al clic
  col mouse: chi scrive cambia luce e continua a scrivere nella nota. Sono la
  luce nel piede del binario, lo zoom al 100% e le voci della superficie che si dichiarano
  `inPlace` (zoom, rotazione e contorni del disegno, le copie della lavagna) nella banda del telefono. Lo
  fa `keepFocusOnPress` del kit (`kit/keep-focus.ts`), che ferma l'azione di
  serie del `mousedown`. Con la tastiera il fuoco arriva al pulsante col Tab
  e ci resta. I pulsanti che aprono qualcosa (le icone dei pannelli, l'aiuto,
  le impostazioni, «Configura», la modalità, le voci che aprono
  un menu o un pannello) prendono il fuoco e lo passano a ciò che aprono.
  Guardie: `editors/text/frame-command-focus.dom.test.ts` (con l'editor
  vero), `shells/scrittoio/frame/status-band.test.ts`,
  `kit/keep-focus.test.ts`.
- **Invio ed Esc della composizione sono del metodo d'immissione.** Mentre si
  compone (cinese, giapponese, coreano, accenti morti) Invio sceglie il
  candidato ed Esc lo scarta: tutti i campi, dialoghi, menu, palette, lanciatore,
  testata, barra a nastro ed editor (testo, formule, lavagna, Tabella, foglio,
  Base, ricco, disegno, PDF, esporta PDF) lasciano passare quei tasti e nessuna
  scorciatoia scatta. La regola unica è `composingKey` (`kit/ime.ts`:
  `isComposing` o codice 229, perché WebKit chiude la composizione prima del
  keydown); su `input`/`beforeinput` basta `InputEvent.isComposing`. Guardie:
  `kit/ime.test.ts` (con guardia statica sui sorgenti), `panels/explorer.dom.test.ts`,
  `panels/quick-switcher.dom.test.ts`, `ui/palette.dom.test.ts`, `kit/field.test.ts`
  e le prove con `WEBKIT_COMPOSING` (`kit/testing.ts`).
- **Scorciatoie dietro una finestra modale.** Con una modale aperta (`aria-modal`:
  un dialogo, la palette, un menu con ricerca, e le Impostazioni sul telefono) le
  scorciatoie globali tacciono: Ctrl+N e Ctrl+W non agiscono sotto la modale
  (`modalOpen` in `ui/a11y.ts`, `ui/keyboard.ts`). Su desktop le Impostazioni sono
  una linguetta (`data-surface="tab"`), quindi Ctrl+N resta attivo. Escape resta alla modale.
- **Tasti col fuoco fuori dal foglio.** Una regola sola, nell'unico `keydown`
  della shell, dopo i gestori locali e i comandi (`ui/off-sheet-keys.ts`,
  applicata da `ui/keyboard.ts`). Una lettera, un Backspace o un Canc premuti
  su un controllo che non scrive (una linguetta, un pulsante, l'albero) e che
  nessuno ha preso si fermano: WebKitGTK li manderebbe alla selezione rimasta
  nel testo della nota, che li scriverebbe portandoci il fuoco. Il controllo
  tiene le sue frecce, Home, Fine, lo spazio e Invio; un campo, una tendina e
  chi apre un campo al primo tasto (una cella) tengono il tasto. Ctrl+Z,
  Ctrl+Maiusc+Z e Ctrl+Y (⌘Z, ⇧⌘Z) premuti su un controllo di un riquadro di
  documento o dell'ispettore (Trova e sostituisci, Revisioni, le linguette)
  fanno un passo della storia della superficie del riquadro col fuoco
  (`EditorSurface.history`, nel Markdown e nel ricco), senza spostare il
  fuoco; il tasto è preso anche quando non c'è niente da annullare. In un
  campo di testo (la casella Trova, un campo delle Proprietà) Ctrl+Z resta
  del campo (`ui/field-history.ts`): su Linux WebKitGTK non lo lega da sé, e lo
  fa `ui/keyboard.ts`. Un campo che ferma i suoi tasti, perché la superficie
  sotto non li legga come suoi gesti, chiama prima `keepFieldHistory`.
- Un tasto di copia vale una copia (`ui/clipboard-echo.ts`): dopo un Ctrl+C o un
  Ctrl+X preso da un editor, su Linux WebKitGTK manda un secondo evento uguale,
  senza un altro tasto in mezzo. Si ferma prima delle superfici, e gli appunti
  tengono ciò che il primo ha scritto.
- **Fuoco su una voce che sparisce dall'albero.** Se il ridisegno dell'albero
  non trova più la voce col fuoco (Canc la cestina, uno spostamento o una
  rinomina la portano in un'altra cartella, una cartella chiusa la nasconde),
  il fuoco va alla voce vicina che resta: la successiva nello stesso gruppo,
  altrimenti la precedente, altrimenti la cartella che la conteneva; se non
  resta niente di questo, la prima voce dell'albero o il pulsante dell'albero
  vuoto (`renderFileList` in `panels/explorer.ts`). Vale anche quando la nota
  cestinata era aperta e la sua scheda si chiude. Un gesto della barra della
  scelta multipla premuto da tastiera, che nasconde la barra, riporta il fuoco
  all'albero (`panels/explorer-selection.ts`). Il fuoco non resta mai su
  `body`, dove le battute dopo si perderebbero.
