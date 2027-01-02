//! Test dei due nodi concettuali sciolti nel kernel:
//!
//! 1. **Rename con identità**: `rename_document` sposta il file, migra grafo e
//!    modello, emette `DocumentRenamed` (non remove+add) e riscrive in modo
//!    chirurgico i link entranti per nome/path — mai quelli per alias.
//! 2. **Dispatch a coda**: gli `EventHandler` girano dentro al kernel senza
//!    rientranza; un handler può emettere eventi e scrivere documenti durante
//!    `handle` senza innescare dispatch ricorsivi.
//!
//! Il provider è lo stesso giocattolo di `workspace_incremental.rs`, con una
//! riga in più: una riga non vuota = un wikilink; `alias: X` dichiara un alias
//! nel frontmatter; `[testo](dest)` è un link markdown — `Path` se `dest` è un
//! percorso, `Url` se è un indirizzo. Serve perché le due specie di link hanno
//! regole di riscrittura diverse (il path è relativo a chi lo scrive) e la
//! differenza si vede solo su un documento vero, con degli offset veri.

use std::sync::{Arc, Mutex};

use camino::Utf8PathBuf;
use fub_abi::edit::WriteBase;
use fub_abi::error::{FormatError, PluginError};
use fub_abi::event::{Event, EventKind, EventMask, Notice};
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, LinkRewrite, ParseContext, RenderOptions,
    SourceKind,
};
use fub_abi::model::{DocId, DocumentModel, Link, LinkTarget, Span};
use fub_abi::options::syntax;
use fub_abi::traits::{EventHandler, HostApi, JobSpec};
use fub_abi::{FormatProvider, TextEdit};
use fub_kernel::{FormatRegistry, KernelError, Workspace};

struct LinkListProvider;

impl FormatProvider for LinkListProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("linklist", "Lista di link (test)", &["lnk"])
    }

    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::of(&[syntax::WIKILINKS])
    }

    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        let source = source.text().unwrap_or_default();
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        let mut offset = 0usize;
        for line in source.lines() {
            let span = Span::new(offset, offset + line.len());
            offset += line.len() + 1;
            let page = line.trim();
            if page.is_empty() {
                continue;
            }
            if let Some(alias) = page.strip_prefix("alias:") {
                let aliases = model
                    .frontmatter
                    .0
                    .entry("aliases")
                    .or_insert(serde_json::Value::Array(Vec::new()));
                if let Some(arr) = aliases.as_array_mut() {
                    arr.push(serde_json::Value::String(alias.trim().to_string()));
                }
                continue;
            }
            let target = match markdown_dest(page) {
                Some(dest) if dest.contains("://") => LinkTarget::Url(dest.to_string()),
                Some(dest) => LinkTarget::Path(dest.to_string()),
                None => LinkTarget::wiki(page),
            };
            model.links.push(Link {
                target,
                embed: false,
                span,
                context: None,
            });
        }
        model.text = source.to_string();
        Ok(model)
    }

    fn render_html(
        &self,
        model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(format!("<pre>{}</pre>", model.text))
    }

    fn serialize(&self, model: &DocumentModel) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }

    fn rewrite_links(
        &self,
        source: &DocumentSource,
        _ctx: &ParseContext,
        rewrites: &[LinkRewrite],
    ) -> Result<Option<Vec<TextEdit>>, FormatError> {
        let source = source.text().ok_or_else(|| FormatError::Unsupported {
            format: self.descriptor().id,
            got: source.kind(),
        })?;
        let mut edits = Vec::with_capacity(rewrites.len());
        for rewrite in rewrites {
            let slice = source
                .get(rewrite.span.start..rewrite.span.end)
                .ok_or_else(|| {
                    FormatError::Parse("rewrite span outside link-list source".into())
                })?;
            let edit = match &rewrite.target {
                LinkTarget::Wiki { .. } => {
                    if LinkTarget::wiki(slice.trim()) != rewrite.target {
                        return Err(FormatError::Parse(
                            "wikilink changed under link-list rewrite".into(),
                        ));
                    }
                    TextEdit::replace(rewrite.span, rewrite.replacement.clone())
                }
                LinkTarget::Path(expected) => {
                    if markdown_dest(slice) != Some(expected.as_str()) {
                        return Err(FormatError::Parse(
                            "path link changed under link-list rewrite".into(),
                        ));
                    }
                    let start = slice
                        .find("](")
                        .map(|at| at + 2)
                        .ok_or_else(|| FormatError::Parse("missing path destination".into()))?;
                    let end = slice
                        .rfind(')')
                        .filter(|end| *end >= start)
                        .ok_or_else(|| FormatError::Parse("missing path terminator".into()))?;
                    TextEdit::replace(
                        Span::new(rewrite.span.start + start, rewrite.span.start + end),
                        rewrite.replacement.clone(),
                    )
                }
                LinkTarget::Url(_) => {
                    return Err(FormatError::Parse(
                        "remote URLs are not vault rename targets".into(),
                    ));
                }
            };
            edits.push(edit);
        }
        Ok(Some(edits))
    }
}

/// La destinazione di `[etichetta](destinazione)`, se la riga è tutta lì.
fn markdown_dest(line: &str) -> Option<&str> {
    let rest = line.strip_prefix('[')?;
    let (_label, rest) = rest.split_once("](")?;
    rest.strip_suffix(')')
}

struct TempDir(Utf8PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let base = Utf8PathBuf::from_path_buf(std::env::temp_dir())
            .expect("temp dir non UTF-8")
            .join(format!("fub-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("crea temp dir");
        TempDir(base)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn workspace(dir: &Utf8PathBuf) -> Workspace {
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(LinkListProvider))
        .expect("nessun conflitto di estensioni");
    let mut ws = Workspace::new(dir, registry).expect("l'apertura del vault riesce");
    // I plugin di prova si dichiarano prima di registrare (§7.3): il
    // kernel non presta capacità a una stringa.
    for plugin in ["test.chaining", "test.pingpong", "test.jobs"] {
        ws.register_core_feature(plugin, plugin)
            .expect("dichiarato");
    }
    ws.reindex().expect("reindex vault vuoto");
    ws
}

// ---------------------------------------------------------------------------
// Rename
// ---------------------------------------------------------------------------

#[test]
fn rename_moves_identity_rewrites_name_links_and_emits_renamed() {
    let dir = TempDir::new("rename-base");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "Nota\nAltraCosa", WriteBase::Dictated)
        .unwrap();

    let rx = ws.bus().subscribe();
    ws.rename_document(
        &DocId::new("sub/Nota.lnk"),
        &DocId::new("sub/Rinominata.lnk"),
    )
    .unwrap();

    // Il file è stato spostato e l'identità migrata (niente remove+add).
    assert!(!dir.0.join("sub/Nota.lnk").exists());
    assert!(dir.0.join("sub/Rinominata.lnk").exists());
    assert!(!ws.documents().contains(&DocId::new("sub/Nota.lnk")));

    // Il wikilink per nome è stato riscritto chirurgicamente (l'altra riga no).
    let src = ws.read_source(&DocId::new("a.lnk")).unwrap();
    assert_eq!(src, "Rinominata\nAltraCosa");

    // Il grafo segue: il backlink punta al nuovo id.
    let bl = ws.backlinks(&DocId::new("sub/Rinominata.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("a.lnk"));

    // Fra gli eventi c'è DocumentRenamed con la coppia giusta.
    let mut renamed = None;
    while let Ok(and) = rx.try_recv() {
        if let Event::DocumentRenamed { from, to } = and.event {
            renamed = Some((from, to));
        }
    }
    assert_eq!(
        renamed,
        Some((DocId::new("sub/Nota.lnk"), DocId::new("sub/Rinominata.lnk")))
    );
}

#[test]
fn rename_leaves_alias_links_untouched() {
    let dir = TempDir::new("rename-alias");
    let mut ws = workspace(&dir.0);
    ws.write_document(
        &DocId::new("Persona.lnk"),
        "alias: Mario",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(&DocId::new("b.lnk"), "Mario", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("Persona.lnk"), &DocId::new("Anagrafica.lnk"))
        .unwrap();

    // L'alias vive nel frontmatter del target: il link sopravvive invariato.
    assert_eq!(ws.read_source(&DocId::new("b.lnk")).unwrap(), "Mario");
    let bl = ws.backlinks(&DocId::new("Anagrafica.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("b.lnk"));
}

#[test]
fn rename_does_not_hijack_links_to_a_homonym() {
    let dir = TempDir::new("rename-homonym");
    let mut ws = workspace(&dir.0);
    // `Nota` risolve alla radice (shortest path), non a sub/Nota.
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "Nota", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("sub/Nota.lnk"), &DocId::new("sub/Z.lnk"))
        .unwrap();

    // Il link di `a` puntava all'omonimo alla radice: non va toccato.
    assert_eq!(ws.read_source(&DocId::new("a.lnk")).unwrap(), "Nota");
    assert_eq!(
        ws.backlinks(&DocId::new("Nota.lnk"))[0].source,
        DocId::new("a.lnk")
    );
}

/// IMP-101: un wikilink col path parziale (`Progetti/Alpha` per
/// `Note/Progetti/Alpha`) è un backlink, e la rinomina lo riscrive come un
/// link per path; uno che punta a un omonimo più vicino alla radice no.
#[test]
fn rename_rewrites_a_partial_path_link() {
    let dir = TempDir::new("rename-partial-path");
    let mut ws = workspace(&dir.0);
    ws.write_document(
        &DocId::new("Note/Progetti/Alpha.lnk"),
        "",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("Note/index.lnk"),
        "Progetti/Alpha\nAltraCosa",
        WriteBase::Dictated,
    )
    .unwrap();
    assert_eq!(
        ws.backlinks(&DocId::new("Note/Progetti/Alpha.lnk"))[0].source,
        DocId::new("Note/index.lnk")
    );

    ws.rename_document(
        &DocId::new("Note/Progetti/Alpha.lnk"),
        &DocId::new("Note/Progetti/Beta.lnk"),
    )
    .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("Note/index.lnk")).unwrap(),
        "Progetti/Beta\nAltraCosa"
    );
    let bl = ws.backlinks(&DocId::new("Note/Progetti/Beta.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("Note/index.lnk"));

    // Con `Progetti/Beta` anche alla radice, il link va a quello: rinominare
    // l'altro non lo tocca.
    ws.write_document(&DocId::new("Progetti/Gamma.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("Note/altra.lnk"),
        "Progetti/Gamma",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("Note/Progetti/Gamma.lnk"),
        "",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.rename_document(
        &DocId::new("Note/Progetti/Gamma.lnk"),
        &DocId::new("Note/Progetti/Delta.lnk"),
    )
    .unwrap();
    assert_eq!(
        ws.read_source(&DocId::new("Note/altra.lnk")).unwrap(),
        "Progetti/Gamma"
    );
}

#[test]
fn rename_to_contended_name_rewrites_by_path() {
    let dir = TempDir::new("rename-ambiguous");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Altra.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "Nota", WriteBase::Dictated)
        .unwrap();

    // Il nuovo nome `Altra` è conteso: la riscrittura deve usare il path.
    ws.rename_document(&DocId::new("sub/Nota.lnk"), &DocId::new("sub/Altra.lnk"))
        .unwrap();

    assert_eq!(ws.read_source(&DocId::new("a.lnk")).unwrap(), "sub/Altra");
    let bl = ws.backlinks(&DocId::new("sub/Altra.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("a.lnk"));
}

/// **Anche il path senza estensione si può contendere**, e finché questo test
/// non c'è stato la riscrittura lo dava per univoco in un commento.
///
/// La chiave di `path_index` è `resolution_key(strip_ext(…))`: `sub/Altra.lnk`
/// e `sub/Altra.txt` la condividono. Con un solo formato registrato il caso non
/// è raggiungibile — ed è la ragione per cui nessuno l'aveva mai incontrato —
/// ma un vault con due formati è la normalità appena un plugin ne porta uno.
///
/// Qui non si sta scegliendo cosa mostrare a schermo: si sta **scrivendo dentro
/// i documenti di terzi** il riferimento che un altro programma leggerà.
#[test]
fn rename_to_a_contended_path_writes_the_whole_path() {
    let dir = TempDir::new("rename-path-ambiguous");
    let mut registry = FormatRegistry::new();
    registry.register(Box::new(LinkListProvider)).unwrap();
    // Il secondo formato: serve solo a mettere nell'indice un documento che
    // condivide il path senza estensione, cioè a rendere contesa la seconda
    // forma esattamente come `Altra.lnk` rende contesa la prima.
    registry
        .register(fub_testkit::SampleText::by_extension("txt").boxed())
        .unwrap();
    let mut ws = Workspace::new(&dir.0, registry).expect("l'apertura del vault riesce");
    ws.reindex().unwrap();

    ws.write_document(&DocId::new("Altra.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("sub/Altra.txt"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "Nota", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("sub/Nota.lnk"), &DocId::new("sub/Altra.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("a.lnk")).unwrap(),
        "sub/Altra.lnk",
        "`sub/Altra` sarebbe stato ambiguo quanto `Altra`: il path senza \
         estensione è una chiave, e una chiave si contende"
    );
    let bl = ws.backlinks(&DocId::new("sub/Altra.lnk"));
    assert_eq!(bl.len(), 1, "e il riferimento riscritto risolve davvero");
    assert_eq!(bl[0].source, DocId::new("a.lnk"));
}

#[test]
fn case_only_rename_preserves_identity() {
    // `nota.lnk` → `Nota.lnk`: su un filesystem case-insensitive il target
    // "esiste già" (è lo stesso file) — il rename deve comunque riuscire.
    let dir = TempDir::new("rename-case");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "nota", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("nota.lnk"), &DocId::new("Nota.lnk"))
        .unwrap();

    assert!(ws.documents().contains(&DocId::new("Nota.lnk")));
    assert!(!ws.documents().contains(&DocId::new("nota.lnk")));
    // La risoluzione è case-insensitive: il backlink sopravvive.
    let bl = ws.backlinks(&DocId::new("Nota.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("a.lnk"));
}

#[test]
fn rename_rewrites_the_self_link_too() {
    // Il self-link è escluso dai backlink per scelta, ma al rename va
    // riscritto come gli altri: `[[Nota]]` dentro Nota stessa resterebbe
    // dangling — e verrebbe dirottato da chi ricreasse il vecchio nome.
    let dir = TempDir::new("rename-self");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "Nota", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("Rinominata.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("Rinominata.lnk")).unwrap(),
        "Rinominata",
        "il self-link deve seguire il rename, applicato al path nuovo"
    );
}

// ---------------------------------------------------------------------------
// Rinomina con i file a byte (D-3)
// ---------------------------------------------------------------------------

/// Un formato a byte come quelli dei file Craft: ogni riga UTF-8 non vuota del
/// file è un link a un percorso, le altre righe sono byte qualsiasi. Non sa
/// riscrivere (il `rewrite_links` di serie, `Ok(None)`), a meno che non sia
/// costruito con `rewrites: true`, nel qual caso risponde con un edit come
/// farebbe un formato testuale.
struct ByteLinkProvider {
    rewrites: bool,
}

impl FormatProvider for ByteLinkProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor {
            source: SourceKind::Bytes,
            ..FormatDescriptor::text("bytelink", "Link in un file a byte (test)", &["blk"])
        }
    }

    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::of(&[])
    }

    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        let mut offset = 0usize;
        for line in source.bytes().split(|byte| *byte == b'\n') {
            let span = Span::new(offset, offset + line.len());
            offset += line.len() + 1;
            let Ok(target) = std::str::from_utf8(line) else {
                continue;
            };
            let target = target.trim();
            if target.is_empty() {
                continue;
            }
            model.links.push(Link {
                target: LinkTarget::Path(target.to_string()),
                embed: true,
                span,
                context: None,
            });
        }
        Ok(model)
    }

    fn render_html(
        &self,
        _model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(String::new())
    }

    fn serialize(&self, _model: &DocumentModel) -> Result<String, FormatError> {
        Err(FormatError::Unsupported {
            format: self.descriptor().id,
            got: SourceKind::Text,
        })
    }

    fn rewrite_links(
        &self,
        _source: &DocumentSource,
        _ctx: &ParseContext,
        rewrites: &[LinkRewrite],
    ) -> Result<Option<Vec<TextEdit>>, FormatError> {
        if !self.rewrites {
            return Ok(None);
        }
        Ok(Some(
            rewrites
                .iter()
                .map(|rewrite| TextEdit::replace(rewrite.span, rewrite.replacement.clone()))
                .collect(),
        ))
    }
}

/// Un formato testuale che dichiara link ma non sa riscriverli: la sorgente di
/// testo senza riscrittura, che ferma la rinomina.
struct MuteTextProvider;

impl FormatProvider for MuteTextProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("mute", "Testo che non si riscrive (test)", &["mut"])
    }

    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::of(&[])
    }

    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        let text = source.text().unwrap_or_default();
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        let target = text.trim();
        if !target.is_empty() {
            model.links.push(Link {
                target: LinkTarget::Path(target.to_string()),
                embed: false,
                span: Span::new(0, text.len()),
                context: None,
            });
        }
        model.text = text.to_string();
        Ok(model)
    }

    fn render_html(
        &self,
        _model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(String::new())
    }

    fn serialize(&self, model: &DocumentModel) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }
}

/// Il vault dei test a byte: le note `.lnk`, i file a byte `.blk` e i testi
/// muti `.mut`.
fn byte_workspace(dir: &Utf8PathBuf, byte_rewrites: bool) -> Workspace {
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(LinkListProvider))
        .expect("nessun conflitto di estensioni");
    registry
        .register(Box::new(ByteLinkProvider {
            rewrites: byte_rewrites,
        }))
        .expect("nessun conflitto di estensioni");
    registry
        .register(Box::new(MuteTextProvider))
        .expect("nessun conflitto di estensioni");
    Workspace::new(dir, registry).expect("l'apertura del vault riesce")
}

/// Il contenuto di un file a byte che punta a `targets`: un byte che non è
/// UTF-8 in testa, perché il file a byte sia davvero tale.
fn byte_file(targets: &[&str]) -> Vec<u8> {
    let mut bytes = vec![0xff, 0xfe, 0x00, b'\n'];
    for target in targets {
        bytes.extend_from_slice(target.as_bytes());
        bytes.push(b'\n');
    }
    bytes
}

fn link_rewrite_message(outcome: fub_kernel::Result<fub_abi::RenameReport>) -> String {
    match outcome {
        Err(KernelError::LinkRewrite(message)) => message,
        other => panic!("atteso l'esito parziale LinkRewrite, arrivato {other:?}"),
    }
}

#[test]
fn renaming_a_file_that_byte_files_point_to_succeeds_and_names_them() {
    let dir = TempDir::new("rename-bytes-asset");
    std::fs::write(dir.0.join("foto.png"), b"\x89PNG finto").unwrap();
    let disegno = byte_file(&["foto.png"]);
    let copia = byte_file(&["../foto.png", "altro.png"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    std::fs::create_dir_all(dir.0.join("sub")).unwrap();
    std::fs::write(dir.0.join("sub/copia.blk"), &copia).unwrap();
    std::fs::write(dir.0.join("nota.lnk"), "[foto](foto.png)").unwrap();
    let mut ws = byte_workspace(&dir.0, false);
    ws.reindex().unwrap();

    let message = link_rewrite_message(
        ws.rename_document(&DocId::new("foto.png"), &DocId::new("img/foto2.png")),
    );

    // Il file è rinominato.
    assert!(!dir.0.join("foto.png").exists());
    assert!(dir.0.join("img/foto2.png").exists());
    // La nota testuale è aggiornata.
    assert_eq!(
        ws.read_source(&DocId::new("nota.lnk")).unwrap(),
        "[foto](img/foto2.png)"
    );
    // I file a byte hanno gli stessi byte di prima.
    assert_eq!(std::fs::read(dir.0.join("disegno.blk")).unwrap(), disegno);
    assert_eq!(std::fs::read(dir.0.join("sub/copia.blk")).unwrap(), copia);
    // E l'avviso li nomina tutti e due, col nome vecchio a cui puntano.
    assert!(
        message.contains(
            "disegno.blk: un file a byte non si riscrive, il link punta ancora a foto.png"
        ),
        "{message}"
    );
    assert!(
        message.contains(
            "sub/copia.blk: un file a byte non si riscrive, il link punta ancora a foto.png"
        ),
        "{message}"
    );
    assert_eq!(message.matches("un file a byte non si riscrive").count(), 2);
    assert!(!message.contains("nota.lnk"), "{message}");
}

#[test]
fn renaming_a_note_that_a_byte_file_points_to_rewrites_the_other_notes() {
    let dir = TempDir::new("rename-bytes-doc");
    let disegno = byte_file(&["Nota.lnk"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    std::fs::write(dir.0.join("Nota.lnk"), "").unwrap();
    std::fs::write(dir.0.join("a.lnk"), "Nota").unwrap();
    let mut ws = byte_workspace(&dir.0, false);
    ws.reindex().unwrap();

    let message = link_rewrite_message(
        ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("Rinominata.lnk")),
    );

    assert!(!dir.0.join("Nota.lnk").exists());
    assert!(dir.0.join("Rinominata.lnk").exists());
    assert_eq!(ws.read_source(&DocId::new("a.lnk")).unwrap(), "Rinominata");
    assert_eq!(std::fs::read(dir.0.join("disegno.blk")).unwrap(), disegno);
    assert_eq!(
        message,
        "disegno.blk: un file a byte non si riscrive, il link punta ancora a Nota.lnk"
    );
}

#[test]
fn a_byte_file_pointing_to_itself_moves_with_the_same_bytes() {
    let dir = TempDir::new("rename-bytes-self");
    let disegno = byte_file(&["disegno.blk"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    let mut ws = byte_workspace(&dir.0, false);
    ws.reindex().unwrap();

    let message = link_rewrite_message(
        ws.rename_document(&DocId::new("disegno.blk"), &DocId::new("sub/logo.blk")),
    );

    assert!(!dir.0.join("disegno.blk").exists());
    assert_eq!(std::fs::read(dir.0.join("sub/logo.blk")).unwrap(), disegno);
    assert!(ws.documents().contains(&DocId::new("sub/logo.blk")));
    assert_eq!(
        message,
        "sub/logo.blk: un file a byte non si riscrive, il link punta ancora a disegno.blk"
    );
}

#[test]
fn a_text_source_without_rewrite_still_stops_the_rename_beside_a_byte_file() {
    let dir = TempDir::new("rename-bytes-mute");
    std::fs::write(dir.0.join("foto.png"), b"\x89PNG finto").unwrap();
    let disegno = byte_file(&["foto.png"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    std::fs::write(dir.0.join("muto.mut"), "foto.png").unwrap();
    let mut ws = byte_workspace(&dir.0, false);
    ws.reindex().unwrap();

    let outcome = ws.rename_document(&DocId::new("foto.png"), &DocId::new("foto2.png"));

    assert!(
        matches!(outcome, Err(KernelError::Format(_))),
        "la sorgente di testo senza riscrittura ferma la rinomina: {outcome:?}"
    );
    assert!(dir.0.join("foto.png").exists());
    assert!(!dir.0.join("foto2.png").exists());
    assert_eq!(std::fs::read(dir.0.join("disegno.blk")).unwrap(), disegno);
    assert_eq!(std::fs::read(dir.0.join("muto.mut")).unwrap(), b"foto.png");
}

#[test]
fn a_byte_provider_that_answers_with_edits_still_stops_the_rename() {
    // `Ok(Some(..))` su una sorgente a byte resta quello che era: il kernel non
    // applica edit testuali a dei byte, e la rinomina non parte.
    let dir = TempDir::new("rename-bytes-some");
    std::fs::write(dir.0.join("foto.png"), b"\x89PNG finto").unwrap();
    let disegno = byte_file(&["foto.png"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    let mut ws = byte_workspace(&dir.0, true);
    ws.reindex().unwrap();

    let outcome = ws.rename_document(&DocId::new("foto.png"), &DocId::new("foto2.png"));

    assert!(
        matches!(outcome, Err(KernelError::Format(_))),
        "{outcome:?}"
    );
    assert!(dir.0.join("foto.png").exists());
    assert_eq!(std::fs::read(dir.0.join("disegno.blk")).unwrap(), disegno);
}

#[test]
fn undoing_a_rename_beside_a_byte_file_leaves_the_byte_file_alone() {
    let dir = TempDir::new("rename-bytes-undo");
    std::fs::write(dir.0.join("foto.png"), b"\x89PNG finto").unwrap();
    let disegno = byte_file(&["foto.png"]);
    std::fs::write(dir.0.join("disegno.blk"), &disegno).unwrap();
    std::fs::write(dir.0.join("nota.lnk"), "[foto](foto.png)").unwrap();
    let mut ws = byte_workspace(&dir.0, false);
    ws.reindex().unwrap();

    link_rewrite_message(ws.rename_document(&DocId::new("foto.png"), &DocId::new("foto2.png")));
    // Tornare al nome vecchio: la nota torna com'era, il file a byte non ha
    // niente da annullare e, ora che il nome è quello giusto, non è nominato.
    ws.rename_document(&DocId::new("foto2.png"), &DocId::new("foto.png"))
        .unwrap();

    assert!(dir.0.join("foto.png").exists());
    assert_eq!(
        ws.read_source(&DocId::new("nota.lnk")).unwrap(),
        "[foto](foto.png)"
    );
    assert_eq!(std::fs::read(dir.0.join("disegno.blk")).unwrap(), disegno);
}

// ---------------------------------------------------------------------------
// Link markdown: archi come gli altri, con una regola di riscrittura in più
// ---------------------------------------------------------------------------

#[test]
fn a_markdown_path_link_is_an_edge_like_a_wikilink() {
    // La decisione 0004: `[t](sub/Nota.lnk)` deve avere backlink e arco esattamente
    // come `[[Nota]]`, o «aggiornamento link su rinomina» è vero a metà.
    let dir = TempDir::new("pathlink-edge");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[testo](sub/Nota.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();

    let bl = ws.backlinks(&DocId::new("sub/Nota.lnk"));
    assert_eq!(bl.len(), 1);
    assert_eq!(bl[0].source, DocId::new("a.lnk"));
}

#[test]
fn urls_and_links_out_of_the_vault_are_not_edges() {
    let dir = TempDir::new("pathlink-nonedge");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[web](https://esempio.test/Nota.lnk)\n[fuori](../Nota.lnk)\n[ancora](#sezione)",
        WriteBase::Dictated,
    )
    .unwrap();

    assert!(ws.backlinks(&DocId::new("Nota.lnk")).is_empty());
    // E un rename non li tocca: non c'è niente da riparare.
    ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("Spostata.lnk"))
        .unwrap();
    assert_eq!(
        ws.read_source(&DocId::new("a.lnk")).unwrap(),
        "[web](https://esempio.test/Nota.lnk)\n[fuori](../Nota.lnk)\n[ancora](#sezione)"
    );
}

#[test]
fn a_path_link_does_not_resolve_by_name_or_alias() {
    // Un wikilink `[[Nota]]` pesca il nome ovunque sia; `[t](Nota.lnk)` no:
    // l'utente ha scritto un path, e alla radice quel path non c'è.
    let dir = TempDir::new("pathlink-strict");
    let mut ws = workspace(&dir.0);
    ws.write_document(
        &DocId::new("sub/Nota.lnk"),
        "alias: Mario",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[per nome](Nota.lnk)\n[per alias](Mario)",
        WriteBase::Dictated,
    )
    .unwrap();

    assert!(ws.backlinks(&DocId::new("sub/Nota.lnk")).is_empty());
}

#[test]
fn a_path_link_takes_its_extension_seriously() {
    // `sub/Nota` senza estensione risolve (è la chiave dei wikilink), ma
    // `sub/Nota.png` no: non esiste, e non deve ricadere sul `.lnk` omonimo.
    let dir = TempDir::new("pathlink-ext");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("sub/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[senza](sub/Nota)",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("b.lnk"),
        "[sbagliata](sub/Nota.png)",
        WriteBase::Dictated,
    )
    .unwrap();

    let sources: Vec<DocId> = ws
        .backlinks(&DocId::new("sub/Nota.lnk"))
        .into_iter()
        .map(|r| r.source)
        .collect();
    assert_eq!(sources, [DocId::new("a.lnk")]);
}

#[test]
fn renaming_a_target_rewrites_incoming_path_links_relative_to_each_source() {
    // Lo stesso documento è scritto in due modi diversi da due cartelle
    // diverse: la riscrittura deve produrre due testi diversi, ciascuno
    // relativo a chi lo contiene. È la differenza col wikilink, ed è tutta qui.
    let dir = TempDir::new("pathlink-rewrite");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("note/Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[t](note/Nota.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("note/vicina.lnk"),
        "[t](Nota.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();
    ws.write_document(
        &DocId::new("x/y/lontana.lnk"),
        "[t](../../note/Nota.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();

    ws.rename_document(
        &DocId::new("note/Nota.lnk"),
        &DocId::new("archivio/Rinominata.lnk"),
    )
    .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("a.lnk")).unwrap(),
        "[t](archivio/Rinominata.lnk)"
    );
    assert_eq!(
        ws.read_source(&DocId::new("note/vicina.lnk")).unwrap(),
        "[t](../archivio/Rinominata.lnk)"
    );
    assert_eq!(
        ws.read_source(&DocId::new("x/y/lontana.lnk")).unwrap(),
        "[t](../../archivio/Rinominata.lnk)"
    );
    assert_eq!(
        ws.backlinks(&DocId::new("archivio/Rinominata.lnk")).len(),
        3
    );
}

#[test]
fn moving_a_document_rebases_its_own_relative_links() {
    // Il caso che il wikilink non ha: a spostarsi è la **sorgente**, e i suoi
    // link relativi puntavano da dove non è più. Nessun backlink lo segnala —
    // il documento che si rompe è quello che si è mosso.
    let dir = TempDir::new("pathlink-rebase");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("note/altra.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("radice.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[giù](note/altra.lnk)\n[accanto](radice.lnk)\n[dalla radice](/radice.lnk)\n[[radice]]",
        WriteBase::Dictated,
    )
    .unwrap();

    ws.rename_document(&DocId::new("a.lnk"), &DocId::new("x/y/a.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("x/y/a.lnk")).unwrap(),
        // I due relativi risalgono; quello dalla radice e il wikilink non si
        // toccano — nessuno dei due dipende da dove sta il documento.
        "[giù](../../note/altra.lnk)\n[accanto](../../radice.lnk)\n[dalla radice](/radice.lnk)\n[[radice]]"
    );
    assert_eq!(
        ws.backlinks(&DocId::new("note/altra.lnk"))[0].source,
        DocId::new("x/y/a.lnk")
    );
}

#[test]
fn a_moved_document_rewrites_its_self_link_and_its_links_together() {
    let dir = TempDir::new("pathlink-self");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("altra.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[io](a.lnk)\n[lei](altra.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();

    ws.rename_document(&DocId::new("a.lnk"), &DocId::new("sub/b.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("sub/b.lnk")).unwrap(),
        "[io](b.lnk)\n[lei](../altra.lnk)"
    );
}

#[test]
fn a_rewritten_reference_is_escaped_and_regains_its_extension() {
    // Due cose che il riferimento nuovo deve garantire e il vecchio no: che
    // stia dentro `[]()` senza rompersi, e che risolva senza ambiguità.
    let dir = TempDir::new("pathlink-escape");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "[t](Nota)", WriteBase::Dictated)
        .unwrap();

    ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("f(x) uno.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("a.lnk")).unwrap(),
        "[t](f%28x%29%20uno.lnk)"
    );
    // E il link riscritto è di nuovo un arco: è l'unica prova che conti.
    assert_eq!(
        ws.backlinks(&DocId::new("f(x) uno.lnk"))[0].source,
        DocId::new("a.lnk")
    );
}

#[test]
fn an_encoded_path_link_is_the_same_edge_as_a_bare_one() {
    let dir = TempDir::new("pathlink-encoded");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("sub/nota uno.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[t](sub/nota%20uno.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();

    assert_eq!(
        ws.backlinks(&DocId::new("sub/nota uno.lnk"))[0].source,
        DocId::new("a.lnk")
    );
}

#[test]
fn a_fragment_survives_the_rewrite() {
    let dir = TempDir::new("pathlink-fragment");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[t](Nota.lnk#una-sezione)",
        WriteBase::Dictated,
    )
    .unwrap();

    ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("sub/Spostata.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("a.lnk")).unwrap(),
        "[t](sub/Spostata.lnk#una-sezione)"
    );
}

#[test]
fn a_dangling_path_link_is_left_alone() {
    // Riscrivere un link già rotto vorrebbe dire indovinare cosa intendeva.
    let dir = TempDir::new("pathlink-dangling");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(
        &DocId::new("a.lnk"),
        "[rotto](mai/esistito.lnk)",
        WriteBase::Dictated,
    )
    .unwrap();

    ws.rename_document(&DocId::new("a.lnk"), &DocId::new("sub/a.lnk"))
        .unwrap();

    assert_eq!(
        ws.read_source(&DocId::new("sub/a.lnk")).unwrap(),
        "[rotto](mai/esistito.lnk)"
    );
}

#[test]
fn rename_migrates_the_active_document_and_removal_clears_it() {
    let dir = TempDir::new("rename-active");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.set_active_document(Some(DocId::new("Nota.lnk")));

    // Dopo il rename il kernel deve rispondere col path nuovo, o le view che
    // leggono `active_document` si svuotano fino al prossimo cambio nota.
    ws.rename_document(&DocId::new("Nota.lnk"), &DocId::new("Spostata.lnk"))
        .unwrap();
    assert_eq!(ws.active_document(), Some(DocId::new("Spostata.lnk")));

    // E una nota rimossa non può restare "attiva".
    ws.remove_document(&DocId::new("Spostata.lnk"));
    assert_eq!(ws.active_document(), None);
}

#[test]
fn rename_cannot_escape_the_vault() {
    let dir = TempDir::new("rename-escape");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();

    for outside in ["../fuori.lnk", "sub/../../fuori.lnk", "a//b.lnk", "./x.lnk"] {
        let err = ws
            .rename_document(&DocId::new("Nota.lnk"), &DocId::new(outside))
            .unwrap_err();
        assert!(
            err.to_string().contains("nome non valido"),
            "`{outside}` doveva essere rifiutato, invece: {err}"
        );
    }
    // La nota non si è mossa e nessun file è uscito dal vault.
    assert!(ws.documents().contains(&DocId::new("Nota.lnk")));
    assert!(!dir.0.parent().unwrap().join("fuori.lnk").exists());
}

#[test]
fn rename_onto_existing_document_is_refused() {
    let dir = TempDir::new("rename-clash");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("a.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("b.lnk"), "", WriteBase::Dictated)
        .unwrap();

    let err = ws
        .rename_document(&DocId::new("a.lnk"), &DocId::new("b.lnk"))
        .unwrap_err();
    assert!(err.to_string().contains("esiste già"));
    // Nessun danno collaterale.
    assert!(ws.documents().contains(&DocId::new("a.lnk")));
    assert!(ws.documents().contains(&DocId::new("b.lnk")));
}

// ---------------------------------------------------------------------------
// Rename esterno (watcher): migrazione d'identità, non remove+add
// ---------------------------------------------------------------------------

#[test]
fn an_external_rename_migrates_identity_and_emits_renamed() {
    let dir = TempDir::new("extrename");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "AltraCosa", WriteBase::Dictated)
        .unwrap();
    ws.set_active_document(Some(DocId::new("Nota.lnk")));

    // Qualcun altro (Finder, Obsidian, sync) sposta il file.
    std::fs::rename(dir.0.join("Nota.lnk"), dir.0.join("Spostata.lnk")).unwrap();

    let rx = ws.bus().subscribe();
    assert!(ws
        .sync_renamed_path(&dir.0.join("Nota.lnk"), &dir.0.join("Spostata.lnk"))
        .unwrap());

    // Identità migrata: modelli, documento attivo, e l'evento è Renamed —
    // non la coppia Removed+Changed che spezzerebbe versioning e meta.
    assert!(!ws.documents().contains(&DocId::new("Nota.lnk")));
    assert!(ws.documents().contains(&DocId::new("Spostata.lnk")));
    assert_eq!(ws.active_document(), Some(DocId::new("Spostata.lnk")));
    let events: Vec<Event> = rx.try_iter().map(|n| n.event).collect();
    assert!(
        events
            .iter()
            .any(|and| matches!(and, Event::DocumentRenamed { from, to }
            if from.as_str() == "Nota.lnk" && to.as_str() == "Spostata.lnk")),
        "eventi: {events:?}"
    );
    assert!(
        !events
            .iter()
            .any(|and| matches!(and, Event::DocumentRemoved { .. })),
        "un rename esterno non è una rimozione: {events:?}"
    );
}

/// Il disco è già avanti: se la destinazione non si rilegge, il nome vecchio
/// non resta vivo (difetto 0181).
#[test]
fn a_rename_external_that_not_is_rereads_not_leaves_live_the_name_old() {
    let dir = TempDir::new("extrename-illeggibile");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();

    // Qualcun altro sposta il file, e ciò che atterra al nome nuovo non è
    // testo: la rilettura della destinazione fallirà. Il file però **c'è**, e
    // il vecchio nome sul disco non c'è più.
    std::fs::remove_file(dir.0.join("Nota.lnk")).unwrap();
    std::fs::write(dir.0.join("Spostata.lnk"), [0xff, 0xfe, 0x00]).unwrap();

    let rx = ws.bus().subscribe();
    let _ = ws.sync_renamed_path(&dir.0.join("Nota.lnk"), &dir.0.join("Spostata.lnk"));

    assert!(
        !ws.documents().contains(&DocId::new("Nota.lnk")),
        "il vault continuerebbe a mostrare una nota che sul disco non c'è \
         più, e ad aprirla darebbe un errore, fino alla riapertura del \
         vault: {:?}",
        ws.documents()
    );
    let events: Vec<Event> = rx.try_iter().map(|n| n.event).collect();
    assert!(
        events.iter().any(
            |and| matches!(and, Event::DocumentRemoved { id, .. } if id.as_str() == "Nota.lnk")
        ),
        "e chi ascolta lo viene a sapere adesso, non alla prossima apertura: \
         {events:?}"
    );
}

#[test]
fn an_external_rename_does_not_rewrite_incoming_links() {
    let dir = TempDir::new("extrename-links");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();
    ws.write_document(&DocId::new("a.lnk"), "Nota", WriteBase::Dictated)
        .unwrap();

    std::fs::rename(dir.0.join("Nota.lnk"), dir.0.join("Spostata.lnk")).unwrap();
    ws.sync_renamed_path(&dir.0.join("Nota.lnk"), &dir.0.join("Spostata.lnk"))
        .unwrap();

    // Chi ha rinominato può aver già riscritto i link (Obsidian lo fa):
    // il watcher non tocca le sorgenti altrui.
    assert_eq!(ws.read_source(&DocId::new("a.lnk")).unwrap(), "Nota");
}

#[test]
fn an_external_rename_into_an_ignored_folder_is_a_removal() {
    let dir = TempDir::new("extrename-trash");
    let mut ws = workspace(&dir.0);
    ws.write_document(&DocId::new("Nota.lnk"), "", WriteBase::Dictated)
        .unwrap();

    std::fs::create_dir_all(dir.0.join(".trash")).unwrap();
    std::fs::rename(dir.0.join("Nota.lnk"), dir.0.join(".trash/Nota.lnk")).unwrap();

    let rx = ws.bus().subscribe();
    assert!(ws
        .sync_renamed_path(&dir.0.join("Nota.lnk"), &dir.0.join(".trash/Nota.lnk"))
        .unwrap());
    assert!(ws.documents().is_empty());
    assert!(rx
        .try_iter()
        .any(|n| matches!(n.event, Event::DocumentRemoved { id }
        if id.as_str() == "Nota.lnk")));
}

/// **Una rinomina esterna che atterra su una nota viva non è una rinomina**
/// (§25.1, decisione 0135).
///
/// `mv A.lnk B.lnk` da un terminale, con `B` indicizzata e il suo buffer
/// sporco. Prima della guardia il kernel celebrava il rito della migrazione
/// d'identità sopra un'identità occupata: i tre canali di
/// `migrate_side_data` — organizzazione, spazio per-documento, bozza —
/// scrivevano ciascuno il dato di `A` sopra quello di `B`, e la bozza è
/// l'**unica** copia di ciò che l'utente ha scritto.
///
/// Le tre asserzioni sul dato di `B` erano rosse tutte e tre prima della
/// guardia: la bozza tornava `"il testo non salvato di B"` → `"quello di A"`,
/// l'icona `"🅱️"` → `"🅰️"`, e lo spazio per-documento di `B` veniva
/// `remove_dir_all`-ato prima di ricevere quello di `A`.
#[test]
fn a_rename_external_on_a_notes_live_not_the_squashes_the_data() {
    let dir = TempDir::new("extrename-viva");
    let mut ws = workspace(&dir.0);
    let a = DocId::new("A.lnk");
    let b = DocId::new("B.lnk");
    ws.write_document(&a, "", WriteBase::Dictated).unwrap();
    ws.write_document(&b, "", WriteBase::Dictated).unwrap();

    // Ciò che sta attaccato alle due identità, uno per canale.
    ws.save_draft(&a, "il testo non salvato di A", None)
        .unwrap();
    ws.save_draft(&b, "il testo non salvato di B", None)
        .unwrap();
    ws.set_icon("A.lnk", Some("🅰️".into())).unwrap();
    ws.set_icon("B.lnk", Some("🅱️".into())).unwrap();
    attach_data(&dir.0, "A.lnk");
    attach_data(&dir.0, "B.lnk");

    // `mv A.lnk B.lnk` da fuori: il file di `B` non c'è più, al suo posto c'è
    // quello di `A`.
    std::fs::rename(dir.0.join("A.lnk"), dir.0.join("B.lnk")).unwrap();
    assert!(ws
        .sync_renamed_path(&dir.0.join("A.lnk"), &dir.0.join("B.lnk"))
        .unwrap());

    // Ciò che era di `B` è ancora di `B`, tutto e tre i canali.
    assert_eq!(
        draft_of(&ws, "B.lnk").as_deref(),
        Some("il testo non salvato di B"),
        "la bozza della vittima è l'unica copia di ciò che l'utente ha scritto"
    );
    assert_eq!(
        ws.organization().icons.get("B.lnk").map(String::as_str),
        Some("🅱️"),
        "l'organizzazione della vittima non segue un'identità che non è la sua"
    );
    assert_eq!(
        data_of(&dir.0, "B.lnk").as_deref(),
        Some("i dati di B.lnk"),
        "e nemmeno il suo spazio per-documento"
    );

    // La degradazione, che è ciò che la forma (a) paga: non è una migrazione
    // d'identità ma una rimozione più un'aggiunta, `A` non c'è più e `B` resta
    // viva col testo che le è atterrato addosso.
    assert!(!ws.documents().contains(&a), "A non c'è più");
    assert!(ws.documents().contains(&b), "B è ancora viva");
}

/// Lo spazio per-documento di un plugin, come lo scriverebbe lui. Cammina il
/// disco e non i plugin montati, come `docdata::migrate`.
fn space_data(root: &Utf8PathBuf, doc: &str) -> Utf8PathBuf {
    root.join(".fub/data/plugins/test.appiccicoso")
        .join(fub_abi::rules::doc_data::DOC_SPACE)
        .join(fub_abi::rules::doc_data::encode(doc))
}

fn attach_data(root: &Utf8PathBuf, doc: &str) {
    let dir = space_data(root, doc);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("annotazione"), format!("i dati di {doc}")).unwrap();
}

fn data_of(root: &Utf8PathBuf, doc: &str) -> Option<String> {
    std::fs::read_to_string(space_data(root, doc).join("annotazione")).ok()
}

fn draft_of(ws: &Workspace, doc: &str) -> Option<String> {
    ws.drafts()
        .expect("bozze")
        .drafts
        .into_iter()
        .find(|b| b.doc.as_str() == doc)
        .map(|b| b.text)
}

// ---------------------------------------------------------------------------
// Dispatch a coda (anti-rientranza)
// ---------------------------------------------------------------------------

type Log = Arc<Mutex<Vec<String>>>;

/// Handler che logga ciò che riceve e, su `DocumentChanged`, emette un evento
/// custom e scrive un documento derivato — il caso rientrante per eccellenza.
struct ChainingHandler {
    log: Log,
    /// Ha già reagito? Era una chiave dello `storage_*` dell'host finché quello
    /// esisteva; adesso è un campo — che è il punto per cui la decisione 0013 lo ha
    /// tolto, perché un handler è un oggetto vivo e la memoria ce l'ha già.
    done: bool,
}

impl EventHandler for ChainingHandler {
    fn subscribed(&self) -> EventMask {
        EventMask::of([EventKind::DocumentChanged, EventKind::Custom])
    }

    fn handle(&mut self, notice: &Notice, host: &mut dyn HostApi) -> Result<(), PluginError> {
        let event = &notice.event;
        match event {
            Event::DocumentChanged { id, .. } => {
                self.log.lock().unwrap().push(format!("changed:{id}"));
                // Reagisce solo al documento "innesco", altrimenti la scrittura
                // qui sotto rigenererebbe l'evento all'infinito (il budget del
                // kernel tronca comunque, ma il test vuole un ciclo che converge).
                if id.as_str() == "innesco.lnk" && !self.done {
                    self.done = true;
                    host.emit(Event::Custom {
                        topic: "test/derivato".into(),
                        payload: serde_json::json!({ "da": id.as_str() }),
                    });
                    host.write_document(
                        &DocId::new("derivato.lnk"),
                        "innesco",
                        WriteBase::Dictated,
                    )?;
                }
                Ok(())
            }
            Event::Custom { topic, .. } => {
                self.log.lock().unwrap().push(format!("custom:{topic}"));
                Ok(())
            }
            _ => Ok(()),
        }
    }
}

#[test]
fn handlers_run_queued_not_recursive_and_can_write_documents() {
    let dir = TempDir::new("dispatch");
    let mut ws = workspace(&dir.0);
    let log: Log = Arc::new(Mutex::new(Vec::new()));
    ws.register_event_handler(
        "test.chaining",
        Box::new(ChainingHandler {
            log: log.clone(),
            done: false,
        }),
    )
    .expect("registrato");

    ws.write_document(&DocId::new("innesco.lnk"), "", WriteBase::Dictated)
        .unwrap();

    // Il documento scritto DAL handler esiste ed è nel grafo.
    assert!(ws.documents().contains(&DocId::new("derivato.lnk")));
    assert_eq!(
        ws.backlinks(&DocId::new("innesco.lnk"))
            .first()
            .map(|b| b.source.clone()),
        Some(DocId::new("derivato.lnk"))
    );

    // Ordine FIFO: prima l'evento che ha innescato, poi quelli accodati
    // durante il handle (custom, poi il changed del documento derivato).
    let log = log.lock().unwrap();
    assert_eq!(
        *log,
        vec![
            "changed:innesco.lnk".to_string(),
            "custom:test/derivato".to_string(),
            "changed:derivato.lnk".to_string(),
        ]
    );
}

/// Due handler che si rimbalzano eventi custom a vicenda per sempre: il budget
/// di dispatch tronca il ping-pong invece di bloccare il kernel.
struct PingPongHandler {
    count: Arc<Mutex<usize>>,
}

impl EventHandler for PingPongHandler {
    fn subscribed(&self) -> EventMask {
        // DocumentChanged è la miccia; Custom è il rimbalzo infinito.
        EventMask::of([EventKind::DocumentChanged, EventKind::Custom])
    }

    fn handle(&mut self, _notice: &Notice, host: &mut dyn HostApi) -> Result<(), PluginError> {
        *self.count.lock().unwrap() += 1;
        host.emit(Event::Custom {
            topic: "test/pong".into(),
            payload: serde_json::Value::Null,
        });
        Ok(())
    }
}

#[test]
fn dispatch_budget_stops_infinite_event_loops_loudly() {
    let dir = TempDir::new("pingpong");
    let mut ws = workspace(&dir.0);
    let count = Arc::new(Mutex::new(0usize));
    ws.register_event_handler(
        "test.pingpong",
        Box::new(PingPongHandler {
            count: count.clone(),
        }),
    )
    .expect("registrato");

    let rx = ws.bus().subscribe();
    // L'evento Custom emesso dal handler rialimenta sé stesso: senza budget
    // questo write non tornerebbe mai.
    ws.write_document(&DocId::new("x.lnk"), "", WriteBase::Dictated)
        .unwrap();

    let n = *count.lock().unwrap();
    assert!(n > 0, "il handler deve essere stato chiamato");
    assert!(n <= 2048, "il budget deve aver troncato il ping-pong: {n}");

    // Il troncamento non è silenzioso: sul bus arriva Overflow col conteggio
    // degli eventi persi — il segnale di "riconcilia da zero".
    let mut overflow = None;
    while let Ok(and) = rx.try_recv() {
        if let Event::Overflow { dropped } = and.event {
            overflow = Some(dropped);
        }
    }
    let dropped = overflow.expect("il troncamento deve emettere Event::Overflow");
    assert!(dropped > 0, "Overflow deve contare gli eventi persi");
}

// ---------------------------------------------------------------------------
// Job: lavoro lungo fuori dal giro sincrono
// ---------------------------------------------------------------------------

/// Handler che su `DocumentChanged` chiede un job e su `JobDone` scrive il
/// risultato nel vault: il giro `spawn_job` → coda → `complete_job` →
/// `JobDone`, che è ciò che questo test presidia.
///
/// Il job qui è un **calcolo puro** e resta il caso più semplice: dalla
/// decisione 0027 un job può anche scrivere da sé, e chi non tocca l'host
/// scrive lo stesso job di prima. Che questo test non sia cambiato di una riga
/// è la prova di quella metà.
struct JobRequestingHandler {
    job_id: Arc<Mutex<Option<fub_abi::traits::JobId>>>,
}

impl EventHandler for JobRequestingHandler {
    fn subscribed(&self) -> EventMask {
        EventMask::of([EventKind::DocumentChanged, EventKind::JobDone])
    }

    fn handle(&mut self, notice: &Notice, host: &mut dyn HostApi) -> Result<(), PluginError> {
        let event = &notice.event;
        match event {
            Event::DocumentChanged { id, .. } if id.as_str() == "innesco.lnk" => {
                if self.job_id.lock().unwrap().is_none() {
                    let id = host.spawn_job(JobSpec {
                        job: "sommario".into(),
                        payload: serde_json::json!({ "doc": id.as_str() }),
                    })?;
                    *self.job_id.lock().unwrap() = Some(id);
                }
                Ok(())
            }
            Event::JobDone { id, job, result } => {
                // Riconosce il PROPRIO job dall'id che ha conservato.
                if Some(*id) == *self.job_id.lock().unwrap() {
                    assert_eq!(job, "sommario");
                    let text = result.as_ref().unwrap().as_str().unwrap().to_string();
                    host.write_document(&DocId::new("sommario.lnk"), &text, WriteBase::Dictated)?;
                }
                Ok(())
            }
            _ => Ok(()),
        }
    }
}

#[test]
fn jobs_run_outside_the_kernel_and_complete_via_event() {
    let dir = TempDir::new("jobs");
    let mut ws = workspace(&dir.0);
    let job_id = Arc::new(Mutex::new(None));
    ws.register_event_handler(
        "test.jobs",
        Box::new(JobRequestingHandler {
            job_id: job_id.clone(),
        }),
    )
    .expect("registrato");

    // 1. Il handler chiede il job durante il giro sincrono: il kernel lo
    //    accoda soltanto (niente esecuzione dentro al lock).
    ws.write_document(&DocId::new("innesco.lnk"), "", WriteBase::Dictated)
        .unwrap();
    let jobs = ws.take_pending_jobs();
    assert_eq!(jobs.len(), 1);
    let queued = &jobs[0];
    assert_eq!(queued.spec.job, "sommario");
    assert_eq!(Some(queued.id), *job_id.lock().unwrap());
    assert_eq!(
        queued.plugin, "test.jobs",
        "la coda porta anche CHI lo ha chiesto: il corpo di un job è \
         `Plugin::run_job`, e chi drena deve sapere a chi chiederlo"
    );

    // 2. L'host (qui il test; nell'app un thread) esegue il job FUORI dal
    //    workspace. Questo job non ha bisogno del vault, quindi non c'è nemmeno
    //    un `JobHost` da costruirgli: il risultato è una funzione del payload.
    let result = serde_json::Value::String("innesco".to_string());

    // 3. L'esito rientra come JobDone sul giro sincrono normale: il handler
    //    lo riconosce e scrive il documento derivato.
    ws.complete_job(queued.id, queued.spec.job.clone(), Ok(result));
    assert!(ws.documents().contains(&DocId::new("sommario.lnk")));
    assert_eq!(
        ws.read_source(&DocId::new("sommario.lnk")).unwrap(),
        "innesco"
    );
    // La coda dei job non ricresce da sola.
    assert!(ws.take_pending_jobs().is_empty());
}
