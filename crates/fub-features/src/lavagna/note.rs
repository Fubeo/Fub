//! «Porta su una lavagna» e «Porta in una nota» (E25, T48): i blocchi di una
//! nota diventano schede di una lavagna, e le schede di una lavagna blocchi di
//! una nota.
//!
//! Sono più file con un annulla solo: la nota da cui i blocchi partono (o in
//! cui arrivano), la lavagna e le note di cui cambia un link. Il comando li
//! consegna in un [`WritePlan`] (A-10, T32a), che controlla ogni revisione e
//! ogni nome libero prima di scrivere e disfa all'indietro se un passo cade;
//! l'annullamento è una voce sola ([`AppliedPlan::undo`]), che rimette ogni file o, se uno è
//! cambiato dopo, non tocca niente e lo dice.
//!
//! # Dalla nota alla lavagna (`canvas.from_note`)
//!
//! Chi chiama dice i byte della scelta (`at`, inizio e fine, e `text`, ciò che
//! ci ha letto): se la nota è cambiata non si muove niente. Senza `at` vale la
//! selezione della nota attiva, o il blocco del cursore: un blocco che la
//! selezione tocca va intero, anche se comincia o finisce lì dentro. Una scheda
//! per blocco, nello stesso ordine, una sotto l'altra, e l'esito dice quante:
//!
//! - un blocco è uno di primo livello della nota, o una voce di primo livello
//!   di un elenco; ciò che sta fra due blocchi resta col primo, così nessun
//!   byte della scelta si perde;
//! - un titolo porta con sé la sua sezione, fino al titolo dopo dello stesso
//!   livello o più alto, anche oltre la scelta: è una scheda sola;
//! - un embed da solo nel suo blocco (`![[Contratto.pdf#page=3|640x300]]`) è
//!   una scheda di file sullo **stesso** file, con la parte e la misura
//!   dell'embed; un embed che non si risolve resta testo;
//! - il resto è una scheda di testo, col suo Markdown: cambia soltanto la
//!   pagina dei link che dalla lavagna non arriverebbero più.
//!
//! Senza `to` nasce una lavagna accanto alla nota, col nome della nota (o
//! `name` in `folder`); con `to` le schede vanno in quella lavagna, a destra di
//! ciò che c'è. I blocchi lasciano la nota; con `keep` restano (la copia del
//! trascinamento con Ctrl).
//!
//! # Dalla lavagna alla nota (`canvas.to_note`)
//!
//! Le schede scelte (`ids`, di serie tutte) diventano blocchi in colonna, da in
//! alto a sinistra a in basso a destra; le schede di un gruppo stanno insieme,
//! sotto il nome del gruppo scritto come titolo. Una scheda di testo dà il suo
//! testo, una di file il suo embed, una di link il suo indirizzo. I fili
//! diventano link, in una riga `→ …` sotto la scheda da cui partono: verso una
//! scheda di testo un link al blocco (`[[#^id]]`, che le dà l'id se non ce
//! l'ha), verso un file un link al file, verso un gruppo un link al suo titolo.
//! Un indirizzo resta un indirizzo, con l'etichetta del filo fra parentesi. Un
//! filo che non diventa un link (l'altro capo resta sulla lavagna o non ha un
//! nome) si conta nell'esito. Un `^id` che la nota d'arrivo, o una scheda prima,
//! ha già diventa un id nuovo, che i link delle schede seguono, e un recinto di codice lasciato aperto si chiude,
//! perché non prenda i blocchi che lo seguono.
//! Due voci di elenco una dopo l'altra restano un elenco solo. Così andata e
//! ritorno danno lo stesso testo, salvo il nome della nota che un link a ciò che
//! era rimasto là (`[[#Titolo]]`) ha preso all'andata: resta.
//!
//! Senza `to` nasce una nota accanto alla lavagna, col nome della lavagna; con
//! `to` i blocchi vanno in quella nota, all'inizio della riga `at` (di serie in
//! fondo; mai prima delle proprietà). Le schede lasciano la lavagna (coi fili che le toccano); con `keep`
//! restano.
//!
//! # I link
//!
//! Nei due versi valgono le regole di [`carried`](crate::carried): un testo si
//! porta dietro i suoi link, e senza `keep` le note e le schede che nominano un
//! titolo spostato lo nominano dov'è arrivato. Un blocco (`^id`) in una lavagna
//! non è un punto a cui un link arriva, e una scheda di file non mostra la parte
//! di un'altra lavagna: quei link e quelle schede restano com'erano, e l'esito
//! li conta.
//!
//! # Le note a piè di pagina
//!
//! Una scheda è un testo a sé: porta in fondo le definizioni (`[^1]: …`) che
//! richiama, e due schede che richiamano la stessa le hanno tutte e due. Dalla
//! nota se ne vanno quelle che non richiama più nessuno. Al ritorno tornano in
//! fondo alla nota, una volta sola ([`footnotes`]).

use std::collections::{HashMap, HashSet};

use fub_abi::command::{
    AppliedPlan, Args, CommandEffect, CommandOutcome, CommandPlan, InvokeMode, Reversal, Undo,
    UndoStep, WritePlan, WriteStep,
};
use fub_abi::edit::{EditRequest, Fnv1a, Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::model::{DocId, LinkTarget, Span};
use fub_abi::rules::folders;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{HostApi, IndexQuery, IndexResult};
use fub_canvas_core::commit::Core;
use fub_canvas_core::model::{Canvas, CanvasNode, CanvasNodeType};
use fub_canvas_core::ops::{compile, AddCardArgs, CanvasOp};

use super::*;
use crate::carried::boards::{
    file_relinks, is_canvas, linking, moved_files, relinked, text_relinks,
};
use crate::carried::{
    carried_links, read, references::left_behind, request_of, resolves_to, retarget, Arrival,
    Names, Read,
};
use crate::footnotes::{Carried, Taken};
use crate::new_names::{self, Refusals};
use crate::source_lines::{
    closed_with, closer_of, content_start, line_range, removal, with_own_id,
};

mod cards;
mod column;
mod footnotes;
mod ranges;

use cards::Cards;
use column::{file_reference, note_text};
use ranges::{chosen_spans, context_ranges, groups};

/// La capacità di una nota in prosa: si tagliano e si incollano righe.
const PROSE: &str = fub_abi::options::source::PROSE;

/// L'inverso di «crea» è «cestina», come per `canvas.create`.
const TRASH: &str = "note.trash";

pub(super) const AT: &str = "at";
pub(super) const TEXT: &str = "text";
pub(super) const TO: &str = "to";
pub(super) const KEEP: &str = "keep";

const P_FROM_NOTE: &str = "canvas.from_note.p_plan";
const N_FROM_NOTE_MOVED: &str = "canvas.from_note.n_moved";
const N_FROM_NOTE_MOVED_ONE: &str = "canvas.from_note.n_moved.one";
const N_FROM_NOTE_LOST: &str = "canvas.from_note.n_moved_lost";
const N_FROM_NOTE_LOST_LINK: &str = "canvas.from_note.n_moved_lost.link";
const N_FROM_NOTE_LOST_ONE: &str = "canvas.from_note.n_moved_lost.one";
const N_FROM_NOTE_LOST_ONE_LINK: &str = "canvas.from_note.n_moved_lost.one_link";
const N_FROM_NOTE_COPIED: &str = "canvas.from_note.n_copied";
const N_FROM_NOTE_COPIED_ONE: &str = "canvas.from_note.n_copied.one";
const U_FROM_NOTE: &str = "canvas.from_note.u_undo";
const E_FROM_NO_NOTE: &str = "canvas.from_note.e_no_note";
const E_FROM_NOTHING: &str = "canvas.from_note.e_nothing";
const E_FROM_DIRTY: &str = "canvas.from_note.e_dirty";
const E_FROM_RANGE: &str = "canvas.from_note.e_range";
const E_FROM_CHANGED: &str = "canvas.from_note.e_changed";

const P_TO_NOTE: &str = "canvas.to_note.p_plan";
const N_TO_NOTE_MOVED: &str = "canvas.to_note.n_moved";
const N_TO_NOTE_MOVED_LOST: &str = "canvas.to_note.n_moved_lost";
const N_TO_NOTE_MOVED_LOST_ONE: &str = "canvas.to_note.n_moved_lost.one";
const N_TO_NOTE_COPIED: &str = "canvas.to_note.n_copied";
const U_TO_NOTE: &str = "canvas.to_note.u_undo";
const E_TO_EMPTY: &str = "canvas.to_note.e_empty";
const E_TO_UNKNOWN: &str = "canvas.to_note.e_unknown";
const E_TO_AT: &str = "canvas.to_note.e_at";
const E_TO_BASE: &str = "canvas.to_note.e_base";
const E_TO_TAKEN: &str = "canvas.to_note.e_taken";
const E_TO_NAME_EMPTY: &str = "canvas.to_note.e_name_empty";
const E_TO_NAME_TRAVERSAL: &str = "canvas.to_note.e_name_traversal";
const E_TO_NAME_MACHINE: &str = "canvas.to_note.e_name_machine";
const E_TO_NAME_CONTROL: &str = "canvas.to_note.e_name_control";
const E_TO_NAME_RESERVED: &str = "canvas.to_note.e_name_reserved";
const E_TO_NAME_DEVICE: &str = "canvas.to_note.e_name_device";
const E_TO_NAME_TRAILING_DOT: &str = "canvas.to_note.e_name_trailing_dot";
const E_TO_NAME_HIDDEN: &str = "canvas.to_note.e_name_hidden";
const E_TO_NAME_TOO_LONG: &str = "canvas.to_note.e_name_too_long";

/// Come si rifiuta il nome di una nota.
const REFUSALS: Refusals = Refusals {
    taken: E_TO_TAKEN,
    empty: E_TO_NAME_EMPTY,
    traversal: E_TO_NAME_TRAVERSAL,
    machine: E_TO_NAME_MACHINE,
    control: E_TO_NAME_CONTROL,
    reserved: E_TO_NAME_RESERVED,
    device: E_TO_NAME_DEVICE,
    trailing_dot: E_TO_NAME_TRAILING_DOT,
    hidden: E_TO_NAME_HIDDEN,
    too_long: E_TO_NAME_TOO_LONG,
};

/// Le frasi di questo modulo: chiave, italiano, inglese. Le legge
/// [`catalog`](super::catalog).
pub(super) const STRINGS: &[(&str, &str, &str)] = &[
    (
        "canvas.from_note.title",
        "Porta su una lavagna",
        "Bring onto a whiteboard",
    ),
    (
        "canvas.from_note.desc",
        "I blocchi scelti diventano schede di una lavagna, una per blocco e nello stesso ordine: una lavagna nuova accanto alla nota, o quella indicata. I file incorporati restano gli stessi.",
        "The chosen blocks become cards of a whiteboard, one per block and in the same order: a new whiteboard next to the note, or the one given. Embedded files stay the same.",
    ),
    ("canvas.from_note.doc.title", "Nota", "Note"),
    (
        "canvas.from_note.doc.desc",
        "La nota da cui partono i blocchi; di serie quella aperta.",
        "The note the blocks come from; the open one by default.",
    ),
    ("canvas.from_note.at.title", "Byte della scelta", "Bytes of the choice"),
    (
        "canvas.from_note.at.desc",
        "Inizio e fine dei blocchi, in byte del file; di serie la selezione o il blocco del cursore.",
        "Start and end of the blocks, in bytes of the file; the selection or the block at the cursor by default.",
    ),
    ("canvas.from_note.text.title", "Testo letto", "Text read"),
    (
        "canvas.from_note.text.desc",
        "Il testo che sta fra quei byte: se la nota è cambiata non si muove niente.",
        "The text between those bytes: if the note changed nothing moves.",
    ),
    ("canvas.from_note.to.title", "Lavagna", "Whiteboard"),
    (
        "canvas.from_note.to.desc",
        "La lavagna dove vanno le schede; senza, ne nasce una accanto alla nota.",
        "The whiteboard the cards go to; without one, a new one is made next to the note.",
    ),
    ("canvas.from_note.name.title", "Nome", "Name"),
    (
        "canvas.from_note.name.desc",
        "Il nome della lavagna nuova; di serie quello della nota.",
        "The name of the new whiteboard; the note's name by default.",
    ),
    ("canvas.from_note.folder.title", "Cartella", "Folder"),
    (
        "canvas.from_note.folder.desc",
        "La cartella della lavagna nuova; di serie quella della nota.",
        "The folder of the new whiteboard; the note's folder by default.",
    ),
    ("canvas.from_note.keep.title", "Lascia nella nota", "Keep in the note"),
    (
        "canvas.from_note.keep.desc",
        "I blocchi restano anche nella nota: una copia invece di uno spostamento.",
        "The blocks stay in the note too: a copy instead of a move.",
    ),
    (
        P_FROM_NOTE,
        "Porta i blocchi di «{doc}» su «{to}»",
        "Bring the blocks of “{doc}” onto “{to}”",
    ),
    (
        N_FROM_NOTE_MOVED,
        "Portato sulla lavagna «{to}»: {count} schede.",
        "Brought onto the whiteboard “{to}”: {count} cards.",
    ),
    (
        N_FROM_NOTE_MOVED_ONE,
        "Portato sulla lavagna «{to}»: una scheda.",
        "Brought onto the whiteboard “{to}”: one card.",
    ),
    (
        N_FROM_NOTE_LOST,
        "Portato sulla lavagna «{to}»: {count} schede. {lost} link ai loro blocchi (^id) non ci arrivano più: per riaverli, annulla.",
        "Brought onto the whiteboard “{to}”: {count} cards. {lost} links to their blocks (^id) no longer get there: undo to get them back.",
    ),
    (
        N_FROM_NOTE_LOST_LINK,
        "Portato sulla lavagna «{to}»: {count} schede. Un link a un loro blocco (^id) non ci arriva più: per riaverlo, annulla.",
        "Brought onto the whiteboard “{to}”: {count} cards. One link to one of their blocks (^id) no longer gets there: undo to get it back.",
    ),
    (
        N_FROM_NOTE_LOST_ONE,
        "Portato sulla lavagna «{to}»: una scheda. {lost} link ai suoi blocchi (^id) non ci arrivano più: per riaverli, annulla.",
        "Brought onto the whiteboard “{to}”: one card. {lost} links to its blocks (^id) no longer get there: undo to get them back.",
    ),
    (
        N_FROM_NOTE_LOST_ONE_LINK,
        "Portato sulla lavagna «{to}»: una scheda. Un link a un suo blocco (^id) non ci arriva più: per riaverlo, annulla.",
        "Brought onto the whiteboard “{to}”: one card. One link to one of its blocks (^id) no longer gets there: undo to get it back.",
    ),
    (
        N_FROM_NOTE_COPIED,
        "Copiato sulla lavagna «{to}»: {count} schede.",
        "Copied onto the whiteboard “{to}”: {count} cards.",
    ),
    (
        N_FROM_NOTE_COPIED_ONE,
        "Copiato sulla lavagna «{to}»: una scheda.",
        "Copied onto the whiteboard “{to}”: one card.",
    ),
    (
        U_FROM_NOTE,
        "Porta su «{to}»",
        "Bring onto “{to}”",
    ),
    (
        E_FROM_NO_NOTE,
        "Apri una nota, o scegli quale, per portarne i blocchi su una lavagna.",
        "Open a note, or choose one, to bring its blocks onto a whiteboard.",
    ),
    (
        E_FROM_NOTHING,
        "Non c'è niente da portare: scegli uno o più blocchi della nota.",
        "There is nothing to bring: choose one or more blocks of the note.",
    ),
    (
        E_FROM_DIRTY,
        "La nota ha modifiche non salvate: salvala, poi scegli di nuovo i blocchi.",
        "The note has unsaved changes: save it, then choose the blocks again.",
    ),
    (
        E_FROM_RANGE,
        "I blocchi indicati non stanno su righe intere della nota.",
        "The blocks given are not on whole lines of the note.",
    ),
    (
        E_FROM_CHANGED,
        "La nota «{doc}» è cambiata: scegli di nuovo i blocchi.",
        "The note “{doc}” changed: choose the blocks again.",
    ),
    (
        "canvas.to_note.title",
        "Porta in una nota",
        "Bring into a note",
    ),
    (
        "canvas.to_note.desc",
        "Le schede della lavagna diventano blocchi di una nota, in colonna da in alto a sinistra a in basso a destra; i fili diventano link. Una nota nuova accanto alla lavagna, o quella indicata.",
        "The cards of the whiteboard become blocks of a note, in a column from top left to bottom right; the wires become links. A new note next to the whiteboard, or the one given.",
    ),
    ("canvas.to_note.doc.title", "Lavagna", "Whiteboard"),
    (
        "canvas.to_note.doc.desc",
        "La lavagna da cui partono le schede; di serie quella aperta.",
        "The whiteboard the cards come from; the open one by default.",
    ),
    ("canvas.to_note.ids.title", "Schede", "Cards"),
    (
        "canvas.to_note.ids.desc",
        "Gli id delle schede, separati da virgole; di serie tutte. Un gruppo porta le sue.",
        "The ids of the cards, separated by commas; all by default. A group brings its own.",
    ),
    ("canvas.to_note.to.title", "Nota", "Note"),
    (
        "canvas.to_note.to.desc",
        "La nota dove vanno i blocchi; senza, ne nasce una accanto alla lavagna.",
        "The note the blocks go to; without one, a new one is made next to the whiteboard.",
    ),
    ("canvas.to_note.at.title", "Byte d'arrivo", "Landing byte"),
    (
        "canvas.to_note.at.desc",
        "L'inizio della riga della nota dove vanno i blocchi; di serie in fondo.",
        "The start of the line of the note where the blocks go; at the end by default.",
    ),
    ("canvas.to_note.name.title", "Nome", "Name"),
    (
        "canvas.to_note.name.desc",
        "Il nome della nota nuova; di serie quello della lavagna.",
        "The name of the new note; the whiteboard's name by default.",
    ),
    ("canvas.to_note.folder.title", "Cartella", "Folder"),
    (
        "canvas.to_note.folder.desc",
        "La cartella della nota nuova; di serie quella della lavagna.",
        "The folder of the new note; the whiteboard's folder by default.",
    ),
    ("canvas.to_note.keep.title", "Lascia sulla lavagna", "Keep on the whiteboard"),
    (
        "canvas.to_note.keep.desc",
        "Le schede restano anche sulla lavagna: una copia invece di uno spostamento.",
        "The cards stay on the whiteboard too: a copy instead of a move.",
    ),
    ("canvas.to_note.base.title", "Revisione di partenza", "Base revision"),
    (
        "canvas.to_note.base.desc",
        "Se c'è, le schede si portano solo da questa revisione della lavagna.",
        "If given, the cards are brought only from this revision of the whiteboard.",
    ),
    (
        P_TO_NOTE,
        "Porta le schede di «{doc}» in «{to}»",
        "Bring the cards of “{doc}” into “{to}”",
    ),
    (
        N_TO_NOTE_MOVED,
        "Portato nella nota «{to}».",
        "Brought into the note “{to}”.",
    ),
    (
        N_TO_NOTE_MOVED_LOST,
        "Portato nella nota «{to}». {count} fili non sono diventati link: per riaverli, annulla.",
        "Brought into the note “{to}”. {count} wires did not become links: undo to get them back.",
    ),
    (
        N_TO_NOTE_MOVED_LOST_ONE,
        "Portato nella nota «{to}». Un filo non è diventato un link: per riaverlo, annulla.",
        "Brought into the note “{to}”. One wire did not become a link: undo to get it back.",
    ),
    (
        N_TO_NOTE_COPIED,
        "Copiato nella nota «{to}».",
        "Copied into the note “{to}”.",
    ),
    (U_TO_NOTE, "Porta in «{to}»", "Bring into “{to}”"),
    (
        E_TO_EMPTY,
        "Sulla lavagna «{doc}» non ci sono schede da portare in una nota.",
        "The whiteboard “{doc}” has no cards to bring into a note.",
    ),
    (
        E_TO_UNKNOWN,
        "Sulla lavagna «{doc}» non c'è più la scheda «{id}»: scegli di nuovo le schede.",
        "The whiteboard “{doc}” no longer has the card “{id}”: choose the cards again.",
    ),
    (
        E_TO_AT,
        "Il punto d'arrivo non è l'inizio di una riga della nota «{doc}».",
        "The landing point is not the start of a line of the note “{doc}”.",
    ),
    (
        E_TO_BASE,
        "La lavagna «{doc}» è cambiata: scegli di nuovo le schede.",
        "The whiteboard “{doc}” changed: choose the cards again.",
    ),
    (
        E_TO_TAKEN,
        "«{doc}» c'è già: una nota nuova non prende il posto di un file.",
        "“{doc}” already exists: a new note does not take the place of a file.",
    ),
    (
        E_TO_NAME_EMPTY,
        "La nota non può chiamarsi «{doc}»: manca il nome.",
        "The note cannot be called “{doc}”: the name is missing.",
    ),
    (
        E_TO_NAME_TRAVERSAL,
        "La nota non può chiamarsi «{doc}»: «.» e «..» non sono nomi.",
        "The note cannot be called “{doc}”: “.” and “..” are not names.",
    ),
    (
        E_TO_NAME_MACHINE,
        "La nota non può chiamarsi «{doc}»: «{segment}» è il modo in cui il vault è fatto, non ciò che contiene.",
        "The note cannot be called “{doc}”: “{segment}” is how the vault is made, not what it holds.",
    ),
    (
        E_TO_NAME_CONTROL,
        "La nota non può chiamarsi «{doc}»: «{segment}» contiene un carattere di controllo.",
        "The note cannot be called “{doc}”: “{segment}” contains a control character.",
    ),
    (
        E_TO_NAME_RESERVED,
        "La nota non può chiamarsi «{doc}»: «{segment}» contiene «{ch}», che un filesystem si riserva.",
        "The note cannot be called “{doc}”: “{segment}” contains “{ch}”, which a filesystem reserves.",
    ),
    (
        E_TO_NAME_DEVICE,
        "La nota non può chiamarsi «{doc}»: «{segment}» è un nome che Windows si riserva.",
        "The note cannot be called “{doc}”: “{segment}” is a name Windows reserves.",
    ),
    (
        E_TO_NAME_TRAILING_DOT,
        "La nota non può chiamarsi «{doc}»: «{segment}» finisce con un punto, che Windows toglie.",
        "The note cannot be called “{doc}”: “{segment}” ends with a dot, which Windows removes.",
    ),
    (
        E_TO_NAME_HIDDEN,
        "La nota non può chiamarsi «{doc}»: «{segment}» comincia con un punto, e il vault non lo elencherebbe.",
        "The note cannot be called “{doc}”: “{segment}” starts with a dot, and the vault would not list it.",
    ),
    (
        E_TO_NAME_TOO_LONG,
        "La nota non può chiamarsi «{doc}»: «{segment}» è troppo lungo (il massimo è {max} byte).",
        "The note cannot be called “{doc}”: “{segment}” is too long (at most {max} bytes).",
    ),
];

/// Le chiavi degli errori e degli esiti, per il controllo del catalogo.
#[cfg(test)]
pub(super) const KEYS: &[&str] = &[
    P_FROM_NOTE,
    N_FROM_NOTE_MOVED,
    N_FROM_NOTE_MOVED_ONE,
    N_FROM_NOTE_LOST,
    N_FROM_NOTE_LOST_LINK,
    N_FROM_NOTE_LOST_ONE,
    N_FROM_NOTE_LOST_ONE_LINK,
    N_FROM_NOTE_COPIED,
    N_FROM_NOTE_COPIED_ONE,
    U_FROM_NOTE,
    E_FROM_NO_NOTE,
    E_FROM_NOTHING,
    E_FROM_DIRTY,
    E_FROM_RANGE,
    E_FROM_CHANGED,
    P_TO_NOTE,
    N_TO_NOTE_MOVED,
    N_TO_NOTE_MOVED_LOST,
    N_TO_NOTE_MOVED_LOST_ONE,
    N_TO_NOTE_COPIED,
    U_TO_NOTE,
    E_TO_EMPTY,
    E_TO_UNKNOWN,
    E_TO_AT,
    E_TO_BASE,
    E_TO_TAKEN,
    E_TO_NAME_EMPTY,
    E_TO_NAME_TRAVERSAL,
    E_TO_NAME_MACHINE,
    E_TO_NAME_CONTROL,
    E_TO_NAME_RESERVED,
    E_TO_NAME_DEVICE,
    E_TO_NAME_TRAILING_DOT,
    E_TO_NAME_HIDDEN,
    E_TO_NAME_TOO_LONG,
];

/// Una frase con il nome di pagina di uno o due documenti.
fn named(key: &str, pairs: &[(&str, &DocId)]) -> Text {
    Text::message(
        key,
        pairs
            .iter()
            .map(|(name, doc)| Arg::text(*name, doc.page_name()))
            .collect(),
    )
}

/// Una lavagna letta per il piano.
struct Board {
    read: Read,
    core: Core,
}

fn read_board(host: &dyn HostApi, doc: &DocId) -> Result<Board, PluginError> {
    let read = read(host, doc)?;
    let core = Core::open(read.source.clone()).map_err(|error| opening(doc, &error))?;
    Ok(Board { read, core })
}

/// Il file nuovo, o quello che c'è: dove arriva ciò che si porta.
enum Landing {
    New(DocId),
    Existing(DocId),
}

impl Landing {
    fn doc(&self) -> &DocId {
        match self {
            Landing::New(doc) | Landing::Existing(doc) => doc,
        }
    }
}

/// L'annullamento del piano, in un passo: l'inverso di ogni modifica e il
/// cestino per il file nato.
fn undo_of(applied: &AppliedPlan, label: Text) -> Undo {
    applied.undo(label, |reversal| match reversal {
        Reversal::Trash { doc } => UndoStep::Command {
            command: TRASH.to_string(),
            args: serde_json::json!({ "doc": doc.as_str() }),
        },
        // Questi piani non rinominano: se un giorno lo facessero, il nome di
        // prima torna col comando delle note.
        Reversal::Rename { from, to } => UndoStep::Command {
            command: "note.rename".to_string(),
            args: serde_json::json!({ "doc": from.as_str(), "to": to.as_str() }),
        },
    })
}

/// La simulazione: le modifiche del piano, e i file che nascerebbero.
fn dry_run(plan: &WritePlan, summary: Text) -> CommandOutcome {
    let edits = plan
        .steps
        .iter()
        .filter_map(|step| match step {
            WriteStep::Edit(edit) => Some(edit.clone()),
            _ => None,
        })
        .collect();
    let mut command_plan = CommandPlan::of_edits(summary, edits);
    for doc in plan.docs() {
        command_plan = command_plan.with_doc(doc);
    }
    CommandOutcome::done().with_effect(CommandEffect::Plan(command_plan))
}

/// La cartella del file nuovo: quella chiesta o, di serie, quella di `beside`.
fn folder_of(args: &Args<'_>, beside: &DocId) -> String {
    match args.text(FOLDER) {
        Some(folder) => new_names::chosen_folder(Some(folder)),
        None => folders::parent(beside.as_str()).to_string(),
    }
}

// ---------------------------------------------------------------------------
// Dalla nota alla lavagna
// ---------------------------------------------------------------------------

pub(super) fn canvas_from_note(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let context = host.active_context();
    let doc = crate::formats::document_with(&args, DOC, &*host, PROSE)?
        .or_else(|| context.as_ref().and_then(|c| c.doc.clone()))
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_FROM_NO_NOTE)))?;
    crate::formats::require(&*host, &doc, PROSE)?;
    let to = match args.text(TO).map(str::trim).filter(|to| !to.is_empty()) {
        Some(_) => Some(canvas_doc_in(&args, TO, &*host)?),
        None => None,
    };
    let keep = args.flag(KEEP, false);

    let note = read(&*host, &doc)?;
    let chosen = match args.numbers(AT) {
        Some(at) => {
            let (start, end) = given_bytes(&at)?;
            if let Some(expected) = args.text(TEXT) {
                if note.source.get(start..end) != Some(expected) {
                    return Err(PluginError::Conflict(named(
                        E_FROM_CHANGED,
                        &[("doc", &doc)],
                    )));
                }
            }
            let range = line_range(&note.source, start, end)
                .ok_or_else(|| PluginError::BadArgs(Text::key(E_FROM_RANGE)))?;
            vec![with_own_id(&note.source, &note.model.anchors, range)]
        }
        None => context_ranges(context.as_ref(), &doc, &note)?,
    };
    let spans = chosen_spans(&note, &chosen);
    if spans.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_FROM_NOTHING)));
    }
    let landing = match to {
        Some(to) => Landing::Existing(to),
        None => {
            if !is_canvas(&*host, &DocId::new("x.canvas")) {
                return Err(PluginError::BadArgs(Text::key(E_NO_FORMAT)));
            }
            Landing::New(new_names::new_file(
                &*host,
                args.text(NAME),
                &folder_of(&args, &doc),
                (doc.page_name(), "canvas"),
                &create::REFUSALS,
                |new| match is_canvas(&*host, new) {
                    true => Ok(()),
                    false => Err(PluginError::BadArgs(about(
                        E_NAME_NOT_CANVAS,
                        new,
                        Vec::new(),
                    ))),
                },
            )?)
        }
    };

    // La lavagna di prima (vuota, se nasce) e le schede in colonna.
    let (mut core, before) = match &landing {
        Landing::Existing(to) => {
            let board = read_board(&*host, to)?;
            (board.core, Some(board.read))
        }
        Landing::New(new) => (
            Core::open(create::empty_source(new)?).map_err(|error| opening(new, &error))?,
            None,
        ),
    };
    let seed =
        Fnv1a::hash(format!("{}\u{0}{}", note.revision.0, landing.doc().as_str()).as_bytes());
    // Una copia non porta via niente: gli id restano nella nota, e là si
    // nominano.
    let notes = Carried::of_all(&note, &spans, &Taken::default());
    let mut leaving = spans.clone();
    leaving.extend(notes.leaving.iter().map(|span| (span.start, span.end)));
    leaving.sort_unstable();
    let mut names = Names::none(&note.model);
    for &(start, end) in &leaving {
        names.add(&note.model, start, end);
    }
    if keep {
        names = names.split().1;
    }
    let reference = note_reference(&*host, &doc, &landing)?;
    let arrival = Arrival {
        doc: landing.doc(),
        page: "",
        copy: keep,
    };
    // Una definizione scelta che la scheda di un altro testo si porta già in
    // fondo non fa una scheda sua. Conta solo chi una scheda ce l'ha di certo:
    // due definizioni che si richiamano a vicenda la fanno tutte e due.
    let brought: Vec<Vec<Span>> = spans
        .iter()
        .map(|&span| Carried::of(&note, span, &Taken::default()).brought)
        .collect();
    let only = |(start, end): (usize, usize), definition: &Span| {
        start <= definition.start
            && definition.end <= end
            && note.source[start..definition.start].trim().is_empty()
            && note.source[definition.end..end].trim().is_empty()
    };
    let carried = |span| brought.iter().flatten().any(|found| only(span, found));
    let sure: Vec<&Span> = spans
        .iter()
        .zip(&brought)
        .filter(|(&span, _)| !carried(span))
        .flat_map(|(_, brought)| brought)
        .collect();
    let elsewhere = |span| sure.iter().any(|found| only(span, found));
    let mut ops = spans
        .iter()
        .zip(&brought)
        .filter(|(&span, _)| !elsewhere(span))
        .map(|(&span, brought)| {
            card_of(
                &*host, &doc, &note, span, brought, &names, &reference, &arrival,
            )
            .map(CanvasOp::AddCard)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let count = ops.len();
    // Le note di ciò che le misure hanno corretto non servono qui: le schede
    // nascono con le misure dei loro file.
    let _ = prepare_ops(&*host, core.canvas(), &mut ops);
    // Ciò che la nota perde. Una nota a piè di pagina scritta lì, e richiamata
    // da ciò che resta, resta anche lei.
    let cuts: Vec<TextEdit> = groups(&note.source, &leaving)
        .into_iter()
        .map(|(start, end)| {
            let stays: Vec<&str> = notes
                .kept
                .iter()
                .filter(|span| span.start >= start && span.end <= end)
                .map(|span| &note.source[span.start..span.end])
                .collect();
            if stays.is_empty() {
                let (from, until) = removal(&note.source, start, end);
                return TextEdit::delete(Span::new(from, until));
            }
            let newline = if note.source.contains("\r\n") {
                "\r\n\r\n"
            } else {
                "\n\n"
            };
            TextEdit::replace(Span::new(start, end), stays.join(newline))
        })
        .collect();
    let gone: Vec<Span> = cuts.iter().map(|cut| cut.span).collect();
    // I link verso ciò che lascia la nota, scritti nel resto della nota, negli
    // altri documenti e sulle schede che c'erano.
    let (mut kept, mut others, mut lost) = (Vec::new(), Vec::new(), 0);
    if !keep {
        let (ids, headings) = names.split();
        let page = board_reference(&*host, &landing)?;
        let away = Arrival {
            doc: landing.doc(),
            page: &page,
            copy: false,
        };
        kept = left_behind(&*host, &doc, &note, &gone, &headings, &away)?;
        if !(ids.is_empty() && headings.is_empty()) {
            kept.extend(retarget(
                &*host, &doc, &note, &doc, &headings, &away, &gone,
            )?);
            // Un `^id` in una lavagna non è un punto a cui un link arriva, e una
            // scheda di file non ne mostra un titolo: quei link, anche delle
            // schede appena fatte, restano come sono e si contano.
            lost += retarget(&*host, &doc, &note, &doc, &ids, &away, &[])?.len();
            for (other, read) in linking(&*host, &doc, &[landing.doc()])? {
                lost += text_relinks(&*host, &other, &read, &doc, &ids, &away)?.len();
                for names in [&ids, &headings] {
                    lost += file_relinks(&*host, &other, &read, &doc, names, &away)?.len();
                }
                let edits = text_relinks(&*host, &other, &read, &doc, &headings, &away)?;
                others.push((other, read.revision, edits));
            }
            if let (Landing::Existing(to), Some(board)) = (&landing, &before) {
                let cards = Cards::of(to, board, core.canvas())?;
                for (_, read) in cards.reads(|_| true) {
                    lost += retarget(&*host, to, read, &doc, &ids, &away, &[])?.len();
                }
                for names in [&ids, &headings] {
                    lost += moved_files(&*host, to, board, core.canvas(), &doc, names)?.len();
                }
                ops.extend(cards.retargeted(&*host, to, |_| true, &doc, &headings, &arrival)?);
            }
        }
    }
    let compiled = compile(core.canvas(), &ops, seed).map_err(apply::operation)?;
    let committed = core
        .commit(&compiled.patches)
        .map_err(|error| apply::committing(landing.doc(), error))?;

    let mut plan = WritePlan::new();
    plan = match before {
        None => plan.create(landing.doc().clone(), committed.source),
        Some(board) => {
            let edit = committed.edit;
            plan.edit(
                landing.doc().clone(),
                EditRequest::new(
                    board.revision,
                    vec![TextEdit::replace(
                        Span::new(edit.start, edit.end),
                        edit.text,
                    )],
                ),
            )
        }
    };
    if !keep {
        kept.extend(cuts);
        plan = plan.edit(doc.clone(), request_of(note.revision.clone(), kept));
    }
    plan = with_edits(plan, others);

    let target = landing.doc().clone();
    if mode.is_dry_run() {
        return Ok(dry_run(
            &plan,
            named(P_FROM_NOTE, &[("doc", &doc), ("to", &target)]),
        ));
    }
    let applied = plan.apply(host).map_err(PluginError::from)?;
    let undo = undo_of(&applied, named(U_FROM_NOTE, &[("to", &target)]));
    let notice = Text::message(
        match (keep, count, lost) {
            (true, 1, _) => N_FROM_NOTE_COPIED_ONE,
            (true, _, _) => N_FROM_NOTE_COPIED,
            (false, 1, 0) => N_FROM_NOTE_MOVED_ONE,
            (false, _, 0) => N_FROM_NOTE_MOVED,
            (false, 1, 1) => N_FROM_NOTE_LOST_ONE_LINK,
            (false, 1, _) => N_FROM_NOTE_LOST_ONE,
            (false, _, 1) => N_FROM_NOTE_LOST_LINK,
            (false, _, _) => N_FROM_NOTE_LOST,
        },
        vec![
            Arg::text("to", target.page_name()),
            Arg::int("count", i64::try_from(count).unwrap_or(i64::MAX)),
            Arg::int("lost", i64::try_from(lost).unwrap_or(i64::MAX)),
        ],
    );
    let outcome = CommandOutcome::notify(notice).undoable(undo);
    Ok(match landing {
        Landing::New(doc) => outcome.with_effect(CommandEffect::Navigate { doc }),
        Landing::Existing(_) => outcome,
    })
}

/// Il piano con le modifiche degli altri documenti; una senza modifiche non c'entra.
fn with_edits(plan: WritePlan, others: Vec<(DocId, Revision, Vec<TextEdit>)>) -> WritePlan {
    others
        .into_iter()
        .filter(|(_, _, edits)| !edits.is_empty())
        .fold(plan, |plan, (other, revision, edits)| {
            plan.edit(other, request_of(revision, edits))
        })
}

/// Nessun file risponde, oggi, al nome `page`?
fn is_free(host: &dyn HostApi, page: &str) -> Result<bool, PluginError> {
    match host.query_index(IndexQuery::Resolve {
        target: LinkTarget::wiki(page),
        from: None,
    }) {
        Ok(found) => Ok(!matches!(found, IndexResult::Resolved(Some(_)))),
        Err(PluginError::Unserved(_)) => Ok(false),
        Err(error) => Err(error),
    }
}

/// Il nome con cui un link wiki porta alla lavagna d'arrivo: con l'estensione,
/// perché il nome solo è di una nota.
fn board_reference(host: &dyn HostApi, landing: &Landing) -> Result<String, PluginError> {
    match landing {
        Landing::Existing(board) => file_reference(host, board),
        Landing::New(board) => {
            let path = board.as_str();
            let name = path.rsplit('/').next().unwrap_or(path);
            let free = is_free(host, name)?;
            Ok(if free { name } else { path }.to_string())
        }
    }
}

/// Il nome con cui una scheda nomina la nota `doc` da cui parte. Una lavagna
/// nuova con lo stesso nome in un'altra cartella può prendersi il nome solo:
/// allora vale il percorso.
fn note_reference(
    host: &dyn HostApi,
    doc: &DocId,
    landing: &Landing,
) -> Result<String, PluginError> {
    if let Landing::New(board) = landing {
        let elsewhere = folders::parent(board.as_str()) != folders::parent(doc.as_str());
        if elsewhere && resolves_to(host, board.page_name(), doc, doc)? {
            let path = doc.as_str();
            let stem = path.rsplit_once('.').map_or(path, |(stem, _)| stem);
            let whole = resolves_to(host, stem, doc, doc)?;
            return Ok(if whole { stem } else { path }.to_string());
        }
    }
    crate::formats::link_reference(host, doc)
}

/// Il nome con cui un link wiki porta alla nota in cui le schede di `board`
/// arrivano. Una nota nuova prende il nome solo se è libero, o se è della
/// lavagna stessa: a parità di posto il nome solo è della nota.
fn landing_reference(
    host: &dyn HostApi,
    board: &DocId,
    landing: &Landing,
) -> Result<String, PluginError> {
    let note = match landing {
        Landing::Existing(note) => return crate::formats::link_reference(host, note),
        Landing::New(note) => note,
    };
    let name = note.page_name();
    let beside = folders::parent(note.as_str()) == folders::parent(board.as_str());
    let short = is_free(host, name)? || (beside && resolves_to(host, name, board, board)?);
    Ok(if short { name } else { note.as_str() }.to_string())
}

/// Una lavagna nominata nel campo `name`: come [`canvas_doc`], per un campo
/// che non si chiama `doc`.
fn canvas_doc_in(args: &Args<'_>, name: &str, host: &dyn HostApi) -> Result<DocId, PluginError> {
    let doc = crate::formats::document_named_by(args, name, host, |doc| is_canvas(host, doc))?
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    if !is_canvas(host, &doc) {
        return Err(PluginError::BadArgs(about(E_NOT_CANVAS, &doc, Vec::new())));
    }
    Ok(doc)
}

/// `at` come intervallo di byte: due numeri interi, inizio e fine.
fn given_bytes(at: &[f64]) -> Result<(usize, usize), PluginError> {
    let bad = || PluginError::BadArgs(Text::key(E_FROM_RANGE));
    let [start, end] = at else { return Err(bad()) };
    let whole = |n: f64| (n.is_finite() && n >= 0.0 && n.fract() == 0.0).then_some(n as usize);
    whole(*start).zip(whole(*end)).ok_or_else(bad)
}

/// La scheda di un tratto della nota: un file per un embed da solo, il testo
/// per il resto, coi link che dalla lavagna portano alle stesse cose e in fondo
/// le note a piè di pagina che richiama (`brought`). Il posto lo dà il nucleo:
/// una sotto l'altra.
#[allow(clippy::too_many_arguments)]
fn card_of(
    host: &dyn HostApi,
    doc: &DocId,
    note: &Read,
    (start, end): (usize, usize),
    brought: &[Span],
    names: &Names,
    reference: &str,
    arrival: &Arrival<'_>,
) -> Result<AddCardArgs, PluginError> {
    let leaving = (!arrival.copy).then_some(names);
    if let Some(card) = embedded_file(host, doc, note, start, end, leaving)? {
        return Ok(card);
    }
    let part = |range| carried_links(host, doc, note, range, names, reference, arrival, &[]);
    let mut text = part((start, end))?;
    if !brought.is_empty() {
        if let Some(closer) = closer_of(&note.source, &note.model.body, start, end) {
            text = closed_with(&text, &closer, "\n");
        }
    }
    for definition in brought {
        text = format!(
            "{}\n\n{}",
            text.trim_end(),
            part((definition.start, definition.end))?
        );
    }
    Ok(AddCardArgs {
        text: Some(text.replace("\r\n", "\n")),
        ..AddCardArgs::default()
    })
}

/// La scheda di file di un embed wiki da solo nel suo tratto, sullo stesso
/// file, con la parte (`#page=3`, `#Titolo`, `#^id`) e la misura
/// (`|640x300`, `|640`) dell'embed. `None` se il tratto non è un embed solo,
/// se è una parte della nota stessa (`![[#Titolo]]`, o col suo nome una che se ne
/// va, in `leaving`) o se non si risolve: resta testo.
fn embedded_file(
    host: &dyn HostApi,
    doc: &DocId,
    note: &Read,
    start: usize,
    end: usize,
    leaving: Option<&Names>,
) -> Result<Option<AddCardArgs>, PluginError> {
    let text = &note.source[start..end];
    let lead = text.len() - text.trim_start().len();
    let (from, to) = (start + lead, end);
    let written = &note.source[from..to];
    if written.contains('\n') || !written.starts_with("![[") || !written.ends_with("]]") {
        return Ok(None);
    }
    let Some(link) = note
        .model
        .links
        .iter()
        .find(|link| link.embed && link.span.start == from && link.span.end == to)
    else {
        return Ok(None);
    };
    let LinkTarget::Wiki {
        page,
        heading,
        block,
    } = &link.target
    else {
        return Ok(None);
    };
    if page.trim().is_empty() {
        return Ok(None);
    }
    let found = match host.query_index(IndexQuery::Resolve {
        target: LinkTarget::wiki(page.as_str()),
        from: Some(doc.clone()),
    }) {
        Ok(IndexResult::Resolved(Some(found))) => found.doc,
        Ok(_) | Err(PluginError::Unserved(_)) => return Ok(None),
        Err(error) => return Err(error),
    };
    if found == *doc && leaving.is_some_and(|names| names.moves(&link.target)) {
        return Ok(None);
    }
    let subpath = match (block, heading) {
        (Some(block), _) => Some(format!("#^{block}")),
        (None, Some(heading)) => Some(format!("#{heading}")),
        (None, None) => None,
    };
    let (width, height) = embed_size(&written[3..written.len() - 2]);
    Ok(Some(AddCardArgs {
        file: Some(found.as_str().to_string()),
        subpath,
        width,
        height,
        ..AddCardArgs::default()
    }))
}

/// La misura scritta dopo la barra di un embed, come la capisce Obsidian:
/// `640x300` o `640`. Una misura assurda non conta.
fn embed_size(inner: &str) -> (Option<i64>, Option<i64>) {
    const MAX: i64 = 100_000;
    let Some((_, size)) = inner.rsplit_once('|') else {
        return (None, None);
    };
    let number = |text: &str| {
        text.trim()
            .parse::<i64>()
            .ok()
            .filter(|value| *value > 0 && *value <= MAX)
    };
    match size.split_once('x') {
        Some((width, height)) => match (number(width), number(height)) {
            (Some(width), Some(height)) => (Some(width), Some(height)),
            _ => (None, None),
        },
        None => (number(size), None),
    }
}

// ---------------------------------------------------------------------------
// Dalla lavagna alla nota
// ---------------------------------------------------------------------------

pub(super) fn canvas_to_note(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = match args.text(DOC).map(str::trim).filter(|doc| !doc.is_empty()) {
        Some(_) => canvas_doc(&args, &*host)?,
        None => {
            let doc = host
                .active_context()
                .and_then(|context| context.doc)
                .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
            if host
                .format_of(&doc)
                .is_none_or(|format| format.descriptor.id != CANVAS_FORMAT)
            {
                return Err(PluginError::BadArgs(about(E_NOT_CANVAS, &doc, Vec::new())));
            }
            doc
        }
    };
    let keep = args.flag(KEEP, false);
    let to = crate::formats::document_with(&args, TO, &*host, PROSE)?;
    if let Some(to) = &to {
        crate::formats::require(&*host, to, PROSE)?;
    }

    let mut board = read_board(&*host, &doc)?;
    if let Some(base) = args.text(BASE) {
        if Revision::new(base) != board.read.revision {
            return Err(PluginError::Conflict(named(E_TO_BASE, &[("doc", &doc)])));
        }
    }
    let chosen = chosen_cards(board.core.canvas(), args.text(IDS), &doc)?;

    let landing = match to {
        Some(to) => Landing::Existing(to),
        None => {
            let extension = crate::formats::new_note_extension(&*host)?;
            Landing::New(new_names::new_file(
                &*host,
                args.text(NAME),
                &folder_of(&args, &doc),
                (doc.page_name(), &extension),
                &REFUSALS,
                |new| crate::formats::require(&*host, new, PROSE),
            )?)
        }
    };
    let target = landing.doc().clone();
    // La nota che c'è si legge prima dei testi: un id di blocco nuovo non deve
    // essere già suo.
    let existing = match &landing {
        Landing::Existing(to) => Some(read(&*host, to)?),
        Landing::New(_) => None,
    };
    let cards = Cards::of(&doc, &board.read, board.core.canvas())?;
    let names = cards.names(&chosen);
    let here = file_reference(&*host, &doc)?;
    let arrival = Arrival {
        doc: &target,
        page: "",
        copy: keep,
    };
    let mut leaving = board.core.canvas().clone();
    let mut texts = HashMap::new();
    for (id, read) in cards.reads(|id| chosen.contains(id)) {
        let whole = (0, read.source.len());
        let text = carried_links(&*host, &doc, read, whole, &names, &here, &arrival, &[])?;
        texts.insert(id, text);
    }
    for node in &mut leaving.nodes {
        if let Some(text) = texts.remove(node.id.as_str()) {
            node.text = Some(text);
        }
    }
    // Le note a piè di pagina delle schede vanno in fondo alla nota.
    let taken = existing.as_ref().map(Taken::of).unwrap_or_default();
    let definitions = footnotes::lifted(&mut leaving, &chosen, &taken).join("\n\n");
    let column = note_text(
        &*host,
        &target,
        &leaving,
        &chosen,
        existing.as_ref().map_or("", |note| note.source.as_str()),
    )?;

    // I link verso i titoli che lasciano la lavagna, scritti nella nota
    // d'arrivo, nelle altre note e sulle schede che restano.
    let (mut arrived, mut others, mut ops) = (Vec::new(), Vec::new(), Vec::new());
    if !keep && !names.is_empty() {
        let page = landing_reference(&*host, &doc, &landing)?;
        let away = Arrival {
            doc: &target,
            page: &page,
            copy: false,
        };
        if let Some(note) = &existing {
            arrived = retarget(&*host, &target, note, &doc, &names, &arrival, &[])?;
        }
        others = relinked(&*host, &doc, &names, &away, &[&target])?;
        let stays = |id: &str| !chosen.contains(id);
        ops = cards.retargeted(&*host, &doc, stays, &doc, &names, &away)?;
        let canvas = board.core.canvas();
        for node in moved_files(&*host, &doc, &board.read, canvas, &doc, &names)? {
            if stays(&node.id) {
                let mut fields = serde_json::Map::new();
                fields.insert("file".into(), target.as_str().into());
                let id = node.id.clone();
                ops.push(CanvasOp::Set { id, fields });
            }
        }
    }

    let mut plan = WritePlan::new();
    match (&landing, existing) {
        (Landing::New(new), _) => {
            let text = with_definitions(&column.text, &definitions);
            plan = plan.create(new.clone(), format!("{text}\n"));
        }
        (Landing::Existing(_), None) => unreachable!("una nota che c'è si è letta"),
        (Landing::Existing(to), Some(note)) => {
            let at = match args.number(AT) {
                Some(at) => landing_byte(&note.source, at)
                    .ok_or_else(|| PluginError::BadArgs(named(E_TO_AT, &[("doc", to)])))?,
                None => note.source.len(),
            };
            // «In testa» è dopo il segno d'ordine dei byte e le proprietà, che
            // restano la prima cosa del file.
            let head = note
                .model
                .body_start(&note.source)
                .map_err(|_| PluginError::Conflict(named(E_TO_AT, &[("doc", to)])))?
                .unwrap_or_else(|| content_start(&note.source));
            let at = at.max(head);
            let end = note.source.len();
            let closer = closer_of(&note.source, &note.model.body, 0, end);
            let closing = |at: usize| closer.as_deref().filter(|_| at == end);
            // Le definizioni in fondo alla nota, dopo i blocchi se ci vanno
            // anche loro.
            let text = if at == end {
                with_definitions(&column.text, &definitions)
            } else {
                if !definitions.is_empty() {
                    let insert = inserted(&note.source, end, &definitions, closing(end));
                    arrived.push(TextEdit::insert(end, insert));
                }
                column.text.clone()
            };
            if !text.is_empty() {
                let insert = inserted(&note.source, at, &text, closing(at));
                arrived.push(TextEdit::insert(at, insert));
            }
            plan = plan.edit(to.clone(), request_of(note.revision, arrived));
        }
    }
    if !keep {
        let ids: Vec<String> = chosen.iter().cloned().collect();
        ops.push(CanvasOp::Remove { ids });
        let compiled = compile(
            board.core.canvas(),
            &ops,
            Fnv1a::hash(board.read.revision.0.as_bytes()),
        )
        .map_err(apply::operation)?;
        let committed = board
            .core
            .commit(&compiled.patches)
            .map_err(|error| apply::committing(&doc, error))?;
        let edit = committed.edit;
        plan = plan.edit(
            doc.clone(),
            EditRequest::new(
                board.read.revision.clone(),
                vec![TextEdit::replace(
                    Span::new(edit.start, edit.end),
                    edit.text,
                )],
            ),
        );
    }
    plan = with_edits(plan, others);

    if mode.is_dry_run() {
        return Ok(dry_run(
            &plan,
            named(P_TO_NOTE, &[("doc", &doc), ("to", &target)]),
        ));
    }
    let applied = plan.apply(host).map_err(PluginError::from)?;
    let undo = undo_of(&applied, named(U_TO_NOTE, &[("to", &target)]));
    // Con «lascia» i fili sono ancora sulla lavagna: non manca niente.
    let notice = Text::message(
        match (keep, column.lost) {
            (true, _) => N_TO_NOTE_COPIED,
            (false, 0) => N_TO_NOTE_MOVED,
            (false, 1) => N_TO_NOTE_MOVED_LOST_ONE,
            (false, _) => N_TO_NOTE_MOVED_LOST,
        },
        vec![
            Arg::text("to", target.page_name()),
            Arg::int("count", i64::try_from(column.lost).unwrap_or(i64::MAX)),
        ],
    );
    let outcome = CommandOutcome::notify(notice).undoable(undo);
    Ok(match landing {
        Landing::New(doc) => outcome.with_effect(CommandEffect::Navigate { doc }),
        Landing::Existing(_) => outcome,
    })
}

/// Le schede da portare: quelle di `ids` (separati da virgole), di serie
/// tutte; un gruppo porta le schede che contiene. Un id che non c'è è un
/// conflitto: la lavagna è cambiata da quando le si è scelte.
fn chosen_cards(
    canvas: &Canvas,
    ids: Option<&str>,
    doc: &DocId,
) -> Result<HashSet<String>, PluginError> {
    let written: Vec<&str> = ids
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .collect();
    let mut chosen: HashSet<String> = HashSet::new();
    if written.is_empty() {
        chosen.extend(canvas.nodes.iter().map(|node| node.id.clone()));
    } else {
        for id in written {
            if !canvas.nodes.iter().any(|node| node.id == id) {
                return Err(PluginError::Conflict(Text::message(
                    E_TO_UNKNOWN,
                    vec![Arg::text("doc", doc.page_name()), Arg::text("id", id)],
                )));
            }
            chosen.insert(id.to_string());
        }
        // Un gruppo porta ciò che contiene, anche i gruppi dentro di lui.
        loop {
            let before = chosen.len();
            let groups: Vec<&CanvasNode> = canvas
                .nodes
                .iter()
                .filter(|node| node.node_type == CanvasNodeType::Group && chosen.contains(&node.id))
                .collect();
            for node in &canvas.nodes {
                if groups
                    .iter()
                    .any(|group| group.id != node.id && contains(group, node))
                {
                    chosen.insert(node.id.clone());
                }
            }
            if chosen.len() == before {
                break;
            }
        }
    }
    if chosen.is_empty() {
        return Err(PluginError::BadArgs(named(E_TO_EMPTY, &[("doc", doc)])));
    }
    Ok(chosen)
}

/// Il gruppo contiene la scheda: tutta dentro il suo rettangolo.
fn contains(group: &CanvasNode, node: &CanvasNode) -> bool {
    let (gx, gy) = (i128::from(group.x), i128::from(group.y));
    let (gr, gb) = (gx + i128::from(group.width), gy + i128::from(group.height));
    let (x, y) = (i128::from(node.x), i128::from(node.y));
    let (r, b) = (x + i128::from(node.width), y + i128::from(node.height));
    x >= gx && y >= gy && r <= gr && b <= gb && (r - x) * (b - y) < (gr - gx) * (gb - gy)
}

/// I blocchi con le definizioni delle note a piè di pagina in fondo.
fn with_definitions(text: &str, definitions: &str) -> String {
    let both = [text, definitions];
    let written: Vec<&str> = both.into_iter().filter(|part| !part.is_empty()).collect();
    written.join("\n\n")
}

/// `at` come byte d'arrivo: un intero all'inizio di una riga della nota (o in
/// fondo).
fn landing_byte(source: &str, at: f64) -> Option<usize> {
    if !(at.is_finite() && at >= 0.0 && at.fract() == 0.0) {
        return None;
    }
    let at = at as usize;
    (at <= source.len()
        && source.is_char_boundary(at)
        && (at == 0 || at == source.len() || source.as_bytes()[at - 1] == b'\n'))
        .then_some(at)
}

/// Il testo da inserire in `at`: i blocchi con una riga vuota prima e dopo,
/// senza raddoppiare quelle che ci sono, e con gli a capo della nota.
fn inserted(source: &str, at: usize, body: &str, closer: Option<&str>) -> String {
    let newline = if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let before = &source[content_start(source).min(at)..at];
    let after = &source[at..];
    let mut out = String::new();
    if let Some(closer) = closer {
        out.push_str(&closed_with(before, closer, newline)[before.len()..]);
        out.push_str(newline);
        out.push_str(newline);
    } else if !before.is_empty() {
        if !before.ends_with('\n') {
            out.push_str(newline);
            out.push_str(newline);
        } else if !(before.ends_with("\n\n") || before.ends_with("\n\r\n")) {
            out.push_str(newline);
        }
    }
    out.push_str(&body.replace("\r\n", "\n").replace('\n', newline));
    out.push_str(newline);
    if !after.is_empty() && !after.starts_with('\n') && !after.starts_with("\r\n") {
        out.push_str(newline);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_misura_dell_embed_e_quella_di_obsidian() {
        assert_eq!(embed_size("Conti.xlsx|640x300"), (Some(640), Some(300)));
        assert_eq!(embed_size("Conti.xlsx|640"), (Some(640), None));
        assert_eq!(embed_size("Conti.xlsx|0x0"), (None, None));
        assert_eq!(embed_size("Conti.xlsx|row"), (None, None));
        assert_eq!(embed_size("Conti.xlsx"), (None, None));
    }

    #[test]
    fn l_inserto_tiene_una_riga_vuota_prima_e_dopo() {
        assert_eq!(inserted("A\n", 2, "X", None), "\nX\n");
        assert_eq!(inserted("A\n\nB\n", 3, "X", None), "X\n\n");
        assert_eq!(inserted("A", 1, "X", None), "\n\nX\n");
        assert_eq!(inserted("", 0, "X", None), "X\n");
        assert_eq!(inserted("\u{feff}A\n", 3, "X", None), "X\n\n");
        assert_eq!(inserted("A\r\n", 3, "X\nY", None), "\r\nX\r\nY\r\n");
        // Una scheda può portare già gli a capo di Windows.
        assert_eq!(inserted("A\r\n", 3, "X\r\nY", None), "\r\nX\r\nY\r\n");
    }

    #[test]
    fn il_byte_d_arrivo_e_l_inizio_di_una_riga() {
        assert_eq!(landing_byte("A\nB\n", 2.0), Some(2));
        assert_eq!(landing_byte("A\nB\n", 1.0), None);
        assert_eq!(landing_byte("A\nB\n", 4.0), Some(4));
        assert_eq!(landing_byte("A\nB\n", 9.0), None);
        assert_eq!(landing_byte("A\nB\n", 1.5), None);
    }
}
