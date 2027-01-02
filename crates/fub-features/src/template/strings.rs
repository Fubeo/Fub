//! Le stringhe dei template, in italiano e in inglese.

use super::*;

pub(super) fn catalog_it() -> StringCatalog {
    view::day::day_strings_it(StringCatalog::new("it"))
        .with(VIEW_TITLE, "Modelli")
        .with(EMPTY, "Nessun modello nella cartella «{folder}».")
        .with(CALENDAR_TITLE, "Calendario")
        .with(CALENDAR_PREV, "Mese prima")
        .with(CALENDAR_NEXT, "Mese dopo")
        .with(CALENDAR_TODAY, "Oggi")
        .with(CALENDAR_WEEK, "Sett.")
        .with(E_NO_TEMPLATE, "Nessun modello indicato: scegline uno.")
        .with(E_EMPTY_TEMPLATE, "Il modello «{doc}» non ha un nome da dare alla nota.")
        .with(
            E_MISSING_TEMPLATE,
            "Il modello «{template}» non c'è nel vault: controlla il nome o scegline uno fra quelli proposti.",
        )
        .with(E_NO_NOTES, "Nessuna nota nel vault.")
        .with(E_NO_DOC, "Nessuna nota: né in `doc`, né in quella aperta.")
        .with(E_DIRTY, "Il buffer ha modifiche non salvate: salva prima di inserire.")
        .with(E_EMPTY_SELECTION, "La selezione è vuota: non c'è niente da estrarre.")
        .with(E_BAD_DATE, "`{value}` non è una data YYYY-MM-DD.")
        .with(E_BAD_TIME, "`{value}` non è un orario HH:MM.")
        .with(E_BAD_FOLDER, "La cartella «{value}» risale o nomina lo spazio macchina.")
        .with(E_MERGE_SELF, "«{doc}» dentro sé stessa: indica due note diverse.")
        .with(E_NO_SOURCES, "Le note indicate non esistono o sono vuote.")
        .with(E_AT_NOT_OFFSET, "`at` è una posizione in byte: {value} non lo è.")
        .with(E_MULTI_SELECTION, "L'estrazione accetta una selezione sola: lascia un unico intervallo.")
        .with(E_STALE_SELECTION, "La selezione in {doc} è cambiata: ripubblica il contesto e riprova.")
        .with(E_ASSET_MOVE, "«{doc}» contiene un collegamento che vale solo dalla sua cartella: scegli la stessa cartella, o riscrivi il collegamento prima di spostare il testo.")
        .with(E_REFERENCED_SOURCE, "«{doc}» ha riferimenti entranti: conserva la sorgente (`trash: false`) o aggiorna i link prima dell'unione.")
        .with(E_RELINK_FORM, "Un collegamento nelle proprietà di «{doc}» è scritto in una forma che Fub non riscrive: riscrivilo dalla nota, o unisci conservando le sorgenti (`trash: false`).")
        .with(E_RELINK_UNREACHABLE, "Il nome di «{doc}» non si lascia scrivere in una proprietà in modo che porti a lei: rinominala, o unisci conservando le sorgenti (`trash: false`).")
        .with(E_RELINK_UNWRITABLE, "Il nome di «{doc}» ha caratteri che in una proprietà cambierebbero il collegamento: rinominala, o unisci conservando le sorgenti (`trash: false`).")
        .with(E_RELINK_INDEX, "L'indice ha dato una risposta inattesa ({kind}) sui collegamenti delle proprietà. Riprova; se succede ancora, ricostruisci l'indice.")
        .with(E_EXTRACT_CLEANUP, "Estrazione non riuscita ({reason}): «{doc}» è rimasta perché la compensazione non è riuscita ({cleanup}). Risolvila prima di riprovare.")
        .with(E_SOURCE_CHANGED, "«{doc}» è cambiata durante l'unione: riprova dalla versione corrente.")
        .with(E_SOURCE_COPIED, "«{doc}» è cambiata dopo la copia: la sorgente è stata conservata.")
        .with(E_BAD_FRONTMATTER, "Le proprietà del modello non si leggono: controllale intorno alla riga {line}.")
        .with(E_FRONTMATTER_TOO_NESTED, "Le proprietà del modello sono troppo annidate e non si leggono: togli un po' di parentesi quadre e graffe.")
        .with(E_BAD_FRONTMATTER_MAP, "Le proprietà del modello devono essere coppie chiave: valore.")
        .with(E_BAD_ZONE, "Fuso orario «{zone}» non riconosciuto: scegli un nome IANA valido.")
        .with(E_BAD_INSTANT, "L'istante dell'orologio non è rappresentabile nel fuso orario.")
        .with(P_FROM, "Nuova nota da «{template}»")
        .with(D_FROM, "Creata {doc} da «{template}»")
        .with(U_FROM, "Annulla: crea {doc} da un modello")
        .with(P_DAILY, "Nota del {date}")
        .with(D_DAILY, "Creata la nota del {date}")
        .with(D_DAILY_NO_TPL, "Creata la nota del {date}, vuota: il modello «{template}» non c'è")
        .with(U_DAILY, "Annulla: nota del {date}")
        .with(D_DAILY_OPEN, "Aperta la nota del {date}")
        .with(P_UNIQUE, "Crea «{doc}»")
        .with(D_UNIQUE, "Creata «{doc}»")
        .with(U_UNIQUE, "Annulla: crea «{doc}»")
        .with(D_RANDOM, "Aperta {doc}")
        .with(P_INSERT_DT, "Inserisci {value} in {doc}")
        .with(D_INSERT_DT, "Inserito {value} in {doc}")
        .with(U_INSERT_DT, "Annulla: inserito {value} in {doc}")
        .with(P_INSERT_TPL, "Inserisci «{template}» in {doc}")
        .with(D_INSERT_TPL, "Inserito «{template}» in {doc}")
        .with(D_INSERT_TPL_PARTIAL, "Inserito «{template}» in {doc} · Proprietà non fuse: {failed}")
        .with(U_INSERT_TPL, "Annulla: inserito «{template}» in {doc}")
        .with(P_EXTRACT, "«{doc}» nasce da una selezione di {from}")
        .with(D_EXTRACT, "Creata «{doc}» da una selezione di {from}")
        .with(U_EXTRACT, "Annulla: estratto «{doc}» in {from}")
        .with(P_MERGE, "Unisci {count} note in «{doc}»")
        .with(D_MERGE, "Unite {count} note in «{doc}»")
        .with(D_MERGE_PARTIAL, "Unite {count} note in «{doc}» · Non unite: {failed}")
        .with(D_MERGE_ALREADY, "Unite {count} note in «{doc}» · Proprietà rimaste com'erano, perché le note unite avevano altri valori: {keys}")
        .with(U_MERGE, "Annulla: unite {count} note in «{doc}»")
        .with("note.from_template.title", "Nuova nota da un modello")
        .with(
            "note.from_template.desc",
            "Crea una nota copiando un modello, con le variabili {{…}} sostituite.",
        )
        .with("note.from_template.template.title", "Modello")
        .with(
            "note.from_template.template.desc",
            "Sceglilo dall'elenco, o scrivi parte del nome per cercarlo; uno che sta altrove si scrive per intero.",
        )
        .with("note.from_template.name.title", "Nome")
        .with(
            "note.from_template.name.desc",
            "Nome della nota nuova. Vuoto: quello del modello.",
        )
        .with("note.from_template.folder.title", "Cartella")
        .with(
            "note.from_template.folder.desc",
            "Dove nasce la nota. Vuoto: quella scritta nel nome, se c'è, se no la radice del vault.",
        )
        .with(P_FROM_TYPE, "Nuova nota di tipo «{type}»")
        .with(D_FROM_TYPE, "Creata {doc} di tipo «{type}»")
        .with(U_FROM_TYPE, "Annulla: crea {doc} di tipo «{type}»")
        .with("note.from_type.title", "Nuova nota di un tipo")
        .with(
            "note.from_type.desc",
            "Crea una nota con le proprietà e il modello di un tipo di nota, nella sua cartella.",
        )
        .with("note.from_type.type.title", "Tipo")
        .with(
            "note.from_type.type.desc",
            "Il tipo: un link come [[Tipi/Libro]], un percorso o un nome.",
        )
        .with("note.from_type.name.title", "Nome")
        .with(
            "note.from_type.name.desc",
            "Nome della nota nuova. Assente: «Senza titolo».",
        )
        .with("note.from_type.folder.title", "Cartella")
        .with(
            "note.from_type.folder.desc",
            "Cartella della nota nuova. Assente: quella del tipo, o la radice.",
        )
        .with("note.from_type.expected_revision.title", "Revisione del tipo")
        .with(
            "note.from_type.expected_revision.desc",
            "La revisione del tipo letta: se il tipo è cambiato, la nota non si crea.",
        )
        .with("note.daily.title", "Nota di oggi")
        .with(
            "note.daily.desc",
            "Apre o crea la nota giornaliera di oggi, col fuso dell'utente.",
        )
        .with("note.daily.date.title", "Data")
        .with("note.daily.date.desc", "YYYY-MM-DD. Assente: oggi.")
        .with("note.daily.folder.title", "Cartella")
        .with(
            "note.daily.folder.desc",
            "Cartella delle giornaliere. Assente: quella decisa nelle impostazioni.",
        )
        .with("note.daily.template.title", "Modello")
        .with(
            "note.daily.template.desc",
            "Modello della giornaliera. Vuoto: quello deciso nelle impostazioni.",
        )
        .with("note.unique.title", "Nuova nota univoca")
        .with(
            "note.unique.desc",
            "Crea una nota senza sovrascrivere mai: se il nome è preso, aggiunge un numero.",
        )
        .with("note.unique.name.title", "Nome")
        .with("note.unique.name.desc", "Nome della nota, anche dentro una cartella (Progetti/Idea). Se lo lasci vuoto: «Senza titolo».")
        .with(N_UNTITLED, "Senza titolo")
        .with(N_RANDOM, "Nota")
        .with("note.unique.random.title", "Nome casuale")
        .with(
            "note.unique.random.desc",
            "Se attivo, la nota riceve un nome a caso invece del nome scritto. Di solito è spento.",
        )
        .with("note.unique.template.title", "Modello")
        .with(
            "note.unique.template.desc",
            "Modello da cui partire. Vuoto: nota vuota.",
        )
        .with("note.random.title", "Nota casuale")
        .with(
            "note.random.desc",
            "Apre una nota a caso fra quelle del vault. Non modifica niente.",
        )
        .with("note.insert_datetime.title", "Inserisci data/ora")
        .with(
            "note.insert_datetime.desc",
            "Inserisce la data o l'ora di adesso nel documento attivo, al cursore.",
        )
        .with("note.insert_datetime.doc.title", "Nota")
        .with(
            "note.insert_datetime.doc.desc",
            "La nota in cui inserire. Assente: quella aperta.",
        )
        .with("note.insert_datetime.at.title", "Posizione")
        .with(
            "note.insert_datetime.at.desc",
            "Posizione in byte. Assente: il cursore del pannello attivo.",
        )
        .with("note.insert_datetime.format.title", "Formato")
        .with(
            "note.insert_datetime.format.desc",
            "date, time o datetime. Assente: quello deciso nelle impostazioni.",
        )
        .with("note.insert_datetime.format.date", "Data")
        .with("note.insert_datetime.format.time", "Ora")
        .with("note.insert_datetime.format.datetime", "Data e ora")
        .with("note.insert_template.title", "Inserisci un modello al cursore")
        .with(
            "note.insert_template.desc",
            "Inserisce il testo di un modello al cursore e aggiunge alla nota le proprietà che non ha.",
        )
        .with("note.insert_template.template.title", "Modello")
        .with(
            "note.insert_template.template.desc",
            "Sceglilo dall'elenco, o scrivi parte del nome per cercarlo; uno che sta altrove si scrive per intero.",
        )
        .with("note.insert_template.doc.title", "Nota")
        .with(
            "note.insert_template.doc.desc",
            "La nota in cui inserire. Assente: quella aperta.",
        )
        .with("note.insert_template.at.title", "Posizione")
        .with(
            "note.insert_template.at.desc",
            "Posizione in byte. Assente: il cursore del pannello attivo.",
        )
        .with("note.insert_template.merge.title", "Fondi proprietà")
        .with(
            "note.insert_template.merge.desc",
            "Se vero, le proprietà del modello che la nota non ha vengono aggiunte. Default: vero.",
        )
        .with("note.extract.title", "Estrai selezione in nota")
        .with(
            "note.extract.desc",
            "Crea una nota dalla selezione e la sostituisce con un link o un embed. La sorgente non si tocca prima che la destinazione sia sicura.",
        )
        .with("note.extract.name.title", "Nome")
        .with(
            "note.extract.name.desc",
            "Nome della nota nuova. Assente: titolo o prima riga della selezione.",
        )
        .with("note.extract.template.title", "Modello")
        .with(
            "note.extract.template.desc",
            "Modello che avvolge la selezione nella nota nuova; se non ne ha il segnaposto, la selezione va in coda. Vuoto: la sola selezione.",
        )
        .with("note.extract.replace.title", "Sostituisci con")
        .with(
            "note.extract.replace.desc",
            "Link, nota incorporata o niente. Assente: link.",
        )
        .with("note.extract.replace.link", "Link")
        .with("note.extract.replace.embed", "Nota incorporata")
        .with("note.extract.replace.none", "Niente")
        .with("note.merge.title", "Unisci note")
        .with(
            "note.merge.desc",
            "Accoda o prepone note a una destinazione; le sorgenti vanno nel cestino solo a destinazione sicura.",
        )
        .with("note.merge.from.title", "Note da unire")
        .with("note.merge.from.desc", "Le note da unire nella destinazione, una o più.")
        .with("note.merge.into.title", "Destinazione")
        .with(
            "note.merge.into.desc",
            "La nota che riceve. Assente: quella aperta.",
        )
        .with("note.merge.mode.title", "Modo")
        .with("note.merge.mode.desc", "In coda o in testa alla destinazione. Assente: in coda.")
        .with("note.merge.mode.append", "In coda")
        .with("note.merge.mode.prepend", "In testa")
        .with("note.merge.separator.title", "Separatore")
        .with(
            "note.merge.separator.desc",
            "Testo fra i blocchi uniti. Assente: riga vuota.",
        )
        .with("note.merge.trash.title", "Cestina sorgenti")
        .with(
            "note.merge.trash.desc",
            "Se vero, le sorgenti unite vanno nel cestino. Default: vero.",
        )
        .with(S_GROUP, "Modelli e giornaliere")
        .with(S_DAILY_FOLDER, "Cartella delle giornaliere")
        .with(
            S_DAILY_FOLDER_DESC,
            "La cartella in cui nasce ogni giornaliera: il «Nome della giornaliera» si aggiunge dentro di lei. Viaggia col vault. Vuota: la cartella del diario che il vault ha già («Daily» o «Giornaliere»), altrimenti il nome nella lingua dell'interfaccia («Giornaliere» in italiano, «Daily» nelle altre).",
        )
        .with(S_FOLDER, "Cartella dei modelli")
        .with(
            S_FOLDER_DESC,
            "Dove stanno i modelli delle note, sottocartelle comprese: la palette li propone e la vista «Modelli» li elenca. Vuota: la cartella «Templates».",
        )
        .with(S_DAILY_TEMPLATE, "Modello della giornaliera")
        .with(
            S_DAILY_TEMPLATE_DESC,
            "Modello usato per la nota di oggi quando non esiste ancora. Vuoto: Daily nella cartella dei modelli.",
        )
        .with(S_DAILY_FORMAT, "Nome della giornaliera")
        .with(
            S_DAILY_FORMAT_DESC,
            "Il nome dentro la «Cartella delle giornaliere», che gli sta sempre davanti: per cambiare cartella si cambia la cartella, non il nome. Una / fa una sottocartella di quella: con la cartella «Giornaliere», YYYY/YYYY-MM-DD dà «Giornaliere/2026/2026-11-19». Si scrive con YYYY, YY, MMMM, MMM, MM, M, DD, D, dddd, ddd; il testo fra [ ] resta com'è.",
        )
        .with(
            E_BAD_DAILY_FORMAT,
            "Il nome della giornaliera «{value}» non è un percorso valido: controlla «Nome della giornaliera» nelle impostazioni.",
        )
        .with(
            E_BAD_NAME,
            "«{value}» non può essere il nome di una nota: ha caratteri non ammessi, un punto ai bordi o un nome riservato.",
        )
        .with(S_DATE_FORMAT, "Formato di data/ora")
        .with(
            S_DATE_FORMAT_DESC,
            "`date`, `time` o `datetime`: cosa inserisce «Inserisci data/ora» senza formato.",
        )
        .with(S_TIME_FORMAT, "Orologio a 12 o 24 ore")
        .with(
            S_TIME_FORMAT_DESC,
            "`h24` come ISO 8601, `h12` con AM/PM. Vale per l'ora inserita.",
        )
        .with(S_UNIQUE_PREFIX, "Prefisso delle note univoche")
        .with(
            S_UNIQUE_PREFIX_DESC,
            "Formato con `YYYY`, `MM`, `DD`, `HH`, `mm` messo davanti al nome di «Nuova nota univoca». Vuoto: nessun prefisso.",
        )
        .with(S_MARKS, "Valori che segnano un modello")
        .with(
            S_MARKS_DESC,
            "Separati da virgole. Una nota creata da un modello non copia questi valori delle proprietà (per esempio «categoria: modello»): la proprietà resta, vuota, e le altre arrivano intatte. Vuoto: si copia tutto.",
        )
}

pub(super) fn catalog_en() -> StringCatalog {
    view::day::day_strings_en(StringCatalog::new("en"))
        .with(VIEW_TITLE, "Templates")
        .with(EMPTY, "No templates in the {folder} folder.")
        .with(CALENDAR_TITLE, "Calendar")
        .with(CALENDAR_PREV, "Previous month")
        .with(CALENDAR_NEXT, "Next month")
        .with(CALENDAR_TODAY, "Today")
        .with(CALENDAR_WEEK, "Wk")
        .with(E_NO_TEMPLATE, "No template given.")
        .with(E_EMPTY_TEMPLATE, "Template «{doc}» has no usable name.")
        .with(
            E_MISSING_TEMPLATE,
            "The template «{template}» is not in the vault: check its name or pick one of those suggested.",
        )
        .with(E_NO_NOTES, "No notes in the vault.")
        .with(E_NO_DOC, "No note: neither in `doc`, nor in the open one.")
        .with(E_DIRTY, "The buffer has unsaved changes: save before inserting.")
        .with(E_EMPTY_SELECTION, "The selection is empty: there is nothing to extract.")
        .with(E_BAD_DATE, "`{value}` is not a YYYY-MM-DD date.")
        .with(E_BAD_TIME, "`{value}` is not a HH:MM time.")
        .with(E_BAD_FOLDER, "Folder «{value}» escapes or names machine space.")
        .with(E_MERGE_SELF, "«{doc}» into itself: name two different notes.")
        .with(E_NO_SOURCES, "The named notes do not exist or are empty.")
        .with(E_AT_NOT_OFFSET, "`at` is a byte position: {value} is not one.")
        .with(E_MULTI_SELECTION, "Extraction accepts one selection: keep a single range selected.")
        .with(E_STALE_SELECTION, "The selection in {doc} changed: publish the editor context again and retry.")
        .with(E_ASSET_MOVE, "“{doc}” has a link that works only from its own folder: choose the same folder, or rewrite the link before moving the text.")
        .with(E_REFERENCED_SOURCE, "«{doc}» has incoming references: keep the source (`trash: false`) or update its links before merging.")
        .with(E_RELINK_FORM, "A link in the properties of “{doc}” is written in a form Fub does not rewrite: rewrite it from the note, or merge keeping the sources (`trash: false`).")
        .with(E_RELINK_UNREACHABLE, "The name of “{doc}” cannot be written in a property so that it leads there: rename it, or merge keeping the sources (`trash: false`).")
        .with(E_RELINK_UNWRITABLE, "The name of “{doc}” has characters that would change the link in a property: rename it, or merge keeping the sources (`trash: false`).")
        .with(E_RELINK_INDEX, "The index gave an unexpected answer ({kind}) about the links in properties. Try again; if it happens again, rebuild the index.")
        .with(E_EXTRACT_CLEANUP, "Extraction failed ({reason}): «{doc}» was preserved because cleanup failed ({cleanup}). Resolve it before retrying.")
        .with(E_SOURCE_CHANGED, "«{doc}» changed during merge: retry from its current version.")
        .with(E_SOURCE_COPIED, "«{doc}» changed after copying: the source was kept.")
        .with(E_BAD_FRONTMATTER, "The properties of the template cannot be read: check them around line {line}.")
        .with(E_FRONTMATTER_TOO_NESTED, "The properties of the template are nested too deeply to be read: remove some square and curly brackets.")
        .with(E_BAD_FRONTMATTER_MAP, "Template frontmatter must be a mapping.")
        .with(E_BAD_ZONE, "Unknown time zone «{zone}»: choose a valid IANA name.")
        .with(E_BAD_INSTANT, "The clock instant cannot be represented in this time zone.")
        .with(P_FROM, "New note from «{template}»")
        .with(D_FROM, "Created {doc} from «{template}»")
        .with(U_FROM, "Undo: create {doc} from template")
        .with(P_DAILY, "Note for {date}")
        .with(D_DAILY, "Created the note for {date}")
        .with(D_DAILY_NO_TPL, "Created the note for {date}, empty: the template «{template}» is missing")
        .with(U_DAILY, "Undo: note for {date}")
        .with(D_DAILY_OPEN, "Opened the note for {date}")
        .with(P_UNIQUE, "Create «{doc}»")
        .with(D_UNIQUE, "Created «{doc}»")
        .with(U_UNIQUE, "Undo: create «{doc}»")
        .with(D_RANDOM, "Opened {doc}")
        .with(P_INSERT_DT, "Insert {value} into {doc}")
        .with(D_INSERT_DT, "Inserted {value} into {doc}")
        .with(U_INSERT_DT, "Undo: inserted {value} into {doc}")
        .with(P_INSERT_TPL, "Insert «{template}» into {doc}")
        .with(D_INSERT_TPL, "Inserted «{template}» into {doc}")
        .with(D_INSERT_TPL_PARTIAL, "Inserted «{template}» into {doc} · Properties not merged: {failed}")
        .with(U_INSERT_TPL, "Undo: inserted «{template}» into {doc}")
        .with(P_EXTRACT, "«{doc}» is born from a selection of {from}")
        .with(D_EXTRACT, "Created «{doc}» from a selection of {from}")
        .with(U_EXTRACT, "Undo: extracted «{doc}» into {from}")
        .with(P_MERGE, "Merge {count} notes into «{doc}»")
        .with(D_MERGE, "Merged {count} notes into «{doc}»")
        .with(D_MERGE_PARTIAL, "Merged {count} notes into «{doc}» · Not merged: {failed}")
        .with(D_MERGE_ALREADY, "Merged {count} notes into «{doc}» · Properties left as they were, because the merged notes had other values: {keys}")
        .with(U_MERGE, "Undo: merged {count} notes into «{doc}»")
        .with("note.from_template.title", "New note from template")
        .with(
            "note.from_template.desc",
            "Creates a note by copying a template, substituting {{…}} variables.",
        )
        .with("note.from_template.template.title", "Template")
        .with(
            "note.from_template.template.desc",
            "Pick it from the list, or type part of the name to find it; one that lives elsewhere is typed in full.",
        )
        .with("note.from_template.name.title", "Name")
        .with(
            "note.from_template.name.desc",
            "Name of the new note. Absent: the template's name.",
        )
        .with("note.from_template.folder.title", "Folder")
        .with(
            "note.from_template.folder.desc",
            "Where the note is created. Empty: the one written in the name, if any, otherwise the vault root.",
        )
        .with(P_FROM_TYPE, "New note of type «{type}»")
        .with(D_FROM_TYPE, "Created {doc} of type «{type}»")
        .with(U_FROM_TYPE, "Undo: create {doc} of type «{type}»")
        .with("note.from_type.title", "New note of a type")
        .with(
            "note.from_type.desc",
            "Creates a note with the properties and the template of a note type, in its folder.",
        )
        .with("note.from_type.type.title", "Type")
        .with(
            "note.from_type.type.desc",
            "The type: a link like [[Tipi/Libro]], where it sits in the vault, or a name.",
        )
        .with("note.from_type.name.title", "Name")
        .with(
            "note.from_type.name.desc",
            "Name of the new note. Absent: «Untitled».",
        )
        .with("note.from_type.folder.title", "Folder")
        .with(
            "note.from_type.folder.desc",
            "Folder of the new note. Absent: the type's folder, or the root.",
        )
        .with("note.from_type.expected_revision.title", "Type revision")
        .with(
            "note.from_type.expected_revision.desc",
            "The revision of the type that was read: if the type changed, no note is created.",
        )
        .with("note.daily.title", "Today's note")
        .with(
            "note.daily.desc",
            "Opens or creates today's daily note, in the user's timezone.",
        )
        .with("note.daily.date.title", "Date")
        .with("note.daily.date.desc", "YYYY-MM-DD. Absent: today.")
        .with("note.daily.folder.title", "Folder")
        .with(
            "note.daily.folder.desc",
            "Daily notes folder. Absent: the configured one.",
        )
        .with("note.daily.template.title", "Template")
        .with(
            "note.daily.template.desc",
            "Daily note template. Absent: the configured one.",
        )
        .with("note.unique.title", "New unique note")
        .with(
            "note.unique.desc",
            "Creates a note without ever overwriting: when the name is taken, a number is added.",
        )
        .with("note.unique.name.title", "Name")
        .with("note.unique.name.desc", "Name of the note, also inside a folder (Projects/Idea). If you leave it empty: “Untitled”.")
        .with(N_UNTITLED, "Untitled")
        .with(N_RANDOM, "Note")
        .with("note.unique.random.title", "Random name")
        .with(
            "note.unique.random.desc",
            "When on, the note gets a random name instead of the one written. Off unless you turn it on.",
        )
        .with("note.unique.template.title", "Template")
        .with(
            "note.unique.template.desc",
            "Template to start from. Absent: empty note.",
        )
        .with("note.random.title", "Random note")
        .with(
            "note.random.desc",
            "Opens a random note from the vault. It changes nothing.",
        )
        .with("note.insert_datetime.title", "Insert date/time")
        .with(
            "note.insert_datetime.desc",
            "Inserts the current date or time into the active document, at the cursor.",
        )
        .with("note.insert_datetime.doc.title", "Note")
        .with(
            "note.insert_datetime.doc.desc",
            "The note to insert into. Absent: the open one.",
        )
        .with("note.insert_datetime.at.title", "Position")
        .with(
            "note.insert_datetime.at.desc",
            "Byte position. Absent: the caret of the active pane.",
        )
        .with("note.insert_datetime.format.title", "Format")
        .with(
            "note.insert_datetime.format.desc",
            "date, time or datetime. Absent: the configured one.",
        )
        .with("note.insert_datetime.format.date", "Date")
        .with("note.insert_datetime.format.time", "Time")
        .with("note.insert_datetime.format.datetime", "Date and time")
        .with("note.insert_template.title", "Insert template at cursor")
        .with(
            "note.insert_template.desc",
            "Inserts a template body at the cursor and merges missing properties into the frontmatter.",
        )
        .with("note.insert_template.template.title", "Template")
        .with("note.insert_template.template.desc", "Pick it from the list, or type part of the name to find it; one that lives elsewhere is typed in full.")
        .with("note.insert_template.doc.title", "Note")
        .with(
            "note.insert_template.doc.desc",
            "The note to insert into. Absent: the open one.",
        )
        .with("note.insert_template.at.title", "Position")
        .with(
            "note.insert_template.at.desc",
            "Byte position. Absent: the caret of the active pane.",
        )
        .with("note.insert_template.merge.title", "Merge properties")
        .with(
            "note.insert_template.merge.desc",
            "When true, the template properties missing in the target are added. Default: true.",
        )
        .with("note.extract.title", "Extract selection to note")
        .with(
            "note.extract.desc",
            "Creates a note from the selection and replaces it with a link or an embed. The source is untouched until the destination is safe.",
        )
        .with("note.extract.name.title", "Name")
        .with(
            "note.extract.name.desc",
            "Name of the new note. Absent: title or first line of the selection.",
        )
        .with("note.extract.template.title", "Template")
        .with(
            "note.extract.template.desc",
            "Template wrapping the selection in the new note; without its placeholder, the selection goes at the end. Absent: the selection alone.",
        )
        .with("note.extract.replace.title", "Replace with")
        .with(
            "note.extract.replace.desc",
            "link, embed or nothing. Absent: link.",
        )
        .with("note.extract.replace.link", "Link")
        .with("note.extract.replace.embed", "Embed")
        .with("note.extract.replace.none", "Nothing")
        .with("note.merge.title", "Merge notes")
        .with(
            "note.merge.desc",
            "Appends or prepends notes into a destination; sources go to trash only when the destination is safe.",
        )
        .with("note.merge.from.title", "Notes to merge")
        .with("note.merge.from.desc", "The notes to merge into the destination, one or more.")
        .with("note.merge.into.title", "Destination")
        .with(
            "note.merge.into.desc",
            "The receiving note. Absent: the open one.",
        )
        .with("note.merge.mode.title", "Mode")
        .with("note.merge.mode.desc", "append or prepend. Absent: append.")
        .with("note.merge.mode.append", "Append")
        .with("note.merge.mode.prepend", "Prepend")
        .with("note.merge.separator.title", "Separator")
        .with(
            "note.merge.separator.desc",
            "Text between merged blocks. Absent: blank line.",
        )
        .with("note.merge.trash.title", "Trash sources")
        .with(
            "note.merge.trash.desc",
            "When true, merged sources go to trash. Default: true.",
        )
        .with(S_GROUP, "Templates and daily notes")
        .with(S_DAILY_FOLDER, "Daily notes folder")
        .with(
            S_DAILY_FOLDER_DESC,
            "The folder where every daily note is created: the «Daily note name» is added inside it. It travels with the vault. Empty: the diary folder the vault already has («Daily» or «Giornaliere»), otherwise the name in the interface language («Giornaliere» in Italian, «Daily» in the others).",
        )
        .with(S_FOLDER, "Templates folder")
        .with(
            S_FOLDER_DESC,
            "Where note templates live, subfolders included: the palette suggests them and the Templates view lists them. Empty: Templates.",
        )
        .with(S_DAILY_TEMPLATE, "Daily note template")
        .with(
            S_DAILY_TEMPLATE_DESC,
            "Template used by “Today's note” when the note does not exist. Empty: Daily in the templates folder.",
        )
        .with(S_DAILY_FORMAT, "Daily note name")
        .with(
            S_DAILY_FORMAT_DESC,
            "The name inside the «Daily notes folder», which always comes before it: to change folder, change the folder, not the name. A / makes a subfolder of it: with the folder «Daily», YYYY/YYYY-MM-DD gives «Daily/2026/2026-11-19». Written with YYYY, YY, MMMM, MMM, MM, M, DD, D, dddd, ddd; text between [ ] stays as written.",
        )
        .with(
            E_BAD_DAILY_FORMAT,
            "The daily note name {value} is not a valid path: check “Daily note name” in the settings.",
        )
        .with(
            E_BAD_NAME,
            "“{value}” cannot be a note name: it has characters that are not allowed, a dot at an edge, or a reserved name.",
        )
        .with(S_DATE_FORMAT, "Date/time format")
        .with(
            S_DATE_FORMAT_DESC,
            "`date`, `time` or `datetime`: what “Insert date/time” inserts without a format.",
        )
        .with(S_TIME_FORMAT, "12 or 24 hour clock")
        .with(
            S_TIME_FORMAT_DESC,
            "`h24` as ISO 8601, `h12` with AM/PM. It applies to the inserted time.",
        )
        .with(S_UNIQUE_PREFIX, "Unique note prefix")
        .with(
            S_UNIQUE_PREFIX_DESC,
            "Format with `YYYY`, `MM`, `DD`, `HH`, `mm` put before the name of “New unique note”. Empty: no prefix.",
        )
        .with(S_MARKS, "Values that mark a template")
        .with(
            S_MARKS_DESC,
            "Comma-separated. A note created from a template does not copy these property values (for example «category: template»): the property stays, empty, and the others arrive intact. Empty: copy everything.",
        )
}
