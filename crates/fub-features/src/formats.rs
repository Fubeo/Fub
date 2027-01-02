//! Le domande che una feature fa al formato prima di scrivere nel sorgente.
//!
//! Le feature scrivono byte: un frontmatter, un blocco accodato, una
//! sostituzione. Sono scritture giuste soltanto per un formato che le capisce,
//! e il kernel non le ferma tutte: un `.base` con un frontmatter davanti si
//! analizza lo stesso e perde le viste. La risposta viene dalle capacità che
//! il provider dichiara ([`format_of`](fub_abi::traits::VaultRead::format_of)),
//! mai dall'estensione.

use fub_abi::command::{Args, DocumentNameKeys};
use fub_abi::error::PluginError;
use fub_abi::format::LinkInsert;
use fub_abi::model::{DocId, LinkTarget};
use fub_abi::rules::path_policy::{check, Naming};
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{IndexQuery, IndexResult, ReadApi, VaultRead};

/// La chiave dell'errore «questo formato non lo supporta». Ogni feature che
/// usa questo modulo la porta nel proprio catalogo con [`speaking`].
pub(crate) const E_FORMAT_UNSUPPORTED: &str = "e_format_unsupported";

/// Il formato di `doc` dichiara la capacità `name`? Un documento che nessun
/// provider rivendica non la dichiara.
pub(crate) fn understands(host: &(impl VaultRead + ?Sized), doc: &DocId, name: &str) -> bool {
    host.format_of(doc)
        .is_some_and(|format| format.capabilities.supports(name))
}

/// Come [`understands`], ma come errore tipizzato: un argomento che nomina un
/// documento su cui l'operazione non ha senso.
pub(crate) fn require(
    host: &(impl VaultRead + ?Sized),
    doc: &DocId,
    name: &str,
) -> Result<(), PluginError> {
    if understands(host, doc, name) {
        Ok(())
    } else {
        Err(unsupported(doc))
    }
}

/// L'errore di [`require`], per chi l'ha già deciso da sé.
pub(crate) fn unsupported(doc: &DocId) -> PluginError {
    PluginError::BadArgs(Text::message(
        E_FORMAT_UNSUPPORTED,
        vec![Arg::text("doc", doc.as_str())],
    ))
}

/// Il riferimento scritto nella grammatica del formato di `doc`.
///
/// La sintassi la sceglie il provider ([`VaultRead::format_link`]); un formato
/// che non sa scrivere quel riferimento è l'errore di [`require`], non un
/// `[[…]]` scritto lo stesso.
pub(crate) fn link_text(
    host: &(impl VaultRead + ?Sized),
    doc: &DocId,
    link: &LinkInsert,
) -> Result<String, PluginError> {
    host.format_link(doc, link)?.ok_or_else(|| unsupported(doc))
}

/// Un riferimento di [`link_text`] scritto dentro una cella di tabella, dove una
/// `|` nuda chiude la colonna: `[[Rossi\|Mario]]`.
///
/// Sta qui e non in [`VaultRead::format_link`], che non sa dove il testo andrà:
/// [`LinkInsert`] non porta il posto. Lo chiama chi scrive un testo del link in
/// mezzo alla prosa; gli altri scrivono senza testo, o su una riga loro.
pub(crate) fn in_table_cell(link: &str) -> String {
    link.replace('|', "\\|")
}

/// Un collegamento alla pagina `page`, con `label` se diversa.
pub(crate) fn wikilink(page: &str, label: Option<&str>, embed: bool) -> LinkInsert {
    LinkInsert {
        target: LinkTarget::wiki(page),
        label: label.map(str::to_string),
        embed,
    }
}

/// Le chiavi delle due frasi con cui un comando delle feature dice perché il
/// nome scritto in un campo «Documento» non basta. Ogni feature che usa questo
/// modulo le porta nel proprio catalogo con [`speaking`].
pub(crate) const E_DOC_MISSING: &str = "e_doc_missing";
pub(crate) const E_DOC_AMBIGUOUS: &str = "e_doc_ambiguous";

const DOC_NAMES: DocumentNameKeys<'static> = DocumentNameKeys {
    missing: E_DOC_MISSING,
    ambiguous: E_DOC_AMBIGUOUS,
};

/// Il documento del campo `name`, scelto dall'elenco o scritto per nome, fra
/// **tutti** i documenti del vault: per i comandi che ne accettano uno
/// qualunque (rinominare, duplicare, cestinare, ripristinare una versione).
/// La regola è [`Args::named_document`].
pub(crate) fn any_document(
    args: &Args<'_>,
    name: &str,
    host: &(impl VaultRead + ?Sized),
) -> Result<Option<DocId>, PluginError> {
    args.named_document(name, host, |_| true, DOC_NAMES)
}

/// Come [`any_document`], fra i soli documenti il cui formato dichiara la
/// capacità `capability` ([`understands`]): un nome che porta anche un
/// documento di un altro tipo non diventa per questo ambiguo.
pub(crate) fn document_with(
    args: &Args<'_>,
    name: &str,
    host: &(impl VaultRead + ?Sized),
    capability: &str,
) -> Result<Option<DocId>, PluginError> {
    args.named_document(
        name,
        host,
        |doc| understands(host, doc, capability),
        DOC_NAMES,
    )
}

/// Come [`any_document`], fra i soli documenti che `accepts` vuole: per i
/// comandi il cui filtro non è una capacità del formato (una lavagna, un
/// `.base`, un PDF).
pub(crate) fn document_named_by(
    args: &Args<'_>,
    name: &str,
    host: &(impl VaultRead + ?Sized),
    accepts: impl Fn(&DocId) -> bool,
) -> Result<Option<DocId>, PluginError> {
    args.named_document(name, host, accepts, DOC_NAMES)
}

/// Come [`document_named_by`], per un testo già portato nella forma dei nomi
/// del vault ([`path_policy::from_outside`](fub_abi::rules::path_policy::from_outside)):
/// per i comandi che leggono il campo prima di risolverlo. La regola resta
/// quella di [`Args::named_document`], id che c'è compreso. Un testo vuoto non
/// nomina niente: `Ok(None)`.
pub(crate) fn written_document_named_by(
    written: &str,
    host: &(impl VaultRead + ?Sized),
    accepts: impl Fn(&DocId) -> bool,
) -> Result<Option<DocId>, PluginError> {
    if written.trim().is_empty() {
        return Ok(None);
    }
    let field = serde_json::json!({ "doc": written });
    Args::new(&field).named_document("doc", host, accepts, DOC_NAMES)
}

/// Il documento di una view con un parametro documento (`stats.document`, i
/// collegamenti di un documento), scelto o scritto per nome con la regola di
/// [`any_document`]. Una view dichiarata si disegna sempre, quindi i due casi
/// del nome non sono errori: un nome che nessun documento porta resta l'id
/// scritto, se è un percorso valido, e la view dice a modo suo che non c'è,
/// com'era prima che il campo leggesse i nomi; più documenti con quel nome
/// sono `Some(Err)`, la frase che li elenca. Assente: `None`.
pub(crate) fn view_document(
    params: &serde_json::Value,
    name: &str,
    host: &(impl VaultRead + ?Sized),
) -> Result<Option<Result<DocId, Text>>, PluginError> {
    let args = Args::new(params);
    match any_document(&args, name, host) {
        Ok(found) => Ok(found.map(Ok)),
        Err(PluginError::BadArgs(Text::Message(said))) if said.key == E_DOC_MISSING => {
            let raw = args.text(name).unwrap_or_default();
            check(raw, Naming::Existing).map_err(|fault| {
                PluginError::BadArgs(format!("invalid {name} parameter: {fault}").into())
            })?;
            Ok(Some(Ok(DocId::new(raw))))
        }
        Err(PluginError::BadArgs(said)) => Ok(Some(Err(said))),
        Err(error) => Err(error),
    }
}

/// Come [`written_document_named_by`], fra **tutti i file** del vault e non
/// soltanto i documenti: per i comandi che vogliono un allegato, come un PDF,
/// che nessun formato serve e quindi non sta in
/// [`list_documents`](VaultRead::list_documents). I candidati vengono
/// dall'anagrafe ([`IndexQuery::Entries`]), filtrati da `accepts`; un id che
/// c'è è quello che ha una revisione.
pub(crate) fn written_file_named_by(
    written: &str,
    host: &(impl ReadApi + ?Sized),
    accepts: impl Fn(&DocId) -> bool,
) -> Result<Option<DocId>, PluginError> {
    if written.trim().is_empty() {
        return Ok(None);
    }
    fub_abi::command::resolve_document_name(
        written,
        |doc| host.document_revision(doc).is_ok(),
        || match host.query_index(IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        })? {
            IndexResult::Entries(entries) => {
                Ok(entries.items.into_iter().map(|entry| entry.id).collect())
            }
            _ => Ok(Vec::new()),
        },
        accepts,
        DOC_NAMES,
    )
    .map(Some)
}

/// L'errore è la frase «nessun documento si chiama così» di questo modulo,
/// per un testo che però nomina un file (un'estensione che un formato serve o
/// di cui si conosce il tipo, come `Altro.pdf` o `foto.png`)? Chi ha scritto
/// un percorso preciso merita la frase del comando su quel file («il PDF
/// «Altro.pdf» non c'è nel vault», ««foto.png» non è un disegno»), più
/// precisa di «nessun documento si chiama così». Un nome senza estensione
/// («Relazione») resta la frase comune.
pub(crate) fn missing_file(
    error: &PluginError,
    written: &str,
    host: &(impl VaultRead + ?Sized),
) -> bool {
    let missing = matches!(
        error,
        PluginError::BadArgs(Text::Message(message)) if message.key == E_DOC_MISSING
    );
    let doc = DocId::new(written);
    missing && (host.format_of(&doc).is_some() || fub_abi::rules::media::mime_of(&doc).is_some())
}

/// Le chiavi che [`speaking`] aggiunge, nell'ordine dei suoi testi.
pub(crate) const SPOKEN: [&str; 4] = [
    E_FORMAT_UNSUPPORTED,
    E_NO_NEW_NOTE_FORMAT,
    E_DOC_MISSING,
    E_DOC_AMBIGUOUS,
];

/// Aggiunge ai cataloghi di una feature le stringhe di questo modulo: l'errore
/// di formato e le due frasi del nome scritto in un campo «Documento».
pub(crate) fn speaking(mut catalogs: Vec<StringCatalog>) -> Vec<StringCatalog> {
    for catalog in &mut catalogs {
        let templates = match catalog.locale.as_str() {
            "it" => [
                "Il formato di {doc} non supporta questa operazione.",
                "Nessun formato installato serve l'estensione «{ext}» scelta per le note nuove.",
                "Nessun documento che questo comando può usare si chiama «{doc}». Sceglilo \
                 dall'elenco del campo.",
                "Più documenti si chiamano «{doc}»: {docs}. Scegli dall'elenco del campo quello \
                 giusto.",
            ],
            "en" => [
                "The format of {doc} does not support this operation.",
                "No installed format serves the extension \"{ext}\" chosen for new notes.",
                "No document this command can use is called “{doc}”. Pick it from the field's \
                 list.",
                "More than one document is called “{doc}”: {docs}. Pick the right one from the \
                 field's list.",
            ],
            _ => continue,
        };
        for (key, template) in SPOKEN.into_iter().zip(templates) {
            catalog
                .entries
                .insert(key.to_string(), template.to_string());
        }
    }
    catalogs
}

/// La chiave del core che sceglie l'estensione delle note nuove. La dichiara
/// il bundle core e la legge anche il kernel quando crea una nota senza
/// estensione: è una regola sola, non due convenzioni.
pub(crate) const NEW_NOTE_EXTENSION: &str = "files.new-note-extension";

/// La chiave del core che sceglie la cartella delle note nuove. La legge anche
/// il kernel quando crea una nota (`Workspace::create_notes`): la regola è la
/// stessa, e la scrive [`fub_abi::rules::folders::for_note`].
pub(crate) const NEW_NOTE_FOLDER: &str = "files.new-note-folder";

/// La cartella in cui nasce una nota quando chi la crea non ne sceglie una:
/// quella di [`NEW_NOTE_FOLDER`], letta senza una nota in mano (un `./` è la
/// radice: la nota aperta la conosce la shell, che la passa come cartella).
/// `""` è la radice, anche su un host che non dichiara la chiave.
pub(crate) fn new_note_folder(host: &(impl fub_abi::traits::SettingsRead + ?Sized)) -> String {
    match host.setting(NEW_NOTE_FOLDER) {
        Ok(fub_abi::settings::SettingValue::Text(folder)) => {
            fub_abi::rules::folders::for_note(&folder, "")
        }
        _ => String::new(),
    }
}

/// Il default che il core dichiara per [`NEW_NOTE_EXTENSION`]. Vale soltanto
/// su un host che non dichiara la chiave, come un banco senza il bundle core.
const DECLARED_DEFAULT: &str = "md";

/// La chiave di catalogo dell'errore «nessun formato per le note nuove».
pub(crate) const E_NO_NEW_NOTE_FORMAT: &str = "e_no_new_note_format";

/// L'estensione con cui nasce una nota a cui l'utente non ne ha data una.
///
/// È l'impostazione del core, e vale solo se un provider la rivendica: un
/// valore che nessun formato serve darebbe un file che il vault non apre.
pub(crate) fn new_note_extension(
    host: &(impl VaultRead + fub_abi::traits::SettingsRead + ?Sized),
) -> Result<String, PluginError> {
    let chosen = match host.setting(NEW_NOTE_EXTENSION) {
        Ok(fub_abi::settings::SettingValue::Text(ext)) => ext,
        _ => DECLARED_DEFAULT.to_string(),
    };
    let ext = chosen.trim().trim_start_matches('.').to_ascii_lowercase();
    if !ext.is_empty()
        && !ext.contains(['/', '.'])
        && host.format_of(&DocId::new(format!("x.{ext}"))).is_some()
    {
        Ok(ext)
    } else {
        Err(PluginError::BadArgs(Text::message(
            E_NO_NEW_NOTE_FORMAT,
            vec![Arg::text("ext", chosen)],
        )))
    }
}

/// L'estensione di un documento, se l'ultimo segmento ne porta una.
pub(crate) fn extension_of(doc: &DocId) -> Option<&str> {
    let last = doc.as_str().rsplit('/').next().unwrap_or(doc.as_str());
    match last.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => Some(ext),
        _ => None,
    }
}

/// Il path scritto dall'utente, con `extension` se il suo ultimo segmento non
/// porta già un'estensione che un formato del vault serve.
///
/// «Progetti/Idee» riceve l'estensione e «Lavagna.canvas» no. «Report v1.2» la
/// riceve: `.2` non è un formato, e il punto è del nome. Guardare soltanto se
/// c'è un punto lasciava «Report v1.2» senza formato, e la creazione falliva.
/// È la regola con cui il kernel nomina una nota nuova (`new_notes_id`): la
/// domanda si fa al formato, non alla forma del nome.
///
/// Un nome che finisce col punto resta com'è: la regola dei nomi nuovi lo
/// rifiuta e spiega perché, mentre un'estensione aggiunta lo nasconderebbe.
pub(crate) fn with_extension(
    host: &(impl VaultRead + ?Sized),
    name: &str,
    extension: &str,
) -> String {
    let last = name.rsplit('/').next().unwrap_or(name);
    if last.ends_with('.') || host.format_of(&DocId::new(name)).is_some() {
        name.to_string()
    } else {
        format!("{name}.{extension}")
    }
}

/// Il nome scelto dall'utente per un documento che esiste già: senza
/// estensione eredita quella del documento, così una rinomina non cambia mai
/// il formato di un file.
pub(crate) fn keeping_extension(
    host: &(impl VaultRead + ?Sized),
    doc: &DocId,
    name: &str,
) -> String {
    match extension_of(doc) {
        // Il nome porta già l'estensione del documento: un allegato non ha un
        // formato che la riconosca, e `foto.png` diventava `foto.png.png`.
        Some(ext)
            if extension_of(&DocId::new(name)).is_some_and(|own| {
                fub_abi::rules::path::resolution_key(own)
                    == fub_abi::rules::path::resolution_key(ext)
            }) =>
        {
            name.to_string()
        }
        Some(ext) => with_extension(host, name, ext),
        None => name.to_string(),
    }
}

/// Il testo del wikilink che porta a `target`: il nome pagina se la
/// risoluzione del vault lo manda lì, poi il nome con la sua estensione, poi
/// il percorso senza estensione, e solo in ultimo il percorso intero. Chiede al
/// kernel invece di indovinare la regola: due note omonime in cartelle diverse,
/// o nella stessa cartella con formati diversi, sono esattamente il caso in cui
/// il nome da solo porterebbe altrove.
pub(crate) fn link_reference(
    host: &(impl ReadApi + ?Sized),
    target: &DocId,
) -> Result<String, PluginError> {
    let path = target.as_str();
    let file_name = path.rsplit('/').next().filter(|name| *name != path);
    let without_extension = path
        .rsplit_once('.')
        .map(|(stem, _)| stem)
        .filter(|stem| !stem.is_empty() && !stem.ends_with('/'));
    for candidate in [Some(target.page_name()), file_name, without_extension]
        .into_iter()
        .flatten()
    {
        let resolved = match host.query_index(IndexQuery::Resolve {
            target: LinkTarget::wiki(candidate),
            from: None,
        }) {
            Ok(resolved) => resolved,
            // Un host che non sa risolvere non ferma il gesto: il percorso
            // intero porta sempre alla nota, com'era prima.
            Err(PluginError::Unserved(_)) => break,
            Err(error) => return Err(error),
        };
        if matches!(resolved, IndexResult::Resolved(Some(ref found)) if found.doc == *target) {
            return Ok(candidate.to_string());
        }
    }
    Ok(path.to_string())
}
