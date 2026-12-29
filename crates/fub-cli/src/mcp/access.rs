//! Le radici dell'automazione: che cosa un agente legge e che cosa scrive.
//!
//! Gli stessi flag delle app Craft, `--automation-read-root` e
//! `--automation-write-root`, ripetibili. Una radice è una cartella del disco;
//! qui diventa la parte del vault che copre, come cartelle relative alla sua
//! radice, una volta sola all'avvio.
//!
//! - **Senza radici di scrittura non si scrive.** Ogni strumento che scrive
//!   è rifiutato: l'MCP è in sola lettura.
//! - **Senza radici di lettura si legge tutto il vault.** Con almeno una, si
//!   legge soltanto sotto di loro e sotto le radici di scrittura: per scrivere
//!   una nota bisogna averne letto la revisione.
//! - **Una radice fuori dal vault non copre niente**, e una che contiene il
//!   vault lo copre intero. Una radice che non esiste ferma l'avvio: meglio
//!   un errore subito che un agente che non può fare ciò che si credeva.
//! - **Un collegamento simbolico vale il posto a cui porta.** Il percorso deve
//!   stare sotto le radici com'è scritto e anche dove arriva davvero.

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::{CommandEffect, DocId};

use crate::commands::Failure;

/// I comandi che guardano o scrivono cartelle fuori dal vault, scelte da chi
/// chiama. Anche la loro prova risponde secondo ciò che c'è sul disco (la
/// cartella esiste, il percorso è libero, quante voci ha uno snapshot): si
/// giudicano prima di partire, in prova e con `apply`.
const REACHES_OUTSIDE: [&str; 4] = [
    "mount.add",
    "vault.export",
    "vault.snapshot.apply",
    "vault.snapshot.create",
];

/// Quale parte del vault: tutto, o le cartelle elencate (vuoto = niente).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Scope {
    All,
    Folders(Vec<String>),
}

impl Scope {
    /// `doc` sta dentro una delle cartelle. Il nome di una cartella non è un
    /// documento che ci sta dentro: `Agente` è una nota `Agente.md` accanto.
    pub fn contains(&self, doc: &str) -> bool {
        match self {
            Scope::All => true,
            Scope::Folders(folders) => folders.iter().any(|folder| {
                doc.strip_prefix(folder.as_str())
                    .is_some_and(|rest| rest.starts_with('/'))
            }),
        }
    }

    pub fn is_all(&self) -> bool {
        matches!(self, Scope::All)
    }

    pub fn is_empty(&self) -> bool {
        matches!(self, Scope::Folders(folders) if folders.is_empty())
    }

    fn union(self, other: Scope) -> Scope {
        match (self, other) {
            (Scope::All, _) | (_, Scope::All) => Scope::All,
            (Scope::Folders(mut a), Scope::Folders(b)) => {
                for folder in b {
                    if !a.contains(&folder) {
                        a.push(folder);
                    }
                }
                Scope::Folders(a)
            }
        }
    }
}

/// Ciò che le radici concedono in questo vault.
#[derive(Clone, Debug)]
pub struct Access {
    pub read: Scope,
    pub write: Scope,
    /// La radice vera del vault, senza collegamenti.
    vault: Utf8PathBuf,
}

impl Access {
    pub fn new(
        read_roots: &[String],
        write_roots: &[String],
        vault: &Utf8Path,
    ) -> Result<Access, Failure> {
        let vault = canonical(vault.as_str(), "vault")?;
        let write = scope_of(write_roots, &vault, "--automation-write-root")?;
        let read = if read_roots.is_empty() {
            Scope::All
        } else {
            scope_of(read_roots, &vault, "--automation-read-root")?.union(write.clone())
        };
        Ok(Access { read, write, vault })
    }

    /// Si legge `doc`? Gli elenchi dell'indice bastano a [`Scope::contains`]:
    /// un collegamento non si indicizza.
    pub fn reads(&self, doc: &str) -> bool {
        self.covers(&self.read, doc)
    }

    /// `doc` sta sotto le radici com'è scritto e nel posto vero. Chi ha tutto
    /// il vault non tocca il disco.
    fn covers(&self, scope: &Scope, doc: &str) -> bool {
        scope.is_all()
            || (scope.contains(doc)
                && self
                    .real_place(doc)
                    .is_some_and(|place| scope.contains(&place)))
    }

    /// Dove `doc` arriva dopo i collegamenti, relativo al vault; di ciò che non
    /// c'è ancora, dove nascerebbe. `None` fuori dal vault, o oltre un
    /// collegamento che non porta a niente.
    fn real_place(&self, doc: &str) -> Option<String> {
        let mut path = self.vault.join(doc);
        let mut missing = Vec::new();
        loop {
            if let Ok(real) = path.canonicalize_utf8() {
                let inside = real.strip_prefix(&self.vault).ok()?;
                let parts = inside.components().map(|part| part.as_str());
                let parts = parts.chain(missing.iter().rev().map(String::as_str));
                return Some(parts.collect::<Vec<_>>().join("/"));
            }
            if path.symlink_metadata().is_ok() {
                return None;
            }
            missing.push(path.file_name()?.to_string());
            path.pop();
        }
    }

    pub fn check_read(&self, doc: &str) -> Result<(), Failure> {
        if self.reads(doc) {
            return Ok(());
        }
        Err(Access::outside_reading(doc))
    }

    /// Come [`Access::check_read`], per un documento che un comando completa con
    /// un'estensione: con un collegamento si giudica ogni file che `doc` può
    /// diventare.
    pub fn check_read_completed(&self, doc: &str) -> Result<(), Failure> {
        self.check_read(doc)?;
        let (folder, name) = doc.rsplit_once('/').unwrap_or(("", doc));
        if self.read.is_all() {
            return Ok(());
        }
        let Ok(siblings) = self.vault.join(folder).read_dir_utf8() else {
            return Ok(());
        };
        let outside = siblings.flatten().any(|entry| {
            let completed = entry.file_name().strip_prefix(name);
            completed.is_some_and(|rest| rest.starts_with('.'))
                && !self.reads(&format!("{folder}/{}", entry.file_name()))
        });
        if outside {
            return Err(Access::outside_reading(doc));
        }
        Ok(())
    }

    /// Il rifiuto di una lettura: lo stesso che il documento ci sia o no.
    pub fn outside_reading(doc: &str) -> Failure {
        Failure::new(
            4,
            "denied",
            format!("`{doc}` è fuori dalle radici di lettura (--automation-read-root)"),
        )
    }

    /// Si scrive da qualche parte? Senza radici di scrittura che coprono il
    /// vault, l'MCP è in sola lettura.
    pub fn check_writer(&self) -> Result<(), Failure> {
        if self.write.is_empty() {
            return Err(Failure::new(
                4,
                "denied",
                "sola lettura: nessuna --automation-write-root copre il vault",
            ));
        }
        Ok(())
    }

    pub fn check_write(&self, doc: &str) -> Result<(), Failure> {
        self.check_writer()?;
        if self.covers(&self.write, doc) {
            return Ok(());
        }
        Err(Failure::new(
            4,
            "denied",
            format!("`{doc}` è fuori dalle radici di scrittura (--automation-write-root)"),
        ))
    }

    /// Come [`Access::check_write`], per un documento che un comando propone di
    /// far nascere. Il nome libero trovato dal comando (`oggi 1.md`) dice quali
    /// sono già presi: dove non si legge, il rifiuto non lo ripete.
    pub fn check_new(&self, doc: &str) -> Result<(), Failure> {
        self.check_write(doc).map_err(|refusal| {
            if self.write.is_empty() || self.reads(doc) {
                return refusal;
            }
            Failure::new(
                4,
                "denied",
                "la nota nascerebbe fuori dalle radici di scrittura (--automation-write-root)",
            )
        })
    }

    /// Un comando di [`REACHES_OUTSIDE`] lavora sul disco fuori dal vault, dove
    /// nessuna radice lo giudica: si chiama, anche in prova, soltanto se si
    /// scrive dappertutto. Gli altri passano.
    pub fn check_outside(&self, what: &str) -> Result<(), Failure> {
        if !REACHES_OUTSIDE.contains(&what) {
            return Ok(());
        }
        self.check_writer()?;
        if self.write.is_all() {
            return Ok(());
        }
        Err(Failure::new(
            4,
            "denied",
            format!("`{what}` lavora su cartelle fuori dal vault: si chiama, anche in prova, soltanto con tutto il vault fra le radici di scrittura"),
        ))
    }

    /// I documenti che il piano di un comando toccherebbe, tutti sotto le radici
    /// di scrittura. Un piano senza documenti raggiunge il vault: lo si esegue
    /// soltanto se si scrive dappertutto.
    pub fn check_plan(&self, effect: &CommandEffect, what: &str) -> Result<Vec<DocId>, Failure> {
        let docs = match effect {
            CommandEffect::Plan(plan) => plan.docs.clone(),
            _ => Vec::new(),
        };
        if docs.is_empty() && !self.write.is_all() {
            return Err(Failure::new(
                4,
                "denied",
                format!("`{what}` non dice quali note tocca: si esegue soltanto con tutto il vault fra le radici di scrittura"),
            ));
        }
        for doc in &docs {
            self.check_new(doc.as_str())?;
        }
        Ok(docs)
    }
}

fn canonical(raw: &str, what: &str) -> Result<Utf8PathBuf, Failure> {
    if raw.trim().is_empty() {
        return Err(Failure::bad_args(format!("{what}: path vuoto")));
    }
    let path = std::fs::canonicalize(raw)
        .map_err(|error| Failure::bad_args(format!("{what} `{raw}`: {error}")))?;
    if !path.is_dir() {
        return Err(Failure::bad_args(format!(
            "{what} `{raw}`: non è una cartella"
        )));
    }
    Utf8PathBuf::from_path_buf(path)
        .map_err(|_| Failure::bad_args(format!("{what} `{raw}`: non è UTF-8")))
}

fn scope_of(roots: &[String], vault: &Utf8Path, flag: &str) -> Result<Scope, Failure> {
    let mut scope = Scope::Folders(Vec::new());
    for raw in roots {
        let root = canonical(raw, flag)?;
        if vault.starts_with(&root) {
            return Ok(Scope::All);
        }
        if let Ok(rest) = root.strip_prefix(vault) {
            let folder = rest
                .components()
                .map(|part| part.as_str())
                .collect::<Vec<_>>()
                .join("/");
            scope = scope.union(Scope::Folders(vec![folder]));
        }
    }
    Ok(scope)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree() -> (tempfile::TempDir, Utf8PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let vault = Utf8PathBuf::from_path_buf(tmp.path().join("vault")).unwrap();
        std::fs::create_dir_all(vault.join("Agente/Bozze")).unwrap();
        std::fs::create_dir_all(vault.join("Note")).unwrap();
        std::fs::create_dir_all(tmp.path().join("altrove")).unwrap();
        (tmp, vault)
    }

    #[test]
    fn senza_radici_si_legge_tutto_e_non_si_scrive_niente() {
        let (_tmp, vault) = tree();
        let access = Access::new(&[], &[], &vault).unwrap();
        assert!(access.read.is_all());
        assert!(access.check_read("Note/a.md").is_ok());
        assert_eq!(
            access.check_write("Agente/a.md").unwrap_err().kind,
            "denied"
        );
    }

    #[test]
    fn una_cartella_del_vault_copre_se_stessa_e_niente_accanto() {
        let (_tmp, vault) = tree();
        let access = Access::new(
            &[vault.join("Note").to_string()],
            &[vault.join("Agente").to_string()],
            &vault,
        )
        .unwrap();
        assert!(access.check_write("Agente/Bozze/a.md").is_ok());
        assert!(access.check_write("Agente.md").is_err());
        assert!(access.check_write("Agente").is_err());
        assert!(access.check_read("Note").is_err());
        assert!(access.check_write("Agenteria/a.md").is_err());
        assert!(access.check_write("Note/a.md").is_err());
        // Si legge sotto le radici di lettura e sotto quelle di scrittura.
        assert!(access.check_read("Note/a.md").is_ok());
        assert!(access.check_read("Agente/a.md").is_ok());
        assert!(access.check_read("Diario/a.md").is_err());
    }

    #[test]
    fn una_radice_che_contiene_il_vault_lo_copre_e_una_fuori_niente() {
        let (tmp, vault) = tree();
        let parent = tmp.path().to_str().unwrap().to_string();
        let outside = tmp.path().join("altrove").to_str().unwrap().to_string();
        let all = Access::new(&[], &[parent], &vault).unwrap();
        assert!(all.write.is_all());
        let outside = [outside];
        let none = Access::new(&outside, &outside, &vault).unwrap();
        assert!(none.write.is_empty());
        assert!(none.check_read("Note/a.md").is_err());
    }

    #[test]
    fn una_radice_che_non_esiste_ferma_l_avvio() {
        let (tmp, vault) = tree();
        let missing = tmp.path().join("manca").to_str().unwrap().to_string();
        assert_eq!(
            Access::new(&[], &[missing], &vault).unwrap_err().kind,
            "bad_args"
        );
    }
}
