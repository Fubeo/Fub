//! Lo stato dei comandi in un punto del documento: ciò che il vassoio
//! del documento (T27) mostra premuto, spento o col suo valore, letto in
//! una chiamata sola dopo ogni comando o cambio di selezione.
//!
//! Il formato dei caratteri è quello di `format.state` del motore; il
//! paragrafo, la cronologia, «Registra», la cella, la carta e le revisioni si leggono qui dalla
//! sessione; le voci spente sono gli id che il motore non lascerebbe
//! partire adesso ([`Session::why_disabled`]). Il perché del motore (in
//! inglese, non stabile) non esce: il vassoio dice il suo, voce per voce.

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::props::LineSpacing;
use wordcraft_doc::section::NumFormat;
use wordcraft_doc::{Align, Pos};
use wordcraft_engine::cmd::table;
use wordcraft_engine::{Selection, Session};
use wordcraft_layout::DocLayout;

use crate::commands;

/// Quanti id si possono chiedere in una volta.
pub const MAX_STATE_IDS: usize = 256;

/// Il paragrafo del cursore: allineamento, elenco, rientro e interlinea.
fn paragraph(s: &Session) -> Value {
    let Some(p) = s.doc.para_at(&s.sel.focus) else {
        return Value::Null;
    };
    let r = s.doc.styles.resolve_para(&p.props);
    let align = match r.align {
        Align::Left => "left",
        Align::Center => "center",
        Align::Right => "right",
        Align::Justify | Align::Distribute => "justify",
    };
    // Un elenco puntato o numerato; `num` 0 toglie quello dello stile.
    let list = r.numbering.as_ref().filter(|n| n.num != 0).map(|n| {
        let bullet = s
            .doc
            .numbering
            .level(n.num, n.level)
            .is_some_and(|l| l.format == NumFormat::Bullet);
        if bullet {
            "bullet"
        } else {
            "number"
        }
    });
    let spacing = match r.line_spacing {
        LineSpacing::Multiple(v) => json!(v),
        LineSpacing::AtLeast(_) | LineSpacing::Exactly(_) => Value::Null,
    };
    json!({
        "align": align,
        "list": list,
        "level": r.numbering.as_ref().map_or(0, |n| n.level),
        "indent": r.indent_left,
        "lineSpacing": spacing,
    })
}

/// La carta della sezione del cursore: il nome del formato (o `null` se non
/// è uno dei soliti), il verso e il gruppo di margini che le corrisponde;
/// poi l'intestazione, il piè e il numero di pagina ([`crate::running`]).
fn page(s: &Session, layout: &DocLayout) -> Value {
    let sect = wordcraft_engine::cmd::page::sect(s);
    let mut page = json!({
        "paper": wordcraft_geom::paper_name(sect.page_w, sect.page_h),
        "landscape": sect.landscape,
        "margins": wordcraft_engine::cmd::page::margins_preset_at(s),
    });
    if let (Value::Object(page), Value::Object(running)) =
        (&mut page, crate::running::state(s, layout))
    {
        page.extend(running);
    }
    page
}

/// Dove comincia e dove finisce ogni revisione del corpo, come le elenca
/// `review.changes`. Si chiama la funzione del comando e non
/// [`Session::run`], che consumerebbe le promesse lasciate dal comando
/// prima (il testo che sostituisce una scelta, il passo unito). Un
/// documento senza revisioni non si percorre.
pub(crate) fn changes(s: &mut Session) -> Vec<(Pos, Pos)> {
    if s.doc.revisions.is_empty() {
        return Vec::new();
    }
    let Some(run) = s.registry.get("review.changes").map(|spec| spec.run) else {
        return Vec::new();
    };
    let Ok(Value::Array(list)) = run(s, &Value::Null) else {
        return Vec::new();
    };
    let end = |change: &Value, key: &str| Pos::deserialize(&change[key]).ok();
    list.iter()
        .filter_map(|c| Some((end(c, "start")?, end(c, "end")?)))
        .collect()
}

/// Se il documento ha almeno un tratto d'inchiostro, anche nascosto: la
/// sezione Disegna del vassoio lo chiede per «Nascondi inchiostro» e
/// «Riproduci». Si conta sull'impaginazione, che c'è già.
pub(crate) fn any_ink(s: &mut Session) -> bool {
    let layout = s.layout();
    (0..layout.pages.len())
        .any(|page| !wordcraft_engine::cmd::draw::ink_on(s, &layout, page).is_empty())
}

/// La selezione sta su una revisione: il cursore dentro o su un suo bordo,
/// una scelta che ne copre almeno un pezzo.
fn on_change(sel: &Selection, changes: &[(Pos, Pos)]) -> bool {
    let (a, b) = sel.ordered();
    changes.iter().any(|(start, end)| {
        if a == b || start == end {
            *start <= b && a <= *end
        } else {
            *start < b && a < *end
        }
    })
}

/// Il testo scelto più lungo che lo stato dice: oltre, in un campo non serve.
const MAX_SELECTED_CHARS: usize = 59;

/// Il testo scelto più lungo che si legge intero, in byte: oltre, la risposta
/// dice che non c'è, mai un pezzo che sembri il tutto.
pub const MAX_SELECTION_BYTES: usize = 1 << 20;

/// Il testo scelto per intero, per i comandi della shell e il conto delle
/// parole scelte; `None` senza una scelta o oltre [`MAX_SELECTION_BYTES`].
/// Non passa da `edit.copy`, che cambierebbe gli appunti del motore.
pub(crate) fn selection_text(s: &Session) -> Option<String> {
    let text = s.selected_text();
    (!text.is_empty() && text.len() <= MAX_SELECTION_BYTES).then_some(text)
}

/// Le parole del documento, o con `sel` quelle scelte lì (di un rettangolo di
/// celle, solo le sue). Legge e basta: non passa da `review.wordCount`, che
/// come ogni comando scorda le celle scelte e la formattazione in attesa
/// quando la selezione non è quella di prima.
pub(crate) fn words(s: &mut Session, sel: Option<Selection>) -> usize {
    let Some(sel) = sel else {
        return s
            .counted_stories()
            .into_iter()
            .map(|story| s.doc.story_word_count(story))
            .sum();
    };
    let kept = std::mem::replace(&mut s.sel, sel);
    let text = s.selected_text();
    s.sel = kept;
    wordcraft_doc::count_words(&text)
}

/// Il testo scelto, quando è un pezzo corto di un paragrafo solo e senza
/// oggetti: la parola che «Trova» mette nel suo campo. Letto qui e non con
/// `edit.copy`, che cambierebbe gli appunti del motore.
fn selected(s: &Session) -> Option<String> {
    let (a, b) = s.sel.ordered();
    if a.story != b.story || a.path != b.path || a.off == b.off {
        return None;
    }
    if b.off - a.off > MAX_SELECTED_CHARS * 4 {
        return None;
    }
    let text = s.doc.copy_range(&a, &b).clipboard_text();
    let plain = !text.is_empty()
        && text.chars().count() <= MAX_SELECTED_CHARS
        && !text.contains(|c: char| c == '\u{fffc}' || (c.is_control() && c != '\t'));
    plain.then_some(text)
}

/// Nella selezione non c'è testo da formattare: niente, soli spazi, soli
/// oggetti. Si ferma alla prima lettera.
fn blank(s: &Session) -> bool {
    let (a, b) = s.sel.ordered();
    if a == b {
        return true;
    }
    !s.doc.paths_between(&a, &b).iter().any(|path| {
        s.doc.para(a.story, path).is_some_and(|p| {
            let from = if *path == a.path { a.off } else { 0 };
            let to = if *path == b.path { b.off } else { p.len() };
            p.text
                .get(from..to)
                .is_some_and(|t| t.contains(|c: char| c != '\u{fffc}' && !c.is_whitespace()))
        })
    })
}

/// Il link sotto il cursore, bordi compresi: l'indirizzo e tutto il suo
/// tratto nel paragrafo, che un link riformattato divide in più pezzi. Fra
/// due link attaccati vince quello che comincia al cursore, dove va anche il
/// clic. È il tratto da scegliere per cambiare l'indirizzo: `insert.link`
/// col cursore da solo scriverebbe testo nuovo.
fn link(s: &Session) -> Value {
    let at = &s.sel.focus;
    let Some(p) = s.doc.para_at(at) else {
        return Value::Null;
    };
    let mut found: Option<(usize, usize, &str)> = None;
    for (range, props) in p.run_ranges() {
        if range.is_empty() {
            continue;
        }
        let Some(url) = props.link.as_deref().filter(|url| !url.is_empty()) else {
            continue;
        };
        match &mut found {
            Some((_, end, same)) if *end == range.start && *same == url => *end = range.end,
            _ if range.start > at.off => break,
            _ => found = Some((range.start, range.end, url)),
        }
    }
    let Some((start, end, url)) = found.filter(|(_, end, _)| at.off <= *end) else {
        return Value::Null;
    };
    let pos = |off: usize| Pos { off, ..at.clone() };
    json!({"url": url, "start": pos(start), "end": pos(end)})
}

/// Annulla e Ripeti non hanno una regola `enabled` nel motore: si spengono
/// qui quando la cronologia non ha un passo da fare.
fn history_off(s: &Session, id: &str) -> bool {
    match id {
        "edit.undo" => !s.can_undo(),
        "edit.redo" => !s.can_redo(),
        _ => false,
    }
}

/// Che cosa si può fare adesso con le celle scelte: `{"merge", "split", "up",
/// "down", "left", "right", "halve"}`, `null` fuori da una tabella. Lo dicono
/// le stesse funzioni che decidono il comando: tutto spento con una scelta che
/// esce dalla tabella; unire vuole almeno due celle (una già unita conta una
/// volta sola) che facciano un rettangolo; `split` vuole che almeno una
/// divisione stia nella tabella, che ha al più 63 colonne; `halve` (dividere
/// in due righe) vuole una cella sola, che se è unita in verticale copra un
/// numero pari di righe; una riga o una colonna non si sposta oltre il bordo
/// né attraverso celle unite.
fn cells(s: &Session) -> Value {
    if s.sel.focus.path.cell().is_none() {
        return Value::Null;
    }
    let [up, down, left, right] = table::can_move(s);
    json!({
        "merge": table::can_merge(s),
        "split": table::can_split(s),
        "up": up,
        "down": down,
        "left": left,
        "right": right,
        "halve": table::can_halve(s),
    })
}

/// Lo stato per il vassoio: `{"format", "para", "undo", "redo", "track",
/// "table", "cells", "page", "changes", "change", "selection", "selected",
/// "blank", "link", "disabled"}`. `link` è quello sotto il cursore ([`link`]) o `null`. `ids` sono le voci da provare: un id fuori dall'elenco del ponte risulta spento.
/// `changes` sono le revisioni del corpo ([`changes`]), che il documento
/// aperto tiene da parte finché non cambia.
pub(crate) fn of(s: &Session, layout: &DocLayout, ids: &[String], changes: &[(Pos, Pos)]) -> Value {
    let disabled: Vec<&str> = ids
        .iter()
        .filter(|id| !commands::allowed(id) || s.why_disabled(id).is_some() || history_off(s, id))
        .map(String::as_str)
        .collect();
    json!({
        "format": wordcraft_engine::cmd::format::state(s),
        "para": paragraph(s),
        "undo": s.can_undo(),
        "redo": s.can_redo(),
        "track": s.doc.settings.track_changes,
        "table": s.sel.focus.path.cell().is_some(),
        "cells": cells(s),
        "page": page(s, layout),
        "changes": changes.len(),
        "change": on_change(&s.sel, changes),
        "selection": s.sel.anchor != s.sel.focus,
        "selected": selected(s),
        "blank": blank(s),
        "link": link(s),
        "disabled": disabled,
    })
}
