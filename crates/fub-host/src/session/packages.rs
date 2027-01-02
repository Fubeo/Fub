//! Leggere e scrivere un documento di videoscrittura come pacchetto `.docx`,
//! la forma che il worker del motore dei documenti modifica (ADR 0255).
//!
//! L'host resta padrone del file: legge i byte, li converte quando il
//! formato non è `.docx`, fa le prove di preservazione, e salva il pacchetto
//! sul file per innesto con le stesse prove della proiezione
//! ([`crate::rich::save_package`]). Il codec gira fuori dal lucchetto del
//! workspace, come per la proiezione ([`crate::rich`]).

use super::*;

use crate::document_package::{
    DocumentPackageError, DocumentWriteHeader, PackageFailure, PackageMeta, PACKAGE_MAX_BYTES,
};

/// Un documento letto per l'editor dei documenti: il pacchetto se il
/// documento è di videoscrittura, il sorgente come sempre se no.
pub enum PackageRead {
    /// Un documento di videoscrittura: i metadati del suo pacchetto. I byte
    /// li dà [`Host::read_document_package`].
    Package {
        revision: Revision,
        format: Option<DocumentFormat>,
        meta: PackageMeta,
    },
    /// Ogni altro documento, letto come [`Host::read_document_with_format`].
    Source {
        text: String,
        revision: Revision,
        format: Option<DocumentFormat>,
    },
}

impl Host {
    /// Legge `id` preferendo il pacchetto: un documento di videoscrittura dà i
    /// metadati del suo pacchetto, con le prove d'apertura; ogni altro
    /// documento si legge come sempre. Con la chiave la revisione si segna
    /// sotto di lei e la prova a vuoto resta ricordata per il salvataggio,
    /// come per [`Host::open_document_with_format`]; senza, è una lettura
    /// semplice.
    pub fn read_document_preferring_package(
        &self,
        vault: Option<&str>,
        id: &DocId,
        key: Option<&OpenKey>,
    ) -> Result<PackageRead, PluginError> {
        let (rich, format, open_rich) = self.in_session(vault, |session| {
            let workspace = session.workspace.read()?;
            let format = workspace.format_of(id);
            let rich = match crate::rich::codec(format.as_ref()) {
                Some(codec) => Some((
                    codec,
                    workspace
                        .read_source_bytes_to_open(id)
                        .map_err(PluginError::from)?,
                )),
                None => None,
            };
            Ok((rich, format, Arc::clone(&session.open_rich)))
        })?;
        let Some((codec, bytes)) = rich else {
            let (text, revision, format) = self.read_document_as(vault, id, key)?;
            return Ok(PackageRead::Source {
                text,
                revision,
                format,
            });
        };
        let revision = Revision::of_bytes(&bytes);
        let opening = match key {
            Some(_) => crate::rich::Opening::Kept,
            None => crate::rich::Opening::Plain,
        };
        let opened = crate::rich::open_package(codec, id, &bytes, opening);
        drop(bytes);
        let meta = match (opened, key) {
            (Ok(meta), _) => meta,
            (Err(error), Some(_)) => {
                // La chiave non si apre: una prova ricordata prima di
                // fallire non resta senza chi la tiene.
                self.forget_unheld(&[revision]);
                return Err(error);
            }
            (Err(error), None) => return Err(error),
        };
        if let Some(key) = key {
            let closed = open_rich.hold(key, std::slice::from_ref(&revision));
            self.forget_unheld(&closed);
        }
        Ok(PackageRead::Package {
            revision,
            format,
            meta,
        })
    }

    /// I byte del pacchetto di `id` alla revisione `base`, quella che la
    /// lettura dei metadati ha dato: se il file è cambiato nel frattempo è
    /// `conflict` con la revisione nuova, e chi legge ricomincia. Un `.docx`
    /// dà i suoi byte; un `.odt`, un `.rtf` o un `.doc` la conversione.
    pub fn read_document_package(
        &self,
        vault: Option<&str>,
        id: &DocId,
        base: &Revision,
    ) -> Result<Vec<u8>, PackageFailure> {
        let (codec, bytes) = self.read_workspace(vault, |workspace| {
            let codec = crate::rich::codec(workspace.format_of(id).as_ref())
                .ok_or_else(|| not_a_package(id))?;
            let bytes = workspace
                .read_source_bytes_to_open(id)
                .map_err(PluginError::from)?;
            Ok((codec, bytes))
        })?;
        let current = Revision::of_bytes(&bytes);
        if &current != base {
            return Err(DocumentPackageError::Conflict { current: current.0 }.into());
        }
        let package = match crate::rich::package_bytes(codec, id, &bytes)? {
            Some(converted) => converted,
            None => bytes,
        };
        if package.len() > PACKAGE_MAX_BYTES as usize {
            return Err(DocumentPackageError::TooLarge {
                limit: PACKAGE_MAX_BYTES,
            }
            .into());
        }
        Ok(package)
    }

    /// I byte del carattere installato nel sistema di `family` nello stile
    /// chiesto, per le famiglie che un documento usa e che il client non ha;
    /// `None` quando non c'è. Non dipende da un vault: le cartelle sono
    /// quelle dei caratteri del sistema e dell'utente, e chi chiede dà un
    /// nome, mai un percorso. La prima richiesta costruisce il catalogo.
    pub fn read_document_font(
        &self,
        family: &str,
        bold: bool,
        italic: bool,
    ) -> Result<Option<Vec<u8>>, PluginError> {
        crate::rich::system_font(family, bold, italic)
    }

    /// La resa in PNG dell'immagine `bytes` di un documento, un TIFF, un EMF o
    /// un WMF che la WebView non decodifica; `None` quando non ce n'è una. Non
    /// dipende da un vault: i byte li manda il client, che li ha già letti dal
    /// pacchetto.
    pub fn read_document_rendition(&self, bytes: &[u8]) -> Option<Vec<u8>> {
        crate::rich::image_rendition(bytes)
    }

    /// Scrive il pacchetto `package` su `header.id`, dichiarando con
    /// `header.base` da quale revisione parte.
    ///
    /// Tutto dentro il turno di scrittura, come la proiezione: i byte del
    /// file si leggono e si confrontano con la base (diversi: `conflict`), il
    /// codec salva il pacchetto fuori dal lucchetto e i byte nuovi passano
    /// dal CAS della stessa revisione. Un pacchetto che descrive il file com'è
    /// non scrive niente. Due scritture dello stesso documento si mettono in
    /// fila sul turno, e la seconda trova la base superata.
    ///
    /// Con `create` il file non deve esserci (`exists`) e nasce dai byte del
    /// pacchetto, che devono essere un `.docx` leggibile, con un nome `.docx`
    /// (un altro formato è `locked` per `import`): è il salvataggio con nome
    /// di un documento importato.
    ///
    /// Con la chiave di `header.open` le revisioni sovrascritta e nuova si
    /// segnano sotto di lei, come per [`Host::write_open_document`]; le prove
    /// che il salvataggio ha lasciato e che nessuna chiave tiene si
    /// dimenticano.
    pub fn write_document_package(
        &self,
        vault: Option<&str>,
        id: &DocId,
        header: &DocumentWriteHeader,
        package: &[u8],
    ) -> Result<Revision, PackageFailure> {
        let key = header.open.as_deref().map(OpenKey::parse).transpose()?;
        if package.len() > PACKAGE_MAX_BYTES as usize {
            return Err(DocumentPackageError::TooLarge {
                limit: PACKAGE_MAX_BYTES,
            }
            .into());
        }
        let (workspace, open_rich) = self.with_session(vault, |session| {
            (session.workspace.clone(), Arc::clone(&session.open_rich))
        })?;
        let mut trace = RichWrite::default();
        let written = if header.create {
            self.create_package_in(&workspace, id, package)
        } else {
            let base = Revision::new(header.base.clone());
            self.write_package_in(&workspace, id, &base, package, &mut trace)
        };
        if let (Ok(revision), Some(key)) = (&written, &key) {
            let mut held: Vec<Revision> = trace.overwritten.iter().flatten().cloned().collect();
            held.push(revision.clone());
            trace.left.extend(open_rich.hold(key, &held));
        }
        self.forget_unheld(&trace.left);
        written
    }

    fn write_package_in(
        &self,
        workspace: &Custody<Workspace>,
        id: &DocId,
        base: &Revision,
        package: &[u8],
        trace: &mut RichWrite,
    ) -> Result<Revision, PackageFailure> {
        let _turn = workspace.write_turn();
        let (codec, current) = {
            let ws = workspace.read()?;
            let codec =
                crate::rich::codec(ws.format_of(id).as_ref()).ok_or_else(|| not_a_package(id))?;
            (codec, ws.read_source_bytes(id).map_err(PluginError::from)?)
        };
        let revision = Revision::of_bytes(&current);
        if &revision != base {
            return Err(DocumentPackageError::Conflict {
                current: revision.0,
            }
            .into());
        }
        trace.overwritten = Some(Some(revision.clone()));
        trace.left.push(revision.clone());
        let bytes = match crate::rich::save_package(codec, id, &current, package)? {
            crate::rich::Save::Unchanged => return Ok(revision),
            crate::rich::Save::Bytes(bytes) => bytes,
        };
        drop(current);
        Ok(Self::write_bytes_in(workspace, id, &bytes, Some(revision))?)
    }

    fn create_package_in(
        &self,
        workspace: &Custody<Workspace>,
        id: &DocId,
        package: &[u8],
    ) -> Result<Revision, PackageFailure> {
        let _turn = workspace.write_turn();
        {
            let ws = workspace.read()?;
            let codec =
                crate::rich::codec(ws.format_of(id).as_ref()).ok_or_else(|| not_a_package(id))?;
            // Il pacchetto è un `.docx`: un altro formato non si scrive da lì.
            if !crate::rich::writes_packages(codec) {
                return Err(DocumentPackageError::Locked {
                    reason: crate::document_package::ReadOnlyReason::Import,
                }
                .into());
            }
            if fub_kernel::error::optional(ws.read_source_bytes(id))
                .map_err(PluginError::from)?
                .is_some()
            {
                return Err(DocumentPackageError::Exists.into());
            }
        }
        if !crate::rich::reads_package(package) {
            return Err(DocumentPackageError::UnreadablePackage.into());
        }
        Ok(Self::write_bytes_in(workspace, id, package, None)?)
    }
}

/// Un nome che non è un documento di videoscrittura non ha pacchetto.
pub(super) fn not_a_package(id: &DocId) -> PluginError {
    PluginError::BadArgs(Text::message(
        "host.rich.package.format",
        vec![Arg::text("doc", id.as_str())],
    ))
}
