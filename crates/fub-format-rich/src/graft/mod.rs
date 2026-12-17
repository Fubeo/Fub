//! L'**innesto**: un salvataggio che riscrive soltanto ciò che l'utente ha
//! toccato.
//!
//! Il codec riscrive il pacchetto intero dal suo modello. Ciò che il modello
//! non conosce, e i dettagli che riscrive in un altro modo (l'ordine degli
//! attributi, gli `rsid`, i nomi delle immagini), cambierebbero a ogni
//! salvataggio anche dove l'utente non ha messo mano. L'innesto parte invece dal
//! file com'è e sostituisce, nel corpo del documento principale, soltanto le
//! **unità** ([`crate::flow::Unit`]) con un blocco toccato, prendendole dai
//! byte che il codec ha scritto per il documento voluto:
//!
//! - ogni altra voce dello zip si copia così com'è, compressa compresa, e
//!   nell'ordine dello zip;
//! - un'unità non toccata resta i byte del file, come il prologo, la sezione
//!   finale e la chiusura del documento;
//! - in un'unità toccata, ogni riferimento del codec diventa quello del file:
//!   le relazioni (un link per tipo e indirizzo, un'immagine per contenuto, e
//!   una nuova, con il suo tipo di contenuto, se il file non l'ha); i
//!   segnalibri per nome, anche dove l'unità ne ha soltanto la fine; i
//!   commenti, le note e i permessi per **identità**, mai per contenuto (due
//!   note «Ivi» sono due note). L'identità passa dal modello: il k-esimo
//!   riferimento di una specie in un'unità del file è il k-esimo oggetto di
//!   quella specie nei blocchi della base che l'unità contiene, e lo stesso
//!   fra i byte del codec e il documento voluto ([`Identity`]). Gli altri
//!   numeri che devono essere unici (le revisioni, i disegni, i
//!   `w14:paraId`) ne prendono di nuovi, che il file non usa;
//! - un intervallo di uno spostamento che comincia in un'unità toccata e
//!   finisce fuori, o il contrario, non si innesta;
//! - gli elenchi (`w:numId`) restano quelli del file: l'innesto si fa
//!   soltanto quando fuori dal corpo niente è cambiato, e la prova
//!   all'apertura ha dimostrato che il codec riscrive la numerazione con gli
//!   stessi numeri. La rilettura del risultato lo verifica;
//! - gli spazi dei nomi che l'unità usa si dichiarano sulla radice, e quelli
//!   che il codec dichiara ignorabili si aggiungono a `mc:Ignorable`.
//!
//! L'innesto non decide da solo: chi lo chiama ([`crate::session`]) lo usa
//! soltanto quando fuori dal corpo niente è cambiato, e rilegge il risultato.
//! Ogni forma che non sa trattare è un [`GraftError`], e il salvataggio passa
//! alla scrittura intera con i suoi controlli.

mod identity;
mod ids;
mod package;
mod remap;
mod root;
mod stories;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Cursor, Write};

use wordcraft_doc::Document;

use crate::flow::{Main, ScanError};
use crate::inventory::{class_of, Limits};
use crate::parallel;

use identity::Identity;
use ids::{closed_moves, ids_of, para_ids_of};
use package::{rels_xml, types_xml, unreferenced};
use remap::{Additions, Mode, Remap};
use root::{merged_root, root_of, used_prefixes};
use stories::{para_ids_in, Names};

pub(crate) use stories::STORIES;

/// Perché l'innesto non si fa: il salvataggio passa alla scrittura intera.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum GraftError {
    Scan(ScanError),
    /// Una forma che l'innesto non tratta.
    Shape(String),
    Zip(String),
}

impl From<ScanError> for GraftError {
    fn from(error: ScanError) -> GraftError {
        GraftError::Scan(error)
    }
}

impl std::fmt::Display for GraftError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            GraftError::Scan(error) => write!(f, "{error}"),
            GraftError::Shape(what) => write!(f, "graft: {what}"),
            GraftError::Zip(error) => write!(f, "graft zip: {error}"),
        }
    }
}

fn shape(what: impl Into<String>) -> GraftError {
    GraftError::Shape(what.into())
}

fn xml(error: impl std::fmt::Display) -> GraftError {
    GraftError::Shape(format!("xml: {error}"))
}

fn zip_error(error: impl std::fmt::Display) -> GraftError {
    GraftError::Zip(error.to_string())
}

/// Un pezzo del corpo innestato.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Piece {
    /// L'unità del file, con i suoi byte.
    Kept(usize),
    /// L'unità che il codec ha scritto per il documento voluto.
    Written(usize),
}

/// Le unità del corpo innestato, in ordine. `pairs` sono le coppie (blocco
/// della base, blocco voluto) che l'utente non ha toccato: un'unità del file
/// resta se tutti i suoi blocchi lo sono e il codec li scrive, nell'ordine, in
/// un'unità sola. Un'unità del file senza blocchi va con l'unità che la
/// precede, o in testa.
pub(crate) fn plan(o: &Main, n: &Main, pairs: &[(usize, usize)]) -> Result<Vec<Piece>, GraftError> {
    let to: HashMap<usize, usize> = pairs.iter().copied().collect();
    let by_blocks: HashMap<(usize, usize), usize> = n
        .scan
        .units
        .iter()
        .enumerate()
        .filter(|(_, unit)| !unit.blocks.is_empty())
        .map(|(at, unit)| ((unit.blocks.start, unit.blocks.end), at))
        .collect();
    // Per unità scritta, l'unità del file che resta al suo posto.
    let mut kept: HashMap<usize, usize> = HashMap::new();
    // Le unità del file senza blocchi, per unità che le precede.
    let mut leading = Vec::new();
    let mut gaps: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let mut last = None;
    for (at, unit) in o.scan.units.iter().enumerate() {
        if unit.blocks.is_empty() {
            match last {
                None => leading.push(at),
                Some(previous) => gaps.entry(previous).or_default().push(at),
            }
            continue;
        }
        last = Some(at);
        let images: Option<Vec<usize>> = unit.blocks.clone().map(|b| to.get(&b).copied()).collect();
        let Some(images) = images else {
            continue;
        };
        let consecutive = images.windows(2).all(|pair| pair[1] == pair[0] + 1);
        let (Some(first), Some(end)) = (images.first(), images.last()) else {
            continue;
        };
        if let (true, Some(written)) = (consecutive, by_blocks.get(&(*first, end + 1))) {
            kept.insert(*written, at);
        }
    }
    let mut out: Vec<Piece> = leading.into_iter().map(Piece::Kept).collect();
    let mut placed = BTreeSet::new();
    for written in 0..n.scan.units.len() {
        match kept.get(&written) {
            Some(&at) => {
                out.push(Piece::Kept(at));
                placed.insert(at);
                if let Some(gaps) = gaps.get(&at) {
                    out.extend(gaps.iter().copied().map(Piece::Kept));
                }
            }
            None => out.push(Piece::Written(written)),
        }
    }
    if let Some((at, _)) = gaps.iter().find(|(at, _)| !placed.contains(at)) {
        return Err(shape(format!(
            "unit without blocks after the touched unit {at}"
        )));
    }
    Ok(out)
}

/// Innesta nel file `original`, già letto in `o` e nella base `base`, le
/// unità toccate del pacchetto `n` che il codec ha scritto per il documento
/// voluto `wanted`, secondo `pieces` ([`plan`]), e le storie delle specie
/// `stories` ([`STORIES`]) il cui dato è cambiato.
#[allow(clippy::too_many_arguments)]
pub(crate) fn graft(
    original: &[u8],
    o: &Main,
    n: &Main,
    base: &Document,
    wanted: &Document,
    pieces: &[Piece],
    stories: &BTreeSet<&'static str>,
    limits: &Limits,
) -> Result<Vec<u8>, GraftError> {
    let o_xml = o
        .zip
        .parts
        .get(&o.part)
        .ok_or_else(|| shape("no main part"))?;
    let n_xml = n
        .zip
        .parts
        .get(&n.part)
        .ok_or_else(|| shape("no main part"))?;
    let (_, o_scope) = root_of(&o_xml[o.scan.root.clone()])?;
    let (_, n_scope) = root_of(&n_xml[n.scan.root.clone()])?;
    let written: Vec<&[u8]> = pieces
        .iter()
        .filter_map(|piece| match piece {
            Piece::Written(at) => Some(&n_xml[n.scan.units[*at].bytes.clone()]),
            Piece::Kept(_) => None,
        })
        .collect();
    closed_moves(&written, &n_scope)?;
    // Anche le unità del file che l'innesto sostituisce: un intervallo che vi
    // si chiude e comincia in un'unità che resta perderebbe un capo.
    let kept: HashSet<usize> = pieces
        .iter()
        .filter_map(|piece| match piece {
            Piece::Kept(at) => Some(*at),
            Piece::Written(_) => None,
        })
        .collect();
    let replaced: Vec<&[u8]> = (0..o.scan.units.len())
        .filter(|at| !kept.contains(at))
        .map(|at| &o_xml[o.scan.units[at].bytes.clone()])
        .collect();
    closed_moves(&replaced, &o_scope)?;
    // Le letture dei due documenti non si parlano: insieme.
    let (((para_ids, (o_ids, n_ids)), (o_identity, n_identity)), (o_names, n_names)) =
        parallel::join(
            || {
                parallel::join(
                    || {
                        parallel::join(
                            || -> Result<HashSet<_>, GraftError> {
                                let mut para_ids = HashSet::new();
                                for piece in pieces {
                                    if let Piece::Kept(at) = piece {
                                        para_ids.extend(para_ids_of(
                                            &o_xml[o.scan.units[*at].bytes.clone()],
                                            &o_scope,
                                        )?);
                                    }
                                }
                                Ok(para_ids)
                            },
                            || parallel::join(|| ids_of(o_xml, limits), || ids_of(n_xml, limits)),
                        )
                    },
                    || {
                        parallel::join(
                            || Identity::of(o, o_xml, base),
                            || Identity::of(n, n_xml, wanted),
                        )
                    },
                )
            },
            || parallel::join(|| Names::of(o, o_xml, base), || Names::of(n, n_xml, wanted)),
        );
    let (para_ids, o_ids, n_ids) = (para_ids?, o_ids?, n_ids?);
    let (o_identity, n_identity) = (o_identity?, n_identity?);
    let (o_names, n_names) = (o_names?, n_names?);
    // Un numero nuovo non deve ripetere quello di una revisione o di un
    // segnalibro delle altre storie: intestazioni, note, commenti.
    // Lo stesso per i disegni.
    let (mut next_id, mut next_drawing) = (o_ids.max_id, o_ids.max_drawing);
    for (name, bytes) in &o.zip.parts {
        let story = matches!(
            class_of(&o.types.of(name)).as_deref(),
            Some("header" | "footer" | "footnotes" | "endnotes" | "comments")
        );
        if story && *name != o.part {
            let ids = ids_of(bytes, limits)?;
            next_id = next_id.max(ids.max_id);
            next_drawing = next_drawing.max(ids.max_drawing);
        }
    }
    let mut remap = Remap {
        o,
        n,
        next_id,
        next_drawing,
        o_ids,
        n_ids,
        o_identity,
        n_identity,
        para_ids,
        next_para: 0,
        rels: HashMap::new(),
        fresh: HashMap::new(),
        additions: Additions::default(),
        o_rel_ids: o.rels.iter().map(|rel| rel.id.clone()).collect(),
        base,
        wanted,
        o_names,
        n_names,
        stories: stories.clone(),
        mode: Mode::Body,
        note_type: None,
        separators: HashMap::new(),
        added_stories: HashMap::new(),
    };
    // I paragrafi delle storie che restano tengono i loro numeri; le storie
    // sostituite vengono prima del corpo, perché i commenti tengono i loro.
    let mut kept_para = Vec::new();
    for bytes in remap.kept_stories() {
        kept_para.extend(para_ids_in(bytes)?);
    }
    remap.para_ids.extend(kept_para);
    remap.stories()?;

    let mut body = Vec::with_capacity(o_xml.len());
    body.extend_from_slice(&o_xml[..o.scan.root.start]);
    let used = used_prefixes(&written)?;
    match merged_root(
        &o_xml[o.scan.root.clone()],
        &n_xml[n.scan.root.clone()],
        &used,
    )? {
        Some(root) => body.extend_from_slice(&root),
        None => body.extend_from_slice(&o_xml[o.scan.root.clone()]),
    }
    body.extend_from_slice(&o_xml[o.scan.root.end..o.scan.head]);
    for piece in pieces {
        match *piece {
            Piece::Kept(at) => body.extend_from_slice(&o_xml[o.scan.units[at].bytes.clone()]),
            Piece::Written(at) => {
                let unit = remap.unit(&n_xml[n.scan.units[at].bytes.clone()], &n_scope)?;
                body.extend_from_slice(&unit);
            }
        }
    }
    let tail = o
        .scan
        .units
        .last()
        .map_or(o.scan.head, |unit| unit.bytes.end);
    body.extend_from_slice(&o_xml[tail..]);

    // Le voci da sostituire, per nome in minuscolo, quelle nuove e quelle
    // da togliere.
    let mut additions = std::mem::take(&mut remap.additions);
    let (gone, mut removed) = unreferenced(o, o_xml, &body, &additions, limits)?;
    removed.extend(std::mem::take(&mut additions.dropped));
    let mut replaced: HashMap<String, Vec<u8>> = std::mem::take(&mut additions.replaced);
    if replaced.keys().any(|name| removed.contains(name)) {
        return Err(shape("a replaced part is also removed"));
    }
    let mut added: Vec<(String, Vec<u8>)> = Vec::new();
    replaced.insert(o.part.clone(), body);
    if !additions.rels.is_empty() || !gone.is_empty() {
        let name = crate::inventory::rels_of(&o.part);
        let existing = o.zip.parts.get(&name).map(Vec::as_slice);
        let xml_bytes = rels_xml(existing, &gone, &additions.rels)?;
        match existing {
            Some(_) => {
                replaced.insert(name, xml_bytes);
            }
            None => added.push((name, xml_bytes)),
        }
    }
    let rels_type = !o.types.defaults.contains_key("rels")
        && added
            .iter()
            .chain(&additions.parts)
            .any(|(name, _)| name.ends_with(".rels"));
    if !additions.defaults.is_empty()
        || !additions.overrides.is_empty()
        || rels_type
        || !removed.is_empty()
    {
        let types = o
            .zip
            .parts
            .get("[content_types].xml")
            .ok_or_else(|| shape("no content types"))?;
        replaced.insert(
            "[content_types].xml".into(),
            types_xml(types, &additions, rels_type, &removed)?,
        );
    }
    added.extend(additions.parts);

    let mut archive = zip::ZipArchive::new(Cursor::new(original)).map_err(zip_error)?;
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::with_capacity(original.len())));
    let deflated = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .compression_level(Some(6));
    for index in 0..archive.len() {
        let file = archive.by_index_raw(index).map_err(zip_error)?;
        let name = file.name().map_err(zip_error)?.to_string();
        let key = name.trim_start_matches('/').to_ascii_lowercase();
        if removed.contains(&key) {
            continue;
        }
        match replaced.remove(&key) {
            Some(bytes) => {
                drop(file);
                out.start_file(name.as_str(), deflated).map_err(zip_error)?;
                out.write_all(&bytes).map_err(zip_error)?;
            }
            None => out.raw_copy_file(file).map_err(zip_error)?,
        }
    }
    if !replaced.is_empty() {
        return Err(shape("a replaced part is not in the zip"));
    }
    for (name, bytes) in added {
        out.start_file(name.as_str(), deflated).map_err(zip_error)?;
        out.write_all(&bytes).map_err(zip_error)?;
    }
    Ok(out.finish().map_err(zip_error)?.into_inner())
}
