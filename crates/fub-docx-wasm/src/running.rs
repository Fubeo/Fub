//! L'intestazione, il piè di pagina e il numero di pagina della pagina del
//! cursore, come li mostra «Layout» del vassoio (T27).
//!
//! Si legge la pagina che il cursore guarda (nel corpo, in una nota o in una
//! casella la sua, in un'intestazione quella su cui si scrive): l'intestazione
//! e il piè che quella pagina mostra davvero, anche se vengono da una sezione
//! prima. Il testo esce solo se è «semplice», un paragrafo senza oggetti né formato
//! suo: è quello che il campo del vassoio può riscrivere (`insert.header`
//! con `text`) senza perdere niente. Il resto si modifica sulla pagina.

use serde_json::{json, Value};
use wordcraft_doc::{Align, Block, InlineObject, Paragraph, StoryRef};
use wordcraft_engine::Session;
use wordcraft_layout::DocLayout;

/// `{"header", "footer", "number", "sections"}`: `header` e `footer` sono
/// `null` se la pagina non ne mostra, altrimenti `{"text"}` (`null` se non
/// è semplice); `number` è dove sta il numero di pagina nel piè
/// (`"none"`, `"center"`, `"right"`, `"of"` per «Pagina 1 di 2», `"other"`
/// per uno che il vassoio non sa dire); `sections` quante sezioni ha il
/// documento.
pub(crate) fn state(s: &Session, layout: &DocLayout) -> Value {
    let page = if s.sel.focus.story == StoryRef::Body {
        layout.page_of(&s.sel.focus)
    } else {
        // Una nota o una casella stanno su una pagina loro; un'intestazione è la
        // stessa su molte, e vale quella che il riquadro ha detto.
        let caret = layout.caret_on(&s.sel.focus, s.page_hint);
        Some(caret.map_or(s.page_hint, |c| c.page))
    };
    let shown = page.and_then(|pg| layout.pages.get(pg));
    let header = shown.and_then(|pg| pg.header_story);
    let footer = shown.and_then(|pg| pg.footer_story);
    json!({
        "header": header.map(|id| band(s, id, "Header")),
        "footer": footer.map(|id| band(s, id, "Footer")),
        "number": footer.map_or("none", |id| number(s, id)),
        "sections": s.doc.sections().len(),
    })
}

fn band(s: &Session, id: u32, style: &str) -> Value {
    let text = s
        .doc
        .story(StoryRef::Part(id))
        .and_then(|blocks| match blocks.as_slice() {
            [block] => match &**block {
                Block::Para(p) if simple(p, style) => Some(p.text.clone()),
                _ => None,
            },
            _ => None,
        });
    json!({ "text": text })
}

/// Un paragrafo che `insert.header`/`insert.footer` con `text` rifarebbe
/// uguale: nello stile della fascia (o senza), senza oggetti, senza formato
/// diretto sul testo né sul paragrafo. Il formato del segno di paragrafo non
/// conta: non si vede.
fn simple(p: &Paragraph, style: &str) -> bool {
    let mut bare = Paragraph::new().styled(style).props;
    let same_props = p.props == bare || {
        bare.style = None;
        p.props == bare
    };
    same_props && p.objects.is_empty() && p.runs.iter().all(|run| run.props.is_empty())
}

/// Dove sta il numero di pagina nel piè: il primo paragrafo con un campo
/// PAGE (semplice o in tre pezzi, come li scrive Word), anche dentro una
/// tabella; «di» se ha anche NUMPAGES.
fn number(s: &Session, id: u32) -> &'static str {
    let Some(blocks) = s.doc.story(StoryRef::Part(id)) else {
        return "none";
    };
    let mut stack: Vec<&Block> = blocks.iter().map(|b| &**b).collect();
    stack.reverse();
    while let Some(block) = stack.pop() {
        match block {
            Block::Para(p) => {
                let has = |name: &str| {
                    p.objects.iter().any(|o| {
                        matches!(o, InlineObject::Field { instr, .. } | InlineObject::FieldStart { instr, .. }
                            if instr.split_whitespace().next().is_some_and(|w| w.eq_ignore_ascii_case(name)))
                    })
                };
                if !has("PAGE") {
                    continue;
                }
                return match (has("NUMPAGES"), p.props.align) {
                    (true, _) => "of",
                    (false, Some(Align::Center)) => "center",
                    (false, Some(Align::Right)) => "right",
                    _ => "other",
                };
            }
            Block::Table(t) => {
                let cells = t
                    .rows
                    .iter()
                    .flat_map(|r| r.cells.iter())
                    .flat_map(|c| c.blocks.iter());
                let mut inner: Vec<&Block> = cells.map(|b| &**b).collect();
                inner.reverse();
                stack.extend(inner);
            }
        }
    }
    "none"
}
