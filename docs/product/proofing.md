# Correttore

> **Per chi:** chi scrive nelle note e chi modifica il correttore.
> **Risultato:** sapere cosa segna il correttore, in quali lingue e dove vive.

Nelle note Markdown in scrittura (Sorgente e Live) le parole sconosciute hanno
un'ondina rossa e i dubbi di grammatica un'ondina arancione. Al passaggio del
puntatore, o con la tastiera dei segni di CodeMirror (Mod+Maiusc+M apre
l'elenco, F8 va al segno successivo), un riquadro dice cosa non va e offre:

- fino a quattro correzioni. Una correzione è una modifica come una battuta:
  entra nella cronologia del riquadro e si annulla con Mod+Z;
- «Aggiungi al dizionario» per una parola, che entra nel dizionario personale
  del vault;
- «Ignora», che vale fino alla chiusura del riquadro.

Il correttore legge soltanto la prosa: titoli, paragrafi, voci di elenco,
citazioni, celle di tabella e note. Salta il frontmatter, il codice, le
formule, l'HTML, gli indirizzi dei link, i wikilink, i tag, i commenti `%%` e
i messaggi delle discussioni (il passo commentato si legge), il tipo di un
riquadro e la casella di un'attività.
Una correzione si offre soltanto quando la parola sta tutta in un tratto di
testo semplice: un segno che attraversa il markup (`**`, `_`) si mostra ma non
si corregge. In sola lettura le correzioni non ci sono.

Una voce d'elenco (puntata, numerata o di attività) è spesso un frammento:
la sua prima parola può cominciare in minuscolo («- primo punto») senza il
segno «Maiuscola a inizio frase». Un paragrafo normale, o una citazione dentro
una voce, la chiede come prima.

Nei documenti di videoscrittura il correttore segna allo stesso modo il testo
di ogni paragrafo, anche nelle celle; immagini, campi e note contano come
separatori.
Le correzioni, «Aggiungi al dizionario» e «Ignora» stanno nel menu contestuale
del segno, dal clic destro o dal tasto del menu contestuale. La lingua
dichiarata dal documento vale come il `lang` di una nota.

La lingua è quella dell'impostazione «Lingua del testo» (di serie quella
dell'interfaccia); una nota la cambia per sé con `lang` nel frontmatter. Le
lingue sono italiano, inglese, portoghese, polacco, ceco, croato, russo e
turco. L'inglese ha l'ortografia sempre, con la grafia della regione
dell'etichetta: britannica per `en-GB` e le regioni che scrivono come il Regno
Unito (`en-IE`, `en-NZ`, …: «colour»), australiana per `en-AU` (con le parole
britanniche), canadese per `en-CA`, americana per le altre («color»). Le
altre lingue hanno l'ortografia quando sulla macchina c'è il dizionario
Hunspell della lingua (`it_IT`, `pt_BR`, …), per esempio quello di
LibreOffice o del pacchetto `hunspell-it`. Senza dizionario
restano le regole grammaticali della lingua: parole ripetute, spazi doppi,
punteggiatura e confusioni frequenti come «un pò» o «qual'è». Altre
impostazioni spengono la grammatica e fanno contare come corrette le parole in
maiuscolo o con cifre.
L'indonesiano, il gujarati, l'hindi e lo spagnolo non sono fra le scelte
dell'impostazione, ma una nota o un documento che li dichiara si corregge come
le altre lingue: l'indonesiano (`lang: id`) con il dizionario `id_ID`, il
gujarati (`gu`) con `gu_IN`, l'hindi (`hi`) con `hi_IN`, lo spagnolo con quello
della sua variante (`es_ES`, `es_MX` per `es-MX`, `es_419` per `es-419`,
`es_UY` per `es-UY`). Il portoghese europeo (`pt-PT`) si corregge come il
portoghese, con le sue regole e il dizionario `pt_BR`.

Quando sulla macchina manca il dizionario della lingua, il correttore lo dice
una volta sola finché Fub è aperto, con un avviso nel centro notifiche che
nomina la lingua e il dizionario (`it_IT`): senza, una bozza piena di refusi
sembrerebbe corretta. Lo dice anche la pagina «Componenti» delle
impostazioni: con il correttore acceso, le righe «Correttore» e «Dizionari»
portano l'etichetta «senza dizionario» e una frase che nomina la lingua di
serie del correttore, il dizionario da installare e che cosa resta (la
grammatica, non i refusi). La pagina lo chiede al motore ogni volta che si
apre e a ogni lettura dei componenti, con una sola domanda alla route. Un
dizionario installato con Fub aperto si legge al controllo dopo, cioè alla
prima modifica del testo, senza riavviare.

Fub porta con sé soltanto i dizionari inglesi (SCOWL, per le grafie
americana, britannica, canadese e australiana) e non ne legge altri di
inglesi dalla macchina. Quelli delle altre lingue li legge dalla macchina. Su Debian e Ubuntu
il dizionario italiano è il pacchetto `hunspell-it`; nel Flatpak i dizionari
vengono dall'estensione delle lingue del runtime GNOME, che contiene soltanto
le lingue del sistema.

Il correttore è il plugin ufficiale `fub.proof` («Proofing»). Spento dal
pannello dei componenti, la nota si scrive come prima e non ha segni. Dalla
palette, «Correttore: accendi o spegni» porta alla sua riga nella pagina
«Componenti» e «Correttore: lingua del testo» alle sue impostazioni. Il
controllo non attraversa il confine a ogni battuta: parte dopo una pausa,
chiede soltanto i paragrafi visibili e cambiati, e scarta una risposta arrivata
dopo una modifica.

## Dove si trova

- `crates/fub-features/src/proof.rs`: la feature `fub.proof`, con la route,
  i comandi del dizionario e le impostazioni.
- `vendor/craft-libs/crates/proof/`: il motore del correttore (craft-proof),
  con provenienza, licenza e patch di Fub in `vendor/craft-libs/UPSTREAM.md`;
  `vendor/craft-i18n/`: i dizionari inglesi e la sillabazione che incorpora.
- `apps/client/src/editors/core/proof.ts`: il client condiviso dalle
  superfici.
- `apps/client/src/editors/core/proof-host.ts`: le porte legate all'host e lo
  stato del dizionario per la pagina «Componenti».
- `apps/client/src/editors/text/profiles/markdown/proof.ts`: l'adattatore
  Markdown.
- `apps/client/src/editors/documenti/proof/`: la parte dei documenti di Word.

Il disegno del confine è in
[Il salvataggio dei documenti e il correttore](../architecture/rich-surface-and-proofing.md#correttore-condiviso).
