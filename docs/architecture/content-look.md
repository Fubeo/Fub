# L'aspetto del contenuto

> **Domanda:** chi decide i colori e i caratteri del contenuto di una
> superficie (tema, file, adattato), e dove si sceglie?
> **Fonti autorevoli:** `apps/client/src/theme/content-look.ts`,
> `apps/client/src/editors/core/surface-looks.test.ts`.
> **Decisioni:** [ADR 0222](../decisions/0222-tre-strati-e-l-aspetto-del-contenuto.md).

Fa parte delle [superfici dell'editor](editor-surfaces.md).

Ogni superficie ha tre strati: la cornice, i segni di Fub sul contenuto e il
contenuto ([ADR 0222](../decisions/0222-tre-strati-e-l-aspetto-del-contenuto.md)).
Cornice e segni sono sempre del tema. Del contenuto decide la modalità: una
`SurfaceMode` dichiara in `looks` gli aspetti che offre, il predefinito per
primo, fra `tema`, `file` e `adattato` (`apps/client/src/theme/content-look.ts`).
Markdown, testo, sorgenti, Lavagna e Base dichiarano `tema`; disegno,
annotazioni, immagini e media `file`; l'SVG `tema` nel sorgente e `file`
nell'anteprima; lo script `.js` (profilo `script` della famiglia `text`)
`tema` in Script e in Sorgente. Il documento offre `file` e `adattato` in Pagina e in
Lettura, `tema` in Scrittura; il foglio di calcolo `file` e `adattato`. Il
campo è obbligatorio, e `apps/client/src/editors/core/surface-looks.test.ts`
controlla che ogni modalità registrata lo dichiari.

L'aspetto che si vede lo risolve il controller del documento: vale la scelta
del riquadro per quella famiglia (`PaneState.looks`), se la modalità la offre;
altrimenti l'impostazione `appearance.content-look`, dove `auto` è il
predefinito della modalità oppure `adattato` con il contrasto alto; altrimenti
il predefinito. La scelta non si cancella quando una modalità non la offre. La
regione del contenuto (`.pane-editor`) riceve la classe `look-tema`,
`look-file` o `look-adattato`, e la meccanica sta in
`apps/client/src/theme/scrittoio/structure.css`: in `look-file` i segni di Fub
prendono i colori della carta chiara (`--paper-*`). L'adattamento di un colore
del file a un'altra carta è una funzione sola, `apps/client/src/theme/adapt.ts`.

Dove un componente offre `file` o `adattato` il suo contenuto lo disegna
quella meccanica, e una pelle, un tema o un frammento lo vestono soltanto
sotto `.look-tema`. Il sanitizer lo fa rispettare con il gate del contenuto
(`CONTENT_GATE` in `apps/client/src/theme/scrittoio/anatomia.ts`, violazione
`content-look`): le classi di contenuto dei componenti con `gate`, anche
cercate con un attributo (`[class~="…"]`), e dentro le loro cornici ogni
selettore che non nomina una classe (un tipo, `*`, `[class]`, `:hover` da
solo, `:not(…)`). Una regola annidata si legge con quelle che la contengono; un
fratello di `.look-tema` non sta sotto. Ha `gate` il foglio di calcolo; il
testo di un documento lo dipinge il motore sulla sua tela, fuori dalla pelle.

Un editor non scrive un ruolo del tema sull'elemento: sull'elemento vanno i
valori del file. `.github/scripts/check-inline-theme.mjs` lo controlla in
`editors/`, con l'elenco delle righe che lo fanno ancora. Il tema di
CodeMirror (`editors/text/theme.ts`) dà la luce e le classi `fub-syn-*`;
un profilo può sostituirle con la facet `syntaxHighlighter` (l'SVG lo fa, con
`fub-syn-xml-*` e i colori del sorgente del disegno nel simulatore);
quelli dei profili Markdown solo misure; colori e caratteri stanno nella pelle
sotto `.cm-*` (i profili in testa a `skin/document.css` e `skin/tabella.css`),
con gli hook nel contratto. La pelle vince a parità di peso.

La finestra documento a parte (`apps/client/src/shells/scrittoio/document/`) non ha IPC:
riceve dalla finestra principale il profilo di testo che il registro ha risolto
per il documento (`DocumentWindowRequest.profile`) e lo monta su un
`TextEngine` nudo, senza completamenti dal vault né slash palette. Un documento
la cui superficie non è di testo — tela, foglio, base, media — non vi si apre,
e la shell lo dice. Dal bridge del documento arrivano anche il tema, come
strati montati (`theme/loader.ts`), e, una volta sola, il punto del testo su cui
la finestra è stata chiesta (`reveal`); tornano indietro i link e i tag cliccati
nella finestra, che la finestra principale apre.

La tastiera è ordinata per contesto: il popup di completamento e le keymap
CodeMirror precedono il layer della superficie; poi vengono profilo, documento,
riquadro e globale. La shell monta un solo listener globale e lo rimuove al
rimontaggio. Le callback di superficie diventano comandi nella stessa pipeline,
non un secondo sistema di tasti. Il foglio del disegno tiene per sé i tasti
di un gesto (frecce, `Spazio`, `Invio`, `?`, `Tab` con una selezione) e
`Mod-0`, il suo 100%; gli accordi che non usa, come `Mod-E`, arrivano alla
shell (`apps/client/src/editors/spatial/tools/editor/vault-images.ts`).
