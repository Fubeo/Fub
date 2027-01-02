//! Quando un documento riletto è lo stesso documento.
//!
//! Il codec non riscrive il file com'era: rinumera le parti (intestazioni, piè
//! di pagina, note, caselle di testo) nell'ordine in cui le scrive, fonde la
//! copia delle impostazioni originali con quelle che genera, lascia le
//! immagini che nessuno mostra, e dà i separatori predefiniti alle note di un
//! documento che non ne ha di suoi. Niente di questo perde contenuto, ma rende
//! diverso il modello riletto. Questo modulo toglie esattamente quelle
//! differenze, e ciascuna con la propria prova: tutto il resto deve essere
//! uguale campo per campo.

use std::collections::{BTreeMap, HashSet};
use std::sync::{Arc, OnceLock};

use wordcraft_doc::graphic::{Embedded, GraphicItem, GraphicKind};
use wordcraft_doc::para::NoteKind;
use wordcraft_doc::section::HeaderSet;
use wordcraft_doc::{
    para_block, Block, CharProps, Document, InlineObject, NoteSeparators, Paragraph, PartKind,
    Revision, RevisionKind, StyleKind, Table,
};

use crate::stories::each_paragraph_mut;
use wordcraft_docx::{settings_kept_unowned, MAIL_MERGE_RELS, SETTINGS_ORIG};

/// Lo stesso documento, salvo il numero che ha ogni parte.
pub(crate) fn same(a: &Document, b: &Document) -> bool {
    a == b || canonical(a.clone()) == canonical(b.clone())
}

/// `reread` è `wanted` dopo una scrittura e una lettura del codec.
pub(crate) fn reads_back(wanted: &Document, reread: &Document) -> bool {
    reads_back_with(wanted, reread, !has_default_table_style(wanted))
}

/// `reread` è `wanted` dopo un innesto e una lettura del codec. L'innesto
/// tiene `word/styles.xml` del file com'era, e dal modello non si sa se quel
/// file ha uno stile di tabella predefinito: il lettore toglie il segno a
/// `TableNormal`, che abbia o no `w:default`. Il codec però non scrive mai
/// margini a una tabella che non ne ha, quindi uno zero riletto su una
/// tabella senza margini viene dal lettore.
pub(crate) fn reads_back_grafted(wanted: &Document, reread: &Document) -> bool {
    reads_back_with(wanted, reread, true)
}

/// Le fonti esterne della stampa unione in una mappa di relazioni conservata:
/// tipo e destinazione di ciascuna, in ordine, senza il numero che il codec
/// riassegna, e una volta sola: due relazioni con lo stesso tipo e la stessa
/// destinazione (Word le scrive per `w:dataSource` e `w:odso/w:src`) il codec
/// le accorpa in una (`PartRels::add`). `None` se la mappa non si legge.
fn mail_merge_sources(rels: &[u8]) -> Option<Vec<(String, String)>> {
    let mut reader = quick_xml::Reader::from_reader(rels);
    let mut found = Vec::new();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).ok()? {
            quick_xml::events::Event::Empty(e) | quick_xml::events::Event::Start(e)
                if e.local_name().as_ref() == b"Relationship" =>
            {
                let (mut kind, mut target, mut external) = (None, None, false);
                for attribute in e.attributes() {
                    let attribute = attribute.ok()?;
                    let value = attribute
                        .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .ok()?
                        .into_owned();
                    match attribute.key.as_ref() {
                        b"Type" => kind = Some(value),
                        b"Target" => target = Some(value),
                        b"TargetMode" => external = value.eq_ignore_ascii_case("External"),
                        _ => {}
                    }
                }
                let kind = kind?;
                if external
                    && (kind.ends_with("/mailMergeSource")
                        || kind.ends_with("/mailMergeHeaderSource"))
                {
                    found.push((kind, target?));
                }
            }
            quick_xml::events::Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    found.sort();
    found.dedup();
    Some(found)
}

/// Le impostazioni che il modello non tiene: ogni figlio di `w:settings` che
/// il codec dice di conservare è ancora in `read`, byte per byte.
fn settings_kept(document: &Document, read: &Document) -> bool {
    match (
        document.passthrough.get(SETTINGS_ORIG),
        read.passthrough.get(SETTINGS_ORIG),
    ) {
        (None, None) => true,
        (None, Some(_)) => false,
        (Some(original), Some(written)) => settings_kept_unowned(original, written),
        (Some(original), None) => settings_kept_unowned(original, b""),
    }
}

/// Le fonti della stampa unione: il codec le riscrive con relazioni nuove,
/// numerate da capo, e lascia le altre relazioni delle impostazioni a chi le
/// possiede (il modello). Devono restare le stesse fonti, non gli stessi
/// numeri.
fn mail_merge_kept(document: &Document, read: &Document) -> bool {
    match (
        document.passthrough.get(MAIL_MERGE_RELS),
        read.passthrough.get(MAIL_MERGE_RELS),
    ) {
        (None, None) => true,
        (Some(original), Some(written)) => {
            match (mail_merge_sources(original), mail_merge_sources(written)) {
                (Some(original), Some(written)) => original == written,
                _ => false,
            }
        }
        _ => false,
    }
}

/// Toglie da `read`, riletto da byte che il codec ha scritto, ciò che il codec
/// mette di suo e `document` non ha, o ha in un'altra forma. Ogni regola vale
/// soltanto per quello: una modifica resta, e il confronto la vede.
///
/// La usano i due confronti con ciò che il codec ha scritto: la rilettura dei
/// byte nuovi ([`reads_back`]) e il pacchetto dell'editor dei documenti contro
/// il file ([`crate::save_package`]). Lì un pacchetto scritto senza modifiche
/// deve essere il documento del file, e ciò che l'utente non ha toccato deve
/// restare i byte del file.
pub(crate) fn forget_invented(document: &Document, read: &mut Document) {
    // Le impostazioni e le relazioni della stampa unione: il codec le riscrive
    // intorno a ciò che conserva. Se ha conservato tutto, sono quelle del
    // documento; ciò che il modello tiene lo confronta il modello.
    for (key, kept) in [
        (SETTINGS_ORIG, settings_kept(document, read)),
        (MAIL_MERGE_RELS, mail_merge_kept(document, read)),
    ] {
        if let (true, Some(original)) = (kept, document.passthrough.get(key)) {
            read.passthrough.insert(key.into(), Arc::clone(original));
        }
    }
    // I separatori delle note: senza quelli del documento il codec scrive i
    // propri, che riletti sembrano del documento. Soltanto quelli.
    if let Some((foot, end)) = written_separators() {
        if document.footnote_separators.is_empty() && read.footnote_separators == *foot {
            read.footnote_separators = NoteSeparators::default();
        }
        if document.endnote_separators.is_empty() && read.endnote_separators == *end {
            read.endnote_separators = NoteSeparators::default();
        }
    }
    // La tabella dei caratteri: a un documento che non ne porta una il codec
    // scrive la sua, con i caratteri che il testo usa, perché chi legge senza
    // quel carattere ne scelga uno simile; riletta, sta fra le parti
    // conservate e nel loro elenco. Soltanto se il documento non ne aveva.
    if !document.passthrough.keys().any(|key| is_font_table(key)) {
        read.passthrough.remove(FONT_TABLE_PART);
        drop_font_table_from_manifest(read, false);
        // I caratteri che quella tabella dice con grazie il lettore li segna
        // nelle impostazioni: vengono dalla tabella, non dal documento.
        read.settings
            .roman_fonts
            .clone_from(&document.settings.roman_fonts);
    }
    // Le colonne di un segnalibro stanno nelle impostazioni, per nome: quelle
    // di un segnalibro tolto dal testo restano nel documento, non nel file.
    if document.settings.bookmark_columns != read.settings.bookmark_columns {
        let mut present = HashSet::new();
        read.objects_in_reading_order(&mut |object| {
            if let InlineObject::BookmarkStart { name } = object {
                present.insert(name.clone());
            }
        });
        for (name, columns) in &document.settings.bookmark_columns {
            if !present.contains(name) {
                let columns = *columns;
                (read.settings.bookmark_columns).insert(name.clone(), columns);
            }
        }
    }
    // Un commento fatto qui, o un file che non li ha, non dice l'id durevole
    // di Word (`w16cid:durableId`) né la data UTC: il codec li assegna
    // scrivendo. Soltanto quelli che mancavano.
    for (id, comment) in read.comments.iter_mut() {
        if let Some(original) = document.comments.get(id) {
            if original.durable_id.is_none() {
                comment.durable_id = None;
            }
            if original.date_utc.is_none() {
                comment.date_utc = None;
            }
        }
    }
    // Il segno di predefinito che l'id già dice ([`default_by_id`]): il
    // lettore lo tiene o lo toglie secondo come il file lo scrive.
    let flags: Vec<(usize, bool)> = (read.styles.styles.iter().enumerate())
        .filter(|(_, style)| default_by_id(&read.styles.styles, style))
        .filter_map(|(at, style)| {
            let original = (document.styles.styles.iter())
                .find(|old| old.kind == style.kind && old.id == style.id)?;
            (original.default != style.default && default_by_id(&document.styles.styles, original))
                .then_some((at, original.default))
        })
        .collect();
    if !flags.is_empty() {
        let sheet = Arc::make_mut(&mut read.styles);
        for (at, default) in flags {
            sheet.styles[at].default = default;
        }
    }
}

/// Il confronto, con `zeros_from_the_reader` che dice se i margini zero
/// riletti su una tabella che non ne aveva vengono dal lettore (il file
/// scritto non ha uno stile di tabella predefinito).
fn reads_back_with(wanted: &Document, reread: &Document, zeros_from_the_reader: bool) -> bool {
    // Le immagini: il codec scrive soltanto quelle che il testo mostra, e
    // un'immagine tolta dal testo se ne va con il file. Un riferimento rimasto
    // senza la sua immagine resterebbe invece nel testo riletto, e lo farebbe
    // diverso.
    if reread
        .media
        .keys()
        .any(|key| !wanted.media.contains_key(key))
    {
        return false;
    }
    if !settings_kept(wanted, reread) || !mail_merge_kept(wanted, reread) {
        return false;
    }
    let mut kept = wanted.clone();
    kept.media.retain(|key, _| reread.media.contains_key(key));
    let mut reread = reread.clone();
    forget_invented(wanted, &mut reread);
    // L'elenco delle parti conservate nomina la tabella quando il lettore la
    // trova, che venga dal file o dal codec; un innesto rilegge il file com'era.
    // Conta che la tabella ci sia, e i suoi byte, che le parti confrontano.
    // Le sue relazioni (i caratteri incorporati) si confrontano invece quando
    // il documento le aveva: una relazione persa o rinumerata non si nasconde.
    let relations = font_table_relations(&kept);
    drop_font_table_from_manifest(&mut kept, relations);
    drop_font_table_from_manifest(&mut reread, relations);
    let (mut kept, mut reread) = (canonical(kept), canonical(reread));
    // Le tabelle senza margini delle celle, in un file senza stile di tabella
    // predefinito: Word le disegna con margini zero, e il lettore lo scrive
    // nella tabella, in ogni storia. Soltanto quelle che il documento lasciava
    // senza, e il cui stile non ne dà. Dopo `canonical`, perché le parti
    // (teste, piedi, note, commenti, caselle di testo) si ritrovino col loro
    // numero.
    if zeros_from_the_reader {
        let styles = &kept.styles;
        unset_reread_zero_margins(styles, &kept.body, &mut reread.body);
        for (id, part) in &kept.parts {
            if let Some(got) = reread.parts.get_mut(id) {
                unset_reread_zero_margins(styles, &part.blocks, &mut got.blocks);
            }
        }
    }
    if kept == reread {
        return true;
    }
    // Le misure: il file le tiene in unità intere (twip, EMU) e il modello in
    // punti come `f32`, così una misura riletta può differire nell'ultima cifra.
    // Il resto del documento resta uguale campo per campo; i byte delle
    // immagini e delle parti conservate, che non hanno misure, anche.
    if kept.media != reread.media || kept.passthrough != reread.passthrough {
        return false;
    }
    for document in [&mut kept, &mut reread] {
        document.media.clear();
        document.passthrough.clear();
    }
    match (serde_json::to_value(&kept), serde_json::to_value(&reread)) {
        (Ok(kept), Ok(reread)) => close(&kept, &reread),
        _ => false,
    }
}

/// Toglie da `reread` i margini zero delle celle che il lettore dà a una
/// tabella che in `wanted`, allo stesso posto, non ne ha: il codec non li
/// scrive, e rileggendo il file senza stile di tabella predefinito diventano
/// gli zeri con cui Word la disegna. Scende nelle celle.
fn unset_reread_zero_margins(
    styles: &wordcraft_doc::StyleSheet,
    wanted: &[Arc<Block>],
    reread: &mut [Arc<Block>],
) {
    for (wanted, reread) in wanted.iter().zip(reread.iter_mut()) {
        if let Some(fixed) = unset_in(styles, wanted, reread) {
            *reread = fixed;
        }
    }
}

/// La tabella `got` senza i margini zero che `want` non ha, sua e delle
/// tabelle nelle sue celle; `None` se non cambia niente. Una passata sola:
/// copia soltanto le tabelle che cambiano, e ogni cella la guarda una volta.
fn unset_in(
    styles: &wordcraft_doc::StyleSheet,
    want: &Arc<Block>,
    got: &Arc<Block>,
) -> Option<Arc<Block>> {
    let (Block::Table(want), Block::Table(table)) = (&**want, &**got) else {
        return None;
    };
    let mut fixed: Option<Table> = None;
    for (r, (w, g)) in want.rows.iter().zip(&table.rows).enumerate() {
        for (c, (w, g)) in w.cells.iter().zip(&g.cells).enumerate() {
            for (b, (w, g)) in w.blocks.iter().zip(&g.blocks).enumerate() {
                if let Some(block) = unset_in(styles, w, g) {
                    let copy = fixed.get_or_insert_with(|| table.clone());
                    copy.rows[r].cells[c].blocks[b] = block;
                }
            }
        }
    }
    if margins_unset(want, table) && !style_gives_margins(styles, want) {
        fixed
            .get_or_insert_with(|| table.clone())
            .props
            .cell_margins = None;
    }
    fixed.map(|table| Arc::new(Block::Table(table)))
}

/// La tabella riletta ha i margini zero che `want` non ha.
fn margins_unset(want: &Table, got: &Table) -> bool {
    want.props.cell_margins.is_none() && got.props.cell_margins == Some([0.0; 4])
}

/// Lo stile della tabella dà i margini delle celle: allora il lettore non li
/// azzera, come `no_default_margins` di `craft-docx`.
fn style_gives_margins(styles: &wordcraft_doc::StyleSheet, table: &Table) -> bool {
    table
        .props
        .style
        .as_deref()
        .and_then(|id| styles.table_style(id))
        .is_some_and(|style| style.parts.cell_margins.is_some())
}

/// Il documento ha uno stile di tabella predefinito, o `TableNormal`, che il
/// codec scrive predefinito quando nessun altro lo è.
fn has_default_table_style(document: &Document) -> bool {
    document
        .styles
        .styles
        .iter()
        .any(|style| style.kind == StyleKind::Table && (style.default || style.id == "TableNormal"))
}

/// Dove il codec scrive la tabella dei caratteri che costruisce.
const FONT_TABLE_PART: &str = "word/fontTable.xml";

/// Una tabella dei caratteri fra le parti conservate: i nomi delle parti non
/// distinguono maiuscole e minuscole, come per il lettore del codec.
fn is_font_table(key: &str) -> bool {
    key.eq_ignore_ascii_case(FONT_TABLE_PART)
}

/// Dove il lettore del codec elenca le parti che conserva per riscriverle
/// (`EMBEDDED_PARTS` di `craft-docx`, `package.rs`): una riga `P` per parte e
/// una `R` per ognuna delle sue relazioni, separate da tabulazioni, con il
/// nome della parte nel secondo campo.
const EMBEDDED_PARTS: &str = "wordcraft:embedded.parts";

/// Una riga dell'elenco delle parti conservate che nomina la tabella dei
/// caratteri.
fn font_table_line(line: &str) -> bool {
    line.split('\t').nth(1).is_some_and(is_font_table)
}

/// Una riga `R`: una relazione della parte, non la parte.
fn relation_line(line: &str) -> bool {
    line.split('\t').next() == Some("R")
}

/// L'elenco delle parti conservate di `document` dà relazioni alla tabella
/// dei caratteri.
fn font_table_relations(document: &Document) -> bool {
    document
        .passthrough
        .get(EMBEDDED_PARTS)
        .is_some_and(|manifest| {
            String::from_utf8_lossy(manifest)
                .lines()
                .any(|line| font_table_line(line) && relation_line(line))
        })
}

/// Toglie la tabella dei caratteri dall'elenco delle parti conservate (con
/// le sue relazioni, se non `keep_relations`), e l'elenco stesso se non resta
/// altro.
fn drop_font_table_from_manifest(document: &mut Document, keep_relations: bool) {
    let Some(manifest) = document.passthrough.get(EMBEDDED_PARTS) else {
        return;
    };
    let text = String::from_utf8_lossy(manifest);
    let drop = |line: &str| font_table_line(line) && !(keep_relations && relation_line(line));
    if !text.lines().any(drop) {
        return;
    }
    let kept: String = text
        .lines()
        .filter(|line| !drop(line))
        .map(|line| format!("{line}\n"))
        .collect();
    if kept.is_empty() {
        document.passthrough.remove(EMBEDDED_PARTS);
    } else {
        document
            .passthrough
            .insert(EMBEDDED_PARTS.to_string(), Arc::new(kept.into_bytes()));
    }
}

/// I separatori che il codec scrive per le note a piè di pagina e di
/// chiusura di un documento che non ne ha di suoi, come si rileggono.
fn written_separators() -> Option<&'static (NoteSeparators, NoteSeparators)> {
    static WRITTEN: OnceLock<Option<(NoteSeparators, NoteSeparators)>> = OnceLock::new();
    WRITTEN
        .get_or_init(|| {
            let mut document = Document::new();
            let mut paragraph = Paragraph::new();
            for (kind, part) in [
                (NoteKind::Footnote, PartKind::Footnote),
                (NoteKind::Endnote, PartKind::Endnote),
            ] {
                let id = document.add_part(part, Vec::new());
                let at = paragraph.len();
                paragraph
                    .insert_object(
                        at,
                        InlineObject::NoteRef {
                            kind,
                            id,
                            custom: String::new(),
                        },
                        &CharProps::default(),
                    )
                    .ok()?;
            }
            document.body = vec![para_block(paragraph)];
            let bytes = wordcraft_docx::write(&document).ok()?;
            let reread = wordcraft_docx::read(&bytes).ok()?;
            Some((reread.footnote_separators, reread.endnote_separators))
        })
        .as_ref()
}

/// Mezzo twip in punti: la più piccola differenza che il file sa scrivere è
/// un twip (1/20 di punto), e l'EMU è più fine ancora. Il millesimo in più è
/// l'arrotondamento delle misure, che sono `f32`: di una larghezza di mezzo
/// twip (`w:w="4000.5"`, come le scrive Google Documenti) la differenza letta
/// può superare il mezzo twip esatto di pochi milionesimi.
const MEASURE_TOLERANCE: f64 = 0.025 + 0.001;

/// Due valori uguali, salvo i numeri non interi entro [`MEASURE_TOLERANCE`].
fn close(a: &serde_json::Value, b: &serde_json::Value) -> bool {
    use serde_json::Value;
    let mut todo = vec![(a, b)];
    while let Some((a, b)) = todo.pop() {
        match (a, b) {
            (Value::Number(x), Value::Number(y)) => {
                if x == y {
                    continue;
                }
                let exact = x.is_i64() || x.is_u64() || y.is_i64() || y.is_u64();
                match (x.as_f64(), y.as_f64()) {
                    (Some(x), Some(y)) if !exact && (x - y).abs() <= MEASURE_TOLERANCE => {}
                    _ => return false,
                }
            }
            (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
                todo.extend(x.iter().zip(y))
            }
            (Value::Object(x), Value::Object(y)) if x.len() == y.len() => {
                for (key, value) in x {
                    match y.get(key) {
                        Some(other) => todo.push((value, other)),
                        None => return false,
                    }
                }
            }
            (a, b) if a == b => {}
            _ => return false,
        }
    }
    true
}

/// Il documento con le parti numerate nell'ordine in cui il testo le nomina.
///
/// L'ordine è quello di una lettura: il corpo, con le intestazioni e i piè di
/// pagina di ogni sezione e le note e le caselle che i paragrafi mostrano; poi
/// i commenti; poi, in largo, ciò che quelle parti nominano a loro volta. Le
/// parti che nessuno nomina vengono dopo, nell'ordine dei loro id: se il codec
/// ne perde una, i due documenti restano diversi.
pub(crate) fn canonical(mut document: Document) -> Document {
    // I segni dello stile di tabella: li ricalcola chi scrive.
    crate::table_marks::forget(&mut document);
    let order = reference_order(&document);
    let ids: BTreeMap<u32, u32> = order
        .iter()
        .enumerate()
        .map(|(at, old)| (*old, at as u32 + 1))
        .collect();
    // Un riferimento a una parte che non c'è resta distinto da ogni parte che
    // c'è, e uguale a sé stesso nei due documenti.
    let map = |id: u32| {
        ids.get(&id)
            .copied()
            .unwrap_or_else(|| u32::MAX - id.min(u32::MAX / 2))
    };
    let map_set = |set: &mut HeaderSet| {
        for id in [&mut set.default, &mut set.first, &mut set.even]
            .into_iter()
            .flatten()
        {
            *id = map(*id);
        }
    };

    document.objects_mut(
        &|o| matches!(o, InlineObject::NoteRef { .. }) || !o.text_boxes().is_empty(),
        &mut |o| {
            if let InlineObject::NoteRef { id, .. } = o {
                *id = map(*id);
            }
            for id in o.text_box_slots().into_iter().flatten() {
                *id = map(*id);
            }
        },
    );
    // Il markup conservato di un oggetto (un inchiostro, un grafico) nomina le
    // sue relazioni e il suo `wp:docPr`: l'innesto dà a un oggetto nuovo
    // numeri liberi nel file, diversi da quelli che il codec sceglie
    // scrivendo il documento intero. Contano le parti a cui portano, non i
    // numeri.
    document.objects_mut(
        &|o| matches!(o, InlineObject::Graphic { graphic, .. } if graphic.source.is_some()),
        &mut |o| {
            if let InlineObject::Graphic { graphic, .. } = o {
                if let Some(source) = Arc::make_mut(graphic).source.as_mut() {
                    *source = Arc::new(canonical_embedded(source));
                }
            }
        },
    );
    canonical_ink_parts(&mut document);
    for block in document.body.iter_mut() {
        if let Block::Para(paragraph) = &**block {
            if paragraph.section.is_none() {
                continue;
            }
        } else {
            continue;
        }
        if let Block::Para(paragraph) = Arc::make_mut(block) {
            if let Some(section) = paragraph.section.as_deref_mut() {
                map_set(&mut section.headers);
                map_set(&mut section.footers);
            }
        }
    }
    map_set(&mut document.last_section.headers);
    map_set(&mut document.last_section.footers);
    for comment in document.comments.values_mut() {
        comment.part = map(comment.part);
    }
    document.parts = std::mem::take(&mut document.parts)
        .into_iter()
        .map(|(id, mut part)| {
            if let Some(next) = part.body.next.as_mut() {
                *next = map(*next);
            }
            (map(id), part)
        })
        .collect();
    canonical_revisions(&mut document);
    canonical_default_styles(&mut document);
    document
}

/// Lo stile ha l'id inglese del predefinito del suo genere (`Normal`,
/// `DefaultParagraphFont`, `TableNormal`, `NoList`) e nessun altro stile dello
/// stesso genere è predefinito: il codec lo scrive predefinito, con il segno
/// nel modello o senza, perché l'id basta. Il segno non cambia il file.
fn default_by_id(styles: &[wordcraft_doc::Style], style: &wordcraft_doc::Style) -> bool {
    let english = |style: &wordcraft_doc::Style| {
        matches!(
            (style.kind, style.id.as_str()),
            (StyleKind::Paragraph, "Normal")
                | (StyleKind::Character, "DefaultParagraphFont")
                | (StyleKind::Table, "TableNormal")
                | (StyleKind::Numbering, "NoList")
        )
    };
    english(style)
        && !styles
            .iter()
            .any(|other| other.kind == style.kind && other.default && !english(other))
}

/// Toglie il segno di predefinito dove l'id basta ([`default_by_id`]).
fn canonical_default_styles(document: &mut Document) {
    let styles = &document.styles.styles;
    let redundant: Vec<usize> = (styles.iter().enumerate())
        .filter(|(_, style)| style.default && default_by_id(styles, style))
        .map(|(at, _)| at)
        .collect();
    if redundant.is_empty() {
        return;
    }
    let sheet = Arc::make_mut(&mut document.styles);
    for at in redundant {
        sheet.styles[at].default = false;
    }
}

/// Le parti degli inchiostri (InkML, immagine di ripiego) nominate
/// nell'ordine in cui gli inchiostri le usano. Il codec le chiama secondo le
/// parti che trova; l'innesto riusa quella del file coi byte uguali, anche se
/// di un inchiostro tolto, o ne sceglie una libera nel file: lo stesso
/// inchiostro, con le parti chiamate in un altro modo. Lo stesso per il nome
/// dell'immagine di ripiego che l'inchiostro mostra: i byte sono quelli della
/// sua parte.
fn canonical_ink_parts(document: &mut Document) {
    let mut names: BTreeMap<String, String> = BTreeMap::new();
    let mut media: BTreeMap<String, String> = BTreeMap::new();
    document.objects_mut(
        &|o| matches!(o, InlineObject::Graphic { graphic, .. } if graphic.kind == GraphicKind::Ink && graphic.source.is_some()),
        &mut |o| {
            if let InlineObject::Graphic { graphic, .. } = o {
                let graphic = Arc::make_mut(graphic);
                for item in graphic.items.iter_mut() {
                    if let GraphicItem::Image { media: name, .. } = item {
                        let next = format!("\u{1}ink{}.png", media.len());
                        *name = media.entry(name.clone()).or_insert(next).clone();
                    }
                }
                if let Some(source) = graphic.source.as_mut() {
                    for rel in Arc::make_mut(source).refs.iter_mut().filter(|r| !r.external) {
                        let next = format!("\u{1}ink{}", names.len());
                        rel.target = names.entry(rel.target.clone()).or_insert(next).clone();
                    }
                }
            }
        },
    );
    if names.is_empty() {
        return;
    }
    for (old, new) in &names {
        if let Some(part) = document.passthrough.remove(old) {
            document.passthrough.insert(new.clone(), part);
        }
    }
    let key = wordcraft_docx::ink::EMBEDDED_PARTS;
    if let Some(list) = document.passthrough.get(key) {
        let mut lines: Vec<String> = String::from_utf8_lossy(list)
            .lines()
            .map(|line| {
                let mut fields: Vec<&str> = line.split('\t').collect();
                if let Some(new) = fields.get(1).and_then(|name| names.get(*name)) {
                    fields[1] = new;
                }
                fields.join("\t")
            })
            .collect();
        // L'elenco va per nome: rinominate, le righe si rimettono in ordine,
        // le parti prima delle loro relazioni.
        lines.sort_by(|a, b| (!a.starts_with("P\t"), a).cmp(&(!b.starts_with("P\t"), b)));
        document
            .passthrough
            .insert(key.into(), Arc::new(lines.join("\n").into_bytes()));
    }
}

/// Il markup conservato con le relazioni numerate nell'ordine dei suoi
/// riferimenti e l'id del disegno azzerato.
fn canonical_embedded(source: &Embedded) -> Embedded {
    let mut xml = source.xml.clone();
    let mut refs = source.refs.clone();
    // In due passi, perché un nome nuovo non sia preso per uno vecchio.
    for (at, rel) in refs.iter_mut().enumerate() {
        xml = xml.replace(&format!("\"{}\"", rel.id), &format!("\"\u{1}{at}\""));
        rel.id = format!("rel{}", at + 1);
    }
    for at in 0..refs.len() {
        xml = xml.replace(&format!("\"\u{1}{at}\""), &format!("\"rel{}\"", at + 1));
    }
    const DOC_PR: &str = "<wp:docPr id=\"";
    if let Some(start) = xml.find(DOC_PR).map(|at| at + DOC_PR.len()) {
        if let Some(end) = xml[start..].find('"').map(|len| start + len) {
            xml.replace_range(start..end, "0");
        }
    }
    Embedded { xml, refs }
}

/// Le revisioni numerate nell'ordine in cui il testo le usa (il corpo, poi
/// le parti), ciascuna una volta, e senza quelle che nessuno usa più: il
/// codec scrive soltanto quelle usate, e il file riletto le rinumera. Con una
/// modifica di formato tracciata, che le nomina da molti altri posti, il
/// documento resta com'è: si apre soltanto in lettura.
fn canonical_revisions(document: &mut Document) {
    if document
        .revisions
        .iter()
        .any(|revision| revision.kind == RevisionKind::Format)
    {
        return;
    }
    let old = std::mem::take(&mut document.revisions);
    let mut new: Vec<Revision> = Vec::new();
    // Il posto nuovo di ogni revisione già incontrata: i tratti che la nominano
    // sono molti più delle revisioni.
    let mut placed: Vec<Option<u32>> = vec![None; old.len()];
    let mut paragraph = |paragraph: &mut Paragraph| {
        let indices = [&mut paragraph.mark.ins, &mut paragraph.mark.del]
            .into_iter()
            .chain(
                paragraph
                    .runs
                    .iter_mut()
                    .flat_map(|run| [&mut run.props.ins, &mut run.props.del]),
            );
        for index in indices {
            let Some(at) = *index else {
                continue;
            };
            // Un indice senza la sua revisione resta distinto da ognuna.
            let Some(revision) = old.get(at as usize) else {
                *index = Some(u32::MAX - at.min(u32::MAX / 2));
                continue;
            };
            let place = &mut placed[at as usize];
            if place.is_none() {
                let found = new.iter().position(|r| r == revision).unwrap_or_else(|| {
                    new.push(revision.clone());
                    new.len() - 1
                });
                *place = Some(found as u32);
            }
            *index = *place;
        }
    };
    let parts = document
        .parts
        .values_mut()
        .flat_map(|part| part.blocks.iter_mut());
    for block in document.body.iter_mut().chain(parts) {
        each_paragraph_mut(Arc::make_mut(block), &mut paragraph);
    }
    document.revisions = new;
}

/// Le revisioni tracciate fuori dal corpo (note, intestazioni, commenti,
/// caselle di testo): la superficie non le mostra.
pub(crate) fn revisions_outside_body(document: &Document) -> bool {
    let mut found = false;
    for part in document.parts.values() {
        for block in &part.blocks {
            each_paragraph(block, &mut |paragraph| {
                found |= paragraph.mark.ins.is_some()
                    || paragraph.mark.del.is_some()
                    || paragraph
                        .runs
                        .iter()
                        .any(|run| run.props.ins.is_some() || run.props.del.is_some());
            });
        }
    }
    found
}

/// Gli id delle parti nell'ordine canonico: ciascuno una volta.
fn reference_order(document: &Document) -> Vec<u32> {
    let mut order = referenced(document);
    let mut seen: std::collections::BTreeSet<u32> = order.iter().copied().collect();
    for id in document.parts.keys() {
        if seen.insert(*id) {
            order.push(*id);
        }
    }
    order
}

/// Gli id delle parti che il documento nomina, nell'ordine di una lettura:
/// il corpo con le sue sezioni, le intestazioni dell'ultima, i commenti, poi
/// in largo ciò che quelle parti nominano a loro volta.
pub(crate) fn referenced(document: &Document) -> Vec<u32> {
    let mut order: Vec<u32> = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    let mut push = |id: u32, order: &mut Vec<u32>| {
        if document.parts.contains_key(&id) && seen.insert(id) {
            order.push(id);
        }
    };
    let sets = |set: &HeaderSet| [set.default, set.first, set.even].into_iter().flatten();

    for block in &document.body {
        each_paragraph(block, &mut |paragraph| {
            if let Some(section) = paragraph.section.as_deref() {
                for id in sets(&section.headers).chain(sets(&section.footers)) {
                    push(id, &mut order);
                }
            }
            for id in shown(paragraph) {
                push(id, &mut order);
            }
        });
    }
    for id in sets(&document.last_section.headers).chain(sets(&document.last_section.footers)) {
        push(id, &mut order);
    }
    for comment in document.comments.values() {
        push(comment.part, &mut order);
    }
    // In largo: ogni parte trovata può nominarne altre.
    let mut at = 0;
    while let Some(id) = order.get(at).copied() {
        at += 1;
        let Some(part) = document.parts.get(&id) else {
            continue;
        };
        let mut found = Vec::new();
        for block in &part.blocks {
            each_paragraph(block, &mut |paragraph| found.extend(shown(paragraph)));
        }
        found.extend(part.body.next);
        for id in found {
            push(id, &mut order);
        }
    }
    order
}

/// Le parti che un paragrafo mostra: le note e le caselle di testo.
pub(crate) fn shown(paragraph: &Paragraph) -> Vec<u32> {
    paragraph
        .objects
        .iter()
        .flat_map(|object| match object {
            InlineObject::NoteRef { id, .. } => vec![*id],
            object => object.text_boxes(),
        })
        .collect()
}

/// Ogni paragrafo di un blocco, in ordine di documento, per quanto annidate
/// siano le tabelle: una pila al posto della ricorsione.
pub(crate) fn each_paragraph<'a>(block: &'a Block, f: &mut dyn FnMut(&'a Paragraph)) {
    let mut todo = vec![block];
    while let Some(block) = todo.pop() {
        match block {
            Block::Para(paragraph) => f(paragraph),
            Block::Table(table) => {
                let cells = table
                    .rows
                    .iter()
                    .rev()
                    .flat_map(|row| row.cells.iter().rev());
                todo.extend(
                    cells
                        .flat_map(|cell| cell.blocks.iter().rev())
                        .map(|b| &**b),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wordcraft_doc::{CharProps, PartKind};

    fn para(text: &str) -> Vec<Arc<Block>> {
        vec![Arc::new(Block::Para(Paragraph::with_text(
            text,
            CharProps::default(),
        )))]
    }

    /// Rilievo della seconda lettura: la versione di prima scendeva due volte
    /// in ogni cella, e 24 tabelle annidate (il limite del lettore) costavano
    /// 2^24 discese.
    #[test]
    fn nested_tables_lose_the_reread_zero_margins_in_one_pass() {
        fn nest(depth: usize, margins: Option<[f32; 4]>) -> Vec<Arc<Block>> {
            let mut blocks = para("dentro");
            for _ in 0..depth {
                let mut table = Table::new(1, 1, 100.0);
                table.props.cell_margins = margins;
                table.rows[0].cells[0].blocks = blocks;
                blocks = vec![Arc::new(Block::Table(table))];
            }
            blocks
        }
        let wanted = nest(24, None);
        let mut reread = nest(24, Some([0.0; 4]));
        let started = std::time::Instant::now();
        unset_reread_zero_margins(&wordcraft_doc::StyleSheet::default(), &wanted, &mut reread);
        assert_eq!(reread, wanted);
        assert!(
            started.elapsed() < std::time::Duration::from_secs(2),
            "{:?}",
            started.elapsed()
        );
        // Soltanto la tabella più interna senza margini: le esterne li hanno
        // da entrambe le parti e restano, la interna li perde.
        let inner = |margins: Option<[f32; 4]>| {
            let mut table = Table::new(1, 1, 100.0);
            table.props.cell_margins = margins;
            table.rows[0].cells[0].blocks = para("dentro");
            let mut blocks = vec![Arc::new(Block::Table(table))];
            for _ in 0..24 {
                let mut table = Table::new(1, 1, 100.0);
                table.props.cell_margins = Some([5.0; 4]);
                table.rows[0].cells[0].blocks = blocks;
                blocks = vec![Arc::new(Block::Table(table))];
            }
            blocks
        };
        let wanted = inner(None);
        let mut reread = inner(Some([0.0; 4]));
        let untouched = inner(Some([0.0; 4]));
        unset_reread_zero_margins(&wordcraft_doc::StyleSheet::default(), &wanted, &mut reread);
        assert_eq!(reread, wanted);
        // Una tabella che non cambia non si copia.
        let mut same = untouched.clone();
        unset_reread_zero_margins(&wordcraft_doc::StyleSheet::default(), &untouched, &mut same);
        assert!(Arc::ptr_eq(&same[0], &untouched[0]));
    }

    #[test]
    fn a_lost_relation_of_the_document_font_table_is_not_hidden() {
        let with = |relation: &str| {
            let mut document = Document::from_text("corpo");
            document.passthrough.insert(
                FONT_TABLE_PART.to_string(),
                Arc::new(b"<w:fonts/>".to_vec()),
            );
            let manifest = format!("P\t{FONT_TABLE_PART}\tapplication/xml\n{relation}");
            document
                .passthrough
                .insert(EMBEDDED_PARTS.to_string(), Arc::new(manifest.into_bytes()));
            document
        };
        let wanted = with("R\tword/fontTable.xml\trId1\tfont\tfonts/font1.odttf\n");
        assert!(reads_back(&wanted, &wanted));
        let renumbered = with("R\tword/fontTable.xml\trId2\tfont\tfonts/font1.odttf\n");
        assert!(!reads_back(&wanted, &renumbered));
        assert!(!reads_back(&wanted, &with("")));
    }

    /// Un documento senza stile di tabella predefinito, come i file in cui il
    /// lettore dà margini zero alle tabelle.
    fn without_table_styles(text: &str) -> Document {
        let mut document = Document::from_text(text);
        Arc::make_mut(&mut document.styles)
            .styles
            .retain(|style| style.kind != StyleKind::Table);
        document
    }

    /// Con uno stile di tabella predefinito, o con uno stile della tabella che
    /// dà i margini, il lettore non li azzera: uno zero riletto è un cambio.
    #[test]
    fn reread_zero_margins_count_where_the_reader_would_not_give_them() {
        let table_doc = |mut wanted: Document| {
            let mut table = Table::new(1, 1, 100.0);
            table.rows[0].cells[0].blocks = para("cella");
            wanted.body.push(Arc::new(Block::Table(table)));
            let mut reread = wanted.clone();
            let Block::Table(got) = Arc::make_mut(reread.body.last_mut().unwrap()) else {
                unreachable!()
            };
            got.props.cell_margins = Some([0.0; 4]);
            (wanted, reread)
        };
        let (wanted, reread) = table_doc(without_table_styles("corpo"));
        assert!(reads_back(&wanted, &reread), "gli zeri del lettore");
        let (wanted, reread) = table_doc(Document::from_text("corpo"));
        assert!(
            !reads_back(&wanted, &reread),
            "con `TableNormal` lo zero è scritto"
        );
        // Un innesto tiene `word/styles.xml` del file com'era, che può non
        // avere uno stile di tabella predefinito anche se il modello ha
        // `TableNormal`: lo zero su una tabella nuova senza margini è del
        // lettore, e il salvataggio non si rifiuta.
        assert!(
            reads_back_grafted(&wanted, &reread),
            "l'innesto rilegge con gli stili del file"
        );
        let mut styled = without_table_styles("corpo");
        let style = wordcraft_doc::Style {
            id: "Griglia".into(),
            name: "Griglia".into(),
            kind: StyleKind::Table,
            table: Some(wordcraft_doc::styles::TableStyleParts {
                cell_margins: Some([5.4, 0.0, 5.4, 0.0]),
                ..Default::default()
            }),
            ..Default::default()
        };
        Arc::make_mut(&mut styled.styles).styles.push(style);
        let (mut wanted, mut reread) = table_doc(styled);
        for document in [&mut wanted, &mut reread] {
            let Block::Table(table) = Arc::make_mut(document.body.last_mut().unwrap()) else {
                unreachable!()
            };
            table.props.style = Some("Griglia".into());
        }
        assert!(!reads_back(&wanted, &reread), "lo stile dà i margini");
    }

    #[test]
    fn a_table_in_a_header_loses_the_reread_zero_margins_too() {
        let mut wanted = without_table_styles("corpo");
        let mut table = Table::new(1, 1, 100.0);
        table.rows[0].cells[0].blocks = para("cella");
        let h = wanted.add_part(PartKind::Header, vec![Arc::new(Block::Table(table))]);
        wanted.last_section.headers.default = Some(h);
        let mut reread = wanted.clone();
        let Block::Table(got) = Arc::make_mut(&mut reread.parts.get_mut(&h).unwrap().blocks[0])
        else {
            unreachable!()
        };
        got.props.cell_margins = Some([0.0; 4]);
        assert!(reads_back(&wanted, &reread));
    }

    #[test]
    fn parts_renumbered_by_the_codec_are_the_same_document() {
        let mut a = Document::from_text("corpo");
        let h = a.add_part(PartKind::Header, para("testa"));
        let f = a.add_part(PartKind::Footer, para("piede"));
        a.last_section.headers.default = Some(h);
        a.last_section.footers.default = Some(f);
        // Lo stesso documento con gli id scambiati.
        let mut b = Document::from_text("corpo");
        let f2 = b.add_part(PartKind::Footer, para("piede"));
        let h2 = b.add_part(PartKind::Header, para("testa"));
        b.last_section.headers.default = Some(h2);
        b.last_section.footers.default = Some(f2);
        assert_ne!(a, b);
        assert_eq!(canonical(a.clone()), canonical(b));
        assert!(reads_back(&a, &a));
    }

    #[test]
    fn a_lost_or_changed_part_is_not() {
        let mut a = Document::from_text("corpo");
        let h = a.add_part(PartKind::Header, para("testa"));
        a.last_section.headers.default = Some(h);
        a.add_part(PartKind::Footnote, para("una nota che nessuno mostra"));
        let mut lost = a.clone();
        lost.parts.retain(|_, p| p.kind != PartKind::Footnote);
        assert!(!reads_back(&a, &lost));
        let mut changed = a.clone();
        changed.parts.get_mut(&h).unwrap().blocks = para("un'altra testa");
        assert!(!reads_back(&a, &changed));
    }

    #[test]
    fn a_measure_reread_in_its_last_digit_is_the_same_but_a_real_change_is_not() {
        use serde_json::json;
        assert!(close(
            &json!({"h": 25.544922, "n": 3}),
            &json!({"h": 25.55, "n": 3})
        ));
        assert!(!close(&json!({"h": 25.5}), &json!({"h": 25.6})));
        // Un intero non è una misura arrotondata: resta esatto.
        assert!(!close(&json!({"n": 3}), &json!({"n": 3.01})));
        assert!(!close(&json!({"s": "a"}), &json!({"s": "b"})));
        assert!(!close(&json!([1.0, 2.0]), &json!([1.0])));
    }

    #[test]
    fn the_settings_snapshot_must_keep_what_the_model_does_not_hold() {
        let orig =
            br#"<w:settings xmlns:w="w"><w:rsids><w:rsidRoot w:val="1"/></w:rsids></w:settings>"#;
        let mut a = Document::from_text("corpo");
        a.passthrough
            .insert(SETTINGS_ORIG.into(), Arc::new(orig.to_vec()));
        let mut merged = a.clone();
        merged.passthrough.insert(
            SETTINGS_ORIG.into(),
            Arc::new(br#"<w:settings xmlns:w="w"><w:zoom w:percent="100"/><w:rsids><w:rsidRoot w:val="1"/></w:rsids></w:settings>"#.to_vec()),
        );
        assert!(reads_back(&a, &merged));
        let mut gone = a.clone();
        gone.passthrough.remove(SETTINGS_ORIG);
        assert!(!reads_back(&a, &gone));
    }

    /// Ciò che il codec mette di suo se ne va dal pacchetto riletto, e una
    /// modifica resta: un'impostazione persa, un segno di predefinito che
    /// cambia davvero lo stile, una tabella dei caratteri che il file aveva.
    #[test]
    fn what_the_codec_invents_is_forgotten_and_a_change_stays() {
        let settings = |inner: &str| {
            let xml = format!(r#"<w:settings xmlns:w="w">{inner}</w:settings>"#);
            Arc::new(xml.into_bytes())
        };
        let mark = |document: &mut Document, id: &str, default: bool| {
            let sheet = Arc::make_mut(&mut document.styles);
            let style = sheet.styles.iter_mut().find(|s| s.id == id).unwrap();
            style.default = default;
        };
        let mut file = Document::from_text("corpo");
        file.passthrough
            .insert(SETTINGS_ORIG.into(), settings(r#"<w:rsids/>"#));
        mark(&mut file, "Normal", true);

        let mut package = file.clone();
        package.passthrough.insert(
            SETTINGS_ORIG.into(),
            settings(r#"<w:zoom w:percent="100"/><w:rsids/>"#),
        );
        package
            .passthrough
            .insert(FONT_TABLE_PART.into(), Arc::new(b"<w:fonts/>".to_vec()));
        package.passthrough.insert(
            EMBEDDED_PARTS.into(),
            Arc::new(format!("P\t{FONT_TABLE_PART}\tapplication/xml\n").into_bytes()),
        );
        package.settings.roman_fonts = vec!["Georgia".into()];
        mark(&mut package, "Normal", false);
        let (foot, end) = written_separators().unwrap();
        package.footnote_separators = foot.clone();
        package.endnote_separators = end.clone();
        assert!(!same(&file, &package));
        forget_invented(&file, &mut package);
        // Uguali campo per campo: chi guarda quali parti sono cambiate
        // confronta i modelli così come sono.
        assert_eq!(package, file);

        // Un'impostazione che il modello non tiene, persa, resta una differenza.
        let mut lost = file.clone();
        lost.passthrough.insert(
            SETTINGS_ORIG.into(),
            settings(r#"<w:zoom w:percent="100"/>"#),
        );
        forget_invented(&file, &mut lost);
        assert!(!same(&file, &lost));

        // Con un altro predefinito del suo genere, il segno di `Normal` conta.
        let mut other = file.clone();
        mark(&mut other, "Normal", false);
        mark(&mut other, "Heading1", true);
        let before = other.clone();
        forget_invented(&file, &mut other);
        assert_eq!(other, before);

        // La tabella dei caratteri del file non è del codec.
        let mut with_table = file.clone();
        with_table
            .passthrough
            .insert(FONT_TABLE_PART.into(), Arc::new(b"<w:fonts/>".to_vec()));
        let mut changed = with_table.clone();
        changed.passthrough.insert(
            FONT_TABLE_PART.into(),
            Arc::new(b"<w:fonts w:x=\"1\"/>".to_vec()),
        );
        forget_invented(&with_table, &mut changed);
        assert!(!same(&with_table, &changed));
    }

    /// Rilievo della seconda lettura: il codec rinumera le relazioni della
    /// stampa unione salvando, e un documento con una fonte in `rId5` si
    /// apriva in sola lettura. Contano tipo e destinazione delle fonti.
    #[test]
    fn mail_merge_sources_count_not_their_numbers() {
        const SOURCE: &str =
            "http://schemas.openxmlformats.org/officeDocument/2006/relationships/mailMergeSource";
        let rels = |id: &str, target: &str, extra: &str| {
            Arc::new(format!(
                r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="{id}" Type="{SOURCE}" Target="{target}" TargetMode="External"/>{extra}</Relationships>"#
            ).into_bytes())
        };
        let template = r#"<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="Normal.dotm" TargetMode="External"/>"#;
        let mut a = Document::from_text("corpo");
        a.passthrough.insert(
            MAIL_MERGE_RELS.into(),
            rels("rId5", "file:///indirizzi.xlsx", template),
        );
        let mut b = a.clone();
        b.passthrough.insert(
            MAIL_MERGE_RELS.into(),
            rels("rId1", "file:///indirizzi.xlsx", ""),
        );
        assert!(reads_back(&a, &b));
        let mut moved = a.clone();
        moved.passthrough.insert(
            MAIL_MERGE_RELS.into(),
            rels("rId1", "file:///altro.xlsx", ""),
        );
        assert!(!reads_back(&a, &moved));
        let mut gone = a.clone();
        gone.passthrough.remove(MAIL_MERGE_RELS);
        assert!(!reads_back(&a, &gone));
        // Due relazioni verso la stessa fonte, che il codec scrive come una.
        let twice = format!(
            r#"<Relationship Id="rId2" Type="{SOURCE}" Target="file:///indirizzi.xlsx" TargetMode="External"/>"#
        );
        let mut doubled = a.clone();
        doubled.passthrough.insert(
            MAIL_MERGE_RELS.into(),
            rels("rId1", "file:///indirizzi.xlsx", &twice),
        );
        assert!(reads_back(&doubled, &b));
    }
}
