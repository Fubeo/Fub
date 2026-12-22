# Editor .docx con il motore WordCraft: scelte chiuse (28/11/2026)

Sessione del pianificatore (/pianifica). Fonte: risposte dell'utente.

| Tema | Scelta | Chi |
|---|---|---|
| Dove gira il motore | Nella finestra: WordCraft (engine+layout+render+fonts) in WASM in un worker dedicato; l'host resta padrone del file (apertura, controlli, salvataggio innestato, preservation) e dà i caratteri. Va riscritta la regola «niente WASM a ogni battuta» per questo motore (nuova ADR + CLAUDE.md) | utente: «fai la scelta che porterà alla massima qualità» → pianificatore |
| Caratteri | Sistema (letti dall'host) + caratteri dentro il .docx + gemelli metrici inclusi in Fub: Carlito, Caladea, Liberation Sans/Serif/Mono (OFL 1.1, Apache-2.0: licenze approvate) | utente |
| Versione WordCraft | L'ultima: v0.19.1 (25/11). Implica: copiare anche i pezzi di craft-libs (44 dipendenze git oggi) come copie vendorizzate, rifare le 5 patch di Fub sopra craft-docx/craft-proof ecc., portare anche i 6 crate già copiati alla 0.19.1 | utente |
| Simulatore | Simulazione JS fedele (impaginatore vero in JS) + prova WASM vera a parte, fuori dal repository, con misure (peso, caricamento, tempo per tasto in WebKitGTK) che entrano nel piano | utente |
| Capacità subito | Tutte: pagine vere (spezzare, colonne, note a piè di pagina, intestazioni/piè ricchi e modificabili, numeri per sezione), oggetti (caselle, forme, equazioni, bordi tabelle, ancorati con scorrimento), stili completi (galleria, modifica, crea, formato da stile), inchiostro nuovo (tratto = annulla, evidenziatore sotto il testo, ancoraggio vero, lazo, inchiostro→forma, riproduzione). Innesto esteso a intestazioni/note/stili | utente |
| Altri formati | Un editor per tutti: .docx e .odt modificabili col motore (.odt salva col codec di Fub che conserva i byte); .rtf/.doc impaginati in sola lettura con «Salva una copia .docx»; ProseMirror dei documenti tolto | utente |
| Inchiostro UX | Astuccio ricco (7 penne + salvate, lazo come 4° attrezzo con Trasforma in forma e Riproduci, forma tenendo ferma la penna) anche nel PDF: un solo astuccio uguale ovunque | utente |
