# Disegni, campiture e motivi

> **Per chi:** chi apre un disegno con aree riempite di righe o di puntini,
> come in un disegno tecnico, in una mappa o in un grafico da stampare in
> bianco e nero, o con un proprio disegno ripetuto come motivo.
> **Risultato:** sapere come le campiture e i motivi stanno nel file e che
> cosa ne fanno l'editor, i comandi, la Visualizzazione e l'export.

Il riempimento di un oggetto può essere una **campitura**: righe, righe
incrociate o puntini che si ripetono, sopra un fondo o sul trasparente. Una
campitura distingue un'area anche dove i colori non bastano: in bianco e
nero, in fotocopia, per chi non vede alcune tinte. Un disegno può portare
anche dei **motivi del documento**, che riempiono gli oggetti ripetendosi.
L'editor non ne fa più e non li cambia: la sezione «Campitura» del pannello
delle proprietà se n'è andata col livello Standard (decisione 0231). Le
campiture e i motivi che un file ha già restano e si vedono uguali. Il
modello delle campiture è in
`apps/client/src/editors/spatial/tools/hatches.ts`.

## Le campiture pronte

| Campitura | Che cosa disegna |
|---|---|
| Diagonale | righe oblique, che salgono verso destra |
| Incrociata | due serie di righe oblique, a rete |
| Orizzontale | righe orizzontali |
| Puntinata | puntini sfalsati, a quinconce |
| Quadrettata | righe orizzontali e verticali, a quadretti |

- **Ogni oggetto ha la sua**, nelle sue coordinate, come una
  [sfumatura](drawing-gradients.md): spostarlo, ruotarlo o ridimensionarlo
  dalle maniglie la porta con sé, e ingrandito ha le righe più larghe e più
  spesse.
- **Chi la usa scrive anche un colore di ripiego**: il colore delle righe
  mescolato al fondo secondo la parte che coprono, o il colore delle righe
  senza fondo. È quello che mostra un programma che non sa disegnare i
  motivi, ed è vicino a ciò che l'occhio vede da lontano.

## I motivi del documento

Un motivo del documento è una copia di oggetti, nel riquadro di ciò che
disegnano, che riempie un oggetto ripetendosi uno accanto all'altro senza
spazio. Fub non ne fa più (decisione 0231): li disegna, li conserva e li copia
con gli oggetti che li usano.

- **La distanza fra le ripetizioni** la dà il riquadro: un motivo con dello
  spazio attorno porta un rettangolo senza riempimento né contorno, più
  grande degli altri oggetti, come la mattonella di Illustrator. Non si vede,
  e il motivo si ripete alla sua misura.
- **Un motivo è del documento,** come un [campione](drawing-colors.md#i-campioni):
  resta anche quando nessuno lo usa, e il suo nome è diverso da quelli dei
  campioni e degli altri motivi. Chi lo usa scrive come ripiego il colore
  medio del motivo.

## Distinguere le aree

Un grafico, una mappa o uno schema che affidano un significato al colore
non si leggono in bianco e nero, né da chi non vede quelle tinte. La
[verifica dell'accessibilità](drawing-accessibility.md) lo dice quando due
colori usati come codice si distinguono soltanto per la tinta (S017). Non
propone più una correzione: dare una campitura alle aree era della sezione
«Campitura», che se n'è andata.

## Con gli altri comandi

- **Duplicare, copiare e incollare** danno alla copia un motivo suo, disegnato
  uguale: cambiare l'una non cambia l'altra. Nel Completo col motore il motivo
  della copia non è più una campitura né il motivo del documento (il pannello
  dice «Motivo») e non ha il colore di ripiego; in una copia spostata
  (trascinata con `Alt`) l'oggetto si sposta e le righe restano dov'erano sul
  foglio. L'originale non cambia. Senza motore la copia resta una campitura,
  e un motivo del documento resta in comune ([Disegni,
  risorse](drawing-resources.md#i-comandi)).
- **«Incolla lo stile»** dà a ogni oggetto la sua copia della campitura, e
  lo stesso motivo del documento; in un altro disegno, che quel motivo non
  ha, il suo colore di ripiego.

## In Visualizzazione e nell'export

In Visualizzazione, in PNG, in JPEG e nell'SVG pulito le campiture e i motivi sono
quelli del foglio; l'SVG pulito li scrive come motivi di SVG, senza ciò che
serve soltanto a Fub. Nel PDF restano vettoriali, ripetuti dal lettore
come sul foglio ([Disegni, esportare](drawing-export.md)).

## Nel file

Una campitura è un `pattern` privato con `fub:pattern`; un motivo del
documento ha il suo nome in `fub:name`. La grammatica e il ripiego sono in
[Formato della scena,
risorse](../reference/scene-format-resources.md#le-campiture-e-i-motivi).

