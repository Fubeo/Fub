//! **Il ritorno di una voce dal cestino**, e la ripresa di un ritorno che il
//! programma non ha finito.
//!
//! Il file esce dal cestino con una mossa sola; lo stato per-documento e
//! l'organizzazione lo seguono subito dopo. Chi muore in mezzo lascia una nota
//! viva e i suoi dati sotto una voce che non c'è più: il sidecar, che se ne va
//! per ultimo, dice dove andavano.

use super::*;

/// Un ripristino cominciato: chi esce dal cestino, e verso dove.
///
/// Porta anche la voce perché il nome del sidecar può essere accorciato, e da
/// lì non si risale all'id sotto cui lo stato è parcheggiato.
#[derive(Serialize, Deserialize, Clone)]
pub(super) struct Restoring {
    entry: String,
    to: String,
}

/// Un ripristino di cui il file è arrivato e il resto forse no.
pub(crate) struct InterruptedRestore {
    pub(crate) trash: DocId,
    pub(crate) original: DocId,
    pub(crate) target: DocId,
    pub(crate) parked: Option<ParkedOrganization>,
    /// L'ha cominciato questa apertura, e può essere ancora al lavoro: ciò che
    /// sta nel cestino si risparmia e basta.
    pub(crate) ours: bool,
    sidecar: Utf8PathBuf,
}

impl Vault {
    /// Scrive nel sidecar che la voce sta uscendo verso `target`, e ne torna i
    /// byte. `None` se non ci riesce: il ripristino va avanti com'era.
    fn announce_restore(
        &self,
        trashed: &DocId,
        target: &DocId,
        sidecar: &TrashSidecar,
    ) -> Option<Vec<u8>> {
        let told = TrashSidecar {
            v: sidecar.v,
            original: sidecar.original.clone(),
            file: sidecar.file,
            deleted_at: sidecar.deleted_at,
            parked: sidecar.parked.clone(),
            restoring: Some(Restoring {
                entry: trashed.to_string(),
                to: target.to_string(),
            }),
        };
        let json = serde_json::to_vec(&told).expect("a sidecar is always serializable");
        self.restoring.acquire().insert(trashed.clone());
        let path = self.trash_sidecar_path(trashed);
        match self.storage.write(&path, &json) {
            Ok(_) => Some(json),
            Err(error) => {
                tracing::warn!(target: "fub.kernel", "cestino: {path} non si scrive: {error}");
                None
            }
        }
    }

    /// Il ripristino non c'è stato: il sidecar torna com'era.
    fn put_sidecar_back(&self, trashed: &DocId, before: Option<Vec<u8>>) {
        let Some(before) = before else { return };
        let path = self.trash_sidecar_path(trashed);
        if let Err(error) = self.storage.write(&path, &before) {
            tracing::warn!(target: "fub.kernel", "cestino: {path} non si scrive: {error}");
        }
    }

    /// I ripristini cominciati e non finiti: la voce non è più nel cestino e la
    /// nota è al suo posto.
    ///
    /// Si leggono soltanto i sidecar **senza la loro voce**: di solito nessuno.
    /// Uno che non si legge o non si capisce non dice dove andare, e si salta.
    pub(crate) fn interrupted_restores(&self) -> Result<Vec<InterruptedRestore>> {
        let dir = self.trash_metadata_dir();
        let listed = crate::error::optional(self.storage.list(&dir))
            .map_err(|source| KernelError::Io { path: dir, source })?;
        let Some(listed) = listed.filter(|listed| !listed.is_empty()) else {
            return Ok(Vec::new());
        };
        let trash = self.root.join(TRASH_DIR);
        let mut files = Vec::new();
        if self.has_trash(&trash)? {
            self.trash_files(&trash, &mut files)?;
        }
        let held: std::collections::BTreeSet<Utf8PathBuf> = files
            .iter()
            .map(|(id, _)| self.trash_sidecar_path(id))
            .collect();
        let mut out = Vec::new();
        for file in listed {
            if !file.stat.is_file() || held.contains(&file.path) {
                continue;
            }
            let Some(sidecar) = self
                .storage
                .read(&file.path)
                .ok()
                .and_then(|raw| serde_json::from_slice::<TrashSidecar>(&raw).ok())
                .filter(|sidecar| sidecar.v == SCHEMA_VERSION)
            else {
                continue;
            };
            let Some(Restoring { entry, to }) = sidecar.restoring else {
                continue;
            };
            let target = DocId::new(to);
            let there = self.path_for(&target).is_ok_and(|path| {
                !matches!(crate::error::optional(self.storage.stat(&path)), Ok(None))
            });
            if there {
                let trash = DocId::new(entry);
                out.push(InterruptedRestore {
                    ours: self.restoring.acquire().contains(&trash),
                    trash,
                    original: DocId::new(sidecar.original),
                    target,
                    parked: sidecar.parked,
                    sidecar: file.path,
                });
            }
        }
        Ok(out)
    }

    /// Il ripristino è finito: il suo sidecar se ne va.
    pub(crate) fn settle_restore(&self, restore: &InterruptedRestore) {
        let _ = self.storage.remove(&restore.sidecar);
    }
}

/// Ripristino preparato senza I/O. La voce, la destinazione e la revisione
/// letta dal parser sono owned, quindi la mossa può avvenire senza custodire il
/// workspace.
#[must_use = "il ripristino preparato deve essere invocato"]
pub struct PreparedVaultRestore {
    pub(super) vault: Vault,
    pub(super) entry: TrashEntry,
    pub(super) target: DocId,
    pub(super) revision: Revision,
}

/// File già uscito dal cestino, con tutto ciò che serve per committarlo,
/// annullarlo una volta sola oppure finalizzarlo.
#[must_use = "un ripristino completato deve essere finalizzato o annullato"]
pub struct CompletedVaultRestore {
    vault: Vault,
    entry: TrashEntry,
    target: DocId,
    revision: Revision,
    stat: Stat,
    identity: Option<FileIdentity>,
    /// Il sidecar com'è adesso, con l'intenzione di ripristinare.
    sidecar: Option<Vec<u8>>,
    /// Il sidecar di prima, se l'intenzione si è scritta: chi annulla lo rimette.
    sidecar_before: Option<Vec<u8>>,
    /// Cosa la voce aveva messo al sicuro dell'organizzazione, **se** chi l'ha
    /// cestinata metteva al sicuro lo stato (`None`: una voce di prima, o di
    /// un'altra applicazione, o con un sidecar che non si comprende).
    parked: Option<ParkedOrganization>,
}

impl PreparedVaultRestore {
    /// Riconvalida la fotografia esatta del cestino e i byte letti dal parser,
    /// poi esegue l'unica mossa autorevole senza rimuovere il sidecar.
    pub fn invoke(self) -> Result<CompletedVaultRestore> {
        let PreparedVaultRestore {
            vault,
            entry,
            target,
            revision,
        } = self;
        let current = vault
            .list_trash()?
            .into_iter()
            .find(|candidate| candidate.id == entry.id)
            .ok_or_else(|| KernelError::NotFound(entry.id.to_string()))?;
        if current != entry {
            return Err(KernelError::Stale(entry.id.to_string()));
        }

        let source = vault.path_for(&entry.id)?;
        let stat_before = vault
            .storage
            .stat(&source)
            .map_err(|source_error| KernelError::Io {
                path: source.clone(),
                source: source_error,
            })?;
        if !stat_before.is_file() {
            return Err(KernelError::Stale(entry.id.to_string()));
        }
        let identity_before = vault
            .storage
            .file_identity(&source)
            .map_err(|source_error| KernelError::Io {
                path: source.clone(),
                source: source_error,
            })?;
        let fingerprint =
            fingerprint_of(vault.storage.as_ref(), &source).map_err(|source_error| {
                KernelError::Io {
                    path: source.clone(),
                    source: source_error,
                }
            })?;
        let stat_after = vault
            .storage
            .stat(&source)
            .map_err(|source_error| KernelError::Io {
                path: source.clone(),
                source: source_error,
            })?;
        let identity_after = vault
            .storage
            .file_identity(&source)
            .map_err(|source_error| KernelError::Io {
                path: source.clone(),
                source: source_error,
            })?;
        if stat_before != stat_after || identity_before != identity_after || fingerprint != revision
        {
            return Err(KernelError::Stale(entry.id.to_string()));
        }
        let sidecar = vault.read_raw_trash_sidecar(&entry.id)?;
        // Con le stesse verifiche di `list_trash`: un sidecar di un altro file o
        // di una versione che non si conosce vale come un sidecar che non c'è.
        let known = vault.read_trash_sidecar(&entry.id, &stat_after)?;
        // Prima della mossa: se il programma muore appena dopo, è l'unica cosa
        // che dice dove riportare lo stato parcheggiato. Se non si scrive la
        // nota torna lo stesso.
        let announced = known
            .as_ref()
            .and_then(|sidecar| vault.announce_restore(&entry.id, &target, sidecar));
        let parked = known.and_then(|sidecar| sidecar.parked);
        let (sidecar, sidecar_before) = match announced {
            Some(now) => (Some(now), sidecar),
            None => (sidecar, None),
        };
        if let Err(error) = vault.rename_no_replace(&entry.id, &target) {
            vault.put_sidecar_back(&entry.id, sidecar_before);
            return Err(error);
        }
        Ok(CompletedVaultRestore {
            vault,
            entry,
            target,
            revision,
            stat: stat_after,
            identity: identity_after,
            sidecar,
            sidecar_before,
            parked,
        })
    }
}

impl CompletedVaultRestore {
    pub fn entry(&self) -> &TrashEntry {
        &self.entry
    }

    pub fn target(&self) -> &DocId {
        &self.target
    }

    pub fn revision(&self) -> &Revision {
        &self.revision
    }

    pub fn stat(&self) -> Stat {
        self.stat
    }

    pub fn identity(&self) -> Option<FileIdentity> {
        self.identity
    }

    /// L'organizzazione che la nota si era portata via cestinata, se la voce era
    /// di chi metteva al sicuro lo stato: `None` vuol dire una voce di prima,
    /// il cui stato sta ancora sotto il path d'origine.
    pub fn parked_organization(&self) -> Option<&ParkedOrganization> {
        self.parked.as_ref()
    }

    /// Rimette nel cestino soltanto il file ancora identico a quello mosso e
    /// soltanto se anche il sidecar è rimasto byte per byte invariato.
    pub fn rollback(self) -> Result<()> {
        let source = self.vault.path_for(&self.target)?;
        let current_stat =
            self.vault
                .storage
                .stat(&source)
                .map_err(|source_error| KernelError::Io {
                    path: source.clone(),
                    source: source_error,
                })?;
        let current_identity =
            self.vault
                .storage
                .file_identity(&source)
                .map_err(|source_error| KernelError::Io {
                    path: source.clone(),
                    source: source_error,
                })?;
        let current_revision =
            fingerprint_of(self.vault.storage.as_ref(), &source).map_err(|source_error| {
                KernelError::Io {
                    path: source.clone(),
                    source: source_error,
                }
            })?;
        if self.vault.exists(&self.entry.id)
            || current_stat != self.stat
            || current_identity != self.identity
            || current_revision != self.revision
            || self.vault.read_raw_trash_sidecar(&self.entry.id)? != self.sidecar
        {
            return Err(KernelError::Stale(self.target.to_string()));
        }
        self.vault.rename_no_replace(&self.target, &self.entry.id)?;
        self.vault
            .put_sidecar_back(&self.entry.id, self.sidecar_before);
        Ok(())
    }

    /// Il file è ormai committato: il sidecar derivato può essere rimosso senza
    /// cambiare l'esito autorevole del ripristino.
    pub fn finalize(self) {
        let _ = self
            .vault
            .storage
            .remove(&self.vault.trash_sidecar_path(&self.entry.id));
    }
}
