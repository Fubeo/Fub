// Senza la cargo feature `versioning` (§16.3) questo banco non ha soggetto.
#![cfg(feature = "versioning")]
#![recursion_limit = "256"]
//! I mirror TS↔Rust, legati da una **fixture generata dai tipi Rust**.
//!
//! `UiNode`, `ViewUpdate`, `KernelEvent`/`Event`, `Span`, `VersionRef`,
//! `IndexQuery`/`IndexResult`, `DocumentMatch`, `BacklinkRef`, `TrashEntry`,
//! `ViewSpec` sono rispecchiati a
//! mano in TypeScript (`apps/client/src/host/contract.ts`): il confine può divergere in
//! silenzio — un caso aggiunto in Rust e non nel mirror, un campo rinominato.
//! Questo test è metà del presidio: serializza un campione per ogni
//! variante/tipo con **serde** (la stessa serializzazione che attraversa l'IPC)
//! e lo confronta con la fixture committata. L'altra metà è in TypeScript
//! (`apps/client/src/host/mirror.test.ts`), che prende la stessa fixture e verifica che
//! ogni discriminante sia gestito — un `assertNever` scatta su un caso nuovo.
//!
//! Il giro completo: aggiungere un caso in Rust rende **rossa questa** (la
//! fixture è stantia); rigenerarla (`UPDATE_MIRROR=1`) sposta il rosso di là,
//! dove il mirror TS non lo gestisce ancora. Nessuno dei due lati può cambiare
//! da solo restando verde.
//!
//! I tipi che il webview riceve dall'**app** (`VaultInfo`, `EmbedContent`,
//! `WorkspaceMeta`) hanno il test gemello in `fub-app`
//! (`tests/ts_mirror_app.rs`), che scrive la sua fixture accanto a questa:
//! questo crate non può dipendere da `fub-app`.

use fub_abi::command::{
    Choice, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    CommandSurface, Failure, ParamKind, ParamShape, ParamSpec, Partial, PlannedEdit, Undo,
    UndoStep,
};
use fub_abi::custom::{SyntaxForm, SyntaxTrigger};
use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::event::{
    Actor, BatchId, DocChange, Event, EventKind, EventMask, Notice, Origin, Severity, Subject,
};
use fub_abi::gate::Gate;
use fub_abi::grid::{
    GridApplyRequest, GridBorder, GridBorderStyle, GridBorders, GridCellKey, GridCellPatch,
    GridCellStyle, GridColumn, GridCommit, GridHorizontalAlign, GridInvalidation, GridRow,
    GridScript, GridSheet, GridSourceEdit, GridSurfaceSpec, GridUnderline, GridVerticalAlign,
    GridWindowRequest, GRID_STACKED_ROTATION,
};
use fub_abi::locale::{HourCycle, Locale, Weekday};
use fub_abi::model::{DocId, LinkTarget, Span};
use fub_abi::query::{
    QueryClause, QueryExpr, QueryLiteral, QueryPredicate, TaskStatus, TextField, TextQuery,
};
use fub_abi::render::{EmbedContent, RenderedDocument};
use fub_abi::session::{
    AnchoredSelection, AnchoredSelections, ContextKind, ContextMask, FloatingSelection,
    FloatingSelections, PaneMode, SelectionSet, ViewContext,
};
use fub_abi::settings::{
    SettingEntry, SettingKind, SettingScope, SettingSource, SettingSpec, SettingValue,
};
use fub_abi::traits::{
    BacklinkRef, DocPosition, DocumentMatch, EntryKind, Excerpts, FolderScope, HealthCheck,
    IndexQuery, IndexResult, IndexingState, JobId, JobProgress, JobStatus, LinkDirection,
    NeighborRef, Page, Paged, PropertyEntry, PropertySelect, ResolvedRef, TagCount, VaultEntry,
    VaultFolder, VaultStatus, ViewInstance, ViewSpec, ViewSurface,
};
use fub_abi::transfer::{ArtifactContent, ExportArtifact, ExportReport, TransferNote};
use fub_abi::ui::{
    ActionRef, Align, Axis, FieldValue, Intent, KeyValueEntry, TableColumn, UiAction, UiKind,
    UiNode, UiOption, UiValue, ViewUpdate,
};
use fub_abi::{
    DrawingAnchor, DrawingDisabledReason, DrawingInput, DrawingKeyMods, DrawingOverlay,
    DrawingOverlayRole, DrawingToolState, DRAWING_COMMAND_FAMILY_PREPARE,
    DRAWING_COMMAND_TOOL_OPTION, DRAWING_COMMAND_TOOL_STATE,
};
use fub_abi::{
    DrawingChange, DrawingCommandInfo, DrawingCommandRequest, DrawingEdit, DrawingFrame,
    DrawingGesture, DrawingLoss, DrawingLossKind, DrawingOpen, DrawingOutcome, DrawingPhase,
    DrawingPointer, DrawingPointerKind, DrawingPreview, DrawingRefusal, DrawingSnap, DrawingStyle,
    DrawingSync, DrawingSynced, DrawingTool, DRAWING_COMMAND_FILL_COLOR,
    DRAWING_COMMAND_STROKE_COLOR, DRAWING_COMMAND_WIDTH,
};
use fub_abi::{
    GridBook, GridBytesCell, GridBytesSession, GridBytesWindow, GridCalculation, GridCommand,
    GridCommandOutcome, GridCommandRequest, GridCommandState, GridComment, GridCommentReply,
    GridDataBar, GridDialog, GridIcon, GridJournal, GridLink, GridMedia, GridMerge, GridNotice,
    GridObject, GridObjectKind, GridObjectMissing, GridSelection, GridShape, GridShapeAlign,
    GridShapeAnchor, GridShapeKind, GridSheetView, GridTable, GridValue, GridViewMode,
};
use fub_features::{VersionRef, WordDelta};
use fub_kernel::{TrashEntry, MAIN_PANE};
use serde_json::{json, Value};

/// Un campione per **ogni** specie di nodo. L'esaustività la garantisce il
/// `match` senza `_`: aggiungerne una non compila finché non è qui.
fn ui_node_samples() -> Vec<Value> {
    let action = || Some(ActionRef::with("a", json!({"doc": "a.md"})));
    let all = [
        UiKind::Stack {
            dir: Axis::Column,
            gap: 8,
            children: vec![],
        },
        UiKind::Text {
            content: "t".into(),
        },
        UiKind::Heading {
            level: 2,
            content: "h".into(),
        },
        UiKind::List { items: vec![] },
        UiKind::ListItem {
            title: "ti".into(),
            subtitle: Some("s".into()),
            action: action(),
            selected: true,
        },
        UiKind::Button {
            label: "b".into(),
            intent: Intent::Primary,
            action: ActionRef::new("a"),
        },
        UiKind::Html { html: "<i>".into() },
        UiKind::WebView {
            url: "u".into(),
            height: 100,
        },
        UiKind::Section {
            title: "s".into(),
            collapsed: true,
            children: vec![],
        },
        UiKind::Table {
            columns: vec![TableColumn::aligned("c", Align::End)],
            rows: vec![],
        },
        UiKind::Row {
            cells: vec![UiNode::text("c")],
            action: action(),
        },
        UiKind::Tree { roots: vec![] },
        UiKind::TreeItem {
            label: "l".into(),
            expanded: true,
            action: action(),
            selected: false,
            children: vec![],
        },
        UiKind::Tabs {
            active: 1,
            tabs: vec![],
        },
        UiKind::Tab {
            label: "t".into(),
            action: None,
            children: vec![],
        },
        UiKind::Badge {
            label: "b".into(),
            intent: Intent::Danger,
        },
        UiKind::Icon { name: "i".into() },
        UiKind::Progress {
            value: Some(0.5),
            label: Some("p".into()),
        },
        UiKind::Separator,
        UiKind::EmptyState {
            title: "vuoto".into(),
            detail: Some("d".into()),
            action: action(),
        },
        UiKind::KeyValue {
            entries: vec![KeyValueEntry {
                label: "k".into(),
                value: "v".into(),
            }],
        },
        UiKind::TextInput {
            field: "f".into(),
            label: Some("l".into()),
            value: "v".into(),
            placeholder: Some("p".into()),
            action: None,
        },
        UiKind::TextArea {
            field: "f".into(),
            label: None,
            value: "v".into(),
            rows: 4,
            action: None,
        },
        UiKind::Number {
            field: "f".into(),
            label: None,
            value: Some(1.5),
            min: Some(0.0),
            max: Some(2.0),
            step: Some(0.5),
            action: None,
        },
        UiKind::Checkbox {
            field: "f".into(),
            label: "l".into(),
            value: true,
            action: None,
        },
        UiKind::Select {
            field: "f".into(),
            label: None,
            value: vec!["u".into()],
            options: vec![UiOption::new("u", "Uno")],
            multiple: false,
            action: None,
        },
        UiKind::Radio {
            field: "f".into(),
            label: None,
            value: Some("u".into()),
            options: vec![UiOption::new("u", "Uno")],
            action: None,
        },
        UiKind::Slider {
            field: "f".into(),
            label: None,
            value: 0.5,
            min: 0.0,
            max: 1.0,
            step: 0.1,
            action: None,
        },
        UiKind::DatePicker {
            field: "f".into(),
            label: None,
            value: Some("2026-07-26".into()),
            action: None,
        },
        UiKind::Form {
            children: vec![],
            submit_label: "Salva".into(),
            submit: ActionRef::new("submit"),
        },
        UiKind::Custom {
            ns: "p".into(),
            payload: json!({"x": 1}),
            fallback: vec![UiNode::text("f")],
        },
        UiKind::Pending {
            label: Some("carico".into()),
        },
        UiKind::Failed {
            message: "m".into(),
            retry: Some(ActionRef::new("riprova")),
        },
    ];
    // Il `match` esaustivo che rende un test rosso su una specie nuova non
    // campionata (il compilatore obbliga ad aggiungerla sopra).
    for n in &all {
        match n {
            UiKind::Stack { .. }
            | UiKind::Text { .. }
            | UiKind::Heading { .. }
            | UiKind::List { .. }
            | UiKind::ListItem { .. }
            | UiKind::Button { .. }
            | UiKind::Html { .. }
            | UiKind::WebView { .. }
            | UiKind::Section { .. }
            | UiKind::Table { .. }
            | UiKind::Row { .. }
            | UiKind::Tree { .. }
            | UiKind::TreeItem { .. }
            | UiKind::Tabs { .. }
            | UiKind::Tab { .. }
            | UiKind::Badge { .. }
            | UiKind::Icon { .. }
            | UiKind::Progress { .. }
            | UiKind::Separator
            | UiKind::EmptyState { .. }
            | UiKind::KeyValue { .. }
            | UiKind::TextInput { .. }
            | UiKind::TextArea { .. }
            | UiKind::Number { .. }
            | UiKind::Checkbox { .. }
            | UiKind::Select { .. }
            | UiKind::Radio { .. }
            | UiKind::Slider { .. }
            | UiKind::DatePicker { .. }
            | UiKind::Form { .. }
            | UiKind::Custom { .. }
            | UiKind::Pending { .. }
            | UiKind::Failed { .. } => {}
        }
    }
    // Il primo campione porta anche la **chiave** e il **trascinamento**, che
    // viaggiano accanto alla specie: senza, il mirror TS non vedrebbe mai i
    // campi che il riconciliatore e il `dragstart` usano.
    all.iter()
        .enumerate()
        .map(|(the, kind)| {
            let node = UiNode::new(kind.clone());
            to_value(&if the == 0 {
                node.with_key("k")
                    .dragging_document(fub_abi::model::DocId::new("a.md"))
            } else {
                node
            })
        })
        .collect()
}

/// Un campione per ogni specie di valore di campo, e per l'azione che li porta:
/// è la metà del §2.7 che la shell **scrive**, e il TS la costruisce da sé.
fn ui_action_samples() -> Vec<Value> {
    let all = [
        UiValue::Text("t".into()),
        UiValue::Number(1.5),
        UiValue::Bool(true),
        UiValue::Choices(vec!["a".into(), "b".into()]),
    ];
    for v in &all {
        match v {
            UiValue::Text(_) | UiValue::Number(_) | UiValue::Bool(_) | UiValue::Choices(_) => {}
        }
    }
    vec![
        to_value(UiAction::new("nuda")),
        to_value(
            UiAction::new("piena")
                .with_payload(json!({"doc": "a.md"}))
                .with_fields(
                    all.iter()
                        .enumerate()
                        .map(|(the, value)| FieldValue {
                            field: format!("f{the}"),
                            value: value.clone(),
                        })
                        .collect(),
                ),
        ),
    ]
}

fn view_update_samples() -> Vec<Value> {
    let all = [
        ViewUpdate::Replace {
            root: UiNode::text("t"),
        },
        ViewUpdate::None,
        ViewUpdate::Navigate { doc_id: "d".into() },
        ViewUpdate::Reveal {
            doc_id: "d".into(),
            span: Span::new(0, 3),
        },
        ViewUpdate::RunSearch { query: "q".into() },
        ViewUpdate::Custom {
            ns: "p".into(),
            payload: Value::Null,
        },
        ViewUpdate::Patch {
            key: "k".into(),
            node: UiNode::text("t").with_key("k"),
        },
    ];
    for u in &all {
        match u {
            ViewUpdate::Replace { .. }
            | ViewUpdate::None
            | ViewUpdate::Navigate { .. }
            | ViewUpdate::Reveal { .. }
            | ViewUpdate::RunSearch { .. }
            | ViewUpdate::Custom { .. }
            | ViewUpdate::Patch { .. } => {}
        }
    }
    all.iter().map(to_value).collect()
}

fn event_samples() -> Vec<Value> {
    let all = [
        Event::VaultOpened { root: "r".into() },
        Event::DocumentChanged {
            id: DocId::new("a"),
            changes: None,
        },
        Event::DocumentRemoved {
            id: DocId::new("a"),
        },
        Event::DocumentRenamed {
            from: DocId::new("a"),
            to: DocId::new("b"),
        },
        Event::IndexUpdated,
        Event::JobDone {
            id: JobId(1),
            job: "j".into(),
            result: Ok(Value::Null),
        },
        Event::Overflow { dropped: 2 },
        Event::Custom {
            topic: "p/x".into(),
            payload: Value::Null,
        },
        Event::BatchEnded {
            batch: BatchId(u64::MAX),
            changed: vec![DocId::new("a"), DocId::new("b")],
        },
        Event::ViewInvalidated {
            view: "v".into(),
            instance: Some("v#2".into()),
        },
        Event::VaultClosed {
            root: "/vault".into(),
        },
        Event::JobStarted {
            id: JobId(u64::MAX),
            job: "export".into(),
        },
        // Un progresso **raccontato per intero** (§10.3): con i default il
        // mirror TS non vedrebbe né il totale né l'etichetta, cioè due terzi
        // della forma.
        Event::JobProgress {
            id: JobId(u64::MAX),
            progress: JobProgress {
                done: 12,
                total: Some(300),
                label: Some("esportando Diario/2026.md".into()),
            },
        },
        Event::SettingChanged {
            key: "versioning.enabled".into(),
            scope: SettingScope::Vault,
        },
        // I tre eventi dell'anagrafe (§14.1). Portano la **specie**, ed è
        // l'unica ragione per cui non sono i tre eventi dei documenti: chi
        // ascolta `DocumentChanged` è codice scritto per un documento, e
        // consegnargli un PNG sarebbe una bugia retroattiva. `Asset` e non
        // `Unknown` nel campione perché è il caso che si vede — un allegato
        // aggiunto, spostato, cancellato.
        Event::EntryChanged {
            id: DocId::new("allegati/foto.png"),
            kind: EntryKind::Asset,
        },
        Event::EntryRemoved {
            id: DocId::new("allegati/foto.png"),
            kind: EntryKind::Unknown,
        },
        Event::EntryRenamed {
            from: DocId::new("allegati/foto.png"),
            to: DocId::new("media/foto.png"),
            kind: EntryKind::Asset,
        },
        // Due campioni e non uno: `severity` è ciò che decide il tono con cui
        // il centro notifiche mostra il fatto, e `subject` è opzionale — con un
        // solo campione il mirror TS vedrebbe metà della forma.
        Event::Trouble {
            severity: Severity::Warning,
            subject: Some(DocId::new("a.md")),
            error: PluginError::Internal("indice non allineato".into()),
            gate: None,
        },
        Event::Trouble {
            severity: Severity::Failure,
            subject: None,
            error: PluginError::Internal("flush fallito".into()),
            gate: None,
        },
        // Il terzo campione è il lato pieno del campo (§17.3, decisione 0161):
        // il mirror deve esercitare anche un guasto che dice da quale porta del
        // panico è entrato, non solo i due con `gate: None`.
        Event::Trouble {
            severity: Severity::Warning,
            subject: Some(DocId::new("b.md")),
            error: PluginError::Internal("render esploso".into()),
            gate: Some(Gate::Command),
        },
        Event::TimerFired {
            owner: "com.acme.tasks".into(),
            timer: "sync".into(),
        },
    ];
    for and in &all {
        match and {
            Event::VaultOpened { .. }
            | Event::DocumentChanged { .. }
            | Event::DocumentRemoved { .. }
            | Event::DocumentRenamed { .. }
            | Event::IndexUpdated
            | Event::JobDone { .. }
            | Event::Overflow { .. }
            | Event::ViewInvalidated { .. }
            | Event::Custom { .. }
            | Event::TimerFired { .. }
            | Event::VaultClosed { .. }
            | Event::BatchEnded { .. }
            | Event::JobStarted { .. }
            | Event::JobProgress { .. }
            | Event::SettingChanged { .. }
            | Event::EntryChanged { .. }
            | Event::EntryRemoved { .. }
            | Event::EntryRenamed { .. }
            | Event::Trouble { .. } => {}
        }
    }
    all.iter().map(to_value).collect()
}

/// Un campione per ogni **attore** (decisione 0012), dentro il `Notice` che è ciò che il
/// ponte Tauri consegna davvero alla webview.
///
/// Il frontend non riceve più un `Event` nudo: senza questo campione il mirror
/// TS potrebbe continuare a dichiarare la forma vecchia e restare verde mentre
/// a runtime `e.type` è `undefined`.
fn notice_samples() -> Vec<Value> {
    let all = [
        Actor::User,
        Actor::Watcher,
        Actor::Kernel,
        Actor::Plugin {
            id: "fub.versioning".into(),
        },
    ];
    for a in &all {
        match a {
            Actor::User | Actor::Watcher | Actor::Kernel | Actor::Plugin { .. } => {}
        }
    }
    let mut out: Vec<Value> = all
        .into_iter()
        .map(|actor| {
            to_value(Notice::new(
                Event::DocumentChanged {
                    id: DocId::new("a"),
                    changes: None,
                },
                // `batch` come stringa: è un u64 pieno, come `VersionRef.hash`.
                Origin::by(actor).in_batch(Some(BatchId(u64::MAX))),
            ))
        })
        .collect();
    // Fuori da un lotto: `batch` è `null`, non assente — chi legge il mirror
    // deve trattarlo come `string | null`.
    out.push(to_value(Notice::of(Event::IndexUpdated)));
    out
}

/// Una spec che porta **ogni specie di parametro**: il mirror TS deve saperle
/// disegnare tutte, e un `param-kind` nuovo in Rust deve renderlo rosso.
fn command_spec_samples() -> Vec<Value> {
    let all = [
        ParamKind::Text,
        ParamKind::Number,
        ParamKind::Bool,
        ParamKind::Document,
        ParamKind::Documents,
        ParamKind::Choice(vec![Choice::new("uno", "Uno")]),
        // `Numbers` (decisione 0162): `at` di `note.task.toggle` è una lista.
        ParamKind::Numbers,
    ];
    for k in &all {
        match k {
            ParamKind::Text
            | ParamKind::Number
            | ParamKind::Bool
            | ParamKind::Document
            | ParamKind::Documents
            | ParamKind::Choice(_)
            | ParamKind::Numbers => {}
        }
    }
    let spec = all.into_iter().enumerate().fold(
        CommandSpec::new("test.every", "Tutte le specie")
            .describing("Un comando con un parametro per specie.")
            .with_keybinding("Mod-k")
            .offered_in(CommandSurface::Slash)
            .offered_in(CommandSurface::SlashSelection)
            .offered_in(CommandSurface::Toolbar)
            .with_scope(CommandScope::writing(CommandReach::Documents).irreversible()),
        |spec, (the, kind)| {
            spec.with_param(ParamSpec::new(format!("p{the}"), "P", kind).describing("un parametro"))
        },
    );
    let shape = |shape| ParamSpec::new("s", "S", ParamKind::Text).shaped(shape); // ogni forma
    let spec = spec.with_param(shape(ParamShape::Properties));
    let spec = spec.with_param(shape(ParamShape::note_in_folder("c", "s")));
    vec![
        to_value(spec),
        to_value(CommandSpec::new("test.min", "Minimo")),
    ]
}

/// Un esito per **ogni** effetto: il `match` esaustivo rende rosso un effetto
/// nuovo non campionato.
fn command_outcome_samples() -> Vec<Value> {
    let plan = CommandPlan::of_edits(
        "una nota",
        vec![PlannedEdit::new(
            DocId::new("a.md"),
            EditRequest::new(Revision::of("x"), vec![TextEdit::insert(0, "y")]),
        )],
    );
    let all = [
        CommandEffect::Done,
        CommandEffect::Navigate {
            doc: DocId::new("a.md"),
        },
        CommandEffect::Reveal {
            doc: DocId::new("a.md"),
            span: Span::new(3, 7),
        },
        CommandEffect::RunSearch { query: "q".into() },
        CommandEffect::Plan(plan),
        CommandEffect::Custom {
            ns: "p".into(),
            payload: Value::Null,
        },
        CommandEffect::OpenView {
            view: "v".into(),
            params: json!({"tag": "rust"}),
        },
    ];
    for and in &all {
        match and {
            CommandEffect::Done
            | CommandEffect::Navigate { .. }
            | CommandEffect::Reveal { .. }
            | CommandEffect::RunSearch { .. }
            | CommandEffect::Plan(_)
            | CommandEffect::Custom { .. }
            | CommandEffect::OpenView { .. } => {}
        }
    }
    let mut samples: Vec<Value> = all
        .into_iter()
        .map(|effect| to_value(CommandOutcome::notify("fatto").with_effect(effect)))
        .collect();
    // Le due specie di passo di un annullamento (§13.3), su un esito che le
    // porta davvero: senza, il mirror TS non vedrebbe mai il campo `undo` —
    // che è assente in tutti i campioni di sopra, perché il default è
    // «non annullabile».
    let mut steps = vec![UndoStep::Edit(PlannedEdit::new(
        DocId::new("a.md"),
        EditRequest::new(Revision::of("y"), vec![TextEdit::insert(0, "x")]),
    ))];
    steps.push(UndoStep::Command {
        command: "note.trash".into(),
        args: json!({"doc": "a.md"}),
    });
    for p in &steps {
        match p {
            UndoStep::Edit(_) | UndoStep::Command { .. } => {}
        }
    }
    samples.push(to_value(CommandOutcome::notify("fatto").undoable(Undo {
        label: "la creazione di «a.md»".into(),
        steps,
    })));
    // Un esito **a metà** (§23.14), con le due specie di guasto: quello che ha
    // un documento da nominare e quello che non ce l'ha. Come per `undo` qui
    // sopra, senza un campione che lo porti davvero il mirror TS non vedrebbe
    // mai il campo — il default è «non è mancato niente».
    samples.push(to_value(CommandOutcome::notify("fatto a metà").partially(
        Partial::of(
            12,
            10,
            vec![
                Failure::of(
                    DocId::new("dodici.md"),
                    PluginError::Conflict("scritta nel frattempo".into()),
                ),
                Failure::other(PluginError::PermissionDenied("sola lettura".into())),
            ],
        ),
    )));
    samples
}

/// I due conti, e le due specie di guasto: quello che ha un documento da
/// nominare e quello che non ce l'ha. Il secondo non è un caso di ripiego —
/// una chiave di impostazione saltata e un passo di annullamento che è un
/// comando non hanno un `DocId`, e chi disegna non deve dedurne uno.
fn partial_samples() -> Vec<Value> {
    vec![
        to_value(Partial {
            attempted: 12,
            done: 11,
            failures: vec![Failure::of(
                DocId::new("dodici.md"),
                PluginError::Conflict("scritta nel frattempo".into()),
            )],
        }),
        // Il caso in cui il resto non è vuoto: dodici davanti, dieci cambiate,
        // una caduta — e una su cui non è successo niente e nessuno ha detto
        // perché. È la quarta parte, quella che non ha un campo.
        to_value(Partial {
            attempted: 12,
            done: 10,
            failures: vec![Failure::other(PluginError::PermissionDenied(
                "sola lettura".into(),
            ))],
        }),
    ]
}

fn failure_samples() -> Vec<Value> {
    vec![
        to_value(Failure::of(
            DocId::new("a.md"),
            PluginError::Conflict("cambiata nel frattempo".into()),
        )),
        to_value(Failure::other(PluginError::BadArgs(
            "`privacy.telemetry` (un programma non la scrive)".into(),
        ))),
    ]
}

fn to_value<T: serde::Serialize>(v: T) -> Value {
    serde_json::to_value(v).expect("serializza")
}

/// Un campione per **ogni** variante del canale dati, domanda e risposta.
/// L'esaustività la garantisce il `match` senza `_`.
fn index_query_samples() -> Vec<Value> {
    // Una query composta: testo case-sensitive AND tag negato AND task AND
    // regex AND path AND file. Copre le foglie P04 e i flag del testo, così il
    // mirror TS deve saper costruire e leggere ogni discriminante.
    let composed = QueryExpr {
        any: vec![QueryClause {
            all: vec![
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::Text(TextQuery {
                        case_sensitive: true,
                        ..TextQuery::terms("rust")
                    }),
                },
                QueryLiteral {
                    negated: true,
                    predicate: QueryPredicate::Tag {
                        name: "archivio".into(),
                        descendants: true,
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::Task {
                        status: TaskStatus::Open,
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::Regex {
                        pattern: "TASK\\s+aperta".into(),
                        fields: vec![TextField::Body],
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::Path {
                        glob: "Work/*.md".into(),
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::File {
                        extension: "md".into(),
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::Scoped {
                        scope: fub_abi::query::TextScope::Section,
                        text: TextQuery::terms("rosa spina"),
                    },
                },
                QueryLiteral {
                    negated: false,
                    predicate: QueryPredicate::TaskDue {
                        min: None,
                        max: Some(fub_abi::query::DueBound {
                            date: "2026-10-19".into(),
                            inclusive: false,
                        }),
                    },
                },
            ],
        }],
    };
    let all = [
        IndexQuery::Documents {
            matching: composed,
            sort: None,
            select: PropertySelect::None,
            page: Some(Page::first(20)),
            excerpts: Excerpts::Attach,
        },
        IndexQuery::Backlinks {
            target: DocId::new("a.md"),
            page: None,
        },
        IndexQuery::Outline {
            doc: DocId::new("a.md"),
        },
        IndexQuery::Tags {
            matching: QueryExpr::all(),
            page: None,
        },
        IndexQuery::Neighbors {
            seeds: QueryExpr::all(),
            direction: LinkDirection::Outbound,
            depth: 1,
            page: None,
        },
        IndexQuery::PropertyValues {
            key: "tipo".into(),
            matching: QueryExpr::all(),
            page: None,
        },
        IndexQuery::VaultHealth {
            check: HealthCheck::BrokenLinks,
            page: None,
        },
        IndexQuery::Custom {
            ns: "terzi".into(),
            query: json!({"x": 1}),
        },
        IndexQuery::VaultStatus,
        IndexQuery::Jobs,
        IndexQuery::Settings { plugin: None },
        IndexQuery::Settings {
            plugin: Some("fub.versioning".into()),
        },
        IndexQuery::Organization,
        // Le tre specie di bersaglio (§13.1): il mirror deve reggerle tutte e
        // tre, perché chi chiede dice di che specie è il riferimento e non c'è
        // un'euristica che le indovini.
        IndexQuery::Resolve {
            target: LinkTarget::Wiki {
                page: "Nota".into(),
                heading: Some("Sezione".into()),
                block: None,
            },
            from: None,
        },
        IndexQuery::Resolve {
            target: LinkTarget::Path("../altra.md".into()),
            from: Some(DocId::new("x/y.md")),
        },
        IndexQuery::Resolve {
            target: LinkTarget::Url("https://example.org".into()),
            from: None,
        },
        // L'anagrafe (§14.1, §14.2): due campioni perché `of_kind` assente e
        // `of_kind` presente sono le due domande vere — «tutto ciò che c'è» e
        // «solo gli allegati» — e sul confine JSON la prima è `null`.
        IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        },
        IndexQuery::Entries {
            of_kind: Some(EntryKind::Asset),
            within: None,
            page: Some(Page {
                offset: 40,
                limit: 20,
            }),
        },
        // La lista **per cartella** (§14.4) e le cartelle stesse (§14.3): il
        // campione col raggio dice cosa disegna un livello di albero — i figli
        // diretti, non il sottoalbero.
        IndexQuery::Entries {
            of_kind: Some(EntryKind::Document),
            within: Some(FolderScope::direct("Progetti")),
            page: None,
        },
        IndexQuery::Folders {
            under: None,
            page: None,
        },
        IndexQuery::Folders {
            under: Some(FolderScope {
                path: "Progetti".into(),
                descendants: true,
            }),
            page: Some(Page {
                offset: 0,
                limit: 20,
            }),
        },
        IndexQuery::Drafts { page: None },
        IndexQuery::Drafts {
            page: Some(Page {
                offset: 0,
                limit: 20,
            }),
        },
        // La resa via canale dati (§1.6, decisione 0163): l'anteprima e
        // l'embed. Prima erano due comandi Tauri bespoke; adesso sono
        // `IndexQuery` come tutte le altre.
        IndexQuery::RenderPreview {
            doc: DocId::new("a.md"),
        },
        IndexQuery::RenderEmbed {
            page: "Nota".into(),
            heading: Some("Sezione".into()),
            block: None,
        },
        IndexQuery::SyntaxForms {
            doc: DocId::new("a.md"),
        },
        IndexQuery::RenderPrint {
            doc: DocId::new("a.md"),
        },
    ];
    // Il `match` esaustivo è la guardia: una variante nuova non compila finché
    // non ha un campione qui.
    for q in &all {
        match q {
            IndexQuery::Documents { .. }
            | IndexQuery::Backlinks { .. }
            | IndexQuery::Outline { .. }
            | IndexQuery::Tags { .. }
            | IndexQuery::Neighbors { .. }
            | IndexQuery::PropertyValues { .. }
            | IndexQuery::VaultHealth { .. }
            | IndexQuery::Custom { .. }
            | IndexQuery::VaultStatus
            | IndexQuery::Jobs
            | IndexQuery::Settings { .. }
            | IndexQuery::Organization
            | IndexQuery::Resolve { .. }
            | IndexQuery::Entries { .. }
            | IndexQuery::Folders { .. }
            | IndexQuery::Drafts { .. }
            | IndexQuery::RenderPreview { .. }
            | IndexQuery::RenderEmbed { .. }
            | IndexQuery::SyntaxForms { .. }
            | IndexQuery::RenderPrint { .. } => {}
        }
    }
    all.into_iter().map(to_value).collect()
}

fn index_result_samples() -> Vec<Value> {
    let all = [
        IndexResult::Documents(Paged::all(vec![DocumentMatch::of(DocId::new("a.md"))])),
        IndexResult::Backlinks(Paged::all(vec![BacklinkRef {
            source: DocId::new("b.md"),
            context: None,
        }])),
        IndexResult::Outline(vec![]),
        IndexResult::Tags(Paged::all(vec![TagCount {
            name: "rust".into(),
            count: 2,
        }])),
        IndexResult::Neighbors(Paged::all(vec![NeighborRef {
            doc: DocId::new("b.md"),
            via: DocId::new("a.md"),
            depth: 1,
        }])),
        IndexResult::PropertyValues(Paged::all(vec![])),
        IndexResult::VaultHealth(Paged::all(vec![])),
        IndexResult::Custom(json!({"x": 1})),
        // Un campione con il rilevamento **acceso e già inciampato**: con i
        // default (`false`, 0, `None`) il mirror non vedrebbe né un `true` né
        // una stringa dentro l'opzione, cioè metà della forma.
        IndexResult::VaultStatus(VaultStatus {
            watching: true,
            sync_failures: 1,
            last_sync_error: Some("Nota.md: frontmatter illeggibile".into()),
            // **Non il default**: `Ready` è lo stato a riposo, e un campione
            // che lo usasse non farebbe vedere al mirror nessuno degli altri
            // due — che sono quelli per cui questo campo esiste (§15.7).
            indexing: IndexingState::Running,
        }),
        // Due lavori in volo (§10.3): uno che racconta a che punto è e uno che
        // non racconta affatto, che sono le due forme che il centro attività
        // deve saper disegnare.
        IndexResult::Jobs(vec![
            JobStatus {
                id: JobId(1),
                job: "export".into(),
                plugin: "fub.transfer".into(),
                since: 1_700_000_000_000,
                progress: Some(JobProgress {
                    done: 12,
                    total: Some(300),
                    label: Some("esportando Diario/2026.md".into()),
                }),
            },
            JobStatus {
                id: JobId(2),
                job: "reindex".into(),
                plugin: "fub.search".into(),
                since: 1_700_000_000_500,
                progress: None,
            },
        ]),
        // Le impostazioni risolte: un interruttore col default, e una scelta
        // decisa per questo vault. Le due righe insieme sono ciò che il pannello
        // disegna — schema, valore, provenienza — e sono qui perché il valore
        // sul confine JSON è **nudo** (`true`, `"scuro"`) e il mirror deve
        // reggerlo senza etichetta.
        IndexResult::Settings(vec![
            SettingEntry {
                spec: SettingSpec::toggle("versioning.enabled", "Versioning", true)
                    .describing("Tiene uno storico delle modifiche.")
                    .grouped("Vault")
                    .program_writable(),
                value: SettingValue::Toggle(true),
                source: SettingSource::Default,
            },
            SettingEntry {
                spec: SettingSpec::new(
                    "appearance.theme",
                    "Tema",
                    SettingKind::Choice {
                        default: "auto".into(),
                        options: vec![
                            UiOption::new("auto", "Automatico"),
                            UiOption::new("scuro", "Scuro"),
                        ],
                    },
                )
                .for_machine(),
                value: SettingValue::Text("scuro".into()),
                source: SettingSource::Machine,
            },
        ]),
        // L'organizzazione del vault (§11.3): un record e non una lista, con un
        // campione per campo — o il mirror TS non proverebbe le mappe.
        IndexResult::Organization(fub_abi::organization::Organization {
            icons: [("note/a.md".to_string(), "📌".to_string())]
                .into_iter()
                .collect(),
            pinned: vec!["note/a.md".into()],
            order: [("note".to_string(), vec!["a.md".to_string()])]
                .into_iter()
                .collect(),
            spaces: vec!["note".into()],
        }),
        // Le due risposte di `resolve` (§13.1). Il `None` è qui perché è metà
        // del valore della variante — un link rotto, un URL e una nota
        // rinominata via da sotto danno tutti e tre quello — e perché sul
        // confine JSON è `null`, che è la forma che il mirror deve reggere.
        // E le due forme del `Some`: il documento nudo (un `[[Nota]]`) e il
        // documento con il punto dentro (un `[[Nota#^blocco]]`, decisione
        // 0049), che è la metà di risposta che prima non aveva dove stare.
        IndexResult::Resolved(Some(ResolvedRef::doc(DocId::new("note/a.md")))),
        IndexResult::Resolved(Some(ResolvedRef {
            doc: DocId::new("note/a.md"),
            at: Some(
                DocPosition::at(Span::new(42, 96), Revision::new("0123456789abcdef"))
                    .with_anchor("abc123"),
            ),
        })),
        IndexResult::Resolved(None),
        // L'anagrafe risponde a pagine, e le tre voci sono le tre specie: un
        // documento con l'impronta (qualcuno ne ha già letto i byte), un
        // allegato senza (nessuno li legge apposta), e un file che nessuno sa
        // cosa sia — che è metà della ragione per cui l'anagrafe esiste.
        IndexResult::Entries(Paged::all(vec![
            VaultEntry {
                id: DocId::new("note/a.md"),
                kind: EntryKind::Document,
                size: 1_024,
                mtime: 1_769_000_000_000,
                fingerprint: Some(Revision::new("0123456789abcdef")),
            },
            VaultEntry {
                id: DocId::new("allegati/foto.png"),
                kind: EntryKind::Asset,
                size: 204_800,
                mtime: 1_769_000_001_000,
                fingerprint: None,
            },
            VaultEntry {
                id: DocId::new("archivio.zip"),
                kind: EntryKind::Unknown,
                size: 9_000_000,
                mtime: 1_769_000_002_000,
                fingerprint: None,
            },
        ])),
        // Le cartelle (§14.3): una con dentro qualcosa e una vuota — la
        // seconda è ciò che prima non poteva esistere, perché una cartella
        // nasceva dal path di un file.
        IndexResult::Folders(Paged::all(vec![
            VaultFolder {
                path: "note".into(),
                folders: 1,
                entries: 12,
            },
            VaultFolder {
                path: "note/bozze".into(),
                folders: 0,
                entries: 0,
            },
        ])),
        // La resa via canale dati (§1.6, decisione 0163): l'anteprima e
        // l'embed. Il `RenderedDocument` vuoto basta al mirror, che prova la
        // forma del record e non l'HTML.
        IndexResult::RenderPreview(RenderedDocument::default()),
        IndexResult::RenderEmbed(EmbedContent {
            doc_id: "note/a.md".into(),
            content: RenderedDocument::default(),
        }),
        IndexResult::SyntaxForms(vec![SyntaxForm {
            name: "terzi:spoiler".into(),
            trigger: Some(SyntaxTrigger::Inline {
                open: "||".into(),
                close: "||".into(),
            }),
        }]),
        IndexResult::RenderPrint(RenderedDocument::default()),
    ];
    for r in &all {
        match r {
            IndexResult::Documents(_)
            | IndexResult::Backlinks(_)
            | IndexResult::Outline(_)
            | IndexResult::Tags(_)
            | IndexResult::Neighbors(_)
            | IndexResult::PropertyValues(_)
            | IndexResult::VaultHealth(_)
            | IndexResult::Custom(_)
            | IndexResult::VaultStatus(_)
            | IndexResult::Jobs(_)
            | IndexResult::Settings(_)
            | IndexResult::Organization(_)
            | IndexResult::Resolved(_)
            | IndexResult::Entries(_)
            | IndexResult::Folders(_)
            | IndexResult::Drafts(_)
            | IndexResult::RenderPreview(_)
            | IndexResult::RenderEmbed(_)
            | IndexResult::SyntaxForms(_)
            | IndexResult::RenderPrint(_) => {}
        }
    }
    all.into_iter().map(to_value).collect()
}

/// Un campione per **ogni specie** di impostazione (§11.1). L'esaustività la
/// garantisce il `match` senza `_`: una specie nuova in Rust non compila finché
/// non è qui, e da qui arriva al pannello — che il form lo genera la shell.
fn setting_spec_samples() -> Vec<Value> {
    let all = [
        SettingKind::Toggle { default: true },
        SettingKind::Number {
            default: 14.0,
            min: Some(8.0),
            max: Some(72.0),
        },
        SettingKind::Text {
            default: "Diario".into(),
        },
        SettingKind::Choice {
            default: "auto".into(),
            options: vec![
                UiOption::new("auto", "Automatico"),
                UiOption::new("scuro", "Scuro"),
            ],
        },
        SettingKind::List {
            default: vec!["fub.stats".into()],
        },
    ];
    for k in &all {
        match k {
            SettingKind::Toggle { .. }
            | SettingKind::Number { .. }
            | SettingKind::Text { .. }
            | SettingKind::Choice { .. }
            | SettingKind::List { .. } => {}
        }
    }
    all.into_iter()
        .enumerate()
        .map(|(the, kind)| {
            let spec = SettingSpec::new(format!("prova.k{the}"), "Prova", kind)
                .describing("Cosa fa, in prosa.")
                .grouped("Prova");
            // Una scrivibile da un programma e le altre no: è la riga della
            // decisione 0010 chiusa per chiave, e il mirror deve vedere
            // entrambe le forme; così il sottogruppo, che serde omette vuoto.
            to_value(match the {
                0 => spec.program_writable(),
                1 => spec.subgrouped("Sotto"),
                _ => spec,
            })
        })
        .collect()
}

fn grid_samples() -> Vec<Value> {
    let key = GridCellKey {
        sheet: "sheet-1".into(),
        row: "row-1".into(),
        column: "column-1".into(),
    };
    let style = GridCellStyle {
        bold: true,
        italic: false,
        text_color: Some("#111".into()),
        fill_color: None,
        horizontal: Some(GridHorizontalAlign::Center),
        number_format: Some("0.00".into()),
        ..GridCellStyle::default()
    };
    let revision = Revision::of("rev-1");
    vec![
        to_value(GridSurfaceSpec::bytes("workbook", "xlsx")),
        to_value(GridSheet {
            id: "sheet-1".into(),
            name: "Foglio 1".into(),
            row_count: 4,
            column_count: 3,
        }),
        to_value(GridRow {
            id: "row-1".into(),
            index: 0,
            height: Some(24.0),
            hidden: false,
        }),
        to_value(GridColumn {
            id: "column-1".into(),
            index: 0,
            width: Some(120.0),
            hidden: false,
        }),
        to_value(key.clone()),
        to_value(style),
        to_value(GridWindowRequest {
            revision: revision.clone(),
            sheet: "sheet-1".into(),
            row_start: 0,
            row_count: 1,
            column_start: 0,
            column_count: 1,
            known_media: Vec::new(),
        }),
        to_value(GridCellPatch {
            cell: key.clone(),
            before: Some("=1+1".into()),
            after: "=2+2".into(),
        }),
        to_value(GridApplyRequest {
            revision: revision.clone(),
            patches: vec![GridCellPatch {
                cell: key.clone(),
                before: Some("=1+1".into()),
                after: "=2+2".into(),
            }],
        }),
        to_value(GridSourceEdit {
            from: 0,
            to: 3,
            deleted: "=1".into(),
            inserted: "=2".into(),
        }),
        to_value(GridCommit {
            revision: Revision::of("rev-2"),
            edit: GridSourceEdit {
                from: 0,
                to: 3,
                deleted: "=1".into(),
                inserted: "=2".into(),
            },
            invalidation: GridInvalidation::Cells(vec![key]),
        }),
    ]
}

/// I campioni della versione 2: ogni forma di `GridValue`, una cella bloccata
/// e una segnata, un avviso e un conflitto.
fn grid_bytes_samples() -> (Value, Value, Value, Vec<Value>) {
    let key = GridCellKey {
        sheet: "s1".into(),
        row: "r0".into(),
        column: "c0".into(),
    };
    let style = GridCellStyle {
        bold: false,
        italic: true,
        text_color: None,
        fill_color: Some("#ffeeaa".into()),
        horizontal: Some(GridHorizontalAlign::Distributed),
        number_format: Some("0.00%".into()),
        font: Some("Aptos Narrow".into()),
        font_size: Some(10.5),
        underline: Some(GridUnderline::DoubleAccounting),
        strike: true,
        script: Some(GridScript::Superscript),
        vertical: Some(GridVerticalAlign::Center),
        wrap: true,
        shrink: false,
        indent: 2,
        rotation: GRID_STACKED_ROTATION,
        borders: GridBorders {
            top: Some(GridBorder {
                style: GridBorderStyle::MediumDashDotDot,
                color: Some("#203040".into()),
            }),
            diagonal_up: Some(GridBorder {
                style: GridBorderStyle::Hair,
                color: None,
            }),
            ..GridBorders::default()
        },
    };
    let values = vec![
        GridValue::Blank,
        GridValue::Number(0.25),
        GridValue::Text("tre".into()),
        GridValue::Boolean(true),
        GridValue::Error("#N/A".into()),
    ];
    let cells: Vec<GridBytesCell> = values
        .into_iter()
        .enumerate()
        .map(|(the, value)| GridBytesCell {
            key: GridCellKey {
                row: format!("r{the}"),
                ..key.clone()
            },
            input: "=A1*2".into(),
            style: u32::from(the > 0),
            value,
            display: "25.00%".into(),
            lock: (the == 1).then(|| "spill".into()),
            stale: the == 2,
            conflict: the == 3,
            data_bar: (the == 1).then(|| GridDataBar {
                fraction: 0.25,
                color: "#638ec6".into(),
                gradient: true,
            }),
            icon: (the == 2).then(|| GridIcon {
                set: "3Arrows".into(),
                index: 1,
            }),
            comment: (the == 3).then(|| GridComment {
                author: "Ada".into(),
                text: "Da rivedere".into(),
                threaded: true,
                resolved: false,
                replies: vec![GridCommentReply {
                    author: "Bruno".into(),
                    text: "Fatto".into(),
                }],
            }),
            link: (the == 4).then(|| GridLink {
                target: "Conti!A1".into(),
                tooltip: Some("Torna su".into()),
                external: false,
            }),
        })
        .collect();
    let session = GridBytesSession {
        instance: "xlsx-1".into(),
        revision: Revision::of("rev-2"),
        sheets: vec![GridSheet {
            id: "s1".into(),
            name: "Conti".into(),
            row_count: 100,
            column_count: 26,
        }],
        active: "s1".into(),
        hidden: vec!["s1".into()],
        notices: vec![GridNotice {
            code: "uncomputed".into(),
            count: 2,
        }],
        conflicts: vec![key.clone()],
        commands: grid_catalog(),
        book: GridBook {
            names: vec!["Aliquota".into(), "Totali".into()],
            calculation: GridCalculation::Manual,
            protected: true,
            ..GridBook::default()
        },
    };
    let window = GridBytesWindow {
        revision: Revision::of("rev-2"),
        sheet: "s1".into(),
        row_start: 0,
        column_start: 0,
        total_rows: 100,
        total_columns: 26,
        rows: vec![GridRow {
            id: "r0".into(),
            index: 0,
            height: None,
            hidden: false,
        }],
        columns: vec![GridColumn {
            id: "c0".into(),
            index: 0,
            width: Some(64.0),
            hidden: true,
        }],
        cells: cells.clone(),
        styles: vec![GridCellStyle::default(), style],
        merges: vec![GridMerge {
            row: 0,
            column: 0,
            rows: 2,
            columns: 1,
        }],
        view: GridSheetView {
            frozen_rows: 1,
            frozen_columns: 0,
            gridlines: false,
            headings: true,
            zoom: 125,
            right_to_left: false,
            mode: GridViewMode::PageLayout,
            formulas: true,
            protected: true,
            print_gridlines: true,
            print_headings: false,
        },
        tables: vec![GridTable {
            name: "Spese".into(),
            row: 0,
            column: 0,
            rows: 3,
            columns: 2,
            header_row: true,
            totals_row: false,
            banded_rows: true,
            banded_columns: false,
            first_column: false,
            last_column: true,
            filter_button: true,
            style: "TableStyleMedium2".into(),
        }],
        objects: vec![
            GridObject {
                kind: GridObjectKind::Chart,
                id: 1,
                row: 2,
                column: 1,
                dx: 4.0,
                dy: 0.0,
                width: 320.0,
                height: 200.0,
                alt: "Vendite".into(),
                svg: Some("<svg xmlns=\"http://www.w3.org/2000/svg\"/>".into()),
                media: None,
                shape: None,
                missing: None,
            },
            GridObject {
                kind: GridObjectKind::Image,
                id: 2,
                row: 0,
                column: 3,
                dx: 0.0,
                dy: 0.0,
                width: 48.0,
                height: 48.0,
                alt: "Il logo".into(),
                svg: None,
                media: Some(GridMedia {
                    mime: "image/png".into(),
                    key: "0123456789abcdef0123456789abcdef".into(),
                    data: Some("iVBORw0KGgo=".into()),
                }),
                shape: None,
                missing: None,
            },
            GridObject {
                kind: GridObjectKind::Shape,
                id: 3,
                row: 5,
                column: 0,
                dx: 0.0,
                dy: 2.5,
                width: 120.0,
                height: 40.0,
                alt: String::new(),
                svg: None,
                media: None,
                shape: Some(GridShape {
                    kind: GridShapeKind::TextBox,
                    fill: Some("#4472C4".into()),
                    line: None,
                    text: "Totale".into(),
                    font: Some("Calibri".into()),
                    font_size: 11.0,
                    bold: true,
                    italic: false,
                    text_color: "#000000".into(),
                    align: GridShapeAlign::Left,
                    anchor: GridShapeAnchor::Top,
                    right_to_left: false,
                }),
                missing: None,
            },
            GridObject {
                kind: GridObjectKind::Image,
                id: 4,
                row: 8,
                column: 0,
                dx: 0.0,
                dy: 0.0,
                width: 64.0,
                height: 64.0,
                alt: String::new(),
                svg: None,
                media: None,
                shape: None,
                missing: Some(GridObjectMissing::Unsupported),
            },
        ],
    };
    window
        .validate()
        .expect("la finestra del campione è valida");
    (
        to_value(GridNotice {
            code: "macros".into(),
            count: 1,
        }),
        to_value(session),
        to_value(window),
        cells.into_iter().map(to_value).collect(),
    )
}

/// Un catalogo con un comando acceso e uno spento, con il perché.
fn grid_catalog() -> Vec<GridCommandState> {
    vec![
        GridCommandState {
            id: "home.bold".into(),
            enabled: true,
            reason: None,
        },
        GridCommandState {
            id: "home.mergeCenter".into(),
            enabled: false,
            reason: Some("the selection is a single cell".into()),
        },
    ]
}

/// La richiesta di un comando e l'esito, con il risultato e una finestra di
/// dialogo chiesta.
fn grid_command_samples() -> (Value, Value, Value) {
    let selection = GridSelection {
        sheet: "s1".into(),
        selection: "A1:B2,$D$4".into(),
        active: "A1".into(),
    };
    let request = GridCommandRequest {
        revision: Revision::of("rev-2"),
        command: GridCommand {
            id: "edit.copy".into(),
            params: r#"{"html":true}"#.into(),
            sheet: selection.sheet.clone(),
            selection: selection.selection.clone(),
            active: selection.active.clone(),
        },
    };
    let outcome = GridCommandOutcome {
        commit: GridCommit {
            revision: Revision::of("rev-2"),
            edit: GridSourceEdit {
                from: 0,
                to: 0,
                deleted: String::new(),
                inserted: String::new(),
            },
            invalidation: GridInvalidation::Cells(Vec::new()),
        },
        sheets: vec![GridSheet {
            id: "s1".into(),
            name: "Conti".into(),
            row_count: 100,
            column_count: 26,
        }],
        hidden: Vec::new(),
        selection: selection.clone(),
        result: Some(r#"{"range":"A1:B2","text":"1\t2"}"#.into()),
        dialog: Some(GridDialog {
            id: "pasteSpecial".into(),
            params: "{}".into(),
        }),
        commands: grid_catalog(),
        book: GridBook::default(),
    };
    (to_value(selection), to_value(request), to_value(outcome))
}

/// I giornali della versione 2 e i loro rebase, scritti dal Rust: la shell
/// riporta il suo giornale sui byte salvati con la stessa regola, e il testo
/// che scrive deve essere quello canonico byte per byte.
fn grid_journal_samples() -> Vec<Value> {
    let key = |row: &str, column: &str| GridCellKey {
        sheet: "s1".into(),
        row: row.into(),
        column: column.into(),
    };
    let journal = |entries: &[(GridCellKey, &str, &str)]| {
        let mut journal = GridJournal::new();
        for (key, before, after) in entries {
            journal
                .record(key.clone(), (*before).into(), (*after).into())
                .unwrap();
        }
        journal
    };
    let commands = |commands: &[(&str, &str)]| {
        let mut journal = GridJournal::new();
        for (id, params) in commands {
            journal
                .push_command(GridCommand {
                    id: (*id).into(),
                    params: (*params).into(),
                    sheet: "s1".into(),
                    selection: "A1:B2,$D$4".into(),
                    active: "A1".into(),
                })
                .unwrap();
        }
        journal
    };
    // Il salvataggio ha scritto `saved`; nel frattempo la shell è andata
    // avanti fino a `current`.
    let cases = [
        // Niente è cambiato durante il salvataggio: il giornale si svuota.
        (
            journal(&[(key("r0", "c0"), "1", "2")]),
            journal(&[(key("r0", "c0"), "1", "2")]),
        ),
        // Una cella cambiata ancora e una nuova restano, con il disco come
        // `before`; l'ordine è quello delle chiavi come byte (`r10` < `r2`).
        (
            journal(&[
                (key("r0", "c0"), "1", "3"),
                (key("r10", "c1"), "", "x"),
                (key("r2", "c0"), "\"virgolette\" e \\ e \n", "è\u{1f}"),
            ]),
            journal(&[(key("r0", "c0"), "1", "2")]),
        ),
        // Una cella tornata al suo input durante il salvataggio rientra, per
        // riportarlo sul disco.
        (journal(&[]), journal(&[(key("r0", "c0"), "1", "2")])),
        // Di comandi: esce il prefisso salvato, resta ciò che segue; i
        // parametri restano il testo che erano, con virgolette e accenti.
        (
            commands(&[
                ("home.bold", "{}"),
                ("cell.set", r#"{"input":"=\"è\"&A2"}"#),
            ]),
            commands(&[("home.bold", "{}")]),
        ),
        // L'ultimo comando salvato si è annullato durante il salvataggio:
        // resta nei byte, e lo si conta.
        (
            commands(&[("home.bold", "{}")]),
            commands(&[("home.bold", "{}"), ("home.italic", "{}")]),
        ),
        // Un giornale di comandi sopra un salvataggio di celle resta com'è.
        (
            commands(&[("cell.set", r#"{"input":"2"}"#)]),
            journal(&[(key("r0", "c0"), "1", "2")]),
        ),
    ];
    cases
        .iter()
        .map(|(current, saved)| {
            json!({
                "current": current.to_text(),
                "saved": saved.to_text(),
                "rebased": current.rebase(saved).to_text(),
                "reverted": current.reverted_by(saved),
            })
        })
        .collect()
}

/// La fixture attesa, costruita dai tipi Rust.
/// I campioni del disegno (`fub_abi::drawing`): ogni record, le due forme di
/// `DrawingChange`, ogni specie di evento, ogni strumento, ogni rifiuto e un
/// esito con l'anteprima e uno con le operazioni. Le revisioni sono `u64`
/// oltre 2^53 apposta: viaggiano come stringhe.
fn drawing_samples() -> Value {
    let revision = u64::MAX - 1;
    let loss = |kind| DrawingLoss {
        element: "/svg/g[1]/foreignObject[1]".into(),
        kind,
        detail: "foreignObject".into(),
    };
    let kinds = [
        DrawingPointerKind::Down,
        DrawingPointerKind::Drag,
        DrawingPointerKind::Move,
        DrawingPointerKind::DoubleClick,
        DrawingPointerKind::Up,
    ];
    let pointers: Vec<DrawingPointer> = kinds
        .into_iter()
        .enumerate()
        .map(|(the, kind)| DrawingPointer {
            kind,
            x: 10.0 + the as f64,
            y: 20.5,
            pressure: if kind == DrawingPointerKind::Up {
                0.0
            } else {
                0.5
            },
            shift: the == 1,
            alt: the == 2,
            cmd: the == 3,
        })
        .collect();
    let snap = DrawingSnap {
        grid: Some(10.0),
        free: true,
        guides: Some(false),
        points: Some(false),
        glyphs: Some(true),
    };
    let style = DrawingStyle {
        stroke: "#000000".into(),
        width: 4.0,
        fill: Some("#ffffff".into()),
        fill_opacity: Some(0.14),
        stroke_opacity: Some(1.0),
    };
    let frame = DrawingFrame {
        matrix: [0.5, 0.25, -0.25, 0.5, 10.0, 20.0],
        bounds: [95.0, 95.0, 205.0, 155.0],
        geometry: [100.0, 100.0, 200.0, 150.0],
    };
    let tools = [
        DrawingTool::Select,
        DrawingTool::Rect,
        DrawingTool::Ellipse,
        DrawingTool::Line,
        DrawingTool::Arrow,
        DrawingTool::Text,
        DrawingTool::Engine { id: "pen".into() },
    ];
    // Ogni specie di ingresso da tastiera, per lo strumento del motore.
    let inputs = vec![
        DrawingInput::Key {
            key: "Enter".into(),
            code: "Enter".into(),
            mods: DrawingKeyMods {
                shift: true,
                alt: false,
                cmd: false,
                ctrl: true,
            },
            pressed: true,
        },
        DrawingInput::Ime {
            preedit: "かな".into(),
            active: Some([0, 2]),
        },
        DrawingInput::Ime {
            preedit: String::new(),
            active: None,
        },
        DrawingInput::Text {
            text: "仮名".into(),
        },
    ];
    let phases = [
        DrawingPhase::Preview,
        DrawingPhase::Commit,
        DrawingPhase::Cancel,
    ];
    let gestures: Vec<Value> = tools
        .into_iter()
        .enumerate()
        .map(|(the, tool)| {
            let select = tool == DrawingTool::Select;
            let text = tool == DrawingTool::Text;
            let engine = matches!(tool, DrawingTool::Engine { .. });
            to_value(DrawingGesture {
                revision,
                phase: phases[the % phases.len()],
                tool,
                layer: (the % 2 == 0).then(|| "l1a2b3c4d".into()),
                selection: if select {
                    vec!["oa1a1a1a1".into()]
                } else {
                    Vec::new()
                },
                zoom: 1.5,
                snap,
                style: (!select).then(|| style.clone()),
                text: text.then(|| "Testo".into()),
                frame: select.then_some(frame),
                events: pointers.clone(),
                inputs: if engine { inputs.clone() } else { Vec::new() },
                anchors: if engine {
                    vec![DrawingAnchor {
                        element: "oc1c1c1c1".into(),
                        subpath: 0,
                        anchor: 1,
                        at: [100.0, 60.0],
                        end: false,
                    }]
                } else {
                    Vec::new()
                },
            })
        })
        .collect();
    let edit = DrawingEdit {
        from: 4,
        to: 5,
        deleted: "a".into(),
        inserted: "bc".into(),
    };
    let preview = DrawingPreview {
        shape: Some(json!({"tag": "rect", "attrs": {"id": "@1", "x": "0"}})),
        matrix: Some([1.0, 0.0, 0.0, 1.0, 7.0, 5.0]),
        marquee: Some([0.0, 0.0, 10.0, 20.0]),
        overlays: Vec::new(),
    };
    // Ogni specie di segno di uno strumento del motore, con ogni ruolo.
    let roles = [
        DrawingOverlayRole::Selection,
        DrawingOverlayRole::Guide,
        DrawingOverlayRole::Preview,
        DrawingOverlayRole::Measure,
        DrawingOverlayRole::Perspective,
    ];
    let overlays = vec![
        DrawingOverlay::Marquee {
            rect: [1.0, 2.0, 30.0, 40.0],
        },
        DrawingOverlay::Path {
            d: "M0 0 C10 0 20 10 20 20".into(),
            role: roles[2],
            width: 1.0,
            dashed: false,
        },
        DrawingOverlay::Line {
            a: [0.0, 0.0],
            b: [10.0, 0.0],
            role: roles[1],
            dashed: true,
        },
        DrawingOverlay::Anchor {
            at: [20.0, 20.0],
            role: roles[0],
            filled: true,
            size: 7.0,
        },
        DrawingOverlay::CurvePoint {
            at: [5.0, 5.0],
            role: roles[0],
            filled: false,
            size: 6.0,
        },
        DrawingOverlay::Handle {
            at: [10.0, 0.0],
            role: roles[0],
        },
        DrawingOverlay::Label {
            at: [3.0, 4.0],
            text: "anchor".into(),
            role: roles[1],
        },
        DrawingOverlay::Measure {
            at: [3.0, 4.0],
            text: "W: 20 px".into(),
        },
        DrawingOverlay::Distance {
            a: [0.0, 0.0],
            b: [0.0, 12.0],
            text: "12 px".into(),
            role: roles[3],
        },
        DrawingOverlay::Highlight {
            quad: [[0.0, 0.0], [5.0, 0.0], [5.0, 5.0], [0.0, 5.0]],
            role: roles[0],
        },
        DrawingOverlay::Swatch {
            at: [8.0, 8.0],
            color: "#d55e00ff".into(),
            selected: true,
        },
        DrawingOverlay::GridLine {
            a: [0.0, 0.0],
            b: [100.0, 50.0],
            role: roles[4],
        },
    ];
    let engine_preview = DrawingPreview {
        overlays: overlays.clone(),
        ..DrawingPreview::default()
    };
    let state = DrawingToolState {
        busy: true,
        transforming: false,
        wants_text: true,
        composing: true,
        cursor: "pen_close".into(),
        options: json!({"rubber_band": true}),
        anchors: vec![DrawingAnchor {
            element: "p1".into(),
            subpath: 0,
            anchor: 2,
            at: [12.5, -3.0],
            end: true,
        }],
        switch_tool: Some("type".into()),
        claims_keys: vec!["Delete".into()],
    };
    let reasons: Vec<Value> = [
        DrawingDisabledReason::NoSelection,
        DrawingDisabledReason::NeedsPath,
        DrawingDisabledReason::NeedsText,
        DrawingDisabledReason::NeedsGroup,
        DrawingDisabledReason::NeedsTwo,
        DrawingDisabledReason::NeedsAnchors,
        DrawingDisabledReason::FubInk,
        DrawingDisabledReason::ReadOnly,
        DrawingDisabledReason::Unmapped,
        DrawingDisabledReason::Other {
            text: "Niente da cambiare".into(),
        },
    ]
    .into_iter()
    .map(to_value)
    .collect();
    let refusals = [
        DrawingRefusal::Stale,
        DrawingRefusal::Unmapped,
        DrawingRefusal::Empty,
        DrawingRefusal::Unsupported,
        DrawingRefusal::TooLarge,
        DrawingRefusal::Closed,
        DrawingRefusal::NotReady,
        DrawingRefusal::Locked,
        DrawingRefusal::Hidden,
        DrawingRefusal::NoMemory,
        DrawingRefusal::NoPreview,
        DrawingRefusal::UnknownTool,
    ];
    let mut outcomes = vec![
        to_value(DrawingOutcome {
            revision,
            preview: Some(preview.clone()),
            ops: None,
            selection: vec!["oa1a1a1a1".into()],
            losses: Vec::new(),
            refused: None,
            frame: None,
            state: None,
            reading: None,
        }),
        to_value(DrawingOutcome {
            revision,
            preview: None,
            ops: Some(r#"[{"op":"set","id":"oa1a1a1a1","attrs":{"x":"7"}}]"#.into()),
            selection: vec!["oa1a1a1a1".into(), "ob2b2b2b2".into()],
            losses: vec![loss(DrawingLossKind::Approximated)],
            refused: None,
            frame: Some(frame),
            state: None,
            reading: None,
        }),
        // L'anteprima di uno strumento del motore: solo segni, con lo stato.
        to_value(DrawingOutcome {
            revision,
            preview: Some(engine_preview.clone()),
            ops: None,
            selection: Vec::new(),
            losses: Vec::new(),
            refused: None,
            frame: None,
            state: Some(state.clone()),
            reading: Some(json!({"bounds": [0, 0, 20, 20]})),
        }),
    ];
    outcomes.extend(refusals.into_iter().map(|refused| {
        to_value(DrawingOutcome {
            revision,
            preview: None,
            ops: None,
            selection: Vec::new(),
            losses: Vec::new(),
            refused: Some(refused),
            frame: None,
            state: None,
            reading: None,
        })
    }));
    json!({
        "DrawingOpen": [to_value(DrawingOpen {
            instance: "drawing-1".into(),
            revision,
            mapped: 12,
            unmapped: 1,
            losses: vec![
                loss(DrawingLossKind::Unmapped),
                loss(DrawingLossKind::Approximated),
                loss(DrawingLossKind::Unsupported),
            ],
        })],
        "DrawingLoss": [to_value(loss(DrawingLossKind::Unmapped))],
        "DrawingSync": [
            to_value(DrawingSync {
                revision,
                change: DrawingChange::Edits {
                    edits: vec![edit.clone()],
                    length_before: 10,
                    length_after: 11,
                },
            }),
            to_value(DrawingSync {
                revision,
                change: DrawingChange::Text { text: "<svg/>\n".into() },
            }),
        ],
        "DrawingEdit": [to_value(edit)],
        "DrawingSynced": [to_value(DrawingSynced { revision })],
        "DrawingPointer": pointers.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingSnap": [to_value(snap), to_value(DrawingSnap::default())],
        "DrawingStyle": [to_value(style)],
        "DrawingFrame": [to_value(frame)],
        "DrawingGesture": gestures,
        "DrawingPreview": [
            to_value(preview),
            to_value(engine_preview),
            to_value(DrawingPreview::default()),
        ],
        "DrawingOutcome": outcomes,
        "DrawingCommandInfo": [
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_STROKE_COLOR.into(),
                enabled: true,
                disabled_reason: None,
            }),
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_FILL_COLOR.into(),
                enabled: false,
                disabled_reason: Some(DrawingDisabledReason::NoSelection),
            }),
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_WIDTH.into(),
                enabled: false,
                disabled_reason: Some(DrawingDisabledReason::Other {
                    text: "Niente da cambiare".into(),
                }),
            }),
        ],
        "DrawingDisabledReason": reasons,
        "DrawingInput": inputs.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingOverlay": overlays.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingToolState": [to_value(state)],
        "DrawingCommandRequest": [
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_STROKE_COLOR.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: json!("#d55e00"),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_FILL_COLOR.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: Value::Null,
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_WIDTH.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: json!(2.5),
                preview: true,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_TOOL_OPTION.into(),
                selection: Vec::new(),
                value: json!({"strumento": "pen", "chiave": "rubber_band", "valore": false}),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_TOOL_STATE.into(),
                selection: Vec::new(),
                value: json!({"strumento": "directSelection"}),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_FAMILY_PREPARE.into(),
                selection: Vec::new(),
                value: json!({"famiglia": "tracciati"}),
                preview: false,
            }),
        ],
    })
}

fn expected() -> Value {
    // Un errore concreto per provare che anche `PluginError` (dentro `JobDone`)
    // ha una forma che il lato TS può trattare come opaca.
    let _ = PluginError::BadArgs("x".into());
    let grid = grid_samples();
    let (grid_notice, grid_bytes_session, grid_bytes_window, grid_bytes_cells) =
        grid_bytes_samples();
    let (grid_selection, grid_command_request, grid_command_outcome) = grid_command_samples();
    let mut fixture = json!({
        "GridSelection": [grid_selection],
        "GridCommandState": grid_catalog().into_iter().map(to_value).collect::<Vec<_>>(),
        "GridCommandRequest": [grid_command_request],
        "GridCommandOutcome": [grid_command_outcome],
        "GridNotice": [grid_notice],
        "GridBytesSession": [grid_bytes_session],
        "GridBytesWindow": [grid_bytes_window],
        "GridBytesCell": grid_bytes_cells,
        "GridJournalRebase": grid_journal_samples(),
        "GridSurfaceSpec": [grid[0].clone()],
        "GridSheet": [grid[1].clone()],
        "GridRow": [grid[2].clone()],
        "GridColumn": [grid[3].clone()],
        "GridCellKey": [grid[4].clone()],
        "GridCellStyle": [grid[5].clone()],
        "GridWindowRequest": [grid[6].clone()],
        "GridCellPatch": [grid[7].clone()],
        "GridApplyRequest": [grid[8].clone()],
        "GridSourceEdit": [grid[9].clone()],
        "GridCommit": [grid[10].clone()],
        "UiNode": ui_node_samples(),
        "ViewUpdate": view_update_samples(),
        "KernelEvent": event_samples(),
        "KernelNotice": notice_samples(),
        "Span": [to_value(Span::new(3, 7))],
        "SettingSpec": setting_spec_samples(),
        // Le tre provenienze, perché è da quelle che il pannello decide cosa
        // dire («la stai sovrascrivendo per questo vault») e se mostrare
        // «azzera»: con un campione solo non si vedrebbe nessuna delle due.
        "SettingEntry": [
            to_value(SettingEntry {
                spec: SettingSpec::toggle("versioning.enabled", "Versioning", true)
                    .describing("Tiene uno storico delle modifiche.")
                    .grouped("Vault")
                    .program_writable(),
                value: SettingValue::Toggle(true),
                source: SettingSource::Default,
            }),
            to_value(SettingEntry {
                spec: SettingSpec::new(
                    "appearance.theme",
                    "Tema",
                    SettingKind::Choice {
                        default: "auto".into(),
                        options: vec![UiOption::new("scuro", "Scuro")],
                    },
                )
                .for_machine(),
                value: SettingValue::Text("scuro".into()),
                source: SettingSource::Machine,
            }),
            to_value(SettingEntry {
                spec: SettingSpec::new(
                    "plugins.disabled",
                    "Componenti spenti",
                    SettingKind::List {
                        default: Vec::new(),
                    },
                ),
                value: SettingValue::List(vec!["fub.stats".into()]),
                source: SettingSource::Vault,
            }),
        ],
        // `hash` è un u64 pieno: sul confine JSON è una STRINGA (regola in
        // `fub_abi::ipc`) — il campione oltre 2^53 lo dimostra nella fixture.
        "VersionRef": [to_value(VersionRef { ts: 1, hash: u64::MAX, size: 3, note: None, parent: None, delta: None }), to_value(VersionRef { ts: 2, hash: 7, size: 5, note: Some("Testo scartato".into()), parent: Some(1), delta: Some(WordDelta { add: 12, del: 4 }) })],
        // La riga di una risposta: quella "nuda" (una selezione senza
        // pertinenza) e quella piena, perché i campi opzionali sono **omessi**
        // dalla serializzazione e il mirror TS deve reggere entrambe le forme.
        "DocumentMatch": [
            to_value(DocumentMatch::of(DocId::new("a.md"))),
            to_value(DocumentMatch {
                doc: DocId::new("b.md"),
                score: Some(0.5),
                snippet: Some("s".into()),
                highlights: vec![Span::new(0, 1)],
                properties: vec![PropertyEntry {
                    key: "tipo".into(),
                    value: fub_abi::model::PropertyValue::Text("nota".into()),
                }],
                // Due occorrenze e non una: è la forma che la §21.3 esisteva
                // per rendere esprimibile, e quella che dice al mirror TS che
                // `occurrences` è una lista — una nota può portare N punti a
                // cui saltare, mentre di estratto ne porta uno.
                occurrences: vec![
                    DocPosition::at(Span::new(4, 9), Revision::new("0123456789abcdef")),
                    DocPosition::at(Span::new(120, 125), Revision::new("0123456789abcdef"))
                        .with_anchor("abc123"),
                ],
            }),
        ],
        // Un punto dentro un documento (§21.3, §21.10): senza ancora — chi ha
        // trovato un'occorrenza nel testo non sa in che blocco cade — e con,
        // che è la forma di un `[[Nota#^blocco]]` risolto.
        "DocPosition": [
            to_value(DocPosition::at(
                Span::new(4, 9),
                Revision::new("0123456789abcdef"),
            )),
            to_value(
                DocPosition::at(Span::new(42, 96), Revision::new("0123456789abcdef"))
                    .with_anchor("abc123"),
            ),
        ],
        // E le due forme della risposta di `resolve`: il documento nudo, e il
        // documento col punto dentro.
        "ResolvedRef": [
            to_value(ResolvedRef::doc(DocId::new("note/a.md"))),
            to_value(ResolvedRef {
                doc: DocId::new("note/a.md"),
                at: Some(
                    DocPosition::at(Span::new(42, 96), Revision::new("0123456789abcdef"))
                        .with_anchor("abc123"),
                ),
            }),
        ],
        "NeighborRef": [to_value(NeighborRef {
            doc: DocId::new("b.md"),
            via: DocId::new("a.md"),
            depth: 1,
        })],
        // Il canale dati generico (§5.4): la shell **costruisce** queste query
        // e legge queste risposte, quindi ogni variante aggiunta in Rust deve
        // trovare il proprio ramo di qua.
        "IndexQuery": index_query_samples(),
        "IndexResult": index_result_samples(),
        "BacklinkRef": [to_value(BacklinkRef {
            source: DocId::new("b.md"),
            context: Some("ctx".into()),
        })],
        "TrashEntry": [to_value(TrashEntry {
            id: DocId::new(".trash/Nota.2026-01-01T00-00-00.md"),
            original: DocId::new("p/Nota.md"),
            deleted_at: 4,
            size: 5,
        })],
        "TagCount": [to_value(TagCount { name: "rust".into(), count: 2 })],
        // L'organizzazione del vault (§11.3). Stava nel mirror dell'**app** e
        // si chiamava `WorkspaceMeta`: col §11.3 è salita nel contratto, perché
        // la si chiede dal canale dati e non più da un comando IPC.
        "Organization": [to_value(fub_abi::organization::Organization {
            icons: [("note/a.md".to_string(), "📌".to_string())]
                .into_iter()
                .collect(),
            pinned: vec!["note/a.md".into()],
            order: [("note".to_string(), vec!["a.md".to_string()])]
                .into_iter()
                .collect(),
            spaces: vec!["note".into()],
        })],
        // Il rilevamento acceso e già inciampato (§9.7): coi default il mirror
        // non vedrebbe né un `true` né una stringa dentro l'opzione.
        "VaultStatus": [to_value(VaultStatus {
            watching: true,
            sync_failures: 1,
            last_sync_error: Some("Nota.md: frontmatter illeggibile".into()),
            // **Non il default**: `Ready` è lo stato a riposo, e un campione
            // che lo usasse non farebbe vedere al mirror nessuno degli altri
            // due — che sono quelli per cui questo campo esiste (§15.7).
            indexing: IndexingState::Running,
        })],
        // Il lavoro lungo che si racconta (§10.3): un progresso che dice tutto
        // — coi default il mirror non vedrebbe né il totale né l'etichetta — e
        // le due righe che il centro attività deve saper disegnare, quella che
        // racconta e quella che non racconta.
        "JobProgress": [to_value(JobProgress {
            done: 12,
            total: Some(300),
            label: Some("esportando Diario/2026.md".into()),
        })],
        "JobStatus": [
            to_value(JobStatus {
                id: JobId(1),
                job: "export".into(),
                plugin: "fub.transfer".into(),
                since: 1_700_000_000_000,
                progress: Some(JobProgress {
                    done: 12,
                    total: Some(300),
                    label: Some("esportando Diario/2026.md".into()),
                }),
            }),
            to_value(JobStatus {
                id: JobId(2),
                job: "reindex".into(),
                plugin: "fub.search".into(),
                since: 1_700_000_000_500,
                progress: None,
            }),
        ],
        // L'esito di un export come arriva dentro il `result.Ok` del job: un
        // artefatto coi byte e uno già versato, la cui ricevuta è un u64 e quindi
        // una stringa sul confine; una nota con la voce e una senza.
        "ExportReport": [to_value(ExportReport {
            artifacts: vec![
                ExportArtifact::bytes("Diario/2026.csv", "text/csv", vec![65, 66]),
                ExportArtifact {
                    path: "vault.zip".into(),
                    media_type: "application/zip".into(),
                    content: ArtifactContent::Delivered(u64::MAX),
                },
            ],
            log: vec![
                TransferNote::warning("allegato mancante").about("Diario/2026.md"),
                TransferNote::info("x").said(fub_abi::text::Message::new("transfer.limit.reached")),
            ],
        })],
        "UiAction": ui_action_samples(),
        "ViewSpec": [
            to_value(
                ViewSpec::new("v", "V", ViewSurface::RightSidebar)
                    .refreshing(EventMask::of([EventKind::IndexUpdated, EventKind::BatchEnded]))
                    .following(ContextMask(vec![ContextKind::Document, ContextKind::Selection]))
                    .with_params(vec![ParamSpec::new("tag", "Tag", ParamKind::Text)])
                    .with_icon("tag")
                    .ordered(2)
                    .sized(280),
            ),
            // La maschera **stretta** (§10.1): senza un campione che porti un
            // topic e tutte e due le specie di soggetto, il mirror TS vedrebbe
            // solo liste vuote — cioè non vedrebbe la parte che questa
            // decisione ha aggiunto. Vale parola per parola per il quarto asse
            // (§22.2, decisione 0069), che è qui per la stessa ragione: un
            // `changes` vuoto in ogni campione lascerebbe il mirror verde senza
            // aver mai visto un aspetto.
            to_value(
                ViewSpec::new("v2", "V2", ViewSurface::Bottom).refreshing(
                    EventMask::of([EventKind::DocumentChanged, EventKind::Custom])
                        .on_topics(["com.acme.tasks"])
                        .about([
                            Subject::document("Progetti/Alpha.md"),
                            Subject::folder("Diario"),
                        ])
                        .on_changes([DocChange::Tags, DocChange::Frontmatter]),
                ),
            ),
        ],
        // Un esemplare vivo: è ciò che la shell manda a ogni `render_view`, e
        // il campo `params` è il varco che il §2.3 apre.
        "ViewInstance": [
            to_value(ViewInstance::only("v")),
            to_value(ViewInstance::new("v", "v#2", json!({"tag": "rust"}))),
        ],
        // Il contesto di sessione viaggia nel verso opposto agli altri: lo
        // COSTRUISCE il frontend e lo consuma il kernel. Il mirror serve
        // quindi due volte — un campo che il TS non manda arriva `undefined`,
        // e serde lo rifiuta a runtime invece che in compilazione.
        //
        // Il pannello è `MAIN_PANE` e non la stringa scritta a mano: la fixture
        // porta così il valore VERO della costante, ed è ciò che permette al
        // mirror TS di legare il proprio `MAIN_PANE` a questo. Un `PaneId`
        // diverso da quello di prima è, da contratto, un cambio di pannello:
        // le due costanti che divergono in silenzio sarebbero un ridisegno di
        // tutto ciò che segue il contesto, senza che nulla lo dica.
        "ViewContext": [
            to_value(
                ViewContext::new(MAIN_PANE)
                    .with_doc(Some(DocId::new("a.md")))
                    .with_selections(Some(SelectionSet::anchored(Span::new(3, 7), "ciao")))
                    .with_mode(PaneMode::Reading),
            ),
            // Pannello vuoto: nessuna nota, nessun cursore.
            to_value(ViewContext::new(MAIN_PANE)),
            // Buffer sporco: il testo c'è, le coordinate no (vedi `SelectionSet`).
            to_value(
                ViewContext::new(MAIN_PANE)
                    .with_doc(Some(DocId::new("a.md")))
                    .with_selections(Some(SelectionSet::floating("ciao"))),
            ),
            // Tre cursori: il campione che la forma di prima non sapeva
            // esprimere (decisione 0093).
            to_value(
                ViewContext::new(MAIN_PANE)
                    .with_doc(Some(DocId::new("a.md")))
                    .with_selections(Some(SelectionSet::Anchored(AnchoredSelections {
                        primary: AnchoredSelection::new(Span::new(10, 14), "ciao"),
                        secondary: vec![
                            AnchoredSelection::new(Span::new(3, 7), "ciao"),
                            AnchoredSelection::caret(20),
                        ],
                    }))),
            ),
        ],
        "SelectionSet": [
            to_value(SelectionSet::anchored(Span::new(0, 4), "ciao")),
            to_value(SelectionSet::Floating(FloatingSelections {
                primary: FloatingSelection::new("ciao"),
                secondary: vec![FloatingSelection::new("mondo")],
            })),
        ],
        "AnchoredSelection": [to_value(AnchoredSelection::new(Span::new(0, 4), "ciao"))],
        "FloatingSelection": [to_value(FloatingSelection::new("ciao"))],
        "AnchoredSelections": [to_value(AnchoredSelections::one(AnchoredSelection::caret(0)))],
        "FloatingSelections": [to_value(FloatingSelections::one(FloatingSelection::new("x")))],
        // Il locale (§12.3): l'altro tipo che viaggia dalla shell al kernel, e
        // il secondo dopo il contesto di sessione. Tre campioni perché tre sono
        // i casi che il mirror deve reggere: nessuno ha ancora parlato, un fuso
        // a ore intere, e uno a tre quarti d'ora — che è quello che un campo in
        // ore avrebbe reso inesprimibile.
        "Locale": [
            to_value(Locale::default()),
            to_value(Locale {
                language: "it-IT".into(),
                timezone: "Europe/Rome".into(),
                utc_offset_minutes: 120,
                first_day_of_week: Weekday::Monday,
                hour_cycle: HourCycle::H23,
            }),
            to_value(Locale {
                language: "en-US".into(),
                timezone: "Asia/Kathmandu".into(),
                utc_offset_minutes: 345,
                first_day_of_week: Weekday::Sunday,
                hour_cycle: HourCycle::H12,
            }),
        ],
        // I comandi: la shell legge le spec per disegnare la palette e gli
        // esiti per sapere cosa fare dopo. Un parametro di specie nuova, o un
        // effetto nuovo, non deve poter passare inosservato dall'altra parte.
        "CommandSpec": command_spec_samples(),
        "CommandOutcome": command_outcome_samples(),
        // **L'esito parziale** (§23.14), a parte e non solo dentro un
        // `CommandOutcome`: è il pezzo su cui chi disegna deve poter fare
        // qualcosa — un link alla nota caduta, una parola diversa a seconda
        // della specie del guasto — e un campo in più di qua non deve poter
        // restare invisibile di là.
        "Partial": partial_samples(),
        "Failure": failure_samples(),
        // **L'errore** (§12.2). Attraversa l'IPC su ogni comando fallito, ed è
        // il tipo che fino alla 0041 non ci arrivava affatto: il confine Tauri
        // lo stringava, e la shell riceveva una frase italiana.
        //
        // I tre campioni sono i tre che la shell deve saper distinguere per
        // fare la cosa giusta nel ripristino dal cestino — «c'è già» chiede un
        // altro nome, gli altri due si notificano e basta. Il `kind` è
        // `snake_case` e il payload sta in `message`: è una forma **adiacente**,
        // come `UiValue` e `ArgValue`.
        "PluginError": [
            to_value(PluginError::AlreadyExists("Progetti/Idee.md".into())),
            to_value(PluginError::NotFound("Fantasma.md".into())),
            to_value(PluginError::Io("disco pieno".into())),
        ],
    });
    // Il disegno (K5): i suoi tipi entrano accanto agli altri, con il nome del
    // tipo come chiave.
    let Value::Object(drawing) = drawing_samples() else {
        unreachable!("i campioni del disegno sono un oggetto")
    };
    fixture
        .as_object_mut()
        .expect("la fixture è un oggetto")
        .extend(drawing);
    fixture
}

fn fixture_path() -> std::path::PathBuf {
    std::path::PathBuf::from(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../apps/client/src/__fixtures__/mirror-samples.json"
    ))
}

#[test]
fn ts_mirror_fixture_is_in_sync_with_the_rust_types() {
    let expected = expected();
    let path = fixture_path();

    // Rigenerazione esplicita: `UPDATE_MIRROR=1 cargo test -p fub-features
    // --test ts_mirror`. Fuori da quel caso il test non scrive mai nulla.
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).expect("crea la cartella delle fixture");
        }
        let mut json = serde_json::to_string_pretty(&expected).expect("pretty");
        json.push('\n');
        std::fs::write(&path, json).expect("scrive la fixture");
        return;
    }

    let committed = std::fs::read_to_string(&path).unwrap_or_else(|and| {
        panic!(
            "fixture dei mirror mancante ({}): {and}. Rigenerala con \
             `UPDATE_MIRROR=1 cargo test -p fub-features --test ts_mirror`.",
            path.display()
        )
    });
    let committed: Value = serde_json::from_str(&committed).expect("fixture JSON valida");

    assert_eq!(
        committed, expected,
        "la fixture dei mirror è stantia: un tipo Rust è cambiato senza \
         rigenerarla. Rigenerala con `UPDATE_MIRROR=1 cargo test -p \
         fub-features --test ts_mirror`, poi aggiorna il mirror TS finché \
         `mirror.test.ts` non torna verde."
    );
}
