//! Il **registro dei vault** (§11.1): quali si sono aperti, quali sono
//! preferiti, come si chiamano e con che icona.
//!
//! # Perché sta qui, e perché non poteva stare altrove
//!
//! La [decisione 0029](../../../docs/decisions/0183-composizione-host-kernel.md)
//! ha chiuso la metà kernel del §9.6 — l'host tiene una **mappa** di sessioni e
//! sa qual è la corrente — e ha lasciato aperta questa: *un elenco di vault non
//! sta in nessun vault*. Non è una battuta sul dove metterlo: un file dentro
//! `Progetti/` che elenca anche `Diario/` è un file che, spostando `Progetti/`,
//! racconta una cosa falsa su un vault che non ha mai visto. L'unico posto che
//! regge la domanda è il livello **macchina**, che prima di questa voce non
//! esisteva affatto — ed è la ragione per cui il §9.6 non si poteva chiudere
//! senza il §11.1.
//!
//! # Perché è un file suo e non una chiave di impostazione
//!
//! Perché un'impostazione ha **un valore** e questo ha **dei record**. Una
//! chiave di tipo lista avrebbe potuto tenere i path, e poi avrebbe voluto
//! un'altra chiave per le icone e un'altra per i preferiti, tutte e tre da
//! tenere allineate per indice: cioè una tabella scritta in tre colonne che non
//! si parlano. Stessa cartella, stessa disciplina (versione di schema §15.3 e
//! scrittura atomica), due file.
//!
//! # Cosa NON tiene
//!
//! *Quali vault sono aperti adesso*: quello è [`Host`](crate::Host), è stato di
//! processo e muore con lui. Qui c'è la memoria fra un avvio e l'altro, che è
//! un'altra cosa e va tenuta separata — o riaprire l'app riaprirebbe da sé
//! tutto ciò che era aperto tre settimane fa. La shell all'avvio non chiede
//! l'insieme dei vault aperti tre settimane fa: chiede **un** path, l'ultimo
//! `last_opened` ancora sul disco, e il registro è la memoria di recency che le
//! lo dà.
//!
//! `VaultRegistry` è l'owner del servizio; i caller che devono condividere
//! l'accesso usano [`VaultRegistry::handle`]. Il handle conserva soltanto lo
//! stato del registro e non porta mai con sé un workspace.

use crate::custody::Custody;
use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::schema::SchemaVersion;
use fub_abi::PluginError;
use serde::{Deserialize, Serialize};

/// La versione di schema del file (§15.3).
pub(crate) const SCHEMA_VERSION: SchemaVersion = SchemaVersion::new(1);

/// Quanti vault **non preferiti** si ricordano. I preferiti non si contano e
/// non scadono: sono una scelta, i recenti sono una traccia.
///
/// Il tetto è dichiarato e non silenzioso: chi cade fuori esce dall'elenco, e
/// l'unica cosa che si perde è la comodità di ritrovarlo in un click — il vault
/// è sul disco dov'era.
const RECENT: usize = 20;

/// Un vault che questa macchina conosce.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct VaultEntry {
    /// La radice, **canonica**: è la stessa chiave con cui `Host` riconosce una
    /// sessione, o `/vault` e `/vault/` sarebbero due voci dello stesso vault.
    pub root: String,
    /// Come si chiama per un umano. Vuoto = il nome della cartella, e chi
    /// disegna lo ricava da sé: memorizzarlo qui vorrebbe dire mostrare il nome
    /// vecchio dopo una rinomina della cartella.
    #[serde(default)]
    pub name: String,
    /// L'emoji accanto al nome, se l'utente ne ha scelta una.
    #[serde(default)]
    pub icon: Option<String>,
    /// Appuntato in cima: non scade e non si conta nel tetto dei recenti.
    #[serde(default)]
    pub favorite: bool,
    /// Millisecondi dall'epoca UNIX dell'ultima apertura. È l'ordine
    /// dell'elenco, ed è l'unico campo che il registro scrive da sé.
    ///
    /// Una voce che nasce da un gesto che *non* è un'apertura — un nome, una
    /// preferenza, le scorciatoie già guardate — porta l'istante di quel gesto,
    /// cioè il momento in cui questa macchina l'ha conosciuta. Non è un tempo
    /// finto: è la risposta vera alla domanda che l'elenco fa («quanto è
    /// recente questo vault per me»), e l'alternativa — un «mai aperto» a
    /// parte — vorrebbe comunque decidere dove ordinarlo, cioè la stessa
    /// scelta con uno stato in più da tenere.
    #[serde(default)]
    pub last_opened: u64,
    /// Le scorciatoie di **questo vault che l'utente ha già guardato**, chiave
    /// → accordo (§23.13).
    ///
    /// È l'unico campo del registro che non descrive il vault: descrive cosa
    /// questa macchina ha visto di lui, ed è il verso in cui la domanda va
    /// fatta. *«Ho già aperto questo vault»* non basta — il file può cambiare
    /// stanotte, per una sincronizzazione o per un collega — mentre *«ho già
    /// visto questi tasti»* regge in tutti e due i casi.
    ///
    /// Sta **qui** e non in un elenco a parte per la ragione che rende un
    /// registro un registro: `forget` lo porta via col resto, e due elenchi
    /// indicizzati sulla stessa radice sarebbero due cose da tenere allineate
    /// nel momento in cui una delle due si dimentica.
    ///
    /// Che sia una copia degli accordi e non un'impronta è deliberato: la
    /// domanda si fa **una chiave alla volta**, perché adottare la scorciatoia
    /// di un comando non è dire di sì a quella di un altro. Un'impronta sola
    /// costerebbe meno e saprebbe rispondere solo tutto o niente.
    #[serde(default)]
    pub keys_seen: BTreeMap<String, String>,
    /// Le stesse, per i profili del vault che adesso **non** sono in uso: nome
    /// del profilo → chiave → accordo. [`Self::keys_seen`] parla del profilo in
    /// uso; senza questo elenco, andare e tornare fra due profili propri
    /// chiederebbe ogni volta di accordi già guardati.
    #[serde(default)]
    pub keys_seen_profiles: BTreeMap<String, BTreeMap<String, String>>,
}

#[derive(Default, Serialize, Deserialize)]
struct RegistryFile {
    version: SchemaVersion,
    #[serde(default)]
    vaults: Vec<VaultEntry>,
}

#[derive(Serialize)]
struct RegistryFileWrite<'a> {
    version: SchemaVersion,
    vaults: &'a [VaultEntry],
}

/// Il proprietario del registro di macchina.
///
/// Il proprietario vive nell'host e il suo [`VaultRegistryHandle`] è l'unica
/// superficie che può essere condivisa con altri percorsi. Il servizio non
/// conserva un riferimento al workspace: le operazioni sul suo archivio sono
/// quindi indipendenti da qualunque prestito del vault aperto.
pub struct VaultRegistry {
    inner: Arc<RegistryInner>,
}

/// Handle cloneable del registro dei vault della macchina.
///
/// È una porta intenzionalmente stretta: espone soltanto le operazioni sui
/// record del registro e non presta né il workspace né la sua [`Custody`].
/// L'owner ([`VaultRegistry`]) controlla il lifetime e chiude il servizio nel
/// proprio `Drop`; gli handle già clonati osservano la chiusura e non avviano
/// lavoro nuovo.
#[derive(Clone)]
pub struct VaultRegistryHandle {
    inner: Arc<RegistryInner>,
}

struct RegistryInner {
    path: Option<Utf8PathBuf>,
    /// Il file si è letto? Se no non lo si riscrive.
    readable: bool,
    entries: Custody<Vec<VaultEntry>>,
    /// Il turno del **disco**: serializza le mutazioni di questo processo dal
    /// lock del file compagno fino all'elenco fuso che entra in memoria.
    ///
    /// È suo e non il turno di scrittura della [`Custody`] (UX-1800): quel
    /// turno lo prende anche chi aggiorna soltanto la memoria, cioè
    /// un'apertura annotata (vedi [`Deferred`]), e tenerlo per la durata di un
    /// `fsync` faceva aspettare il disco proprio a chi apre.
    disk: Mutex<()>,
    /// Le aperture già in memoria e non ancora sul disco, e chi le scrive.
    deferred: Mutex<Deferred>,
    closed: AtomicBool,
}

/// Le aperture annotate in memoria che il disco non ha ancora (UX-1800).
///
/// Aprire un vault aggiorna l'ordine dei recenti, e quell'aggiornamento è una
/// scrittura durevole: lock del file compagno (fino a due secondi se un'altra
/// installazione lo tiene), rilettura, `fsync` del file e della cartella. Su un
/// disco occupato quell'`fsync` dura secondi, e l'apertura lo aspettava tutto
/// con la schermata «Apro…» davanti, per una riga di comodità. Adesso
/// l'apertura annota in memoria e torna; un thread solo scrive le annotazioni
/// sul disco **in ordine**, una dopo l'altra, e chi chiude il registro aspetta
/// che abbia finito ([`VaultRegistry::flush`]).
#[derive(Default)]
struct Deferred {
    /// Radice e istante di ogni apertura annotata, dalla più vecchia.
    opened: VecDeque<(String, u64)>,
    /// Il thread che le scrive, se ce n'è uno al lavoro.
    writer: Option<JoinHandle<()>>,
}

impl VaultRegistry {
    /// Apre il registro di una cartella di configurazione. Un file illeggibile
    /// non impedisce di aprire un vault: si riparte da vuoto e si dice cosa è
    /// successo — un elenco di scorciatoie non vale un'app che non parte.
    pub fn open(path: &Utf8Path) -> (Self, Option<String>) {
        let (entries, warning) = match load(path) {
            Ok(entries) => (entries, None),
            Err(and) => (Vec::new(), Some(and)),
        };
        (
            VaultRegistry {
                inner: Arc::new(RegistryInner {
                    path: Some(path.to_owned()),
                    readable: warning.is_none(),
                    entries: Custody::new("il registro dei vault", entries),
                    disk: Mutex::new(()),
                    deferred: Mutex::new(Deferred::default()),
                    closed: AtomicBool::new(false),
                }),
            },
            warning,
        )
    }

    /// Un registro che non tocca il disco.
    pub fn in_memory() -> Self {
        VaultRegistry {
            inner: Arc::new(RegistryInner {
                path: None,
                readable: true,
                entries: Custody::empty("il registro dei vault"),
                disk: Mutex::new(()),
                deferred: Mutex::new(Deferred::default()),
                closed: AtomicBool::new(false),
            }),
        }
    }

    /// Crea un handle condivisibile del servizio posseduto dall'host.
    pub fn handle(&self) -> VaultRegistryHandle {
        VaultRegistryHandle {
            inner: Arc::clone(&self.inner),
        }
    }

    /// Chiude esplicitamente il servizio. Gli handle già clonati restano sicuri
    /// da distruggere, ma dopo questo punto non accettano nuove mutazioni.
    ///
    /// Le aperture annotate e non ancora scritte si scrivono **prima** di
    /// chiudere: chiudere l'app subito dopo aver aperto un vault non deve
    /// togliere il vault dai recenti.
    pub fn shutdown(&self) {
        self.inner.flush();
        self.inner.closed.store(true, Ordering::Release);
    }

    /// Aspetta che le aperture annotate siano passate dal disco (riuscite o
    /// fallite: un fallimento finisce nel log, come prima).
    pub fn flush(&self) {
        self.inner.flush();
    }

    /// Indica se l'owner ha già chiuso il servizio.
    pub fn is_shutdown(&self) -> bool {
        self.inner.closed.load(Ordering::Acquire)
    }
}

impl Drop for VaultRegistry {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl RegistryInner {
    /// I vault conosciuti: prima i preferiti, poi i recenti, ognuno dal più
    /// recente. L'ordine è **del registro** e non di chi disegna: due elenchi
    /// ordinati in due posti sarebbero due idee di cosa vuol dire "recente".
    fn list(&self) -> Vec<VaultEntry> {
        if self.closed.load(Ordering::Acquire) {
            return Vec::new();
        }
        // Nessun canale d'errore in questa firma (decisione 0120): un registro
        // avvelenato risponde «non ne conosco», e la porta ha già scritto la
        // riga che dice perché. È un elenco di comodità, non un dato del vault.
        let Ok(guard) = self.entries.read() else {
            return Vec::new();
        };
        let mut entries = guard.clone();
        entries.sort_by(|a, b| {
            b.favorite
                .cmp(&a.favorite)
                .then(b.last_opened.cmp(&a.last_opened))
                .then(a.root.cmp(&b.root))
        });
        entries
    }

    /// I vault conosciuti in **ordine di recenza** — dal più recente — senza
    /// che i preferiti saltino davanti: l'avvio chiede *l'ultimo aperto*, e un
    /// preferito più vecchio non lo è.
    ///
    /// A differenza di [`list`](Self::list), che mette i preferiti prima per
    /// il dialogo di scelta, questa ordina solo per `last_opened` (a parità per
    /// `root`, come là): la domanda è «quale è stato usato per ultimo», e un
    /// appunto non è un uso.
    fn in_recency_order(&self) -> Vec<VaultEntry> {
        if self.closed.load(Ordering::Acquire) {
            return Vec::new();
        }
        let Ok(guard) = self.entries.read() else {
            return Vec::new();
        };
        let mut entries = guard.clone();
        entries.sort_by(|a, b| b.last_opened.cmp(&a.last_opened).then(a.root.cmp(&b.root)));
        entries
    }

    /// L'ultimo vault aperto, secondo il registro: la voce con `last_opened`
    /// massimo (a parità, `root` meno in ordine lessicografico). Non usa
    /// [`list`](Self::list), che mette i preferiti davanti: un preferito più
    /// vecchio non vince sull'ultimo aperto.
    ///
    /// La voce c'è anche se la cartella non esiste più: chi la guarda —
    /// [`Host::ultimo_vault`](crate::Host::ultimo_vault) — scorre i candidati e
    /// salta chi non è più sul disco.
    fn last_opened(&self) -> Option<VaultEntry> {
        if self.closed.load(Ordering::Acquire) {
            return None;
        }
        let Ok(entries) = self.entries.read() else {
            return None;
        };
        entries
            .iter()
            .min_by(|a, b| {
                b.last_opened
                    .cmp(&a.last_opened)
                    .then_with(|| a.root.cmp(&b.root))
            })
            .cloned()
    }

    /// Questa radice è in elenco **esattamente sotto questo nome**?
    ///
    /// È la domanda che permette di non richiedere al disco una chiave che si
    /// conosce già ([`Host::key`](crate::Host)): una voce del registro è
    /// canonica per contratto — l'apertura l'ha scritta così — quindi un nome
    /// che combacia con una voce *è* la chiave, e non c'è niente da risolvere.
    /// La domanda è deliberatamente letterale e non «sono la stessa cartella»:
    /// per rispondere a quella servirebbe il disco, cioè la cosa che qui non
    /// c'è.
    fn knows(&self, root: &Utf8Path) -> bool {
        if self.closed.load(Ordering::Acquire) {
            return false;
        }
        self.entries
            .read()
            .is_ok_and(|entries| entries.iter().any(|and| and.root == root.as_str()))
    }

    /// Un vault è stato aperto: entra nell'elenco, o risale in cima.
    fn notes_opened(&self, root: &Utf8Path, now: u64) -> Result<(), PluginError> {
        self.update(root, |entry| entry.last_opened = now)
    }

    fn set_favorite(&self, root: &Utf8Path, favorite: bool) -> Result<(), PluginError> {
        self.update(root, |entry| entry.favorite = favorite)
    }

    /// Le scorciatoie di questo vault che l'utente ha già guardato (§23.13).
    /// Vuoto per un vault mai visto, e anche per uno visto mille volte che non
    /// ne ha mai portata nessuna: sono lo stesso caso, ed è giusto — in
    /// entrambi non c'è niente che qualcuno debba adottare.
    fn seen_keys(&self, root: &Utf8Path) -> BTreeMap<String, String> {
        if self.closed.load(Ordering::Acquire) {
            return BTreeMap::new();
        }
        let Ok(entries) = self.entries.read() else {
            return BTreeMap::new();
        };
        entries
            .iter()
            .find(|and| and.root == root.as_str())
            .map(|and| and.keys_seen.clone())
            .unwrap_or_default()
    }

    /// L'utente ha guardato queste scorciatoie di questo vault.
    ///
    /// **Sostituisce** invece di fondere, e la differenza si vede nel caso che
    /// conta: una scorciatoia tolta dal file del vault deve uscire anche da qui,
    /// o il giorno che qualcuno ne rimette una uguale la troverebbe già
    /// approvata da una decisione presa su un altro valore.
    fn notes_keys_seen(
        &self,
        root: &Utf8Path,
        keys: BTreeMap<String, String>,
    ) -> Result<(), PluginError> {
        self.update(root, move |entry| entry.keys_seen = keys)
    }

    /// Le scorciatoie già guardate dei profili non in uso di questo vault.
    fn seen_profile_keys(&self, root: &Utf8Path) -> BTreeMap<String, BTreeMap<String, String>> {
        if self.closed.load(Ordering::Acquire) {
            return BTreeMap::new();
        }
        let Ok(entries) = self.entries.read() else {
            return BTreeMap::new();
        };
        entries
            .iter()
            .find(|and| and.root == root.as_str())
            .map(|and| and.keys_seen_profiles.clone())
            .unwrap_or_default()
    }

    /// **L'aspetto intero**: l'icona (`None` = nessuna) e il nome (vuoto =
    /// quello della cartella).
    ///
    /// I due parametri sono i due campi di [`VaultEntry`] **nelle loro stesse
    /// forme**, e non è un'economia di tipi: è ciò che impedisce alla firma di
    /// dire due cose. Il nome è stato un `Option<String>`, e un `Option` a un
    /// confine ha due letture — «lascialo com'era» e «azzeralo» — che nessuna
    /// firma distingue; quella accanto sceglieva già la seconda, questa
    /// sceglieva la prima, e chi leggeva `set_look(root, icona, None)` non
    /// aveva modo di sapere che gliene stava applicando due opposte. Un `String`
    /// la variante ambigua non ce l'ha: chi non vuole più un nome scrive il
    /// vuoto, che è la stessa cosa che legge da `known_vaults`.
    ///
    /// **È un `set` e non una modifica parziale**: chi cambia solo il nome
    /// rimanda l'icona che ha letto. Il verso opposto — due parametri che
    /// dicono «lascia com'era» — vorrebbe un `Option<Option<String>>` per
    /// l'icona, cioè tre stati per rispondere a una domanda che ne ha due.
    fn set_look(
        &self,
        root: &Utf8Path,
        icon: Option<String>,
        name: String,
    ) -> Result<(), PluginError> {
        self.update(root, move |entry| {
            entry.icon = icon;
            entry.name = name;
        })
    }

    /// Dimentica un vault. **Non lo tocca sul disco**, ed è tutto ciò che questa
    /// funzione fa: un registro che cancellasse i vault sarebbe un elenco di
    /// scorciatoie con il potere di distruggere ciò a cui puntano.
    ///
    /// Prende **le forme** di una radice e non una radice, perché chi dimentica
    /// è l'unico che non può canonicalizzare: [`VaultEntry::root`] è canonica
    /// per contratto, ma la cartella di un vault dimenticato spesso non esiste
    /// più — e su un path che non esiste `canonicalize` non risponde. Quindi si
    /// cancella per **entrambe** le forme, quella data e la canonica se c'è, e
    /// una sola volta: due `forget` sarebbero due scritture del file per un
    /// vault solo.
    ///
    /// Chi passa una forma sola non paga niente: `retain` guarda una stringa in
    /// più per voce.
    fn forget(&self, forms: &[Utf8PathBuf]) -> Result<(), PluginError> {
        let forgotten = |root: &str| forms.iter().any(|f| f.as_str() == root);
        self.mutate(|next| {
            // Anche un'apertura annotata e non ancora scritta si dimentica: se
            // restasse in coda, il thread la riscriverebbe dopo il `forget`.
            lock(&self.deferred)
                .opened
                .retain(|(root, _)| !forgotten(root));
            next.retain(|and| !forgotten(&and.root));
        })
    }

    /// Come per lo store di configurazione: **su disco prima, in memoria dopo**.
    /// Al contrario, un salvataggio fallito lascerebbe il registro in memoria
    /// diverso da quello sul disco, e il chiamante che ha ricevuto l'errore non
    /// avrebbe modo di saperlo.
    fn update(&self, root: &Utf8Path, f: impl FnOnce(&mut VaultEntry)) -> Result<(), PluginError> {
        let root = root.as_str();
        self.mutate(|next| update_entry(next, root, f))
    }

    /// Annota un'apertura **subito in memoria** e la lascia scrivere sul disco
    /// al thread delle annotazioni (vedi [`Deferred`]).
    ///
    /// L'esito del disco non torna a chi apre: `notes_opened` lo dava solo per
    /// metterlo nel log, e il log lo scrive adesso il thread. Un registro senza
    /// file risponde subito come [`notes_opened`](Self::notes_opened), e un
    /// file che all'apertura non si è letto rifiuta subito come lei: in tutti e
    /// due i casi il disco non si tocca.
    fn notes_opened_deferred(
        self: &Arc<Self>,
        root: &Utf8Path,
        now: u64,
    ) -> Result<(), PluginError> {
        self.ensure_open()?;
        let Some(path) = &self.path else {
            return self.notes_opened(root, now);
        };
        self.refusal(path)?;
        let mut deferred = lock(&self.deferred);
        update_entry(&mut *self.entries.write()?, root.as_str(), |entry| {
            entry.last_opened = now;
        });
        deferred.opened.push_back((root.as_str().to_owned(), now));
        let running = deferred
            .writer
            .as_ref()
            .is_some_and(|writer| !writer.is_finished());
        if running {
            return Ok(());
        }
        if let Some(finished) = deferred.writer.take() {
            // Un thread uscito con la coda ancora piena è caduto: la coda
            // resta, e la riprende quello nuovo.
            let _ = finished.join();
        }
        let inner = Arc::clone(self);
        match std::thread::Builder::new()
            .name("fub-registro-vault".into())
            .spawn(move || inner.write_deferred())
        {
            Ok(writer) => {
                deferred.writer = Some(writer);
                Ok(())
            }
            Err(and) => {
                // Niente thread: si scrive qui, come prima. Lento, non sbagliato.
                tracing::warn!(
                    target: "fub.host",
                    "registro dei vault: niente thread di scrittura ({and})"
                );
                drop(deferred);
                self.write_deferred();
                Ok(())
            }
        }
    }

    /// Il lavoro del thread delle annotazioni: scrive la più vecchia e la toglie
    /// dalla coda, e ricomincia finché la coda non è vuota.
    ///
    /// La toglie **dentro** la mutazione, sotto il turno del disco: un `forget`
    /// che arriva intanto o la trova ancora in coda e la toglie lui, o la trova
    /// già nel file e la toglie da lì. Mai tutte e due le cose a metà.
    fn write_deferred(&self) {
        loop {
            {
                let mut deferred = lock(&self.deferred);
                if deferred.opened.is_empty() {
                    deferred.writer = None;
                    return;
                }
            }
            let mut taken = false;
            let written = self.mutate(|disk| {
                if let Some((root, now)) = lock(&self.deferred).opened.pop_front() {
                    update_entry(disk, &root, |entry| entry.last_opened = now);
                }
                taken = true;
            });
            if let Err(and) = written {
                if !taken {
                    // Rifiutata prima di toccare il file (registro chiuso,
                    // file illeggibile): l'annotazione non passerà, e lasciarla
                    // in testa vorrebbe dire riprovarla per sempre.
                    lock(&self.deferred).opened.pop_front();
                }
                // Solo log, come quando la scrittura stava dentro l'apertura:
                // il registro dei recenti è una comodità, e non scriversi
                // perde al più un path dall'elenco (0062).
                tracing::warn!(target: "fub.host", "registro dei vault: {and}");
            }
        }
    }

    /// Aspetta il thread delle annotazioni, finché la coda non è vuota.
    fn flush(&self) {
        loop {
            let writer = lock(&self.deferred).writer.take();
            match writer {
                Some(writer) => {
                    let _ = writer.join();
                }
                None => break,
            }
        }
        // Un thread caduto lascia la coda piena e nessuno che la scriva: chi
        // chiude la scrive qui.
        let pending = !lock(&self.deferred).opened.is_empty();
        if pending {
            self.write_deferred();
        }
        // La coda si svuota **dentro** la scrittura, prima che il file sia a
        // posto: se il thread lo aspetta già un altro `flush`, qui si vede la
        // coda vuota con la scrittura ancora in corso. Il suo turno del disco
        // finisce con lei.
        drop(lock(&self.disk));
    }

    fn ensure_open(&self) -> Result<(), PluginError> {
        if self.closed.load(Ordering::Acquire) {
            return Err(PluginError::Cancelled(
                "il registro dei vault è stato chiuso".into(),
            ));
        }
        Ok(())
    }

    /// Una mutazione del registro, applicata a **ciò che il file dice adesso**.
    ///
    /// Il tetto dei recenti rende la cosa più visibile che altrove: due
    /// installazioni che ricompongono l'elenco dalla propria copia non si
    /// cancellano solo l'ultimo vault aperto dall'altra — si cancellano i
    /// **preferiti**, che sono una scelta e non una traccia. Quindi la
    /// mutazione si applica all'elenco riletto sotto lock
    /// ([`fub_kernel::update_atomic`],
    /// [0066](../../../docs/decisions/0195-versioni-indipendenti.md)),
    /// e il tetto si applica dopo la fusione: se l'altra installazione ha
    /// aperto dei vault, quelli sono nell'elenco e il tetto li conta.
    ///
    /// **Il disco gira fuori dal prestito esclusivo** (IMP-1805). Il lock del
    /// file compagno può aspettare un'altra installazione fino a due secondi, e
    /// la scrittura atomica fa un `fsync` che su un disco occupato dura secondi:
    /// dentro il prestito, ogni lettura del registro — l'elenco dei vault che la
    /// finestra di avvio disegna — restava ferma per tutto quel tempo. Il turno
    /// del disco ([`disk`](Self::disk)) serializza le mutazioni di questo
    /// processo, quindi l'ordine in cui gli elenchi fusi entrano in memoria è
    /// quello in cui sono arrivati sul disco: un elenco vecchio non copre uno
    /// nuovo. La memoria si aggiorna solo a scrittura riuscita, come prima.
    ///
    /// **Le aperture annotate e non ancora scritte restano in memoria** anche
    /// quando entra l'elenco fuso di un altro gesto, perché il disco non le ha
    /// ancora: si riapplicano sopra di lui, nell'ordine in cui sono avvenute.
    /// Chi la scrive la toglie dalla coda dentro `f`, cioè sotto il turno del
    /// disco: da lì la porta l'elenco fuso.
    fn mutate(&self, f: impl FnOnce(&mut Vec<VaultEntry>)) -> Result<(), PluginError> {
        self.ensure_open()?;
        let Some(path) = &self.path else {
            f(&mut *self.entries.write()?);
            return Ok(());
        };
        self.refusal(path)?;
        let _turn = lock(&self.disk);
        // L'aggiornamento parla una lingua sola (`String`) e qui gli esiti sono
        // due: il mondo — un disco pieno, un file che non si rilegge — e un
        // difetto nostro, cioè una struttura che non si serializza. La seconda
        // si riconosce da dove nasce, e resta un `Internal` come prima.
        let mut defect = None;
        let merged = fub_kernel::update_atomic(
            path,
            || load(path),
            |disk| {
                f(disk);
                encode(disk).inspect_err(|and| defect = Some(and.clone()))
            },
        )
        .map_err(|and| match defect {
            Some(d) => PluginError::Internal(d.into()),
            None => PluginError::Io(and.into()),
        })?;
        let deferred = lock(&self.deferred);
        let mut next = merged;
        for (root, now) in &deferred.opened {
            update_entry(&mut next, root, |entry| entry.last_opened = *now);
        }
        *self.entries.write()? = next;
        Ok(())
    }

    /// Il rifiuto di riscrivere un file che all'apertura non si è letto.
    fn refusal(&self, path: &Utf8Path) -> Result<(), PluginError> {
        if !self.readable {
            // `Io` e non `PermissionDenied`: nessuno ha negato un permesso, è un
            // file che non si può usare — e il verbo che chi legge deve leggere
            // è «correggilo e riapri», non «non ti è consentito».
            return Err(PluginError::Io(
                format!(
                    "{path} non si è potuto leggere all'apertura: Fub non lo \
                     sovrascrive, o i vault che ci sono elencati andrebbero persi. \
                     Correggilo o spostalo, e riapri."
                )
                .into(),
            ));
        }
        Ok(())
    }
}

impl VaultRegistryHandle {
    /// I vault conosciuti, ordinati per la presentazione all'utente.
    pub fn list(&self) -> Vec<VaultEntry> {
        self.inner.list()
    }

    /// I vault conosciuti in ordine di recenza, senza precedenza ai preferiti.
    pub fn in_recency_order(&self) -> Vec<VaultEntry> {
        self.inner.in_recency_order()
    }

    /// L'ultimo vault aperto, anche se la cartella non esiste più.
    pub fn last_opened(&self) -> Option<VaultEntry> {
        self.inner.last_opened()
    }

    /// Indica se il registro conosce già questa radice nella forma data.
    pub fn knows(&self, root: &Utf8Path) -> bool {
        self.inner.knows(root)
    }

    /// Registra un'apertura.
    pub fn notes_opened(&self, root: &Utf8Path, now: u64) -> Result<(), PluginError> {
        self.inner.notes_opened(root, now)
    }

    /// Registra un'apertura in memoria subito e sul disco più tardi, in
    /// ordine: è la via di chi apre un vault, che non aspetta il disco per una
    /// riga di comodità (UX-1800). L'errore che torna è solo quello che si sa
    /// senza toccare il disco; quelli del disco finiscono nel log.
    pub fn notes_opened_deferred(&self, root: &Utf8Path, now: u64) -> Result<(), PluginError> {
        self.inner.notes_opened_deferred(root, now)
    }

    /// Aspetta che le aperture registrate siano passate dal disco.
    pub fn flush(&self) {
        self.inner.flush();
    }

    /// Tiene il turno del disco: ogni scrittura del registro aspetta finché la
    /// guardia vive. Solo per i test, che così fermano il disco senza tempi.
    #[cfg(test)]
    pub(crate) fn hold_disk_turn(&self) -> MutexGuard<'_, ()> {
        lock(&self.inner.disk)
    }

    /// Appunta o rimuove un vault dai preferiti.
    pub fn set_favorite(&self, root: &Utf8Path, favorite: bool) -> Result<(), PluginError> {
        self.inner.set_favorite(root, favorite)
    }

    /// Restituisce le scorciatoie già viste per una radice.
    pub fn seen_keys(&self, root: &Utf8Path) -> BTreeMap<String, String> {
        self.inner.seen_keys(root)
    }

    /// Sostituisce le scorciatoie già viste per una radice.
    pub fn notes_keys_seen(
        &self,
        root: &Utf8Path,
        keys: BTreeMap<String, String>,
    ) -> Result<(), PluginError> {
        self.inner.notes_keys_seen(root, keys)
    }

    /// Restituisce le scorciatoie già viste dei profili non in uso.
    pub(crate) fn seen_profile_keys(
        &self,
        root: &Utf8Path,
    ) -> BTreeMap<String, BTreeMap<String, String>> {
        self.inner.seen_profile_keys(root)
    }

    /// Sostituisce insieme le scorciatoie già viste del profilo in uso e
    /// quelle degli altri: una scrittura sola, così non si contraddicono.
    pub(crate) fn notes_profile_keys_seen(
        &self,
        root: &Utf8Path,
        keys: BTreeMap<String, String>,
        profiles: BTreeMap<String, BTreeMap<String, String>>,
    ) -> Result<(), PluginError> {
        self.inner.update(root, move |entry| {
            entry.keys_seen = keys;
            entry.keys_seen_profiles = profiles;
        })
    }

    /// Sostituisce icona e nome visualizzati per una radice.
    pub fn set_look(
        &self,
        root: &Utf8Path,
        icon: Option<String>,
        name: String,
    ) -> Result<(), PluginError> {
        self.inner.set_look(root, icon, name)
    }

    /// Dimentica le forme conosciute di una radice.
    pub fn forget(&self, forms: &[Utf8PathBuf]) -> Result<(), PluginError> {
        self.inner.forget(forms)
    }

    /// Indica se l'owner ha chiuso il servizio.
    pub fn is_shutdown(&self) -> bool {
        self.inner.closed.load(Ordering::Acquire)
    }
}

/// Applica `f` alla voce di `root`, creandola se manca, e poi il tetto dei
/// recenti: la mutazione di ogni gesto che tocca una voce sola.
fn update_entry(next: &mut Vec<VaultEntry>, root: &str, f: impl FnOnce(&mut VaultEntry)) {
    match next.iter_mut().find(|and| and.root == root) {
        Some(entry) => f(entry),
        None => {
            let mut entry = VaultEntry {
                root: root.to_string(),
                name: String::new(),
                icon: None,
                favorite: false,
                // Una voce nasce **adesso**, anche quando il gesto che
                // la crea non è un'apertura. Zero è l'epoca, cioè per
                // il tetto qui sotto «la più vecchia di tutte»: il
                // vault a cui l'utente ha appena dato un nome sarebbe
                // stato il primo a essere sfrattato, e fino ad allora
                // l'ultimo dell'elenco. La data sta qui e non nei
                // singoli mutatori perché è del **nascere** e non del
                // gesto: chi aggiungerà un `set_…` la eredita senza
                // doverla sapere, e chi apre davvero la sovrascrive
                // subito sotto con la sua (`note_opened`).
                last_opened: fub_kernel::time::now_unix_millis(),
                keys_seen: BTreeMap::new(),
                keys_seen_profiles: BTreeMap::new(),
            };
            f(&mut entry);
            next.push(entry);
        }
    }
    // Il tetto si applica **dopo** l'aggiornamento e ai soli non
    // preferiti. La voce di questo gesto non esce mai, qualunque data abbia:
    // chi toglie la stella a un vault vecchio lo vedrebbe sparire
    // dall'elenco, col suo nome e la sua icona.
    let mut recent: Vec<usize> = next
        .iter()
        .enumerate()
        .filter(|(_, and)| !and.favorite)
        .map(|(the, _)| the)
        .collect();
    if recent.len() > RECENT {
        recent.sort_by_key(|&the| {
            (
                next[the].root != root,
                std::cmp::Reverse(next[the].last_opened),
            )
        });
        let to_remove: std::collections::BTreeSet<usize> =
            recent.into_iter().skip(RECENT).collect();
        let mut the = 0;
        next.retain(|_| {
            let keep = !to_remove.contains(&the);
            the += 1;
            keep
        });
    }
}

/// Il lucchetto di una delle code del registro. Un thread caduto con il
/// lucchetto in mano non rende la coda illeggibile: dentro c'è un elenco di
/// aperture o un turno, che restano validi.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// L'elenco com'è sul disco. **Assente = nessun vault conosciuto**, che è ciò
/// che ha una installazione nuova e non un errore.
fn load(path: &Utf8Path) -> Result<Vec<VaultEntry>, String> {
    match std::fs::read_to_string(path) {
        Ok(json) => match serde_json::from_str::<RegistryFile>(&json) {
            Ok(file) if file.version <= SCHEMA_VERSION => Ok(file.vaults),
            Ok(file) => Err(format!(
                "{path} è scritto nella versione {} di questo formato, e questa \
                 copia di Fub legge fino alla {SCHEMA_VERSION}",
                file.version
            )),
            Err(and) => Err(format!("{path} non è un vaults.json valido: {and}")),
        },
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(and) => Err(format!("non riesco a leggere {path}: {and}")),
    }
}

fn encode(entries: &[VaultEntry]) -> Result<Vec<u8>, String> {
    let file = RegistryFileWrite {
        version: SCHEMA_VERSION,
        vaults: entries,
    };
    serde_json::to_vec_pretty(&file).map_err(|and| and.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vault_reopened_goes_back_in_top_without_duplicates() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 100).unwrap();
        reg.notes_opened(Utf8Path::new("/b"), 200).unwrap();
        reg.notes_opened(Utf8Path::new("/a"), 300).unwrap();
        let list = reg.list();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].root, "/a");
    }

    #[test]
    fn last_opened_ignores_favorites_and_breaks_ties_by_root() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/z"), 300).unwrap();
        reg.notes_opened(Utf8Path::new("/a"), 300).unwrap();
        reg.notes_opened(Utf8Path::new("/favorite"), 1).unwrap();
        reg.set_favorite(Utf8Path::new("/favorite"), true).unwrap();

        assert_eq!(
            reg.last_opened().expect("un vault recente").root,
            "/a",
            "vince la data, e a parità la radice lessicograficamente minore"
        );
    }

    #[test]
    fn the_favorites_are_in_top_and_not_expire() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/vecchio"), 1).unwrap();
        reg.set_favorite(Utf8Path::new("/vecchio"), true).unwrap();
        for the in 0..(RECENT + 5) {
            reg.notes_opened(Utf8Path::new(&format!("/v{the}")), 100 + the as u64)
                .unwrap();
        }
        let list = reg.list();
        assert_eq!(list[0].root, "/vecchio", "il preferito è in cima");
        assert_eq!(
            list.len(),
            RECENT + 1,
            "il tetto vale per i recenti, non per i preferiti"
        );
        // E chi esce è il più vecchio fra i recenti, mai l'ultimo aperto.
        assert!(list
            .iter()
            .any(|and| and.root == format!("/v{}", RECENT + 4)));
        assert!(!list.iter().any(|and| and.root == "/v0"));
    }

    /// Togliere la stella a un vault vecchio lo lascia nell'elenco, anche
    /// quando i recenti sono già al completo.
    #[test]
    fn a_favorite_unstarred_stays_in_the_list() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        let old = Utf8Path::new("/vecchio");
        reg.notes_opened(old, 1).unwrap();
        reg.set_look(old, Some("book".into()), "Il primo".into())
            .unwrap();
        reg.set_favorite(old, true).unwrap();
        for the in 0..RECENT {
            reg.notes_opened(Utf8Path::new(&format!("/v{the}")), 100 + the as u64)
                .unwrap();
        }

        reg.set_favorite(old, false).unwrap();

        let list = reg.list();
        assert_eq!(list.len(), RECENT, "il tetto vale come prima");
        let kept = list.iter().find(|and| and.root == "/vecchio").unwrap();
        assert_eq!(kept.name, "Il primo");
        assert!(!list.iter().any(|and| and.root == "/v0"));
    }

    /// **Ciò che l'utente ha appena scelto non nasce già il più vecchio di
    /// tutti.**
    ///
    /// Una voce nasce anche da un gesto che non è un'apertura — dare un nome a
    /// una chiavetta staccata, appuntarla, ricordarsi quali scorciatoie sono
    /// state guardate — e nasceva con `last_opened` a zero, cioè con l'epoca,
    /// che è esattamente il valore che il tetto qui sotto legge come «la più
    /// vecchia di tutte»: il vault appena battezzato era il primo a uscire
    /// dall'elenco, e finché ci restava stava in fondo, sotto quelli aperti
    /// l'ultima volta un anno fa.
    #[test]
    fn a_entry_born_from_a_gesture_not_and_already_the_more_old() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        for the in 0..RECENT {
            reg.notes_opened(Utf8Path::new(&format!("/v{the}")), 100 + the as u64)
                .unwrap();
        }

        reg.set_look(
            Utf8Path::new("/chiavetta"),
            Some("usb".into()),
            "La chiavetta".into(),
        )
        .unwrap();

        let list = reg.list();
        assert_eq!(list.len(), RECENT, "il tetto vale come prima");
        assert_eq!(
            list[0].root, "/chiavetta",
            "e chi è appena stato scelto è il più recente, non il più vecchio"
        );
        assert!(
            !list.iter().any(|and| and.root == "/v0"),
            "chi esce è il recente più vecchio davvero"
        );

        // Il secondo gesto lo eredita: la data non sta nel corpo di `set_look`
        // ma nel punto in cui una voce nasce.
        let mut keys = BTreeMap::new();
        keys.insert("mod+k".to_string(), "search.open".to_string());
        reg.notes_keys_seen(Utf8Path::new("/terza"), keys).unwrap();
        let third = reg
            .list()
            .into_iter()
            .find(|and| and.root == "/terza")
            .expect("la voce c'è");
        assert!(third.last_opened > 0, "e nemmeno questa nasce all'epoca");
    }

    #[test]
    fn forget_removes_from_the_list_and_enough() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 1).unwrap();
        reg.forget(&[Utf8PathBuf::from("/a")]).unwrap();
        assert!(reg.list().is_empty());
    }

    /// Le forme di una radice sono **alternative**, non un elenco di vault: chi
    /// dimentica ne conosce due della stessa cartella e non sa quale sia
    /// scritta, e nessuna delle due deve poter mancare il bersaglio.
    #[test]
    fn forget_takes_the_root_in_every_form_in_which_and_written() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/private/a"), 1).unwrap();
        reg.notes_opened(Utf8Path::new("/b"), 2).unwrap();
        reg.forget(&[Utf8PathBuf::from("/a"), Utf8PathBuf::from("/private/a")])
            .unwrap();
        let remain: Vec<String> = reg.list().into_iter().map(|and| and.root).collect();
        assert_eq!(remain, vec!["/b".to_string()], "e solo quella radice");
    }

    #[test]
    fn the_record_survives_a_a_round_on_disk() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 42).unwrap();
        reg.set_look(Utf8Path::new("/a"), Some("📓".into()), "Diario".into())
            .unwrap();

        let (reopened_owner, warning) = VaultRegistry::open(&path);
        let reopened = reopened_owner.handle();
        assert!(warning.is_none());
        let list = reopened.list();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].icon.as_deref(), Some("📓"));
        assert_eq!(list[0].name, "Diario");
        assert_eq!(list[0].last_opened, 42);
    }

    /// Due installazioni sulla stessa cartella di configurazione, e nessuna
    /// delle due cancella i vault dell'altra.
    ///
    /// Qui la perdita non sarebbe una traccia ma una **scelta**: la seconda
    /// finestra che apre un vault ricomponeva l'elenco dalla propria copia, e
    /// con lui se ne andavano i preferiti che l'altra aveva appuntato dopo la
    /// sua apertura. Due registri sullo stesso file **sono** il caso: ognuno ha
    /// letto una volta e da lì tiene la sua copia
    /// ([0066](../../../docs/decisions/0195-versioni-indipendenti.md)).
    #[test]
    fn two_installations_not_is_delete_the_vault() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();

        let (before_owner, _) = VaultRegistry::open(&path);
        let before = before_owner.handle();
        let (second_owner, _) = VaultRegistry::open(&path);
        let second = second_owner.handle();

        before.notes_opened(Utf8Path::new("/diario"), 1).unwrap();
        before.set_favorite(Utf8Path::new("/diario"), true).unwrap();
        second.notes_opened(Utf8Path::new("/lavoro"), 2).unwrap();

        let (third_owner, warning) = VaultRegistry::open(&path);
        let third = third_owner.handle();
        assert!(warning.is_none(), "{warning:?}");
        let roots: Vec<String> = third.list().into_iter().map(|and| and.root).collect();
        assert_eq!(roots, vec!["/diario".to_string(), "/lavoro".to_string()]);
        assert!(
            third.list()[0].favorite,
            "e il preferito della prima è ancora un preferito"
        );
    }

    /// **Due installazioni che imparano un tasto nello stesso momento non se ne
    /// perdono uno** (difetto 0204).
    ///
    /// Il promemoria delle scorciatoie già mostrate è un campo di una voce come
    /// gli altri, e passa dalla stessa porta: chi scrive rilegge il file sotto
    /// il lucchetto e riapplica lì la propria riga, invece di ricomporre
    /// l'elenco dalla copia che ha in mano
    /// ([0066](../../../docs/decisions/0195-versioni-indipendenti.md)).
    /// La `seconda` apre **prima** che la `prima` scriva, che è la sola forma in
    /// cui la sua copia è vecchia davvero: senza la rilettura il suo
    /// promemoria si porta via quello dell'altra.
    ///
    /// Il gemello qui sopra prova la stessa strada sulle voci; questo la prova
    /// sul campo che il difetto nominava, ed è per lui che porta un nome suo:
    /// chi domani ricomponesse l'elenco qui dentro leggerebbe «i vault non si
    /// cancellano» e non «i tasti visti non si perdono».
    #[test]
    fn two_installations_that_learn_a_key_not_if_of_it_lose_a() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();

        let (before_owner, _) = VaultRegistry::open(&path);
        let before = before_owner.handle();
        let (second_owner, _) = VaultRegistry::open(&path);
        let second = second_owner.handle();

        let seen =
            |key: &str, command: &str| BTreeMap::from([(key.to_string(), command.to_string())]);
        before
            .notes_keys_seen(Utf8Path::new("/diario"), seen("mod+k", "search.open"))
            .unwrap();
        second
            .notes_keys_seen(Utf8Path::new("/lavoro"), seen("mod+j", "shell.switcher"))
            .unwrap();

        let (owner, warning) = VaultRegistry::open(&path);
        let third = owner.handle();
        assert!(warning.is_none(), "{warning:?}");
        let mut seen: Vec<(String, Vec<String>)> = third
            .list()
            .into_iter()
            .map(|and| (and.root, and.keys_seen.into_keys().collect()))
            .collect();
        seen.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            seen,
            vec![
                ("/diario".to_string(), vec!["mod+k".to_string()]),
                ("/lavoro".to_string(), vec!["mod+j".to_string()]),
            ],
            "un tasto imparato da una delle due installazioni è sparito: alla \
             riapertura Fub richiede di adottare una scorciatoia a cui l'utente \
             ha già risposto"
        );
    }

    /// Togliere il nome scelto **torna al nome della cartella**, che è ciò che
    /// il vuoto vuol dire in [`VaultEntry::name`]. E togliere l'icona la toglie.
    ///
    /// **Questo banco è verde per costruzione** e va detto: prova la forma
    /// nuova, in cui il nome è un `String` e il vuoto è l'unico modo di dire
    /// «non ne ho scelto uno». Con la firma di prima la stessa riga passava
    /// scrivendo `Some(String::new())` — la via c'era, ed è la ragione per cui
    /// questo non è mai stato un difetto di comportamento. Quello che non c'era
    /// è una firma che lo dicesse: `None` sembrava l'azzeramento perché il
    /// parametro accanto lo era, e chi lo scriveva si azzerava l'icona senza
    /// toccare il nome. Il banco sta qui perché nessuno rimetta un `Option` per
    /// «lasciarlo com'era».
    #[test]
    fn remove_the_name_selected_returns_to_the_name_of_the_folder() {
        let owner = VaultRegistry::in_memory();
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 1).unwrap();
        reg.set_look(Utf8Path::new("/a"), Some("📓".into()), "Diario".into())
            .unwrap();
        assert_eq!(reg.list()[0].name, "Diario");

        reg.set_look(Utf8Path::new("/a"), None, String::new())
            .unwrap();
        let entry = reg.list().remove(0);
        assert_eq!(entry.name, "", "vuoto = il nome della cartella");
        assert_eq!(entry.icon, None, "e l'icona si toglie con `None`");
    }

    #[test]
    fn a_file_broken_not_prevents_of_open_a_vault() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        std::fs::write(&path, "{ questo non è json").unwrap();
        let (owner, warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        assert!(warning.is_some(), "e lo dice");
        assert!(reg.list().is_empty());
    }

    /// …e non lo cancella nemmeno dopo. Ripartire da vuoto è giusto per
    /// **leggere** e sarebbe distruttivo per **scrivere**: il primo vault
    /// aperto riscriverebbe il file intero da un elenco vuoto, e i preferiti di
    /// chi ha sbagliato una virgola sparirebbero senza che nessuno glielo dica.
    #[test]
    fn a_file_broken_not_the_rewrites_the_first_vault_open() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let broken = "{ questo non è json";
        std::fs::write(&path, broken).unwrap();
        let (owner, _) = VaultRegistry::open(&path);
        let reg = owner.handle();

        let and = reg
            .notes_opened(Utf8Path::new("/vault"), 1)
            .expect_err("scrivere su un registro che non si è letto è un rifiuto");
        assert!(
            matches!(and, PluginError::Io(_)),
            "un registro che non si è letto è il mondo, non un bug: {and}"
        );

        assert!(and.to_string().contains("non lo sovrascrive"), "{and}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), broken);
    }

    #[test]
    fn shutdown_stops_new_handle_mutations_without_detaching_the_owner() {
        let owner = VaultRegistry::in_memory();
        let handle = owner.handle();
        handle
            .notes_opened(Utf8Path::new("/before"), 1)
            .expect("the live service accepts a mutation");

        owner.shutdown();

        assert!(owner.is_shutdown());
        assert!(handle.is_shutdown());
        assert!(
            handle.list().is_empty(),
            "a closed handle exposes no stale data"
        );
        assert!(matches!(
            handle.notes_opened(Utf8Path::new("/after"), 2),
            Err(PluginError::Cancelled(_))
        ));
    }

    /// IMP-1805: il registro non resta in prestito esclusivo mentre aspetta il
    /// lock di un'altra installazione o il disco.
    ///
    /// Sui log dei tester «il registro dei vault» restava preso fino a 44 s,
    /// pochi secondi dopo l'avvio: `notes_opened` faceva lock del file
    /// compagno, rilettura e `fsync` dentro il prestito, e intanto l'elenco dei
    /// vault non si leggeva. Qui il lock compagno lo tiene il test (l'altra
    /// installazione), e la mutazione lo aspetta fino alla rinuncia.
    #[test]
    fn a_registry_update_waits_for_the_disk_outside_the_exclusive_hold() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 1).unwrap();

        let companion = dir.path().join(".vaults.json.lock");
        let other = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&companion)
            .expect("il file compagno si apre");
        other.lock().expect("l'altra installazione prende il lock");

        reg.inner.entries.forget_longest_hold();
        let started = std::time::Instant::now();
        reg.notes_opened(Utf8Path::new("/b"), 2).unwrap();
        let waited = started.elapsed();
        drop(other);

        assert!(
            waited >= std::time::Duration::from_secs(1),
            "la mutazione ha aspettato il lock dell'altra installazione ({waited:?})"
        );
        let longest = reg.inner.entries.longest_hold();
        assert!(
            longest < std::time::Duration::from_millis(250),
            "il registro è rimasto in prestito esclusivo {longest:?} su {waited:?} di attesa"
        );
        assert_eq!(reg.list().len(), 2, "la mutazione è arrivata in memoria");
        let (reopened, _) = VaultRegistry::open(&path);
        assert_eq!(reopened.handle().list().len(), 2, "e sul disco");
    }

    fn roots(entries: Vec<VaultEntry>) -> Vec<String> {
        entries.into_iter().map(|e| e.root).collect()
    }

    /// UX-1800: chi apre un vault non aspetta il disco del registro. Con il
    /// turno del disco tenuto (un `fsync` lungo, il lock di un'altra
    /// installazione) la via differita torna, la memoria ha già il vault e il
    /// disco lo riceve appena il turno si libera.
    #[test]
    fn a_deferred_open_returns_before_the_disk_and_reaches_it_after() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 1).unwrap();

        let turn = reg.hold_disk_turn();
        reg.notes_opened_deferred(Utf8Path::new("/b"), 2).unwrap();
        assert_eq!(
            roots(reg.list()),
            ["/b", "/a"],
            "la memoria ha già l'apertura"
        );
        let (on_disk, _) = VaultRegistry::open(&path);
        assert_eq!(
            roots(on_disk.handle().list()),
            ["/a"],
            "il disco non ancora"
        );

        drop(turn);
        reg.flush();
        let (on_disk, _) = VaultRegistry::open(&path);
        assert_eq!(
            roots(on_disk.handle().list()),
            ["/b", "/a"],
            "dopo il flush il disco ha l'apertura"
        );
    }

    /// Due chiusure insieme: la seconda trova la coda vuota mentre l'ultima
    /// scrittura è ancora sul disco, e la aspetta lo stesso.
    #[test]
    fn flush_waits_for_a_write_that_already_left_the_queue() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();

        let turn = reg.hold_disk_turn();
        let (done, finished) = std::sync::mpsc::channel();
        let flushing = {
            let reg = reg.clone();
            std::thread::spawn(move || {
                reg.flush();
                done.send(()).unwrap();
            })
        };
        assert!(
            finished
                .recv_timeout(std::time::Duration::from_millis(200))
                .is_err(),
            "il flush non torna con una scrittura in corso"
        );
        drop(turn);
        flushing.join().unwrap();
        finished.recv().unwrap();
    }

    /// Un altro gesto che scrive mentre due aperture aspettano il thread non le
    /// copre con il suo elenco fuso, e le aperture arrivano sul disco.
    #[test]
    fn another_gesture_does_not_hide_a_pending_open() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        reg.notes_opened(Utf8Path::new("/a"), 1).unwrap();

        // Il turno tenuto ferma il thread delle annotazioni prima del file, e
        // il gesto concorrente si mette in fila dietro.
        let turn = reg.hold_disk_turn();
        reg.notes_opened_deferred(Utf8Path::new("/b"), 2).unwrap();
        reg.notes_opened_deferred(Utf8Path::new("/c"), 3).unwrap();
        let favorite = {
            let reg = reg.clone();
            std::thread::spawn(move || reg.set_favorite(Utf8Path::new("/a"), true))
        };
        drop(turn);
        favorite.join().unwrap().unwrap();
        let listed = roots(reg.list());
        assert!(
            listed.contains(&"/b".to_string()) && listed.contains(&"/c".to_string()),
            "le aperture restano in memoria: {listed:?}"
        );

        reg.flush();
        let (on_disk, _) = VaultRegistry::open(&path);
        let entries = on_disk.handle().list();
        let opened = |root: &str| {
            entries
                .iter()
                .find(|e| e.root == root)
                .map(|e| e.last_opened)
        };
        assert_eq!(opened("/b"), Some(2));
        assert_eq!(opened("/c"), Some(3));
        assert!(entries.iter().any(|e| e.root == "/a" && e.favorite));
    }

    /// Dimenticare un vault la cui apertura aspetta ancora il thread toglie
    /// anche l'apertura: il thread non lo riscrive dopo il `forget`.
    #[test]
    fn forgetting_drops_a_pending_open() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();

        let turn = reg.hold_disk_turn();
        reg.notes_opened_deferred(Utf8Path::new("/b"), 2).unwrap();
        let forgetting = {
            let reg = reg.clone();
            std::thread::spawn(move || reg.forget(&[Utf8PathBuf::from("/b")]))
        };
        drop(turn);
        forgetting.join().unwrap().unwrap();
        reg.flush();

        assert!(reg.list().is_empty(), "in memoria non c'è più");
        let (on_disk, _) = VaultRegistry::open(&path);
        assert!(
            on_disk.handle().list().is_empty(),
            "e il disco non lo riscrive"
        );
    }

    /// Chiudere il registro subito dopo un'apertura non la perde.
    #[test]
    fn shutdown_writes_the_pending_opens_first() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = Utf8PathBuf::from_path_buf(dir.path().join("vaults.json")).unwrap();
        let (owner, _warning) = VaultRegistry::open(&path);
        let reg = owner.handle();
        let turn = reg.hold_disk_turn();
        reg.notes_opened_deferred(Utf8Path::new("/b"), 2).unwrap();
        drop(turn);
        owner.shutdown();
        let (on_disk, _) = VaultRegistry::open(&path);
        assert_eq!(roots(on_disk.handle().list()), ["/b"]);
    }
}
