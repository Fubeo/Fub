//! Le note a piè di pagina e di chiusura **stampate in fondo** alla copia.
//!
//! Gli esportatori HTML, testo semplice e LaTeX di WordCraft lasciano cadere
//! il rimando e, con lui, le parole della nota. Prima di scrivere una di quelle
//! copie si prepara quindi un documento senza note: al posto di ogni rimando
//! c'è il suo numero, e il testo delle note sta dopo l'ultimo blocco, ciascuna
//! con lo stesso numero davanti. Il documento di partenza non si tocca.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use wordcraft_doc::para::{NoteKind, OBJ};
use wordcraft_doc::props::VertAlign;
use wordcraft_doc::section::NoteRestart;
use wordcraft_doc::{Block, Blocks, CharProps, Document, InlineObject, Paragraph, PartKind};

/// Come si scrive il numero di una nota.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Mark {
    /// In apice, dove il formato ha l'apice.
    Raised,
    /// Tra parentesi quadre: in un testo senza apici `parola1` si leggerebbe
    /// come parte della parola.
    Bracketed,
}

/// Il documento da scrivere, e quante note porta in fondo come testo.
pub(super) struct Printed {
    pub document: Document,
    pub footnotes: usize,
    pub endnotes: usize,
}

/// Una nota da stampare: il suo numero (o il segno scelto a mano).
struct Note {
    kind: NoteKind,
    mark: String,
}

/// `document` con le note in fondo, o `None` se non ne ha da stampare.
pub(super) fn print(document: &Document, how: Mark) -> Option<Printed> {
    let (order, notes) = numbered(document);
    if order.is_empty() {
        return None;
    }
    let mut out = document.clone();
    replace_marks(&mut out.body, &notes, how);
    for part in out.parts.values_mut() {
        if part.kind == PartKind::TextBox {
            replace_marks(&mut part.blocks, &notes, how);
        }
    }
    let mut printed = [0usize; 2];
    // Prima quelle a piè di pagina, poi quelle di chiusura, come in Word.
    for kind in [NoteKind::Footnote, NoteKind::Endnote] {
        for id in &order {
            let Some(note) = notes.get(id).filter(|note| note.kind == kind) else {
                continue;
            };
            let Some(part) = out.parts.remove(id) else {
                continue;
            };
            if printed == [0, 0] {
                // Una riga vuota stacca le note dal testo.
                out.body.push(Arc::new(Block::Para(Paragraph::new())));
            }
            printed[usize::from(kind == NoteKind::Endnote)] += 1;
            let mut blocks = part.blocks;
            own_mark(&mut blocks, *id, note, how);
            replace_marks(&mut blocks, &notes, how);
            out.body.append(&mut blocks);
        }
    }
    Some(Printed {
        document: out,
        footnotes: printed[0],
        endnotes: printed[1],
    })
}

/// Le note richiamate nel testo, nell'ordine in cui si leggono, con il numero
/// che dà loro la sezione in cui stanno. La numerazione che riparte a ogni
/// pagina prosegue: una copia senza pagine avrebbe più note con lo stesso
/// numero. Un rimando nascosto o cancellato da una revisione non si stampa, e
/// nemmeno la nota di una casella di testo che la pagina non mostra. Il numero
/// lo prende chi lo prende sulla pagina: il testo nascosto sì, una casella
/// nascosta dal suo riquadro no.
fn numbered(document: &Document) -> (Vec<u32>, BTreeMap<u32, Note>) {
    let sections = document.sections();
    let mut order = Vec::new();
    let mut notes = BTreeMap::new();
    let mut last: [Option<(u32, usize)>; 2] = [None, None];
    let mut section = 0;
    // Le note delle caselle ancorate nel testo nascosto.
    let mut unseen = BTreeSet::new();
    document.objects_in_reading_order_by_block(&mut |block, paragraph, index| {
        let Some((offset, object)) = paragraph.objects_with_offsets().nth(index) else {
            return true;
        };
        let props = paragraph.props_of_char(offset);
        if props.del.is_some() || object.frame().is_some_and(|(_, _, float)| float.hidden) {
            return false;
        }
        let InlineObject::NoteRef { kind, id, custom } = object else {
            if props.hidden == Some(true) {
                let boxes = object.text_boxes();
                unseen.extend(boxes.iter().flat_map(|id| document.notes_in_text_box(*id)));
            }
            return true;
        };
        if notes.contains_key(id) || !document.parts.contains_key(id) {
            return true;
        }
        while section + 1 < sections.len() && block > sections[section].0 {
            section += 1;
        }
        let endnote = *kind == NoteKind::Endnote;
        let options = document.note_options(sections[section].1, endnote);
        let slot = &mut last[usize::from(endnote)];
        let number = match *slot {
            Some((_, before))
                if options.num_restart == NoteRestart::EachSect && before != section =>
            {
                options.num_start
            }
            Some((number, _)) => number.saturating_add(1),
            None => options.num_start,
        };
        *slot = Some((number, section));
        if props.hidden == Some(true) || unseen.contains(id) {
            return true;
        }
        let mark = if custom.is_empty() {
            options.num_fmt.format(number)
        } else {
            custom.clone()
        };
        order.push(*id);
        notes.insert(*id, Note { kind: *kind, mark });
        true
    });
    (order, notes)
}

fn mark_text(note: &Note, how: Mark) -> String {
    match how {
        Mark::Raised => note.mark.clone(),
        Mark::Bracketed => format!("[{}]", note.mark),
    }
}

fn mark_props(props: &CharProps, how: Mark) -> CharProps {
    CharProps {
        vert_align: Some(match how {
            Mark::Raised => VertAlign::Superscript,
            Mark::Bracketed => VertAlign::Baseline,
        }),
        ..props.clone()
    }
}

/// Mette al posto dei rimandi il loro numero. I blocchi senza rimandi restano
/// quelli condivisi con il documento.
fn replace_marks(blocks: &mut Blocks, notes: &BTreeMap<u32, Note>, how: Mark) {
    for block in blocks.iter_mut().filter(|block| has_marks(block)) {
        match Arc::make_mut(block) {
            Block::Para(paragraph) => replace_in(paragraph, notes, how),
            Block::Table(table) => {
                for cell in table.rows.iter_mut().flat_map(|row| &mut row.cells) {
                    replace_marks(&mut cell.blocks, notes, how);
                }
            }
        }
    }
}

fn has_marks(block: &Block) -> bool {
    match block {
        Block::Para(paragraph) => paragraph
            .objects
            .iter()
            .any(|object| matches!(object, InlineObject::NoteRef { .. })),
        Block::Table(table) => table
            .rows
            .iter()
            .flat_map(|row| &row.cells)
            .any(|cell| cell.blocks.iter().any(|block| has_marks(block))),
    }
}

fn replace_in(paragraph: &mut Paragraph, notes: &BTreeMap<u32, Note>, how: Mark) {
    let found: Vec<(usize, u32)> = paragraph
        .objects_with_offsets()
        .filter_map(|(offset, object)| match object {
            InlineObject::NoteRef { id, .. } => Some((offset, *id)),
            _ => None,
        })
        .collect();
    // Dal fondo: gli offset di quelli prima restano buoni.
    for (offset, id) in found.into_iter().rev() {
        let props = paragraph.props_of_char(offset).clone();
        // Un rimando nascosto o cancellato alla stessa nota resta com'è: gli
        // esportatori non lo scrivono.
        if props.del.is_some() || props.hidden == Some(true) {
            continue;
        }
        if let Some(note) = notes.get(&id) {
            put_mark(paragraph, offset, note, how, &props);
        }
    }
}

/// Sostituisce il rimando a `offset` con il suo numero.
fn put_mark(paragraph: &mut Paragraph, offset: usize, note: &Note, how: Mark, props: &CharProps) {
    if paragraph.delete(offset, offset + OBJ.len_utf8()).is_ok() {
        // L'offset è quello del rimando appena tolto: è un confine di carattere.
        let _ = paragraph.insert_text(offset, &mark_text(note, how), &mark_props(props, how));
    }
}

/// Il numero davanti al testo della nota: al posto del segno che la nota porta
/// in sé, o in testa se non ne porta.
fn own_mark(blocks: &mut Blocks, id: u32, note: &Note, how: Mark) {
    if !matches!(blocks.first().map(|block| &**block), Some(Block::Para(_))) {
        blocks.insert(0, Arc::new(Block::Para(Paragraph::new())));
    }
    let Some(Block::Para(first)) = blocks.first_mut().map(Arc::make_mut) else {
        return;
    };
    let own = first.objects_with_offsets().find_map(|(offset, object)| {
        matches!(object, InlineObject::NoteRef { id: of, .. } if *of == id).then_some(offset)
    });
    let at = own.unwrap_or(0);
    let props = if own.is_some() {
        first.props_of_char(at).clone()
    } else {
        CharProps::default()
    };
    let rest = at + own.map_or(0, |_| OBJ.len_utf8());
    let spaced = first
        .text
        .get(rest..)
        .is_some_and(|text| text.is_empty() || text.starts_with(char::is_whitespace));
    if !spaced {
        let _ = first.insert_text(rest, " ", &CharProps::default());
    }
    if own.is_some() {
        put_mark(first, at, note, how, &props);
    } else {
        let _ = first.insert_text(0, &mark_text(note, how), &mark_props(&props, how));
    }
}
