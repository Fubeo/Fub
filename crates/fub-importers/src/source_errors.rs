//! Gli errori di un trasferimento che arrivano a chi usa Fub, nelle due lingue.
//!
//! Un file che non si importa lo dice in tre posti: l'esito del comando (la
//! notifica e la finestra), le righe del rapporto e l'esito di una voce. In
//! tutti e tre la frase è una sola, con il nome del file e che cosa fare; i
//! casi che per chi legge sono lo stesso (una firma che manca, una misura che
//! non torna: «è rovinato») hanno la stessa frase.
//!
//! Le chiavi stanno nel catalogo del rapporto ([`crate::notes`]), che il client
//! riceve generato, e in quello del manifest ([`crate::command_strings`]), con
//! cui l'host risolve l'errore di un comando. Gli errori che solo chi programma
//! può vedere (una richiesta scritta male, un'opzione sconosciuta) restano
//! testo dove nascono.

use fub_abi::text::{Arg, Message, Text};
use fub_abi::PluginError;

use crate::notes::{count, message};

/// La struttura di un archivio non torna: firme, somme di controllo, misure o una fine che manca.
pub(crate) const ARCHIVE_DAMAGED: &str = "transfer.error.archive_damaged";
/// Un file scelto come archivio che non è uno ZIP.
pub(crate) const NOT_AN_ARCHIVE: &str = "transfer.error.not_an_archive";
/// Il file scelto passa il tetto di quel formato (`{limit}` MiB).
pub(crate) const FILE_TOO_BIG: &str = "transfer.error.file_too_big";
/// L'archivio elenca più di `{limit}` file.
pub(crate) const ARCHIVE_TOO_MANY: &str = "transfer.error.archive_too_many";
/// Aperto, l'archivio occuperebbe più di `{limit}` MiB.
pub(crate) const ARCHIVE_TOO_BIG: &str = "transfer.error.archive_too_big";
/// Una voce compressa troppo perché sia un documento: l'importazione si ferma.
pub(crate) const ARCHIVE_SUSPICIOUS: &str = "transfer.error.archive_suspicious";
/// Un tar con collegamenti, dati aggiuntivi o nomi fuori da UTF-8.
pub(crate) const TAR_UNSUPPORTED: &str = "transfer.error.tar_unsupported";
/// Un file dentro un archivio passa il tetto per file (`{limit}` MiB).
pub(crate) const ENTRY_TOO_BIG: &str = "transfer.error.entry_too_big";
/// Il contenuto di una voce non corrisponde a ciò che l'archivio ne dichiara.
pub(crate) const ENTRY_DAMAGED: &str = "transfer.error.entry_damaged";
/// Una voce protetta da password.
pub(crate) const ENTRY_ENCRYPTED: &str = "transfer.error.entry_encrypted";
/// Una voce compressa con un metodo che Fub non ha.
pub(crate) const ENTRY_METHOD: &str = "transfer.error.entry_method";
/// Troppe voci dell'archivio vorrebbero lo stesso nome nel vault.
pub(crate) const NAMES_ALIKE: &str = "transfer.error.names_alike";
/// Un file che dovrebbe essere testo e non si decodifica.
pub(crate) const NOT_TEXT: &str = "transfer.error.not_text";
/// Dal nome del file non esce un nome di nota.
pub(crate) const NAME_UNUSABLE: &str = "transfer.error.name_unusable";
/// Un file letto bene che non porta contenuto.
pub(crate) const NOTHING_TO_IMPORT: &str = "transfer.error.nothing_to_import";
/// XML scritto male: `{line}` è la riga a cui la lettura si è fermata.
pub(crate) const XML_MALFORMED: &str = "transfer.error.xml_malformed";
/// Un testo, o tutto il testo, del documento passa `{limit}` MiB.
pub(crate) const XML_TOO_BIG: &str = "transfer.error.xml_too_big";
/// Più di `{limit}` elementi uno dentro l'altro.
pub(crate) const XML_TOO_DEEP: &str = "transfer.error.xml_too_deep";
/// Un'entità definita dal documento: Fub non le espande.
pub(crate) const XML_ENTITY: &str = "transfer.error.xml_entity";
/// JSON che non si legge: `{line}` è la riga dell'errore.
pub(crate) const JSON_MALFORMED: &str = "transfer.error.json_malformed";
/// Un JSON con note di Bear e di Google Keep insieme.
pub(crate) const JSON_MIXED: &str = "transfer.error.json_mixed";
/// Un campo fra virgolette che arriva alla fine del file.
pub(crate) const CSV_QUOTE: &str = "transfer.error.csv_quote";
/// La prima riga, quella dei nomi delle colonne, è vuota.
pub(crate) const CSV_HEADER: &str = "transfer.error.csv_header";
/// Una riga con più celle dell'intestazione: importarla ne perderebbe.
pub(crate) const CSV_WIDTH: &str = "transfer.error.csv_width";
/// Più righe del tetto di una tabella (`{limit}`).
pub(crate) const CSV_TOO_LONG: &str = "transfer.error.csv_too_long";
/// Un textpack senza la cartella con `info.json` e il testo.
pub(crate) const BUNDLE_MISSING: &str = "transfer.error.bundle_missing";
/// Un TextBundle di una versione che Fub non legge.
pub(crate) const BUNDLE_VERSION: &str = "transfer.error.bundle_version";
/// Un backup di Bear che tiene le note in un database.
pub(crate) const BEAR_BACKUP: &str = "transfer.error.bear_backup";
/// Un blocco di OneNote, che nessun convertitore qui apre.
pub(crate) const ONENOTE: &str = "transfer.error.onenote";
/// L'archivio di Note di Apple, che qui non si legge.
pub(crate) const APPLE_NOTES: &str = "transfer.error.apple_notes";
/// Il diario di Apple senza il consenso esplicito.
pub(crate) const JOURNAL_CONSENT: &str = "transfer.error.journal_consent";
/// Il consenso c'è, ma il file va ridato come HTML.
pub(crate) const JOURNAL_HTML: &str = "transfer.error.journal_html";
/// Una pagina ritagliata oltre `{limit}` MiB: non ha un nome di file.
pub(crate) const PAGE_TOO_BIG: &str = "transfer.error.page_too_big";
/// Le proprietà della nota (titolo, indirizzo) da sole passano il limite del ritaglio.
pub(crate) const PAGE_ADDRESS: &str = "transfer.error.page_address";
/// Nessun token salvato per il servizio.
pub(crate) const API_NO_TOKEN: &str = "transfer.error.api_no_token";
/// La variabile d'ambiente scelta per il token è vuota.
pub(crate) const API_EMPTY_VARIABLE: &str = "transfer.error.api_empty_variable";
/// Manca la base da importare.
pub(crate) const AIRTABLE_NO_BASE: &str = "transfer.error.airtable_no_base";
/// Nessuna tabella scelta né elencata.
pub(crate) const AIRTABLE_NO_TABLES: &str = "transfer.error.airtable_no_tables";
/// Manca la pagina o il database da importare.
pub(crate) const NOTION_NO_PAGE: &str = "transfer.error.notion_no_page";
/// 401 o 403: il corpo della risposta non si mostra.
pub(crate) const API_DENIED: &str = "transfer.error.api_denied";
/// 404: l'indirizzo è sbagliato o il token non lo vede.
pub(crate) const API_NOT_FOUND: &str = "transfer.error.api_not_found";
/// Un altro codice, senza una risposta da mostrare.
pub(crate) const API_REFUSED: &str = "transfer.error.api_refused";
/// Un altro codice: `{detail}` è la risposta del servizio, un dato.
pub(crate) const API_REFUSED_WITH: &str = "transfer.error.api_refused_with";
/// La richiesta non è arrivata: `{detail}` è il dettaglio della rete.
pub(crate) const API_NETWORK: &str = "transfer.error.api_network";
/// Una risposta riuscita che non è JSON.
pub(crate) const API_UNREADABLE: &str = "transfer.error.api_unreadable";
/// Una pagina di Notion con più di `{limit}` blocchi.
pub(crate) const NOTION_TOO_MANY_BLOCKS: &str = "transfer.error.notion_too_many_blocks";
/// Un albero di pagine più grande del tetto di un import.
pub(crate) const NOTION_TOO_MANY_PAGES: &str = "transfer.error.notion_too_many_pages";
/// Nessun importatore legge quel tipo di file.
pub(crate) const NO_IMPORTER: &str = "transfer.error.no_importer";
/// Le opzioni dell'anteprima non stanno nel registro.
pub(crate) const PREVIEW_TOO_BIG: &str = "transfer.error.preview_too_big";
/// L'anteprima conservata non si legge o è di un'altra versione.
pub(crate) const PREVIEW_DAMAGED: &str = "transfer.error.preview_damaged";
/// Il file è cambiato di misura durante la lettura.
pub(crate) const SOURCE_MOVED: &str = "transfer.error.source_moved";
/// Il registro dell'importazione passa il suo tetto.
pub(crate) const JOURNAL_TOO_BIG: &str = "transfer.error.journal_too_big";
/// Il registro dell'importazione non si legge o non torna.
pub(crate) const JOURNAL_DAMAGED: &str = "transfer.error.journal_damaged";
/// Una nota che cambia a ogni lettura.
pub(crate) const DOC_UNSTABLE: &str = "transfer.error.doc_unstable";
/// Il piano scriverebbe due volte la stessa nota.
pub(crate) const DOC_TWICE: &str = "transfer.error.doc_twice";
/// Le copie di prima passano `{limit}` MiB: niente è stato scritto.
pub(crate) const BACKUP_TOO_BIG: &str = "transfer.error.backup_too_big";
/// La copia di com'era la nota manca o non è più quella.
pub(crate) const BACKUP_LOST: &str = "transfer.error.backup_lost";
/// Una nota oltre `{limit}` MiB non sta in una riga del CSV.
pub(crate) const EXPORT_DOC_TOO_BIG: &str = "transfer.error.export_doc_too_big";
/// Nessuna delle note scelte si è letta.
pub(crate) const EXPORT_NOTHING_READ: &str = "transfer.error.export_nothing_read";
/// Una nota è cambiata a metà dell'esportazione.
pub(crate) const EXPORT_DOC_CHANGED: &str = "transfer.error.export_doc_changed";
/// Nessuna nota scelta.
pub(crate) const EXPORT_NOTHING_CHOSEN: &str = "transfer.error.export_nothing_chosen";
/// Più di `{limit}` note in un solo file.
pub(crate) const EXPORT_TOO_MANY: &str = "transfer.error.export_too_many";
/// Nessuna nota si rende, e nessuna dice perché.
pub(crate) const EXPORT_NOTHING_RENDERED: &str = "transfer.error.export_nothing_rendered";
/// Nessuna nota si rende: `{detail}` è il motivo della prima.
pub(crate) const EXPORT_NOTHING_RENDERED_WHY: &str = "transfer.error.export_nothing_rendered_why";
/// Il PDF di una nota alla volta ne ha ricevute di più.
pub(crate) const EXPORT_PDF_ONE: &str = "transfer.error.export_pdf_one";
/// Questa build non ha il comando del PDF.
pub(crate) const EXPORT_PDF_MISSING: &str = "transfer.error.export_pdf_missing";

/// Le frasi degli errori, ognuna nelle due lingue.
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        ARCHIVE_DAMAGED,
        "«{name}» è rovinato o incompleto: scaricalo o esportalo di nuovo, poi riprova",
        "`{name}` is damaged or incomplete: download or export it again, then retry",
    ),
    (
        NOT_AN_ARCHIVE,
        "«{name}» non è un archivio ZIP: controlla di avere scelto il file giusto",
        "`{name}` is not a ZIP archive: check that you picked the right file",
    ),
    (
        FILE_TOO_BIG,
        "«{name}» è troppo grande da importare: il limite è {limit} MiB. Dividilo in file più piccoli",
        "`{name}` is too large to import (max {limit} MiB): split it into smaller files",
    ),
    (
        ARCHIVE_TOO_MANY,
        "«{name}» contiene troppi file: il limite è {limit}. Dividilo in più archivi",
        "`{name}` holds too many files (max {limit}): split it into several archives",
    ),
    (
        ARCHIVE_TOO_BIG,
        "«{name}», una volta aperto, occupa più di {limit} MiB: dividilo in più archivi",
        "`{name}` takes more than {limit} MiB once opened: split it into several archives",
    ),
    (
        ARCHIVE_SUSPICIOUS,
        "«{name}» è compresso in modo sospetto: aperto diventerebbe enorme. Per sicurezza l'importazione si è fermata",
        "`{name}` is compressed in a suspicious way: once opened it would be huge. The import stopped to stay safe",
    ),
    (
        TAR_UNSUPPORTED,
        "«{name}» contiene collegamenti o nomi di file che Fub non legge: estrailo, poi importa uno ZIP dei suoi file",
        "`{name}` holds links or file names that Fub cannot read: extract it, then import a ZIP of its files",
    ),
    (
        ENTRY_TOO_BIG,
        "«{name}» è troppo grande: dentro un archivio il limite per un file è {limit} MiB",
        "`{name}` is too large: inside an archive a file can take at most {limit} MiB",
    ),
    (
        ENTRY_DAMAGED,
        "«{name}» è rovinato dentro l'archivio: crea o scarica di nuovo l'archivio, poi riprova",
        "`{name}` is damaged inside the archive: create or download the archive again, then retry",
    ),
    (
        ENTRY_ENCRYPTED,
        "«{name}» è protetto da password: crea di nuovo l'archivio senza password",
        "`{name}` is protected by a password: create the archive again without one",
    ),
    (
        ENTRY_METHOD,
        "«{name}» è compresso in un modo che Fub non legge: crea di nuovo l'archivio come ZIP normale",
        "`{name}` is compressed in a way Fub cannot read: create the archive again as a plain ZIP",
    ),
    (
        NAMES_ALIKE,
        "Troppi file dell'archivio hanno lo stesso nome di «{name}»: rinominane alcuni, poi riprova",
        "too many files in the archive have the same name as `{name}`: rename some of them, then retry",
    ),
    (
        NOT_TEXT,
        "«{name}» non è un file di testo leggibile: salvalo come testo UTF-8, poi riprova",
        "`{name}` is not a readable text file: save it as UTF-8 text, then retry",
    ),
    (
        NAME_UNUSABLE,
        "Da «{name}» non si ricava un nome valido per una nota: rinomina il file, poi riprova",
        "`{name}` gives no valid name for a note: rename the file, then retry",
    ),
    (
        NOTHING_TO_IMPORT,
        "In «{name}» non c'è niente da importare",
        "there is nothing to import in `{name}`",
    ),
    (
        XML_MALFORMED,
        "«{name}» è rovinato o scritto male alla riga {line}: esportalo di nuovo, poi riprova",
        "`{name}` is damaged or badly written at line {line}: export it again, then retry",
    ),
    (
        XML_TOO_BIG,
        "«{name}» contiene troppo testo, più di {limit} MiB: dividilo in più file",
        "`{name}` holds too much text, more than {limit} MiB: split it into several files",
    ),
    (
        XML_TOO_DEEP,
        "«{name}» ha più di {limit} elementi uno dentro l'altro: Fub non lo importa",
        "`{name}` nests more than {limit} elements one inside the other: Fub does not import it",
    ),
    (
        XML_ENTITY,
        "«{name}» usa alla riga {line} un'abbreviazione (entità XML) definita da sé, che Fub per sicurezza non apre: esportalo senza, poi riprova",
        "`{name}` uses at line {line} a shorthand of its own (an XML entity), which Fub does not expand to stay safe: export it without, then retry",
    ),
    (
        JSON_MALFORMED,
        "«{name}» non è un JSON valido (riga {line}): esportalo di nuovo, poi riprova",
        "`{name}` is not valid JSON (line {line}): export it again, then retry",
    ),
    (
        JSON_MIXED,
        "«{name}» mescola note di Bear e di Google Keep: mettile in due file, così nessuna perde qualcosa",
        "`{name}` mixes Bear and Google Keep notes: put them in two files, so that none loses anything",
    ),
    (
        CSV_QUOTE,
        "In «{name}» un testo fra virgolette non si chiude più: correggi le virgolette, poi riprova",
        "in `{name}` a quoted text never closes: fix the quotes, then retry",
    ),
    (
        CSV_HEADER,
        "La prima riga di «{name}» è vuota: scrivici i nomi delle colonne, poi riprova",
        "the first row of `{name}` is empty: write the column names there, then retry",
    ),
    (
        CSV_WIDTH,
        "In «{name}» la riga {line} ha {cells} celle, ma l'intestazione ne ha {width}: correggi la riga o aggiungi i nomi che mancano, così niente va perso",
        "in `{name}` the row at line {line} has {cells} cells but header has {width}: fix the row or add the missing names, so that nothing gets lost",
    ),
    (
        CSV_TOO_LONG,
        "«{name}» ha più di {limit} righe: dividilo in più file",
        "`{name}` has more than {limit} rows: split it into several files",
    ),
    (
        BUNDLE_MISSING,
        "In «{name}» non c'è una nota TextBundle (una cartella con info.json e il testo): esportalo di nuovo, poi riprova",
        "`{name}` holds no TextBundle note (a folder with info.json and the text): export it again, then retry",
    ),
    (
        BUNDLE_VERSION,
        "«{name}» è un TextBundle di versione {version}, e Fub legge la 2: esportalo di nuovo nella versione 2",
        "`{name}` is a TextBundle of version {version}, and Fub reads version 2: export it again as version 2",
    ),
    (
        BEAR_BACKUP,
        "«{name}» è una copia di riserva di Bear (SQLite) che Fub non legge: in Bear esporta le note in Markdown, poi importa quelle",
        "`{name}` is a Bear backup (SQLite) that Fub cannot read: export the notes from Bear as Markdown, then import those",
    ),
    (
        ONENOTE,
        "Fub non apre «{name}» di OneNote: in OneNote esporta le pagine in Word o in PDF, poi aggiungi quei file al vault",
        "Fub cannot open `{name}` from OneNote: export the pages from OneNote as Word or PDF, then add those files to the vault",
    ),
    (
        APPLE_NOTES,
        "Fub non legge l'archivio di Note di Apple («{name}»): dall'app Note esporta le note in Markdown o in PDF, poi aggiungi quei file al vault",
        "Fub cannot read the Apple Notes store (`{name}`): export the notes from the Notes app as Markdown or PDF, then add those files to the vault",
    ),
    (
        JOURNAL_CONSENT,
        "«{name}» è un diario personale: Fub lo importa solo col tuo consenso esplicito (opzione «journal_grant»). Il file non è stato toccato",
        "`{name}` is a personal journal: Fub imports it only with your explicit consent (the `journal_grant` option). The file was not touched",
    ),
    (
        JOURNAL_HTML,
        "Il consenso per «{name}» c'è: ora rinomina il file con l'estensione .html e importalo di nuovo",
        "the consent for `{name}` is given: now rename the file with the .html extension and import it again",
    ),
    (
        PAGE_TOO_BIG,
        "La pagina è troppo grande da ritagliare: il limite è {limit} MiB. Seleziona solo la parte che ti serve",
        "the page is too large to clip (max {limit} MiB): select only the part you need",
    ),
    (
        PAGE_ADDRESS,
        "Il titolo o l'indirizzo della pagina è troppo lungo per essere salvato nella nota",
        "the title or the address of the page is too long to be saved in the note",
    ),
    (
        API_NO_TOKEN,
        "Manca il token di {service}: salvalo nella finestra di importazione, poi riprova",
        "the {service} token is missing: save it in the import window, then retry",
    ),
    (
        API_EMPTY_VARIABLE,
        "La variabile d'ambiente «{name}», scelta per il token di {service}, è vuota: scrivici il token, poi riavvia Fub",
        "the environment variable `{name}`, chosen for the {service} token, is empty: write the token there, then restart Fub",
    ),
    (
        AIRTABLE_NO_BASE,
        "Scrivi l'id della base di Airtable da importare: comincia con «app» e sta nell'indirizzo della base",
        "write the id of the Airtable base to import: it starts with `app` and is in the address of the base",
    ),
    (
        AIRTABLE_NO_TABLES,
        "Nessuna tabella di Airtable da importare: scegline almeno una, o controlla che il token possa leggere la base",
        "no Airtable table to import: choose at least one, or check that the token can read the base",
    ),
    (
        NOTION_NO_PAGE,
        "Scrivi l'indirizzo della pagina o del database di Notion da importare",
        "write the address of the Notion page or database to import",
    ),
    (
        API_DENIED,
        "{service} ha rifiutato il token (HTTP {status}) per «{entry}»: controlla che sia valido e che abbia accesso a ciò che vuoi importare",
        "{service} refused the token (HTTP {status}) for `{entry}`: check that it is valid and that it can reach what you want to import",
    ),
    (
        API_NOT_FOUND,
        "{service} non trova «{entry}» (HTTP {status}): controlla l'indirizzo e che il token possa leggerlo",
        "{service} cannot find `{entry}` (HTTP {status}): check the address and that the token can read it",
    ),
    (
        API_REFUSED,
        "{service} ha risposto con un errore (HTTP {status}) per «{entry}»: riprova fra qualche minuto",
        "{service} answered with an error (HTTP {status}) for `{entry}`: retry in a few minutes",
    ),
    (
        API_REFUSED_WITH,
        "{service} ha risposto con un errore (HTTP {status}) per «{entry}»: {detail}",
        "{service} answered with an error (HTTP {status}) for `{entry}`: {detail}",
    ),
    (
        API_NETWORK,
        "Fub non riesce a raggiungere {service} per «{entry}»: controlla la connessione, poi riprova ({detail})",
        "Fub cannot reach {service} for `{entry}`: check the connection, then retry ({detail})",
    ),
    (
        API_UNREADABLE,
        "{service} ha risposto per «{entry}» con dati che Fub non legge: riprova fra qualche minuto",
        "{service} answered for `{entry}` with data Fub cannot read: retry in a few minutes",
    ),
    (
        NOTION_TOO_MANY_BLOCKS,
        "Una pagina di Notion ha più di {limit} blocchi: dividila in Notion, poi riprova",
        "a Notion page has more than {limit} blocks: split it in Notion, then retry",
    ),
    (
        NOTION_TOO_MANY_PAGES,
        "Dalla pagina di Notion scelta ne scendono più di {limit}: importa una parte alla volta, partendo da una sottopagina",
        "more than {limit} pages hang from the chosen Notion page: import one part at a time, starting from a subpage",
    ),
    (
        NO_IMPORTER,
        "Fub non sa importare «{name}»: controlla il tipo di file",
        "Fub cannot import `{name}`: check the kind of file",
    ),
    (
        PREVIEW_TOO_BIG,
        "Le opzioni di questa importazione sono troppo lunghe da conservare: riducile, poi riprova",
        "the options of this import are too long to keep: shorten them, then retry",
    ),
    (
        PREVIEW_DAMAGED,
        "L'anteprima di questa importazione è rovinata o di un'altra versione di Fub: scartala e prepara di nuovo l'importazione",
        "the preview of this import is damaged or from another version of Fub: discard it and prepare the import again",
    ),
    (
        SOURCE_MOVED,
        "«{name}» è cambiato mentre Fub lo leggeva: aspetta che sia fermo, poi riprova",
        "`{name}` changed while Fub was reading it: wait until it is still, then retry",
    ),
    (
        JOURNAL_TOO_BIG,
        "L'importazione tocca troppi file per poterla annullare: importane meno alla volta",
        "the import touches too many files to be undone later: import fewer at a time",
    ),
    (
        JOURNAL_DAMAGED,
        "Il registro di questa importazione è rovinato o di un'altra versione di Fub: Fub non può continuarla né annullarla, e non tocca altre note",
        "the record of this import is damaged or from another version of Fub: Fub can neither continue nor undo it, and touches no other note",
    ),
    (
        DOC_UNSTABLE,
        "«{doc}» continua a cambiare: chiudi chi la sta scrivendo, poi riprova",
        "`{doc}` keeps changing: close whatever is writing it, then retry",
    ),
    (
        DOC_TWICE,
        "L'importazione scriverebbe due volte «{doc}»: rinomina uno dei due file, poi riprova",
        "the import would write `{doc}` twice: rename one of the two files, then retry",
    ),
    (
        BACKUP_TOO_BIG,
        "Le copie delle note da sostituire passano {limit} MiB: importa meno file alla volta. Nessuna nota è stata toccata",
        "the copies of the notes to replace exceed {limit} MiB: import fewer files at a time. No note was touched",
    ),
    (
        BACKUP_LOST,
        "La copia di «{doc}» com'era prima dell'importazione manca o è rovinata: Fub non la può riportare indietro da solo",
        "the copy of `{doc}` as it was before the import is missing or damaged: Fub cannot bring it back by itself",
    ),
    (
        EXPORT_DOC_TOO_BIG,
        "«{doc}» supera {limit} MiB e non sta in una riga del CSV: toglila dalla scelta, poi riprova",
        "`{doc}` is larger than {limit} MiB and does not fit a CSV row: leave it out, then retry",
    ),
    (
        EXPORT_NOTHING_READ,
        "Nessuna delle note scelte si legge: il file non è stato creato",
        "none of the chosen notes can be read: the file was not created",
    ),
    (
        EXPORT_DOC_CHANGED,
        "«{doc}» è cambiata durante l'esportazione: riprova",
        "`{doc}` changed during the export: retry",
    ),
    (
        EXPORT_NOTHING_CHOSEN,
        "Non hai scelto nessuna nota da esportare",
        "you chose no note to export",
    ),
    (
        EXPORT_TOO_MANY,
        "Hai scelto più di {limit} note: esportane meno alla volta",
        "you chose more than {limit} notes: export fewer at a time",
    ),
    (
        EXPORT_NOTHING_RENDERED,
        "Nessuna delle note scelte si può convertire in HTML",
        "none of the chosen notes can be converted to HTML",
    ),
    (
        EXPORT_NOTHING_RENDERED_WHY,
        "Nessuna delle note scelte si può convertire in HTML: {detail}",
        "none of the chosen notes can be converted to HTML: {detail}",
    ),
    (
        EXPORT_PDF_ONE,
        "Il PDF si esporta una nota alla volta, e qui ne hai scelte {count}: per più note usa «Esporta in PDF…» su una cartella, o in uno script chiama `{command}` una nota per volta",
        "the PDF takes one note at a time, and you chose {count}: for more notes use “Export to PDF…” on a folder, or in a script call `{command}` once per note",
    ),
    (
        EXPORT_PDF_MISSING,
        "Questa versione di Fub non sa esportare in PDF",
        "this version of Fub cannot export to PDF",
    ),
];

/// Byte in un MiB: i tetti si dicono in MiB.
const MIB: u64 = 1024 * 1024;

/// La frase di un errore, ancora senza la sua specie.
pub(crate) fn said(key: &str, args: Vec<Arg>) -> Text {
    Text::Message(message(key, args))
}

/// Un ingresso che non va bene, con la frase `key`.
pub(crate) fn bad(key: &str, args: Vec<Arg>) -> PluginError {
    PluginError::BadArgs(said(key, args))
}

/// [`bad`] per una frase che nomina soltanto il file.
pub(crate) fn bad_file(key: &str, name: &str) -> PluginError {
    bad(key, vec![file(name)])
}

/// [`bad`] per una frase che nomina soltanto una nota del vault.
pub(crate) fn bad_doc(key: &str, doc: &str) -> PluginError {
    bad(key, vec![Arg::text("doc", doc)])
}

/// Un JSON che non si legge, con la riga a cui si è fermato.
pub(crate) fn json(name: &str, error: &serde_json::Error) -> PluginError {
    bad(
        JSON_MALFORMED,
        vec![file(name), count("line", error.line())],
    )
}

/// Il servizio di un connettore col nome che la gente conosce.
pub(crate) fn service(owner: &str) -> Arg {
    let name = match owner {
        "notion" => "Notion",
        "airtable" => "Airtable",
        other => other,
    };
    Arg::text("service", name)
}

/// La risposta con cui un servizio rifiuta `entry`, per codice. Un rifiuto
/// del token non porta mai il corpo della risposta: può ripetere il segreto, e
/// la frase finisce nel rapporto e nell'anteprima conservata.
pub(crate) fn refused(owner: &str, status: u16, entry: &str, body: &[u8]) -> PluginError {
    let mut args = vec![
        service(owner),
        Arg::int("status", i64::from(status)),
        Arg::text("entry", entry),
    ];
    let key = match status {
        401 | 403 => API_DENIED,
        404 => API_NOT_FOUND,
        _ => {
            let body = String::from_utf8_lossy(body);
            let detail: String = body.trim().chars().take(500).collect();
            if detail.is_empty() {
                API_REFUSED
            } else {
                args.push(Arg::text("detail", detail));
                API_REFUSED_WITH
            }
        }
    };
    bad(key, args)
}

/// Il file di cui parla la frase.
pub(crate) fn file(name: &str) -> Arg {
    Arg::text("name", name)
}

/// Un tetto che conta cose (file, righe, livelli).
pub(crate) fn limit(value: usize) -> Arg {
    count("limit", value)
}

/// Un tetto in byte, detto in MiB.
pub(crate) fn limit_mib(bytes: u64) -> Arg {
    limit(usize::try_from(bytes / MIB).unwrap_or(usize::MAX))
}

/// La frase di un errore, quando è una del catalogo del rapporto: le altre (un
/// errore dell'host, un testo già scritto) restano il dettaglio di una riga.
pub(crate) fn known(error: &PluginError) -> Option<&Message> {
    error
        .message()
        .as_message()
        .filter(|said| crate::notes::phrases().any(|(key, _, _)| *key == said.key))
}
