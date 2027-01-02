# Tema theme-2

Fonte generata: `npm run theme:generate`. Verifica: `npm run theme:verify`.

Il contratto richiede **154 ruoli**, espone **3712 hook**, **7 stati** (1501 assegnazioni su 449 componenti) e lascia ridichiarare alla persona **227 token**. Gli elenchi, le coppie di contrasto e il vocabolario CSS in più sono in `contract.json`, generato dalle sorgenti della shell.

Dichiara anche **102 ruoli facoltativi** (`optional_roles`): i segni di Fub sulla carta del tema (`--doc-ins`, `--doc-find`, …) e la carta chiara di un file (`--paper-*`). Un tema che non li dichiara ha i ripieghi della struttura; se li dichiara, le loro coppie (`optional_pairs`) si contano come le altre.

## Strati

Ogni hook appartiene a uno strato, e `contract.json` lo dice in `layers`:

- **cornice** (3103 hook): barre, pannelli, menu, righelli, scrivania. È del tema, sempre.
- **segno** (137 hook): ciò che Fub disegna sul contenuto, cioè selezione, cursore, fuoco, ricerca, revisioni, correttore, commenti e maniglie. È del tema, con i colori della carta su cui sta (`--doc-*`).
- **contenuto** (472 hook): ciò che il file dice. Chi ne ha l'autorità lo dichiara la modalità della superficie, con uno di tre aspetti che la shell mette sulla radice del contenuto: `look-tema`, `look-file` o `look-adattato`.

Una regola sul contenuto vale quando il tema lo veste: si scrive sotto `.look-tema`, come `.look-tema .grid-cell`.

Dove una superficie offre anche `file` o `adattato` il cancello lo fa rispettare (`content_gate`): una regola che nomina una delle 5 classi di contenuto di `hooks` fuori da `.look-tema` è rifiutata (`content-look`), con `!important` o senza, e lo stesso un selettore di tipo o `*` dentro una cornice di `scopes` (`.grid-viewport`). Vale per i fogli, le pelli e i frammenti CSS.

## Struttura minima

Una cartella installabile contiene `manifest.json`, un foglio per ogni luce dichiarata (`sheet-light.css` e/o `sheet-dark.css`), `skin.css` opzionale e asset locali. Il campione `sample/` è un bundle non-serie completo, generato dagli stessi cancelli: serve a chi porta tutto da sé. Per cambiare qualcosa si parte dai due esempi della sezione qui sotto.

## Partire dalla serie

Con `"extends": "fub.serie"` nel manifest un tema parte dal tema di serie e porta solo ciò che cambia. I fogli diventano facoltativi: una luce senza foglio usa quello di serie della stessa luce e dello stesso contrasto, anche alto. Un foglio portato dal tema resta completo: passa i ruoli e i contrasti come ogni foglio. La pelle di serie resta montata, e `skin.css` si aggiunge dopo di lei: una regola del tema vince su quella di serie a parità di specificità, e un componente che il tema non nomina resta vestito dalla serie, anche quando arriva con una versione di Fub più nuova. Una `skin.css` assente o vuota è il caso normale. Quando la serie cambia, il tema eredita il cambio. Ereditare da un altro tema non si può.

Due esempi pronti, da copiare:

- `examples/skin/`: una pelle di cento righe (angoli vivi, filetti al posto delle ombre), senza fogli.
- `examples/colors/`: soli colori, due fogli e nessuna pelle.

### Passo per passo

1. Copia la cartella dell'esempio fuori dal repository e cambia nel manifest `id`, `name` e `asset_namespace` (`theme://<id>/`). Il manifest intero è questo:

   ```json
   {
     "id": "org.fub.example-skin",
     "name": "Squadra",
     "version": "1.0.0",
     "engine": "theme-2",
     "lights": ["dark", "light"],
     "asset_namespace": "theme://org.fub.example-skin/",
     "extends": "fub.serie"
   }
   ```

2. In Fub accendi la modalità sviluppatore (Impostazioni › Avanzate › Sviluppo). Poi, in Impostazioni › Temi, «Collega una cartella…»: il tema compare fra gli installati, in sviluppo, e si rimonta a ogni salvataggio. «Installa da cartella…» ne fa invece una copia, e se l'id c'è già chiede se sostituirlo.
3. Cambia la pelle o i colori e salva. Se un cancello rifiuta il tema, i motivi stanno in Impostazioni › Temi, sotto «Temi installati», col file, la riga e il perché. Un hook scritto male, o che non c'è più, è detto per nome, con quello vicino se esiste.

Da sapere:

- **Solo la pelle.** Non copiare `sample/skin.css`: è la pelle di serie intera. Scrivi le regole che cambiano, coi selettori della serie: una regola meno specifica di quella che vuoi battere perde senza avvisi. Usa i ruoli (`var(--accent)`), non colori fissi: così la regola vale in ogni luce e a ogni contrasto.
- **Solo i colori.** Un foglio è sempre intero, coi 154 ruoli: parti da quelli dell'esempio e cambia i valori. Un foglio portato dal tema vale a ogni contrasto: il blocco `:root[data-contrast="high"]` in fondo dà i colori del contrasto alto, e il cancello lo misura come il resto.
- **Le scelte della persona vincono sempre.** Carattere, corpo, interlinea e larghezza di lettura vengono dalle sue preferenze, non dal foglio; se sceglie una tinta diversa da quella di partenza, anche i colori.
- **I nomi contano.** Un CSS nella radice che non è `sheet-light.css`, `sheet-dark.css` o `skin.css` ferma la cartella, e così un campo facoltativo del manifest scritto quasi giusto (`extend`, `font`): nessuno li leggerebbe. Le prove e gli appunti stanno in una sottocartella.

Il manifest usa `engine: theme-2`; l'id deve essere un singolo componente di path sicuro e `asset_namespace` deve essere esattamente `theme://<id>/`. Il tema non dichiara permessi; può dichiarare impostazioni sue (`settings`), che la shell mostra nelle Preferenze. Un engine sconosciuto, un id insicuro, un namespace diverso, un manifest malformato o una luce non dichiarata vengono rifiutati. Un tema `theme-1` resta installato ma la shell non lo monta: lo segnala con una diagnosi e ricade sul tema di serie.

## I caratteri del tema

Un tema `theme-2` porta i suoi caratteri dichiarandoli nel manifest, non nel CSS: `@font-face` resta vietato nei fogli e nella pelle, perché un `src:` scritto a mano potrebbe chiamare la rete. Ogni voce di `fonts` ha `family`, `file`, `weight` e `style`:

```json
"fonts": [
  { "family": "Carta Serif", "file": "fonts/carta.woff2", "weight": 400, "style": "normal" },
  { "family": "Carta Serif", "file": "fonts/carta-italic.woff2", "weight": 400, "style": "italic" }
]
```

- `family`: lettere e cifre ASCII, `-` e spazi singoli, al massimo 64 caratteri; non può essere una famiglia di serie né una parola chiave del CSS (`serif`, `monospace`, …).
- `file`: un asset del tema, `fonts/<nome>.woff2`, cioè `theme://<id>/fonts/<nome>.woff2`. Solo WOFF2: il file deve cominciare con la firma `wOF2`.
- `weight`: da 100 a 900. `style`: `normal` o `italic`. La stessa faccia non si dichiara due volte.

La shell scrive da sé le regole `@font-face`, coi valori del manifest e il file in un URL `data:`, e la pelle usa la famiglia per nome: `font-family: "Carta Serif", var(--font-ui);`. Cambiato tema, i caratteri del tema precedente se ne vanno.

## Le icone del tema

Un tema `theme-2` può ridisegnare per nome le icone della shell. Il manifest nomina un set, un file JSON accanto a sé: `"icons": "icons.json"`. Il file dà a ogni nome i suoi tracciati, cioè i `d` dei `<path>`:

```json
{
  "search": ["M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M21 21l-5-5"],
  "folder": ["M3 7a2 2 0 0 1 2-2h3l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"]
}
```

- Il file: `<nome>.json` accanto al manifest, in minuscolo, mai `manifest.json`.
- Un tracciato porta solo comandi e numeri di un tracciato SVG (`M`, `L`, `C`, `A`, `Z`…, cifre, `.`, `,`, segni e spazi). Niente markup, virgolette, `url(` o riferimenti: il set è rifiutato per intero.
- Il disegno sta nella griglia 24×24; tratto, angoli e colore (`currentColor`) restano quelli della shell e il tema non li cambia.
- Al massimo 1024 nomi, 8 tracciati e 4 KiB di tracciati per nome, 256 KiB per il file.

Il tema non aggiunge icone: ridisegna quelle che ci sono. Un alias ridisegnato vale per il nome a cui punta (`folder` è `vault`). Un nome che oggi nessuno disegna non rifiuta il tema (un modulo può registrarlo più tardi), ma non si vede. Cambiato tema, o annullata l'anteprima, le icone già sullo schermo tornano a quelle del tema scelto.

I 744 nomi che un tema può ridisegnare (`theme/author/icon-names.json`, tenuto uguale a `iconNames()` da `src/ui/icon-names.test.ts`):

```text
activity al-bottom al-center al-just al-left al-mid al-right al-top alarm archive arrow-left
arrow-right arrow-up-right backlinks backup base-board base-cards base-chevron-down base-eye-off
base-filter base-grip base-group base-list base-map base-plus base-sigma base-sliders base-sort
base-sort-asc base-sort-desc base-table base-timeline bell blocks board bolt book box box-add
briefcase bucket bulb calendar canvas-connect canvas-find-next canvas-find-previous canvas-finger
canvas-lasso canvas-ruler canvas-text caret-down caret-left caret-right caret-up cell-borders
cell-size cells-merge cells-split check chevron chevron-up clear-format clock close cloud code
collapse-all collection command comment comment-add comment-check comment-send compare component
compose copy copy-equation copy-html copy-image copy-latex copy-markdown copy-text cover currency
cursor cut dashboard data-bars day-new dec-less dec-more dedupe desk diagram-down diagram-enlarge
diagram-export diagram-mark diagram-right diamond dock-bottom dock-left dock-right draw-access
draw-access-info draw-access-warning draw-add-fill draw-add-stroke draw-align draw-align-bottom
draw-align-center draw-align-left draw-align-middle draw-align-right draw-align-top draw-all-tools
draw-anchor-end draw-anchor-middle draw-anchor-start draw-arc draw-area-type draw-arrow
draw-artboard draw-back draw-blend draw-bloat draw-brush draw-caret draw-color-more draw-commands
draw-cover draw-crystallize draw-design draw-dimension draw-direct-select draw-distribute-x
draw-distribute-y draw-duplicate draw-effects draw-ellipse draw-eraser draw-export draw-eye-off
draw-eyedropper draw-fit draw-flare draw-flip-h draw-flip-v draw-free-transform draw-gradient
draw-graph draw-grid-polar draw-grid-rect draw-group draw-hand draw-help draw-here draw-hidden
draw-hide-ui draw-highlighter draw-history draw-image draw-into-layer draw-keys draw-landscape
draw-lasso draw-layers draw-line draw-link draw-live-paint draw-live-paint-bucket
draw-live-paint-selection draw-lock draw-magic-wand draw-mark draw-measure draw-measure-inspect
draw-menu draw-mesh draw-more draw-navigator draw-none draw-note draw-objects-on-path draw-open-link
draw-order draw-order-back draw-order-backward draw-order-forward draw-order-front draw-page-grid
draw-paintbrush draw-parametric draw-pen draw-pen-nib draw-pencil draw-perspective draw-pf-crop
draw-pf-divide draw-pf-exclude draw-pf-intersect draw-pf-merge draw-pf-minus draw-pf-minus-back
draw-pf-outline draw-pf-trim draw-pf-unite draw-point-corner draw-point-cut draw-point-delete
draw-point-join draw-point-smooth draw-polygon draw-portrait draw-pucker draw-puppet-warp draw-ratio
draw-rect draw-redo draw-reshape draw-resources draw-rotate draw-rounded-rect draw-scale
draw-scallop draw-scissors draw-section draw-select draw-selection draw-shape-builder draw-shear
draw-simple draw-slice draw-snap draw-spiral draw-star draw-step-minus draw-step-plus
draw-suggestion draw-swap draw-symbol-spray draw-symbols draw-text draw-text-bold draw-text-italic
draw-text-strike draw-text-underline draw-tip-bar-end draw-tip-bar-start draw-tip-circle-end
draw-tip-circle-start draw-tip-diamond-end draw-tip-diamond-start draw-tip-none draw-tip-other-end
draw-tip-other-start draw-tip-square-end draw-tip-square-start draw-tip-triangle-end
draw-tip-triangle-start draw-tip-vee-end draw-tip-vee-start draw-tips-swap draw-to-shape draw-twirl
draw-type draw-type-on-path draw-undo draw-ungroup draw-unlink draw-unmark draw-vertical-type
draw-warp draw-width-tool draw-workspace draw-wrinkle draw-zoom draw-zoom-in draw-zoom-out drop
ellipse equation eraser expand-all export export-adjust export-back export-break export-goto
export-open export-pick export-print eye eyeoff f-pdf f-xlsx filter filter-off fit fit-auto fit-page
fit-width flag fmt-alarm fmt-base fmt-bold fmt-bullets fmt-callout fmt-chevron-down fmt-clear
fmt-code fmt-codeblock fmt-color fmt-columns fmt-comment fmt-cover fmt-date fmt-details fmt-diagram
fmt-embed fmt-expand fmt-footnote fmt-h1 fmt-h2 fmt-h3 fmt-h4 fmt-h5 fmt-h6 fmt-hide fmt-highlight
fmt-icon fmt-image fmt-indent fmt-italic fmt-link fmt-math fmt-mathblock fmt-more fmt-numbers
fmt-open fmt-outdent fmt-palette fmt-person fmt-plus fmt-property fmt-quick fmt-quote fmt-redo
fmt-rule fmt-sort fmt-star fmt-strike fmt-subscript fmt-superscript fmt-table fmt-tasks fmt-text
fmt-toc fmt-underline fmt-undo fmt-webpage fmt-wikilink fn-add focus folder footnote format-drawing
format-odt format-photo format-sheet format-word freeze-panes fx gr-accounting gr-align-bottom
gr-align-center gr-align-left gr-align-middle gr-align-right gr-align-top gr-arrow-down
gr-arrow-left gr-arrow-right gr-arrow-up gr-border-all gr-border-bottom gr-border-double
gr-border-inside gr-border-left gr-border-none gr-border-outside gr-border-right gr-border-thick
gr-border-thick-bottom gr-border-top gr-border-top-bottom gr-breaks gr-bring-forward gr-bring-front
gr-calc gr-calc-now gr-cell-style gr-cells gr-cf gr-cf-bars gr-cf-icons gr-cf-scale gr-cf-top
gr-chart-column gr-chart-element gr-chart-layout gr-chart-line gr-chart-other gr-chart-pie
gr-chart-recommended gr-chart-scatter gr-chart-switch gr-checkbox gr-chevron-down gr-chevron-up
gr-clear gr-comment gr-comment-delete gr-comment-new gr-convert gr-date gr-decimal-less
gr-decimal-more gr-delete gr-delete-column gr-delete-row gr-dependents gr-duplicates gr-fill
gr-fill-down gr-filter gr-filter-advanced gr-filter-clear gr-financial gr-find gr-flash gr-font
gr-format gr-freeze gr-function gr-gridlines gr-group gr-icons gr-indent-less gr-indent-more
gr-insert gr-insert-column gr-insert-row gr-link gr-lock gr-logical gr-lookup gr-margins gr-math
gr-merge gr-merge-across gr-merge-cells gr-minus gr-more gr-name gr-note gr-number gr-orientation
gr-orientation-down gr-orientation-up gr-orientation-vertical gr-page gr-page-landscape
gr-page-orientation gr-page-setup gr-paper gr-pdf gr-plus gr-precedents gr-print-area
gr-print-preview gr-print-titles gr-reapply gr-recent gr-resize gr-send-back gr-send-backward
gr-shape-ellipse gr-shape-line gr-shape-outline gr-shape-rectangle gr-shape-rounded
gr-shape-triangle gr-shapes gr-sheet gr-show-formulas gr-sort gr-sort-asc gr-sort-desc
gr-sort-filter gr-styles gr-subtotal gr-sum gr-symbol gr-table gr-table-style gr-text gr-text-box
gr-text-columns gr-theme gr-ungroup gr-unlock gr-unmerge gr-validation gr-view-normal gr-what-if
gr-wrap gr-zoom gr-zoom-100 gr-zoom-selection grafo-drop grafo-fit grafo-folder grafo-hand
grafo-heat grafo-magnet grafo-min grafo-note grafo-pause grafo-play grafo-restore grafo-route
grafo-shake grafo-snow grafo-step grafo-stir grafo-wave graph grid gridlines grip-dots grip-eyes
grip-eyes-held hand hash heading heads heart help highlighter history home image import
impostazioni-avanzate impostazioni-colore impostazioni-componenti impostazioni-copie
impostazioni-editor impostazioni-file impostazioni-finestra impostazioni-generali impostazioni-info
impostazioni-modificate impostazioni-ripristina impostazioni-scorciatoie impostazioni-scrivi
impostazioni-spazio impostazioni-temi impostazioni-testo impostazioni-vault inbox indent-less
indent-more info keyboard kit-eyedropper lasso layers library line line-number link list-b list-n
lock magnet margin margine-bookmark margine-branch margine-caret-down margine-caret-up margine-cloud
margine-comment margine-compare margine-drop margine-gauge margine-highlighter margine-layers
margine-nodes margine-note margine-pdf margine-pencil margine-rimetti margine-task margine-type
margine-user margins max media-dark-pages media-fit-width media-page-next media-page-previous
media-show-annotations media-thumbnails media-two-pages menu min minus monitor moon more move music
nib notes o-data o-home o-insert o-layout o-review omega open-out orient outline owl page page-break
page-foot page-head page-num page-width painter palette panel-left paper paste pdf-caret-up
pdf-fit-page pdf-fit-width pdf-thumbs pen pen-biro pen-brush pen-calli pen-marker pencil people
percent pin play plus prop-checkbox prop-date prop-list prop-number prop-people prop-select
prop-sliders prop-status prop-tags prop-text prop-url properties publish query rect redo replace
replay restore ring row-add row-head row-total rows-band search settings sh-arrow sh-ellipse sh-line
sh-rect sh-round sh-star shape-auto shapes show-fx sigma sliders sort sort-az sort-za spacing
sparkle split square star star-fav stats sticky stop sun sync table table-style tag target task
tasks template text thumbs toc track transclusion-open trash type typeface undo unlock vault
version-restore view warning wave wrap wrap-behind wrap-front wrap-inline wrap-square wrap-topbot
x-sub x-sup zoom-in
```

## Limiti e pubblicazione

- `manifest.json`: massimo 64 KiB.
- Ogni foglio CSS e `skin.css`: massimo 4 MiB.
- Asset: massimo 1.024 file, 64 MiB per file e 256 MiB complessivi.
- Caratteri: massimo 8 voci in `fonts`, 2 MiB per file e 6 MiB complessivi.
- Icone: massimo 1024 nomi, 8 tracciati e 4 KiB per nome, 256 KiB per il file del set.
- Link simbolici, traversal e file non regolari sono rifiutati.
- L'installazione copia in `<config>/themes/.tmp-…` e pubblica con rename atomico; un id già presente è una collisione: si sostituisce solo se la persona sceglie «Sostituisci».

## Fallback e anteprima

La shell valida ogni luce prima di mostrarla nel catalogo. Se un tema installato non è leggibile o non supera il gate client, non viene montato e la resa ricade sul tema di serie con una diagnosi. La preview delle Preferenze è temporanea: non scrive `appearance.theme` né la cache, Annulla o la chiusura del pannello rimontano la selezione precedente, e solo Applica persiste la nuova scelta.

## Ciclo autore

Da `apps/client`: eseguire `npm run theme:generate`, poi `npm run theme:verify`; per la resa usare anche `npm run bench:verify` e `npm run bench:a11y`. Non modificare a mano `contract.json`, questo README, i file del campione o i fogli di `examples/colors/`: sono derivati e la verifica byte-per-byte deve restare verde.

Nell'app, con la modalità sviluppatore accesa, Impostazioni › Temi › «Tutti i componenti» apre una pagina con ogni componente che il tema veste, in ogni suo stato, poi la tavolozza, i caratteri e i primitivi del kit. Vale il tema in uso o quello in anteprima; i due interruttori in testa provano l'altra luce e il contrasto alto senza salvare niente, un clic su un componente ne mostra gli hook da copiare, e un tema rifiutato mostra lì la sua diagnosi.
