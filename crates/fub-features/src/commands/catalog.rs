//! Le stringhe dei comandi, in italiano e in inglese.

use super::*;

/// Le stringhe dei comandi: quindici titoli, quindici descrizioni,
/// ventisei etichette di parametro e le righe che un comando scrive quando ha
/// finito.
///
/// È il catalogo più grande del repo, ed è anche quello che si vede di più: la
/// palette è **la** superficie in cui un utente legge prosa scritta da un
/// componente, e finché queste righe erano `&str` dentro le spec, la palette
/// era italiana per chiunque — compreso chi aveva scelto `en` nelle
/// impostazioni e vedeva già il resto in inglese.
pub fn catalog() -> Vec<StringCatalog> {
    let (it, en) = (
        super::notes::catalog_it(super::move_notes::catalog_it(catalog_it())),
        super::notes::catalog_en(super::move_notes::catalog_en(catalog_en())),
    );
    #[cfg(feature = "xlsx")]
    let (it, en) = (
        super::table_sheet::catalog_it(it),
        super::table_sheet::catalog_en(en),
    );
    crate::formats::speaking(vec![it, en])
}

fn catalog_it() -> StringCatalog {
    StringCatalog::new("it")
        .with("search.open.title", "Cerca nel vault")
        .with(
            "search.open.desc",
            "Esegue una ricerca full-text sul vault e mostra i risultati. \
             Non modifica niente.",
        )
        .with("search.open.query.title", "Cerca")
        .with(
            "search.open.query.desc",
            "Cosa cercare: le parole come le scriveresti nella barra di ricerca, \
             oppure una ricerca salvata. Le stesse parole compaiono nella barra.",
        )
        .with(
            "selection.wikilink.title",
            "Trasforma la selezione in un link a una nota",
        )
        .with(
            "selection.wikilink.desc",
            "Avvolge il testo selezionato nel pannello attivo fra doppie \
             quadre, creando un riferimento a una nota con quel nome. \
             Richiede una selezione e un buffer salvato.",
        )
        .with("vault.replace.title", "Sostituisci in tutte le note")
        .with(
            "vault.replace.desc",
            "Sostituisce ogni occorrenza di un testo con un altro, in tutte \
             le note del vault o solo in quelle indicate. Simulandolo si \
             ottiene l'elenco delle note impattate e le modifiche esatte, \
             senza scrivere niente.",
        )
        .with("vault.replace.find.title", "Cerca")
        .with(
            "vault.replace.find.desc",
            "Il testo da sostituire. Non può essere vuoto.",
        )
        .with("vault.replace.replace.title", "Sostituisci con")
        .with(
            "vault.replace.replace.desc",
            "Il testo nuovo. Vuoto cancella le occorrenze.",
        )
        .with("vault.replace.whole_word.title", "Solo parole intere")
        .with(
            "vault.replace.whole_word.desc",
            "Se vero, sostituisce solo le occorrenze che non sono parte di una \
             parola più lunga. Default: falso.",
        )
        .with("vault.replace.docs.title", "Solo in queste note")
        .with(
            "vault.replace.docs.desc",
            "Le note in cui sostituire. Se lo lasci vuoto: tutto il vault; un \
             elenco vuoto non tocca nessuna nota.",
        )
        .with("note.create.title", "Nuova nota")
        .with(
            "note.create.desc",
            "Crea una nota vuota e la apre. Senza un nome si chiama «Senza \
             titolo», e se quel nome è già preso «Senza titolo 1», «2», …",
        )
        .with(N_UNTITLED, "Senza titolo")
        .with("note.create.name.title", "Nome")
        .with(
            "note.create.name.desc",
            "Come si chiamerà la nota. Vuoto: «Senza titolo».",
        )
        .with("note.create.properties.title", "Proprietà")
        .with(
            "note.create.properties.desc",
            "Facoltative: le informazioni con cui nasce la nota, un nome e un \
             valore per volta (per esempio «stato» e «da fare»).",
        )
        .with("note.create.folder.title", "Cartella")
        .with(
            "note.create.folder.desc",
            "Dove nasce la nota. Vuoto: la cartella delle note nuove scelta \
             nelle impostazioni.",
        )
        .with("note.duplicate.title", "Duplica nota")
        .with(
            "note.duplicate.desc",
            "Crea una copia del file accanto all'originale, con un nome libero \
             («Nota copia»). I byte sono gli stessi: vale per ogni formato.",
        )
        .with("note.duplicate.doc.title", "Nota")
        .with("note.duplicate.doc.desc", "Il file da duplicare.")
        .with("note.duplicate.folder.title", "Cartella")
        .with(
            "note.duplicate.folder.desc",
            "La cartella in cui mettere la copia; lì tiene il nome dell'originale \
             se è libero. Vuota è la radice del vault.",
        )
        .with("note.rename.title", "Rinomina nota")
        .with(
            "note.rename.desc",
            "Rinomina o sposta una nota e riscrive i link che la nominavano, \
             così i riferimenti non si rompono. I link per alias \
             non vengono toccati.",
        )
        .with("note.rename.doc.title", "Nota")
        .with("note.rename.doc.desc", "La nota da rinominare.")
        .with("note.rename.to.title", "Nuovo nome")
        .with(
            "note.rename.to.desc",
            "Il nome nuovo, con l'estensione e, se vuoi, la cartella \
             (Archivio/Idea.md). Cambiare la cartella sposta la nota.",
        )
        .with("note.trash.title", "Sposta nel cestino")
        .with(
            "note.trash.desc",
            "Sposta una nota nel cestino del vault. La nota esce dagli indici \
             ma non è distrutta: si recupera con «Ripristina dal cestino».",
        )
        .with("note.trash.doc.title", "Nota")
        .with(
            "note.trash.doc.desc",
            "La nota da spostare nel cestino. Se la lasci vuota: quella aperta.",
        )
        .with("trash.restore.title", "Ripristina dal cestino")
        .with(
            "trash.restore.desc",
            "Riporta nel vault una voce del cestino. Se il path d'origine è di \
             nuovo occupato serve un nome nuovo: senza, il ripristino è \
             rifiutato invece di sovrascrivere.",
        )
        .with("trash.restore.entry.title", "Voce del cestino")
        .with(
            "trash.restore.entry.desc",
            "La voce del cestino da riportare nel vault.",
        )
        .with("trash.restore.to.title", "Ripristina come")
        .with(
            "trash.restore.to.desc",
            "Un altro nome o un'altra cartella. Se lo lasci vuoto: torna dov'era.",
        )
        .with("trash.empty.title", "Svuota il cestino")
        .with(
            "trash.empty.desc",
            "Cancella definitivamente tutte le voci del cestino. Da qui non si \
             torna indietro.",
        )
        .with("vault.archive.title", "Archivia le note")
        .with(
            "vault.archive.desc",
            "Sposta le note indicate in una cartella, una rinomina alla volta: \
             i link che le nominano vengono riscritti come per una rinomina \
             singola. Simulandolo si ottiene l'elenco di dove finirebbe ciascuna.",
        )
        .with("vault.archive.docs.title", "Note da archiviare")
        .with("vault.archive.docs.desc", "Le note da archiviare, una o più.")
        .with("vault.archive.folder.title", "Cartella")
        .with(
            "vault.archive.folder.desc",
            "La cartella in cui spostarle. Se la lasci vuota: «Archivio».",
        )
        .with("folder.rename.title", "Rinomina o sposta la cartella")
        .with(
            "folder.rename.desc",
            "Porta una cartella, con tutto ciò che contiene, a un path nuovo: \
             ogni nota passa dalla rinomina di sempre, quindi i link che la \
             nominano vengono riscritti.",
        )
        .with("folder.rename.folder.title", "Cartella")
        .with("folder.rename.folder.desc", "La cartella da rinominare o spostare.")
        .with("folder.rename.to.title", "Nuova posizione")
        .with(
            "folder.rename.to.desc",
            "Dove va la cartella, con tutte le cartelle che la contengono, per esempio «Archivio/Progetti».",
        )
        .with("folder.trash.title", "Sposta la cartella nel cestino")
        .with(
            "folder.trash.desc",
            "Manda nel cestino ogni nota e allegato della cartella, poi toglie \
             le cartelle rimaste vuote. Si annulla come un cestino qualunque.",
        )
        .with("folder.trash.folder.title", "Cartella")
        .with("folder.trash.folder.desc", "La cartella da spostare nel cestino.")
        .with("note.folder_page.title", "Usa come pagina della cartella")
        .with(
            "note.folder_page.desc",
            "Rinomina la nota in «_index», così cliccare la cartella la apre e \
             i link alla cartella la trovano. I link alla nota seguono. Non \
             sostituisce mai una pagina che c'è già.",
        )
        .with("note.folder_page.doc.title", "Nota")
        .with(
            "note.folder_page.doc.desc",
            "La nota da usare come pagina; in mancanza, quella aperta.",
        )
        .with("note.subpage.title", "Nuova sottopagina")
        .with(
            "note.subpage.desc",
            "Crea una nota dentro la cartella della pagina. Se la pagina non è \
             ancora quella di una cartella, prima la sposta in «Nome/_index»: i \
             link seguono. Non sostituisce mai una nota o una pagina che c'è già.",
        )
        .with("note.subpage.doc.title", "Pagina")
        .with(
            "note.subpage.doc.desc",
            "La pagina che riceve la sottopagina; in mancanza, quella aperta.",
        )
        .with("note.subpage.name.title", "Nome")
        .with("note.subpage.name.desc", "Il nome della sottopagina, senza cartella.")
        .with("note.task.toggle.title", "Spunta il task")
        .with(
            "note.task.toggle.desc",
            "Spunta o de-spunta la voce di task che si trova in una posizione \
             del documento: `[ ]` diventa `[x]` e ogni altro stato torna `[ ]`. \
             Senza argomenti agisce sul task sotto il cursore del pannello \
             attivo. Scrive un carattere solo.",
        )
        .with("note.task.toggle.doc.title", "Nota")
        .with(
            "note.task.toggle.doc.desc",
            "La nota su cui agire. Se la lasci vuota: quella del pannello attivo.",
        )
        .with("note.task.toggle.at.title", "Posizione")
        .with(
            "note.task.toggle.at.desc",
            "Il punto del documento: si spunta il compito che lo contiene, il più \
             interno se sono uno dentro l'altro. Se lo lasci vuoto: dove sta il \
             cursore nel pannello attivo.",
        )
        .with("note.task.toggle.revision.title", "Revisione")
        .with(
            "note.task.toggle.revision.desc",
            "La versione della nota che hai letto: se nel frattempo la nota è \
             cambiata non si scrive niente e Fub lo dice. Se la lasci vuota: la \
             nota com'è adesso.",
        )
        .with("settings.set.title", "Cambia un'impostazione")
        .with(
            "settings.set.desc",
            "Dà un valore nuovo a un'impostazione, per questo vault o per questo \
             computer, secondo l'impostazione. Alcune si cambiano solo dalla \
             pagina delle impostazioni.",
        )
        .with("settings.set.key.title", "Impostazione")
        .with(
            "settings.set.key.desc",
            "Il nome dell'impostazione, per esempio versioning.enabled.",
        )
        .with("settings.set.value.title", "Valore")
        .with(
            "settings.set.value.desc",
            "Il valore nuovo, nella forma che l'impostazione chiede: true o false \
             per un interruttore, un numero, un testo, o più valori separati da \
             virgole per un elenco.",
        )
        .with("settings.reset.title", "Azzera un'impostazione")
        .with(
            "settings.reset.desc",
            "Toglie il valore scelto per un'impostazione: torna a valere \
             quello del computer, se il vault ne aveva uno suo, oppure quello di \
             serie.",
        )
        .with("settings.reset.key.title", "Impostazione")
        .with("settings.reset.key.desc", "Il nome dell'impostazione da azzerare, per esempio versioning.enabled.")
        .with("settings.export.title", "Esporta le impostazioni")
        .with(
            "settings.export.desc",
            "Prepara una copia delle impostazioni che hai scelto, pronta da \
             salvare in un file. Quelle lasciate al valore predefinito restano \
             fuori: non sono una scelta.",
        )
        .with("settings.import.title", "Importa le impostazioni")
        .with(
            "settings.import.desc",
            "Applica le impostazioni di una copia esportata. Ciò che non si può \
             applicare (un'impostazione che non esiste più, un valore non \
             valido, una che si cambia solo a mano) viene elencato e resta \
             com'era: niente si applica a metà.",
        )
        .with("settings.import.json.title", "Configurazione")
        .with(
            "settings.import.json.desc",
            "Le impostazioni esportate da Fub, in JSON: ogni nome con il suo valore.",
        )
        .with(E_NO_ACTIVE_PANE, "Nessun pannello attivo.")
        .with(
            AND_NO_OPEN_NOTES,
            "Nessuna nota aperta nel pannello attivo.",
        )
        .with(AND_NOTHING_SELECTED, "Niente di selezionato.")
        .with(
            E_EMPTY_SELECTION,
            "La selezione è vuota: non c'è testo da trasformare.",
        )
        .with(
            E_DIRTY_SELECTION,
            "Il buffer ha modifiche non salvate: salva prima di trasformare la selezione.",
        )
        .with(
            E_SELECTION_OUTSIDE,
            "La selezione non sta dentro il documento.",
        )
        .with(
            AND_SELECTION_HAS_LINK,
            "La selezione contiene già un riferimento.",
        )
        .with(
            E_EMPTY_FIND,
            "`find` non può essere vuoto: sostituirebbe il nulla ovunque.",
        )
        .with(E_EMPTY_TO, "`to` non può essere vuoto.")
        .with(
            AND_NO_NOTES_GIVEN,
            "Nessuna nota indicata e nessuna nota aperta nel pannello attivo.",
        )
        .with(AND_NOT_IN_TRASH, "`{entry}` non è nel cestino.")
        .with(
            E_PAGE_AT_ROOT,
            "`{doc}` sta nella radice del vault, che non ha una pagina.",
        )
        .with(E_PAGE_ALREADY, "`{doc}` è già la pagina della sua cartella.")
        .with(
            E_SUBPAGE_NAME,
            "Il nome della sottopagina non può essere vuoto né contenere «/».",
        )
        .with(
            AND_TASK_NO_NOTES,
            "Nessuna nota: né in `doc`, né nel pannello attivo.",
        )
        .with(
            AND_TASK_NO_POSITION,
            "Nessuna posizione in `at`, e nessun pannello attivo da cui prenderla.",
        )
        .with(
            AND_TASK_WRONG_PANE,
            "`at` non c'è e il cursore non è in {doc}: dire su quale nota agire \
             senza dire dove non basta.",
        )
        .with(AND_TASK_NO_CARET, "Nessun cursore nel pannello attivo.")
        .with(super::tasks::AND_TASK_BAD_POSITION, "`at` non dice una posizione valida.")
        .with(
            AND_TASK_DIRTY_BUFFER,
            "Il buffer ha modifiche non salvate: salva prima di spuntare, o dì la \
             posizione in `at`.",
        )
        .with(
            AND_TASK_NOT_FOUND,
            "Nessuna voce di task alla posizione {at} di {doc}.",
        )
        .with(
            AND_TASK_CHANGED,
            "{doc} è cambiata mentre si spuntavano i task: riprova.",
        )
        .with(
            AND_NOT_A_TOGGLE,
            "`{value}` non è un interruttore (`true` o `false`).",
        )
        .with(AND_NOT_A_NUMBER, "`{value}` non è un numero.")
        .with(E_EMPTY_FOLDER, "Manca la cartella.")
        .with(
            E_FOLDER_INTO_ITSELF,
            "«{folder}» non si sposta in «{to}», che sta dentro di lei.",
        )
        .with(
            E_FOLDER_ROLLBACK,
            "«{folder}» si è fermata a metà ({reason}), e non tutto è tornato \
             indietro: {failed}",
        )
        .with(
            E_RELINK_CHANGED,
            "le proprietà di «{doc}» sono cambiate nel frattempo: il collegamento \
             resta col nome vecchio, riscrivilo dalla nota",
        )
        .with(
            E_RELINK_UNREACHABLE,
            "il nome nuovo di «{doc}» non si lascia scrivere in modo che porti a lei: \
             il collegamento nella proprietà resta col nome vecchio",
        )
        .with(
            E_RELINK_UNWRITABLE,
            "il nome nuovo di «{doc}» ha caratteri che in una proprietà cambierebbero \
             il collegamento: resta col nome vecchio",
        )
        .with(
            E_RELINK_FORM,
            "un collegamento nelle proprietà di «{doc}» è scritto in una forma che Fub \
             non riscrive: resta col nome vecchio, riscrivilo dalla nota",
        )
        .with(
            E_RELINK_INDEX,
            "l'indice ha dato una risposta inattesa ({kind}): i collegamenti nelle \
             proprietà non si sono riscritti. Riprova; se succede ancora, ricostruisci l'indice",
        )
        .with(
            E_UNDECLARED_KEY,
            "Nessuno ha dichiarato l'impostazione `{key}`.",
        )
        .with(
            E_NOT_PROGRAM_WRITABLE,
            "`{key}` non è scrivibile da un programma: la cambia l'utente.",
        )
        .with(E_NOT_JSON, "Non è un JSON valido: controlla alla riga {line}, colonna {column}.")
        .with(
            E_NOT_AN_OBJECT,
            "Atteso un oggetto `{{\"chiave\": valore}}`.",
        )
        .with(P_WIKILINK, "«{text}» diventa un riferimento in {doc}")
        .with(
            P_WIKILINK_MANY,
            "{count} selezioni diventano riferimenti in {doc}",
        )
        .with(P_REPLACE, "Sostituzioni: {occurrences} · Note: {notes}")
        .with(P_REPLACE_PARTIAL, "Sostituzioni: {occurrences} · Note: {notes} · Saltate: {failed}")
        .with(P_CREATE, "Crea «{doc}»")
        .with(P_RENAME, "«{doc}» diventa «{to}»")
        .with(
            P_SUBPAGE,
            "«{from}» → «{to}»: la nota diventa la pagina della sua cartella\nNuova nota: «{doc}»",
        )
        .with(P_TRASH, "«{doc}» va nel cestino")
        .with(P_RESTORE, "«{entry}» torna come «{doc}»")
        .with(P_EMPTY_TRASH, "Voci da cancellare per sempre: {count}")
        .with(P_ARCHIVE, "Note da archiviare in «{folder}»: {count}")
        .with(P_ARCHIVE_PARTIAL, "Note da archiviare in «{folder}»: {count} · Non si possono spostare: {failed}")
        .with(P_FOLDER_RENAME, "«{folder}» diventa «{to}» · Voci: {count}")
        .with(P_FOLDER_TRASH, "Nel cestino «{folder}» · Voci: {count}")
        .with(P_TASK_DONE, "Task spuntata in {doc}")
        .with(P_TASK_TODO, "Task da fare in {doc}")
        .with(P_SETTINGS_SET, "Cambia `{key}`")
        .with(P_SETTINGS_RESET, "Azzera `{key}`")
        .with(P_SETTINGS_IMPORT, "Impostazioni da applicare: {count}")
        .with(Y_SETTINGS_SET, "`{key}` passerebbe da {from} a {value}")
        .with(
            Y_SETTINGS_RESET,
            "`{key}` smetterebbe di valere {value} per decisione di qualcuno",
        )
        .with(D_WIKILINK, "Creato il riferimento a «{text}»")
        .with(D_WIKILINK_MANY, "Creati {count} riferimenti")
        .with(
            D_REPLACE,
            "Sostituzioni: {occurrences} · Note aggiornate: {notes}",
        )
        .with(
            D_REPLACE_PARTIAL,
            "Sostituzioni: {occurrences} · Note aggiornate: {notes} · Non \
             modificate: {failed}",
        )
        .with(D_CREATE, "Creata «{doc}»")
        .with(D_RENAME, "«{doc}» rinominata in «{to}»")
        .with(D_MOVE, "«{doc}» è diventata «{to}»")
        .with(
            D_RENAME_RELINK,
            "«{doc}» rinominata in «{to}» · Collegamenti nelle proprietà da guardare: {failed}",
        )
        .with(D_TRASH, "«{doc}» spostata nel cestino")
        .with(D_RESTORE, "Ripristinata «{doc}»")
        .with(
            D_EMPTY_TRASH,
            "Cestino svuotato · Voci cancellate per sempre: {count}",
        )
        .with(D_ARCHIVE, "Note archiviate in «{folder}»: {count}")
        .with(D_ARCHIVE_EARLIER, "Finita un'archiviazione rimasta a metà · In «{folder}»: {count} · Da guardare: {failed} · Le note scelte adesso non si sono mosse: archiviale di nuovo")
        .with(D_FOLDER_RENAME, "«{folder}» è diventata «{to}» · Voci: {count}")
        .with(
            D_FOLDER_RENAME_PARTIAL,
            "«{folder}» è diventata «{to}» · Voci: {count} · Da guardare: {failed}",
        )
        .with(D_FOLDER_TRASH, "«{folder}» è nel cestino · Voci: {count}")
        .with(
            D_FOLDER_TRASH_PARTIAL,
            "«{folder}» è nel cestino · Voci: {count} · Da guardare: {failed}",
        )
        .with(
            D_ARCHIVE_PARTIAL,
            "Note archiviate in «{folder}»: {count} · Non spostate: {failed}",
        )
        .with(
            D_ARCHIVE_RELINK,
            "Note archiviate in «{folder}»: {count} · Collegamenti nelle proprietà da guardare: {links}",
        )
        .with(
            D_ARCHIVE_PARTIAL_RELINK,
            "Note archiviate in «{folder}»: {count} · Non spostate: {failed} · Collegamenti nelle proprietà da guardare: {links}",
        )
        .with(D_SETTINGS_SET, "`{key}` adesso vale {value}")
        .with(D_SETTINGS_RESET, "`{key}` è tornata al valore di prima")
        .with(D_SETTINGS_EXPORT, "Impostazioni da salvare: {count}")
        .with(D_SETTINGS_IMPORT, "Impostazioni applicate: {count}")
        .with(
            D_SETTINGS_IMPORT_PARTIAL,
            "Impostazioni applicate: {count} · Saltate: {skipped} ({reasons})",
        )
        // --- l'annullamento (§13.3) ---------------------------------------
        //
        // Le etichette `undo.*` dicono **cosa si disferebbe**, non cosa è
        // successo: sono la frase che si legge in un menu, mesi dopo, e per
        // questo cominciano dal verbo di ciò che tornerebbe indietro.
        .with("vault.undo.title", "Annulla l'ultima operazione")
        .with(
            "vault.undo.desc",
            "Disfa l'ultima operazione annullabile fatta in questo vault: una \
             rinomina, una nota cestinata, una sostituzione. Non è l'annulla \
             dell'editor, che riguarda il testo che stai scrivendo e risponde a \
             Ctrl-Z.",
        )
        .with(P_UNDO, "Disferebbe l'ultima operazione annullabile")
        .with(D_UNDONE, "Annullato: {what}")
        .with(
            D_UNDONE_OF_PARTIAL,
            "Annullato: {what} — ma quell'operazione era già riuscita a metà \
             ({done} su {attempted}), quindi torna indietro solo quella parte.",
        )
        .with(
            D_UNDONE_PARTIAL,
            "Annullato a metà: {what} · Passi tornati indietro: {done} su \
             {attempted} · Fermato da: {failed}",
        )
        .with(D_NOTHING_TO_UNDO, "Niente da annullare")
        // Il rifiuto lo scrive il kernel (`fub_kernel::UNDO_STALE_ONE`/`_MANY`)
        // quando un file è cambiato dopo l'operazione: niente è stato toccato.
        .with(
            "vault.undo.stale_one",
            "Annullamento non fatto: «{doc}» è cambiato dopo l'operazione, e \
             tornare indietro cancellerebbe quelle modifiche.",
        )
        .with(
            "vault.undo.stale_many",
            "Annullamento non fatto: questi file sono cambiati dopo \
             l'operazione, e tornare indietro cancellerebbe quelle modifiche: \
             {docs}.",
        )
        .with(U_WIKILINK, "il riferimento a «{text}»")
        .with(U_WIKILINK_MANY, "i {count} riferimenti")
        .with(
            U_REPLACE,
            "le sostituzioni · Occorrenze: {occurrences} · Note: {notes}",
        )
        .with(U_CREATE, "la creazione di «{doc}»")
        .with(U_RENAME, "la rinomina di «{doc}» in «{to}»")
        .with(U_MOVE, "lo spostamento di «{doc}» in «{to}»")
        .with(U_TRASH, "«{doc}» nel cestino")
        .with(U_RESTORE, "il ripristino di «{doc}»")
        .with(U_ARCHIVE, "l'archiviazione in «{folder}» · Note: {count}")
        .with(U_FOLDER_RENAME, "lo spostamento di «{folder}» in «{to}»")
        .with(U_FOLDER_TRASH, "il cestino di «{folder}» · Voci: {count}")
        .with(U_TASK, "la task spuntata in {doc}")
        // --- note.block.move («Sposta in…», E13) ---------------------------
        .with("note.block.move.title", "Sposta in…")
        .with(
            "note.block.move.desc",
            "Sposta il blocco in fondo a un'altra nota, o in fondo a una sua \
             sezione. Al suo posto resta un link, una trasclusione o niente. \
             Le due note si scrivono insieme, e un annullamento le rimette \
             tutte e due; i link al blocco seguono la nota nuova.",
        )
        .with("note.block.move.to.title", "Nota")
        .with("note.block.move.to.desc", "La nota in cui va il blocco.")
        .with("note.block.move.heading.title", "Sotto il titolo")
        .with(
            "note.block.move.heading.desc",
            "Lo slug di un titolo della nota d'arrivo: il blocco va in fondo \
             alla sua sezione. Vuoto: in fondo alla nota.",
        )
        .with("note.block.move.leave.title", "Al suo posto")
        .with(
            "note.block.move.leave.desc",
            "Che cosa resta dove stava il blocco.",
        )
        .with("note.block.move.leave.link", "Un link")
        .with("note.block.move.leave.none", "Niente")
        .with("note.block.move.leave.embed", "Una trasclusione")
        .with("note.block.move.doc.title", "Nota di partenza")
        .with(
            "note.block.move.doc.desc",
            "Vuoto: la nota aperta.",
        )
        .with("note.block.move.at.title", "Byte del blocco")
        .with(
            "note.block.move.at.desc",
            "Inizio e fine del blocco in byte. Vuoto: il blocco del cursore.",
        )
        .with("note.block.move.text.title", "Testo del blocco")
        .with(
            "note.block.move.text.desc",
            "Il testo letto fra quei byte: se la nota è cambiata, non si \
             sposta niente.",
        )
        .with(
            move_block::E_BLOCK_NO_CARET,
            "Non c'è un cursore in questa nota: mettilo nel blocco da spostare.",
        )
        .with(
            move_block::E_BLOCK_DIRTY,
            "La nota ha modifiche non salvate: salvala, poi sposta il blocco.",
        )
        .with(
            move_block::E_BLOCK_NOT_FOUND,
            "Il cursore non sta in un blocco: mettilo nel blocco da spostare.",
        )
        .with(
            move_block::E_BLOCK_RANGE,
            "Quei byte non sono un blocco intero: il blocco va preso dall'inizio \
             della prima riga alla fine dell'ultima.",
        )
        .with(
            move_block::E_BLOCK_CHANGED,
            "«{doc}» è cambiata e il blocco non è più lì: non si è mosso niente. \
             Riprova.",
        )
        .with(
            move_block::E_BLOCK_HEADING,
            "In «{to}» non c'è più il titolo «{heading}»: scegli di nuovo dove \
             mettere il blocco.",
        )
        .with(
            move_block::E_BLOCK_INSIDE,
            "Il titolo scelto sta dentro ciò che sposti: scegline un altro.",
        )
        .with(
            move_block::E_BLOCK_THERE,
            "Il blocco è già lì: non c'è niente da spostare.",
        )
        .with(
            move_block::E_BLOCK_EMBED_MANY,
            "Una trasclusione porta un blocco solo: per più blocchi lascia un \
             link, o niente.",
        )
        .with(
            move_block::E_BLOCK_NO_TEXT,
            "Questa voce comincia con un codice, una tabella o una citazione: \
             scrivi prima una riga di testo, poi riprova.",
        )
        .with(
            move_block::E_BLOCK_LEAVE,
            "«{value}» non è una scelta: al posto del blocco resta «link», \
             «embed» o «none».",
        )
        .with(
            move_block::E_BLOCK_NO_ID,
            "Non si è trovato un id libero per il blocco: riprova.",
        )
        .with(move_block::P_BLOCK_MOVE, "Sposta il blocco in «{to}»")
        .with(move_block::U_BLOCK_MOVE, "lo spostamento del blocco in «{to}»")
        .with(
            "done.block_move.end.link",
            "Spostato in fondo a «{to}». Qui resta il link.",
        )
        .with(
            "done.block_move.end.embed",
            "Spostato in fondo a «{to}». Qui resta la trasclusione.",
        )
        .with("done.block_move.end.none", "Spostato in fondo a «{to}».")
        .with(
            "done.block_move.under.link",
            "Spostato in «{to}», in fondo a «{heading}». Qui resta il link.",
        )
        .with(
            "done.block_move.under.embed",
            "Spostato in «{to}», in fondo a «{heading}». Qui resta la \
             trasclusione.",
        )
        .with(
            "done.block_move.under.none",
            "Spostato in «{to}», in fondo a «{heading}».",
        )
        .with("done.block_move.here.end", "Spostato in fondo alla nota.")
        .with(
            "done.block_move.here.under",
            "Spostato in fondo a «{heading}».",
        )
        // --- note.block.sync (il blocco sincronizzato, E14) ---------------
        .with("note.block.sync.title", "Sincronizza in un'altra nota")
        .with(
            "note.block.sync.desc",
            "Mette lo stesso blocco in fondo a un'altra nota, come \
             trasclusione: da lì si scrive da tutte e due le parti. Il blocco \
             riceve un id se non ce l'ha. Le due note si scrivono insieme, e \
             un annullamento le rimette tutte e due.",
        )
        .with("note.block.sync.to.title", "Nota")
        .with(
            "note.block.sync.to.desc",
            "La nota che riceve il blocco. Vuoto: il blocco riceve soltanto \
             l'id.",
        )
        .with("note.block.sync.doc.title", "Nota del blocco")
        .with("note.block.sync.doc.desc", "Vuoto: la nota aperta.")
        .with("note.block.sync.at.title", "Byte del blocco")
        .with(
            "note.block.sync.at.desc",
            "Inizio e fine del blocco in byte. Vuoto: il blocco del cursore.",
        )
        .with("note.block.sync.text.title", "Testo del blocco")
        .with(
            "note.block.sync.text.desc",
            "Il testo letto fra quei byte: se la nota è cambiata, non si \
             scrive niente.",
        )
        .with("note.block.sync.id.title", "Id del blocco")
        .with(
            "note.block.sync.id.desc",
            "L'id da dare al blocco se non ne ha uno. Vuoto: lo sceglie Fub.",
        )
        .with(
            sync_block::E_SYNC_NO_CARET,
            "Non c'è un cursore in questa nota: mettilo nel blocco da \
             sincronizzare.",
        )
        .with(
            sync_block::E_SYNC_DIRTY,
            "La nota ha modifiche non salvate: salvala, poi sincronizza il \
             blocco.",
        )
        .with(
            sync_block::E_SYNC_NOT_FOUND,
            "Il cursore non sta in un blocco: mettilo nel blocco da \
             sincronizzare.",
        )
        .with(
            sync_block::E_SYNC_CHANGED,
            "«{doc}» è cambiata e il blocco non è più lì: non si è scritto \
             niente. Riprova.",
        )
        .with(
            sync_block::E_SYNC_SAME,
            "Il blocco è già in questa nota: scegline un'altra.",
        )
        .with(
            sync_block::E_SYNC_MANY,
            "Si sincronizza un blocco alla volta: scegline uno solo.",
        )
        .with(
            sync_block::E_SYNC_ID,
            "«{id}» non è un id di blocco: usa lettere, cifre e trattini.",
        )
        .with(
            sync_block::E_SYNC_ID_TAKEN,
            "In «{doc}» un altro blocco ha già l'id ^{id}: non si è scritto \
             niente. Riprova.",
        )
        .with(
            sync_block::E_SYNC_OTHER_ID,
            "In «{doc}» il blocco ha già l'id ^{id}, ed è cambiato: non si è \
             scritto niente. Riprova.",
        )
        .with(sync_block::P_BLOCK_SYNC, "Sincronizza il blocco in «{to}»")
        .with(sync_block::U_BLOCK_SYNC, "il blocco sincronizzato in «{to}»")
        .with(sync_block::U_BLOCK_ID, "l'id dato al blocco in «{doc}»")
        .with(
            sync_block::D_BLOCK_SYNC,
            "Sincronizzato in fondo a «{to}»: si scrive da tutte e due le parti.",
        )
        .with(sync_block::D_BLOCK_ID, "Il blocco ha l'id ^{id}.")
}

fn catalog_en() -> StringCatalog {
    StringCatalog::new("en")
        .with("search.open.title", "Search the vault")
        .with(
            "search.open.desc",
            "Runs a full-text search over the vault and shows the results. \
             Changes nothing.",
        )
        .with("search.open.query.title", "Search")
        .with(
            "search.open.query.desc",
            "What to look for: the words as you would type them in the search \
             bar, or a saved search. The same words show up in the bar.",
        )
        .with(
            "selection.wikilink.title",
            "Turn the selection into a link to a note",
        )
        .with(
            "selection.wikilink.desc",
            "Wraps the text selected in the active pane in double brackets, \
             creating a reference to a note with that name. Needs a selection \
             and a saved buffer.",
        )
        .with("vault.replace.title", "Replace across all notes")
        .with(
            "vault.replace.desc",
            "Replaces every occurrence of a text with another one, in all the \
             notes of the vault or only in the ones given. Simulating it gives \
             the list of affected notes and the exact changes, writing nothing.",
        )
        .with("vault.replace.find.title", "Find")
        .with(
            "vault.replace.find.desc",
            "The text to replace. Cannot be empty.",
        )
        .with("vault.replace.replace.title", "Replace with")
        .with(
            "vault.replace.replace.desc",
            "The new text. Empty deletes the occurrences.",
        )
        .with("vault.replace.whole_word.title", "Whole words only")
        .with(
            "vault.replace.whole_word.desc",
            "If true, replaces only the occurrences that are not part of a \
             longer word. Default: false.",
        )
        .with("vault.replace.docs.title", "Only in these notes")
        .with(
            "vault.replace.docs.desc",
            "The notes to replace in. If you leave it empty: the whole vault; an \
             empty list touches no note.",
        )
        .with("note.create.title", "New note")
        .with(
            "note.create.desc",
            "Creates an empty note and opens it. With no name it is called \
             «Untitled», and if that name is taken «Untitled 1», «2», …",
        )
        .with(N_UNTITLED, "Untitled")
        .with("note.create.name.title", "Name")
        .with(
            "note.create.name.desc",
            "What the note will be called. Empty: «Untitled».",
        )
        .with("note.create.properties.title", "Properties")
        .with(
            "note.create.properties.desc",
            "Optional: the details the note starts with, one name and one \
             value at a time (for example «status» and «to do»).",
        )
        .with("note.create.folder.title", "Folder")
        .with(
            "note.create.folder.desc",
            "Where the note is created. Empty: the folder for new notes chosen \
             in the settings.",
        )
        .with("note.duplicate.title", "Duplicate note")
        .with(
            "note.duplicate.desc",
            "Creates a copy of the file next to the original, under a free name \
             (\"Note copy\"). The bytes are identical: it works for every format.",
        )
        .with("note.duplicate.doc.title", "Note")
        .with("note.duplicate.doc.desc", "The file to duplicate.")
        .with("note.duplicate.folder.title", "Folder")
        .with(
            "note.duplicate.folder.desc",
            "The folder that receives the copy; there it keeps the original name \
             when free. Empty is the vault root.",
        )
        .with("note.rename.title", "Rename note")
        .with(
            "note.rename.desc",
            "Renames or moves a note and rewrites the links that named it, \
             so the references do not break. Links by alias are left \
             alone.",
        )
        .with("note.rename.doc.title", "Note")
        .with("note.rename.doc.desc", "The note to rename.")
        .with("note.rename.to.title", "New path")
        .with(
            "note.rename.to.desc",
            "The new name, with the extension and, if you like, the folder \
             (Archive/Idea.md). Changing the folder moves the note.",
        )
        .with("note.trash.title", "Move to trash")
        .with(
            "note.trash.desc",
            "Moves a note to the vault trash. The note leaves the indexes but \
             is not destroyed: you get it back with «Restore from trash».",
        )
        .with("note.trash.doc.title", "Note")
        .with(
            "note.trash.doc.desc",
            "The note to move to the trash. If you leave it empty: the open one.",
        )
        .with("trash.restore.title", "Restore from trash")
        .with(
            "trash.restore.desc",
            "Brings a trash entry back into the vault. If the original path is \
             taken again a new name is needed: without one, the restore is \
             refused instead of overwriting.",
        )
        .with("trash.restore.entry.title", "Trash entry")
        .with(
            "trash.restore.entry.desc",
            "The trash entry to bring back into the vault.",
        )
        .with("trash.restore.to.title", "Restore as")
        .with(
            "trash.restore.to.desc",
            "Another name or folder. If you leave it empty: back where it was.",
        )
        .with("trash.empty.title", "Empty the trash")
        .with(
            "trash.empty.desc",
            "Deletes every trash entry for good. There is no way back from here.",
        )
        .with("vault.archive.title", "Archive the notes")
        .with(
            "vault.archive.desc",
            "Moves the given notes into a folder, one rename at a time: the \
             links that name them are rewritten as for a single rename. \
             Simulating it gives the list of where each one would end up.",
        )
        .with("vault.archive.docs.title", "Notes to archive")
        .with("vault.archive.docs.desc", "The notes to archive, one or more.")
        .with("vault.archive.folder.title", "Folder")
        .with(
            "vault.archive.folder.desc",
            "The folder to move them to. If you leave it empty: «Archive».",
        )
        .with("folder.rename.title", "Rename or move folder")
        .with(
            "folder.rename.desc",
            "Moves a folder, with everything in it, to a new path: every note \
             goes through the usual rename, so the links that name it are \
             rewritten.",
        )
        .with("folder.rename.folder.title", "Folder")
        .with("folder.rename.folder.desc", "The folder to rename or move.")
        .with("folder.rename.to.title", "New path")
        .with(
            "folder.rename.to.desc",
            "Where the folder goes, with every folder around it, for example “Archive/Projects”.",
        )
        .with("folder.trash.title", "Move folder to trash")
        .with(
            "folder.trash.desc",
            "Sends every note and attachment in the folder to the trash, then \
             removes the folders left empty. Undone like any other trash.",
        )
        .with("folder.trash.folder.title", "Folder")
        .with("folder.trash.folder.desc", "The folder to move to the trash.")
        .with("note.folder_page.title", "Use as folder page")
        .with(
            "note.folder_page.desc",
            "Renames the note to «_index», so clicking the folder opens it and \
             links to the folder find it. Links to the note follow. It never \
             replaces a page that is already there.",
        )
        .with("note.folder_page.doc.title", "Note")
        .with(
            "note.folder_page.doc.desc",
            "The note to use as the page; otherwise, the open one.",
        )
        .with("note.subpage.title", "New subpage")
        .with(
            "note.subpage.desc",
            "Creates a note inside the page's folder. If the page is not a \
             folder's page yet, it first moves to «Name/_index»: links follow. \
             It never replaces a note or a page that is already there.",
        )
        .with("note.subpage.doc.title", "Page")
        .with(
            "note.subpage.doc.desc",
            "The page that gets the subpage; if missing, the open one.",
        )
        .with("note.subpage.name.title", "Name")
        .with("note.subpage.name.desc", "The subpage's name, without a folder.")
        .with("note.task.toggle.title", "Toggle the task")
        .with(
            "note.task.toggle.desc",
            "Ticks or unticks the task item found at a position in the \
             document: `[ ]` becomes `[x]` and every other state goes back to \
             `[ ]`. With no arguments it works on the task under the cursor of \
             the active pane. It writes a single character.",
        )
        .with("note.task.toggle.doc.title", "Note")
        .with(
            "note.task.toggle.doc.desc",
            "The note to work on. If you leave it empty: the one in the active pane.",
        )
        .with("note.task.toggle.at.title", "Position")
        .with(
            "note.task.toggle.at.desc",
            "The spot in the document: the task containing it is ticked, the \
             innermost one if they sit inside each other. If you leave it empty: \
             where the cursor is in the active pane.",
        )
        .with("note.task.toggle.revision.title", "Revision")
        .with(
            "note.task.toggle.revision.desc",
            "The version of the note you read: if the note changed in the \
             meantime nothing is written and Fub tells you. If you leave it \
             empty: the note as it is now.",
        )
        .with("settings.set.title", "Change a setting")
        .with(
            "settings.set.desc",
            "Gives a setting a new value, for this vault or for this computer, \
             depending on the setting. Some can only be changed from the \
             settings page.",
        )
        .with("settings.set.key.title", "Setting")
        .with(
            "settings.set.key.desc",
            "The name of the setting, for example versioning.enabled.",
        )
        .with("settings.set.value.title", "Value")
        .with(
            "settings.set.value.desc",
            "The new value, in the form the setting asks for: true or false for \
             a toggle, a number, a text, or several values separated by commas \
             for a list.",
        )
        .with("settings.reset.title", "Reset a setting")
        .with(
            "settings.reset.desc",
            "Removes the value chosen for a setting: the computer's \
             applies again, if the vault had its own, or else the built-in one.",
        )
        .with("settings.reset.key.title", "Setting")
        .with("settings.reset.key.desc", "The name of the setting to reset, for example versioning.enabled.")
        .with("settings.export.title", "Export the settings")
        .with(
            "settings.export.desc",
            "Prepares a copy of the settings you have chosen, ready to save in \
             a file. Those left at their default stay out: they are not a \
             choice.",
        )
        .with("settings.import.title", "Import the settings")
        .with(
            "settings.import.desc",
            "Applies the settings of an exported copy. What cannot be applied \
             (a setting that no longer exists, an invalid value, one that only \
             changes by hand) is listed and stays as it was: nothing is \
             half-applied.",
        )
        .with("settings.import.json.title", "Configuration")
        .with(
            "settings.import.json.desc",
            "The settings exported by Fub, as JSON: each name with its value.",
        )
        .with(E_NO_ACTIVE_PANE, "No active pane.")
        .with(AND_NO_OPEN_NOTES, "No note open in the active pane.")
        .with(AND_NOTHING_SELECTED, "Nothing selected.")
        .with(
            E_EMPTY_SELECTION,
            "The selection is empty: there is no text to transform.",
        )
        .with(
            E_DIRTY_SELECTION,
            "The buffer has unsaved changes: save before transforming the selection.",
        )
        .with(
            E_SELECTION_OUTSIDE,
            "The selection is not inside the document.",
        )
        .with(
            AND_SELECTION_HAS_LINK,
            "The selection already contains a reference.",
        )
        .with(
            E_EMPTY_FIND,
            "`find` cannot be empty: it would replace nothing everywhere.",
        )
        .with(E_EMPTY_TO, "`to` cannot be empty.")
        .with(
            AND_NO_NOTES_GIVEN,
            "No note given and no note open in the active pane.",
        )
        .with(AND_NOT_IN_TRASH, "`{entry}` is not in the trash.")
        .with(
            E_PAGE_AT_ROOT,
            "`{doc}` is at the vault root, which has no page.",
        )
        .with(E_PAGE_ALREADY, "`{doc}` is already its folder's page.")
        .with(
            E_SUBPAGE_NAME,
            "The subpage's name can't be empty or contain «/».",
        )
        .with(
            AND_TASK_NO_NOTES,
            "No note: neither in `doc`, nor in the active pane.",
        )
        .with(
            AND_TASK_NO_POSITION,
            "No position in `at`, and no active pane to take it from.",
        )
        .with(
            AND_TASK_WRONG_PANE,
            "`at` is missing and the cursor is not in {doc}: saying which note to \
             act on without saying where is not enough.",
        )
        .with(AND_TASK_NO_CARET, "No cursor in the active pane.")
        .with(super::tasks::AND_TASK_BAD_POSITION, "`at` does not say a valid position.")
        .with(
            AND_TASK_DIRTY_BUFFER,
            "The buffer has unsaved changes: save before ticking, or say the \
             position in `at`.",
        )
        .with(
            AND_TASK_NOT_FOUND,
            "No task item at position {at} of {doc}.",
        )
        .with(
            AND_TASK_CHANGED,
            "{doc} changed while ticking the tasks: try again.",
        )
        .with(
            AND_NOT_A_TOGGLE,
            "`{value}` is not a toggle (`true` or `false`).",
        )
        .with(AND_NOT_A_NUMBER, "`{value}` is not a number.")
        .with(E_EMPTY_FOLDER, "The folder is missing.")
        .with(
            E_FOLDER_INTO_ITSELF,
            "“{folder}” cannot move into “{to}”, which is inside it.",
        )
        .with(
            E_FOLDER_ROLLBACK,
            "“{folder}” stopped halfway ({reason}), and not everything came \
             back: {failed}",
        )
        .with(
            E_RELINK_CHANGED,
            "the properties of “{doc}” changed in the meantime: the link keeps the \
             old name, rewrite it from the note",
        )
        .with(
            E_RELINK_UNREACHABLE,
            "the new name of “{doc}” cannot be written so that it leads there: the \
             link in the property keeps the old name",
        )
        .with(
            E_RELINK_UNWRITABLE,
            "the new name of “{doc}” has characters that would change the link in a \
             property: it keeps the old name",
        )
        .with(
            E_RELINK_FORM,
            "a link in the properties of “{doc}” is written in a form Fub does not \
             rewrite: it keeps the old name, rewrite it from the note",
        )
        .with(
            E_RELINK_INDEX,
            "the index gave an unexpected answer ({kind}): the links in properties \
             were not rewritten. Try again; if it happens again, rebuild the index",
        )
        .with(E_UNDECLARED_KEY, "Nobody has declared the setting `{key}`.")
        .with(
            E_NOT_PROGRAM_WRITABLE,
            "`{key}` is not writable by a program: the user changes it.",
        )
        .with(E_NOT_JSON, "Not valid JSON: check line {line}, column {column}.")
        .with(E_NOT_AN_OBJECT, "Expected an object `{{\"key\": value}}`.")
        .with(P_WIKILINK, "«{text}» becomes a reference in {doc}")
        .with(
            P_WIKILINK_MANY,
            "{count} selections become references in {doc}",
        )
        .with(P_REPLACE, "Replacements: {occurrences} · Notes: {notes}")
        .with(P_REPLACE_PARTIAL, "Replacements: {occurrences} · Notes: {notes} · Skipped: {failed}")
        .with(P_CREATE, "Create «{doc}»")
        .with(P_RENAME, "«{doc}» becomes «{to}»")
        .with(
            P_SUBPAGE,
            "«{from}» → «{to}»: the note becomes its folder's page\nNew note: «{doc}»",
        )
        .with(P_TRASH, "«{doc}» goes to the trash")
        .with(P_RESTORE, "«{entry}» comes back as «{doc}»")
        .with(P_EMPTY_TRASH, "Entries to delete for good: {count}")
        .with(P_ARCHIVE, "Notes to archive in «{folder}»: {count}")
        .with(P_ARCHIVE_PARTIAL, "Notes to archive in «{folder}»: {count} · Cannot be moved: {failed}")
        .with(P_FOLDER_RENAME, "“{folder}” becomes “{to}” · Entries: {count}")
        .with(P_FOLDER_TRASH, "To the trash: “{folder}” · Entries: {count}")
        .with(P_TASK_DONE, "Task ticked in {doc}")
        .with(P_TASK_TODO, "Task to do in {doc}")
        .with(P_SETTINGS_SET, "Change `{key}`")
        .with(P_SETTINGS_RESET, "Reset `{key}`")
        .with(P_SETTINGS_IMPORT, "Settings to apply: {count}")
        .with(Y_SETTINGS_SET, "`{key}` would go from {from} to {value}")
        .with(
            Y_SETTINGS_RESET,
            "`{key}` would stop being {value} by someone's decision",
        )
        .with(D_WIKILINK, "Created the reference to «{text}»")
        .with(D_WIKILINK_MANY, "Created {count} references")
        .with(
            D_REPLACE,
            "Replacements: {occurrences} · Notes updated: {notes}",
        )
        .with(
            D_REPLACE_PARTIAL,
            "Replacements: {occurrences} · Notes updated: {notes} · Not changed: {failed}",
        )
        .with(D_CREATE, "Created «{doc}»")
        .with(D_RENAME, "«{doc}» renamed to «{to}»")
        .with(D_MOVE, "“{doc}” is now “{to}”")
        .with(
            D_RENAME_RELINK,
            "«{doc}» renamed to «{to}» · Links in properties to check: {failed}",
        )
        .with(D_TRASH, "«{doc}» moved to the trash")
        .with(D_RESTORE, "Restored «{doc}»")
        .with(
            D_EMPTY_TRASH,
            "Trash emptied · Entries deleted for good: {count}",
        )
        .with(D_ARCHIVE, "Notes archived in «{folder}»: {count}")
        .with(D_ARCHIVE_EARLIER, "Finished an archiving left halfway · In «{folder}»: {count} · To check: {failed} · The notes you just chose did not move: archive them again")
        .with(D_FOLDER_RENAME, "“{folder}” is now “{to}” · Entries: {count}")
        .with(
            D_FOLDER_RENAME_PARTIAL,
            "“{folder}” is now “{to}” · Entries: {count} · To check: {failed}",
        )
        .with(D_FOLDER_TRASH, "“{folder}” is in the trash · Entries: {count}")
        .with(
            D_FOLDER_TRASH_PARTIAL,
            "“{folder}” is in the trash · Entries: {count} · To check: {failed}",
        )
        .with(
            D_ARCHIVE_PARTIAL,
            "Notes archived in «{folder}»: {count} · Not moved: {failed}",
        )
        .with(
            D_ARCHIVE_RELINK,
            "Notes archived in «{folder}»: {count} · Links in properties to check: {links}",
        )
        .with(
            D_ARCHIVE_PARTIAL_RELINK,
            "Notes archived in «{folder}»: {count} · Not moved: {failed} · Links in properties to check: {links}",
        )
        .with(D_SETTINGS_SET, "`{key}` is now {value}")
        .with(D_SETTINGS_RESET, "`{key}` is back to what it was before")
        .with(D_SETTINGS_EXPORT, "Settings to save: {count}")
        .with(D_SETTINGS_IMPORT, "Settings applied: {count}")
        .with(
            D_SETTINGS_IMPORT_PARTIAL,
            "Settings applied: {count} · Skipped: {skipped} ({reasons})",
        )
        .with("vault.undo.title", "Undo the last operation")
        .with(
            "vault.undo.desc",
            "Undoes the last undoable operation in this vault: a rename, a note \
             sent to the trash, a replacement. This is not the editor's undo, \
             which is about the text you are typing and answers to Ctrl-Z.",
        )
        .with(P_UNDO, "Would undo the last undoable operation")
        .with(D_UNDONE, "Undone: {what}")
        .with(
            D_UNDONE_OF_PARTIAL,
            "Undone: {what} — but that operation had only half succeeded \
             ({done} of {attempted}), so only that part comes back.",
        )
        .with(
            D_UNDONE_PARTIAL,
            "Half undone: {what} · Steps rolled back: {done} of {attempted} · \
             Stopped by: {failed}",
        )
        .with(D_NOTHING_TO_UNDO, "Nothing to undo")
        .with(
            "vault.undo.stale_one",
            "Nothing was undone: “{doc}” changed after the operation, and going \
             back would erase those changes.",
        )
        .with(
            "vault.undo.stale_many",
            "Nothing was undone: these files changed after the operation, and \
             going back would erase those changes: {docs}.",
        )
        .with(U_WIKILINK, "the reference to “{text}”")
        .with(U_WIKILINK_MANY, "the {count} references")
        .with(
            U_REPLACE,
            "the replacements · Occurrences: {occurrences} · Notes: {notes}",
        )
        .with(U_CREATE, "creating “{doc}”")
        .with(U_RENAME, "renaming “{doc}” to “{to}”")
        .with(U_MOVE, "moving “{doc}” to “{to}”")
        .with(U_TRASH, "sending “{doc}” to the trash")
        .with(U_RESTORE, "restoring “{doc}”")
        .with(U_ARCHIVE, "archiving into “{folder}” · Notes: {count}")
        .with(U_FOLDER_RENAME, "moving “{folder}” to “{to}”")
        .with(U_FOLDER_TRASH, "trashing “{folder}” · Entries: {count}")
        .with(U_TASK, "the task ticked in {doc}")
        // --- note.block.move ("Move to…", E13) ------------------------------
        .with("note.block.move.title", "Move to…")
        .with(
            "note.block.move.desc",
            "Moves the block to the end of another note, or to the end of one \
             of its sections. A link, an embed or nothing stays in its place. \
             Both notes are written together, and one undo puts both back; \
             links to the block follow it to the new note.",
        )
        .with("note.block.move.to.title", "Note")
        .with("note.block.move.to.desc", "The note the block goes to.")
        .with("note.block.move.heading.title", "Under the heading")
        .with(
            "note.block.move.heading.desc",
            "The slug of a heading in the target note: the block goes to the \
             end of its section. Empty: the end of the note.",
        )
        .with("note.block.move.leave.title", "In its place")
        .with(
            "note.block.move.leave.desc",
            "What stays where the block was.",
        )
        .with("note.block.move.leave.link", "A link")
        .with("note.block.move.leave.none", "Nothing")
        .with("note.block.move.leave.embed", "An embed")
        .with("note.block.move.doc.title", "From note")
        .with("note.block.move.doc.desc", "Empty: the open note.")
        .with("note.block.move.at.title", "Block bytes")
        .with(
            "note.block.move.at.desc",
            "Start and end of the block in bytes. Empty: the block at the \
             cursor.",
        )
        .with("note.block.move.text.title", "Block text")
        .with(
            "note.block.move.text.desc",
            "The text read between those bytes: if the note changed, nothing \
             moves.",
        )
        .with(
            move_block::E_BLOCK_NO_CARET,
            "There is no cursor in this note: put it in the block to move.",
        )
        .with(
            move_block::E_BLOCK_DIRTY,
            "The note has unsaved changes: save it, then move the block.",
        )
        .with(
            move_block::E_BLOCK_NOT_FOUND,
            "The cursor is not in a block: put it in the block to move.",
        )
        .with(
            move_block::E_BLOCK_RANGE,
            "Those bytes are not a whole block: take it from the start of its \
             first line to the end of its last.",
        )
        .with(
            move_block::E_BLOCK_CHANGED,
            "“{doc}” changed and the block is no longer there: nothing moved. \
             Try again.",
        )
        .with(
            move_block::E_BLOCK_HEADING,
            "“{to}” no longer has the heading “{heading}”: choose again where \
             the block goes.",
        )
        .with(
            move_block::E_BLOCK_INSIDE,
            "The chosen heading is inside what you are moving: choose another.",
        )
        .with(
            move_block::E_BLOCK_THERE,
            "The block is already there: nothing to move.",
        )
        .with(
            move_block::E_BLOCK_EMBED_MANY,
            "An embed carries one block: for several blocks leave a link, or \
             nothing.",
        )
        .with(
            move_block::E_BLOCK_NO_TEXT,
            "This item starts with code, a table or a quote: write a line of \
             text first, then try again.",
        )
        .with(
            move_block::E_BLOCK_LEAVE,
            "“{value}” is not a choice: the block leaves “link”, “embed” or \
             “none”.",
        )
        .with(
            move_block::E_BLOCK_NO_ID,
            "No free id was found for the block: try again.",
        )
        .with(move_block::P_BLOCK_MOVE, "Move the block to “{to}”")
        .with(move_block::U_BLOCK_MOVE, "moving the block to “{to}”")
        .with(
            "done.block_move.end.link",
            "Moved to the end of “{to}”. A link stays here.",
        )
        .with(
            "done.block_move.end.embed",
            "Moved to the end of “{to}”. An embed stays here.",
        )
        .with("done.block_move.end.none", "Moved to the end of “{to}”.")
        .with(
            "done.block_move.under.link",
            "Moved to “{to}”, at the end of “{heading}”. A link stays here.",
        )
        .with(
            "done.block_move.under.embed",
            "Moved to “{to}”, at the end of “{heading}”. An embed stays here.",
        )
        .with(
            "done.block_move.under.none",
            "Moved to “{to}”, at the end of “{heading}”.",
        )
        .with("done.block_move.here.end", "Moved to the end of the note.")
        .with("done.block_move.here.under", "Moved to the end of “{heading}”.")
        // --- note.block.sync (synced block, E14) ---------------------------
        .with("note.block.sync.title", "Sync to another note")
        .with(
            "note.block.sync.desc",
            "Puts the same block at the end of another note, as an embed: \
             from then on it is written from both sides. The block gets an \
             id if it has none. Both notes are written together, and one undo \
             puts both back.",
        )
        .with("note.block.sync.to.title", "Note")
        .with(
            "note.block.sync.to.desc",
            "The note that receives the block. Empty: the block only gets an \
             id.",
        )
        .with("note.block.sync.doc.title", "Note of the block")
        .with("note.block.sync.doc.desc", "Empty: the open note.")
        .with("note.block.sync.at.title", "Block bytes")
        .with(
            "note.block.sync.at.desc",
            "Start and end of the block in bytes. Empty: the block at the \
             cursor.",
        )
        .with("note.block.sync.text.title", "Block text")
        .with(
            "note.block.sync.text.desc",
            "The text read between those bytes: if the note changed, nothing \
             is written.",
        )
        .with("note.block.sync.id.title", "Block id")
        .with(
            "note.block.sync.id.desc",
            "The id to give the block if it has none. Empty: Fub picks one.",
        )
        .with(
            sync_block::E_SYNC_NO_CARET,
            "There is no cursor in this note: put it in the block to sync.",
        )
        .with(
            sync_block::E_SYNC_DIRTY,
            "The note has unsaved changes: save it, then sync the block.",
        )
        .with(
            sync_block::E_SYNC_NOT_FOUND,
            "The cursor is not in a block: put it in the block to sync.",
        )
        .with(
            sync_block::E_SYNC_CHANGED,
            "“{doc}” changed and the block is no longer there: nothing was \
             written. Try again.",
        )
        .with(
            sync_block::E_SYNC_SAME,
            "The block is already in this note: pick another one.",
        )
        .with(
            sync_block::E_SYNC_MANY,
            "Blocks are synced one at a time: pick just one.",
        )
        .with(
            sync_block::E_SYNC_ID,
            "“{id}” is not a block id: use letters, numbers and hyphens.",
        )
        .with(
            sync_block::E_SYNC_ID_TAKEN,
            "In “{doc}” another block already has the id ^{id}: nothing was \
             written. Try again.",
        )
        .with(
            sync_block::E_SYNC_OTHER_ID,
            "In “{doc}” the block already has the id ^{id}, and it changed: \
             nothing was written. Try again.",
        )
        .with(sync_block::P_BLOCK_SYNC, "Sync the block to “{to}”")
        .with(sync_block::U_BLOCK_SYNC, "the block synced to “{to}”")
        .with(sync_block::U_BLOCK_ID, "the id given to the block in “{doc}”")
        .with(
            sync_block::D_BLOCK_SYNC,
            "Synced at the end of “{to}”: it is written from both sides.",
        )
        .with(sync_block::D_BLOCK_ID, "The block has the id ^{id}.")
}
