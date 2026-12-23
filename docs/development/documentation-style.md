# Stile della documentazione

> **Ambito:** ogni file Markdown canonico della repository.
> **Fonte autorevole:** questa pagina e i guard in `.github/scripts/`.

## Scopo

La documentazione deve permettere di rispondere a una domanda senza conoscere
la cronologia del repository.

Una pagina descrive:

- un comportamento corrente;
- un confine architetturale;
- una procedura;
- un contratto;
- stato o direzione;
- un piano operativo attivo;
- il perché di una decisione.

Non svolge più ruoli insieme.

## Tassonomia

| Tipo | Contenuto | Cartella |
|---|---|---|
| mappa | orientarsi: percorsi, ownership, «dove sta X» | `map/` |
| guida iniziale | procedura verificabile | `getting-started/` |
| prodotto | comportamento osservabile | `product/` |
| architettura | responsabilità, flussi e invarianti | `architecture/` |
| sviluppo | modo di lavorare | `development/` |
| riferimento | forma precisa di un contratto | `reference/` |
| progetto | stato, direzione, TODO attivi e decisioni del manutentore | `project/` |
| ADR | motivazione di una scelta costosa | `decisions/` |
| misura | numeri presi con macchina, sistema, WebView e commit | `misure/` |

[`TODO.md`](../TODO.md) è l'elenco completo di ciò che resta da fare: una
riga per operazione, senza stato, date o spiegazioni. Una riga entra quando il
lavoro arriva (una richiesta, un difetto trovato, un passo di un piano, una
issue) e la toglie la PR che lo porta a termine. I dettagli restano dove
nascono: la issue, il `PLAN.md` del piano, il corpo della PR. Le misure e le
scoperte di un lavoro che dura più di una sessione vanno in una issue
collegata dalla sua riga, scritte quando escono: un commento non fa ripartire
la CI e non si perde col contesto dell'agente. Le scelte già prese dal
manutentore stanno in [`project/decisioni.md`](../project/decisioni.md), una
riga per scelta, aggiunta dalla PR che la applica. La sezione «In
coda» è l'ordine di lavoro: gli strumenti dell'agente la leggono
([README](../../.claude/strumenti/README.md)). Un piano approvato può avere un
TODO dettagliato in `project/` quando la sequenza tecnica non sta in una riga.

## TODO attivi

Un file `project/todo-*.md` è ammesso soltanto quando:

- descrive uno dei prossimi passi approvati;
- è collegato da una riga di `TODO.md`;
- dichiara stato, data, origine e regola di uscita;
- contiene fasi, invarianti, criteri di uscita e Definition of Done;
- distingue API candidate da contratti approvati;
- viene aggiornato soltanto per lavoro realmente entrato in `main`;
- viene eliminato a completamento, trasferendo il presente nelle pagine
  canoniche e le decisioni stabili negli ADR.

Il TODO non è un archivio, una raccolta di idee o una seconda roadmap. Le
checklist sono ammesse perché il documento è temporaneo e operativo.

## Struttura

Ogni file ha:

- un solo H1;
- una frase iniziale che chiarisce domanda, pubblico o risultato;
- sezioni ordinate;
- link agli approfondimenti;
- newline finale.

Titoli descrittivi:

- `# Storage e identità`
- `## Scritture atomiche`

Titoli da evitare:

- `# La grande promessa del disco`
- `## Cosa scoprimmo quel giorno`

## Linguaggio

- italiano semplice;
- frasi brevi;
- termini tecnici spiegati alla prima occorrenza;
- nomi del codice in backtick;
- voce attiva;
- niente cronaca del commit;
- niente conteggi manuali destinati a cambiare;
- niente “oggi” o “al momento” fuori da `project/`;
- niente checklist completate in pagine permanenti.

## Fonti

La pagina indica i percorsi autorevoli quando descrive architettura o
riferimenti.

Ordine di autorità:

1. codice e test;
2. contratti persistenti;
3. pagina canonica;
4. ADR;
5. stato e TODO attivi;
6. Git.

Non copiare intere enum o strutture quando un link al sorgente è più preciso.
Spiega significato e invarianti.

## Link

- usa link relativi per file del repository;
- usa URL assoluti soltanto per risorse esterne e issue;
- non creare alias Markdown;
- dopo una rinomina, aggiorna tutti i chiamanti;
- ogni pagina deve essere raggiungibile da `docs/README.md`;
- ogni ADR deve essere indicizzato;
- ogni TODO di dettaglio deve essere collegato da una riga di `TODO.md`.

## Figure

Una pagina che descrive un flusso, una gerarchia o un confine apre con la
figura che lo mostra, e la figura porta l'unica domanda della pagina: le
regole dei diagrammi stanno nella sezione [Mermaid](#mermaid). Le mappe di
orientamento (`map/`) e le pagine di architettura lo fanno sempre; le guide
e i riferimenti quando la prosa da sola costa di più.

## Mermaid

Tipi ammessi:

| Domanda | Diagramma |
|---|---|
| dipendenze | `flowchart LR` |
| ordine delle chiamate | `sequenceDiagram` |
| lifecycle | `stateDiagram-v2` |
| tipi | `classDiagram` |
| entità persistenti | `erDiagram` |

Regole:

- un diagramma, una domanda;
- massimo consigliato 20 nodi o partecipanti;
- id ASCII ed etichette in italiano;
- un'id per nodo: Mermaid disegna un solo nodo per id, con l'ultima etichetta;
- niente colori o stili hardcoded;
- niente diagrammi duplicati;
- una frase prima e una breve interpretazione dopo;
- nessuna relazione futura in un diagramma corrente.

`check-mermaid.mjs` controlla tipo, stili, numero di nodi e id doppie nei
diagrammi di `docs/` e del `README.md`, e con `--render` li disegna tutti.

## Tabelle

Usa una tabella soltanto per dimensioni regolari. Ogni riga deve avere lo stesso
numero di celle e non deve contenere una lista narrativa.

## Dimensioni

| Tipo | Obiettivo | Revisione obbligatoria |
|---|---:|---:|
| guida | 100–250 righe | 300 |
| architettura | 150–350 righe | 450 |
| riferimento | 150–450 righe | 550 |
| TODO attivo | 250–600 righe | 650 |
| `TODO.md` | una riga per operazione | 650 |
| ADR | 50–140 righe | 180 |
| indice | 30–100 righe | 150 |

Il guard blocca la soglia massima. Un'eccezione richiede una motivazione
esplicita nello script, non un commento casuale nella pagina.

## ADR

Un ADR resta soltanto quando:

- vincola più componenti;
- definisce un contratto pubblico o persistente;
- conserva alternative plausibili;
- richiede una migrazione per essere invertito;
- chiarisce sicurezza o compatibilità.

Usa [`../decisions/template.md`](../decisions/template.md). Non inserire
checklist, conteggi di test, link a piani chiusi o frasi come “questo commit”.

## Verifica

```bash
node .github/scripts/check-doc-links.mjs
node .github/scripts/check-doc-orphans.mjs
node .github/scripts/check-doc-size.mjs
node .github/scripts/check-avvisi.mjs
node .github/scripts/check-mermaid.mjs
node .github/scripts/check-markdown-style.mjs
node .github/scripts/check-prose.mjs
node .github/scripts/check-tables.mjs
node .github/scripts/check-locale-loop.mjs
```

Le guardie trovano i file di `docs/` con `.github/scripts/doc-files.mjs`, che
salta le cartelle nascoste: un vault aperto su `docs/` lascia i suoi dati in
`docs/.fub/`, e quelli non sono documentazione. Per lo stesso motivo
`check-doc-links.mjs` rifiuta un link che punta dentro una `.fub/` che git
non traccia: il file c'è solo in quel vault locale. I vault di prova
tracciati delle fixture restano target validi (casi nella sua autoprova, che
gira a ogni lancio).
