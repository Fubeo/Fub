//! Le misure del contenuto che la lista non porta: il `content_size` di
//! un'immagine o di un PDF, per `add_card` con `file` e per `resize` con
//! `fit: content`; il numero e le misure delle pagine di un PDF per
//! `spread_pages` (`page_count`, `page_sizes`); il numero delle pagine e la
//! misura della pagina o dell'immagine di un `excerpt` (`page_count`,
//! `content_size`); il numero delle pagine e la misura della pagina di un
//! `on` sulla pagina di un PDF, per `draw` ed `erase_along` (`page_count`,
//! `page_size`). Il nucleo non legge file: lo fa qui, con
//! `read_document_bytes`, e misura con `imagesize` (le immagini) e con
//! [`crate::draw::pdf_page_sizes`] (le pagine di un PDF). Ogni file si legge
//! una volta sola per lista.
//!
//! Un file che non c'è, che non si legge, che supera [`MAX_BYTES`], o che non si
//! misura (un PDF malformato o cifrato) lascia l'operazione com'è: per
//! `add_card` decidono le misure di serie, per `resize` il rifiuto dice di dare
//! `content_size`, per `spread_pages` di dare `page_count`. Un file che non è
//! un'immagine né un PDF non si legge affatto: è la sua estensione a dirlo.
//!
//! Il numero delle pagine letto dal file vince su quello dato: se sono diversi,
//! la nota `page_count_from_file` lo dice. Una misura data invece resta: per
//! la pagina di `on`, se il file ne dice un'altra, la nota `page_size_not_file`
//! lo dice.

use std::collections::HashMap;

use fub_abi::model::DocId;
use fub_abi::traits::HostApi;
use fub_canvas_core::layout::{self, CardKind};
use fub_canvas_core::model::Canvas;
use fub_canvas_core::ops::{
    chosen_pages, CanvasOp, CompileNote, DrawArgs, EraseAlongArgs, ExcerptArgs, InkOn, NoteCode,
    OnPage, SpreadPagesArgs,
};
use fub_canvas_core::parts::{CanvasParts, PartsKind};
use serde_json::Value;

use crate::draw;

/// Il byte più grande di un file che si misura: 32 MiB. Il vault non dice la
/// dimensione prima di leggere, quindi un file più grande si legge e si scarta.
const MAX_BYTES: usize = 32 * 1024 * 1024;

/// Ciò che un file dà: i pixel di un'immagine, o le misure delle pagine di un
/// PDF (almeno una), in punti, dalla prima.
enum Content {
    Image([f64; 2]),
    Pages(Vec<[f64; 2]>),
}

impl Content {
    /// La misura che conta per una scheda: l'immagine, o la prima pagina.
    fn size(&self) -> Option<[f64; 2]> {
        match self {
            Content::Image(size) => Some(*size),
            Content::Pages(pages) => pages.first().copied(),
        }
    }

    fn pages(&self) -> Option<&[[f64; 2]]> {
        match self {
            Content::Pages(pages) => Some(pages),
            Content::Image(_) => None,
        }
    }
}

/// I file letti in questa lista: `None` se il file non si misura.
struct Files<'h> {
    host: &'h dyn HostApi,
    read: HashMap<String, Option<Content>>,
}

impl Files<'_> {
    /// Ciò che dà `file`, letto la prima volta che serve.
    fn content(&mut self, file: &str) -> Option<&Content> {
        let host = self.host;
        self.read
            .entry(file.to_owned())
            .or_insert_with(|| read_content(host, file))
            .as_ref()
    }

    fn size(&mut self, file: &str) -> Option<[f64; 2]> {
        self.content(file)?.size()
    }

    fn pages(&mut self, file: &str) -> Option<&[[f64; 2]]> {
        self.content(file)?.pages()
    }
}

/// Le misure del contenuto per le operazioni di `ops` che le chiedono e non le
/// hanno. Dà le note di ciò che ha corretto (un `page_count` diverso dal file).
pub(super) fn fill_ops(
    host: &dyn HostApi,
    canvas: &Canvas,
    ops: &mut [CanvasOp],
) -> Vec<CompileNote> {
    let mut files = Files {
        host,
        read: HashMap::new(),
    };
    let mut cards = Cards::of(canvas);
    let mut notes = Vec::new();
    for (index, op) in ops.iter_mut().enumerate() {
        let Some(file) = cards.measured(op) else {
            continue;
        };
        match op {
            CanvasOp::AddCard(card) => card.content_size = files.size(&file),
            CanvasOp::Resize(args) => args.content_size = files.size(&file),
            CanvasOp::SpreadPages(args) => {
                if let Some(pages) = files.pages(&file) {
                    notes.extend(fill_spread(index, args, pages));
                }
            }
            CanvasOp::Excerpt(args) => {
                notes.extend(fill_excerpt(index, &mut files, &file, args));
            }
            CanvasOp::Draw(DrawArgs {
                on: Some(InkOn::Page(on)),
                ..
            })
            | CanvasOp::EraseAlong(EraseAlongArgs {
                on: Some(InkOn::Page(on)),
                ..
            }) => {
                if let Some(pages) = files.pages(&file) {
                    notes.extend(fill_page(index, on, pages));
                }
            }
            _ => {}
        }
    }
    notes
}

/// I file che la lista `ops` farebbe leggere su `canvas`, ognuno una volta: gli
/// stessi di [`fill_ops`], per chi deve sapere prima se si possono leggere.
pub(super) fn files_of(canvas: &Canvas, ops: &[CanvasOp]) -> Vec<String> {
    let mut cards = Cards::of(canvas);
    let mut files = Vec::new();
    for file in ops.iter().filter_map(|op| cards.measured(op)) {
        if measurable(&file).is_some() && !files.contains(&file) {
            files.push(file);
        }
    }
    files
}

/// I file delle schede, mentre la lista scorre: quelle del modello e quelle
/// aggiunte prima, che un `resize` trova anche se non sono ancora nel modello.
struct Cards<'c> {
    canvas: &'c Canvas,
    added: HashMap<String, String>,
}

impl<'c> Cards<'c> {
    fn of(canvas: &'c Canvas) -> Self {
        Cards {
            canvas,
            added: HashMap::new(),
        }
    }

    /// Il file che `op` misura, se ne misura uno: è il solo posto che lo
    /// decide. Va chiesto per ogni operazione, nell'ordine della lista.
    fn measured(&mut self, op: &CanvasOp) -> Option<String> {
        match op {
            CanvasOp::AddCard(card) => {
                if let (Some(id), Some(file)) = (&card.id, &card.file) {
                    self.added.insert(id.clone(), file.clone());
                }
                card.file
                    .as_deref()
                    .filter(|_| card.node.is_none() && card.content_size.is_none())
                    .map(path_of)
            }
            CanvasOp::Resize(args) if args.fit.is_some() && args.content_size.is_none() => {
                self.file(&args.id)
            }
            CanvasOp::SpreadPages(args) => self.file(&args.id),
            CanvasOp::Excerpt(args) => self.file(&args.id),
            CanvasOp::Draw(DrawArgs {
                on: Some(InkOn::Page(on)),
                ..
            })
            | CanvasOp::EraseAlong(EraseAlongArgs {
                on: Some(InkOn::Page(on)),
                ..
            }) => self.file(&on.card),
            _ => None,
        }
    }

    /// Il file della scheda `id`: aggiunta prima nella lista, o nel modello.
    fn file(&self, id: &str) -> Option<String> {
        let file = self.added.get(id).cloned().or_else(|| {
            self.canvas
                .nodes
                .iter()
                .find(|node| node.id == id)
                .and_then(|node| node.file.clone())
        })?;
        Some(path_of(&file))
    }
}

/// Il percorso nel riferimento `file` di una scheda: la parte dal primo `#`
/// (`#page=2`) non ne fa parte.
fn path_of(file: &str) -> String {
    file.split('#').next().unwrap_or(file).to_owned()
}

/// Il conto delle pagine del file in `page_count`: se ne era dato un altro,
/// vince il file e la nota lo dice.
fn count_from_file(index: usize, given: &mut Option<i64>, pages: usize) -> Option<CompileNote> {
    let read = i64::try_from(pages).ok()?;
    let note = given
        .filter(|count| *count != read)
        .map(|count| CompileNote {
            index,
            code: NoteCode::PageCountFromFile,
            detail: format!("`page_count` is {count}, but the PDF has {read} pages: the file wins"),
        });
    *given = Some(read);
    note
}

/// `page_count` e `page_sizes` di uno `spread_pages` dalle misure delle pagine
/// del PDF: il conto del file, e le misure delle pagine fino all'ultima scelta
/// (le altre non servono) se non sono date.
fn fill_spread(
    index: usize,
    args: &mut SpreadPagesArgs,
    pages: &[[f64; 2]],
) -> Option<CompileNote> {
    let note = count_from_file(index, &mut args.page_count, pages.len());
    if args.page_sizes.is_none() {
        // Pagine che non vanno: lo dirà la compilazione.
        let last = u64::try_from(pages.len())
            .ok()
            .and_then(|count| chosen_pages(args.pages.as_ref(), count).ok())
            .and_then(|chosen| chosen.pages.last().copied())
            .and_then(|last| usize::try_from(last).ok());
        if let Some(last) = last {
            args.page_sizes = Some(pages.iter().take(last).map(|size| size.to_vec()).collect());
        }
    }
    note
}

/// Il conto delle pagine di un estratto di un PDF, e la misura del contenuto
/// di un estratto nuovo: la pagina (`pages`, la prima; `region`) o l'immagine
/// (`image`). Le sezioni non ne hanno.
fn fill_excerpt(
    index: usize,
    files: &mut Files<'_>,
    file: &str,
    args: &mut ExcerptArgs,
) -> Option<CompileNote> {
    let note = files
        .pages(file)
        .and_then(|pages| count_from_file(index, &mut args.page_count, pages.len()));
    if args.in_place == Some(true) || args.content_size.is_some() {
        return note;
    }
    let part = CanvasParts::from_value(&Value::Object(args.part.clone())).ok();
    args.content_size = match part.map(|part| part.kind) {
        Some(PartsKind::Pages { pages, .. }) => {
            pages.first().and_then(|page| page_size(files, file, *page))
        }
        Some(PartsKind::Region { page, .. }) => page_size(files, file, page),
        Some(PartsKind::Image { .. }) => files.size(file),
        Some(PartsKind::Sections { .. }) | None => None,
    };
    note
}

/// Quanto il `page_size` dato può scostarsi, per lato, dalla misura della
/// pagina nel file senza nota: mezzo punto PDF, quanto sposta l'arrotondamento
/// all'intero (`[595, 842]` per un A4 di `595.276 × 841.89`).
const PAGE_SIZE_TOLERANCE: f64 = 0.5;

/// `page_count` e `page_size` di un `on` sulla pagina di un PDF (`draw`,
/// `erase_along`): il conto del file, e la misura della pagina se non è data.
/// Una misura data resta, ma se il file ne dice un'altra (oltre
/// [`PAGE_SIZE_TOLERANCE`]) la nota `page_size_not_file` lo dice. Una pagina
/// oltre l'ultima resta senza misura: la rifiuta la compilazione, col conto.
fn fill_page(index: usize, on: &mut OnPage, pages: &[[f64; 2]]) -> Vec<CompileNote> {
    let mut notes: Vec<CompileNote> = count_from_file(index, &mut on.page_count, pages.len())
        .into_iter()
        .collect();
    let read = on
        .page
        .checked_sub(1)
        .and_then(|at| usize::try_from(at).ok())
        .and_then(|at| pages.get(at).copied());
    match (on.page_size, read) {
        (None, read) => on.page_size = read,
        (Some(given), Some(read)) => {
            // Un lato che non è un numero (`NaN`) non è vicino: la nota c'è,
            // e il rifiuto lo dà la compilazione.
            let near = given
                .iter()
                .zip(read)
                .all(|(given, read)| (given - read).abs() <= PAGE_SIZE_TOLERANCE);
            if !near {
                notes.push(CompileNote {
                    index,
                    code: NoteCode::PageSizeNotFile,
                    detail: format!(
                        "`page_size` is {} × {}, but page {} of the PDF is {} × {}: the given size is kept",
                        given[0], given[1], on.page, read[0], read[1]
                    ),
                });
            }
        }
        (Some(_), None) => {}
    }
    notes
}

/// La misura della pagina `page` (da 1) di un PDF.
fn page_size(files: &mut Files<'_>, file: &str, page: u64) -> Option<[f64; 2]> {
    let at = usize::try_from(page.checked_sub(1)?).ok()?;
    files.pages(file)?.get(at).copied()
}

/// La specie di un file che si misura: un'immagine o un PDF. Un file di
/// un'altra specie non si legge.
fn measurable(file: &str) -> Option<CardKind> {
    let kind = layout::kind_of_path(file);
    matches!(kind, CardKind::Image | CardKind::Pdf).then_some(kind)
}

/// Ciò che dà `file`: le misure di un'immagine, o delle pagine di un PDF.
fn read_content(host: &dyn HostApi, file: &str) -> Option<Content> {
    let kind = measurable(file)?;
    let bytes = host.read_document_bytes(&DocId::new(file)).ok()?;
    if bytes.len() > MAX_BYTES {
        return None;
    }
    match kind {
        CardKind::Pdf => draw::pdf_page_sizes(&bytes).map(|sizes| {
            Content::Pages(
                sizes
                    .into_iter()
                    .map(|(width, height)| [width, height])
                    .collect(),
            )
        }),
        _ => {
            let size = imagesize::blob_size(&bytes).ok()?;
            // Le dimensioni di un'immagine stanno ben dentro un `f64` esatto.
            #[allow(clippy::cast_precision_loss)]
            let measured = [size.width as f64, size.height as f64];
            Some(Content::Image(measured))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Una scheda aggiunta con la pagina nel riferimento si misura dal suo
    /// file, come fa poi `resize` sulla stessa scheda; il file si legge una
    /// volta sola.
    #[test]
    fn una_scheda_con_la_pagina_si_misura_dal_suo_file() {
        let ops: Vec<CanvasOp> = serde_json::from_value(serde_json::json!([
            { "op": "add_card", "id": "pdf", "file": "Corsi/dispensa.pdf#page=2", "x": 0, "y": 0 },
            { "op": "resize", "id": "pdf", "width": 240, "fit": "content" }
        ]))
        .expect("le operazioni si leggono");
        assert_eq!(files_of(&Canvas::default(), &ops), ["Corsi/dispensa.pdf"]);

        let first = &ops[..1];
        assert_eq!(files_of(&Canvas::default(), first), ["Corsi/dispensa.pdf"]);
    }
}
