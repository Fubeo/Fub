//! L'elenco del cestino: che cosa c'è, e che cosa svuotarlo distruggerebbe.

use super::*;

impl Vault {
    /// C'è una cartella del cestino? Soltanto un «non c'è» del supporto vale
    /// «no»: una `stat` che fallisce non dice che il cestino è vuoto, e chi
    /// lo prendesse per vuoto — l'elenco, e la raccolta che ci conta per
    /// sapere quali note sono ancora recuperabili — perderebbe le note
    /// cestinate e i loro dati.
    pub(super) fn has_trash(&self, dir: &Utf8Path) -> Result<bool> {
        crate::error::optional(self.storage.stat(dir))
            .map(|stat| stat.is_some())
            .map_err(|source| KernelError::Io {
                path: dir.to_owned(),
                source,
            })
    }

    /// Il contenuto del cestino, dal più recente al più vecchio.
    ///
    /// Elenca **tutti** i file utente, anche quelli che nessun provider saprebbe
    /// riaprire e anche quelli dentro sottocartelle (Obsidian cestina cartelle
    /// intere): nascondere righe da una lista che l'utente sta per svuotare
    /// sarebbe il modo peggiore di essere discreti. Un ripristino impossibile
    /// lo dice quando glielo si chiede.
    /// I compagni di lock dello storage non sono voci utente e restano sul
    /// filesystem per conservare l'identità del protocollo.
    pub fn list_trash(&self) -> Result<Vec<TrashEntry>> {
        self.trash_list(false)
    }

    /// Le voci che [`empty_trash`](Self::empty_trash) distruggerebbe adesso:
    /// solo quelle con un sidecar valido, nello stesso ordine.
    pub fn list_emptiable_trash(&self) -> Result<Vec<TrashEntry>> {
        self.trash_list(true)
    }

    fn trash_list(&self, only_settled: bool) -> Result<Vec<TrashEntry>> {
        let dir = self.root.join(TRASH_DIR);
        if !self.has_trash(&dir)? {
            return Ok(Vec::new());
        }
        let mut out = Vec::new();
        self.walk_trash(&dir, only_settled, &mut out)?;
        // A parità di istante decide il nome, così l'ordine è totale e i test
        // non dipendono dall'ordine di lettura della directory.
        out.sort_by(|a, b| {
            b.deleted_at
                .cmp(&a.deleted_at)
                .then_with(|| a.id.as_str().cmp(b.id.as_str()))
        });
        Ok(out)
    }

    /// Ciò che sta in una cartella del cestino. Una sottocartella che un altro
    /// processo toglie fra l'elenco di sopra e questo è vuota: le altre voci
    /// restano da mostrare, e da svuotare.
    pub(super) fn trash_dir_entries(
        &self,
        dir: &Utf8Path,
    ) -> Result<Vec<crate::storage::DirEntry>> {
        crate::error::optional(self.storage.list(dir))
            .map(Option::unwrap_or_default)
            .map_err(|source| KernelError::Io {
                path: dir.to_owned(),
                source,
            })
    }

    /// I file del cestino, con i loro metadati: la camminata che l'elenco e
    /// la raccolta condividono.
    pub(super) fn trash_files(&self, dir: &Utf8Path, out: &mut Vec<(DocId, Stat)>) -> Result<()> {
        for entry in self.trash_dir_entries(dir)? {
            if entry.stat.is_dir() {
                self.trash_files(&entry.path, out)?;
                continue;
            }
            if entry
                .path
                .file_name()
                .is_some_and(crate::storage::is_write_lock)
            {
                continue;
            }
            out.push((self.doc_id_for_path(&entry.path)?, entry.stat));
        }
        Ok(())
    }

    fn walk_trash(
        &self,
        dir: &Utf8Path,
        only_settled: bool,
        out: &mut Vec<TrashEntry>,
    ) -> Result<()> {
        let mut files = Vec::new();
        self.trash_files(dir, &mut files)?;
        for (id, stat) in files {
            let sidecar = self.read_trash_sidecar(&id, &stat)?;
            if only_settled && sidecar.is_none() {
                continue;
            }
            out.push(TrashEntry {
                // Il sidecar sa da quale cartella veniva; senza (voce di
                // Obsidian, o di un'altra epoca) si degrada al nome
                // de-timbrato nella radice.
                original: sidecar
                    .as_ref()
                    .map(|s| DocId::new(s.original.clone()))
                    .unwrap_or_else(|| origin_by_name(&id)),
                // La data la dichiara **chi ha cestinato**, e sta nel sidecar:
                // il `rename` con cui una nota entra nel cestino non tocca il
                // suo mtime, quindi il disco di quell'istante non sa niente.
                // Senza sidecar — una voce di Obsidian, o di prima che il campo
                // esistesse — resta l'mtime, che è l'ultima scrittura della
                // nota: non è la cancellazione, ma è tutto ciò che si sa, e una
                // riga senza data sarebbe peggio di una riga con una data
                // vecchia. Se nemmeno l'mtime il supporto lo sa dire, meglio
                // "epoca zero" che rifiutare di mostrare la riga: la data è un
                // dettaglio, la nota no. Il contratto porta i secondi e le due
                // sorgenti i millisecondi (§14.2): la divisione sta qui, dove le
                // unità si incontrano.
                deleted_at: sidecar
                    .as_ref()
                    .and_then(|s| s.deleted_at)
                    .unwrap_or(stat.mtime)
                    / 1000,
                size: stat.size,
                id,
            });
        }
        Ok(())
    }
}
