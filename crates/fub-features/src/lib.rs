//! # fub-features
//!
//! Feature ufficiali come codice nativo: implementano gli **stessi trait** che
//! useranno i plugin di terzi a M5, senza sandbox e senza serializzazione.
//!
//! - [`backlinks`] — il pannello backlink come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): si prende documento
//!   attivo e riferimenti dall'[`HostApi`](fub_abi::traits::HostApi), come un
//!   plugin (M2).
//! - [`outline`] — struttura e note a piè di pagina dallo stesso
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): heading via
//!   `IndexQuery::Outline`, note dalla sorgente parsata (M2).
//! - [`tags`] — il pannello tag come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): aggrega i tag del vault
//!   via `IndexQuery::Tags`, click→ricerca (M2).
//! - [`stats`] — il pannello statistiche come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): parole, caratteri,
//!   selezione e tempo di lettura dal **contesto di sessione** (M2, decisione 0007).
//! - [`trash`] — il cestino come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): elenca `list_trash` e
//!   agisce con i comandi `trash.restore` e `trash.empty` del registro, senza
//!   una capacità sua (§1.2).
//! - [`graph`] — la vista a grafo come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): nodi e archi dal canale
//!   dati, disegnati dalla shell dentro un [`UiKind::Custom`](fub_abi::ui::UiKind::Custom)
//!   sulla superficie principale — la prima view di questo repo che dichiari
//!   `ViewSurface::Main` (§3.3).
//! - [`search`] — [`IndexProvider`](fub_abi::traits::IndexProvider) full-text
//!   su tantivy, persistente e incrementale (M2).
//! - [`commands`] — i comandi ufficiali come
//!   [`CommandProvider`](fub_abi::traits::CommandProvider): cerca, wikilink
//!   sulla selezione, sostituzione in blocco con anteprima del piano (decisione 0009,
//!   decisione 0010).
//! - [`blocks`] — le sintassi e i renderer ufficiali come
//!   [`SyntaxRule`](fub_abi::custom::SyntaxRule) e
//!   [`CustomRenderer`](fub_abi::custom::CustomRenderer): diagrammi, formule
//!   ed evidenziato entrano **senza toccare il provider markdown** (decisione 0017).
//! - [`versioning`] — snapshot per-file del vault come
//!   [`EventHandler`](fub_abi::traits::EventHandler): il dogfooding più
//!   completo del contratto, perché usa solo ciò che avrà un plugin di terzi.
//! - [`formatting`] — la barra di formattazione come
//!   [`CommandProvider`](fub_abi::traits::CommandProvider): un pulsante per
//!   azione dell'editor, offerto in
//!   [`CommandSurface::Toolbar`](fub_abi::command::CommandSurface::Toolbar);
//!   la modifica la esegue la superficie che scrive.
//! - `draw` — i disegni: il comando «Nuovo disegno», che ne scrive uno vuoto
//!   con il provider del formato, da un modello o da un disegno del vault, e
//!   lo apre, il comando «Annota il PDF», che apre (e se serve crea) le
//!   annotazioni `.pdf.fubann` accanto a un PDF, e l'export in PNG, JPEG, SVG
//!   e PDF come quattro
//!   [`ExportProvider`](fub_abi::transfer::ExportProvider), con `resvg` e
//!   `svg2pdf`: del disegno intero, di alcune tavole o degli oggetti scelti,
//!   nessuna risorsa oltre al documento e alle sue immagini, i soli caratteri
//!   di Fub; e le impostazioni dell'editor (livello, parti del Personalizzato,
//!   cartella dei modelli, suggerimenti).
//!   Fuori dal `default`, dietro la cargo feature `draw`.
//! - `pdf_export` — l'esportazione delle note in PDF (ADR 0247): il PDF
//!   scritto dagli elenchi di pagina che la vista misura, con testo vero,
//!   caratteri incorporati in sotto-insieme, vettori, immagini, collegamenti e
//!   segnalibri, e il comando `pdf.write_pages` che lo scrive nel vault con un
//!   lavoro annullabile. Fuori dal `default`, dietro la cargo feature `draw`,
//!   da cui prende i caratteri.
//! - [`lavagna`] — la lavagna: il comando `canvas.apply`, che porta in un
//!   file `.canvas` una lista di operazioni del nucleo (`fub-canvas-core`)
//!   come una modifica sola, con anteprima e annulla.
//! - [`tasks`] — i compiti del vault come
//!   [`ViewProvider`](fub_abi::traits::ViewProvider): i compiti aperti di tutte
//!   le note, raggruppati per scadenza, con la spunta che passa dal comando
//!   `note.task.toggle`. Le note le trova `query_index`, dietro la feature
//!   `tasks`, che accende `search`.
//! - [`inventory`] — l'elenco delle feature qui sopra, e non una descrizione di
//!   esso: è da qui che `fub_host::mount` le monta, quindi una feature fuori
//!   dall'elenco semplicemente non c'è. Le view ne sono un sottoinsieme
//!   derivato, non una seconda tabella (§16.7).
//! - [`componenti`] — la mappa dei componenti: una riga per ogni feature
//!   ufficiale e per ogni altro componente dell'app, dietro la sua cargo
//!   feature, da cui `fub_host::mount` prende `uses`, `kind`, `group` e `ui`
//!   dei manifest.

#[cfg(feature = "backlinks")]
pub mod backlinks;
#[cfg(feature = "backup")]
pub mod backup;
#[cfg(feature = "base")]
pub mod base;
#[cfg(feature = "blocks")]
pub mod blocks;
#[cfg(feature = "commands")]
pub mod commands;
pub mod componenti;
#[cfg(feature = "dashboard")]
pub mod dashboard;
#[cfg(feature = "draw")]
pub mod draw;
// I compiti che scadono in un giorno o in un intervallo: calendario e Scrivania.
#[cfg(any(feature = "template", feature = "dashboard"))]
#[allow(dead_code)]
mod due_tasks;
// Le regole del nome e della cartella della giornaliera: condivise fra `template` e `dashboard`.
#[cfg(any(feature = "template", feature = "dashboard"))]
#[allow(dead_code)]
mod daily_note;
// La griglia del mese coi compiti: condivisa fra il calendario (`template`) e la Scrivania (`dashboard`).
#[cfg(any(feature = "template", feature = "dashboard"))]
#[allow(dead_code)]
mod calendar_grid;
// Il singolare e il plurale di un conto: lo usano le viste che dicono quante
// righe restano fuori; non nomina nessuna feature.
#[allow(dead_code)]
mod counted;
// Ogni feature ne usa una parte, e una build parziale lascia spento il resto.
#[allow(dead_code)]
mod formats;
#[cfg(feature = "formatting")]
pub mod formatting;
// Dove stanno i link delle proprietà: li riscrivono la rinomina di una nota,
// quella di un titolo e l'unione.
#[cfg(any(feature = "commands", feature = "outline", feature = "template"))]
mod frontmatter_links;
// Quali link delle proprietà arrivano a una nota, e il nome nuovo da scriverci.
#[cfg(any(feature = "commands", feature = "template"))]
#[allow(dead_code)]
mod property_links;
// Il frontmatter nella sorgente (dove finisce, quali righe sono di quale
// chiave): lo usano proprietà, tag, link rinominati e modelli.
#[cfg(any(
    feature = "commands",
    feature = "outline",
    feature = "properties",
    feature = "tags",
    feature = "template",
    feature = "draw"
))]
#[allow(dead_code)]
mod frontmatter;
// I link e le note a piè di pagina di un testo che cambia nota: «Sposta in…»,
// l'estrazione, l'unione e il passaggio fra una nota e una lavagna; il pannello
// delle note a piè di pagina usa le stesse.
#[cfg(any(
    feature = "commands",
    feature = "template",
    feature = "outline",
    feature = "lavagna"
))]
#[allow(dead_code)]
mod carried;
#[cfg(any(
    feature = "commands",
    feature = "template",
    feature = "outline",
    feature = "lavagna"
))]
#[allow(dead_code)]
mod footnotes;
#[cfg(feature = "graph")]
pub mod graph;
pub mod inventory;
#[cfg(feature = "lavagna")]
pub mod lavagna;
// Un file che nasce da un comando, col suo nome: disegni, annotazioni di un
// PDF, lavagne e Basi; non nomina nessuna feature.
#[cfg(any(feature = "draw", feature = "lavagna", feature = "base"))]
#[allow(dead_code)]
mod new_names;
// Le righe intere di una nota e ciò che si toglie quando un blocco la lascia:
// le usano i comandi sui blocchi e la lavagna; non nomina nessuna feature.
#[cfg(any(
    feature = "commands",
    feature = "lavagna",
    feature = "template",
    feature = "outline"
))]
#[allow(dead_code)]
mod source_lines;
// I tipi di nota: i modelli ne creano le note, le proprietà ne cambiano il
// tipo e dicono quando manca. Ognuna ne usa una parte.
// Anche il PDF delle note (coi disegni) li legge: il profilo predefinito per
// tipo.
#[cfg(any(feature = "template", feature = "properties", feature = "draw"))]
#[allow(dead_code)]
mod note_types;
#[cfg(feature = "outline")]
pub mod outline;
// La prova del motore del PDF delle note (ADR 0247), coi disegni.
#[cfg(feature = "draw")]
pub mod pdf_export;
#[cfg(feature = "proof")]
pub mod proof;
// I nomi dei tipi di proprietà, una tavola sola per il core e per la shell.
#[cfg(feature = "properties")]
pub mod properties;
pub mod property_kinds;
#[cfg(feature = "queries")]
pub mod queries;
#[cfg(feature = "search")]
pub mod search;
#[cfg(feature = "stats")]
pub mod stats;
#[cfg(feature = "tags")]
pub mod tags;
#[cfg(feature = "tasks")]
pub mod tasks;
#[cfg(feature = "template")]
pub mod template;
#[cfg(feature = "trash")]
pub mod trash;
#[cfg(feature = "versioning")]
pub mod versioning;
// Un errore detto dentro la frase di un altro: nella lingua della persona, mai
// la sua forma tecnica; non nomina nessuna feature.
#[cfg(any(
    test,
    feature = "commands",
    feature = "template",
    feature = "versioning"
))]
#[allow(dead_code)]
mod refusal;
// La regola delle parole: la usano le statistiche (contare) e il versioning
// (il conto fra due versioni); non nomina nessuna feature.
#[cfg(any(feature = "stats", feature = "versioning"))]
#[allow(dead_code)]
mod words;

#[cfg(feature = "backlinks")]
pub use backlinks::{
    build_backlinks_view, BacklinksView, MentionCommands, BACKLINKS_ID, BACKLINKS_STATUS_VIEW,
    BACKLINKS_VIEW, MENTION_LINK,
};
#[cfg(feature = "backup")]
pub use backup::{
    BackupCommands, BackupView, BACKUP_ATTACHMENTS_KEY, BACKUP_ID, BACKUP_KEEP_KEY, BACKUP_VIEW,
    VAULT_BACKUP, VAULT_BACKUP_RESTORE,
};
#[cfg(feature = "base")]
pub use base::{BaseIndex, BASE_ID};
#[cfg(feature = "blocks")]
pub use blocks::{
    CommentRule, DiagramRenderer, DiagramRule, HighlightRule, MathRenderer, MathRule, BLOCKS_ID,
    COMMENTS_RULE, DIAGRAMS_RULE, DIAGRAM_NS, DIAGRAM_RENDERER, HIGHLIGHT_RULE, MATH_RENDERER,
    MATH_RULE,
};
#[cfg(all(feature = "commands", feature = "xlsx"))]
pub use commands::NOTE_TABLE_SHEET;
#[cfg(feature = "commands")]
pub use commands::{
    occurrences, CoreCommands, COMMANDS_ID, FOLDER_RENAME, FOLDER_TRASH, NOTES_BLOCK_MOVE,
    NOTES_BLOCK_SYNC, NOTES_CREATE, NOTES_DUPLICATE, NOTES_FOLDER_PAGE, NOTES_MOVE, NOTES_RENAME,
    NOTES_SUBPAGE, NOTES_TASK_TOGGLE, NOTES_TRASH, SEARCH_OPEN, SELECTION_WIKILINK,
    SETTINGS_EXPORT, SETTINGS_IMPORT, SETTINGS_NS, SETTINGS_RESET, SETTINGS_SET, TRASH_EMPTY,
    TRASH_RESTORE, VAULT_ARCHIVE, VAULT_REPLACE, VAULT_UNDO,
};
#[cfg(feature = "dashboard")]
pub use dashboard::{
    DashboardView, DASHBOARD_ID, DASHBOARD_VIEW, DESK_BASE_KEY, DESK_TILES_KEY, DESK_TILE_NS,
    DESK_VIEW,
};
#[cfg(feature = "draw")]
pub use draw::{
    AnnotatedPdfExport, DrawCommands, DrawioExport, ExcalidrawExport, JpegExport, PdfExport,
    PngExport, RedactedPdfExport, SvgExport, DRAWING_CREATE, DRAW_ANNOTATED_PDF, DRAW_DRAWIO,
    DRAW_ENGINE_PREFS_KEY, DRAW_ENGINE_PREFS_VERSION, DRAW_EXCALIDRAW, DRAW_ID, DRAW_JPEG,
    DRAW_KEYS_KEY, DRAW_PDF, DRAW_PNG, DRAW_REDACTED_PDF, DRAW_SUGGESTIONS_KEY, DRAW_SVG,
    DRAW_TEMPLATES_DEFAULT, DRAW_TEMPLATES_KEY, DRAW_TOOLBAR_KEY, DRAW_WORKSPACES,
    DRAW_WORKSPACES_KEY, DRAW_WORKSPACE_KEY, PDF_ANNOTATE,
};
#[cfg(feature = "formatting")]
pub use formatting::{FormattingCommands, FORMATTING_ID};
#[cfg(feature = "graph")]
pub use graph::{
    GraphCommands, GraphView, GRAPH_ID, GRAPH_LOCAL_NS, GRAPH_LOCAL_VIEW, GRAPH_NS, GRAPH_OPEN,
    GRAPH_VIEW,
};
pub use inventory::{
    every_official_feature, every_official_view, HostWiring, Jobs, OfficialFeature,
};
#[cfg(feature = "lavagna")]
pub use lavagna::{LavagnaCommands, CANVAS_APPLY, LAVAGNA_ID, LAVAGNA_NS};
#[cfg(feature = "outline")]
pub use outline::{
    build_outline_view, OutlineCommands, OutlineView, FOOTNOTES_VIEW, HEADING_RENAME, OUTLINE_ID,
    OUTLINE_VIEW,
};
#[cfg(feature = "proof")]
pub use proof::{ProofCommands, ProofIndex, PROOF_ID, WORDS_KEY, WORD_ADD, WORD_REMOVE};
#[cfg(feature = "properties")]
pub use properties::{
    PropertiesCommands, PropertiesView, GLOBAL_PROPERTIES_VIEW, NOTES_ALIAS_ADD,
    NOTES_PROPERTIES_CLEAR, NOTES_PROPERTY_REMOVE, NOTES_PROPERTY_SET, NOTES_TYPE_GET,
    NOTES_TYPE_LIST, NOTES_TYPE_SET, NOTE_TYPES_NS, NOTE_TYPE_PAGE_VIEW, PROPERTIES_ID,
    PROPERTIES_STATUS_VIEW, PROPERTIES_VIEW, PROPERTY_KEYS_MIGRATE, PROPERTY_KEY_DELETE,
    PROPERTY_KEY_RENAME, PROPERTY_OPTION_SET, PROPERTY_TARGET_SET, PROPERTY_TYPES_RESTORE,
    PROPERTY_TYPE_SET,
};
#[cfg(feature = "queries")]
pub use queries::{
    QueriesCommands, QueriesView, COLLECTIONS_VIEW, QUERIES_DELETE, QUERIES_ID, QUERIES_RUN,
    QUERIES_SAVE, QUERIES_VIEW,
};
#[cfg(feature = "search")]
pub use search::{SearchIndex, SEARCH_ID};
#[cfg(feature = "stats")]
pub use stats::{
    build_document_counts, build_stats_view, count, reading_minutes, StatsView, TextStats,
    STATS_DOCUMENT_VIEW, STATS_ID, STATS_VIEW,
};
#[cfg(feature = "tags")]
pub use tags::{build_tags_view, TagCommands, TagPanelView, TAGS_ID, TAGS_VIEW, TAG_RENAME};
#[cfg(feature = "tasks")]
pub use tasks::{TasksView, TASKS_ID, TASKS_QUERY_VIEW, TASKS_VIEW};
#[cfg(feature = "template")]
pub use template::{
    TemplateCommands, TemplateView, CLOCK_12, CLOCK_24, CLOCK_DATETIME, CLOCK_TIME,
    DAILY_FOLDER_KEY, DAILY_TEMPLATE_KEY, DATE_FORMAT_KEY, ISO_DATE, NOTES_DAILY, NOTES_EXTRACT,
    NOTES_FROM_TEMPLATE, NOTES_FROM_TYPE, NOTES_INSERT_DATETIME, NOTES_INSERT_TEMPLATE,
    NOTES_MERGE, NOTES_RANDOM, NOTES_UNIQUE, TEMPLATES_FOLDER_DEFAULT, TEMPLATES_FOLDER_KEY,
    TEMPLATE_ID, TEMPLATE_VIEW, TIME_FORMAT_KEY,
};
#[cfg(feature = "trash")]
pub use trash::{TrashView, TRASH_ID, TRASH_VIEW};
#[cfg(feature = "versioning")]
pub use versioning::{VersionRef, VersionStore, VersioningHandler, WordDelta, VERSIONING_ID};

// I documenti di un indice che **non tiene niente per documento**: la base,
// il disegno e il correttore rispondono a domande che non leggono le note
// consegnate, quindi «ce l'ho» è vero per ogni documento mostrato, e solo per
// quelli. Il filtro sta in ciascuno dei tre (i moduli di feature non si parlano,
// `tests/independent_modules.rs`); la prova comune è qui sotto, la riapertura
// senza riletture la presidia `crates/fub-host/tests/warm_reopening.rs`.
#[cfg(all(test, feature = "base", feature = "proof"))]
mod nothing_kept_tests {
    use fub_abi::edit::Revision;
    use fub_abi::traits::{EntryKind, IndexProvider, VaultEntry};
    use fub_abi::DocId;
    use fub_sdk::testing::conformance::up_to_date_only_reported_what_it_saw;

    fn entry(id: &str, kind: EntryKind, fingerprint: Option<&str>) -> VaultEntry {
        VaultEntry {
            id: DocId::new(id),
            kind,
            size: 3,
            mtime: 1,
            fingerprint: fingerprint.map(Revision::new),
        }
    }

    /// Base, disegno e correttore dicono di avere ogni documento mostrato,
    /// anche senza impronta, e niente di ciò che non è un documento.
    #[test]
    fn indexes_without_per_document_state_have_every_document_shown() {
        #[allow(unused_mut)]
        let mut indexes: Vec<(&str, Box<dyn IndexProvider>)> = vec![
            ("base", Box::new(crate::BaseIndex::new())),
            ("proof", Box::new(crate::ProofIndex::bundled_only())),
        ];
        #[cfg(feature = "draw")]
        indexes.push(("draw", Box::new(crate::draw::DrawIndex)));
        let shown = [
            entry("a.md", EntryKind::Document, Some("sha256:a")),
            entry("b.fubase", EntryKind::Document, None),
            entry("c.png", EntryKind::Asset, None),
        ];
        for (name, index) in &indexes {
            up_to_date_only_reported_what_it_saw(index.as_ref());
            let current = index.up_to_date(&shown);
            assert_eq!(
                current,
                vec![DocId::new("a.md"), DocId::new("b.fubase")],
                "{name}"
            );
        }
    }
}
