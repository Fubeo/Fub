//! I disegni nel vault (bundle `fub.draw`): il comando che ne fa nascere uno,
//! l'export in PNG, JPEG, SVG, PDF, Excalidraw e draw.io, e le impostazioni
//! dell'editor.
//!
//! Il comando «Nuovo disegno» è nel modulo [`create`]: un disegno nasce vuoto
//! dal provider del formato, da un modello distribuito con Fub o da un disegno
//! del vault, con un nome libero, e si apre. Il comando «Annota
//! il PDF» è nel modulo [`annotate`]: apre le annotazioni di un PDF, il file
//! `.pdf.fubann` accanto, e le fa nascere dal provider `fubann` se non ci sono.
//!
//! L'export sono sei [`ExportProvider`], uno per formato, che leggono il
//! disegno nello stesso modo. Le opzioni della richiesta ([`choice`]) dicono
//! che cosa esce: il disegno intero, alcune tavole o gli oggetti scelti, con
//! la carta o senza, e per il PDF su che pagina di stampa. Il disegno intero
//! con la carta sono i byte del documento; il resto è la derivazione di
//! `fub_scene::export`, la stessa che il client fa per l'anteprima. Il testo
//! passa da `usvg`, che ne fa un albero, e da lì `resvg` rasterizza il PNG e
//! il JPEG e `svg2pdf` scrive il PDF vettoriale, sulla carta, con
//! l'abbondanza e i segni chiesti ([`fub_scene::export::print`]); l'SVG è il
//! testo stesso, ripulito per il web. Excalidraw e draw.io leggono la scena
//! e l'albero insieme, e ne fanno le forme dei due programmi ([`interop`]).
//! Un disegno è
//! un documento del formato `svg`; gli altri documenti della selezione si
//! saltano, e il log dice quanti.
//!
//! Le annotazioni di un PDF hanno due export loro, nel modulo [`annotated`]:
//! il PDF annotato, cioè l'originale con le annotazioni sopra, e il PDF
//! redatto, dove ciò che le coperture nascondono non c'è più. Il disegno di
//! ogni pagina passa dalle stesse opzioni di `usvg` e dai caratteri di Fub,
//! senza le immagini e i caratteri del vault, che l'editor delle annotazioni
//! non mostra.
//!
//! # Niente oltre al documento, alle sue immagini e ai suoi caratteri
//!
//! Un SVG può nominare altre risorse: un'immagine per path (`foto/mare.png`),
//! per URL o per `file:`, un `<use>` che punta a un altro file, un `@import` in
//! un `<style>`. L'export ne segue una specie sola, le immagini del vault, e
//! non per una regola che qualcuno deve ricordarsi di applicare: le opzioni di
//! `usvg` costruite da [`options`] non hanno un modo di seguire le altre.
//!
//! - Un'immagine **dentro** il documento si carica come `data:` URI di un
//!   formato raster (PNG, JPEG, GIF o WebP), riconosciuto dai byte e non dal
//!   tipo dichiarato. Un SVG incorporato come `data:` resta fuori: il
//!   risolutore accetta solo raster.
//! - Un'immagine **del vault** si carica dal vault ([`VaultImages`]): un
//!   `href` senza schema è un percorso, come per il client, che si risolve dal
//!   disegno come un collegamento, e i byte li dà l'host. Valgono le regole del
//!   `data:`, e un disegno porta al più 64 MiB di immagini del vault. Il
//!   confine è il vault: l'host non legge fuori, e un percorso che esce dalla
//!   radice non porta a niente.
//! - Ogni altro riferimento a un'immagine passa dal risolutore delle stringhe,
//!   che non apre niente e lo annota. Il log dell'export lo riporta, come ogni
//!   immagine del vault rimasta fuori.
//! - `resources_dir` è `None`. `usvg` non risolve `<use>` verso altri file e
//!   non segue `@import` né `@font-face`, e `roxmltree` non espande le entità
//!   esterne di una DTD.
//! - I caratteri sono quelli di Fub, incorporati nel binario ([`FACES`] e i
//!   file variabili da cui si fissano gli altri pesi), e quelli del vault, che
//!   dà l'host come le immagini ([`typefaces`]): niente caratteri di sistema,
//!   quindi lo stesso disegno, con lo stesso vault, esce uguale su ogni
//!   macchina. Il database si costruisce soltanto da quei byte. `fontdb`
//!   saprebbe leggere anche dal disco, perché `svg2pdf` lo prende con le
//!   feature di serie e le feature di Cargo si sommano, ma nessuno glielo
//!   chiede: `resvg` è compilato senza `system-fonts`, e il database non passa
//!   mai da `load_system_fonts`.
//!
//! È la regola con cui la webview mostra un SVG dentro un `<img>`, dove la rete
//! e i file del computer non si caricano, con le immagini e i caratteri del
//! vault in più: del disegno fanno parte quanto quelle incorporate. E i
//! caratteri, qui, sono quelli veri.
//!
//! # Lo stesso disegno, gli stessi byte
//!
//! Due export dello stesso disegno producono gli stessi byte. Il PNG e il JPEG
//! non portano date. Il PDF le date non le ha nemmeno, ma `svg2pdf` scrive i
//! caratteri e le risorse nell'ordine di due `HashMap`, quindi con due
//! caratteri in un disegno la numerazione degli oggetti cambia da un export
//! all'altro. Il modulo [`pdf`] rilegge il pezzo prodotto da `svg2pdf`, ordina
//! le chiavi dei dizionari e rinumera gli oggetti nell'ordine in cui si
//! raggiungono dalla radice: lo stesso albero dà sempre lo stesso file.
//!
//! # Le impostazioni
//!
//! [`settings`] dichiara sei chiavi, nel gruppo «Disegni»: lo spazio di
//! lavoro e gli strumenti della colonna, il livello e le parti del
//! Personalizzato delle versioni precedenti, la cartella dei modelli del
//! vault e i suggerimenti brevi. Le prime quattro le legge l'editor, che le
//! segue dal vivo, e le due vecchie servono soltanto a dedurre le nuove; la
//! cartella la legge «Nuovo disegno»; i suggerimenti li scrive la casella
//! «Non mostrare più suggerimenti». La cartella delle librerie di simboli
//! (`draw.symbols`) se n'è andata col pannello «Simboli» (decisione 0231):
//! il valore che un vault ne porta resta nel file senza che nessuno lo legga.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, BufWriter, Write};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocId, Inline, LinkTarget};
use fub_abi::rules::media::mime_of;
use fub_abi::rules::path::strip_ext;
use fub_abi::settings::{SettingKind, SettingSpec};
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{FolderScope, IndexQuery, IndexResult, ReadApi};
use fub_abi::transfer::{
    ArtifactHandle, ArtifactSink, ExportProvider, ExportReport, ExportRequest, ExportTarget,
    NoteLevel, TransferNote, PLUGIN_EXPORT_LIMIT,
};
use fub_abi::ui::UiOption;
use fub_format_svg::FORMAT_ID;
use fub_scene::export::print::{self, Setup};
use fub_scene::export::{
    clean, embed_images, measure, Board, DeriveError, Scope, Size, Source, AREA_MAX, SIDE_MAX,
};
use image::codecs::jpeg::{JpegEncoder, PixelDensity};
use image::{GenericImageView, Rgb};
use resvg::tiny_skia::{Pixmap, Transform};
use resvg::usvg::{self, fontdb, ImageHrefResolver, ImageKind, Node, Tree};

mod annotate;
mod annotated;
mod choice;
mod create;
mod fonts;
mod index;
mod interop;
mod phrases;
mod templates;
mod typefaces;

pub use annotate::PDF_ANNOTATE;
pub use annotated::{AnnotatedPdfExport, RedactedPdfExport, DRAW_ANNOTATED_PDF, DRAW_REDACTED_PDF};
pub use create::{DrawCommands, DRAWING_CREATE};
pub use index::DrawIndex;

use choice::{
    board_label, print_setup, raster_size, Choice, Names, Part, EXPORTED_SUFFIX, E_BOARD, E_OBJECT,
    E_ONE_DRAWING,
};
use phrases::{counted, not_utf8, unreadable, Reason};
use typefaces::{Typefaces, VaultFonts};

/// Le frasi che un rapporto d'export di un disegno può portare come chiave
/// (chiave, italiano, inglese): da qui esce il catalogo del client.
pub fn transfer_phrases(
) -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str)> {
    phrases::PHRASES.iter().chain(annotated::ERRORS)
}

/// Id del componente.
pub const DRAW_ID: &str = "fub.draw";
/// La destinazione PNG: un'immagine per disegno, per tavola o per selezione.
pub const DRAW_PNG: &str = "draw.png";
/// La destinazione JPEG: la stessa immagine del PNG, posata sul bianco.
pub const DRAW_JPEG: &str = "draw.jpeg";
/// La destinazione SVG: il testo del disegno ripulito per il web.
pub const DRAW_SVG: &str = "draw.svg";
/// La destinazione PDF: un file vettoriale per disegno, una pagina per tavola.
pub const DRAW_PDF: &str = "draw.pdf";
/// La destinazione Excalidraw: un file `.excalidraw` per disegno, con le
/// forme che Excalidraw modifica e il resto come immagine.
pub const DRAW_EXCALIDRAW: &str = "draw.excalidraw";
/// La destinazione draw.io: un file `.drawio` per disegno, una pagina per
/// tavola.
pub const DRAW_DRAWIO: &str = "draw.drawio";

/// L'impostazione dello spazio di lavoro dell'editor: un id. Il valore è un
/// testo e non una scelta fra valori fissi, perché uno spazio salvato
/// (`DRAW_WORKSPACES_KEY`) non è un valore che lo schema conosce, e il kernel
/// scarterebbe una scelta fuori dall'elenco. Un id che nessuno conosce vale
/// Completo (il client lo legge così, `editors/spatial/preferences.ts`).
pub const DRAW_WORKSPACE_KEY: &str = "draw.workspace";
/// Gli spazi di serie, il primo è quello di serie. I primi due sono quelli
/// dell'editor (`Workspace` in `tools/registry.ts`, Completo e Semplice); gli
/// otto dopo sono i preset del Disegno completo (`completo/spazi.ts`), nell'ordine
/// del menu. Il test del client `editors/spatial/draw-settings-mirror.test.ts`
/// li confronta.
pub const DRAW_WORKSPACES: [&str; 10] = [
    "full",
    "simple",
    "completo-classico",
    "automazione",
    "impaginazione",
    "pittura",
    "ricalco",
    "stampa-e-prova",
    "tipografia",
    "web",
];
/// Gli spazi di lavoro salvati dall'utente: un elenco di stringhe JSON, una per
/// spazio, ciascuna con la sua versione (`"v": 1`). Chi la scrive lascia come
/// stanno le voci che non legge: una voce rotta o di una versione più nuova non
/// si sovrascrive, e non si cancella.
pub const DRAW_WORKSPACES_KEY: &str = "draw.workspaces";
/// L'impostazione degli strumenti della colonna, in ordine: vuota, la colonna
/// di serie. Uno strumento che non c'è resta raggiungibile dai tasti e dalla
/// ricerca dei comandi.
pub const DRAW_TOOLBAR_KEY: &str = "draw.toolbar";
/// L'impostazione della cartella dei modelli del vault.
pub const DRAW_TEMPLATES_KEY: &str = "draw.templates";
/// La cartella dei modelli quando nessuno ha scelto: `Templates`, nella radice.
pub const DRAW_TEMPLATES_DEFAULT: &str = "Templates";
/// Il tratto dei disegni di Excalidraw (`.excalidraw.md`): `hand`, a mano come
/// li disegna Excalidraw, o `clean`, pulito come il resto di Fub. Cambia solo
/// come si guardano: il file non cambia.
pub const DRAW_EXCALIDRAW_STROKE_KEY: &str = "draw.excalidraw-stroke";
/// I tratti, il primo è quello di serie.
pub const DRAW_EXCALIDRAW_STROKES: [&str; 2] = ["hand", "clean"];
/// L'impostazione dei suggerimenti brevi dell'editor.
pub const DRAW_SUGGESTIONS_KEY: &str = "draw.suggestions";
/// I tasti del Disegno completo cambiati dall'utente: un testo JSON con la sua
/// versione, `{"v":1,"insieme":…,"tasti":{"<comando>":"Mod-K"|null}}`; vuoto,
/// i tasti del motore. Lo legge e lo scrive il client
/// (`editors/spatial/completo/tasti-utente.ts`): un valore rotto o di una
/// versione più nuova non si sovrascrive, e una scrittura che non riesce
/// lascia il valore di prima.
pub const DRAW_KEYS_KEY: &str = "draw.keys";
/// Le preferenze del motore del disegno cambiate dall'utente (Impostazioni ›
/// Disegni › «Motore del disegno», `prefs.set` e i preset delle famiglie): un
/// testo JSON con la sua versione, `{"v":1,"prefs":{"<chiave>":<valore>}}`, con
/// le sole chiavi cambiate; vuoto, quelle di serie. Lo legge e lo scrive
/// l'host (`crates/fub-host/src/drawing.rs`): le cartelle del motore non ci
/// sono mai, un valore rotto o di una versione più nuova si legge come può e
/// non si sovrascrive, una scrittura che non riesce lascia il valore di prima.
pub const DRAW_ENGINE_PREFS_KEY: &str = "draw.motore";
/// La versione di [`DRAW_ENGINE_PREFS_KEY`] che questo Fub scrive.
pub const DRAW_ENGINE_PREFS_VERSION: u64 = 1;

/// La densità di riferimento dei pixel CSS: 96 per pollice.
const CSS_DPI: f32 = 96.0;
/// Pixel CSS per millimetro: 96 per pollice, 25,4 millimetri per pollice.
const PX_PER_MM: f64 = print::PT_PER_MM / print::PT_PER_PX;
/// La qualità del JPEG, da 1 a 100: a 90 i bordi dei tratti restano puliti, e
/// il file resta molto più piccolo del PNG di una fotografia.
const JPEG_QUALITY: u8 = 90;
/// I byte per scrittura verso il sink.
const CHUNK: usize = 64 * 1024;
/// Quanti riferimenti esterni il log elenca per disegno; gli altri li conta.
const LISTED: usize = 3;

const E_TARGET: &str = "e_target";
const E_NO_DRAWINGS: &str = "e_no_drawings";
const E_NONE_EXPORTED: &str = "e_none_exported";
const E_WRITE: &str = "e_write";
const S_GROUP: &str = "s_group";
const S_WORKSPACE: &str = "s_workspace";
const S_WORKSPACE_DESC: &str = "s_workspace_desc";
const S_WORKSPACES: &str = "s_workspaces";
const S_WORKSPACES_DESC: &str = "s_workspaces_desc";
const S_TOOLBAR: &str = "s_toolbar";
const S_TOOLBAR_DESC: &str = "s_toolbar_desc";
const S_TEMPLATES: &str = "s_templates";
const S_TEMPLATES_DESC: &str = "s_templates_desc";
const S_SUGGESTIONS: &str = "s_suggestions";
const S_SUGGESTIONS_DESC: &str = "s_suggestions_desc";
const S_KEYS: &str = "s_keys";
const S_KEYS_DESC: &str = "s_keys_desc";
const S_ENGINE_PREFS: &str = "s_engine_prefs";
const S_ENGINE_PREFS_DESC: &str = "s_engine_prefs_desc";
const S_EXCALIDRAW_STROKE: &str = "s_excalidraw_stroke";
const S_EXCALIDRAW_STROKE_DESC: &str = "s_excalidraw_stroke_desc";
const S_EXCALIDRAW_STROKE_HAND: &str = "s_excalidraw_stroke_hand";
const S_EXCALIDRAW_STROKE_CLEAN: &str = "s_excalidraw_stroke_clean";

/// Lo schema delle impostazioni dei disegni.
///
/// - **Lo spazio di lavoro** e **la colonna degli strumenti** sono del
///   **vault**: chi prepara il vault per
///   una classe lo lascia in Semplice. Non `program_writable`. Li scrive anche
///   l'editor, dal menu «Disegno» e da «Personalizza la barra…». Nessuno dei
///   due nasconde una funzione: Semplice offre meno strumenti nella colonna e
///   nella barra, e «Completo» è a un clic. Il livello d'interfaccia e le
///   parti del Personalizzato (`draw.level`, `draw.custom`) non ci sono più
///   (ADR 0231): un vault che li ha li tiene nel suo file, e nessuno li legge.
///   La griglia qui non c'è: è uno stato della vista, e lo ricorda la
///   macchina, senza riscrivere il file del vault a ogni `#`.
/// - **La cartella dei modelli** è del vault: i modelli sono disegni del
///   vault, e viaggiano con lui. `program_writable`, come le cartelle delle
///   giornaliere: è un profilo di vault reversibile, e non tocca la privacy.
///   **La cartella delle librerie di simboli** allo stesso modo: le librerie
///   sono disegni del vault.
/// - **I suggerimenti** sono della **macchina**: spegnerli è una preferenza di
///   chi usa l'editor, non del vault. La scrive la casella «Non mostrare più
///   suggerimenti», quindi dall'interfaccia; non `program_writable`.
/// - **I tasti del Disegno completo** sono della **macchina**, come le altre
///   scorciatoie: sono le mani di chi usa l'editor. Li scrive la sezione
///   «Disegno completo» di Impostazioni › Scorciatoie; non `program_writable`.
/// - **Le preferenze del motore** sono della **macchina**, come i tasti: sono
///   le abitudini di chi disegna (incrementi, guide, unità). Le scrive l'host
///   dopo un comando che le cambia, dalla sezione «Motore del disegno» o
///   dall'editor; non `program_writable`.
pub fn settings() -> Vec<SettingSpec> {
    let [full, ..] = DRAW_WORKSPACES;
    vec![
        SettingSpec::new(
            DRAW_WORKSPACE_KEY,
            Text::key(S_WORKSPACE),
            SettingKind::Text {
                default: full.into(),
            },
        )
        .describing(Text::key(S_WORKSPACE_DESC))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::new(
            DRAW_WORKSPACES_KEY,
            Text::key(S_WORKSPACES),
            SettingKind::List { default: vec![] },
        )
        .describing(Text::key(S_WORKSPACES_DESC))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::new(
            DRAW_TOOLBAR_KEY,
            Text::key(S_TOOLBAR),
            SettingKind::List { default: vec![] },
        )
        .describing(Text::key(S_TOOLBAR_DESC))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::new(
            DRAW_TEMPLATES_KEY,
            Text::key(S_TEMPLATES),
            SettingKind::Text {
                default: DRAW_TEMPLATES_DEFAULT.into(),
            },
        )
        .describing(Text::key(S_TEMPLATES_DESC))
        .grouped(Text::key(S_GROUP))
        .program_writable(),
        SettingSpec::new(
            DRAW_SUGGESTIONS_KEY,
            Text::key(S_SUGGESTIONS),
            SettingKind::Toggle { default: true },
        )
        .describing(Text::key(S_SUGGESTIONS_DESC))
        .grouped(Text::key(S_GROUP))
        .for_machine(),
        SettingSpec::new(
            DRAW_KEYS_KEY,
            Text::key(S_KEYS),
            SettingKind::Text {
                default: String::new(),
            },
        )
        .describing(Text::key(S_KEYS_DESC))
        .grouped(Text::key(S_GROUP))
        .for_machine(),
        SettingSpec::new(
            DRAW_ENGINE_PREFS_KEY,
            Text::key(S_ENGINE_PREFS),
            SettingKind::Text {
                default: String::new(),
            },
        )
        .describing(Text::key(S_ENGINE_PREFS_DESC))
        .grouped(Text::key(S_GROUP))
        .for_machine(),
        SettingSpec::new(
            DRAW_EXCALIDRAW_STROKE_KEY,
            Text::key(S_EXCALIDRAW_STROKE),
            SettingKind::Choice {
                default: DRAW_EXCALIDRAW_STROKES[0].into(),
                options: DRAW_EXCALIDRAW_STROKES
                    .iter()
                    .zip([S_EXCALIDRAW_STROKE_HAND, S_EXCALIDRAW_STROKE_CLEAN])
                    .map(|(value, label)| UiOption::new(*value, Text::key(label)))
                    .collect(),
            },
        )
        .describing(Text::key(S_EXCALIDRAW_STROKE_DESC))
        .grouped(Text::key(S_GROUP))
        .for_machine(),
    ]
}

/// Le stringhe del componente: quelle del comando, delle impostazioni, e
/// dell'export i soli errori, perché le note del log sono testo semplice come
/// quelle degli altri export.
pub fn catalog() -> Vec<StringCatalog> {
    // Le frasi comuni dei formati: fra queste, quelle del documento scritto
    // per nome nei campi «Da» di «Nuovo disegno» e «PDF» di «Annota il PDF».
    crate::formats::speaking(vec![
        choice::in_italian(annotated::in_italian(annotate::in_italian(
            create::in_italian(StringCatalog::new("it")),
        )))
        .with(E_TARGET, "«{target}» non è una destinazione dei disegni.")
        .with(E_NO_DRAWINGS, "Nella selezione non c'è nessun disegno.")
        .with(
            E_NONE_EXPORTED,
            "Non ho esportato nessun disegno: «{doc}» non è riuscito ({reason}).",
        )
        .with(E_WRITE, "Non ho scritto «{path}»: l'immagine non si è potuta comporre. Prova una misura più piccola o un altro formato.")
        .with(S_GROUP, "Disegni")
        .with(S_WORKSPACE, "Spazio di lavoro")
        .with(
            S_WORKSPACE_DESC,
            "Lo spazio scelto dalla banda del disegno: «full» è Completo, con tutto; \
             «simple» è Semplice, con pulsanti grandi per disegnare a mano o col dito. \
             Vale anche uno spazio del Disegno completo o uno salvato. Un nome \
             che non si conosce vale Completo. Vale subito anche per i disegni aperti.",
        )
        .with(S_WORKSPACES, "Spazi di lavoro salvati")
        .with(
            S_WORKSPACES_DESC,
            "Gli spazi che hai salvato dal menu dello spazio di lavoro, con la \
             colonna, la scheda, le sezioni e i righelli. Si scelgono e si \
             gestiscono dalla banda del disegno.",
        )
        .with(S_TOOLBAR, "Strumenti della colonna")
        .with(
            S_TOOLBAR_DESC,
            "Gli strumenti che la colonna dell'editor mostra, in ordine; \
             vuota, quelli di serie. Si sceglie anche da «Personalizza la \
             barra…» nel menu «Disegno».",
        )
        .with(S_TEMPLATES, "Cartella dei modelli")
        .with(
            S_TEMPLATES_DESC,
            "La cartella del vault con i disegni che «Nuovo disegno» offre come \
             modelli, sotto «Dal vault». Se non c'è, il vault non ha modelli \
             suoi: quelli di Fub restano.",
        )
        .with(S_SUGGESTIONS, "Suggerimenti brevi")
        .with(
            S_SUGGESTIONS_DESC,
            "Mostra nell'editor dei disegni brevi suggerimenti su ciò che si può \
             fare in quel momento. Si spengono anche dalla casella «Non mostrare \
             più suggerimenti» che accompagna ognuno, e valgono per questa \
             macchina.",
        )
        .with(S_KEYS, "Tasti del Disegno completo")
        .with(
            S_KEYS_DESC,
            "I tasti dei comandi del Disegno completo cambiati da te, e \
             l'insieme di tasti scelto. Si cambiano in Impostazioni › \
             Scorciatoie, nella sezione «Disegno completo», e valgono per \
             questa macchina.",
        )
        .with(S_ENGINE_PREFS, "Preferenze del motore del disegno")
        .with(
            S_ENGINE_PREFS_DESC,
            "Le preferenze del motore del Disegno completo cambiate da te: \
             incrementi, guide, griglia, unità e i preset salvati. Si cambiano \
             nella sezione «Motore del disegno» qui sotto o dall'editor, e \
             valgono per questa macchina.",
        )
        .with(S_EXCALIDRAW_STROKE, "Tratto dei disegni di Excalidraw")
        .with(
            S_EXCALIDRAW_STROKE_DESC,
            "A mano come li disegna Excalidraw, o pulito come il resto di Fub. \
             Cambia solo come li guardi: il file non cambia. Si sceglie anche \
             dal riquadro dello zoom del disegno.",
        )
        .with(S_EXCALIDRAW_STROKE_HAND, "A mano")
        .with(S_EXCALIDRAW_STROKE_CLEAN, "Pulito"),
        choice::in_english(annotated::in_english(annotate::in_english(
            create::in_english(StringCatalog::new("en")),
        )))
        .with(E_TARGET, "«{target}» is not a drawing export destination.")
        .with(E_NO_DRAWINGS, "The selection contains no drawings.")
        .with(
            E_NONE_EXPORTED,
            "No drawing was exported: «{doc}» failed ({reason}).",
        )
        .with(E_WRITE, "Could not write «{path}»: the image could not be made. Try a smaller size or another format.")
        .with(S_GROUP, "Drawings")
        .with(S_WORKSPACE, "Workspace")
        .with(
            S_WORKSPACE_DESC,
            "The workspace chosen from the drawing's band: «full» is Full, with \
             everything; «simple» is Simple, with large buttons for drawing by \
             hand or with a finger. A workspace of the full drawing or a saved \
             one is valid too. A name that is not known means Full. Takes \
             effect at once, open drawings included.",
        )
        .with(S_WORKSPACES, "Saved workspaces")
        .with(
            S_WORKSPACES_DESC,
            "The workspaces you saved from the workspace menu, with their \
             column, tab, sections and rulers. They are chosen and managed from \
             the drawing's band.",
        )
        .with(S_TOOLBAR, "Tool column")
        .with(
            S_TOOLBAR_DESC,
            "The tools the editor's column shows, in order; empty, the default \
             ones. Also chosen from «Customize the toolbar…» in the «Drawing» \
             menu.",
        )
        .with(S_TEMPLATES, "Templates folder")
        .with(
            S_TEMPLATES_DESC,
            "The vault folder with the drawings that «New drawing» offers as \
             templates, under «From the vault». If it does not exist, the \
             vault has no templates of its own: Fub's stay.",
        )
        .with(S_SUGGESTIONS, "Short tips")
        .with(
            S_SUGGESTIONS_DESC,
            "Shows short tips in the drawing editor about what can be done at \
             that moment. They also turn off from the «Don’t show tips again» box \
             that comes with each one, and apply to this machine.",
        )
        .with(S_KEYS, "Complete drawing keys")
        .with(
            S_KEYS_DESC,
            "The keys of the Complete drawing commands you changed, and the \
             chosen key set. They are changed in Settings › Shortcuts, in the \
             «Complete drawing» section, and apply to this machine.",
        )
        .with(S_ENGINE_PREFS, "Drawing engine preferences")
        .with(
            S_ENGINE_PREFS_DESC,
            "The preferences of the Complete drawing engine you changed: \
             increments, guides, grid, units and the saved presets. They are \
             changed in the «Drawing engine» section below or from the \
             editor, and apply to this machine.",
        )
        .with(S_EXCALIDRAW_STROKE, "Excalidraw drawing stroke")
        .with(
            S_EXCALIDRAW_STROKE_DESC,
            "Hand-drawn as Excalidraw draws them, or clean like the rest of \
             Fub. It only changes how you see them: the file does not change. \
             Also chosen from the zoom box of the drawing.",
        )
        .with(S_EXCALIDRAW_STROKE_HAND, "Hand-drawn")
        .with(S_EXCALIDRAW_STROKE_CLEAN, "Clean"),
    ])
}

/// I provider del bundle: uno per formato dei disegni, e i due PDF delle
/// annotazioni.
pub fn exports() -> Vec<Box<dyn ExportProvider>> {
    vec![
        Box::new(PngExport),
        Box::new(JpegExport),
        Box::new(SvgExport),
        Box::new(PdfExport),
        Box::new(ExcalidrawExport),
        Box::new(DrawioExport),
        Box::new(AnnotatedPdfExport),
        Box::new(RedactedPdfExport),
    ]
}

/// I caratteri di Fub incorporati nel binario, gli stessi dell'export: l'host
/// li dà al motore del disegno (`Servizi::fornisci_caratteri`) prima della sua
/// prima apertura, così un disegno esce uguale nell'editor e nell'export.
pub fn facce() -> &'static [&'static [u8]] {
    &embed::FACES
}

/// I pezzi dei caratteri che l'esportazione delle note in PDF prende da qui:
/// decodificare un WOFF o un WOFF2, dire le facce di un file, fissare un
/// carattere variabile in un punto dei suoi assi, sapere se la licenza lascia
/// incorporarlo. Sono gli stessi
/// dell'export dei disegni, perché un carattere si legge in un modo solo.
pub(crate) mod per_il_pdf {
    #[cfg(test)]
    pub(crate) use super::fonts::tests::{renamed, with_fs_type};
    pub(crate) use super::fonts::{
        decode, describe, embeddable, instance, same_family, Coordinate, Style, MAX_FONT_BYTES,
    };
    /// Il file di un carattere di Fub per nome (`inter-latin-wght-normal.woff2`).
    pub(crate) use super::typefaces::fub_file as file_di_fub;

    /// Le opzioni con cui si legge un SVG: le immagini che ha dentro, nessun
    /// file, e i caratteri di serie di Fub (Inter, Literata, JetBrains Mono),
    /// che sono quelli dei diagrammi.
    pub(crate) use super::embed::closed_options as opzioni_svg;
}

/// La famiglia di `serif` fra quelle di [`facce`].
pub const FAMIGLIA_SERIF: &str = SERIF;
/// La famiglia di `sans-serif` fra quelle di [`facce`].
pub const FAMIGLIA_SANS: &str = SANS;
/// La famiglia di `monospace` fra quelle di [`facce`].
pub const FAMIGLIA_MONO: &str = MONO;

mod embed;
mod export;
mod pdf;
mod write;

use embed::{
    closed_options, data_uri, fub_fonts, glyphs_note, heading, lock, missing_glyphs, options,
    title, vault_note, vault_path, LeftOut, Refused, VaultImages, HREF_SHOWN, MONO, SANS, SERIF,
};
use export::{check_target, Drawing, File, Format, Outcome, Page};
pub use export::{DrawioExport, ExcalidrawExport, JpegExport, PdfExport, PngExport, SvgExport};
/// Il PNG di un SVG che un altro comando ha scritto: l'anteprima della lavagna.
pub(crate) use write::svg_png;
use write::{write_pdf, write_raster, write_svg};

/// Le misure di tutte le pagine di un PDF, dalla prima, come si mostrano
/// (punti, con la rotazione), per le schede PDF della lavagna: la prima per
/// `add_card` e `resize`, tutte (e il loro numero) per `spread_pages` ed
/// `excerpt`. `None` se il PDF è cifrato, non si apre o non ha pagine: la
/// scheda prende le misure di serie.
pub(crate) fn pdf_page_sizes(bytes: &[u8]) -> Option<Vec<(f64, f64)>> {
    let document = open_pdf(bytes)?;
    let sizes: Vec<(f64, f64)> = document
        .get_pages()
        .values()
        .map(|&page| annotated::Geometry::of(&document, page).size())
        .collect();
    (!sizes.is_empty()).then_some(sizes)
}

/// Il PDF aperto, se si apre senza password.
fn open_pdf(bytes: &[u8]) -> Option<lopdf::Document> {
    let options = lopdf::LoadOptions::with_max_decompressed_size(annotated::STREAM_MAX);
    let document = lopdf::Document::load_mem_with_options(bytes, options).ok()?;
    // Un PDF che si apre senza password è già decifrato: se `/Encrypt` c'è
    // ancora, la password serve, come nell'esportazione delle annotazioni.
    if document.trailer.has(b"Encrypt") {
        return None;
    }
    Some(document)
}

#[cfg(test)]
use embed::{raster, FACES};

#[cfg(test)]
mod tests {
    use super::*;

    /// Un disegno rovinato non si copia, e lo dice senza la prosa del parser.
    #[test]
    fn a_damaged_drawing_is_not_copied_and_says_why_in_words() {
        use crate::refusal::tests::{plain, speaking};
        use fub_abi::command::InvokeMode;
        use fub_abi::format::{DocumentFormat, FormatCapabilities};
        use fub_abi::traits::CommandProvider;
        use fub_abi::FormatProvider;
        for (language, expected) in [("it", "il file è rovinato"), ("en", "the file is damaged")] {
            let mut host = speaking(language)
                .with_format(
                    "svg",
                    DocumentFormat {
                        descriptor: fub_format_svg::SvgProvider::new().descriptor(),
                        capabilities: FormatCapabilities::default(),
                    },
                )
                .with_document("Rotto.svg", "<svg><g></svg>");
            let args = serde_json::json!({ "name": "Nuovo", "from": "Rotto.svg" });
            let error = DrawCommands
                .invoke(DRAWING_CREATE, args, InvokeMode::Apply, &mut host)
                .expect_err("non si copia");
            let text = plain(&host, &catalog(), error.message());
            assert!(text.ends_with('.') && text.contains(expected), "{text}");
        }
    }

    /// L'SVG di un altro crate mostra le immagini che ha dentro, e nient'altro:
    /// né un file che nomina, né un SVG dentro un `data:`.
    #[test]
    fn a_foreign_svg_shows_only_the_images_inside_it() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("rosso.png");
        let mut red = Pixmap::new(4, 4).unwrap();
        red.fill(resvg::tiny_skia::Color::from_rgba8(255, 0, 0, 255));
        let red = red.encode_png().unwrap();
        std::fs::write(&file, &red).unwrap();
        let nested = r##"<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#ff0000"/></svg>"##;
        for (what, href, shown) in [
            ("un file", file.display().to_string(), false),
            (
                "un'immagine dentro",
                format!("data:image/png;base64,{}", BASE64.encode(&red)),
                true,
            ),
            (
                "un SVG dentro",
                format!("data:image/svg+xml;base64,{}", BASE64.encode(nested)),
                false,
            ),
        ] {
            let svg = format!(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"8\" height=\"8\">\
                 <image width=\"8\" height=\"8\" href=\"{href}\"/></svg>"
            );
            let png = svg_png(&svg, "prova").unwrap();
            let image = image::load_from_memory(&png).unwrap().to_rgba8();
            assert_eq!(image.get_pixel(4, 4).0[3] == 255, shown, "{what}");
        }
    }

    /// Un testo come lo legge chi guarda, nella lingua data.
    fn said(text: &Text, language: &str) -> String {
        let catalogs = catalog();
        let locale = fub_abi::locale::Locale {
            language: language.to_string(),
            ..fub_abi::locale::Locale::default()
        };
        fub_abi::text::Strings::new(&catalogs, "it", &locale).render(text)
    }

    #[test]
    fn the_settings_are_eight_in_one_group_with_their_defaults() {
        use fub_abi::settings::{SettingScope, SettingValue};
        let specs = settings();
        let keys: Vec<_> = specs.iter().map(|spec| spec.key.as_str()).collect();
        assert_eq!(
            keys,
            [
                "draw.workspace",
                "draw.workspaces",
                "draw.toolbar",
                "draw.templates",
                "draw.suggestions",
                "draw.keys",
                "draw.motore",
                "draw.excalidraw-stroke"
            ]
        );
        assert_eq!(
            keys,
            [
                DRAW_WORKSPACE_KEY,
                DRAW_WORKSPACES_KEY,
                DRAW_TOOLBAR_KEY,
                DRAW_TEMPLATES_KEY,
                DRAW_SUGGESTIONS_KEY,
                DRAW_KEYS_KEY,
                DRAW_ENGINE_PREFS_KEY,
                DRAW_EXCALIDRAW_STROKE_KEY
            ]
        );
        // Il vault, tranne i suggerimenti, i tasti e le preferenze del
        // motore, che sono di chi usa la macchina.
        let scopes: Vec<_> = specs.iter().map(|spec| spec.scope).collect();
        assert_eq!(
            scopes,
            [
                SettingScope::Vault,
                SettingScope::Vault,
                SettingScope::Vault,
                SettingScope::Vault,
                SettingScope::Machine,
                SettingScope::Machine,
                SettingScope::Machine,
                SettingScope::Machine
            ]
        );
        // Un componente non cambia lo spazio di lavoro o la colonna e non
        // spegne i suggerimenti da sé: soltanto la cartella è di tutti.
        let writable: Vec<_> = specs.iter().map(|spec| spec.program_writable).collect();
        assert_eq!(
            writable,
            [false, false, false, true, false, false, false, false]
        );

        let defaults: Vec<_> = specs.iter().map(|spec| spec.kind.default_value()).collect();
        assert_eq!(
            defaults,
            [
                SettingValue::Text("full".into()),
                SettingValue::List(vec![]),
                SettingValue::List(vec![]),
                SettingValue::Text("Templates".into()),
                SettingValue::Toggle(true),
                SettingValue::Text(String::new()),
                SettingValue::Text(String::new()),
                SettingValue::Text("hand".into()),
            ]
        );
        // Lo spazio è un id di testo: gli spazi di serie sono dieci, i due di
        // Fub e gli otto del Completo, e il primo è quello di serie.
        assert!(matches!(specs[0].kind, SettingKind::Text { .. }));
        assert_eq!(DRAW_WORKSPACES.len(), 10);
        assert_eq!(&DRAW_WORKSPACES[..2], ["full", "simple"]);
        assert_eq!(said(&specs[1].label, "it"), "Spazi di lavoro salvati");
        assert_eq!(said(&specs[1].label, "en"), "Saved workspaces");

        // Tutte nel gruppo «Disegni», con etichetta e descrizione scritte in
        // entrambe le lingue (una chiave senza voce si leggerebbe nuda).
        for spec in &specs {
            for (language, group) in [("it", "Disegni"), ("en", "Drawings")] {
                assert_eq!(said(&spec.group, language), group, "{}", spec.key);
                for text in [&spec.label, &spec.description] {
                    let line = said(text, language);
                    assert!(
                        !line.is_empty() && !line.starts_with("s_"),
                        "{} in {language}: «{line}»",
                        spec.key
                    );
                }
            }
        }
        assert_eq!(said(&specs[0].label, "it"), "Spazio di lavoro");
        assert_eq!(said(&specs[2].label, "it"), "Strumenti della colonna");
        assert_eq!(said(&specs[3].label, "it"), "Cartella dei modelli");
        // L'interruttore dei suggerimenti parla come l'editor: stessa parola
        // nell'etichetta e nella descrizione, e il nome della casella è
        // quello che l'editor mostra (apostrofo tipografico nell'inglese).
        assert_eq!(said(&specs[4].label, "it"), "Suggerimenti brevi");
        assert_eq!(said(&specs[4].label, "en"), "Short tips");
        let it = said(&specs[4].description, "it");
        let en = said(&specs[4].description, "en");
        assert!(it.contains("suggerimenti"), "{it}");
        assert!(it.contains("«Non mostrare più suggerimenti»"), "{it}");
        assert!(en.contains("tips"), "{en}");
        assert!(en.contains("«Don’t show tips again»"), "{en}");
        assert!(!en.to_lowercase().contains("hint"), "{en}");
    }

    #[test]
    fn the_suggestions_toggle_takes_a_toggle_and_nothing_else() {
        use fub_abi::settings::SettingValue;
        let specs = settings();
        let kind = &specs
            .iter()
            .find(|spec| spec.key == DRAW_SUGGESTIONS_KEY)
            .unwrap()
            .kind;
        assert!(kind.rejects(&SettingValue::Toggle(false)).is_none());
        assert!(kind.rejects(&SettingValue::Toggle(true)).is_none());
        assert!(kind.rejects(&SettingValue::Text("no".into())).is_some());
    }

    #[test]
    fn the_font_database_holds_fubs_faces_and_nothing_else() {
        let db = fub_fonts();
        assert_eq!(db.len(), FACES.len());
        let mut families = BTreeSet::new();
        for face in db.faces() {
            // Dai byte compilati nel binario, non da un file: è ciò che rende
            // l'export uguale su ogni macchina.
            assert!(matches!(face.source, fontdb::Source::Binary(_)));
            families.insert(face.families[0].0.as_str());
        }
        assert_eq!(families, BTreeSet::from([SANS, MONO, SERIF]));

        for (generic, family) in [
            (fontdb::Family::Serif, SERIF),
            (fontdb::Family::SansSerif, SANS),
            (fontdb::Family::Monospace, MONO),
            (fontdb::Family::Cursive, SERIF),
            (fontdb::Family::Fantasy, SANS),
        ] {
            assert_eq!(db.family_name(&generic), family);
        }

        // Ogni famiglia ha i suoi due pesi, in tondo e in corsivo.
        let families = [SANS, SERIF, MONO];
        let styles = [fontdb::Style::Normal, fontdb::Style::Italic];
        for (family, style) in families
            .into_iter()
            .flat_map(|family| styles.map(|style| (family, style)))
        {
            for weight in [400, 700] {
                let id = db
                    .query(&fontdb::Query {
                        families: &[fontdb::Family::Name(family)],
                        weight: fontdb::Weight(weight),
                        style,
                        ..fontdb::Query::default()
                    })
                    .unwrap_or_else(|| panic!("{family} {weight}"));
                let face = db.face(id).unwrap();
                assert_eq!(face.weight, fontdb::Weight(weight), "{family}");
                assert_eq!(face.style, style, "{family}");
            }
        }
    }

    #[test]
    fn only_raster_images_are_kept_and_the_bytes_decide() {
        let kind = |bytes: &[u8]| raster(Arc::new(bytes.to_vec()));
        // Il minimo che dice formato e misura, 2 × 1 pixel: l'intestazione del
        // file, e per il JPEG il suo primo `SOF`.
        assert!(matches!(
            kind(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x02\0\0\0\x01"),
            Some(ImageKind::PNG(_))
        ));
        assert!(matches!(
            kind(&[
                0xFF, 0xD8, 0xFF, 0xC0, 0, 0x11, 8, 0, 1, 0, 2, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11,
                1
            ]),
            Some(ImageKind::JPEG(_))
        ));
        assert!(matches!(
            kind(b"GIF89a\x02\0\x01\0\0\0\0"),
            Some(ImageKind::GIF(_))
        ));
        assert!(matches!(
            kind(b"GIF87a\x02\0\x01\0\0\0\0"),
            Some(ImageKind::GIF(_))
        ));
        assert!(matches!(
            kind(b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f\x01\0\0\0"),
            Some(ImageKind::WEBP(_))
        ));
        // Un SVG, anche quando si dichiara `image/png`, resta fuori: dentro
        // potrebbe nominare altre risorse.
        assert!(kind(b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>").is_none());
        assert!(kind(b"\x1f\x8b\x08\x00").is_none());
        assert!(kind(b"RIFF\0\0\0\0AVI LIST").is_none());
        assert!(kind(b"RIFF").is_none());
        assert!(kind(b"").is_none());
        // Il formato giusto senza una misura che si legga, o con un lato
        // nullo: `usvg` la scarterebbe senza dirlo, e qui resta fuori prima.
        assert!(kind(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR").is_none());
        assert!(kind(&[0xFF, 0xD8, 0xFF, 0xE0]).is_none());
        assert!(kind(b"GIF89a\0\0\x01\0\0\0\0").is_none());
        assert!(kind(b"RIFF\0\0\0\0WEBPVP8L").is_none());
    }

    #[test]
    fn a_vault_path_is_read_like_the_client_reads_it() {
        for (href, path) in [
            ("foto/mare.png", Some("foto/mare.png")),
            ("/Allegati/foto.png", Some("/Allegati/foto.png")),
            ("../foto.png", Some("../foto.png")),
            ("  foto.png\n", Some("foto.png")),
            ("fo\tto\r\n.png", Some("foto.png")),
            ("foto mare.png", Some("foto mare.png")),
            ("foto%20mare.png", Some("foto%20mare.png")),
            // Un `:` dopo una barra non fa uno schema.
            ("cartella/ore 10:30.png", Some("cartella/ore 10:30.png")),
            ("1nota:foto.png", Some("1nota:foto.png")),
            ("", None),
            ("  ", None),
            ("#foto", None),
            ("//example.org/foto.png", None),
            ("\\\\server\\foto.png", None),
            ("/\\server/foto.png", None),
            ("https://example.org/foto.png", None),
            ("HTTP://example.org/foto.png", None),
            ("file:///etc/foto.png", None),
            ("data:image/png;base64,AAAA", None),
            ("C:\\foto.png", None),
            ("nota:foto.png", None),
        ] {
            assert_eq!(vault_path(href).as_deref(), path, "{href:?}");
        }
    }

    #[test]
    fn a_png_scale_stays_within_the_pixel_limits() {
        let scale = |width: f32, height: f32| measure(width, height, Size::Scale(2.0)).scale;
        assert_eq!(scale(400.0, 250.0), 2.0);
        // 8192 × 4096 è proprio l'area massima: ci sta a scala 2, il doppio no.
        assert_eq!(scale(4096.0, 2048.0), 2.0);
        assert_eq!(scale(8192.0, 4096.0), 1.0);
        let (side_max, area_max) = (SIDE_MAX as f32, AREA_MAX as f32);
        for (width, height) in [(40_000.0, 10.0), (10.0, 40_000.0), (10_000.0, 10_000.0)] {
            let scale = scale(width, height);
            let (w, h) = ((width * scale).ceil(), (height * scale).ceil());
            assert!(
                w <= side_max && h <= side_max && w * h <= area_max,
                "{w}×{h}"
            );
            // Ridotta, ma non più del necessario.
            let side = w.max(h);
            assert!(
                side >= side_max * 0.99 || w * h >= area_max * 0.99,
                "{w}×{h}"
            );
        }
    }

    // --- il PDF -------------------------------------------------------------

    /// Lo stesso grafo di oggetti, scritto due volte con numeri, ordine degli
    /// oggetti e ordine delle chiavi diversi: è ciò che fa `svg2pdf` da
    /// un'istanza all'altra. Il flusso contiene la parola `endstream`, che si
    /// salta perché la lunghezza è quella dichiarata.
    const CHUNK_A: &[u8] = b"1 0 obj\n<</Type /XObject /Subtype /Form /Resources <</Font <</f0 3 0 R>>>> /Length 13>>\nstream\nq endstream Q\nendstream\nendobj\n\
3 0 obj\n<</BaseFont /AAAAAA+Inter-Regular /Descendants [2 0 R] /Widths [0 0 500]>>\nendobj\n\
2 0 obj\n<</Z 1.5 /A (st\\)r\\\\ing) /M <00FF> /Back 1 0 R>>\nendobj\n\
9 0 obj\n<</Unreachable true>>\nendobj\n";
    const CHUNK_B: &[u8] = b"% un commento\n4 0 obj\n<</M <00FF> /Back 7 0 R /A (st\\)r\\\\ing) /Z 1.5>>\nendobj\n\
7 0 obj\r\n<</Subtype /Form /Length 13 /Resources <</Font <</f0 5 0 R>>>> /Type /XObject>>\nstream\r\nq endstream Q\nendstream\nendobj\n\
5 0 obj\n<</Widths [0 0 500] /Descendants [4 0 R] /BaseFont /AAAAAA+Inter-Regular>>\nendobj\n";

    #[test]
    fn two_numberings_of_the_same_graph_give_the_same_file() {
        let a = pdf::canonical(pdf::parse(CHUNK_A).unwrap(), 1, 6).unwrap();
        let b = pdf::canonical(pdf::parse(CHUNK_B).unwrap(), 7, 6).unwrap();
        assert_eq!(a, b);

        let file = pdf::file(&a, "/Info 5 0 R /Root 1 0 R");
        let xref = file.windows(5).position(|w| w == b"xref\n").unwrap();
        let (body, tail) = file.split_at(xref);
        // In ampiezza dalla radice, con le chiavi in ordine; l'oggetto 9 non
        // si raggiunge e non c'è.
        let expected: &[u8] = b"%PDF-1.7\n%\x80\x80\x80\x80\n\
6 0 obj\n<</Length 13 /Resources <</Font <</f0 7 0 R>>>> /Subtype /Form /Type /XObject>>\nstream\nq endstream Q\nendstream\nendobj\n\
7 0 obj\n<</BaseFont /AAAAAA+Inter-Regular /Descendants [8 0 R] /Widths [0 0 500]>>\nendobj\n\
8 0 obj\n<</A (st\\)r\\\\ing) /Back 6 0 R /M <00FF> /Z 1.5>>\nendobj\n";
        assert_eq!(
            String::from_utf8_lossy(body),
            String::from_utf8_lossy(expected)
        );

        // La tabella punta all'inizio di ogni oggetto, con righe di 20 byte.
        let tail = std::str::from_utf8(tail).unwrap();
        let mut lines = tail.split('\n').skip(2);
        for id in 0..9usize {
            let line = lines.next().unwrap();
            assert_eq!(line.len(), 19, "{line:?}");
            assert!(line.ends_with('\r'));
            let offset: usize = line[..10].parse().unwrap();
            if id >= 6 {
                assert!(file[offset..].starts_with(format!("{id} 0 obj\n").as_bytes()));
            } else {
                assert_eq!(line, "0000000000 65535 f\r");
            }
        }
        assert!(tail.ends_with(&format!("startxref\n{xref}\n%%EOF\n")));

        // E il file si rilegge negli stessi oggetti.
        assert_eq!(pdf::parse(body).unwrap(), a);
    }

    #[test]
    fn a_chunk_that_is_not_pdf_writers_is_refused() {
        let canonical = |chunk: &[u8]| pdf::parse(chunk).and_then(|o| pdf::canonical(o, 1, 6));
        for (chunk, why) in [
            (
                &b"1 0 obj\n<<>>\nendobj\n1 0 obj\n<<>>\nendobj\n"[..],
                "used twice",
            ),
            (b"1 0 obj\n<</A 2 0 R>>\nendobj\n", "missing"),
            (b"2 0 obj\n<<>>\nendobj\n", "missing"),
            (
                b"1 0 obj\n<</Length 2 0 R>>\nstream\nab\nendstream\nendobj\n",
                "direct length",
            ),
            (
                b"1 0 obj\n<</Length 99>>\nstream\nab\nendstream\nendobj\n",
                "longer than",
            ),
            (
                b"1 0 obj\n<</Length 2>>\nstream ab\nendstream\nendobj\n",
                "own line",
            ),
            (b"1 0 obj\n<</A (open>>\nendobj\n", "unterminated"),
            (b"1 0 obj\n<<1 2>>\nendobj\n", "must be a name"),
            (b"1 0 obj\n<<>>\n", "endobj"),
        ] {
            let error = canonical(chunk).unwrap_err();
            assert!(error.contains(why), "{error}");
        }
        let deep = [&b"1 0 obj\n"[..], &[b'['; 80], &[b']'; 80], b"\nendobj\n"].concat();
        assert!(canonical(&deep).unwrap_err().contains("nested too deeply"));
    }

    #[test]
    fn the_page_has_the_size_of_the_drawing_and_its_title() {
        let chunk = b"1 0 obj\n<</Type /XObject /Subtype /Form /BBox [0 0 401 250] /Length 0>>\nstream\n\nendstream\nendobj\n";
        let page = pdf::Page::read(chunk, 1, 401.0, 250.0, None, None).unwrap();
        let file = pdf::document(vec![page], "Città (1)").unwrap();
        let text = String::from_utf8_lossy(&file);
        // 401 × 250 pixel CSS sono 300,75 × 187,5 punti: senza zeri in coda.
        assert!(text.contains("/MediaBox [0 0 300.75 187.5]"), "{text}");
        assert!(text.contains("stream\nq 300.75 0 0 187.5 0 0 cm /D Do Q\nendstream"));
        assert!(!text.contains("/UserUnit"));
        assert!(
            text.contains("/Resources <</XObject <</D 6 0 R>> /ProcSet [/PDF /ImageC /ImageB]>>")
        );
        assert!(text
            .contains("6 0 obj\n<</BBox [0 0 401 250] /Length 0 /Subtype /Form /Type /XObject>>"));
        assert!(text.contains("/Info 5 0 R /Root 1 0 R /Size 7"));

        assert_eq!(pdf::text_string("scena"), b"(scena)");
        assert_eq!(pdf::text_string("a(b)\\"), b"(a\\(b\\)\\\\)");
        assert_eq!(pdf::text_string("Città"), b"<FEFF004300690074007400E0>");
        assert_eq!(pdf::text_string("a\nb"), b"<FEFF0061000A0062>");
        assert_eq!(pdf::text_string("水"), b"<FEFF6C34>");
        assert!(
            text.contains("/Title <FEFF004300690074007400E00020002800310029>"),
            "{text}"
        );
    }

    /// Le misure delle immagini che `svg2pdf` dipinge per gli effetti di
    /// `svg`, che ha `units_per_inch` unità per pollice: `/Width` e
    /// `/Height` di ogni immagine, e della sua trasparenza.
    fn painted(svg: &str, units_per_inch: f32) -> Vec<(u32, u32)> {
        let tree = Tree::from_str(svg, &usvg::Options::default()).unwrap();
        let (chunk, _) = svg2pdf::to_chunk(&tree, pdf::options(&tree, units_per_inch)).unwrap();
        let text = String::from_utf8_lossy(chunk.as_bytes());
        let read = |key: &str| -> Vec<u32> {
            text.match_indices(key)
                .map(|(at, _)| {
                    let digits = text[at + key.len()..]
                        .split(|c: char| !c.is_ascii_digit())
                        .next()
                        .unwrap();
                    digits.parse().unwrap()
                })
                .collect()
        };
        read("/Width ").into_iter().zip(read("/Height ")).collect()
    }

    /// Un disegno con un'ombra la cui regione è di 96 × 48 unità, dentro
    /// `wrap` (`{}` è il posto dell'oggetto).
    fn shadowed(size: f32, wrap: &str) -> String {
        let object =
            r##"<rect x="20" y="20" width="60" height="20" fill="#336699" filter="url(#f)"/>"##;
        format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}"><filter id="f" filterUnits="userSpaceOnUse" x="10" y="10" width="96" height="48" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="2"/></filter>{}</svg>"##,
            wrap.replace("{}", object)
        )
    }

    #[test]
    fn effects_are_painted_at_300_dpi_on_the_page() {
        // 96 pixel CSS sono un pollice: 300 pixel dipinti.
        let plain = painted(&shadowed(400.0, "{}"), CSS_DPI);
        assert!(!plain.is_empty());
        assert!(plain.iter().all(|&size| size == (300, 150)), "{plain:?}");

        // Un gruppo che ingrandisce due volte: la regione, nelle coordinate
        // del gruppo, si dipinge col doppio dei pixel.
        let doubled = painted(
            &shadowed(400.0, r#"<g transform="scale(2)">{}</g>"#),
            CSS_DPI,
        );
        assert!(
            doubled.iter().all(|&size| size == (600, 300)),
            "{doubled:?}"
        );

        // Una rotazione non ingrandisce.
        let turned = painted(
            &shadowed(400.0, r#"<g transform="rotate(90 200 200)">{}</g>"#),
            CSS_DPI,
        );
        assert!(turned.iter().all(|&size| size == (300, 150)), "{turned:?}");

        // Le annotazioni di un PDF sono in punti: 72 per pollice.
        let svg =
            shadowed(400.0, "{}").replace(r#"width="96" height="48""#, r#"width="72" height="36""#);
        let points = painted(&svg, 72.0);
        assert!(points.iter().all(|&size| size == (300, 150)), "{points:?}");
    }

    #[test]
    fn blending_stays_vector_in_the_pdf() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g style="isolation: isolate"><rect width="60" height="60" fill="#56b4e9"/><circle cx="60" cy="60" r="30" fill="#e69f00" style="mix-blend-mode: multiply"/></g></svg>"##;
        let tree = Tree::from_str(svg, &usvg::Options::default()).unwrap();
        let (chunk, _) = svg2pdf::to_chunk(&tree, pdf::options(&tree, CSS_DPI)).unwrap();
        let text = String::from_utf8_lossy(chunk.as_bytes());
        assert!(text.contains("/BM /Multiply"), "{text}");
        // Nessuna immagine: la fusione non si dipinge.
        assert!(!text.contains("/Subtype /Image"), "{text}");
    }

    #[test]
    fn a_huge_effect_lowers_the_resolution_and_the_export_still_happens() {
        let options = |svg: &str| {
            let tree = Tree::from_str(svg, &usvg::Options::default()).unwrap();
            pdf::options(&tree, CSS_DPI).raster_scale
        };
        // Senza effetti la scala non conta, e resta quella dei 300 dpi.
        let none = r#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>"#;
        assert_eq!(options(none), 300.0 / 96.0);
        // Una regione di 20 000 × 20 000 unità avrebbe 3,9 miliardi di
        // pixel: si dipinge con 4096 × 4096.
        let huge = shadowed(20_000.0, "{}").replace(
            r#"width="96" height="48""#,
            r#"width="20000" height="20000""#,
        );
        let scale = options(&huge);
        assert!((20_000.0 * scale - 4096.0).abs() < 0.01, "{scale}");
    }
}
