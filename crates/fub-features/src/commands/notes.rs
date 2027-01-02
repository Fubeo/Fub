//! I comandi strutturali sulle note: creare, duplicare, rinominare, pagine di
//! cartella e sottopagine, cestino, ripristino e annullamento.

use super::*;

// ---------------------------------------------------------------------------
// I comandi strutturali (decisione 0013)
// ---------------------------------------------------------------------------
//
// Sono sottili apposta: tutto ciò che fanno lo fanno chiedendolo all'host. La
// validazione dei path, il recinto del vault, la riscrittura dei backlink e il
// lotto stanno dietro le capacità, dove stavano già — la novità è che adesso ci
// si arriva **dal di fuori**, con la stessa firma che avrà un plugin.

pub(super) fn plan(summary: Text, docs: Vec<DocId>) -> CommandOutcome {
    let plan = docs
        .into_iter()
        .fold(CommandPlan::of_edits(summary, Vec::new()), |p, d| {
            p.with_doc(d)
        });
    CommandOutcome::done().with_effect(CommandEffect::Plan(plan))
}

/// The command parameter is text because ParamKind has no object variant.
/// Reject duplicate keys before JSON-to-map conversion and never interpolate
/// untrusted strings into YAML: the serializer quotes keys and scalar values.
fn initial_properties(raw: Option<&str>) -> Result<String, PluginError> {
    let Some(raw) = raw else {
        return Ok(String::new());
    };
    if raw.len() > 64 * 1024 {
        return Err(PluginError::BadArgs(
            "note.create: proprietà troppo grandi".into(),
        ));
    }
    struct UniqueProperties;
    impl<'de> serde::de::Visitor<'de> for UniqueProperties {
        type Value = serde_json::Map<String, serde_json::Value>;
        fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
            formatter.write_str("un oggetto JSON di proprietà")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(
            self,
            mut map: M,
        ) -> Result<Self::Value, M::Error> {
            let mut values = serde_json::Map::new();
            while let Some((key, value)) = map.next_entry::<String, serde_json::Value>()? {
                if key.trim().is_empty()
                    || key.trim() != key
                    || key.len() > 256
                    || key.contains('\n')
                    || key.contains('\r')
                {
                    return Err(serde::de::Error::custom("chiave proprietà non valida"));
                }
                if values.len() >= 128 {
                    return Err(serde::de::Error::custom("troppe proprietà"));
                }
                if values.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom("chiave proprietà duplicata"));
                }
            }
            Ok(values)
        }
    }
    let mut deserializer = serde_json::Deserializer::from_str(raw);
    let values = serde::de::Deserializer::deserialize_map(&mut deserializer, UniqueProperties)
        .map_err(|e| PluginError::BadArgs(format!("note.create: proprietà JSON: {e}").into()))?;
    deserializer
        .end()
        .map_err(|e| PluginError::BadArgs(format!("note.create: proprietà JSON: {e}").into()))?;
    if values.is_empty() {
        return Ok(String::new());
    }
    let yaml = serde_yaml_ng::to_string(&values)
        .map_err(|e| PluginError::BadArgs(format!("note.create: proprietà YAML: {e}").into()))?;
    if yaml.len() > 64 * 1024 {
        return Err(PluginError::BadArgs(
            "note.create: frontmatter troppo grande".into(),
        ));
    }
    Ok(format!("---\n{yaml}---\n"))
}
pub(super) fn notes_create(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let requested = args.text("name").map(str::trim).filter(|n| !n.is_empty());
    let initial = initial_properties(args.text("properties"))?;
    let extension = crate::formats::new_note_extension(host)?;
    // «Nuova nota qui»: la cartella scelta vale al posto di quella configurata.
    // Senza una scelta vale `files.new-note-folder`, come per il kernel: la
    // barra laterale e Ctrl+N arrivano qui senza cartella (IMP-3800). Una
    // cartella data vuota è la radice scelta, non «nessuna scelta».
    let folder = match args.text("folder") {
        Some(chosen) => fub_abi::rules::folders::normalized(chosen).to_string(),
        None => crate::formats::new_note_folder(&*host),
    };
    let folder = Some(folder).filter(|f| !f.is_empty());
    let placed = |name: &str| match &folder {
        Some(folder) if !name.contains('/') => format!("{folder}/{name}"),
        _ => name.to_string(),
    };
    let id = match requested {
        // Il nome che la nota avrà sul disco: il kernel lo scrive normalizzato,
        // e chi riceve l'esito deve poterla riaprire con quello.
        Some(name) => DocId::new(fub_abi::rules::path_policy::normalized(
            &crate::formats::with_extension(host, &placed(name), &extension),
        )),
        // Il nome libero lo chiede all'host: la convenzione D3 è una sola, e
        // sta nel vault che è l'unico a sapere cosa è occupato.
        None => host.free_name(&DocId::new(fub_abi::rules::path_policy::normalized(
            &placed(&format!("{}.{extension}", untitled(host))),
        ))),
    };
    // Le proprietà iniziali sono un frontmatter: davanti a un `.base` o a un
    // canvas corromperebbero il file che nasce.
    if !initial.is_empty() {
        crate::formats::require(host, &id, fub_abi::options::syntax::FRONTMATTER)?;
    }

    if mode.is_dry_run() {
        return Ok(plan(one(P_CREATE, A_DOC, id.as_str()), vec![id]));
    }

    // `create_document` e non `write_document`: se il path è occupato questo
    // comando deve fallire, non sovrascrivere una nota dell'utente.
    host.create_document(&id, &initial)?;
    let notify = one(D_CREATE, A_DOC, id.as_str());
    // L'inverso di «crea» è «cestina», ed è un comando che sta in questo stesso
    // registro: l'annullamento non ha bisogno di un verbo suo (§13.3). Che sia
    // il **cestino** e non una cancellazione definitiva non è prudenza — è che
    // l'inverso di un gesto reversibile deve restare reversibile, o annullare
    // sarebbe più distruttivo di ciò che annulla.
    let undo = Undo::by_command(
        one(U_CREATE, A_DOC, id.as_str()),
        NOTES_TRASH,
        serde_json::json!({ "doc": id.as_str() }),
    );
    Ok(CommandOutcome::notify(notify)
        .undoable(undo)
        .with_effect(CommandEffect::Navigate { doc: id }))
}

/// Il nome della copia: «Nota.md» diventa «Nota copia.md», e se c'è già
/// l'host sceglie il primo libero.
fn duplicate_name(doc: &DocId) -> String {
    let id = doc.as_str();
    let (stem, ext) = match id.rfind('.') {
        Some(dot) if dot > id.rfind('/').map_or(0, |s| s + 1) => id.split_at(dot),
        _ => (id, ""),
    };
    format!("{stem} copia{ext}")
}

pub(super) fn notes_duplicate(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = crate::formats::any_document(&args, "doc", &*host)?
        .expect("l'host ha convalidato un parametro obbligatorio");
    // «Incolla» nell'esplora risorse: la copia va in un'altra cartella e lì
    // tiene il suo nome; nella stessa cartella diventa «Nota copia».
    let folder = args.text("folder").map(fub_abi::rules::folders::normalized);
    let wanted = match folder {
        Some(folder) if folder != fub_abi::query::folder_of(&doc) => {
            let id = doc.as_str();
            let name = &id[id.rfind('/').map_or(0, |s| s + 1)..];
            if folder.is_empty() {
                name.to_string()
            } else {
                format!("{folder}/{name}")
            }
        }
        _ => duplicate_name(&doc),
    };
    let id = host.free_name(&DocId::new(wanted));
    if mode.is_dry_run() {
        return Ok(plan(one(P_CREATE, A_DOC, id.as_str()), vec![id]));
    }
    // I byte e non il testo: un'immagine o un PDF si duplicano come una nota.
    // `None` come base = crea soltanto se non esiste, mai sovrascrivere.
    let bytes = host.read_document_bytes(&doc)?;
    host.write_document_bytes(&id, &bytes, None)?;
    let undo = Undo::by_command(
        one(U_CREATE, A_DOC, id.as_str()),
        NOTES_TRASH,
        serde_json::json!({ "doc": id.as_str() }),
    );
    Ok(CommandOutcome::notify(one(D_CREATE, A_DOC, id.as_str()))
        .undoable(undo)
        .with_effect(CommandEffect::Navigate { doc: id }))
}

pub(super) fn notes_rename(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = crate::formats::any_document(&args, "doc", &*host)?
        .expect("l'host ha convalidato un parametro obbligatorio");
    let to = args
        .text("to")
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_EMPTY_TO)))?;
    // Un nome senza estensione eredita quella del documento: rinominare un
    // canvas in «Lavagna» non lo fa diventare una nota Markdown.
    let to = DocId::new(crate::formats::keeping_extension(host, &doc, to));

    if mode.is_dry_run() {
        // L'insieme impattato di una rinomina non è «la nota»: sono anche tutte
        // quelle che la nominano, perché è lì che il kernel riscriverà i
        // wikilink. Il piano è ciò che l'utente approva, e approvare «rinomina
        // una nota» quando le note toccate sono quaranta è un consenso
        // strappato — quindi i backlink si chiedono all'indice.
        let mut docs = vec![doc.clone(), to.clone()];
        if let IndexResult::Backlinks(sources) = host.query_index(IndexQuery::Backlinks {
            target: doc.clone(),
            page: None,
        })? {
            for BacklinkRef { source, .. } in sources.items {
                if !docs.contains(&source) {
                    docs.push(source);
                }
            }
        }
        // E quelle che la nominano in una proprietà: anche lì si riscrive.
        let found = super::relink::property_links_to(&*host, std::slice::from_ref(&doc))?;
        for source in super::relink::property_link_sources(&found) {
            if !docs.contains(&source) {
                docs.push(source);
            }
        }
        return Ok(plan(two(P_RENAME, doc.as_str(), to.as_str()), docs));
    }

    // I link delle proprietà si cercano col nome vecchio, che dopo la rinomina
    // non porta più qui; si riscrivono dopo, col nome nuovo (IMP-2805).
    let found = super::relink::property_links_to(&*host, std::slice::from_ref(&doc))?;
    let report = host.rename_document_reporting(&doc, &to)?;
    let relinked =
        super::relink::rewrite_property_links(host, &found, &[(doc.clone(), to.clone())]);
    let failures = relinked.failures;
    let renamed = renamed_effect(&doc, &to, report, relinked.links);
    // L'inverso di una rinomina è **la rinomina all'incontrario**, e con essa
    // torna indietro gratis anche tutto ciò che la rinomina si era portata
    // dietro: i wikilink riscritti nelle sorgenti, l'organizzazione, lo stato
    // per-documento. È l'argomento per cui `UndoStep::Command` esiste — un
    // linguaggio di operazioni inverse avrebbe dovuto rifare quel lavoro, e
    // rifarlo *uguale*.
    //
    // L'etichetta e gli argomenti vanno in **verso opposto**, ed è la sola riga
    // di questa funzione in cui vale la pena guardarci due volte: gli argomenti
    // sono l'operazione da fare (`to` → `doc`, la rinomina all'incontrario),
    // l'etichetta è l'operazione da **disfare** (`doc` → `to`, quella appena
    // fatta). Scriverle nello stesso verso è il refuso naturale qui, e produce
    // un «Annullato: la rinomina di «Nuova.md» in «Vecchia.md»» che nomina il
    // rimedio invece del male — come tutte le altre `undo.*`, questa nomina ciò
    // che è successo.
    //
    // Una rinomina che lascia il nome e cambia soltanto la cartella è uno
    // spostamento, e si dice come lo spostamento di una cartella (UX-045).
    let (done, undone) = if moved_only(&doc, &to) {
        (D_MOVE, U_MOVE)
    } else {
        (D_RENAME, U_RENAME)
    };
    let undo = Undo::by_command(
        two(undone, doc.as_str(), to.as_str()),
        NOTES_RENAME,
        serde_json::json!({ "doc": to.as_str(), "to": doc.as_str() }),
    );
    // Nessun `Navigate`: chi guardava quella nota la segue attraverso
    // `document-renamed`, e chi ne guardava un'altra non deve essere spostato.
    if failures.is_empty() {
        return Ok(CommandOutcome::notify(two(done, doc.as_str(), to.as_str()))
            .undoable(undo)
            .with_effect(renamed));
    }
    // La rinomina è fatta, e l'annullamento la disfa; le note i cui
    // collegamenti nelle proprietà sono rimasti vecchi si dicono per nome.
    let attempted = super::relink::property_link_sources(&found).len();
    let notify = Text::message(
        D_RENAME_RELINK,
        vec![
            Arg::text(A_DOC, doc.as_str()),
            Arg::text(A_TO, to.as_str()),
            Arg::text(A_FAILED, why(host, &failures)),
        ],
    );
    let done = attempted.saturating_sub(failures.len());
    Ok(CommandOutcome::notify(notify)
        .undoable(undo)
        .with_effect(renamed)
        .partially(Partial::of(attempted, done, failures)))
}

/// Lo spazio dei nomi dell'effetto che dice com'è andata una rinomina.
pub(crate) const RENAMED_EFFECT: &str = "fub.note.renamed";

/// L'effetto `fub.note.renamed`: da dove a dove, e quanti link che nominavano
/// il documento sono stati riscritti (nel testo delle note e nelle proprietà).
/// Il conto c'è solo se l'host l'ha saputo dire: un host che non conta (un
/// plugin WASM, un host di prova) lascia fuori `links`, e la shell dice la
/// rinomina senza numero. Una shell che non conosce l'effetto lo ignora.
fn renamed_effect(
    doc: &DocId,
    to: &DocId,
    report: RenameReport,
    property_links: usize,
) -> CommandEffect {
    let mut payload = serde_json::json!({ "from": doc.as_str(), "to": to.as_str() });
    if let Some(links) = report.links_rewritten {
        let property_links = u32::try_from(property_links).unwrap_or(u32::MAX);
        payload["links"] = serde_json::Value::from(links.saturating_add(property_links));
    }
    CommandEffect::Custom {
        ns: RENAMED_EFFECT.into(),
        payload,
    }
}

/// `to` ha lo stesso nome di `doc` in un'altra cartella: la rinomina è uno
/// spostamento.
fn moved_only(doc: &DocId, to: &DocId) -> bool {
    fn split(id: &DocId) -> (&str, &str) {
        let path = id.as_str();
        path.rsplit_once('/').unwrap_or(("", path))
    }
    let ((from_folder, from_name), (to_folder, to_name)) = (split(doc), split(to));
    from_name == to_name && from_folder != to_folder
}

/// `note.folder_page`: la nota diventa `X/_index.<ext>` con la rinomina di
/// `note.rename`, che si porta dietro i link, il piano del dry-run e
/// l'annullamento. Rifiuta se la cartella ha già una pagina, con qualunque
/// estensione: due pagine per una cartella non si scelgono, e una che c'è non
/// si sovrascrive.
pub(super) fn notes_folder_page(
    args: Args<'_>,
    _mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = crate::formats::any_document(&args, "doc", &*host)?
        .or_else(|| host.active_context().and_then(|c| c.doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES_GIVEN)))?;
    if doc.is_folder_page() {
        return Err(PluginError::BadArgs(one(
            E_PAGE_ALREADY,
            A_DOC,
            doc.as_str(),
        )));
    }
    let Some((folder, base)) = doc.as_str().rsplit_once('/') else {
        return Err(PluginError::BadArgs(one(
            E_PAGE_AT_ROOT,
            A_DOC,
            doc.as_str(),
        )));
    };
    let extension = base
        .rsplit_once('.')
        .filter(|(stem, _)| !stem.is_empty())
        .map(|(_, ext)| ext);
    let to = match extension {
        Some(ext) => format!("{folder}/{FOLDER_PAGE_STEM}.{ext}"),
        None => format!("{folder}/{FOLDER_PAGE_STEM}"),
    };
    if let Some(page) = folder_page_in(host, folder)? {
        return Err(PluginError::AlreadyExists(page.to_string().into()));
    }
    // La rinomina vera, annidata: il modo (dry-run o no) lo propaga l'host.
    host.run_command(
        NOTES_RENAME,
        serde_json::json!({ "doc": doc.as_str(), "to": to }),
    )
}

/// La pagina della cartella `folder`, se c'è, con qualunque estensione.
fn folder_page_in(host: &mut dyn HostApi, folder: &str) -> Result<Option<DocId>, PluginError> {
    let entries = match host.query_index(IndexQuery::Entries {
        of_kind: None,
        within: Some(FolderScope {
            path: folder.to_string(),
            descendants: false,
        }),
        page: None,
    })? {
        IndexResult::Entries(entries) => entries,
        other => return Err(off_topic("voci", &other)),
    };
    Ok(entries
        .items
        .into_iter()
        .map(|e| e.id)
        .find(DocId::is_folder_page))
}

/// `note.subpage`: «Nuova sottopagina» su `Viaggio.md`. Se la nota non è
/// ancora la pagina di una cartella la sposta in `Viaggio/_index.md` con la
/// rinomina di `note.rename` (`[[Viaggio]]` continua a trovarla, perché il
/// nome della pagina è quello della cartella), poi crea `Viaggio/Nome.md`.
/// Il link nel testo lo scrive chi ha il buffer. Non sovrascrive niente: una
/// pagina che la cartella ha già, o una nota col nome chiesto, fermano tutto
/// prima del primo passo; e se la creazione fallisce dopo lo spostamento, la
/// pagina torna dov'era.
pub(super) fn notes_subpage(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = crate::formats::any_document(&args, "doc", &*host)?
        .or_else(|| host.active_context().and_then(|c| c.doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES_GIVEN)))?;
    let name = args
        .text("name")
        .map(str::trim)
        .filter(|n| !n.is_empty() && !n.contains('/'))
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_SUBPAGE_NAME)))?;
    let extension = match crate::formats::extension_of(&doc) {
        Some(ext) => ext.to_string(),
        None => crate::formats::new_note_extension(host)?,
    };
    // La cartella della pagina, e dove andrebbe la pagina se non ci sta già.
    let (folder, moved) = if doc.is_folder_page() {
        let folder = doc.as_str().rsplit_once('/').map_or("", |(f, _)| f);
        (folder.to_string(), None)
    } else {
        let id = doc.as_str();
        let stem = match id.rsplit_once('.') {
            Some((stem, _)) if stem.len() > id.rfind('/').map_or(0, |s| s + 1) => stem,
            _ => id,
        };
        let page = DocId::new(format!("{stem}/{FOLDER_PAGE_STEM}.{extension}"));
        (stem.to_string(), Some(page))
    };
    let child = DocId::new(crate::formats::with_extension(
        host,
        &format!("{folder}/{name}"),
        &extension,
    ));
    if moved.is_some() {
        if let Some(page) = folder_page_in(host, &folder)? {
            return Err(PluginError::AlreadyExists(page.to_string().into()));
        }
    }
    // Il vault sa che cosa è occupato, anche per una differenza di maiuscole.
    if host.free_name(&child) != child {
        return Err(PluginError::AlreadyExists(child.to_string().into()));
    }

    if mode.is_dry_run() {
        let mut docs = vec![doc.clone()];
        docs.extend(moved.iter().cloned());
        docs.push(child.clone());
        // Il piano dice che cosa diventa che cosa (UX-711): la nota che si
        // sposta nella pagina della sua cartella, poi la nota che nasce. Senza
        // spostamento resta «Crea …».
        let summary = match &moved {
            Some(page) => Text::message(
                P_SUBPAGE,
                vec![
                    Arg::text(A_FROM, doc.as_str()),
                    Arg::text(A_TO, page.as_str()),
                    Arg::text(A_DOC, child.as_str()),
                ],
            ),
            None => one(P_CREATE, A_DOC, child.as_str()),
        };
        let mut outcome = plan(summary, docs);
        // Lo spostamento riscrive i link verso la nota: la prova annidata, a
        // cui l'host propaga il modo, dice in quali documenti.
        if let Some(page) = &moved {
            let args = serde_json::json!({ "doc": doc.as_str(), "to": page.as_str() });
            let renamed = host.run_command(NOTES_RENAME, args)?.effect;
            if let (CommandEffect::Plan(plan), CommandEffect::Plan(renamed)) =
                (&mut outcome.effect, renamed)
            {
                for doc in renamed.docs {
                    if !plan.docs.contains(&doc) {
                        plan.docs.push(doc);
                    }
                }
                plan.edits.extend(renamed.edits);
            }
        }
        return Ok(outcome);
    }

    if let Some(page) = &moved {
        host.run_command(
            NOTES_RENAME,
            serde_json::json!({ "doc": doc.as_str(), "to": page.as_str() }),
        )?;
    }
    if let Err(error) = host.create_document(&child, "") {
        // Il passo fallito non lascia la pagina a metà strada: torna dov'era,
        // con i link. Se anche il ritorno fallisce, l'errore che conta resta
        // quello della creazione.
        if let Some(page) = &moved {
            let _ = host.run_command(
                NOTES_RENAME,
                serde_json::json!({ "doc": page.as_str(), "to": doc.as_str() }),
            );
        }
        return Err(error);
    }
    // Si annulla all'incontrario: prima la sottopagina nel cestino, poi la
    // pagina al suo posto di prima.
    let mut steps = vec![UndoStep::Command {
        command: NOTES_TRASH.to_string(),
        args: serde_json::json!({ "doc": child.as_str() }),
    }];
    if let Some(page) = &moved {
        steps.push(UndoStep::Command {
            command: NOTES_RENAME.to_string(),
            args: serde_json::json!({ "doc": page.as_str(), "to": doc.as_str() }),
        });
    }
    let undo = Undo {
        label: one(U_CREATE, A_DOC, child.as_str()),
        steps,
    };
    Ok(CommandOutcome::notify(one(D_CREATE, A_DOC, child.as_str())).undoable(undo))
}

pub(super) fn notes_trash(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = crate::formats::any_document(&args, "doc", &*host)?
        .or_else(|| host.active_context().and_then(|c| c.doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key(AND_NO_NOTES_GIVEN)))?;

    if mode.is_dry_run() {
        return Ok(plan(one(P_TRASH, A_DOC, doc.as_str()), vec![doc]));
    }

    let trashed = host.trash_document(&doc)?;
    // L'inverso è il ripristino, **con il path d'origine dichiarato**: senza
    // `to`, un ripristino torna al nome originale, e se nel frattempo qualcuno
    // ha occupato quel path fallisce. Dirlo esplicitamente non cambia il caso
    // normale e rende leggibile ciò che l'annullamento promette.
    let undo = Undo::by_command(
        one(U_TRASH, A_DOC, doc.as_str()),
        TRASH_RESTORE,
        serde_json::json!({ "entry": trashed.as_str(), "to": doc.as_str() }),
    );
    Ok(CommandOutcome::notify(one(D_TRASH, A_DOC, doc.as_str())).undoable(undo))
}

pub(super) fn trash_restore(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let entry = args
        .document("entry")
        .expect("l'host ha convalidato un parametro obbligatorio");
    let to = args
        .text("to")
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|t| DocId::new(crate::formats::keeping_extension(host, &entry, t)));

    if mode.is_dry_run() {
        // Dove tornerebbe lo sa il cestino, non chi invoca: si legge, così il
        // piano nomina il documento vero anche quando `to` non c'è.
        let entry = host
            .list_trash()?
            .into_iter()
            .find(|and| and.id == entry)
            .ok_or_else(|| PluginError::BadArgs(one(AND_NOT_IN_TRASH, A_ENTRY, entry.as_str())))?;
        // Il ripristino altrove toglie la nota anche dal posto d'origine, che
        // il cestino le tiene: il piano nomina tutti e due, la meta per prima.
        let target = to.unwrap_or_else(|| entry.original.clone());
        let summary = Text::message(
            P_RESTORE,
            vec![
                Arg::text(A_ENTRY, entry.id.as_str()),
                Arg::text(A_DOC, target.as_str()),
            ],
        );
        return Ok(plan(summary, vec![target, entry.original]));
    }

    let target = host.restore_document(&entry, to)?;
    let notify = one(D_RESTORE, A_DOC, target.as_str());
    // E l'inverso del ripristino è di nuovo il cestino: le due voci si
    // rimandano l'una all'altra, che è ciò che rende annullabile anche
    // l'annullamento — se non fosse per la bandiera che dice che un
    // annullamento non entra in pila, sarebbe un ciclo.
    let undo = Undo::by_command(
        one(U_RESTORE, A_DOC, target.as_str()),
        NOTES_TRASH,
        serde_json::json!({ "doc": target.as_str() }),
    );
    Ok(CommandOutcome::notify(notify)
        .undoable(undo)
        .with_effect(CommandEffect::Navigate { doc: target }))
}

/// Annulla l'ultima operazione annullabile (§13.3).
///
/// Il comando è **sottile come gli strutturali**, e per la stessa ragione: tutto
/// ciò che fa lo chiede all'host. Che esista comunque, invece di lasciare la
/// capacità nuda, è ciò che gli dà un posto nella palette, una scorciatoia e una
/// descrizione per un umano — le tre cose che la decisione 0009 dà gratis a
/// qualunque comando e a nessuna capacità.
///
/// In simulazione non prova ad annullare e non guarda nemmeno la pila: un piano
/// onesto direbbe *quali* documenti tornerebbero indietro, e per saperlo
/// bisognerebbe togliere la voce dalla pila — cioè fare metà dell'operazione per
/// raccontarla. Dice quindi la sola cosa vera che può dire senza toccare niente.
pub(super) fn vault_undo(
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    if mode.is_dry_run() {
        return Ok(plan(Text::key(P_UNDO), Vec::new()));
    }
    let Some(done) = host.undo_last()? else {
        // Niente da annullare non è un errore: è la risposta normale a un vault
        // appena aperto, e chi la riceve ha una frase da mostrare.
        return Ok(CommandOutcome::notify(Text::key(D_NOTHING_TO_UNDO)));
    };
    let what = Arg::text(A_WHAT, done.label.as_literal().unwrap_or_default());

    // I due conti dicono cose diverse e **si scelgono in quest'ordine** (§23.14):
    // se l'annullamento si è fermato, quella è la notizia di adesso e va detta
    // per prima; se invece è andato per intero, resta da dire che l'operazione
    // che ha disfatto era già a metà per conto suo. Dirle tutte e due in una
    // riga sola vorrebbe dire quattro numeri in una notifica, che è il modo di
    // non farne leggere nessuno.
    //
    // Il `partial` dell'esito porta **sempre** quello dell'annullamento, anche
    // quando la frase parla dell'operazione: è ciò che è successo adesso, ed è
    // l'unico dei due su cui chi automatizza può fare qualcosa.
    let message = match (&done.replay, &done.operation) {
        (Some(replay), _) => Text::message(
            D_UNDONE_PARTIAL,
            vec![
                what,
                Arg::int(A_DONE, replay.done as i64),
                Arg::int(A_ATTEMPTED, replay.attempted as i64),
                Arg::text(A_FAILED, why(host, &replay.failures)),
            ],
        ),
        (None, Some(operation)) => Text::message(
            D_UNDONE_OF_PARTIAL,
            vec![
                what,
                Arg::int(A_DONE, operation.done as i64),
                Arg::int(A_ATTEMPTED, operation.attempted as i64),
            ],
        ),
        (None, None) => Text::message(D_UNDONE, vec![what]),
    };
    Ok(CommandOutcome::notify(message).partially(done.replay))
}

/// Una chiave di impostazione che non è passata, col perché **e la sua specie**.
///
/// Il soggetto non è un documento — è una chiave — quindi va dentro la frase e
/// non nel [`Failure::subject`], che esiste perché chi disegna ci attacchi un
/// link e un link vuole un `DocId`. Ciò che si guadagna rispetto al
/// `format!("`{key}` ({e})")` di prima è la **variante**: un
/// [`PermissionDenied`](PluginError::PermissionDenied) resta un permesso negato
/// invece di appiattirsi in una stringa, e chi mostra l'esito può dire
/// «l'amministratore l'ha bloccata» invece di «qualcosa è andato storto».
pub(super) fn skipped_key(host: &dyn HostApi, key: &str, mut error: PluginError) -> Failure {
    let within = crate::refusal::reason(&error, &catalog(), host);
    *error.message_mut() = format!("`{key}` ({within})").into();
    Failure::other(error)
}

pub(super) fn trash_empty(
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    if mode.is_dry_run() {
        let entries = host.list_emptiable_trash()?;
        return Ok(plan(
            count_text(P_EMPTY_TRASH, entries.len()),
            entries.into_iter().map(|and| and.id).collect(),
        ));
    }

    let count = host.empty_trash()?;
    // Ciò che resta è di chi Fub non ha visto cestinare: lo si dice, invece di
    // chiamare «svuotato» un cestino che non lo è. Se non si sa contare, la
    // distruzione è comunque avvenuta e il conto si tace.
    let kept = host.list_trash().map_or(0, |entries| entries.len());
    if kept == 0 {
        return Ok(CommandOutcome::notify(count_text(
            D_EMPTY_TRASH,
            count as usize,
        )));
    }
    Ok(CommandOutcome::notify(Text::message(
        D_EMPTY_TRASH_KEPT,
        vec![
            Arg::int(A_COUNT, count as i64),
            Arg::int(A_KEPT, kept as i64),
        ],
    )))
}

/// Le stringhe di ciò che svuotare il cestino lascia dov'è.
pub(super) fn catalog_it(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with(
        D_EMPTY_TRASH_KEPT,
        "Voci cancellate per sempre: {count} · Restano: {kept}, che Fub non ha cestinato \
             o che stanno ancora arrivando",
    )
        .with(
            E_ARCHIVE_CHANGED,
            "«{doc}», o il suo posto «{to}», è cambiata dopo la richiesta: controllala e archiviala di nuovo",
        )
        .with(
            E_ARCHIVE_TWICE,
            "è scelta due volte: lasciala una volta sola e riprova",
        )
        .with(
            E_ARCHIVE_ALREADY,
            "è già in quella cartella: toglila dalla scelta e riprova",
        )
        .with(
            E_ARCHIVE_SAME_NAME,
            "più note finirebbero in «{to}»: rinominane una, o archiviale in cartelle diverse",
        )
        .with(
            E_SETTING_REFUSED,
            "`{key}` non si può impostare così: {reason}.",
        )
        .with(
            E_SETTING_UNKNOWN,
            "qui questa impostazione non c'è: forse è di un componente spento o di un'altra versione di Fub",
        )
        .with(
            E_SETTING_PROTECTED,
            "la cambia solo la persona, dalle impostazioni",
        )
        .with(
            E_SETTING_UNREADABLE,
            "il valore non si legge: serve un testo, un numero, un sì o no, o un elenco di testi",
        )
        .with(
            E_SETTING_KIND,
            "il valore non è del tipo che questa impostazione vuole: guardala nelle impostazioni",
        )
        .with(
            E_SETTING_RANGE,
            "il valore deve stare fra {min} e {max}",
        )
        .with(
            E_SETTING_MIN,
            "il valore deve essere almeno {min}",
        )
        .with(
            E_SETTING_MAX,
            "il valore deve essere al massimo {max}",
        )
        .with(
            E_SETTING_CHOICE,
            "il valore deve essere uno fra: {choices}",
        )
        .with(
            E_LINKS_LEFT,
            "si è spostata, ma qualche collegamento porta ancora il nome di prima: cercalo e correggilo",
        )
        .with(
            E_LINKS_LEFT_IN,
            "si è spostata, ma i collegamenti di {docs} portano ancora il nome di prima: correggili lì",
        )
        .with(
            E_FOLDER_KEPT,
            "«{folder}» (contiene file che il vault non mostra, ed è rimasta)",
        )
}

pub(super) fn catalog_en(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with(
        D_EMPTY_TRASH_KEPT,
        "Entries deleted for good: {count} · Left: {kept}, which Fub did not trash or \
             which are still arriving",
    )
        .with(
            E_ARCHIVE_CHANGED,
            "“{doc}”, or its place “{to}”, changed after the request: check it and archive it again",
        )
        .with(
            E_ARCHIVE_TWICE,
            "it is chosen twice: keep it once and try again",
        )
        .with(
            E_ARCHIVE_ALREADY,
            "it is already in that folder: take it out of the choice and try again",
        )
        .with(
            E_ARCHIVE_SAME_NAME,
            "more than one note would end up in “{to}”: rename one of them, or archive them in different folders",
        )
        .with(
            E_SETTING_REFUSED,
            "`{key}` cannot be set this way: {reason}.",
        )
        .with(
            E_SETTING_UNKNOWN,
            "this setting does not exist here: it may belong to a plugin that is off or to another version of Fub",
        )
        .with(
            E_SETTING_PROTECTED,
            "only the person can change it, from the settings",
        )
        .with(
            E_SETTING_UNREADABLE,
            "the value cannot be read: it takes a text, a number, a yes or no, or a list of texts",
        )
        .with(
            E_SETTING_KIND,
            "the value is not of the type this setting takes: look at it in the settings",
        )
        .with(
            E_SETTING_RANGE,
            "the value must be between {min} and {max}",
        )
        .with(
            E_SETTING_MIN,
            "the value must be at least {min}",
        )
        .with(
            E_SETTING_MAX,
            "the value must be at most {max}",
        )
        .with(
            E_SETTING_CHOICE,
            "the value must be one of: {choices}",
        )
        .with(
            E_LINKS_LEFT,
            "it moved, but some links still have the old name: look for them and fix them",
        )
        .with(
            E_LINKS_LEFT_IN,
            "it moved, but the links in {docs} still have the old name: fix them there",
        )
        .with(
            E_FOLDER_KEPT,
            "“{folder}” (it holds files the vault does not show, and it stayed)",
        )
}
