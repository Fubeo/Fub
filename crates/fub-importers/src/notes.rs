//! Le frasi del rapporto di un trasferimento (import ed export), nelle due
//! lingue del progetto.
//!
//! Una riga del rapporto ([`TransferNote`]) porta la frase come chiave con i
//! suoi argomenti tipizzati (`text`) e, come ripiego, la stessa frase già
//! scritta in inglese (`message`). Il rapporto arriva alla shell come JSON
//! nell'esito del job, e il kernel non lo risolve: il client la
//! compone nella lingua di chi guarda con questo catalogo, che il client
//! riceve generato in `apps/client/src/ui/transfer-notes.generated.json`
//! (`UPDATE_MIRROR=1 cargo test -p fub-importers --test ts_transfer_notes`).
//! Prima le righe erano frasi inglesi fisse, e la finestra le mostrava così
//! anche in italiano.
//!
//! Ogni riga di [`phrases`] tiene la chiave e le due lingue insieme: una frase
//! nuova non entra in una lingua sola. Gli argomenti si scrivono `{nome}`, con
//! le regole di `fub_abi::text`: un nome senza argomento resta a vista.
//!
//! Le chiavi cominciano con `transfer.`: il catalogo generato le somma a
//! quelle degli altri rapporti (`markdown.`, `xlsx.`, `draw.`), e i prefissi
//! non si toccano.

use std::sync::OnceLock;

use fub_abi::locale::Locale;
use fub_abi::text::{Arg, Message, StringCatalog, Strings, Text};
use fub_abi::transfer::{ImportOutcome, NoteLevel, TransferNote};
use fub_abi::PluginError;

/// La lingua di ripiego per una lingua che il catalogo non ha: la stessa del
/// bundle di core.
pub const DEFAULT_LOCALE: &str = "it";

/// La lingua del ripiego scritto in `message`: lo legge chi non conosce
/// `text`, che non sa in che lingua parla chi guarda.
const FALLBACK_LOCALE: &str = "en";

// --- Le frasi, una costante per chiave ----------------------------------------

/// Un'operazione su una voce è fallita: `{reason}` è il dettaglio dell'errore, che è un dato e non si traduce.
pub(crate) const FAILED: &str = "transfer.failed";
/// Il nome voluto c'è già nel vault: `{wanted}` entra come `{free}`.
pub(crate) const NAME_TAKEN: &str = "transfer.name_taken";
/// Il tetto delle note di un import (`{limit}`): le voci che restano non entrano.
pub(crate) const LIMIT_ENTRIES: &str = "transfer.limit.entries_skipped";
/// Il tetto delle note di un import (`{limit}`): le righe che restano non entrano.
pub(crate) const LIMIT_ROWS: &str = "transfer.limit.rows_skipped";
/// Il tetto delle note di un import (`{limit}`), senza altro da dire.
pub(crate) const LIMIT_REACHED: &str = "transfer.limit.reached";
/// Un file binario entra identico: `{sha}` è la sua impronta SHA-256.
pub(crate) const ASSET_KEPT: &str = "transfer.asset_kept";
/// Etichette che un tag di Fub non può avere (spazi, segni): `{names}` dice come sono diventate.
pub(crate) const TAGS_RENAMED: &str = "transfer.tags_renamed";
/// Le note di un database Notion oltre il tetto dell'import: `{rows}` righe restano soltanto nel CSV, dopo `{limit}` note.
pub(crate) const ARCHIVE_DATABASE_ROWS_LEFT_OUT: &str = "transfer.archive.database_rows_left_out";
/// Una voce dell'archivio che uscirebbe dalla cartella di destinazione.
pub(crate) const ARCHIVE_ENTRY_ESCAPES: &str = "transfer.archive.entry_escapes";
/// Un export di Notion: `{count}` nomi hanno perso l'id, e i link li seguono.
pub(crate) const NOTION_RENAMED: &str = "transfer.notion.renamed";
/// Il CSV di un database che non si legge: `{reason}` è il dettaglio.
pub(crate) const NOTION_DATABASE_FAILED: &str = "transfer.notion.database_failed";
/// Il CSV di un database che non è testo UTF-8.
pub(crate) const NOTION_DATABASE_NOT_TEXT: &str = "transfer.notion.database_not_text";
/// Il conto delle righe di un database Notion.
pub(crate) const NOTION_DATABASE_ROWS: &str = "transfer.notion.database_rows";
/// Le colonne di un database lette come numeri.
pub(crate) const NOTION_COLUMNS_NUMBERS: &str = "transfer.notion.columns_numbers";
/// Le colonne di un database lette come date.
pub(crate) const NOTION_COLUMNS_DATES: &str = "transfer.notion.columns_dates";
/// Le colonne di un database lette come vero/falso.
pub(crate) const NOTION_COLUMNS_BOOLEANS: &str = "transfer.notion.columns_booleans";
/// Un richiamo di Notion senza fine.
pub(crate) const NOTION_ASIDE_UNCLOSED: &str = "transfer.notion.aside_unclosed";
/// Un database dentro una pagina importata dalla rete: si importa da solo.
pub(crate) const NOTION_DATABASE_SKIPPED: &str = "transfer.notion.database_skipped";
/// Il blocco «percorso» di Notion: Fub mostra il percorso nell'intestazione.
pub(crate) const NOTION_BREADCRUMB_DROPPED: &str = "transfer.notion.breadcrumb_dropped";
/// Un tipo di blocco senza corrispondente: resta il testo.
pub(crate) const NOTION_BLOCK_UNMAPPED: &str = "transfer.notion.block_unmapped";
/// Una tabella senza riga d'intestazione.
pub(crate) const NOTION_TABLE_WITHOUT_HEADER: &str = "transfer.notion.table_without_header";
/// Una menzione che resta il suo testo.
pub(crate) const NOTION_MENTION_KEPT: &str = "transfer.notion.mention_kept";
/// Una proprietà di un database dall'API con intervalli di date: `{end}` è la
/// proprietà che riceve la fine.
pub(crate) const NOTION_PROPERTY_DATE_RANGES: &str = "transfer.notion.property_date_ranges";
/// Una proprietà dall'API con date che non si leggono: `{count}` su `{total}`,
/// `{example}` è la prima (una data, mai un valore di persona).
pub(crate) const NOTION_PROPERTY_DATES_UNREAD: &str = "transfer.notion.property_dates_unread";
/// Una proprietà dall'API di una forma che Fub non legge: `{shape}` è la forma,
/// mai il valore, che può portare nomi ed email.
pub(crate) const NOTION_PROPERTY_UNKNOWN_SHAPE: &str = "transfer.notion.property_unknown_shape";
/// Una colonna di un database dello ZIP con intervalli di date.
pub(crate) const NOTION_COLUMN_DATE_RANGES: &str = "transfer.notion.column_date_ranges";
/// Una colonna dello ZIP che resta testo: `{others}` valori su `{total}` non
/// sono date di Notion.
pub(crate) const NOTION_COLUMN_MIXED_DATES: &str = "transfer.notion.column_mixed_dates";

/// Una frase: chiave, italiano, inglese. L'inglese è anche il ripiego scritto
/// in `message`.
pub type Phrase = (&'static str, &'static str, &'static str);

/// Le frasi comuni, degli archivi e degli export di Notion.
const COMMON: &[Phrase] = &[
    (
        FAILED,
        "Non riuscito: {reason}",
        "Failed: {reason}",
    ),
    (
        NAME_TAKEN,
        "«{wanted}» c'era già: entra come «{free}»",
        "`{wanted}` exists already: imported as `{free}`",
    ),
    (
        LIMIT_ENTRIES,
        "L'importazione si è fermata a {limit} note: le altre voci non sono entrate",
        "stopped after {limit} notes; remaining entries skipped",
    ),
    (
        LIMIT_ROWS,
        "L'importazione si è fermata a {limit} note: le altre righe non sono entrate",
        "stopped after {limit} notes; remaining rows skipped",
    ),
    (
        LIMIT_REACHED,
        "L'importazione si è fermata a {limit} note",
        "stopped after {limit} notes",
    ),
    (
        TAGS_RENAMED,
        "Un tag non ha spazi né segni, quindi alcune etichette sono cambiate: {names}",
        "a tag has no spaces or signs, so some labels changed: {names}",
    ),
    (
        ASSET_KEPT,
        "File entrato identico, byte per byte (sha256:{sha})",
        "binary asset preserved byte-for-byte (sha256:{sha})",
    ),
    (
        ARCHIVE_DATABASE_ROWS_LEFT_OUT,
        "L'importazione si è fermata a {limit} note: {rows} righe di questo database restano soltanto nel suo CSV",
        "stopped after {limit} notes; {rows} rows of this database stay only in its CSV",
    ),
    (
        ARCHIVE_ENTRY_ESCAPES,
        "«{entry}» uscirebbe dalla cartella dell'archivio: non è entrato",
        "entry `{entry}` escapes the archive root: skipped",
    ),
    (
        NOTION_RENAMED,
        "Export di Notion: {count} nomi hanno perso l'id di Notion, e i collegamenti li seguono",
        "Notion export: {count} names without their Notion id, links follow them",
    ),
    (
        NOTION_DATABASE_FAILED,
        "Il database di Notion «{name}» resta un file e le sue righe non diventano note",
        "Notion database `{name}` kept as a file, its rows did not become notes",
    ),
    (
        NOTION_DATABASE_NOT_TEXT,
        "Il database di Notion «{name}» resta un file e le sue righe non diventano note: non è testo UTF-8",
        "Notion database `{name}` kept as a file, its rows did not become notes: it is not UTF-8 text",
    ),
    (
        NOTION_DATABASE_ROWS,
        "Database di Notion «{name}»: {rows} righe, {joined} unite alla loro pagina, {alone} soltanto dal CSV; il CSV resta come file",
        "Notion database `{name}`: {rows} rows, {joined} joined with their page, {alone} from the CSV alone; the CSV stays as a file",
    ),
    (
        NOTION_COLUMNS_NUMBERS,
        "Database di Notion «{name}»: colonne lette come numeri: {columns}",
        "Notion database `{name}`: columns read as numbers: {columns}",
    ),
    (
        NOTION_COLUMNS_DATES,
        "Database di Notion «{name}»: colonne lette come date: {columns}",
        "Notion database `{name}`: columns read as dates: {columns}",
    ),
    (
        NOTION_COLUMNS_BOOLEANS,
        "Database di Notion «{name}»: colonne lette come vero/falso: {columns}",
        "Notion database `{name}`: columns read as true/false: {columns}",
    ),
    (
        NOTION_ASIDE_UNCLOSED,
        "Un richiamo di Notion (`<aside>`) non ha la fine: resta com'è scritto",
        "a Notion callout (`<aside>`) has no end: kept as written",
    ),
    (
        NOTION_DATABASE_SKIPPED,
        "Il database «{title}» non entra con la pagina: importalo da solo ({url})",
        "database `{title}` not imported with the page: import it on its own ({url})",
    ),
    (
        NOTION_BREADCRUMB_DROPPED,
        "Il blocco «percorso» (`breadcrumb`) non entra: Fub mostra il percorso nell'intestazione",
        "block `breadcrumb` dropped: Fub shows the path in the header",
    ),
    (
        NOTION_BLOCK_UNMAPPED,
        "Il blocco di tipo «{kind}» non ha un corrispondente: resta il suo testo",
        "block type `{kind}` has no mapping: text kept",
    ),
    (
        NOTION_TABLE_WITHOUT_HEADER,
        "Tabella senza riga d'intestazione: la prima riga è diventata l'intestazione",
        "table without a header row: the first row became the header",
    ),
    (
        NOTION_MENTION_KEPT,
        "La menzione di tipo «{kind}» resta come testo",
        "mention `{kind}` kept as its text",
    ),
    (
        NOTION_PROPERTY_DATE_RANGES,
        "Database Notion «{database}»: la proprietà «{key}» ha intervalli di date: l'inizio resta in «{key}», la fine va in «{end}»",
        "Notion database `{database}`: property `{key}` has date ranges: the start stays in `{key}`, the end goes in `{end}`",
    ),
    (
        NOTION_PROPERTY_DATES_UNREAD,
        "Database Notion «{database}»: proprietà «{key}»: {count} date su {total} restano testo, Fub non le legge come date (per esempio «{example}»)",
        "Notion database `{database}`: property `{key}`: {count} of {total} dates stay text, they are not a date Fub reads (such as `{example}`)",
    ),
    (
        NOTION_PROPERTY_UNKNOWN_SHAPE,
        "Database Notion «{database}»: proprietà «{key}»: Fub non ha una forma per «{shape}», {count} valori restano come testo JSON di Notion",
        "Notion database `{database}`: property `{key}`: Fub has no form for `{shape}`, {count} value(s) stay as Notion's JSON text",
    ),
    (
        NOTION_COLUMN_DATE_RANGES,
        "Database Notion «{database}»: la colonna «{header}» ha intervalli di date: l'inizio resta in «{header}», la fine va in «{end}»",
        "Notion database `{database}`: column `{header}` has date ranges: the start stays in `{header}`, the end goes in `{end}`",
    ),
    (
        NOTION_COLUMN_MIXED_DATES,
        "Database Notion «{database}»: la colonna «{header}» resta testo: {others} valori su {total} non sono date di Notion (per esempio «{example}»)",
        "Notion database `{database}`: column `{header}` stays text: {others} of {total} values are not a Notion date (such as `{example}`)",
    ),
];

/// I gruppi di frasi: questo modulo tiene le comuni, ogni importatore con
/// frasi sue le dichiara accanto a chi le dice (`PHRASES` del suo modulo).
const GROUPS: &[&[Phrase]] = &[
    COMMON,
    crate::airtable::PHRASES,
    crate::bundle::PHRASES,
    crate::connectors::PHRASES,
    crate::csv::PHRASES,
    crate::enex::PHRASES,
    crate::export_html::PHRASES,
    crate::html::PHRASES,
    crate::json_import::PHRASES,
    crate::keep::PHRASES,
    crate::outline::PHRASES,
    crate::source_errors::PHRASES,
    crate::text::PHRASES,
    crate::tomboy::PHRASES,
    crate::xml_generic::PHRASES,
];

/// Tutte le frasi del rapporto, gruppo dopo gruppo.
pub fn phrases() -> impl Iterator<Item = &'static Phrase> {
    GROUPS.iter().flat_map(|group| group.iter())
}

/// Il catalogo, una voce per lingua.
pub fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in phrases() {
        it = it.with(*key, *italian);
        en = en.with(*key, *english);
    }
    vec![it, en]
}

/// Il catalogo costruito una volta: ogni riga del rapporto ci scrive il suo
/// ripiego.
fn cached() -> &'static [StringCatalog] {
    static CATALOG: OnceLock<Vec<StringCatalog>> = OnceLock::new();
    CATALOG.get_or_init(catalog)
}

/// Una frase del catalogo con i suoi argomenti, per chi la porta fino al
/// rapporto (gli avvisi di un convertitore, prima di sapere a quale voce si
/// riferiscono).
pub(crate) fn message(key: &str, args: Vec<Arg>) -> Message {
    debug_assert!(
        phrases().any(|(k, _, _)| *k == key),
        "la chiave {key} non è nel catalogo del rapporto"
    );
    Message {
        key: key.to_string(),
        args,
    }
}

/// La frase in inglese: il ripiego per chi non conosce la chiave.
pub(crate) fn english(said: &Message) -> String {
    let locale = Locale {
        language: FALLBACK_LOCALE.to_string(),
        ..Locale::default()
    };
    Strings::new(cached(), FALLBACK_LOCALE, &locale).render(&Text::Message(said.clone()))
}

/// La riga del rapporto per una frase: la chiave in `text`, l'inglese in
/// `message`.
pub(crate) fn note(level: NoteLevel, said: Message) -> TransferNote {
    TransferNote {
        level,
        ..TransferNote::info(english(&said)).said(said)
    }
}

/// Un avviso: [`note`] con [`NoteLevel::Warning`].
pub(crate) fn warning(key: &str, args: Vec<Arg>) -> TransferNote {
    note(NoteLevel::Warning, message(key, args))
}

/// Un'informazione: [`note`] con [`NoteLevel::Info`].
pub(crate) fn info(key: &str, args: Vec<Arg>) -> TransferNote {
    note(NoteLevel::Info, message(key, args))
}

/// Il dettaglio di un errore, come argomento: la frase che porta, senza il
/// prefisso inglese della variante che `to_string` aggiungerebbe. Una chiave
/// che nessuno qui sa risolvere resta la chiave, onesta e cercabile.
pub(crate) fn reason(error: &PluginError) -> Arg {
    let detail =
        crate::source_errors::known(error).map_or_else(|| error.message().to_string(), english);
    Arg::text("reason", detail)
}

/// Ciò che il rapporto dice di un'operazione fallita: la frase dell'errore
/// quando ne ha una nel catalogo, che si legge nella lingua di chi guarda,
/// altrimenti [`FAILED`] con il dettaglio. Una frase non si annida in un'altra:
/// un argomento è testo già scritto, e resterebbe in una lingua sola.
pub(crate) fn failure(error: &PluginError) -> Message {
    match crate::source_errors::known(error) {
        Some(said) => said.clone(),
        None => message(FAILED, vec![reason(error)]),
    }
}

/// Un'operazione su una voce fallita, come avviso.
pub(crate) fn failed(error: &PluginError) -> TransferNote {
    note(NoteLevel::Warning, failure(error))
}

/// L'esito di una voce fallita. Il contratto porta una stringa e non una
/// chiave: è lo stesso inglese della riga di [`failed`], e da lì il client
/// ritrova la frase nella lingua di chi guarda.
pub(crate) fn outcome(error: &PluginError) -> ImportOutcome {
    ImportOutcome::Failed(match crate::source_errors::known(error) {
        Some(said) => english(said),
        None => error.to_string(),
    })
}

/// Un numero come argomento: le quantità del rapporto stanno tutte in un
/// `i64`, e una che non ci stesse si legge come il massimo.
pub(crate) fn count(name: &str, value: usize) -> Arg {
    TransferNote::count(name, value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn every_key_is_unique_prefixed_and_in_both_languages() {
        let mut seen = BTreeSet::new();
        for (key, italian, english) in phrases() {
            assert!(key.starts_with("transfer."), "{key}");
            assert!(seen.insert(*key), "{key} due volte");
            assert!(
                !italian.trim().is_empty() && !english.trim().is_empty(),
                "{key}"
            );
            assert_eq!(
                placeholders(italian),
                placeholders(english),
                "{key}: le due lingue usano gli stessi argomenti"
            );
        }
    }

    #[test]
    fn a_note_carries_the_key_and_the_english_fallback() {
        let note = warning(
            ARCHIVE_DATABASE_ROWS_LEFT_OUT,
            vec![count("limit", 10_000), count("rows", 2)],
        );
        assert_eq!(note.level, NoteLevel::Warning);
        assert_eq!(
            note.message,
            "stopped after 10000 notes; 2 rows of this database stay only in its CSV"
        );
        let said = note.text.expect("la chiave");
        assert_eq!(said.key, ARCHIVE_DATABASE_ROWS_LEFT_OUT);
        assert_eq!(said.arg("rows"), Some(&fub_abi::text::ArgValue::Int(2)));
    }

    #[test]
    fn a_failure_keeps_the_detail_without_the_variant_prefix() {
        let note = failed(&PluginError::BadArgs("entry `a` is not UTF-8 text".into()));
        assert_eq!(note.message, "Failed: entry `a` is not UTF-8 text");
        assert_eq!(note.text.unwrap().key, FAILED);
    }

    fn placeholders(template: &str) -> BTreeSet<String> {
        let mut out = BTreeSet::new();
        let mut rest = template.replace("{{", "").replace("}}", "");
        while let Some(start) = rest.find('{') {
            let Some(len) = rest[start..].find('}') else {
                break;
            };
            out.insert(rest[start + 1..start + len].to_string());
            rest = rest[start + len + 1..].to_string();
        }
        out
    }
}
