# Colori, colonne, persone e date

> **Per chi:** chi scrive nelle note Markdown e chi lavora sul loro editor.
> **Risultato:** sapere come si scrivono nel file e come si vedono i colori,
> i ripiegabili, le colonne, l'indice, le persone e le date di una nota.

## I colori

Come in Notion, il testo e il suo fondo hanno nove colori: `gray`, `brown`,
`orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`. Sul disco sono
HTML in riga con una classe chiusa, che Scrittura, Lettura e l'export
rendono e il sanitizzatore lascia passare da sola:

```html
<span class="fub-color-red">urgente</span>
<mark class="fub-bg-yellow">da ricordare</mark>
```

«Colore» li scrive dalla barra (`markdown.color.*` e `markdown.background.*`
in [`ipc-contract`](../reference/ipc-contract.md)), dal «/» e dal menu del
blocco: sulla selezione, o sul testo della riga dopo i segni del blocco e il
tipo di un riquadro. Senza una selezione, su una proprietà, una riga di
codice o un'immagine sola nella riga non c'è testo da colorare e «Colore» non fa
niente; in una tabella prende la cella del cursore, o il testo scelto, cella per
cella. In
una riga ancora vuota il colore aspetta la prima lettera in una coppia
nascosta, come il grassetto: nella Live, se il cursore esce o Esc rinuncia
prima di scrivere, la coppia se ne va e nel file non resta un tag vuoto (in
Sorgente i tag si vedono e restano). Un
testo già colorato cambia classe invece di prendere un tag in più, anche
quando il tag avvolge tutta la riga e il cursore non ha selezione, o la
coppia nascosta è ancora vuota;
«predefinito» toglie la classe, e con l'ultima il tag. Le tinte sono del tema,
in entrambe le luci, con un contrasto di almeno 4,5:1 sul foglio.

## I ripiegabili

Il ripiegabile di Notion è `<details>` con il suo `<summary>`. Le righe vuote
dopo il sommario e prima della chiusura tengono il contenuto Markdown:

```html
<details>
<summary>Ingredienti</summary>

- farina
- acqua

</details>
```

In Scrittura resta il sommario con la freccia davanti, e il contenuto
sta rientrato sotto; i tag e le due righe vuote non si vedono. La freccia apre
e chiude soltanto nella vista e non scrive niente. Un ripiegabile comincia
aperto se ha `open`, che «Aperto di norma» nel menu del blocco mette o toglie,
e un cursore che entra nel contenuto lo apre. Invio nel sommario non lo
spezza: il cursore va al contenuto, fra le sue righe vuote, che nascono se
mancano. La Lettura e l'export lo rendono
come `<details>` vero. Ogni altra forma, come un sommario con altri tag o un
`<details>` senza la sua chiusura, resta HTML; senza chiusura ha l'ondulato.

## Le colonne

Le colonne sono un callout `[!columns]` con un callout `[!column]` annidato
per colonna, da due a quattro, separati da una riga `>`:

```markdown
> [!columns]
> > [!column]
> > Pro
>
> > [!column]
> > Contro
```

Scrittura e Lettura le mettono in griglia, alla pari, e un foglio
largo meno di 700 px le mette una sotto l'altra. Col cursore dentro, Scrittura
le mostra una sotto l'altra con l'etichetta «Colonna 1», «Colonna 2»…, e il
testo si scrive lì. Tab porta il cursore in fondo al testo della colonna dopo
e Maiusc+Tab a quella prima; su una voce d'elenco Tab resta il rientro della
voce, e nell'ultima colonna (o nella prima, con Maiusc+Tab) il tasto fa quello
che fa in una citazione: Tab non sposta la riga. Una colonna senza righe ne riceve una. Le crea «Colonne» (`markdown.columns`) dalla barra o dal
«/», con un blocco per colonna delle righe selezionate (un blocco di codice o una
formula resta uno anche con delle righe vuote dentro, e le righe vuote ripetute restano); coi blocchi accesi anche
«Colonne» nel menu del blocco, che mette il blocco accanto al fratello che lo
segue (o la selezione di blocchi, una colonna per blocco), e il blocco
trascinato e lasciato sul bordo destro (o sinistro) di un altro, che gli va accanto o in
fondo alle sue colonne. Un callout `[!columns]` con un solo `[!column]`, più
di quattro o altro testo fra loro resta un callout. Togliere una colonna toglie
soltanto le sue righe: con una colonna sola e nient'altro il riquadro si
scioglie, con dell'altro testo resta. Gli altri programmi le
leggono come citazioni annidate. Il file HTML esportato le tiene affiancate; il
sito pubblicato, che non ha un tema suo, le mette una sotto l'altra e lascia al
tuo CSS le classi `fub-columns` e `fub-column`.

## L'indice

Un recinto `toc` diventa l'indice dei titoli della nota, ognuno un link al suo
titolo, rientrato di quanto il suo livello sta sotto il più alto elencato:

```toc
livelli: 2-3
```

`livelli: a-b` (o `levels: a-b`) tiene soltanto quei livelli; senza, ci sono
tutti. Nel file resta il recinto: l'indice segue i titoli da solo, in Scrittura,
in Lettura e nell'export. In Scrittura il clic su una voce
porta al titolo; il recinto si modifica dalla sua riga. «Indice»
(`markdown.toc`) lo inserisce dalla barra e dal «/». Gli altri programmi lo
mostrano come un blocco di codice.

## Le persone

Una persona è una nota della cartella `files.people-folder`, un'impostazione
del vault che parte da `Persone`; vuota, `@` resta testo. Scrivendo, in
Scrittura e in Sorgente, `@` all'inizio di una parola propone le persone il cui nome combacia,
cercate dall'indice, e scrive il link con il nome come testo:

```markdown
Ne parlo con [[Persone/Anna Bianchi|Anna Bianchi]].
```

Se nessuna si chiama così, «Nuova persona» scrive lo stesso link e crea la
nota nella cartella; dopo uno spazio la proposta resta solo se la parola
comincia maiuscola («Mario Rossi»), così in «@Mario ieri» Invio va a capo. Come nel prototipo, l'elenco di `@` mette prima le
persone, poi le [date](#le-date), e in fondo il gruppo «Nuova». Il link a una nota della cartella si mostra come una
pastiglia con la `@` davanti in Scrittura; in Lettura e negli altri programmi resta un
wikilink.

## Le date

`@` propone anche i giorni: il giorno stesso, «domani», «ieri», «venerdì»
(il prossimo), «prossimo venerdì» (nella settimana dopo, dal giorno di
`locale.first-day-of-week` o del sistema), «4 novembre», «nov 4», `2026-11-04`
e, con la regola del campo della data nelle proprietà (`saidDay`), «fra due
settimane» e «3/4»; in italiano e in inglese, e una parola a metà basta. La
`@` da sola propone il giorno stesso, domani e il prossimo venerdì. Un giorno
senza anno, a parole o in cifre («20 marzo», «20/3»), propone quello di
quest'anno e il prossimo, così si collega anche una giornaliera passata. Il
giorno diventa il link alla sua giornaliera (`daily.folder`, `daily.format`),
col giorno per esteso come testo:

```markdown
Consegna [[Daily/2026-11-04|4 novembre 2026]].
```

La cartella delle giornaliere è `daily.folder` di `fub.template`, un valore
del vault. Di serie è vuoto, e vuoto vuol dire «decide Fub»: la cartella del
diario che il vault ha già (`Daily`, poi `Giornaliere`, se contiene almeno una
nota a qualunque profondità), altrimenti il nome nella lingua
dell'interfaccia, `Giornaliere` in italiano e `Daily` nelle altre lingue. Così
un vault nuovo in italiano scrive `[[Giornaliere/2026-11-04|…]]`, mentre chi ha
già le giornaliere in `Daily` le tiene lì, senza una seconda cartella né link
rotti, anche cambiando lingua. Un nome scritto vince sempre. La regola è
`fub_abi::rules::folders::daily`; la usano `note.daily` e il calendario, l'import
da Notion per i link alle giornaliere e, con la gemella `dailyFolderOf`, le date
di `@` nella shell. Prima il valore di serie era `Daily`, scritto: un vault che
ha già quella cartella non cambia.

Il nome della giornaliera (`daily.format`) sta **dentro** questa cartella e le
si aggiunge sempre: con la cartella `Giornaliere`, il nome `YYYY/YYYY-MM-DD` dà
`Giornaliere/2026/2026-11-04`, e un nome `Giornaliere/YYYY-MM-DD` darebbe
`Giornaliere/Giornaliere/…`. Le due voci delle impostazioni lo dicono e si
nominano a vicenda, e cercando «giornaliera» (o «daily note») si trovano
tutte e due: per cambiare cartella si cambia la cartella, non il nome.

In un compito c'è anche la scadenza `📅 2026-11-04`. «Persona»
(`markdown.mention`) e «Data» (`markdown.date`) scrivono la `@` dal «/» e
dalla barra; «Nuova sottopagina» (`note.subpage`) sta nel «/» fra i comandi
del vault.

## Dove si trova

- `apps/client/src/editors/text/profiles/markdown/color.ts`: «Colore» e le
  classi dei nove colori;
- `apps/client/src/editors/text/profiles/markdown/details.ts`: la regola dei
  ripiegabili, gemella di `crates/fub-format-markdown/src/render.rs`;
- `apps/client/src/editors/text/profiles/markdown/blocks/columns.ts`: le
  colonne fatte coi blocchi;
- `apps/client/src/editors/text/profiles/markdown/toc.ts`: l'indice, gemello
  di `crates/fub-format-markdown/src/render.rs`;
- `apps/client/src/state/people.ts`: la cartella delle persone;
- `apps/client/src/editors/text/profiles/markdown/dates.ts` e
  `apps/client/src/state/dates.ts`: le date di `@` e la giornaliera, gemella
  di `crates/fub-features/src/template.rs`;
- `apps/client/src/editors/text/profiles/markdown/completions.ts`
  (`mentionSource`): ciò che `@` propone.
