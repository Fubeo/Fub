//! Il testo del documento per il correttore di Fub (T31) e i rettangoli
//! delle parole da sottolineare.
//!
//! Il correttore del motore resta spento ([`crate::api::Docs::open`]): le
//! parole le controlla quello di Fub, nella finestra, con le impostazioni,
//! le lingue e il dizionario personale delle note. Il ponte dà soltanto, per
//! una pagina, i paragrafi del corpo che ci stanno (il testo, la lingua, le
//! parti da non controllare) e poi, per i pezzi che il correttore segna, i
//! rettangoli in punti dove la finestra disegna l'ondina.
//!
//! Gli offset sono byte UTF-8 nel testo del paragrafo, gli stessi di
//! [`Pos::off`]: la finestra li converte da e verso le sue unità UTF-16.

use std::collections::BTreeSet;

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::{Document, Path, Pos, StoryRef};
use wordcraft_engine::cmd::table_mouse;
use wordcraft_engine::layout::DocLayout;
use wordcraft_layout::para::{is_list_item, proof_text};
use wordcraft_layout::Placed;

/// Quanti paragrafi di una pagina arrivano al più: una pagina piena di
/// righe brevi ne ha qualche centinaio.
pub const MAX_PROOF_PARAS: usize = 512;
/// Un paragrafo più lungo non si controlla, come nel motore.
pub const MAX_PROOF_BYTES: usize = 100_000;
/// Quanti pezzi si possono chiedere in una volta.
pub const MAX_PROOF_RANGES: usize = 1024;

/// Un pezzo da sottolineare: `start..end` nel paragrafo `path` del corpo.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProofRange {
    pub path: Path,
    pub start: usize,
    pub end: usize,
}

/// La domanda dei rettangoli: la pagina dove si disegna e i pezzi.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RangesRequest {
    pub page: usize,
    pub ranges: Vec<ProofRange>,
}

/// I percorsi dei paragrafi del corpo che hanno righe sulla pagina, in
/// ordine di disegno e senza doppioni.
fn body_paths(items: &[Placed], seen: &mut BTreeSet<Path>, out: &mut Vec<Path>) {
    for item in items {
        match item {
            Placed::Lines {
                story: StoryRef::Body,
                path,
                ..
            } if seen.insert(path.clone()) => out.push(path.clone()),
            Placed::Clip { items, .. } => body_paths(items, seen, out),
            _ => {}
        }
    }
}

/// I paragrafi del corpo sulla pagina `page`, per il correttore:
/// `{"paras": [{"path", "text", "lang", "list", "skip"}]}`.
///
/// - `text`: il testo come lo legge il controllo del motore
///   ([`proof_text`]): oggetti e testo cancellato con le revisioni diventano
///   U+0001, che non è né parola né spazio, e gli offset restano quelli del
///   paragrafo;
/// - `lang`: la lingua (`w:lang`, risolta con gli stili) del primo pezzo da
///   controllare che ha lettere, o nulla;
/// - `list`: il paragrafo è una voce d'elenco (la prima parola non chiede la
///   maiuscola);
/// - `skip`: i pezzi da non controllare, `[[inizio, fine], …]` in byte:
///   «Non controllare l'ortografia», testo nascosto, collegamenti.
///
/// Un paragrafo vuoto o più lungo di [`MAX_PROOF_BYTES`] non c'è.
pub fn page_paragraphs(doc: &Document, layout: &DocLayout, page: usize) -> Option<Value> {
    let pg = layout.pages.get(page)?;
    let mut paths = Vec::new();
    body_paths(&pg.items, &mut BTreeSet::new(), &mut paths);
    let mut paras = Vec::new();
    for path in paths {
        if paras.len() == MAX_PROOF_PARAS {
            break;
        }
        let Some(p) = doc.para(StoryRef::Body, &path) else {
            continue;
        };
        if p.text.trim().is_empty() || p.text.len() > MAX_PROOF_BYTES {
            continue;
        }
        let style = p.props.style.as_deref();
        let mut lang: Option<String> = None;
        let mut skip: Vec<[usize; 2]> = Vec::new();
        for (range, props) in p.run_ranges() {
            let rc = doc.styles.resolve_char_in(style, None, props);
            if rc.no_proof || rc.hidden || rc.link.is_some() {
                match skip.last_mut() {
                    Some(last) if last[1] >= range.start => last[1] = last[1].max(range.end),
                    _ => skip.push([range.start, range.end]),
                }
            } else if lang.is_none()
                && p.text
                    .get(range.clone())
                    .is_some_and(|t| t.chars().any(char::is_alphabetic))
            {
                lang = Some(rc.lang.clone().unwrap_or_default());
            }
        }
        paras.push(json!({
            "path": path,
            "text": proof_text(p),
            "lang": lang.filter(|l| !l.is_empty()),
            "list": is_list_item(doc, p),
            "skip": skip,
        }));
    }
    Some(json!({ "paras": paras }))
}

/// Da dove a dove arrivano le lettere in un rettangolo della selezione, che è
/// alto quanto la riga con la sua interlinea: l'ondina sta sotto le lettere,
/// non in fondo allo spazio. La misura è quella del cursore su quella riga; il
/// testo girato, dove il cursore è coricato, tiene il rettangolo intero.
fn text_extent(layout: &DocLayout, page: usize, [x, y, w, h]: [f32; 4]) -> (f32, f32) {
    layout
        .hit(page, x + w / 2.0, y + h / 2.0, StoryRef::Body)
        .and_then(|pos| layout.caret_on(&pos, page))
        .filter(|c| c.page == page && c.height > c.width && c.top >= y - 0.5 && c.top < y + h)
        .map_or((y, h), |c| (c.top, c.height))
}

/// I rettangoli dei pezzi sulla pagina della domanda, in punti, uno
/// elenco per pezzo: `{"rects": [[[x, y, w, h], …], …]}`. Un pezzo che non
/// è più nel documento (un paragrafo cambiato nel frattempo, un offset fuori
/// dal testo o in mezzo a una lettera) ha l'elenco vuoto.
pub fn range_rects(doc: &Document, layout: &DocLayout, req: &RangesRequest) -> Value {
    let rects: Vec<Value> = req
        .ranges
        .iter()
        .map(|r| {
            let fits = r.start < r.end
                && doc.para(StoryRef::Body, &r.path).is_some_and(|p| {
                    r.end <= p.text.len()
                        && p.text.is_char_boundary(r.start)
                        && p.text.is_char_boundary(r.end)
                });
            if !fits {
                return json!([]);
            }
            let at = |off| Pos {
                story: StoryRef::Body,
                path: r.path.clone(),
                off,
            };
            let on_page: Vec<Value> =
                table_mouse::selection_rects(layout, doc, &at(r.start), &at(r.end), req.page)
                    .into_iter()
                    .filter(|(page, _)| *page == req.page)
                    .map(|(_, rect)| {
                        let (y, h) =
                            text_extent(layout, req.page, [rect.x, rect.y, rect.w, rect.h]);
                        json!([rect.x, y, rect.w, h])
                    })
                    .collect();
            Value::Array(on_page)
        })
        .collect();
    json!({ "rects": rects })
}
