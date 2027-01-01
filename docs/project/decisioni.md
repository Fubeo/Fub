# Decisioni del manutentore

Le scelte che il manutentore ha preso e che valgono ancora: una riga per
scelta, con la scelta, il motivo e da quando vale. Le scelte che valgono per ora
stanno in [scelte-temporanee.md](scelte-temporanee.md), le domande ancora
senza risposta in [domande-aperte.md](domande-aperte.md):
quando il manutentore decide per sempre, la riga passa qui nella PR che
applica la scelta.
Una scelta superata si riscrive o si toglie; la storia resta in Git. Le
ragioni lunghe stanno negli [ADR](../decisions/README.md), le scelte di un
piano nel suo `DECISIONS.md`.

## Prodotto e marchio

- **Nome e logo di Fub sono riservati**, il codice resta MIT/Apache. Il logo
  l'ha disegnato il manutentore: non si ridisegna, le forme si rifanno dagli
  originali seguendo [`assets/logo/LEGGIMI.md`](../../assets/logo/LEGGIMI.md),
  e nelle forme piccole (16, 24, simbolica) l'occhio strizzato non si
  ingrandisce. Dal 2026-11-09.
- **Pacchetti firmati:** Windows con SignPath Foundation; per Apple il dmg ha
  una firma ad hoc, senza notarizzazione. Dai piani di ottobre–novembre 2026.
- **Colori nei disegni:** mai i campioni Okabe–Ito («formine»), da nessuna
  parte, né nell'editor dei disegni né nella scheda «Disegna» dei documenti,
  perché il manutentore li trova brutti. Ovunque un pozzo che apre il
  selettore del kit; gli otto colori restano come «Consigliati», tondi, col
  nome.
- **Editor delle note, segni Markdown come in Obsidian:** in Scrittura i segni
  non spariscono più del tutto; tornano a vista quando il cursore di testo è
  sul loro elemento, e si nascondono quando ne esce. Prima di serie non si
  vedevano mai. Dal 2026-12-22.
- **Dove si scrive, la forma non cambia (in tutto Fub):** un elemento aperto
  per scriverci tiene l'aspetto e la posizione che ha quando si guarda; il
  cursore va sul carattere cliccato e il testo compare lì. Dal 2026-12-22.
- **Telefono:** il layout del telefono di Scrittoio 2 è approvato solo in modo
  provvisorio e va rifatto in un piano a sé.
- **Funzioni avanzate in una versione ridotta:** spente e invisibili di serie,
  in un gruppo «In prova» di Impostazioni › Componenti per chi le vuole, non
  tolte dal programma. Un vault senza chiavi `components.*` vale «tutto
  acceso», quindi lo spento di serie va nel canale della build, non nel
  profilo del vault. Lavoro futuro, dal 2026-11-09.

## Dipendenze, licenze e CI

- **Il corpus dei PDF di prova** (`Fubeo/fub-corpus-pdf`) resta privato; la CI
  lo legge con un token di sola lettura. Se pubblicarlo si decide al rilascio.
  Dal 2026-10-31.
- **Disegni Excalidraw compressi:** niente pacchetti npm nuovi; l'algoritmo
  di LZ-String (MIT) è riscritto in `apps/client/src/editors/spatial/lz-string.ts`
  dal simulatore, con l'avviso in `THIRD_PARTY_NOTICES.md`. Vale solo per
  questo caso, non come permesso generale sulle licenze. Dal 2026-12-10.
- **Provenienza dei motori Craft:** i percorsi che una PR aggiunge a un motore
  si verificano con lo strumento della PR; se è quello della base, salvo
  l'aggiunta. Dal 2026-12-16.
- **Librerie in due versioni nel programma:** tetto 55, alzato da 54 per i
  caratteri di WordCraft nell'host, che riconoscono nomi come «Calibri Light»
  e il testo delle immagini EMF e WMF. Il tetto poi torna a poter solo
  scendere. Dal 2026-12-17.
- **Difetti trovati nei motori Craft:** quelli confermati da una prova sul
  codice di oggi dell'upstream si segnalano e si correggono anche là, con
  l'account `Fubeo`; ogni gruppo nuovo di proposte si chiede prima. Il primo,
  cinque difetti di WordCraft e craft-libs, è approvato. Dal 2026-12-23.
- **Licenze dei motori Craft:** entrano le licenze permissive che chiedono
  solo un avviso (BSD-3-Clause dei caratteri Foxit e delle CMap di Adobe,
  OFL-1.1 dei caratteri, IJG, Unicode-3.0), con l'avviso in
  `THIRD_PARTY_NOTICES.md` e il file di licenza accanto al carattere. Il
  codice C entra solo dopo aver cercato un'alternativa in Rust e col sì del
  manutentore, caso per caso. Copyleft (GPL, CC-BY-SA), licenze non libere e
  dati senza licenza restano fuori: la parte che li porta si spegne o si
  sostituisce. Censimento in
  [`licenze-motori-craft-2026-11.md`](../misure/licenze-motori-craft-2026-11.md).
  Dal 2026-12-21.
- **Meno controlli sulle PR, tutti su `main`:** una PR che non cambia codice
  nativo salta i test Rust che non leggono i suoi file, Windows, le varianti,
  LibreOffice e la WebView vera; un difetto di quelli si vede dopo l'unione. Su
  `main` gira una corsa alla volta, sull'ultima versione. Dal 2026-12-19.
- **I banchi dell'interfaccia guardano solo l'area toccata:** foto, conformità
  al prototipo, contrasto, tastiera e movimento, su una PR; tutto su `main` e
  quando cambia una parte comune (tema, cornice). Un cambio che si vede in
  un'altra area si scopre dopo l'unione. Dal 2026-12-19.
- **Conformità al prototipo e movimento si controllano dopo l'unione**, su
  `main`; su una PR solo se ne tocca il banco. Erano fra i controlli più lenti
  e avevano trovato pochissimo; un difetto d'aspetto si scopre quindi dopo, e si
  corregge per primo. Contrasto e tastiera restano sulle PR. Dal 2027-01-01.
- **Metà delle foto:** 594 al posto di 1188. Le schermate principali nelle due
  luci, le altre in una; nessuna del telefono. In cinque giorni le foto erano
  rosse su 33 PR e avevano trovato un difetto; la conformità al prototipo e
  il contrasto, rossi su 10, errori veri in 6, e restano interi. Dal
  2026-12-19.
- **Contatto pubblico di Fub: `fubeo.dev@gmail.com`**, in `SECURITY.md` e
  `CODE_OF_CONDUCT.md`; nessun altro indirizzo del manutentore nei file. Dal
  2026-12-23.
- **I difetti trovati nel codice della suite ArtCraft si propongono a loro**,
  a nome del manutentore: una segnalazione e una proposta per difetto, solo se
  una prova fallisce sul loro codice di oggi. Il primo gruppo è approvato; per
  altri si chiede prima di pubblicare. Dal 2026-12-23.

## Piani e lavoro futuro

- **Piani sospesi:** le PR in bozza dell'editor delle note completo e della
  base per l'AI sono chiuse; i rami restano e si riprendono con una PR nuova.
  Dal 2026-12-16.
- **Wiki del vault scritta da un modello:** lavoro futuro, fuori dalla
  pre-alpha; proposta e scelte aperte nella
  [segnalazione](https://github.com/Fubeo/Fub/issues/785). Dal 2026-11-10.

## Flusso di lavoro

- **Un commit su `main` per ogni PR:** il titolo della PR e il suo numero; prima
  ogni unione portava anche tutti i commit del ramo, e la storia era diventata
  troppo lunga (11.662 commit per circa 1.480 passi). I commit del ramo restano
  leggibili nella PR. Dal 2026-12-23.
- **Subagenti solo con `/fub-orchestrator`:** lì il codice lo scrivono loro,
  al massimo 3 insieme, Opus con ragionamento medio, e chi li guida non ne
  scrive. Con `/fub-coder` nessuno, per nessun motivo. Dal 2026-12-22; prima,
  dal 2026-12-09, mai.
- **Riletture solo dove servono:** un altro agente rilegge una volta le
  modifiche a salvataggio, contenuto dei file, sicurezza o contratti e quelle
  grandi; le altre le legge solo chi guida. Una seconda volta soltanto se la
  prima ha trovato un rischio di perdere dati, e sulle sole parti corrette:
  ripetere rende sempre meno. Dal 2026-12-22.
- **Niente Gemini** (`agy`), nemmeno per la seconda lettura delle PR. Dal
  2026-12-15; le eccezioni di dicembre, per leggere e per scrivere, sono finite
  il 2027-01-01.
- **Velocità senza perdere qualità:** approvata ogni modifica al flusso che
  velocizza di molto senza abbassare la qualità, con una telemetria passiva
  che misura il flusso senza rallentarlo. Negli strumenti: confronto col
  simulatore e app vera spenti su ogni PR (resa zero in tre giorni), due file
  sul PC Debian, al massimo tre rami in volo e niente rami impilati, un invio
  per area. Dal 2026-12-15.
- **Il metodo di lavoro si misura e si rivede.** Ogni dato della telemetria dice
  da dove viene e con quali impostazioni di lavoro è nato; un cambio del modo di
  lavorare si confronta prima e dopo; una o due volte al giorno chi lavora, con
  `fub-orchestrator` o con `fub-coder`, legge i numeri e scrive che cosa è
  andato bene, che cosa cambiare e che cosa togliere. Motivo: capire quali
  cambi migliorano davvero e quali no. Dal 2026-12-22.
- **Ciò che resta da fare sta in [TODO.md](../TODO.md)**, al posto della issue
  delle aree; le decisioni prese stanno qui. Dal 2026-12-17.
- **Istruzioni sempre di `main`:** la cartella principale del repository
  segue `main` da sola, perché Claude Code legge da lì istruzioni, skill e
  impostazioni; l'anteprima del manutentore sta in una cartella sua. Dal
  2026-12-17.
- **Una sessione nuova per ogni area**, con la compattazione a 200 mila token:
  lo stato sta in TODO.md, nelle PR e negli strumenti, e una conversazione
  lunga si rilegge a ogni chiamata. Dal 2026-12-19.
- **Gli strumenti dell'agente non si ritoccano di continuo:** una PR di
  manutenzione a settimana, tranne i guasti che fermano il lavoro. In cinque
  giorni 42 PR su 100 non toccavano il prodotto. Dal 2026-12-19.
