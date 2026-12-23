//! Gli elenchi e gli stili dei due pacchetti, dove dicono la stessa cosa con
//! numeri e definizioni diversi.
//!
//! Il pacchetto dell'editor dà a un elenco nuovo un numero suo; il file
//! scritto e riaperto ne dà un altro. Prima di ogni confronto gli elenchi del
//! pacchetto prendono i numeri di quello di partenza ([`rinumera`]), e poi si
//! confrontano per ciò che mostrano, ai livelli in uso.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use wordcraft_doc::numbering::Level;
use wordcraft_doc::props::NumRef;
use wordcraft_doc::resolve::ResolvedPara;
use wordcraft_doc::styles::StyleKind;
use wordcraft_doc::{Block as WcBlock, CharProps, Document, Paragraph, StyleSheet};

use super::super::numeri;
use super::super::styles::Styles;
use super::super::xml::Kind;
use super::super::Doc;
use super::caratteri::{complesso, Scrittura, Tratto};
use crate::projection::{same_size, Line};
use crate::{diff, fidelity};

/// L'elenco e il livello in cui un paragrafo ha il suo numero.
pub(super) fn numero(styles: &StyleSheet, para: &Paragraph) -> Option<(u32, u8)> {
    (styles.resolve_para(&para.props).numbering)
        .filter(|n| n.num != 0)
        .map(|n| (n.num, n.level))
}

fn paragrafi(document: &Document) -> Vec<&Paragraph> {
    let mut out = Vec::new();
    for blocco in &document.body {
        fidelity::each_paragraph(blocco, &mut |para| out.push(para));
    }
    out
}

/// Ogni paragrafo con un numero, e il suo posto nell'ordine di [`paragrafi`].
fn ogni_paragrafo(
    blocchi: &mut [Arc<WcBlock>],
    visti: &mut usize,
    fai: &mut dyn FnMut(usize, &mut Paragraph),
) {
    for blocco in blocchi {
        let (mut tocca, mut quanti) = (false, 0);
        fidelity::each_paragraph(blocco, &mut |para| {
            tocca |= para.props.numbering.is_some();
            quanti += 1;
        });
        if !tocca {
            *visti += quanti;
            continue;
        }
        match Arc::make_mut(blocco) {
            WcBlock::Para(para) => {
                fai(*visti, para);
                *visti += 1;
            }
            WcBlock::Table(table) => {
                for cella in table.rows.iter_mut().flat_map(|riga| &mut riga.cells) {
                    ogni_paragrafo(&mut cella.blocks, visti, fai);
                }
            }
        }
    }
}

/// I paragrafi rimasti: quelli con lo stesso testo, e fra due di loro quelli
/// che sono cambiati uno per uno.
fn coppie(a: &[String], b: &[String]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let (mut i0, mut j0) = (0, 0);
    let uguali = diff::common_shared(a, b);
    for (i, j) in uguali.into_iter().chain([(a.len(), b.len())]) {
        if i - i0 == j - j0 {
            out.extend((i0..i).zip(j0..j));
        }
        if i < a.len() {
            out.push((i, j));
        }
        (i0, j0) = (i + 1, j + 1);
    }
    out
}

/// Dà agli elenchi di `voluto` i numeri che hanno in `base`: quelli degli
/// stili, poi quelli dei paragrafi con lo stesso testo. Un elenco che `base`
/// non ha tiene il suo, se è libero.
pub(super) fn rinumera(base: &Document, voluto: &mut Document) {
    let mut voti: HashMap<(u32, u32), usize> = HashMap::new();
    for stile in &voluto.styles.styles {
        let nostro = base.styles.get(&stile.id);
        if let (Some(w), Some(b)) = (
            stile.para.numbering,
            nostro.and_then(|stile| stile.para.numbering),
        ) {
            *voti.entry((w.num, b.num)).or_default() += 1_000_000;
        }
    }
    let (a, b) = (paragrafi(base), paragrafi(voluto));
    let testi = |lato: &[&Paragraph]| lato.iter().map(|p| p.text.clone()).collect::<Vec<_>>();
    let rimasti = coppie(&testi(&a), &testi(&b));
    // Un paragrafo che ha cambiato specie di elenco non dice che l'elenco è lo
    // stesso.
    let mut stessi: HashMap<(NumRef, NumRef), bool> = HashMap::new();
    let mut simili = |nostro: NumRef, suo: NumRef| {
        *stessi.entry((nostro, suo)).or_insert_with(|| {
            let (x, y) = (livelli(base, nostro.num), livelli(voluto, suo.num));
            let (x, y) = (
                x.get(usize::from(nostro.level)),
                y.get(usize::from(suo.level)),
            );
            nostro.level != suo.level || x.zip(y).is_some_and(|(x, y)| stesso_aspetto(x, y))
        })
    };
    for &(i, j) in &rimasti {
        if let (Some(nostro), Some(suo)) = (a[i].props.numbering, b[j].props.numbering) {
            if nostro.num != 0 && suo.num != 0 && simili(nostro, suo) {
                *voti.entry((suo.num, nostro.num)).or_default() += 1;
            }
        }
    }
    let mut voti: Vec<((u32, u32), usize)> = voti.into_iter().collect();
    voti.sort_by_key(|&((w, b), n)| (std::cmp::Reverse(n), w != b, w, b));
    let mut mappa: BTreeMap<u32, u32> = BTreeMap::new();
    let mut presi: HashSet<u32> = HashSet::new();
    for ((w, b), _) in voti {
        if !mappa.contains_key(&w) && !presi.contains(&b) {
            mappa.insert(w, b);
            presi.insert(b);
        }
    }
    let di_base: HashSet<u32> = base.numbering.nums.iter().map(|n| n.id).collect();
    let mut libero = (base.numbering.nums.iter().chain(&voluto.numbering.nums))
        .map(|n| n.id + 1)
        .max()
        .unwrap_or(1);
    let usati = usati(voluto);
    for num in &voluto.numbering.nums {
        if mappa.contains_key(&num.id) {
            continue;
        }
        // Senza un testo che lo dica, lo stesso numero è lo stesso elenco se
        // ne ha l'aspetto.
        let altro = usati.iter().any(|(n, _)| *n == num.id)
            && di_base.contains(&num.id)
            && !(livelli(base, num.id).iter())
                .zip(&livelli(voluto, num.id))
                .all(|(a, b)| stesso_livello(a, b));
        let suo = !presi.contains(&num.id) && !altro;
        let id = if suo {
            num.id
        } else {
            libero += 1;
            libero - 1
        };
        presi.insert(id);
        mappa.insert(num.id, id);
    }
    // Due elenchi con lo stesso aspetto si distinguono soltanto dai numeri: una
    // voce che mostra ancora il suo tiene l'elenco che aveva.
    let mostrati = |document: &Document| -> HashMap<usize, Option<Vec<u32>>> {
        (numeri::mostrate(document).into_iter())
            .map(|m| (m.ordine, m.valori))
            .collect()
    };
    let (di_prima, di_dopo) = (mostrati(base), mostrati(voluto));
    let mut tenuti: HashMap<usize, u32> = HashMap::new();
    for &(i, j) in &rimasti {
        let (Some(nostro), Some(suo)) = (a[i].props.numbering, b[j].props.numbering) else {
            continue;
        };
        if nostro.num == 0
            || suo.num == 0
            || nostro.level != suo.level
            || mappa.get(&suo.num) == Some(&nostro.num)
            || di_prima.get(&i) != di_dopo.get(&j)
        {
            continue;
        }
        if simili(nostro, suo) {
            tenuti.insert(j, nostro.num);
        }
    }
    // Un elenco che nessuno usa cede il numero a quello di partenza.
    let ceduti: HashSet<u32> = tenuti.values().copied().collect();
    for (num, id) in &mut mappa {
        if ceduti.contains(id) && !usati.iter().any(|(n, _)| n == num) {
            *id = libero;
            libero += 1;
        }
    }
    if tenuti.is_empty() && mappa.iter().all(|(w, b)| w == b) {
        return;
    }
    let nuovo = |num: u32| mappa.get(&num).copied().unwrap_or(num);
    for num in &mut Arc::make_mut(&mut voluto.numbering).nums {
        num.id = nuovo(num.id);
    }
    for stile in &mut Arc::make_mut(&mut voluto.styles).styles {
        if let Some(n) = &mut stile.para.numbering {
            n.num = nuovo(n.num);
        }
    }
    ogni_paragrafo(&mut voluto.body, &mut 0, &mut |j, para| {
        if let Some(n) = &mut para.props.numbering {
            n.num = tenuti.get(&j).copied().unwrap_or_else(|| nuovo(n.num));
        }
    });
}

/// Lo stile che il pacchetto dà a una voce che nell'`.odt` non ne ha.
pub(super) const DI_VOCE: &str = "ListParagraph";

/// Lo stile comune con quel nome, se nel file lo ha una voce.
pub(super) fn stile_di_voce(doc: &Doc) -> Option<String> {
    let nome = doc.styles.common_with_id(DI_VOCE)?;
    let tree = &doc.content;
    (tree.nodes.iter())
        .filter_map(|nodo| match &nodo.kind {
            Kind::Element(e) => Some((tree.element(nodo.parent?)?, e.attr("text:style-name")?)),
            Kind::Text(_) => None,
        })
        .filter(|(padre, _)| padre.name == "text:list-item")
        .map(|(_, stile)| stile)
        .any(|stile| doc.styles.common_of(Some(stile)).as_deref() == Some(&nome))
        .then_some(nome)
}

/// Dà alle voci senza stile quello che avranno riaperte.
pub(super) fn voci_senza_stile(voluto: &mut Document) {
    let c_e = voluto.styles.get(DI_VOCE).is_some();
    ogni_paragrafo(&mut voluto.body, &mut 0, &mut |_, para| {
        let props = &mut para.props;
        let voce = props.numbering.is_some_and(|n| n.num != 0);
        if c_e && voce && matches!(props.style.as_deref(), None | Some("Normal")) {
            props.style = Some(DI_VOCE.to_string());
        }
    });
}

/// Gli elenchi e i livelli che il corpo usa.
fn usati(document: &Document) -> BTreeSet<(u32, u8)> {
    paragrafi(document)
        .into_iter()
        .filter_map(|para| numero(&document.styles, para))
        .collect()
}

/// I livelli dell'elenco `num`, coi valori che l'elenco cambia per sé.
pub(super) fn livelli(document: &Document, num: u32) -> Vec<Level> {
    let inizi = document.numbering.num(num).map(|n| &n.start_overrides);
    (0..9)
        .map_while(|livello| {
            let mut level = document.numbering.level(num, livello)?.clone();
            if let Some((_, da)) = inizi.and_then(|v| v.iter().find(|(l, _)| *l == livello)) {
                level.start = *da;
            }
            Some(level)
        })
        .collect()
}

/// Se gli elenchi in uso che i due documenti hanno hanno lo stesso aspetto. I
/// numeri che mostrano, e quindi da dove partono, si confrontano voce per voce
/// ([`numeri::pari`]).
pub(super) fn pari(base: &Document, voluto: &Document) -> bool {
    let usati = usati(voluto);
    let stesso = |num: u32, livello: u8| {
        // Uno solo dei due lo ha: è nuovo, o è di un puntato uguale a un altro
        // e il numero gliel'ha dato [`rinumera`].
        if base.numbering.num(num).is_none() || voluto.numbering.num(num).is_none() {
            return true;
        }
        let (a, b) = (livelli(base, num), livelli(voluto, num));
        let (a, b) = (a.get(usize::from(livello)), b.get(usize::from(livello)));
        match (a, b) {
            (Some(a), Some(b)) => stesso_aspetto(a, b),
            (a, b) => a.is_none() && b.is_none(),
        }
    };
    usati.iter().all(|&(num, livello)| stesso(num, livello))
}

fn stesso_livello(a: &Level, b: &Level) -> bool {
    a.start == b.start && stesso_aspetto(a, b)
}

/// Il carattere di un punto lo sceglie chi legge, da quale punto è.
fn stesso_aspetto(a: &Level, b: &Level) -> bool {
    let aspetto = |level: &Level| CharProps {
        font: None,
        ..level.chr.clone()
    };
    a.format == b.format
        && a.text == b.text
        && a.align == b.align
        && a.suffix == b.suffix
        && (a.indent - b.indent).abs() < 0.06
        && (a.hanging - b.hanging).abs() < 0.06
        && aspetto(a) == aspetto(b)
}

/// Le proprietà che il codec scrive, a parte lo stile e l'elenco.
pub(super) fn stessa_disposizione(a: &ResolvedPara, b: &ResolvedPara) -> bool {
    let vicini = |a: f32, b: f32| (a - b).abs() < 0.06;
    a.align == b.align
        && vicini(a.indent_left, b.indent_left)
        && vicini(a.indent_right, b.indent_right)
        && vicini(a.indent_first, b.indent_first)
        && vicini(a.space_before, b.space_before)
        && vicini(a.space_after, b.space_after)
        && Line::of(a.line_spacing).same(Line::of(b.line_spacing))
        && a.page_break_before == b.page_break_before
}

fn senza_complesse(chr: &mut CharProps) {
    chr.font_cs = None;
    chr.size_cs = None;
    chr.bold_cs = None;
    chr.italic_cs = None;
}

/// Se i due fogli di stile danno a ogni stile lo stesso aspetto: uno che il
/// file ha preso da un salvataggio torna scritto per intero.
///
/// Il codec mette nel pacchetto soltanto gli stili che il testo usa: uno che
/// nessuno usa più manca, e resta nell'`.odt`. E se nessuna scrittura complessa
/// c'è, il suo aspetto negli stili non si vede.
pub(super) fn stili_pari(base: &Document, voluto: &Document, odt: &Styles) -> bool {
    if base.styles == voluto.styles {
        return true;
    }
    let in_uso: HashSet<&str> = (paragrafi(voluto).into_iter())
        .flat_map(|para| {
            (para.runs.iter().map(|run| run.props.style.as_deref()))
                .chain([para.props.style.as_deref(), para.mark.style.as_deref()])
        })
        .flatten()
        .collect();
    let complesso = [base, voluto].into_iter().any(|document| {
        let parti = document.parts.values().flat_map(|parte| &parte.blocks);
        let mut trovata = false;
        for blocco in document.body.iter().chain(parti) {
            fidelity::each_paragraph(blocco, &mut |para| trovata |= complesso(&para.text));
        }
        trovata
    });
    let pulito = |styles: &StyleSheet| {
        let mut out = styles.clone();
        if !complesso {
            senza_complesse(&mut out.default_chr);
            for stile in &mut out.styles {
                senza_complesse(&mut stile.chr);
            }
        }
        out
    };
    let (base, voluto) = (&pulito(&base.styles), &mut pulito(&voluto.styles));
    voluto.styles.retain(|stile| {
        base.get(&stile.id).is_some()
            || in_uso.contains(stile.id.as_str())
            || !odt.has_common(&stile.id)
    });
    let voluto = &*voluto;
    let di_serie = StyleSheet::builtin();
    let nudo = |stile: &wordcraft_doc::Style| {
        let mut out = stile.clone();
        out.para = Default::default();
        out.chr = CharProps::default();
        out
    };
    let mut senza = (base.clone(), voluto.clone());
    senza.0.styles.clear();
    senza.1.styles.clear();
    if senza.0 != senza.1 {
        return false;
    }
    if (base.styles.iter()).any(|stile| voluto.get(&stile.id).is_none()) {
        return false;
    }
    voluto.styles.iter().all(|b| {
        let Some(a) = base.get(&b.id) else {
            return false;
        };
        if a == b {
            return true;
        }
        // Tornando dal file uno stile di serie perde ciò che non si vede; uno
        // che l'utente ha cambiato lì non è più di serie.
        let forma = nudo(a) == nudo(b)
            || a.name == b.name
                && a.kind == b.kind
                && di_serie.get(&b.id).is_some_and(|s| nudo(s) == nudo(b));
        if !forma || a.kind != StyleKind::Paragraph {
            return false;
        }
        let risolto = |styles: &StyleSheet| {
            let props = wordcraft_doc::ParaProps {
                style: Some(b.id.clone()),
                ..Default::default()
            };
            styles.resolve_para(&props)
        };
        let (pa, pb) = (risolto(base), risolto(voluto));
        let resto = |p: ResolvedPara| ResolvedPara {
            align: pa.align,
            indent_left: 0.0,
            indent_right: 0.0,
            indent_first: 0.0,
            space_before: 0.0,
            space_after: 0.0,
            line_spacing: pa.line_spacing,
            ..p
        };
        let testo = |styles: &StyleSheet| {
            Tratto::di(
                styles,
                Some(&b.id),
                &CharProps::default(),
                Scrittura::Latina,
            )
        };
        stessa_disposizione(&pa, &pb)
            && resto(pa.clone()) == resto(pb)
            && testo(base).pari(&testo(voluto), same_size)
    })
}
