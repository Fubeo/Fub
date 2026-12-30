//! `note.block.move`: «Sposta in…» (E13). Un blocco, o una tratta di blocchi
//! fratelli, va in fondo a un'altra nota o in fondo alla sezione di un suo
//! titolo; al suo posto resta niente, un link o una trasclusione.
//!
//! Sono due scritture — la nota d'arrivo e quella di partenza — più quelle dei
//! link che seguono il blocco, e vanno **tutte o nessuna**: il comando le
//! consegna in un [`WritePlan`] (A-10), che controlla ogni revisione prima di
//! scrivere e disfa all'indietro se un passo cade. L'annullamento è una voce
//! sola ([`AppliedPlan::undo`]): rimette tutte le note in un passo, oppure, se
//! una è cambiata dopo, non tocca niente e lo dice.
//!
//! # Che cosa decide il comando e che cosa chi lo chiama
//!
//! Che cosa sia «un blocco» lo sa l'editor, che ha il suo modello: chi chiama
//! dice i byte (`at`, inizio e fine) e, se vuole, il testo che ci ha letto
//! (`text`). Il comando controlla che i byte stiano su confini di riga e che il
//! testo sia ancora quello: se la nota è cambiata, non si muove niente. Senza
//! `at` il blocco è quello del cursore, letto dal modello della nota (la voce
//! di elenco, se il cursore sta in un elenco): è la strada dello spazio
//! comandi.
//!
//! # I link seguono il blocco
//!
//! Un id (`^abc`) resta col blocco, e un titolo resta il titolo: i riferimenti
//! che li nominano nella nota di partenza (`[[Nota#^abc]]`, `[[#^abc]]`,
//! `[[Nota#Titolo]]`) si riscrivono verso la nota d'arrivo, nello stesso piano.
//! Si riscrive soltanto la pagina del link wiki, alias e frammento restano
//! com'erano; un link Markdown (`[testo](Nota.md#^abc)`) resta com'è e lo dice
//! la documentazione. Chi linka lo dice l'indice (i backlink della nota di
//! partenza), e che il link porti davvero lì lo dice la risoluzione del vault.

use super::*;
use crate::source_lines::{
    block_at, block_lines, code_indent, content_start, holds_caret, id_owner, is_lone_id,
    line_range, removal, still_there, with_own_id,
};

use fub_abi::command::{AppliedPlan, Choice, Reversal, WritePlan, WriteStep};
use fub_abi::format::LinkInsert;
use fub_abi::model::{canonical_anchor, custom_kind, heading_slug, Heading, LinkTarget, ListItem};
use fub_abi::traits::{Page, ResolvedRef};

/// Il blocco non lascia niente al suo posto.
pub(super) const LEAVE_NONE: &str = "none";
/// Al suo posto resta un link alla nota d'arrivo (il gesto di serie, come nel
/// prototipo).
pub(super) const LEAVE_LINK: &str = "link";
/// Al suo posto resta la trasclusione del blocco, che riceve un id se non ce
/// l'ha.
pub(super) const LEAVE_EMBED: &str = "embed";

/// Le scelte di `leave`, nella spec: chi compila il modulo le vede.
pub(super) fn leave_choices() -> Vec<Choice> {
    [LEAVE_LINK, LEAVE_NONE, LEAVE_EMBED]
        .into_iter()
        .map(|value| {
            Choice::new(
                value,
                Text::key(format!("{NOTES_BLOCK_MOVE}.leave.{value}")),
            )
        })
        .collect()
}

pub(super) const E_BLOCK_NO_CARET: &str = "err.block_move.no_caret";
pub(super) const E_BLOCK_DIRTY: &str = "err.block_move.dirty";
pub(super) const E_BLOCK_NOT_FOUND: &str = "err.block_move.not_found";
pub(super) const E_BLOCK_RANGE: &str = "err.block_move.range";
pub(super) const E_BLOCK_CHANGED: &str = "err.block_move.changed";
pub(super) const E_BLOCK_HEADING: &str = "err.block_move.heading";
pub(super) const E_BLOCK_INSIDE: &str = "err.block_move.inside";
pub(super) const E_BLOCK_THERE: &str = "err.block_move.there";
pub(super) const E_BLOCK_EMBED_MANY: &str = "err.block_move.embed_many";
pub(super) const E_BLOCK_NO_TEXT: &str = "err.block_move.no_text";
pub(super) const E_BLOCK_LEAVE: &str = "err.block_move.leave";
pub(super) const E_BLOCK_NO_ID: &str = "err.block_move.no_id";
pub(super) const P_BLOCK_MOVE: &str = "plan.block_move";
pub(super) const U_BLOCK_MOVE: &str = "undo.block_move";
/// `done.block_move.<dove>.<che cosa resta>`: `end` o `under`, e `none`,
/// `link`, `embed`; `here.end` e `here.under` per uno spostamento dentro la
/// stessa nota, che non lascia niente.
const D_BLOCK_MOVE: &str = "done.block_move";
const A_HEADING: &str = "heading";

/// Quante volte si tira a sorte un id prima di arrendersi: sei caratteri in
/// base 36 sono due miliardi di nomi, e una nota ne usa qualche decina.
const ID_TRIES: usize = 16;

/// Ciò che chi invoca ha chiesto, letto e controllato.
struct Request {
    doc: DocId,
    to: DocId,
    /// Lo slug del titolo d'arrivo, se il blocco va in fondo a una sezione.
    heading: Option<String>,
    leave: Leave,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Leave {
    None,
    Link,
    Embed,
}

/// Una nota letta per il piano: la revisione su cui si calcola, il testo e il
/// modello.
pub(super) struct Read {
    pub(super) revision: Revision,
    pub(super) source: String,
    pub(super) model: DocumentModel,
}

pub(super) fn read(host: &dyn HostApi, doc: &DocId) -> Result<Read, PluginError> {
    // Prima la revisione, poi il testo: se la nota cambia in mezzo, la
    // modifica ha una base vecchia e la scrittura è un conflitto, non un
    // taglio nei byte sbagliati.
    let revision = host.document_revision(doc)?;
    let source = host.read_document(doc)?;
    let model = host.read_model(doc)?;
    Ok(Read {
        revision,
        source,
        model,
    })
}

pub(super) fn notes_block_move(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let context = host.active_context();
    let doc = crate::formats::document_with(&args, "doc", &*host, fub_abi::options::source::PROSE)?
        .or_else(|| context.as_ref().and_then(|c| c.doc.clone()))
        .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_OPEN_NOTES)))?;
    let to = crate::formats::document_with(&args, "to", &*host, fub_abi::options::source::PROSE)?
        .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES_GIVEN)))?;
    let leave = match args.text("leave").map(str::trim).unwrap_or(LEAVE_LINK) {
        LEAVE_NONE => Leave::None,
        LEAVE_LINK | "" => Leave::Link,
        LEAVE_EMBED => Leave::Embed,
        other => return Err(PluginError::BadArgs(one(E_BLOCK_LEAVE, A_VALUE, other))),
    };
    let heading = args
        .text(A_HEADING)
        .map(str::trim)
        .filter(|slug| !slug.is_empty())
        .map(str::to_string);
    // Si taglia e si incolla testo: vale per due sorgenti in prosa.
    crate::formats::require(host, &doc, fub_abi::options::source::PROSE)?;
    crate::formats::require(host, &to, fub_abi::options::source::PROSE)?;
    let request = Request {
        doc,
        to,
        heading,
        leave,
    };

    let from = read(host, &request.doc)?;
    let range = match args.numbers("at") {
        Some(at) => {
            let (start, end) = given_bytes(&at)?;
            // Il testo letto da chi chiama, prima di ogni altra domanda: se fra
            // quei byte c'è altro, la nota è cambiata e non si muove niente.
            if let Some(expected) = args.text(A_TEXT) {
                if from.source.get(start..end) != Some(expected) {
                    return Err(PluginError::Conflict(one(
                        E_BLOCK_CHANGED,
                        A_DOC,
                        request.doc.page_name(),
                    )));
                }
            }
            line_range(&from.source, start, end)
                .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_RANGE)))?
        }
        None => caret_range(context.as_ref(), &request.doc, &from)?,
    };
    let range = with_own_id(&from.source, &from.model.anchors, range);
    let planned = plan_move(host, &request, from, range)?;

    if mode.is_dry_run() {
        let edits = planned
            .plan
            .steps
            .iter()
            .filter_map(|step| match step {
                WriteStep::Edit(edit) => Some(edit.clone()),
                _ => None,
            })
            .collect();
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                one(P_BLOCK_MOVE, A_TO, request.to.page_name()),
                edits,
            ))),
        );
    }

    let applied = planned.plan.apply(host).map_err(PluginError::from)?;
    let undo = undo_of(&applied, one(U_BLOCK_MOVE, A_TO, request.to.page_name()));
    Ok(CommandOutcome::notify(planned.done).undoable(undo))
}

/// L'annullamento del piano: per ogni nota l'inverso della sua modifica, in un
/// passo solo. Un piano di sole modifiche non ha passi strutturali; se un
/// giorno ne avesse, sarebbero il cestino e la rinomina di questo registro.
pub(super) fn undo_of(applied: &AppliedPlan, title: Text) -> Undo {
    applied.undo(title, |reversal| match reversal {
        Reversal::Trash { doc } => UndoStep::Command {
            command: NOTES_TRASH.to_string(),
            args: serde_json::json!({ "doc": doc.as_str() }),
        },
        Reversal::Rename { from, to } => UndoStep::Command {
            command: NOTES_RENAME.to_string(),
            args: serde_json::json!({ "doc": from.as_str(), "to": to.as_str() }),
        },
    })
}

/// Un piano pronto, e la frase di quando sarà fatto.
struct Planned {
    plan: WritePlan,
    done: Text,
}

/// `at` come intervallo di byte: due numeri interi, inizio e fine.
pub(super) fn given_bytes(at: &[f64]) -> Result<(usize, usize), PluginError> {
    let bad = || PluginError::BadArgs(Text::key(E_BLOCK_RANGE));
    let [start, end] = at else { return Err(bad()) };
    let whole = |n: f64| (n.is_finite() && n >= 0.0 && n.fract() == 0.0).then_some(n as usize);
    whole(*start).zip(whole(*end)).ok_or_else(bad)
}

/// Il blocco del cursore: quello di primo livello che lo contiene, o la voce
/// di elenco di primo livello se è un elenco.
pub(super) fn caret_range(
    context: Option<&fub_abi::session::ViewContext>,
    doc: &DocId,
    from: &Read,
) -> Result<(usize, usize), PluginError> {
    let context = context
        .filter(|context| context.doc.as_ref() == Some(doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_NO_CARET)))?;
    let selections = context
        .selections
        .as_ref()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_NO_CARET)))?;
    // Le coordinate valgono per il file soltanto a buffer pulito (decisione
    // 0007): con un buffer sporco il blocco detto non è quello del disco.
    let placed = selections
        .placed()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_DIRTY)))?
        .all();
    let selection = placed
        .first()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_NO_CARET)))?;
    if !still_there(&from.source, selection) {
        return Err(PluginError::Conflict(one(
            E_BLOCK_CHANGED,
            A_DOC,
            doc.page_name(),
        )));
    }
    // In testa al file, prima del segno d'ordine dei byte, il cursore è del
    // primo blocco.
    let caret = selection.span.start.max(content_start(&from.source));
    let span = block_at(&from.source, &from.model.body, caret)
        .map(|block| item_at(&from.source, block, caret).unwrap_or(block.span()))
        // Sulla riga di un `^id` che sta da solo: è del blocco di sopra.
        .or_else(|| id_owner(&from.model.body, &from.model.anchors, caret))
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_NOT_FOUND)))?;
    block_lines(&from.source, span)
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_BLOCK_NOT_FOUND)))
}

/// La voce di primo livello di `block` in cui sta il cursore, se è un elenco.
fn item_at(source: &str, block: &Block, at: usize) -> Option<Span> {
    let Block::List { items, .. } = block else {
        return None;
    };
    items
        .iter()
        .map(|item| item.span)
        .rfind(|span| holds_caret(source, *span, at))
}

/// Ciò che l'intervallo tocca: quanti blocchi (o voci), dove si scrive l'id
/// del primo e l'id che ha già, soltanto il suo.
pub(super) struct Touched {
    pub(super) count: usize,
    pub(super) place: Option<IdPlace>,
    pub(super) own_id: Option<String>,
}

/// Quante righe scritte ci sono fra `start` ed `end`, almeno una.
fn written_lines(source: &str, start: usize, end: usize) -> usize {
    source
        .get(start..end)
        .map(|text| 1 + text.trim_end().bytes().filter(|&b| b == b'\n').count())
        .unwrap_or(1)
}

/// Quante righe ci sono da `start` alla fine del testo del titolo in `span`.
/// Uno con `#` ha una riga sola, anche quando comincia sotto il segno della
/// sua voce; uno sottolineato con `===` o `---` ne ha di più, e l'ultima non è
/// testo: un id scritto lì non sarebbe un id, e il titolo non sarebbe più un
/// titolo.
fn heading_lines(source: &str, start: usize, span: Span) -> usize {
    let underlined = written_lines(source, span.start, span.end) > 1;
    // `start` può stare dentro il titolo: almeno una riga c'è sempre.
    let lines = written_lines(source, start, span.end);
    lines.saturating_sub(usize::from(underlined)).max(1)
}

/// Dove si scrive l'id di una voce di elenco, guardando il suo primo blocco
/// nel modello: in coda al suo testo (paragrafo o titolo), sulla prima riga se
/// la voce è vuota, oppure da nessuna parte se comincia con codice, tabella,
/// citazione o un altro elenco.
fn item_place(source: &str, start: usize, item: &ListItem) -> IdPlace {
    match item.blocks.first() {
        None => IdPlace::Lines { lines: 1 },
        Some(Block::Paragraph { span, .. }) => IdPlace::Lines {
            lines: written_lines(source, start, span.end),
        },
        Some(Block::Heading { span, .. }) => IdPlace::Lines {
            lines: heading_lines(source, start, *span),
        },
        Some(_) => IdPlace::Nowhere,
    }
}

/// L'id che appartiene a questa voce di elenco: quello del suo primo blocco se
/// è un paragrafo o un titolo (con ancora esplicita), mai un'ancora più
/// interna.
fn item_own_id(item: &ListItem) -> Option<String> {
    match item.blocks.first() {
        Some(Block::Paragraph { anchor, .. }) => anchor.clone(),
        Some(Block::Heading {
            explicit_anchor, ..
        }) => explicit_anchor.as_deref().map(canonical_anchor),
        _ => None,
    }
}

/// L'id che appartiene a un blocco di primo livello: per un titolo solo la sua
/// ancora esplicita (non lo slug), per gli altri la sua `anchor()`.
fn block_own_id(block: &Block) -> Option<String> {
    match block {
        Block::Heading {
            explicit_anchor, ..
        } => explicit_anchor.as_deref().map(canonical_anchor),
        _ => block.anchor().map(str::to_string),
    }
}

/// Quanti blocchi (o voci di un elenco, anche annidate) l'intervallo tocca,
/// dove si scrive l'id del primo e quale id ha già: serve alla trasclusione,
/// che porta un blocco solo, e a dove scriverne l'id. Un `^id` in più sotto
/// un blocco non conta: è suo.
pub(super) fn blocks_in(source: &str, body: &[Block], start: usize, end: usize) -> Touched {
    let mut count = 0;
    let mut place = None;
    let mut own_id = None;
    for block in body {
        let span = block.span();
        if span.end <= start || span.start >= end {
            continue;
        }
        if count > 0 && is_lone_id(block) {
            if count == 1 && own_id.is_none() {
                own_id = block_own_id(block);
            }
            continue;
        }
        match block {
            Block::List { items, .. } => {
                for item in items {
                    if item.span.end <= start || item.span.start >= end {
                        continue;
                    }
                    if item.span.start < start {
                        // La profondità della ricorsione è quella del modello,
                        // già limitata dal parser.
                        let inner = blocks_in(source, &item.blocks, start, end);
                        if inner.count > 0 {
                            if count == 0 {
                                place = inner.place;
                                own_id = inner.own_id;
                            }
                            count += inner.count;
                            continue;
                        }
                    }
                    if count == 0 {
                        place = Some(item_place(source, start, item));
                        own_id = if items.len() == 1 {
                            item_own_id(item).or_else(|| block_own_id(block))
                        } else {
                            item_own_id(item)
                        };
                    }
                    count += 1;
                }
            }
            Block::Paragraph { .. } | Block::Heading { .. } => {
                if count == 0 {
                    place = Some(match block {
                        Block::Heading { .. } => IdPlace::Lines {
                            lines: heading_lines(source, start, span),
                        },
                        _ => IdPlace::Tail,
                    });
                    own_id = block_own_id(block);
                }
                count += 1;
            }
            _ => {
                if count == 0 {
                    place = Some(IdPlace::OwnLine);
                    own_id = block_own_id(block);
                }
                count += 1;
            }
        }
    }
    Touched {
        count,
        place,
        own_id,
    }
}

/// Dove si scrive l'id di un blocco che non ce l'ha: in coda all'ultima riga
/// (testo), in coda alle prime `lines` righe (il testo di una voce, o di un
/// titolo senza la sua sottolineatura), su una riga sua dopo una riga vuota (codice, tabella, citazione…), o da nessuna
/// parte se la voce comincia senza testo. È la stessa regola di
/// `blocks/anchor.ts` nel client.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum IdPlace {
    Tail,
    Lines { lines: usize },
    OwnLine,
    Nowhere,
}

/// Gli a capo di una nota: CRLF se ne ha uno, altrimenti LF.
pub(super) fn eol_of(source: &str) -> &'static str {
    if source.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

/// In `start` comincia un codice rientrato di primo livello: tolto il rientro,
/// sarebbe testo.
fn starts_with_code(from: &Read, start: usize) -> bool {
    from.model
        .body
        .iter()
        .any(|block| code_indent(&from.source, block) == Some(start))
}

/// Il testo del blocco come va scritto altrove: a capo LF, e senza il rientro
/// che aveva dentro un elenco (la prima riga lo dice, e tutte le righe non
/// vuote devono averlo). Il rientro che fa di un blocco un codice resta.
fn moved_body(text: &str, code: bool) -> String {
    let lf = text.replace("\r\n", "\n");
    let first = lf.lines().next().unwrap_or("");
    let indent: String = first
        .chars()
        .take_while(|c| *c == ' ' || *c == '\t')
        .collect();
    if code
        || indent.is_empty()
        || !lf
            .lines()
            .all(|line| line.trim().is_empty() || line.starts_with(&indent))
    {
        return lf;
    }
    lf.lines()
        .map(|line| line.strip_prefix(indent.as_str()).unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Quello che sta prima di `at` in `target` finisce con un elenco, anche di
/// definizioni, o con una nota a piè di pagina: un testo rientrato messo lì
/// sotto, anche dopo una riga vuota, ne farebbe parte. `leaving` è il tratto
/// che se ne va dalla stessa nota, che non conta.
fn below_a_list(target: &Read, at: usize, leaving: Option<(usize, usize)>) -> bool {
    target
        .model
        .body
        .iter()
        .filter(|block| {
            let start = block.span().start;
            start < at && !leaving.is_some_and(|(from, to)| (from..to).contains(&start))
        })
        .max_by_key(|block| block.span().start)
        .is_some_and(|block| match block {
            Block::List { .. } => true,
            Block::Custom {
                custom_kind: kind, ..
            } => kind == custom_kind::FOOTNOTE_DEFINITION || kind == custom_kind::DEFINITION_LIST,
            _ => false,
        })
}

/// Il codice rientrato con cui comincia `body` (il testo che stava da `start`
/// in `from`), scritto fra due recinti: resta un codice dovunque arrivi, e le
/// sue righe non cambiano.
fn code_in_a_fence(from: &Read, start: usize, body: &str) -> String {
    let written = from
        .model
        .body
        .iter()
        .find(|block| code_indent(&from.source, block) == Some(start))
        .and_then(|block| block_lines(&from.source, block.span()))
        .map_or(0, |(start, end)| from.source[start..end].lines().count());
    let lines: Vec<&str> = body.split('\n').collect();
    let (code, rest) = lines.split_at(written.min(lines.len()));
    let code: Vec<&str> = code.iter().map(|line| without_code_indent(line)).collect();
    let longest = code
        .iter()
        .flat_map(|line| line.split(|c| c != '`'))
        .map(str::len)
        .max()
        .unwrap_or(0);
    let fence = "`".repeat((longest + 1).max(3));
    let mut out = format!("{fence}\n{}\n{fence}", code.join("\n"));
    for line in rest {
        out.push('\n');
        out.push_str(line);
    }
    out
}

/// `line` senza le quattro colonne che fanno il codice: quattro spazi, o meno
/// e poi un tab, che arriva alla quarta.
fn without_code_indent(line: &str) -> &str {
    let spaces = line.bytes().take(4).take_while(|b| *b == b' ').count();
    let rest = &line[spaces..];
    if spaces < 4 {
        rest.strip_prefix('\t').unwrap_or(rest)
    } else {
        rest
    }
}

/// Il segno di voce in testa alla prima riga (`- `, `  1. `), senza la
/// casella: ciò che si tiene davanti al link lasciato al posto di una voce,
/// perché l'elenco resti un elenco.
fn item_prefix(line: &str) -> Option<&str> {
    let indent = line.len() - line.trim_start_matches([' ', '\t']).len();
    let rest = &line[indent..];
    let marker = if rest.starts_with(['-', '*', '+']) {
        1
    } else {
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 || !rest[digits..].starts_with(['.', ')']) {
            return None;
        }
        digits + 1
    };
    let after = &rest[marker..];
    let gap = after.len() - after.trim_start_matches([' ', '\t']).len();
    (gap > 0).then(|| &line[..indent + marker + gap])
}

fn is_item(line: &str) -> bool {
    item_prefix(line).is_some()
}

/// L'ultima riga non vuota di `text`.
fn last_line(text: &str) -> Option<&str> {
    text.lines().rev().find(|line| !line.trim().is_empty())
}

/// Che cosa si scrive in `target` alla posizione `at` (un inizio di riga, o
/// la fine) per metterci `body`: una riga vuota prima e dopo, se servono, e gli
/// a capo della nota. Due voci di elenco una dopo l'altra restano attaccate, così
/// la voce entra nell'elenco che c'è.
pub(super) fn insertion(target: &str, at: usize, body: &str) -> String {
    let eol = eol_of(target);
    let before = &target[..at];
    let after = &target[at..];
    let joins = last_line(before).is_some_and(is_item) && body.lines().next().is_some_and(is_item);
    let lead = if before.trim().is_empty() {
        ""
    } else if !before.ends_with('\n') {
        if joins {
            eol
        } else {
            // Due a capo: la riga in corso si chiude, e una vuota separa.
            if eol == "\r\n" {
                "\r\n\r\n"
            } else {
                "\n\n"
            }
        }
    } else if joins || before.ends_with("\n\n") || before.ends_with("\n\r\n") {
        ""
    } else {
        eol
    };
    let tail = if after.is_empty() {
        eol.to_string()
    } else {
        format!("{eol}{eol}")
    };
    let body = body.replace('\n', eol);
    // Una nota vuota che comincia con righe vuote non ne prende altre.
    let lead = if before.is_empty() { "" } else { lead };
    format!("{lead}{body}{tail}")
}

/// Il titolo che `asked` nomina: lo slug (è ciò che manda il dialogo), o il
/// titolo com'è scritto, che dallo spazio comandi è ciò che una persona
/// scrive. Il primo, se due titoli hanno lo stesso nome.
fn heading_named(outline: &[Heading], asked: &str) -> Option<usize> {
    outline
        .iter()
        .position(|heading| heading.slug == asked)
        .or_else(|| {
            let slug = heading_slug(asked);
            outline.iter().position(|heading| heading.slug == slug)
        })
}

/// La fine della sezione del titolo che `slug` nomina: l'inizio del primo
/// titolo dopo di lui dello stesso livello o più alto, o la fine della nota.
fn section_end(outline: &[Heading], slug: &str, len: usize) -> Option<(usize, usize)> {
    let index = heading_named(outline, slug)?;
    let level = outline[index].level;
    let end = outline[index + 1..]
        .iter()
        .find(|heading| heading.level <= level)
        .map_or(len, |heading| heading.span.start);
    Some((outline[index].span.start, end))
}

/// Il punto d'arrivo in `to`: in fondo alla nota, o in fondo alla sezione del
/// titolo chiesto (con l'inizio del titolo, per sapere se sta dentro ciò che si
/// sposta).
fn landing(request: &Request, to: &Read) -> Result<(usize, Option<usize>), PluginError> {
    match &request.heading {
        None => Ok((to.source.len(), None)),
        Some(slug) => {
            let (start, end) =
                section_end(&to.model.outline, slug, to.source.len()).ok_or_else(|| {
                    PluginError::BadArgs(Text::message(
                        E_BLOCK_HEADING,
                        vec![
                            Arg::text(A_TO, request.to.page_name()),
                            Arg::text(A_HEADING, slug.as_str()),
                        ],
                    ))
                })?;
            // L'inizio di una riga: lo span del titolo comincia lì, ma un
            // modello che lo desse a metà riga non deve far tagliare una riga.
            let end = if end < to.source.len() {
                to.source[..end].rfind('\n').map_or(0, |i| i + 1)
            } else {
                end
            };
            Ok((end, Some(start)))
        }
    }
}

/// Il nome con cui la nota d'arrivo è nominata dai link: il più corto che il
/// vault risolve davvero a lei.
pub(super) fn reference(host: &dyn HostApi, doc: &DocId) -> Result<String, PluginError> {
    crate::formats::link_reference(host, doc)
}

/// Il link wiki `page` scritto in `from` porta a `doc`? Una pagina vuota è la
/// nota stessa.
fn resolves_to(
    host: &dyn HostApi,
    page: &str,
    from: &DocId,
    doc: &DocId,
) -> Result<bool, PluginError> {
    if page.trim().is_empty() {
        return Ok(from == doc);
    }
    match host.query_index(IndexQuery::Resolve {
        target: LinkTarget::wiki(page),
        from: Some(from.clone()),
    }) {
        Ok(IndexResult::Resolved(Some(ResolvedRef { doc: found, .. }))) => Ok(found == *doc),
        Ok(_) => Ok(false),
        // Un host che non sa risolvere: il nome della pagina basta, com'è
        // scritto o col percorso senza estensione.
        Err(PluginError::Unserved(_)) => Ok(page == doc.page_name()
            || doc
                .as_str()
                .rsplit_once('.')
                .is_some_and(|(stem, _)| stem == page)),
        Err(error) => Err(error),
    }
}

/// Ciò che il blocco si porta dietro e per cui un link lo può nominare: gli id
/// (`^abc`, canonici) e gli slug dei titoli.
#[derive(Default)]
struct Names {
    ids: Vec<String>,
    slugs: Vec<String>,
}

impl Names {
    fn of(model: &DocumentModel, start: usize, end: usize) -> Self {
        let mut names = Names::default();
        for anchor in &model.anchors {
            if anchor.marker.start >= start && anchor.marker.end <= end {
                names.ids.push(anchor.id.clone());
            }
        }
        for heading in &model.outline {
            if heading.span.start < start || heading.span.start >= end {
                continue;
            }
            if heading.explicit_anchor.is_some() {
                names.ids.push(heading.slug.clone());
            }
            names.slugs.push(heading.slug.clone());
        }
        names
    }

    fn is_empty(&self) -> bool {
        self.ids.is_empty() && self.slugs.is_empty()
    }

    /// Il link nomina qualcosa che si sposta?
    fn named(&self, heading: Option<&str>, block: Option<&str>) -> bool {
        match (block, heading) {
            (Some(block), _) => self.ids.contains(&canonical_anchor(block)),
            (None, Some(heading)) => self.slugs.contains(&heading_slug(heading)),
            (None, None) => false,
        }
    }
}

/// Le modifiche che portano verso `reference` i link di `doc` che nominano ciò
/// che si sposta da `from`, fuori da `skip` (il blocco stesso, che si porta
/// dietro i suoi). Si riscrive soltanto la pagina dentro `[[…]]`.
fn retarget(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    from: &DocId,
    names: &Names,
    reference: &str,
    skip: Option<(usize, usize)>,
) -> Result<Vec<TextEdit>, PluginError> {
    let mut edits = Vec::new();
    for link in &read.model.links {
        let LinkTarget::Wiki {
            page,
            heading,
            block,
        } = &link.target
        else {
            continue;
        };
        if !names.named(heading.as_deref(), block.as_deref()) {
            continue;
        }
        if skip.is_some_and(|(start, end)| link.span.start >= start && link.span.end <= end) {
            continue;
        }
        if !resolves_to(host, page, doc, from)? {
            continue;
        }
        let Some(written) = read.source.get(link.span.start..link.span.end) else {
            continue;
        };
        let open = if written.starts_with("![[") {
            3
        } else if written.starts_with("[[") {
            2
        } else {
            continue;
        };
        let inner = &written[open..];
        let page_len = inner.find(['#', '|', ']']).unwrap_or(inner.len());
        let at = link.span.start + open;
        edits.push(TextEdit::replace(Span::new(at, at + page_len), reference));
    }
    Ok(edits)
}

/// Il testo del blocco `[start, end)` di `doc` con i suoi link wiki pronti per
/// la nota d'arrivo: chi nomina un titolo o un blocco della partenza che
/// **resta** lì (`[[#Titolo]]`, `[[#^id]]`) riceve la pagina della partenza
/// (`source_reference`), e chi nomina con la pagina della partenza ciò che si
/// sposta col blocco (`[[Riunione#^id]]`) la pagina dell'arrivo, come fa
/// [`retarget`] per i link fuori dal blocco. Un `[[#…]]` verso ciò che si
/// sposta resta com'è: nell'arrivo nomina la stessa cosa. Si riscrive soltanto
/// la pagina dentro `[[…]]`.
fn carried_links(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    (start, end): (usize, usize),
    names: &Names,
    source_reference: &str,
    target_reference: &str,
) -> Result<String, PluginError> {
    let mut edits: Vec<(usize, usize, &str)> = Vec::new();
    for link in &read.model.links {
        if link.span.start < start || link.span.end > end {
            continue;
        }
        let LinkTarget::Wiki {
            page,
            heading,
            block,
        } = &link.target
        else {
            continue;
        };
        if heading.is_none() && block.is_none() {
            continue;
        }
        let moves = names.named(heading.as_deref(), block.as_deref());
        let own_page = page.trim().is_empty();
        let reference = match (own_page, moves) {
            (true, false) => source_reference,
            (false, true) if resolves_to(host, page, doc, doc)? => target_reference,
            _ => continue,
        };
        let Some(written) = read.source.get(link.span.start..link.span.end) else {
            continue;
        };
        let open = if written.starts_with("![[") {
            3
        } else if written.starts_with("[[") {
            2
        } else {
            continue;
        };
        let inner = &written[open..];
        let page_len = inner.find(['#', '|', ']']).unwrap_or(inner.len());
        let at = link.span.start + open - start;
        edits.push((at, at + page_len, reference));
    }
    let mut text = read.source[start..end].to_string();
    edits.sort_by_key(|&(from, _, _)| std::cmp::Reverse(from));
    for (from, to, reference) in edits {
        text.replace_range(from..to, reference);
    }
    Ok(text)
}

/// Un id nuovo per il blocco, che non c'è né nella nota di partenza né in
/// quella d'arrivo: sei caratteri in base 36, come quelli dell'editor.
pub(super) fn fresh_id(host: &dyn HostApi, sources: &[&str]) -> Result<String, PluginError> {
    for _ in 0..ID_TRIES {
        let bytes = host.random_bytes(4)?;
        let n = bytes
            .iter()
            .fold(0u64, |n, byte| (n << 8) | u64::from(*byte))
            % 36u64.pow(6);
        let id = base36(n);
        let marker = format!("^{id}");
        if sources.iter().all(|source| !source.contains(&marker)) {
            return Ok(id);
        }
    }
    Err(PluginError::Internal(Text::key(E_BLOCK_NO_ID)))
}

fn base36(mut n: u64) -> String {
    const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = [b'0'; 6];
    for slot in out.iter_mut().rev() {
        *slot = DIGITS[(n % 36) as usize];
        n /= 36;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// La posizione dopo l'ultimo carattere non bianco della riga numero `lines`
/// (o dell'ultima riga, se ce ne sono meno), prima di un eventuale `\r`.
pub(super) fn end_of_lines(body: &str, lines: usize) -> usize {
    if lines == 0 {
        return 0;
    }
    let mut offset = 0;
    let mut at = 0;
    for (index, line) in body.split_inclusive('\n').enumerate() {
        at = offset + line.trim_end().len();
        offset += line.len();
        if index + 1 == lines {
            break;
        }
    }
    at
}

/// Il blocco con l'id scritto dove il kernel lo legge.
fn with_id(body: &str, id: &str, place: IdPlace) -> String {
    let marker = format!("^{id}");
    match place {
        IdPlace::OwnLine | IdPlace::Nowhere => format!("{body}\n\n{marker}"),
        IdPlace::Tail => {
            let trimmed = body.trim_end();
            format!("{trimmed} {marker}")
        }
        IdPlace::Lines { lines } => {
            let at = end_of_lines(body, lines);
            let rest = body[at..]
                .trim_start_matches(|c: char| c.is_whitespace() && c != '\r' && c != '\n');
            format!("{} {marker}{rest}", &body[..at])
        }
    }
}

fn plan_move(
    host: &dyn HostApi,
    request: &Request,
    from: Read,
    (start, end): (usize, usize),
) -> Result<Planned, PluginError> {
    let heading_text = |target: &Read| {
        let outline = &target.model.outline;
        request
            .heading
            .as_deref()
            .and_then(|asked| heading_named(outline, asked))
            .map(|index| outline[index].text.clone())
            .unwrap_or_default()
    };
    if request.to == request.doc {
        let (at, heading_start) = landing(request, &from)?;
        let heading = heading_text(&from);
        return plan_within(request, from, (start, end), at, heading_start, heading);
    }
    let to = read(host, &request.to)?;
    let (at, _) = landing(request, &to)?;
    let heading_arg = || heading_text(&to);

    let touched = blocks_in(&from.source, &from.model.body, start, end);
    let names = Names::of(&from.model, start, end);
    let target_reference = reference(host, &request.to)?;
    let carried = carried_links(
        host,
        &request.doc,
        &from,
        (start, end),
        &names,
        &reference(host, &request.doc)?,
        &target_reference,
    )?;
    let code = starts_with_code(&from, start);
    let mut body = moved_body(&carried, code);
    if code && below_a_list(&to, at, None) {
        body = code_in_a_fence(&from, start, &body);
    }
    // Il link e la trasclusione nominano il blocco col suo id, se ne ha uno;
    // la trasclusione glielo dà se non ce l'ha.
    let own_id = (touched.count == 1).then_some(touched.own_id).flatten();
    let block_id = match request.leave {
        Leave::Embed => {
            if touched.count != 1 {
                return Err(PluginError::BadArgs(Text::key(E_BLOCK_EMBED_MANY)));
            }
            match own_id {
                Some(id) => Some(id),
                None => {
                    let place = touched.place.unwrap_or(IdPlace::OwnLine);
                    if place == IdPlace::Nowhere {
                        return Err(PluginError::BadArgs(Text::key(E_BLOCK_NO_TEXT)));
                    }
                    let id = fresh_id(host, &[&from.source, &to.source])?;
                    body = with_id(&body, &id, place);
                    Some(id)
                }
            }
        }
        _ => own_id,
    };

    // La nota d'arrivo: il blocco al suo posto, e i link che lei stessa aveva
    // verso ciò che arriva.
    let mut target_edits = vec![TextEdit::insert(at, insertion(&to.source, at, &body))];
    if !names.is_empty() {
        target_edits.extend(retarget(
            host,
            &request.to,
            &to,
            &request.doc,
            &names,
            &target_reference,
            None,
        )?);
    }

    // La nota di partenza: ciò che resta al posto del blocco, e i suoi link al
    // blocco che se ne va.
    let leave_text = match request.leave {
        Leave::None => None,
        Leave::Link | Leave::Embed => {
            let link = LinkInsert {
                target: LinkTarget::Wiki {
                    page: target_reference.clone(),
                    heading: None,
                    block: block_id.clone(),
                },
                label: None,
                embed: request.leave == Leave::Embed,
            };
            let written = crate::formats::link_text(host, &request.doc, &link)?;
            let first = from.source[start..end].lines().next().unwrap_or("");
            // Il segno della voce resta, la casella del compito no.
            let prefix = item_prefix(first).unwrap_or_default();
            Some(format!("{prefix}{written}"))
        }
    };
    let mut source_edits = vec![match leave_text {
        None => {
            let (from_byte, to_byte) = removal(&from.source, start, end);
            TextEdit::delete(Span::new(from_byte, to_byte))
        }
        Some(text) => TextEdit::replace(Span::new(start, end), text),
    }];
    if !names.is_empty() {
        source_edits.extend(retarget(
            host,
            &request.doc,
            &from,
            &request.doc,
            &names,
            &target_reference,
            Some((start, end)),
        )?);
    }

    let mut plan = WritePlan::new()
        .edit(
            request.to.clone(),
            request_of(to.revision.clone(), target_edits),
        )
        .edit(
            request.doc.clone(),
            request_of(from.revision.clone(), source_edits),
        );

    // Le altre note che linkano ciò che si sposta.
    if !names.is_empty() {
        for linking in backlinkers(host, &request.doc)? {
            if linking == request.doc || linking == request.to {
                continue;
            }
            if !crate::formats::understands(host, &linking, fub_abi::options::source::PROSE) {
                continue;
            }
            let read = read(host, &linking)?;
            let edits = retarget(
                host,
                &linking,
                &read,
                &request.doc,
                &names,
                &target_reference,
                None,
            )?;
            if !edits.is_empty() {
                plan = plan.edit(linking, request_of(read.revision, edits));
            }
        }
    }

    let where_key = if request.heading.is_some() {
        "under"
    } else {
        "end"
    };
    let what_key = match request.leave {
        Leave::None => LEAVE_NONE,
        Leave::Link => LEAVE_LINK,
        Leave::Embed => LEAVE_EMBED,
    };
    let done = Text::message(
        format!("{D_BLOCK_MOVE}.{where_key}.{what_key}"),
        vec![
            Arg::text(A_TO, request.to.page_name()),
            Arg::text(A_HEADING, heading_arg()),
        ],
    );
    Ok(Planned { plan, done })
}

/// Lo spostamento dentro la stessa nota: una modifica sola, che toglie il
/// blocco e lo rimette in fondo (alla nota o alla sezione). Non lascia niente:
/// un link a sé stessa al posto del blocco non serve a nessuno.
fn plan_within(
    request: &Request,
    from: Read,
    (start, end): (usize, usize),
    at: usize,
    heading_start: Option<usize>,
    heading: String,
) -> Result<Planned, PluginError> {
    let source = &from.source;
    if heading_start.is_some_and(|h| h >= start && h < end) {
        return Err(PluginError::BadArgs(Text::key(E_BLOCK_INSIDE)));
    }
    let (cut_from, cut_to) = removal(source, start, end);
    if at >= start && at <= cut_to {
        return Err(PluginError::BadArgs(Text::key(E_BLOCK_THERE)));
    }
    let code = starts_with_code(&from, start);
    let mut body = moved_body(&source[start..end], code);
    if code && below_a_list(&from, at, Some((start, end))) {
        body = code_in_a_fence(&from, start, &body);
    }
    // Si toglie prima, poi si inserisce sul testo senza il blocco: le righe
    // vuote attorno al punto d'arrivo si contano su ciò che resterà.
    let mut without = String::with_capacity(source.len());
    without.push_str(&source[..cut_from]);
    without.push_str(&source[cut_to..]);
    let landing = if at > cut_from {
        at - (cut_to - cut_from)
    } else {
        at
    };
    let insert = insertion(&without, landing, &body);
    let mut after = String::with_capacity(without.len() + insert.len());
    after.push_str(&without[..landing]);
    after.push_str(&insert);
    after.push_str(&without[landing..]);
    // Una modifica sola, sul tratto che cambia: prefisso e coda restano.
    let lo = cut_from.min(at);
    let hi = cut_to.max(at);
    let tail = source.len() - hi;
    let middle = after[lo..after.len() - tail].to_string();
    let plan = WritePlan::new().edit(
        request.doc.clone(),
        request_of(
            from.revision,
            vec![TextEdit::replace(Span::new(lo, hi), middle)],
        ),
    );
    let where_key = if request.heading.is_some() {
        "under"
    } else {
        "end"
    };
    let done = Text::message(
        format!("{D_BLOCK_MOVE}.here.{where_key}"),
        vec![
            Arg::text(A_TO, request.to.page_name()),
            Arg::text(A_HEADING, heading),
        ],
    );
    Ok(Planned { plan, done })
}

pub(super) fn request_of(revision: Revision, mut edits: Vec<TextEdit>) -> EditRequest {
    edits.sort_by_key(|edit| (edit.span.start, edit.span.end));
    EditRequest::new(revision, edits)
}

/// Le note che linkano `doc`, tutte, pagina per pagina.
pub(super) fn backlinkers(host: &dyn HostApi, doc: &DocId) -> Result<Vec<DocId>, PluginError> {
    const WINDOW: u32 = 200;
    let mut out: Vec<DocId> = Vec::new();
    let mut offset = 0u32;
    loop {
        let page = match host.query_index(IndexQuery::Backlinks {
            target: doc.clone(),
            page: Some(Page {
                offset,
                limit: WINDOW,
            }),
        }) {
            Ok(result) => result.backlinks()?,
            // Senza indice dei backlink i link delle altre note restano com'erano.
            Err(PluginError::Unserved(_)) => return Ok(out),
            Err(error) => return Err(error),
        };
        let got = page.items.len() as u32;
        for found in page.items {
            if !out.contains(&found.source) {
                out.push(found.source);
            }
        }
        offset += got;
        if got == 0 || offset >= page.total {
            return Ok(out);
        }
    }
}

#[cfg(test)]
#[path = "move_block_tests.rs"]
mod tests;
