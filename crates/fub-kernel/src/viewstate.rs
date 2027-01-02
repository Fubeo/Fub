//! Lo **stato di vista** (§11.2): dove un esemplare di view ricorda lo scroll,
//! le sezioni collassate, il filtro corrente, la scheda attiva.
//!
//! # Perché non è né una impostazione né un blob
//!
//! È il terzo dei tre stati che la seduta 11 teneva insieme, e si distingue
//! dagli altri due per **dove non deve andare**:
//!
//! - non è una **impostazione** ([`crate::settings`]): un'impostazione ha un
//!   valore per chiave e la decide l'utente; questo ha un valore per *esemplare*
//!   e non lo decide nessuno — si deposita mentre si guarda. Metterlo là avrebbe
//!   voluto dire un pannello di impostazioni con dentro lo scroll di ieri;
//! - non è un **blob** (`data_*`): quelli vivono dentro il vault, quindi
//!   viaggiano con lui. Lo scroll di ieri sul portatile non è un fatto sul
//!   vault, e sincronizzarlo vorrebbe dire far litigare due macchine su dove si
//!   era rimasti.
//!
//! Vive quindi nella cartella di configurazione della **macchina**, accanto alle
//! impostazioni di macchina e al registro dei vault
//! ([decisione 0036](../../../docs/decisions/0192-impostazioni-locale-e-temi.md)),
//! con la stessa disciplina: versione di schema, scrittura atomica, e un file
//! che non si è potuto leggere **non si riscrive**.
//!
//! # Un file solo, e il vault è la prima chiave
//!
//! Non un file per vault: i vault che una macchina conosce sono venti più i
//! preferiti (il tetto del registro), e un file per ognuno vorrebbe dire una
//! cartella di file dal nome illeggibile — perché il nome dovrebbe essere
//! l'impronta di un path — che nessuno saprebbe più mettere in relazione con
//! niente. Con il root come prima chiave il file si apre e si legge.
//!
//! Ne segue chi lo pota: **dimenticare un vault dimentica come lo si stava
//! guardando** ([`ViewStates::forget_vault`], chiamata da chi tiene il
//! registro). Senza quella riga il file sarebbe l'unico posto del progetto che
//! cresce e non cala mai.
//!
//! # La chiave è di chi scrive, e non è un parametro
//!
//! Tre livelli sotto il vault: **chi** (l'id del plugin), **quale esemplare**
//! ([`ViewInstance::instance`](fub_abi::traits::ViewInstance), che dalla
//! decisione 0007 è già «quale delle tre istanze di questa view sono io») e la
//! chiave che il provider sceglie. I primi due li timbra l'host, come l'id di un
//! job nella 0035: se fossero parametri, un provider potrebbe leggere lo scroll
//! di un altro, e due pannelli aperti sullo stesso vault si sovrascriverebbero a
//! vicenda credendo di ricordare.

use std::collections::BTreeMap;
use std::sync::{Arc, RwLock};

use camino::{Utf8Path, Utf8PathBuf};
use serde::{Deserialize, Serialize};

use crate::storage::{do_not_overwrite, update_atomic};
use fub_abi::schema::SchemaVersion;

/// La versione di schema del file (§15.3).
pub const SCHEMA_VERSION: SchemaVersion = SchemaVersion::new(1);

/// Il proprietario sotto cui va lo stato di vista della shell. Un id come quello
/// di un plugin, e col prefisso del progetto: divide il recinto della shell da
/// quello di chiunque altro, senza fare di lei un caso speciale nel formato.
pub const SHELL_OWNER: &str = "fub.shell";

/// chiave → valore, per un esemplare.
type Keys = BTreeMap<String, serde_json::Value>;
/// esemplare → le sue chiavi.
type Instances = BTreeMap<String, Keys>;
/// proprietario → i suoi esemplari.
type Owners = BTreeMap<String, Instances>;

#[derive(Default, Serialize, Deserialize)]
struct ViewStateFile {
    version: SchemaVersion,
    /// root del vault → ciò che su questa macchina si ricorda di lui.
    #[serde(default)]
    vaults: BTreeMap<String, Owners>,
}

/// Lo stato di vista di **questa macchina**, per tutti i vault che conosce.
///
/// Condiviso (`Arc`) come il livello macchina delle impostazioni e per la stessa
/// ragione: i vault aperti insieme sono N e la macchina è una. `path: None` è lo
/// store in memoria — quello di un test e di un e2e headless, che non deve
/// scrivere nella cartella di configurazione di chi esegue la suite.
pub struct ViewStates {
    path: Option<Utf8PathBuf>,
    vaults: RwLock<BTreeMap<String, Owners>>,
}

impl ViewStates {
    /// Apre (o crea al primo salvataggio) il file della macchina. Un file
    /// illeggibile non impedisce di aprire un vault: torna l'avviso, e si
    /// riparte da vuoto — perdere lo scroll non vale un'app che non parte.
    pub fn open(path: &Utf8Path) -> (Arc<Self>, Option<String>) {
        let (vaults, warning) = match load(path) {
            Ok(vaults) => (vaults, None),
            Err(and) => (BTreeMap::new(), Some(and)),
        };
        (
            Arc::new(ViewStates {
                path: Some(path.to_owned()),
                vaults: RwLock::new(vaults),
            }),
            warning,
        )
    }

    /// Uno store che non tocca il disco.
    pub fn in_memory() -> Arc<Self> {
        Arc::new(ViewStates {
            path: None,
            vaults: RwLock::new(BTreeMap::new()),
        })
    }

    /// Riprende dal disco ciò che un altro Fub ha salvato dopo la nostra
    /// apertura del file. Si chiama aprendo un vault: mentre è aperto è di un
    /// solo processo, ma prima può averlo tenuto un altro. Un file illeggibile
    /// lascia in memoria ciò che c'era.
    pub fn refresh(&self) -> Result<(), String> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        // Sotto il lock di scrittura: ogni nostra scrittura va prima su disco,
        // quindi qui il file le contiene già tutte.
        let mut vaults = self.vaults.write().expect("stato di vista");
        *vaults = load(path)?;
        Ok(())
    }

    /// Ciò che questo esemplare aveva salvato sotto questa chiave.
    pub fn get(
        &self,
        vault: &str,
        owner: &str,
        instance: &str,
        key: &str,
    ) -> Option<serde_json::Value> {
        self.vaults
            .read()
            .expect("stato di vista")
            .get(vault)?
            .get(owner)?
            .get(instance)?
            .get(key)
            .cloned()
    }

    /// Salva (`Some`) o dimentica (`None`). Scrive **su disco prima e in memoria
    /// dopo**, come lo store delle impostazioni: al contrario, una scrittura
    /// fallita lascerebbe in memoria un valore che il file non ha, e il
    /// chiamante che ha ricevuto l'errore non avrebbe modo di saperlo.
    pub fn set(
        &self,
        vault: &str,
        owner: &str,
        instance: &str,
        key: &str,
        value: Option<serde_json::Value>,
    ) -> Result<(), String> {
        self.mutate(|next| match value {
            Some(v) => {
                next.entry(vault.to_string())
                    .or_default()
                    .entry(owner.to_string())
                    .or_default()
                    .entry(instance.to_string())
                    .or_default()
                    .insert(key.to_string(), v);
            }
            // Dimenticare pota anche i contenitori rimasti vuoti: un esemplare
            // chiuso non deve lasciare dietro di sé una parentesi graffa vuota
            // per ogni volta che qualcuno lo ha aperto.
            None => {
                if let Some(keys) = next
                    .get_mut(vault)
                    .and_then(|or| or.get_mut(owner))
                    .and_then(|the| the.get_mut(instance))
                {
                    keys.remove(key);
                }
                prune(next, vault, owner, instance);
            }
        })
    }

    /// Un documento ha cambiato nome: ciò che la **shell** ricordava di lui lo
    /// segue.
    ///
    /// Le chiavi della shell che valgono per un documento sono
    /// `<che cosa>:<documento>`, con in più `:<parte>` se ne ricordano un pezzo
    /// (la vista di una Base). Quelle degli altri proprietari sono opache e non
    /// si toccano: un plugin sente `DocumentRenamed` e decide da sé.
    ///
    /// Se il nome nuovo ricordava già qualcosa, era di un file che non c'è più:
    /// lascia il posto. Chi non ricordava niente non costa una scrittura, perché
    /// una rinomina di cartella passa di qui una volta per file.
    pub fn follow_rename(&self, vault: &str, from: &str, to: &str) -> Result<(), String> {
        let remembered = |keys: &Keys| keys.keys().any(|key| part_about(key, from).is_some());
        if from == to
            || !self
                .vaults
                .read()
                .expect("stato di vista")
                .get(vault)
                .and_then(|owners| owners.get(SHELL_OWNER))
                .is_some_and(|instances| instances.values().any(remembered))
        {
            return Ok(());
        }
        self.mutate(|next| {
            let Some(instances) = next
                .get_mut(vault)
                .and_then(|owners| owners.get_mut(SHELL_OWNER))
            else {
                return;
            };
            for keys in instances.values_mut().filter(|keys| remembered(keys)) {
                let (moved, mut kept): (Keys, Keys) = std::mem::take(keys)
                    .into_iter()
                    .partition(|(key, _)| part_about(key, from).is_some());
                kept.retain(|key, _| part_about(key, to).is_none());
                for (key, value) in moved {
                    let (what, part) = part_about(&key, from).expect("appena scelta");
                    kept.insert(format!("{what}:{to}{part}"), value);
                }
                *keys = kept;
            }
        })
    }

    /// Dimentica tutto di un vault: lo chiama chi lo toglie dal registro.
    ///
    /// È la potatura di cui questo file ha bisogno per non crescere e basta, ed
    /// è anche la cosa giusta da fare: chi dimentica un vault non si aspetta che
    /// riaprendolo fra un anno le cartelle siano ancora aperte com'erano.
    ///
    /// # Perché prende **tutte** le forme e non una
    ///
    /// Perché una radice sola è nominabile in più modi — quello che l'utente ha
    /// scritto e la sua forma canonica — e la chiave qui è la stringa, quindi
    /// dimenticare *un* vault vuol dire togliere *N* chiavi. Chiamare N volte
    /// una funzione che ne toglie una era N scritture dello stesso file: se la
    /// seconda non riusciva — il disco pieno, un'altra finestra che ha appena
    /// riscritto il file — la prima era già andata, e restava un vault
    /// **mezzo** dimenticato, con lo scroll ancora lì sotto l'altro nome.
    ///
    /// Con la firma che prende l'insieme quel mezzo non esiste: è
    /// [`ViewStates::mutate`] una volta sola, cioè una sola scrittura atomica,
    /// che o toglie tutte le forme o non ne toglie nessuna. È la stessa riga di
    /// `Registry::forget`, che dallo stesso chiamante riceve lo stesso elenco —
    /// e chi le chiama entrambe non ha più modo di scrivere il ciclo che stava
    /// fra le due.
    ///
    /// # E perché non chiede prima se c'è
    ///
    /// C'era una scorciatoia — *se in memoria non c'è, non costa una scrittura*
    /// — e chiedeva alla copia sbagliata. La copia in memoria è vecchia per
    /// definizione ([`ViewStates::mutate`]: è **il disco** che si rilegge sotto
    /// lock, apposta), quindi lo scroll depositato da un'altra finestra di Fub
    /// dopo la nostra apertura sta nel file e non qui: la scorciatoia lo
    /// dichiarava assente, tornava `Ok`, e quel vault restava là dentro per
    /// sempre — dimenticato dal registro, dove l'utente lo vede, e ricordato in
    /// un file che non cala mai, che è precisamente ciò che questa funzione
    /// esiste per evitare. Costava una scrittura risparmiata su un gesto che si
    /// fa una volta ogni tanto.
    pub fn forget_vault(&self, forms: &[Utf8PathBuf]) -> Result<(), String> {
        self.mutate(|next| {
            for form in forms {
                next.remove(form.as_str());
            }
        })
    }

    /// Una mutazione dello stato di vista: si applica a ciò che **sul disco c'è
    /// adesso**, non alla copia in memoria di chi la chiede.
    ///
    /// È la forma che il §15.2 chiede a chi ricompone un file della macchina
    /// ([0066](../../../docs/decisions/0195-versioni-indipendenti.md)):
    /// due finestre di Fub aperte insieme depositano scroll di esemplari
    /// diversi, e ricomporre il file dalla propria copia vuol dire cancellare
    /// quelli dell'altra. Ciò che le due si scambiano non è mai la stessa
    /// chiave, quindi la fusione le tiene entrambe.
    ///
    /// La mutazione si scrive **una volta sola** e vale per i due casi: in
    /// memoria si applica alla mappa che c'è, su disco a quella riletta.
    fn mutate(&self, f: impl FnOnce(&mut BTreeMap<String, Owners>)) -> Result<(), String> {
        let mut vaults = self.vaults.write().expect("stato di vista");
        let Some(path) = &self.path else {
            f(&mut vaults);
            return Ok(());
        };
        *vaults = update_atomic(
            path,
            // La rilettura è il cancello: vedi `non_lo_sovrascrivo`.
            || {
                load(path).map_err(|and| {
                    do_not_overwrite(&and, "lo stato di vista che contiene andrebbe perso")
                })
            },
            |disk| {
                f(disk);
                encode(disk)
            },
        )?;
        Ok(())
    }
}

/// Se `key` parla di `doc`, che cosa ricorda e di quale parte (`:<parte>`, o
/// niente se vale per tutto il documento).
fn part_about<'a>(key: &'a str, doc: &str) -> Option<(&'a str, &'a str)> {
    let (what, rest) = key.split_once(':')?;
    let part = rest.strip_prefix(doc)?;
    (part.is_empty() || part.starts_with(':')).then_some((what, part))
}

fn encode(vaults: &BTreeMap<String, Owners>) -> Result<Vec<u8>, String> {
    let file = ViewStateFile {
        version: SCHEMA_VERSION,
        vaults: vaults.clone(),
    };
    serde_json::to_vec_pretty(&file).map_err(|and| and.to_string())
}

/// Toglie i contenitori rimasti vuoti dopo un `set(.., None)`.
fn prune(vaults: &mut BTreeMap<String, Owners>, vault: &str, owner: &str, instance: &str) {
    let Some(owners) = vaults.get_mut(vault) else {
        return;
    };
    if let Some(instances) = owners.get_mut(owner) {
        if instances.get(instance).is_some_and(|k| k.is_empty()) {
            instances.remove(instance);
        }
        if instances.is_empty() {
            owners.remove(owner);
        }
    }
    if owners.is_empty() {
        vaults.remove(vault);
    }
}

fn load(path: &Utf8Path) -> Result<BTreeMap<String, Owners>, String> {
    match std::fs::read_to_string(path) {
        Ok(json) => {
            let file: ViewStateFile = serde_json::from_str(&json)
                .map_err(|and| format!("{path} non è uno stato di vista valido: {and}"))?;
            if file.version > SCHEMA_VERSION {
                return Err(format!(
                    "{path} è scritto nella versione {} di questo formato, e questa \
                     copia di Fub legge fino alla {SCHEMA_VERSION}",
                    file.version
                ));
            }
            Ok(file.vaults)
        }
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(and) => Err(format!("non riesco a leggere {path}: {and}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tempdir() -> (tempfile::TempDir, Utf8PathBuf) {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("path UTF-8");
        (dir, path)
    }

    #[test]
    fn a_refresh_takes_what_another_fub_saved_meanwhile() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        let (states, _) = ViewStates::open(&path);
        let (other, _) = ViewStates::open(&path);
        let one = || Some(serde_json::json!(1));
        other.set("/v", "p", "i", "k", one()).unwrap();
        states.refresh().unwrap();
        assert_eq!(states.get("/v", "p", "i", "k"), one());

        // Un file che non si legge non svuota ciò che si sapeva.
        std::fs::write(&path, "non è json").unwrap();
        assert!(states.refresh().is_err());
        assert_eq!(states.get("/v", "p", "i", "k"), one());
    }

    #[test]
    fn two_instances_of_the_same_view_have_two_states() {
        // È la ragione per cui la chiave porta l'esemplare e non solo la view:
        // lo stesso pannello aperto due volte ha due scroll, ed è il
        // «per-pannello» che il §11.2 chiedeva.
        let states = ViewStates::in_memory();
        states
            .set("/v", "p", "uno", "scroll", Some(serde_json::json!(10)))
            .unwrap();
        states
            .set("/v", "p", "due", "scroll", Some(serde_json::json!(99)))
            .unwrap();
        assert_eq!(
            states.get("/v", "p", "uno", "scroll"),
            Some(serde_json::json!(10))
        );
        assert_eq!(
            states.get("/v", "p", "due", "scroll"),
            Some(serde_json::json!(99))
        );
    }

    #[test]
    fn the_same_instance_in_two_vault_not_is_mixes() {
        let states = ViewStates::in_memory();
        states
            .set("/a", "p", "i", "aperte", Some(serde_json::json!(["x"])))
            .unwrap();
        assert_eq!(states.get("/b", "p", "i", "aperte"), None);
    }

    #[test]
    fn a_owner_not_sees_the_key_of_a_other() {
        let states = ViewStates::in_memory();
        states
            .set("/v", "p", "i", "k", Some(serde_json::json!(1)))
            .unwrap();
        assert_eq!(states.get("/v", "altro", "i", "k"), None);
    }

    #[test]
    fn forget_a_key_not_leaves_containers_empty() {
        let states = ViewStates::in_memory();
        states
            .set("/v", "p", "i", "k", Some(serde_json::json!(1)))
            .unwrap();
        states.set("/v", "p", "i", "k", None).unwrap();
        assert!(
            states.vaults.read().unwrap().is_empty(),
            "potato fino in cima"
        );
    }

    #[test]
    fn forget_a_vault_forgets_as_the_is_watched() {
        let states = ViewStates::in_memory();
        states
            .set("/a", "p", "i", "k", Some(serde_json::json!(1)))
            .unwrap();
        states
            .set("/b", "p", "i", "k", Some(serde_json::json!(2)))
            .unwrap();
        states.forget_vault(&[Utf8PathBuf::from("/a")]).unwrap();
        assert_eq!(states.get("/a", "p", "i", "k"), None);
        assert_eq!(states.get("/b", "p", "i", "k"), Some(serde_json::json!(2)));
    }

    /// 0089 — **le forme di una radice se ne vanno insieme**, e in una mossa
    /// sola.
    ///
    /// Un vault è nominabile in due modi (quello dato e la forma canonica) e
    /// qui la chiave è la stringa, quindi dimenticarlo tocca due chiavi. Il
    /// ciclo che stava dal lato dell'host ne faceva due scritture dello stesso
    /// file, e la seconda che non riesce lasciava il vault mezzo dimenticato.
    ///
    /// Questa metà del banco è **verde per costruzione**, e va detto: il tipo
    /// della firma prende l'insieme, quindi il ciclo non è più scrivibile e non
    /// c'è una versione di questo codice in cui il banco potrebbe fallire. È il
    /// compilatore a presidiare, non l'asserzione; l'asserzione dice cosa il
    /// compilatore sta proteggendo.
    #[test]
    fn the_forms_of_a_root_if_of_it_go_in_a_move_single() {
        let states = ViewStates::in_memory();
        for form in ["/var/vault", "/private/var/vault"] {
            states
                .set(form, "p", "i", "k", Some(serde_json::json!(1)))
                .unwrap();
        }
        states
            .forget_vault(&[
                Utf8PathBuf::from("/var/vault"),
                Utf8PathBuf::from("/private/var/vault"),
            ])
            .unwrap();
        assert!(
            states.vaults.read().unwrap().is_empty(),
            "nessuna delle due forme resta indietro"
        );
    }

    /// 0089, la metà che **è** rossa — e non era quella scritta nella riga.
    ///
    /// La scorciatoia «se in memoria non c'è, non costa una scrittura»
    /// interrogava la copia vecchia per decidere di non guardare quella fresca.
    /// Qui il file cresce dopo l'apertura — che è ciò che fa una seconda
    /// finestra di Fub aperta sullo stesso vault, e la ragione per cui `mutate`
    /// rilegge il disco sotto lock — e con la scorciatoia `forget_vault`
    /// rispondeva `Ok` senza togliere niente: il vault spariva dal registro, e
    /// il suo scroll restava in un file che non cala mai.
    #[test]
    fn forgets_also_that_that_and_arrived_in_the_file_after_the_opening() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        let (states, _) = ViewStates::open(&path);

        // Un'altra finestra deposita lo scroll di un vault che questa copia in
        // memoria non ha mai visto.
        let (other, _) = ViewStates::open(&path);
        other
            .set("/a", "p", "i", "k", Some(serde_json::json!(1)))
            .unwrap();

        states.forget_vault(&[Utf8PathBuf::from("/a")]).unwrap();

        let (reopened, warning) = ViewStates::open(&path);
        assert!(warning.is_none());
        assert_eq!(
            reopened.get("/a", "p", "i", "k"),
            None,
            "dimenticare guarda il file, non il ricordo che se ne aveva"
        );
    }

    #[test]
    fn survives_a_a_round_on_disk() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        let (states, warning) = ViewStates::open(&path);
        assert!(warning.is_none());
        states
            .set("/v", "p", "i", "scroll", Some(serde_json::json!(42)))
            .unwrap();

        let (reopened, warning) = ViewStates::open(&path);
        assert!(warning.is_none());
        assert_eq!(
            reopened.get("/v", "p", "i", "scroll"),
            Some(serde_json::json!(42))
        );
    }

    /// La regola della 0036, di nuovo: leggere a vuoto salva il file per il
    /// tempo di **una** scrittura, perché scriverne una lo riscrive intero.
    #[test]
    fn a_file_broken_not_the_rewrites_the_first_write() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        let broken = "{ \"version\": 1, \"vaults\": {,} }";
        std::fs::write(&path, broken).unwrap();

        let (states, warning) = ViewStates::open(&path);
        assert!(warning.is_some(), "e lo dice");
        let and = states
            .set("/v", "p", "i", "k", Some(serde_json::json!(1)))
            .expect_err("non si scrive su ciò che non si è letto");
        assert!(and.contains("non lo sovrascrive"), "{and}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), broken);
    }

    /// **E un file corretto a mano non aspetta una riapertura** (difetto 0170).
    ///
    /// La faccia opposta del precedente, ed è la più silenziosa delle tre: qui
    /// nessuno vede il rifiuto: uno scroll che non si deposita non lo dice a
    /// nessuno, e si scopre riaprendo — cioè con l'unico gesto che rimetteva a
    /// posto anche la bandiera.
    #[test]
    fn a_file_correct_a_hand_not_waits_a_reopening() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        std::fs::write(&path, "{ \"version\": 1, \"vaults\": {,} }").unwrap();

        let (states, warning) = ViewStates::open(&path);
        assert!(warning.is_some(), "e lo dice");

        std::fs::write(
            &path,
            "{ \"version\": 1, \"vaults\": { \"/v\": { \"p\": { \"i\": { \"k\": 1 } } } } }",
        )
        .unwrap();

        states
            .set("/v", "p", "i", "altra", Some(serde_json::json!(2)))
            .expect("il file adesso si legge, e non c'è niente da riaprire");
        assert_eq!(
            states.get("/v", "p", "i", "k"),
            Some(serde_json::json!(1)),
            "e ciò che il file corretto diceva è la base della fusione"
        );
    }

    #[test]
    fn a_file_from_the_future_not_is_guesses() {
        let (_tmp, dir) = tempdir();
        let path = dir.join("view-state.json");
        std::fs::write(&path, "{ \"version\": 99, \"vaults\": {} }").unwrap();
        let (_, warning) = ViewStates::open(&path);
        let warning = warning.expect("una versione che non si sa leggere si dice");
        assert!(warning.contains("99"), "{warning}");
    }
}
