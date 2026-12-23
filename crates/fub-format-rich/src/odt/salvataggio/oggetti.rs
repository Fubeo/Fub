//! Le note, i commenti, le caselle di testo e le immagini dei due pacchetti.
//!
//! Ognuna ha un numero o un nome che il codec rifà dal file: tolto un
//! paragrafo con una nota, la seconda diventa la prima. Prima di ogni
//! confronto quelle del pacchetto prendono i nomi che le loro uguali hanno in
//! quello di partenza, nell'ordine in cui il documento le mostra.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::hash::Hash;
use std::sync::Arc;

use wordcraft_doc::graphic::GraphicItem;
use wordcraft_doc::{Document, InlineObject};

use crate::{diff, fidelity};

/// Dà a `voluto` i nomi di `base`.
pub(super) fn rinomina(base: &Document, voluto: &mut Document) {
    immagini(base, voluto);
    parti(base, voluto);
    commenti(base, voluto);
}

/// Toglie ciò che se n'è andato col paragrafo che lo mostrava: un commento e
/// una nota che nessun testo di `voluto` nomina più, che l'editor può lasciare
/// nel pacchetto. Per `resto`, che ha il corpo di `voluto`, sono gli stessi.
pub(super) fn lascia_andare(resto: &mut Document, voluto: &mut Document) {
    // Una risposta non ha un segno suo: resta col commento a cui risponde.
    let nominati: BTreeSet<u32> = commenti_nominati(voluto).into_iter().collect();
    let senza_segno = |document: &Document| -> BTreeSet<u32> {
        (document.comments.keys().copied())
            .filter(|id| {
                let mut id = *id;
                // Una catena di risposte non torna su sé stessa più a lungo di
                // quante sono.
                for _ in 0..document.comments.len() {
                    match document.comments.get(&id).and_then(|c| c.parent) {
                        Some(sopra) => id = sopra,
                        None => break,
                    }
                }
                !nominati.contains(&id)
            })
            .collect()
    };
    let (via, sue) = (senza_segno(resto), senza_segno(voluto));
    for (document, via) in [(&mut *resto, via), (&mut *voluto, sue)] {
        document.comments.retain(|id, _| !via.contains(id));
        let nominate: BTreeSet<u32> = fidelity::referenced(document).into_iter().collect();
        document.parts.retain(|id, _| nominate.contains(id));
    }
    let mostrate = immagini_nominate(resto);
    resto
        .media
        .retain(|nome, _| voluto.media.contains_key(nome) || mostrate.contains(nome));
}

/// Accosta due sequenze di cose uguali, ognuna col suo nome: da quello di
/// `voluto` a quello di `base`. Uno che non ha un uguale tiene il suo, se è
/// libero, o ne prende uno nuovo.
fn accosta<N: Ord + Clone, C: Eq + Hash>(
    base: &[(N, C)],
    voluto: &[(N, C)],
    presi: impl Fn(&N) -> bool,
    mut nuovo: impl FnMut() -> N,
) -> BTreeMap<N, N> {
    // Finché i nomi tornano tutti non c'è niente da cambiare.
    let noti: HashMap<&C, BTreeSet<&N>> = base.iter().fold(HashMap::new(), |mut m, (n, c)| {
        m.entry(c).or_insert_with(BTreeSet::new).insert(n);
        m
    });
    if (voluto.iter()).all(|(n, c)| noti.get(c).is_some_and(|nomi| nomi.contains(n))) {
        return BTreeMap::new();
    }
    let mut numeri: HashMap<&C, usize> = HashMap::new();
    for (_, c) in base.iter().chain(voluto) {
        let n = numeri.len();
        numeri.entry(c).or_insert(n);
    }
    let chiavi = |lato: &[(N, C)]| -> Vec<usize> { lato.iter().map(|(_, c)| numeri[c]).collect() };
    let mut mappa: BTreeMap<N, N> = BTreeMap::new();
    let mut dati: BTreeSet<N> = BTreeSet::new();
    for (i, j) in diff::common_shared(&chiavi(base), &chiavi(voluto)) {
        mappa.insert(voluto[j].0.clone(), base[i].0.clone());
        dati.insert(base[i].0.clone());
    }
    for (nome, _) in voluto {
        if mappa.contains_key(nome) {
            continue;
        }
        let suo = match dati.contains(nome) {
            true => loop {
                let nome = nuovo();
                if !presi(&nome) && !dati.contains(&nome) {
                    break nome;
                }
            },
            false => nome.clone(),
        };
        dati.insert(suo.clone());
        mappa.insert(nome.clone(), suo);
    }
    mappa
}

/// Il contenuto di una parte, senza i numeri di altre: due parti con lo stesso
/// contenuto sono intercambiabili.
fn contenuto(document: &Document, id: u32) -> Option<String> {
    let parte = document.parts.get(&id)?;
    // Il segno di una nota nel suo testo ha il numero della nota.
    let mut sola = Document::default();
    sola.body.clone_from(&parte.blocks);
    fidelity::renumber_parts(&mut sola, &|_| 0);
    let mut corpo = parte.body;
    corpo.next = None;
    // `Debug` direbbe anche la revisione interna di un paragrafo.
    let blocchi = serde_json::to_string(&sola.body).ok()?;
    Some(format!("{:?} {corpo:?} {blocchi}", parte.kind))
}

fn parti(base: &Document, voluto: &mut Document) {
    if (voluto.parts.iter()).all(|(id, parte)| base.parts.get(id) == Some(parte)) {
        return;
    }
    let lato = |document: &Document| -> Vec<(u32, String)> {
        (fidelity::referenced(document).into_iter())
            .filter_map(|id| Some((id, contenuto(document, id)?)))
            .collect()
    };
    let (a, b) = (lato(base), lato(voluto));
    let mut libero = (base.parts.keys().chain(voluto.parts.keys()))
        .max()
        .map_or(1, |id| id + 1);
    let mappa = accosta(
        &a,
        &b,
        |_: &u32| false,
        || {
            libero += 1;
            libero - 1
        },
    );
    if mappa.iter().any(|(da, a)| da != a) {
        // Una parte che nessuno nomina non deve prendere il posto di un'altra.
        voluto.parts.retain(|id, _| mappa.contains_key(id));
        fidelity::renumber_parts(voluto, &|id| mappa.get(&id).copied().unwrap_or(id));
    }
}

fn id_di_commento(oggetto: &mut InlineObject) -> Option<&mut u32> {
    match oggetto {
        InlineObject::CommentStart { id } | InlineObject::CommentEnd { id } => Some(id),
        _ => None,
    }
}

fn commenti_nominati(document: &Document) -> Vec<u32> {
    let mut out = Vec::new();
    let parti = document.parts.values().flat_map(|parte| &parte.blocks);
    for blocco in document.body.iter().chain(parti) {
        fidelity::each_paragraph(blocco, &mut |para| {
            for oggetto in &para.objects {
                if let InlineObject::CommentStart { id } | InlineObject::CommentEnd { id } = oggetto
                {
                    if !out.contains(id) {
                        out.push(*id);
                    }
                }
            }
        });
    }
    out
}

fn commenti(base: &Document, voluto: &mut Document) {
    if (voluto.comments.iter()).all(|(id, c)| base.comments.get(id) == Some(c)) {
        return;
    }
    let lato = |document: &Document| -> Vec<(u32, String)> {
        // Quelli che il testo nomina, poi le risposte.
        let mut ordine = commenti_nominati(document);
        let altri: Vec<u32> = (document.comments.keys())
            .filter(|id| !ordine.contains(id))
            .copied()
            .collect();
        ordine.extend(altri);
        (ordine.into_iter())
            .filter_map(|id| {
                let c = document.comments.get(&id)?;
                let testo = contenuto(document, c.part)?;
                let chi = (&c.author, &c.initials, &c.date, c.resolved);
                Some((id, format!("{chi:?} {testo}")))
            })
            .collect()
    };
    let (a, b) = (lato(base), lato(voluto));
    let mut libero = (base.comments.keys().chain(voluto.comments.keys()))
        .max()
        .map_or(0, |id| id + 1);
    let mappa = accosta(
        &a,
        &b,
        |_: &u32| false,
        || {
            libero += 1;
            libero - 1
        },
    );
    if mappa.iter().all(|(da, a)| da == a) {
        return;
    }
    let nuovo = |id: u32| mappa.get(&id).copied().unwrap_or(id);
    voluto.comments = (std::mem::take(&mut voluto.comments).into_iter())
        .map(|(id, mut c)| {
            c.parent = c.parent.map(nuovo);
            (nuovo(id), c)
        })
        .collect();
    voluto.objects_mut(
        &|o| {
            matches!(
                o,
                InlineObject::CommentStart { .. } | InlineObject::CommentEnd { .. }
            )
        },
        &mut |o| {
            if let Some(id) = id_di_commento(o) {
                *id = nuovo(*id);
            }
        },
    );
}

/// I nomi delle immagini che un oggetto mostra.
fn nomi(oggetto: &InlineObject) -> Vec<&String> {
    match oggetto {
        InlineObject::Image { media, .. } => vec![media],
        InlineObject::Graphic { graphic, .. } => (graphic.items.iter())
            .filter_map(|item| match item {
                GraphicItem::Image { media, .. } => Some(media),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn immagini_in_ordine(document: &Document) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let parti = document.parts.values().flat_map(|parte| &parte.blocks);
    for blocco in document.body.iter().chain(parti) {
        fidelity::each_paragraph(blocco, &mut |para| {
            for nome in para.objects.iter().flat_map(nomi) {
                if !out.contains(nome) {
                    out.push(nome.clone());
                }
            }
        });
    }
    out
}

/// Tutti i nomi che il documento può mostrare: anche in un gruppo, che qui non
/// si apre.
fn immagini_nominate(document: &Document) -> BTreeSet<String> {
    let testo = serde_json::to_string(&(&document.body, &document.parts)).unwrap_or_default();
    (document.media.keys())
        .filter(|nome| testo.contains(nome.as_str()))
        .cloned()
        .collect()
}

fn immagini(base: &Document, voluto: &mut Document) {
    // I nomi che dicono gli stessi byte non cambiano.
    if (voluto.media.iter()).all(|(nome, byte)| base.media.get(nome) == Some(byte)) {
        return;
    }
    let lato = |document: &Document| -> Vec<(String, Arc<Vec<u8>>)> {
        (immagini_in_ordine(document).into_iter())
            .filter_map(|nome| {
                let byte = document.media.get(&nome)?;
                Some((nome, Arc::clone(byte)))
            })
            .collect()
    };
    let (a, b) = (lato(base), lato(voluto));
    let mut n = 0;
    let mappa = accosta(
        &a,
        &b,
        |nome: &String| base.media.contains_key(nome) || voluto.media.contains_key(nome),
        || {
            n += 1;
            format!("fub-{n}")
        },
    );
    if mappa.iter().all(|(da, a)| da == a) {
        return;
    }
    let nuovo = |nome: &mut String| {
        if let Some(a) = mappa.get(nome) {
            nome.clone_from(a);
        }
    };
    voluto.media = (std::mem::take(&mut voluto.media).into_iter())
        .map(|(mut nome, byte)| {
            nuovo(&mut nome);
            (nome, byte)
        })
        .collect();
    voluto.objects_mut(&|o| !nomi(o).is_empty(), &mut |o| match o {
        InlineObject::Image { media, .. } => nuovo(media),
        InlineObject::Graphic { graphic, .. } => {
            for item in Arc::make_mut(graphic).items.iter_mut() {
                if let GraphicItem::Image { media, .. } = item {
                    nuovo(media);
                }
            }
        }
        _ => {}
    });
}
