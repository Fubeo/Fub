//! `note.extract`: la selezione portata in una nota nuova.

use super::*;

use fub_abi::command::{AppliedStep, Reversal, WritePlan};
use fub_abi::model::Span;

use crate::carried::{
    backlinkers, carried_links, read, request_of, retarget, Arrival, Names, Read,
};
use crate::footnotes::{joined, Carried, Taken};
use crate::source_lines::{closed_with, closer_of};

/// Estrae la selezione in una nota nuova (P05.5): prima si crea e si verifica
/// la destinazione, poi si sostituisce la selezione con un link/embed via
/// edit CAS. **Mai il contrario**: la sorgente non si tocca prima che la
/// destinazione sia sicura. Se la sostituzione fallisce, la nota creata va
/// nel cestino (compensazione) e l'errore torna a chi chiama — nessuna mezza
/// estrazione silenziosa. Undo: inverso degli edit + cestino della nota.
///
/// Col testo vanno le note a piè di pagina che richiama, e i link seguono ciò
/// che si sposta: quelli del testo restano validi nella nota nuova, quelli di
/// tutte le altre note verso un titolo o un blocco estratto portano a lei.
pub(super) fn extract(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let view_context = host
        .active_context()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    let from = view_context
        .doc
        .clone()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    // La selezione diventa il corpo di una nota e al suo posto va un link:
    // tutte e due le cose hanno senso solo in un sorgente in prosa, e il link
    // lo scrive il suo formato. Si chiede prima delle coordinate: le carte
    // scelte in una tela arrivano senza, e il motivo vero è il formato.
    crate::formats::require(host, &from, fub_abi::options::source::PROSE)?;
    let selections = view_context
        .selections
        .as_ref()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_DIRTY)))?;
    let placed = selections
        .placed()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_DIRTY)))?;
    if !placed.secondary.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_MULTI_SELECTION)));
    }
    let primary = &placed.primary;
    if primary.text.trim().is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_EMPTY_SELECTION)));
    }
    let selected = primary.text.clone();
    let span = primary.span;
    let name = args
        .text(NAME)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| slug_from_text(&selected))
        .unwrap_or_else(|| names::untitled(host));
    let id = super::create::new_note(host, &name)?;
    // The session supplied the span and text. A stale context must not replace
    // some other bytes even if the file itself has a valid current revision.
    let original = read(host, &from)?;
    if original.source.get(span.start..span.end) != Some(selected.as_str()) {
        return Err(PluginError::Conflict(Text::message(
            E_STALE_SELECTION,
            vec![Arg::text(A_DOC, from.as_str())],
        )));
    }
    // Un nome che non sta in un link (`Nota [bozza]`) si rifiuta prima di
    // creare la nota: l'anteprima non promette ciò che «Applica» disferebbe.
    // Il link vero si scrive dopo, quando il vault conosce la nota.
    if !leaves_nothing(&args) {
        link_to(&args, host, &from, id.page_name())?;
    }
    let summary = Text::message(
        P_EXTRACT,
        vec![
            Arg::text(A_DOC, id.as_str()),
            Arg::text(FROM, from.as_str()),
        ],
    );
    // Il modello si legge anche per l'anteprima: uno che manca si dice prima
    // di «Applica».
    let template = args.text(TEMPLATE).map(str::trim).filter(|s| !s.is_empty());
    let (grezzo, taken) = match template {
        Some(tpl) => {
            let doc = DocId::new(with_extension(host, tpl)?);
            let text = read_template(host, &doc)?;
            // Le note a piè di pagina del modello stanno già nella nota nuova.
            (Some(text), Taken::of(&read(host, &doc)?))
        }
        None => (None, Taken::default()),
    };
    let leaving = Leaving::of(original, span, &taken);
    for part in std::iter::once(&span).chain(&leaving.notes.brought) {
        check_relative_assets(host, &from, &id, Some(*part))?;
    }
    if mode.is_dry_run() {
        let reference = foreseen_reference(host, &id)?;
        let edits = leaving.edits(&args, host, &from, &id, &reference)?;
        return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(
            CommandPlan::of_edits(summary, edits)
                .with_doc(from)
                .with_doc(id),
        )));
    }
    // 1. La destinazione: corpo = selezione, avvolta dal template se detto.
    let (carried, definitions) = leaving.text(host, &from, &id)?;
    // Un blocco lasciato aperto in fondo alla selezione si chiude se gli va
    // dietro altro: il resto del modello, o le note a piè di pagina.
    let carried = match leaving.closer() {
        Some(closer) if grezzo.is_some() || !definitions.is_empty() => {
            closed_with(&carried, &closer, text_policy::line_break(&carried))
        }
        _ => carried,
    };
    let body = match grezzo {
        Some(grezzo) => {
            let ctx = context(host)?;
            // Il segno si cerca nel modello, non in ciò che ne esce: il titolo
            // può contenere `{{selection}}` come testo.
            let mark = mark_for(&grezzo);
            let marked = grezzo.replace(SELECTION, &mark);
            wrap_selection(
                expand_full(&marked, &file_name(&id), &ctx, host)?,
                &mark,
                &carried,
            )
        }
        None => carried,
    };
    let body = with_definitions(body, &definitions);
    host.create_document(&id, &body)?;
    // 2. La sorgente, solo a destinazione sicura: la selezione diventa link.
    // Il link si scrive adesso che la nota c'è: solo così il vault sa dire se
    // il suo nome porta a lei o a un'omonima di un'altra cartella.
    let written = crate::formats::link_reference(host, &id)
        .and_then(|reference| leaving.edits(&args, host, &from, &id, &reference))
        .and_then(|edits| {
            let plan = edits
                .into_iter()
                .fold(WritePlan::new(), |plan, e| plan.edit(e.doc, e.edit));
            plan.apply(host).map_err(PluginError::from)
        });
    let applied = match written {
        Ok(applied) => applied,
        Err(and) => return Err(compensate_extract(host, &id, and)),
    };
    // 3. Il segno di modello si toglie a sorgente sistemata: se questa
    // rifiutava, la nota nuova se ne andava e non c'era niente da pulire.
    let failed = if template.is_some() {
        strip_marks(host, &id)
    } else {
        Vec::new()
    };
    let mut undo = applied.undo(
        Text::message(
            U_EXTRACT,
            vec![
                Arg::text(A_DOC, id.as_str()),
                Arg::text(FROM, from.as_str()),
            ],
        ),
        // Il piano ha solo modifiche: niente da cestinare o rinominare.
        |reversal| match reversal {
            Reversal::Trash { doc } | Reversal::Rename { from: doc, .. } => trash_step(doc),
        },
    );
    undo.steps.push(trash_step(&id));
    let from_label = Arg::text(FROM, from.as_str());
    // Si mostra il posto della selezione, non la prima delle modifiche.
    let place = applied.steps.iter().find_map(|step| match step {
        AppliedStep::Edited { doc, report } if *doc == from => {
            report.applied.iter().find(|edit| edit.replaced == selected)
        }
        _ => None,
    });
    let effect = match place {
        Some(edit) => CommandEffect::Reveal {
            doc: from,
            span: edit.span,
        },
        None => CommandEffect::Done,
    };
    Ok(CommandOutcome::notify(Text::message(
        D_EXTRACT,
        vec![Arg::text(A_DOC, id.as_str()), from_label],
    ))
    .undoable(undo)
    .partially(super::create::unmark_partial(failed))
    .with_effect(effect))
}

/// Il testo che lascia la nota, e ciò che si sposta con lui.
struct Leaving {
    read: Read,
    span: Span,
    notes: Carried,
    names: Names,
}

impl Leaving {
    fn of(read: Read, span: Span, taken: &Taken) -> Self {
        let notes = Carried::of(&read, (span.start, span.end), taken);
        let mut names = Names::of(&read.model, span.start, span.end);
        for gone in &notes.leaving {
            names.add(&read.model, gone.start, gone.end);
        }
        Leaving {
            read,
            span,
            notes,
            names,
        }
    }

    /// La selezione com'è nella nota nuova, e le definizioni delle note a piè
    /// di pagina da mettere in fondo.
    fn text(
        &self,
        host: &dyn HostApi,
        from: &DocId,
        id: &DocId,
    ) -> Result<(String, String), PluginError> {
        // Una nota nuova con lo stesso nome renderebbe ambiguo il nome solo.
        let source = if id.page_name() == from.page_name() {
            without_extension(from)
        } else {
            crate::formats::link_reference(host, from)?
        };
        let part = |span: Span| {
            carried_links(
                host,
                from,
                &self.read,
                (span.start, span.end),
                &self.names,
                &source,
                // Ciò che si sposta sta nella stessa nota di chi lo nomina.
                &Arrival {
                    doc: id,
                    page: "",
                    copy: false,
                },
                self.notes.renames(),
            )
        };
        let definitions = self
            .notes
            .brought
            .iter()
            .map(|span| part(*span))
            .collect::<Result<Vec<_>, _>>()?;
        let eol = text_policy::line_break(&self.read.source);
        Ok((part(self.span)?, definitions.join(&eol.repeat(2))))
    }

    /// La riga che chiude l'ultimo blocco della selezione, se è rimasto aperto.
    fn closer(&self) -> Option<String> {
        let (start, end) = (self.span.start, self.span.end);
        closer_of(&self.read.source, &self.read.model.body, start, end)
    }

    /// Le modifiche alle note che restano: al posto della selezione il link (o
    /// l'embed, o niente), le note a piè di pagina che se ne vanno con lei, e i
    /// link, di questa nota e delle altre, verso ciò che si è spostato.
    fn edits(
        &self,
        args: &Args<'_>,
        host: &dyn HostApi,
        from: &DocId,
        id: &DocId,
        reference: &str,
    ) -> Result<Vec<PlannedEdit>, PluginError> {
        let source = &self.read.source;
        let (start, end) = (self.span.start, self.span.end);
        let mut edits = vec![TextEdit::replace(
            self.span,
            self.in_place(args, host, from, reference)?,
        )];
        edits.extend(
            joined(self.notes.lines_leaving(source, (start, end)))
                .into_iter()
                .map(|(from, to)| TextEdit::delete(Span::new(from, to))),
        );
        if self.names.is_empty() {
            let request = request_of(self.read.revision.clone(), edits);
            return Ok(vec![PlannedEdit::new(from.clone(), request)]);
        }
        let arrival = Arrival {
            doc: id,
            page: reference,
            copy: false,
        };
        let mut moved = self.notes.leaving.clone();
        moved.push(self.span);
        edits.extend(retarget(
            host,
            from,
            &self.read,
            from,
            &self.names,
            &arrival,
            &moved,
        )?);
        let request = request_of(self.read.revision.clone(), edits);
        let mut out = vec![PlannedEdit::new(from.clone(), request)];
        for linking in backlinkers(host, from)? {
            if linking == *from
                || linking == *id
                || !crate::formats::understands(host, &linking, fub_abi::options::source::PROSE)
            {
                continue;
            }
            let other = read(host, &linking)?;
            let edits = retarget(host, &linking, &other, from, &self.names, &arrival, &[])?;
            if !edits.is_empty() {
                out.push(PlannedEdit::new(linking, request_of(other.revision, edits)));
            }
        }
        Ok(out)
    }

    /// Ciò che prende il posto della selezione: un link o un embed, o niente.
    /// «Niente» toglie la selezione e basta: il testo vive nella nota nuova, e
    /// l'annullamento lo rimette dov'era come per gli altri due.
    fn in_place(
        &self,
        args: &Args<'_>,
        host: &dyn HostApi,
        from: &DocId,
        reference: &str,
    ) -> Result<String, PluginError> {
        let source = &self.read.source;
        let selected = &source[self.span.start..self.span.end];
        let mut out = String::new();
        if !leaves_nothing(args) {
            // Gli a capo ai bordi della selezione restano dove sono: senza, il
            // link si attaccherebbe alla riga accanto.
            let breaks = |c: char| c == '\n' || c == '\r';
            let head = selected.len() - selected.trim_start_matches(breaks).len();
            out.push_str(&selected[..head]);
            out.push_str(&link_to(args, host, from, reference)?);
            out.push_str(&selected[selected.trim_end_matches(breaks).len()..]);
        }
        // Una nota a piè di pagina scritta nella selezione e richiamata anche da
        // ciò che resta sta in tutte e due le note.
        let eol = text_policy::line_break(source);
        for (n, span) in self.notes.kept.iter().enumerate() {
            let at_line_start = self.span.start == 0 || source[..self.span.start].ends_with('\n');
            if n > 0 || !out.is_empty() || !at_line_start {
                out.truncate(out.trim_end().len());
                out.push_str(&eol.repeat(2));
            }
            out.push_str(&source[span.start..span.end]);
        }
        if !self.notes.kept.is_empty() && selected.ends_with('\n') {
            out.push_str(eol);
        }
        Ok(out)
    }
}

/// Le definizioni in fondo a `body`, dopo una riga vuota.
fn with_definitions(body: String, definitions: &str) -> String {
    if definitions.is_empty() {
        return body;
    }
    let eol = text_policy::line_break(&body);
    let gap = if body.contains('\n') {
        eol.repeat(2)
    } else {
        text_policy::line_break(definitions).repeat(2)
    };
    format!("{}{gap}{definitions}", body.trim_end())
}

/// Come un link nominerà `id`, che ancora non c'è: il nome della pagina se
/// oggi non porta a nessun'altra nota, altrimenti il percorso.
fn foreseen_reference(host: &dyn HostApi, id: &DocId) -> Result<String, PluginError> {
    let taken = match host.query_index(IndexQuery::Resolve {
        target: LinkTarget::wiki(id.page_name()),
        from: None,
    }) {
        Ok(IndexResult::Resolved(found)) => found.is_some(),
        Ok(_) => false,
        Err(PluginError::Unserved(_)) => return crate::formats::link_reference(host, id),
        Err(error) => return Err(error),
    };
    Ok(if taken {
        without_extension(id)
    } else {
        id.page_name().to_string()
    })
}

fn without_extension(doc: &DocId) -> String {
    let path = doc.as_str();
    path.rsplit_once('.')
        .map_or(path, |(stem, _)| stem)
        .to_string()
}

fn trash_step(doc: &DocId) -> UndoStep {
    UndoStep::Command {
        command: TRASH.into(),
        args: serde_json::json!({ "doc": doc.as_str() }),
    }
}

fn replace_of<'a>(args: &'a Args<'_>) -> &'a str {
    args.text(REPLACE).unwrap_or("link").trim()
}

fn leaves_nothing(args: &Args<'_>) -> bool {
    replace_of(args) == "none"
}

/// Il link, o l'embed, a `reference` nella grammatica di `from`.
fn link_to(
    args: &Args<'_>,
    host: &dyn HostApi,
    from: &DocId,
    reference: &str,
) -> Result<String, PluginError> {
    crate::formats::link_text(
        host,
        from,
        &crate::formats::wikilink(reference, None, replace_of(args) == "embed"),
    )
}

/// Dove un template vuole la selezione.
const SELECTION: &str = "{{selection}}";

/// Ciò che sta al posto di [`SELECTION`] mentre gli altri segnaposto si
/// espandono: caratteri che il nome di una nota non può avere, in una sequenza
/// che il modello non contiene già.
fn mark_for(template: &str) -> String {
    let mut n = 0usize;
    loop {
        let mark = format!("\0{n}\u{1}");
        if !template.contains(&mark) {
            return mark;
        }
        n += 1;
    }
}

/// Il corpo della nota estratta da un template: la selezione dove il template
/// ha il suo segno (`mark`), altrimenti in coda al suo testo dopo una riga vuota,
/// con i terminatori di riga del template.
///
/// La sorgente toglie la selezione in ogni caso (al suo posto un link, un
/// embed o niente), quindi un template che non la colloca non può lasciarla
/// fuori: il testo non starebbe più da nessuna parte (difetto I21).
fn wrap_selection(expanded: String, mark: &str, selected: &str) -> String {
    if expanded.contains(mark) {
        return expanded.replace(mark, selected);
    }
    if expanded.is_empty() {
        return selected.to_string();
    }
    let eol = if expanded.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let gap = if expanded.ends_with(&eol.repeat(2)) {
        String::new()
    } else if expanded.ends_with('\n') {
        eol.to_string()
    } else {
        eol.repeat(2)
    };
    format!("{expanded}{gap}{selected}")
}

fn compensate_extract(
    host: &mut dyn HostApi,
    created: &DocId,
    failure: PluginError,
) -> PluginError {
    match host.trash_document(created) {
        Ok(_) => failure,
        Err(cleanup) => PluginError::Conflict(Text::message(
            E_EXTRACT_CLEANUP,
            vec![
                Arg::text("reason", failure.to_string()),
                Arg::text(A_DOC, created.as_str()),
                Arg::text("cleanup", cleanup.to_string()),
            ],
        )),
    }
}

/// Un titolo dalla selezione: prima riga non vuota, troncata a 60 caratteri,
/// senza caratteri vietati nei path o in un link (`# Titolo`, `[[Nota]]`) né
/// punti ai bordi: in testa nasconderebbero la nota, in coda Windows li toglie.
/// `None` se non ne esce un nome valido.
fn slug_from_text(text: &str) -> Option<String> {
    let first = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let clean: String = first
        .chars()
        .take(60)
        .map(|c| {
            if RESERVED_CHARS.contains(&c) || "#[]^".contains(c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let words = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let edge = |c: char| c == '.' || c.is_whitespace();
    let name = words.trim_matches(edge);
    (!name.is_empty() && check_name(name, Naming::New).is_ok()).then(|| name.to_string())
}

/// Relative paths cannot be transplanted to another directory without rewriting
/// their link syntax. Reject before either note is mutated; absolute vault paths
/// and external URLs retain their meaning. A plain link is rejected only when it
/// reaches something now and would reach something else, or nothing, from
/// `target`: a link that is already broken, or that `target` still follows to
/// the same file, does not stop the gesture.
pub(super) fn check_relative_assets(
    host: &dyn HostApi,
    source: &DocId,
    target: &DocId,
    selected: Option<fub_abi::model::Span>,
) -> Result<(), PluginError> {
    if source.as_str().rsplit_once('/').map(|(dir, _)| dir)
        == target.as_str().rsplit_once('/').map(|(dir, _)| dir)
    {
        return Ok(());
    }
    let model = host.read_model(source)?;
    for link in model.links {
        let inside =
            selected.is_none_or(|span| link.span.start >= span.start && link.span.end <= span.end);
        if !inside
            || !matches!(&link.target, LinkTarget::Path(path) if !path.starts_with('/'))
            || (!link.embed && link.target.names_host())
        {
            continue;
        }
        if link.embed || leads_elsewhere(host, &link.target, source, target)? {
            return Err(PluginError::Conflict(Text::message(
                E_ASSET_MOVE,
                vec![Arg::text(A_DOC, source.as_str())],
            )));
        }
    }
    Ok(())
}

/// Scritto in `target` invece che in `source`, il link porta altrove?
fn leads_elsewhere(
    host: &dyn HostApi,
    link: &LinkTarget,
    source: &DocId,
    target: &DocId,
) -> Result<bool, PluginError> {
    let reached = |from: &DocId| match host.query_index(IndexQuery::Resolve {
        target: link.clone(),
        from: Some(from.clone()),
    }) {
        Ok(IndexResult::Resolved(found)) => Ok(found.map(|found| found.doc)),
        // Un host che non sa risolvere non ferma il gesto.
        Ok(_) | Err(PluginError::Unserved(_)) => Ok(None),
        Err(error) => Err(error),
    };
    let now = reached(source)?;
    Ok(now.is_some() && now != reached(target)?)
}
