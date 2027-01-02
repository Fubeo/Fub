# La colonna «Collegata da» della Base

La colonna `linked_from.<chiave>` di una [Base](bases.md) e il suo nome nel
file `.base`. Il calcolo è nel core (`fub_features::base::linked`, i test in
`crates/fub-features/src/base/tests.rs`); il nome, la sola lettura e
l'offerta in «Proprietà» sono nel client
(`apps/client/src/editors/base/linked-from.ts`, `sort.ts`, `toolbar.ts`).

## Che cosa mostra

La colonna `linked_from.<chiave>` mostra, per ogni riga, le note che la legano
nella proprietà `<chiave>`: la relazione inversa, la stessa della riga
«Collegata da» nella testata della nota
([Collegata da](../reference/property-types.md#collegata-da)). La chiave è
tutto quello che segue il primo `linked_from.`, punti e virgolette compresi
(`linked_from.Libri letti` è la chiave «Libri letti»). Il valore è un elenco di
link alle note, in ordine di percorso e senza doppioni; la cella lo mostra come
testo, i nomi dei file senza `.md` divisi da virgole. Un link rotto non lega; una nota
che lega sé stessa compare nella sua cella; un link si risolve dalla cartella
della nota che lo scrive, come nei riepiloghi. Le note che legano si cercano fra
tutte quelle del vault che la Base legge, anche quelle che il suo filtro
toglie dalle righe.

## Come si aggiunge

«Proprietà» offre fra le nascoste una colonna «Collegata da · chiave» per ogni
chiave dichiarata Relazione o Persone nel registro dei tipi; spuntarla la scrive in
`order`, come ogni colonna, e il nome si cambia con `column_labels`. Il file
può nominare anche una chiave non dichiarata: la colonna conta i link di
quella chiave scritta. La colonna si ordina e si raggruppa (`sort`, `group`),
ma il filtro non la propone e non la legge. È di sola lettura: la cella non si
modifica, e una scrittura che la nomina è rifiutata prima di toccare una nota.
Le note legate che servono ai riepiloghi e a queste colonne stanno insieme
sotto lo stesso tetto di 20000 per derivazione: oltre, la Base lo dice e non
mostra un risultato parziale.

## Nelle versioni vecchie e in Obsidian

Un Fub più vecchio legge il file e mostra la colonna vuota, senza errori; però
la crede una proprietà, e scrivere in quella cella creerebbe nella nota la
proprietà `linked_from.<chiave>`. Obsidian la legge allo stesso modo, come una
proprietà con quel nome: una colonna vuota.
