//! Il **buffer di crash**: `.fub/drafts/`, ciò che l'utente ha scritto e non ha
//! ancora salvato (§15.2).
//!
//! # Di chi è questo dato, e perché non è del kernel
//!
//! Il buffer sporco è della **shell**: il kernel non sa cosa l'utente sta
//! battendo, e non deve saperlo — l'editor sta di là apposta, e far attraversare
//! il confine a ogni tasto premuto sarebbe il disegno che
//! [`crate::journal`] rifiuta all'altro capo (*un comando entra da qui, una
//! battuta di tastiera no*). Ciò che il kernel possiede è il **posto**: dove
//! quei byte finiscono, con quale classe, con quale disciplina di scrittura, e
//! chi li ritrova alla riapertura.
//!
//! La riga è quindi netta e vale la pena scriverla, perché è la tensione che
//! questa voce portava con sé (la roadmap la dichiarava *kernel*, e metà del
//! lavoro è di shell): **la shell decide quando una bozza esiste, il kernel
//! decide cosa vuol dire tenerla**.
//!
//! # Perché non basta il journal
//!
//! Perché sono le **due pile** della
//! [0045](../../../docs/decisions/0190-sessioni-documento-e-undo.md), e il journal lo
//! dice già di sé: là dentro ci sta ciò che il kernel *ha fatto* al vault, cioè
//! mutazioni concluse, con il loro inverso. Una bozza è l'opposto in tutti e tre
//! i modi: non è successo niente al vault, non c'è nessun inverso da conservare,
//! e ciò che va tenuto è esattamente la cosa che il journal ha deciso di **non**
//! tenere — il testo. Un registro delle mutazioni che si portasse dietro i
//! buffer sarebbe il vault scritto una seconda volta accanto a sé.
//!
//! E non basta nemmeno il versioning, per la ragione per cui non basta al
//! journal: è un componente spegnibile, alimentato dagli eventi, e fotografa ciò
//! che è stato **salvato** — cioè tutto tranne il caso che questo modulo esiste
//! per coprire.
//!
//! # La classe, e perché sta in `.fub/` e non in `.fub/data/`
//!
//! Una bozza è **lavoro dell'utente che non esiste da nessun'altra parte**: se
//! la si butta, quel testo non c'è più e non si ricostruisce da niente. Per la
//! [0048](../../../docs/decisions/0188-identita-path-e-rename.md) la profondità
//! dichiara la classe, e questa è la classe autorevole — la stessa del
//! registro, un livello sopra i derivati. Metterla sotto `data/` avrebbe voluto
//! dire dichiarare buttabile ciò che è precisamente l'unica copia.
//!
//! Per la stessa ragione **non** sta nello stato di vista
//! ([0037](../../../docs/decisions/0189-ipc-sottile-e-tipizzato.md)): quello è il
//! *dove eri rimasto* — scroll, tab attiva, sezioni collassate —, sta nella
//! cartella di configurazione della macchina e si può cancellare senza perdere
//! niente. Una bozza che vivesse là dentro sarebbe testo dell'utente in un
//! contenitore dichiaratamente buttabile, e — peggio — non viaggerebbe col
//! vault: chi apre l'archivio dall'altro computer non ritroverebbe ciò che aveva
//! scritto. La riga di [0086](0086-una-cronologia-e-la-sua-porta.md) letta
//! all'incontrario: *lì* la proprietà che decideva era che il dato **non**
//! viaggia, qui è che deve viaggiare.
//!
//! # Un file per bozza, e non un file solo
//!
//! Perché ogni scrittura è di **una** bozza, e un file unico avrebbe fatto della
//! salvataggio automatico di una nota un aggiornamento di un documento
//! condiviso — cioè l'errore che la
//! [0066](../../../docs/decisions/0195-versioni-indipendenti.md)
//! ha appena finito di togliere, riportato dentro dalla porta di servizio. Con
//! un file per bozza ogni salvataggio è una **scrittura**, e
//! [`VaultStorage::write`] la fa atomica per costruzione: chi rilegge dopo un
//! crash trova la bozza di prima o quella nuova, mai mezza. È anche ciò che
//! rende il costo proporzionale: si riscrive la nota che si sta battendo, non
//! tutte quelle aperte.
//!
//! Il nome del file è il documento **codificato**, con la stessa funzione dello
//! spazio per-documento ([`fub_abi::rules::doc_data::encode`]), e per la stessa
//! ragione: la codifica è **reversibile**, quindi di ogni file si sa quale nota
//! nomina. Con un'impronta al suo posto la lettura alla riapertura sarebbe
//! impossibile — nessuno saprebbe più a quale documento offrire il recupero.
//!
//! # Cosa NON fa questo modulo
//!
//! **Non decide se recuperare.** Legge le bozze e dice, per ognuna, se il file
//! sotto è ancora quello su cui la bozza era nata ([`Draft::base`]): il
//! confronto lo fa chi la mostra, perché *tenere il mio testo o quello sul
//! disco* è una domanda che si fa a una persona, non un ramo di un `if` nel
//! kernel. È lo stesso principio del §15.7 — la verità non si rifiuta di
//! aprire, si apre dicendo cosa ha trovato.
//!
//! **Non raccoglie.** Lo spazio per-documento ([`crate::docdata`]) si potava da
//! sé perché quei dati non hanno senso senza il documento; una bozza ce l'ha
//! eccome anche quando il documento non c'è più — anzi è il caso in cui vale di
//! più, perché è rimasta l'unica copia. Una nota cancellata mentre una bozza era
//! aperta lascia una bozza **orfana**, che si mostra e si butta con un gesto,
//! non con uno sweep silenzioso: il criterio della
//! seduta 20 della vecchia roadmap è che un
//! dato autorevole non si perde in silenzio, e qui il dato autorevole è il
//! testo.

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::edit::Revision;
use fub_abi::model::DocId;
use fub_abi::rules::doc_data::{decode, encode};
use fub_abi::rules::path_policy::MAX_SEGMENT_BYTES;
use serde::{Deserialize, Serialize};

use crate::poison::Shelter;
use crate::storage::{fitting, head, is_shortened, VaultStorage};
use crate::vault::FUB_DIR;
use fub_abi::schema::SchemaVersion;

/// La versione di schema di **una bozza** (§15.3).
///
/// In testa al record e non in testa a un file di indice, perché ogni bozza è un
/// file suo: la versione dopo che non riconoscesse questo formato salta *quella*
/// bozza e legge le altre, invece di perdere l'elenco intero.
pub const SCHEMA_VERSION: SchemaVersion = SchemaVersion::new(1);

/// Il nome della cartella dentro [`FUB_DIR`].
const DIR: &str = "drafts";

/// L'estensione dei file di bozza. C'è perché quella cartella la guarderà anche
/// un umano con un file manager aperto, e un file senza estensione in mezzo a un
/// recupero dati è la cosa che non si apre per paura.
const EXT: &str = "json";

/// La cartella delle bozze di un vault.
pub fn drafts_dir(root: &Utf8Path) -> Utf8PathBuf {
    root.join(FUB_DIR).join(DIR)
}

/// Il testo che l'utente ha scritto e non ha salvato.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Draft {
    /// La versione di schema di **questa** bozza.
    pub v: SchemaVersion,
    /// Di quale documento è la bozza. Per una nota che non è mai stata salvata è
    /// il nome che avrebbe: un documento che non esiste ancora sul disco.
    ///
    /// **Quale file, lo dice il nome del file; questo campo può solo
    /// precisarlo** (difetto 0169). I due erano due sorgenti per lo stesso
    /// fatto, e due sorgenti che si possono contraddire non sono un secondo
    /// parere: sono una copia che può restare indietro, ed è ciò che restava
    /// dopo una migrazione interrotta — un record che rivendica una nota che
    /// non esiste più. Il nome è la codifica reversibile dell'id
    /// ([`encode`]), quindi la risposta ce l'ha già; ciò che il nome **non**
    /// ha è il caso, là dove il supporto non lo distingue (0165), ed è
    /// esattamente ciò che questo campo aggiunge. [`Drafts::read`] tiene il
    /// campo quando nomina lo **stesso file** in cui la bozza sta, e il nome
    /// quando ne nomina un altro: precisare sì, contraddire no.
    pub doc: DocId,
    /// Millisecondi UNIX dell'ultima volta che questa bozza è stata scritta.
    pub at: u64,
    /// La revisione del **file** nel momento in cui questo buffer ha cominciato
    /// a discostarsene, cioè la base su cui l'utente stava scrivendo.
    ///
    /// `None` vuol dire *non lo so*, non *non c'era nessun file*: chi tiene un
    /// buffer non sempre ha in mano l'impronta da cui è partito. È la
    /// distinzione che decide cosa si può offrire al recupero — con una base si
    /// può dire *il file è cambiato sotto*, senza si possono solo mostrare i due
    /// testi e lasciar scegliere.
    pub base: Option<Revision>,
    /// La revisione che il salvataggio **in volo** quando la bozza è stata
    /// scritta produrrà, se va a segno: la bozza discende da quel testo, non
    /// soltanto da `base` (IMP-1801).
    ///
    /// La shell scrive le bozze senza aspettare il salvataggio (#485), quindi
    /// una bozza scritta mentre il file si sta scrivendo porta la base di
    /// prima. Se l'app si chiude dopo che il file è sul disco ma prima che la
    /// bozza dopo arrivi, al recupero la base non è più quella del file, e il
    /// testo sembrerebbe in conflitto con un cambio che è dell'utente stesso.
    /// Con questo campo [`Drafts::base_on_disk`] riconosce il file già scritto
    /// e la bozza si riapplica sulla revisione giusta.
    ///
    /// Campo aggiunto senza cambiare [`SCHEMA_VERSION`]: assente vuol dire
    /// «nessun salvataggio in volo», cioè ciò che ogni bozza scritta prima
    /// diceva già; e una versione che non lo conosce lo ignora e usa `base`,
    /// come prima. Non si scrive quando è vuoto, così i record senza
    /// salvataggio in volo restano byte per byte quelli di sempre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saving: Option<Revision>,
    /// Il testo del buffer.
    pub text: String,
}

/// Ciò che una lettura delle bozze ha trovato, **e ciò che non ha letto**.
///
/// La stessa forma di [`JournalRead`](crate::journal::JournalRead) e per la stessa
/// ragione: chi legge deve poter dire che la sua vista è parziale invece di
/// crederla intera. Qui pesa di più che altrove — una bozza che non si legge è
/// testo dell'utente perduto, e mostrarne tre quando ce n'erano quattro sarebbe
/// la perdita silenziosa che la seduta 20 vieta.
#[derive(Debug, Default)]
pub struct DraftRead {
    /// Le bozze, dalla più recente alla più vecchia.
    pub drafts: Vec<Draft>,
    /// Quanti file non si sono letti: illeggibili, non parsabili, o di una
    /// versione di schema che non si conosce.
    pub pruned: usize,
}

/// Le bozze di un vault.
pub(crate) struct Drafts {
    /// La radice del vault: i file dei documenti, per [`Drafts::base_on_disk`].
    root: Utf8PathBuf,
    dir: Utf8PathBuf,
    storage: Arc<dyn VaultStorage>,
    /// Le mutazioni delle bozze una alla volta. La shell scrive le bozze
    /// **senza** il turno di scrittura del workspace (#485: una bozza non
    /// aspetta il salvataggio lento che deve coprire), mentre la rinomina le
    /// migra sotto quel turno: senza questo lucchetto una bozza potrebbe
    /// infilarsi fra la riscrittura del record e lo spostamento del nome (il
    /// ramo della maiuscola), ed essere sovrascritta dal record vecchio. Una
    /// bozza che arriva a migrazione finita resta sotto il suo id, come prima.
    /// Lo si tiene solo sul supporto delle bozze, mai attraverso codice esterno.
    /// Un lucchetto che si riprende ([`Shelter`]): non protegge uno stato in
    /// memoria, e il supporto è atomico per file, quindi una mutazione morta a
    /// metà non vale la perdita della bozza dopo.
    mutating: Shelter<()>,
}

/// La porta delle bozze di un vault, staccata dal workspace (#485).
///
/// Le bozze non toccano lo stato del workspace — né l'anagrafe, né gli
/// indici, né gli eventi — quindi la shell le scrive e le butta senza il turno
/// di scrittura: una bozza parte anche mentre un salvataggio lento tiene il
/// turno, ed è l'unica copia del testo battuto nel frattempo. Le mutazioni
/// restano in fila fra loro e con le migrazioni della rinomina (il lucchetto di
/// [`Drafts`]).
#[derive(Clone)]
pub struct DraftPort {
    drafts: Arc<Drafts>,
    clock: Arc<dyn crate::time::Clock>,
}

impl DraftPort {
    pub(crate) fn new(drafts: Arc<Drafts>, clock: Arc<dyn crate::time::Clock>) -> Self {
        DraftPort { drafts, clock }
    }

    /// Scrive (o riscrive) la bozza di un documento: vedi
    /// [`crate::workspace::Workspace::save_draft`].
    ///
    /// `saving` è la revisione che un salvataggio in volo produrrà (vedi
    /// [`Draft::saving`]); `None` quando non ce n'è uno.
    pub fn save(
        &self,
        doc: &DocId,
        text: &str,
        base: Option<Revision>,
        saving: Option<Revision>,
    ) -> std::io::Result<()> {
        self.drafts
            .save_with(doc, text, base, saving, self.clock.now_unix_millis())
    }

    /// Butta la bozza di un documento: vedi
    /// [`crate::workspace::Workspace::discard_draft`].
    pub fn discard(&self, doc: &DocId) -> std::io::Result<()> {
        self.drafts.discard(doc)
    }

    /// La bozza di un documento, se c'è, con la base che il file dice adesso
    /// ([`Drafts::base_on_disk`]), come la dà l'elenco delle bozze. Un file
    /// che non si legge è un errore, non un'assenza.
    pub fn get(&self, doc: &DocId) -> std::io::Result<Option<Draft>> {
        Ok(self.drafts.get(doc)?.map(|draft| Draft {
            base: self.drafts.base_on_disk(&draft),
            ..draft
        }))
    }

    /// Sposta a parte la bozza `seen` di `doc`, sotto un nome di recupero, quando
    /// il suo testo non si sa leggere (un pacchetto rotto, una versione più
    /// nuova): resta intatta fra le bozze orfane, per chi la sa leggere, e non
    /// si offre più a questo documento. Torna il documento del nome nuovo.
    ///
    /// Si sposta soltanto se al posto c'è ancora `seen`: una bozza scritta nel
    /// frattempo è testo nuovo, che si legge, e resta dov'è (`None`).
    pub fn set_aside(&self, doc: &DocId, seen: &Draft) -> std::io::Result<Option<DocId>> {
        self.drafts.set_aside(doc, seen)
    }
}

impl Drafts {
    pub(crate) fn open(root: &Utf8Path, storage: Arc<dyn VaultStorage>) -> Self {
        Drafts {
            root: root.to_owned(),
            dir: drafts_dir(root),
            storage,
            mutating: Shelter::new(()),
        }
    }

    /// Dove stanno, per chi deve dire *su cosa* la lettura è fallita.
    pub(crate) fn dir(&self) -> &Utf8Path {
        &self.dir
    }

    /// Il file di una bozza.
    ///
    /// Un path che codificato non sta in un nome di file si accorcia, con
    /// un'impronta: quel nome non dice più di quale nota è la bozza, e lo dice
    /// il record ([`NamedAfter::Shortened`]).
    fn path(&self, doc: &DocId) -> Utf8PathBuf {
        let encoded = encode(doc.as_str());
        let name = fitting(&encoded, 1 + EXT.len());
        self.dir.join(format!("{name}.{EXT}"))
    }

    /// Prima che la bozza in `file` prenda il nome di `doc`: se quel nome è
    /// accorciato, il record dice già `doc`.
    ///
    /// Si scrive **prima** della mossa. Fra le due un guasto lascia il file
    /// dov'era: col nome intero vale il nome, con quello accorciato la bozza si
    /// offre sotto `doc`, e il testo c'è in ogni caso. Un record che non si sa
    /// leggere non si tocca.
    fn name_inside(&self, file: &Utf8Path, doc: &DocId) -> std::io::Result<()> {
        if !matches!(
            self.path(doc).file_name().and_then(named_after),
            Some(NamedAfter::Shortened)
        ) {
            return Ok(());
        }
        let bytes = crate::error::optional(self.storage.read(file))?;
        let Some(mut draft) = bytes.and_then(|bytes| readable(&bytes)) else {
            return Ok(());
        };
        if draft.doc == *doc {
            return Ok(());
        }
        draft.doc = doc.clone();
        let bytes = serde_json::to_vec(&draft).map_err(std::io::Error::other)?;
        self.storage.write(file, &bytes).map(|_| ())
    }

    /// Scrive (o riscrive) la bozza di un documento.
    ///
    /// Passa da [`VaultStorage::write`], quindi è atomica: è la ragione per cui
    /// questo modulo non ha una riga di `std::fs` dentro. Un buffer di crash che
    /// si scrivesse da sé sarebbe un **secondo modo di essere durevoli** accanto
    /// a quello che il §15.2 ha appena finito di rendere unico — e il primo
    /// posto in cui si scoprirebbe che è meno durevole è un crash.
    ///
    /// # Un record che non si legge non si sovrascrive
    ///
    /// Al posto della bozza può esserci un file che questa versione non sa
    /// interpretare: uno schema più recente, scritto da un Fub più nuovo sullo
    /// stesso vault, o un record rotto. [`Drafts::read`] lo conta fra i non
    /// letti e non lo offre, quindi chi lo sovrascrivesse cancellerebbe testo
    /// che nessuno ha mai visto. Prima di scrivere lo si sposta sotto un
    /// **nome di recupero** ([`Drafts::recovery_name`]), con i suoi byte
    /// intatti: la versione che lo sa leggere lo ritrova come bozza orfana. Il
    /// controllo e la scrittura stanno sotto lo stesso lucchetto
    /// ([`VaultStorage::update`]), così un record che compare fra i due non
    /// passa inosservato.
    pub(crate) fn save(
        &self,
        doc: &DocId,
        text: &str,
        base: Option<Revision>,
        at: u64,
    ) -> std::io::Result<()> {
        self.save_with(doc, text, base, None, at)
    }

    /// [`Drafts::save`] con la revisione del salvataggio in volo
    /// ([`Draft::saving`]).
    pub(crate) fn save_with(
        &self,
        doc: &DocId,
        text: &str,
        base: Option<Revision>,
        saving: Option<Revision>,
        at: u64,
    ) -> std::io::Result<()> {
        let draft = Draft {
            v: SCHEMA_VERSION,
            doc: doc.clone(),
            at,
            base,
            saving,
            text: text.to_string(),
        };
        let bytes = serde_json::to_vec(&draft).map_err(std::io::Error::other)?;
        let path = self.path(doc);
        let _mutating = self.mutating.acquire();
        // Ogni giro che non scrive ha spostato un record estraneo, che non
        // torna: il ciclo finisce quando al posto non ce n'è più nessuno.
        loop {
            let mut foreign = false;
            self.storage.update(&path, &mut |current| {
                if current.is_some_and(|old| readable(old).is_none()) {
                    foreign = true;
                    return Ok(None);
                }
                Ok(Some(bytes.clone()))
            })?;
            if !foreign {
                return Ok(());
            }
            self.recovery_name(doc, &path)?;
        }
    }

    /// La base da cui la bozza discende **adesso**, guardando il file.
    ///
    /// Di solito è [`Draft::base`]. Se la bozza è stata scritta durante un
    /// salvataggio ([`Draft::saving`]) e il file sul disco ha proprio la
    /// revisione che quel salvataggio doveva produrre, il salvataggio è andato a
    /// segno prima che l'app si chiudesse: la bozza discende dal file di adesso,
    /// e la base è quella. Ogni altro caso — il file non c'è, non si legge, ha
    /// un'altra impronta — tiene la base scritta: nel dubbio vale ciò che la
    /// bozza diceva già, e un cambio vero resta un conflitto.
    ///
    /// Legge il file soltanto per le bozze col campo, cioè quelle che un crash
    /// ha lasciato a metà di un salvataggio: poche, e mai a ogni battuta.
    pub(crate) fn base_on_disk(&self, draft: &Draft) -> Option<Revision> {
        let Some(saving) = draft.saving.as_ref() else {
            return draft.base.clone();
        };
        if fub_abi::rules::path_policy::fenced(draft.doc.as_str()).is_err() {
            return draft.base.clone();
        }
        let path = self.root.join(draft.doc.as_str());
        match crate::vault::fingerprint_of(self.storage.as_ref(), &path) {
            Ok(on_disk) if on_disk == *saving => Some(on_disk),
            _ => draft.base.clone(),
        }
    }

    /// Butta la bozza di un documento. Non c'era: non è un errore — chi salva
    /// una nota che non era sporca chiede di buttare una bozza che non esiste, e
    /// pretendere che il chiamante lo sappia prima vorrebbe dire una lettura per
    /// ogni salvataggio.
    ///
    /// «Non c'era» lo dice soltanto un `NotFound` del supporto: chiederlo a
    /// `exists` voleva dire leggere ogni errore come un'assenza, e rispondere
    /// «fatto» lasciando la bozza dov'era.
    ///
    /// **Si butta soltanto una bozza che questa versione sa leggere.** Un record
    /// di schema sconosciuto o rotto non è la bozza che la shell chiede di
    /// buttare: non gliel'abbiamo mai offerta, e la shell chiede lo scarto
    /// dopo ogni salvataggio riuscito. Resta dov'è, al nome giusto per la
    /// versione che lo sa leggere. Lettura e rimozione non sono una sola
    /// operazione: un secondo Fub che riscrivesse il file in mezzo lo tiene
    /// fuori il lock dello scrittore del vault, preso dall'host all'apertura.
    pub(crate) fn discard(&self, doc: &DocId) -> std::io::Result<()> {
        let path = self.path(doc);
        let _mutating = self.mutating.acquire();
        if crate::error::optional(self.storage.stat(&path))?.is_none() {
            return Ok(());
        }
        let Some(bytes) = crate::error::optional(self.storage.read(&path))? else {
            return Ok(());
        };
        if readable(&bytes).is_none() {
            return Ok(());
        }
        match self.storage.remove(&path) {
            Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }

    /// Tutte le bozze, dalla più recente.
    ///
    /// La cartella che **non c'è** è il caso normale — nessuno ha mai avuto un
    /// buffer sporco — e un file rotto in mezzo si conta in
    /// [`Bozze::pruned`] invece di fermare la lettura degli altri.
    ///
    /// **Una cartella che non si legge non è una cartella senza bozze**, e
    /// prima lo era: un `list` fallito per permessi o per I/O faceva sparire in
    /// silenzio dalla vista il lavoro non salvato dell'utente, e il salvataggio
    /// successivo ci scriveva sopra convinto che non ci fosse niente. Qui il
    /// posto in cui questo testo vive è l'unica copia al mondo, quindi il
    /// guasto risale e chi ha chiesto lo vede.
    pub(crate) fn read(&self) -> std::io::Result<DraftRead> {
        let mut drafts = DraftRead::default();
        let Some(entries) = crate::error::optional(self.storage.list(&self.dir))? else {
            return Ok(drafts);
        };
        for entry in entries {
            if !entry.stat.is_file() {
                continue;
            }
            // Il nome dice già di quale documento è: se non lo dice, il file non
            // è nostro e non lo si conta fra le bozze perdute.
            let Some(whose) = entry.path.file_name().and_then(named_after) else {
                continue;
            };
            let parsed = self
                .storage
                .read(&entry.path)
                .ok()
                .and_then(|bytes| readable(&bytes))
                // Il record **precisa** il nome, non lo contraddice (vedi
                // [`Draft::doc`]): se dice un id che è lo stesso file, vale lui
                // — è il caso della maiuscola su un supporto che non la
                // distingue —, se ne dice un altro vale dove la bozza sta.
                .map(|d| match whose {
                    NamedAfter::Doc(whose)
                        if !self.storage.same_file(&self.path(&d.doc), &entry.path) =>
                    {
                        Draft { doc: whose, ..d }
                    }
                    _ => d,
                });
            match parsed {
                Some(draft) => drafts.drafts.push(draft),
                None => drafts.pruned += 1,
            }
        }
        // Dalla più recente: è l'ordine in cui si offre un recupero, perché la
        // bozza di dieci secondi fa è quella su cui l'utente era.
        drafts.drafts.sort_by_key(|d| std::cmp::Reverse(d.at));
        Ok(drafts)
    }

    /// La bozza di un documento, se c'è — e un errore se non si è potuto
    /// guardare.
    ///
    /// La stessa regola di [`Drafts::read`], al singolare: il file assente è
    /// `None`, un file che non si legge è un guasto. Chi la chiama è
    /// [`Drafts::migrate`], che su un `None` sposta soltanto il file: leggere un
    /// permesso negato come «non c'era nessuna bozza» le farebbe portare a
    /// destinazione un record che dice ancora il nome vecchio.
    pub(crate) fn get(&self, doc: &DocId) -> std::io::Result<Option<Draft>> {
        let bytes = crate::error::optional(self.storage.read(&self.path(doc)))?;
        Ok(bytes.and_then(|bytes| readable(&bytes)))
    }

    /// Vedi [`DraftPort::set_aside`]. Il confronto e la mossa stanno sotto lo
    /// stesso turno delle scritture di bozza.
    pub(crate) fn set_aside(&self, doc: &DocId, seen: &Draft) -> std::io::Result<Option<DocId>> {
        let path = self.path(doc);
        let _mutating = self.mutating.acquire();
        let Some(bytes) = crate::error::optional(self.storage.read(&path))? else {
            return Ok(None);
        };
        // `base` si confronta col record com'è scritto, non con quella che
        // il file dice adesso.
        match readable(&bytes) {
            Some(current) if current.at == seen.at && current.text == seen.text => {}
            _ => return Ok(None),
        }
        self.recovery_name(doc, &path).map(|(_, doc)| Some(doc))
    }

    /// Segue una rinomina: la bozza di `from` diventa la bozza di `to`.
    ///
    /// Esiste per la ragione per cui esiste [`crate::docdata`]: senza, una nota
    /// rinominata mentre il suo buffer era sporco lascerebbe una bozza sotto un
    /// nome che nessuno visita più — cioè testo dell'utente perso in silenzio,
    /// che è precisamente ciò che questo modulo esiste per impedire.
    /// **La destinazione non si sovrascrive**, e questa è l'unica delle tre
    /// migrazioni che se lo deve dire da sé. Le altre due si affidano alla
    /// garanzia di `migrate_side_data` — «il `to` è libero, perché il rename
    /// rifiuta un documento che esiste» — ma quella garanzia parla di
    /// **documenti**, e una bozza può esserci senza che il documento ci sia: è
    /// il caso di una nota mai salvata, cioè esattamente quella la cui bozza è
    /// l'unica copia al mondo. Rinominare `appunti.md` in `idee.md` mentre
    /// `idee.md` è una nota mai salvata e ancora sporca passava il controllo
    /// dell'anagrafe — il documento non c'è — e cancellava il testo.
    ///
    /// Trovandola occupata la bozza di `to` non si tocca — è il testo non
    /// salvato di un'identità diversa — e quella di `from` non resta sotto
    /// l'id morto, dove nessun recupero la cercherebbe: prende un **nome di
    /// recupero** libero ([`Drafts::recovery_name`]), che decodifica in un
    /// documento che non esiste, e [`Drafts::read`] la elenca fra le bozze
    /// **orfane** — l'unica forma che un recupero ritrova. Due bozze vive in
    /// due posti sono un disordine; una sola, sotto una chiave che nessuno
    /// visita, non si ripara e non si vede.
    ///
    /// # «Occupata» è una domanda sul file, non sul nome
    ///
    /// Perché la rinomina che corregge una maiuscola — `nota.md` → `Nota.md` —
    /// dove il supporto non distingue il caso porta le due bozze **allo stesso
    /// file**: la destinazione occupata *è* la sorgente, e chiedere solo
    /// `exists` faceva fallire ogni correzione di maiuscola lasciando la bozza
    /// orfana sotto la chiave vecchia mentre il documento si era mosso (0165).
    /// La domanda giusta la fa [`VaultStorage::same_file`], e chi la risponde è
    /// il supporto.
    ///
    /// # Due file: una mossa sola
    ///
    /// È la riga del ripristino dal cestino, e per la stessa ragione: *non è un
    /// `write` seguito da un `remove`, quella forma ha un istante in cui la
    /// nota sta in due posti, e un guasto lì dentro ce la lascia*. Qui la
    /// migrazione aggiornava anche il campo `doc` del record, quindi erano due
    /// mutazioni in fila e una `remove` fallita lasciava **due bozze per un
    /// documento solo** — che nessuno riconcilia, perché questo modulo
    /// dichiara di non raccogliere apposta (difetto 0169). La seconda
    /// mutazione non serviva: di quale file è la bozza lo dice il nome del
    /// file, e chi legge lo ricava da lì ([`Draft::doc`]). Resta una mossa
    /// sola — `rename_no_replace`, che o è avvenuta o non è avvenuta, e non
    /// sovrascrive mai una destinazione comparsa nel frattempo.
    ///
    /// # Lo stesso file: prima il record, poi il nome
    ///
    /// Il ramo della maiuscola non può ridursi a una mossa, e per una ragione
    /// che è la stessa di sopra letta al contrario: lì il nome sul disco **non
    /// cambia** — il supporto non distingue il caso — quindi il caso nuovo può
    /// dirlo solo il record, ed è per questo che quel campo esiste ancora. Ciò
    /// che si può scegliere è l'ordine, e l'ordine giusto è scrivere il record
    /// dentro il file che c'è e spostare il nome dopo: una `write` fallita non
    /// ha mosso niente, e una `rename` fallita lascia il record già giusto sul
    /// file che c'è. Prima era il verso opposto, e in mezzo c'era il secondo
    /// stato a metà della voce — la bozza al nome nuovo con dentro scritto
    /// quello vecchio.
    pub(crate) fn migrate(&self, from: &DocId, to: &DocId) -> std::io::Result<()> {
        self.migrate_tracked(from, to).map(|_| ())
    }

    /// [`migrate`](Self::migrate) che dice **che cosa ha fatto**: chi deve
    /// disfare la mossa disfa soltanto quella, e non una migrazione al
    /// contrario che prenderebbe la bozza di chi occupava già il nome.
    pub(crate) fn migrate_tracked(&self, from: &DocId, to: &DocId) -> std::io::Result<DraftMove> {
        let old = self.path(from);
        let new = self.path(to);
        let _mutating = self.mutating.acquire();
        // Soltanto un «non c'è» del supporto vuol dire «niente da migrare»:
        // ogni altro errore lascerebbe la bozza sotto l'id morto con un Ok.
        if crate::error::optional(self.storage.stat(&old))?.is_none() {
            return Ok(DraftMove::Untouched);
        }
        if !self.storage.same_file(&old, &new) {
            // La destinazione non si sovrascrive, mai: se ha già una bozza sua
            // — o un concorrente gliene posa una fra qui e la mossa — quella
            // di `from` prende un nome di recupero libero
            // ([`Drafts::recovery_name`]), e la lettura la elenca come
            // bozza orfana. La verifica e la mossa sono una sola operazione:
            // `rename_no_replace`, e non `exists` seguito da `rename` — fra i
            // due non c'è un concorrente che possa farsi sovrascrivere.
            //
            // Il record si riscrive soltanto se il posto è libero: se non lo è,
            // il nome che gli serve è quello di recupero.
            if crate::error::optional(self.storage.stat(&new))?.is_none() {
                self.name_inside(&old, to)?;
            }
            return match self.storage.rename_no_replace(&old, &new) {
                Ok(()) => Ok(DraftMove::Moved),
                Err(and) if and.kind() == std::io::ErrorKind::AlreadyExists => {
                    Ok(DraftMove::Recovered(self.recovery_name(from, &old)?.0))
                }
                Err(and) => Err(and),
            };
        }
        let Some(mut draft) = self.get(from)? else {
            self.storage.rename(&old, &new)?;
            return Ok(DraftMove::Moved);
        };
        draft.doc = to.clone();
        let bytes = serde_json::to_vec(&draft).map_err(std::io::Error::other)?;
        self.storage.write(&old, &bytes)?;
        self.storage.rename(&old, &new)?;
        Ok(DraftMove::Moved)
    }

    /// La bozza di `doc` prende un nome di recupero: la nota non c'è più, il
    /// suo nome è di un'altra, e il testo mai salvato non si offre su quella.
    pub(crate) fn make_way(&self, doc: &DocId) -> std::io::Result<Option<Utf8PathBuf>> {
        let path = self.path(doc);
        let _mutating = self.mutating.acquire();
        crate::error::optional(self.storage.stat(&path))?
            .map(|_| self.recovery_name(doc, &path).map(|(path, _)| path))
            .transpose()
    }

    /// Disfa ciò che [`migrate_tracked`](Self::migrate_tracked) ha fatto da
    /// `from` a `to`. Non tocca nient'altro: la bozza che `to` aveva già resta
    /// sua, e se `from` non ne aveva una non se ne prende una.
    pub(crate) fn undo_move(
        &self,
        from: &DocId,
        to: &DocId,
        moved: &DraftMove,
    ) -> std::io::Result<()> {
        match moved {
            DraftMove::Untouched => Ok(()),
            DraftMove::Moved => self.migrate(to, from),
            DraftMove::Recovered(recovery) => {
                let old = self.path(from);
                let _mutating = self.mutating.acquire();
                self.name_inside(recovery, from)?;
                match self.storage.rename_no_replace(recovery, &old) {
                    Ok(()) => Ok(()),
                    // `from` ha ricevuto una bozza nuova nel frattempo: quella
                    // di prima torna sotto un nome di recupero, mai sopra.
                    Err(and) if and.kind() == std::io::ErrorKind::AlreadyExists => {
                        self.recovery_name(from, recovery).map(|_| ())
                    }
                    Err(and) => Err(and),
                }
            }
        }
    }

    /// Sposta il file di bozza sotto un **nome di recupero** libero, e torna
    /// il percorso del nome nuovo.
    ///
    /// La destinazione ha già una bozza sua — o un concorrente gliene ha posata
    /// una nel frattempo — e nessuna delle due si sovrascrive: il testo che non
    /// può atterrare prende `{stelo}~recovery`, e se preso
    /// `{stelo}~recovery-2`, e così via. Il nome decodifica in un documento che
    /// non esiste, quindi [`Drafts::read`] lo elenca come bozza **orfana**,
    /// l'unica forma che un recupero ritrova. Ogni candidato si prova con
    /// [`VaultStorage::rename_no_replace`] — la creazione e il rifiuto sono una
    /// sola operazione: non c'è un `exists` che guarda e una `rename` che
    /// arriva dopo, e fra le due un concorrente non può occupare il nome.
    ///
    /// **L'estensione del documento si conserva**: `prima.md` diventa
    /// `prima~recovery.md`, non `prima.md~recovery`. Il nome di recupero è un
    /// documento che un domani si può salvare — e un documento senza
    /// estensione riconosciuta il registro dei formati non sa né salvarlo né
    /// renderlo — quindi l'estensione è la sua, l'ultima, e senza estensione
    /// resta `prima~recovery`. Estensione e forma restano quelle di ogni
    /// bozza: un nome che [`named_after`] non riconoscesse sarebbe
    /// testo che nessuno sa leggere.
    ///
    /// Torna anche il documento di quel nome. Uno stelo che col suffisso
    /// passerebbe il limite di un nome di file perde la fine: il recupero deve
    /// poterne fare una nota.
    fn recovery_name(&self, from: &DocId, old: &Utf8Path) -> std::io::Result<(Utf8PathBuf, DocId)> {
        let folder = old.parent().ok_or_else(|| {
            std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "il file di bozza non sta in una cartella",
            )
        })?;
        // Lo stelo resta com'è, `~recovery` si attacca davanti all'estensione.
        // Un nome senza punti — o con il punto in testa o in coda — non ha
        // estensione da conservare, e il suffisso va in fondo al nome.
        // Il punto si cerca nel solo nome: quello di una cartella non lo è.
        let start = from.as_str().rfind('/').map_or(0, |slash| slash + 1);
        let (folders, name) = from.as_str().split_at(start);
        let (stem, extension) = match name.rsplit_once('.') {
            Some((s, and)) if !s.is_empty() && !and.is_empty() => (s, Some(and)),
            _ => (name, None),
        };
        for n in 1u64.. {
            let mut tail = match n {
                1 => "~recovery".to_owned(),
                _ => format!("~recovery-{n}"),
            };
            if let Some(ext) = extension {
                tail = format!("{tail}.{ext}");
            }
            let room = MAX_SEGMENT_BYTES.saturating_sub(tail.len());
            let candidate = DocId::new(format!("{folders}{}{tail}", head(stem, room)));
            let name = self.path(&candidate);
            let path = folder.join(name.file_name().unwrap_or_default());
            // Un nome già preso non si prova: riscrivere il record per poi
            // lasciarlo dov'è sarebbe una scrittura a vuoto.
            if crate::error::optional(self.storage.stat(&path))?.is_some() {
                continue;
            }
            self.name_inside(old, &candidate)?;
            match self.storage.rename_no_replace(old, &path) {
                Ok(()) => return Ok((path, candidate)),
                Err(and) if and.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(and) => return Err(and),
            }
        }
        unreachable!("i nomi di recupero non finiscono: a ogni giro l'encode è diverso")
    }
}

/// Ciò che una migrazione di bozza ha davvero fatto.
#[derive(Debug)]
pub(crate) enum DraftMove {
    /// La sorgente non aveva una bozza: nessuna mossa.
    Untouched,
    /// La bozza di `from` ora sta sotto `to`.
    Moved,
    /// `to` aveva già una bozza sua: quella di `from` sta sotto questo nome di
    /// recupero.
    Recovered(Utf8PathBuf),
}

/// La bozza in questi byte, se è una che questa versione sa leggere: JSON
/// valido e lo schema di [`SCHEMA_VERSION`]. Tutto il resto è un record
/// **estraneo**, che non si offre e non si tocca.
fn readable(bytes: &[u8]) -> Option<Draft> {
    serde_json::from_slice::<Draft>(bytes)
        .ok()
        .filter(|d| d.v == SCHEMA_VERSION)
}

/// Di quale documento è la bozza che si chiama così — e `None` se quel nome non
/// è il nome di una bozza.
///
/// Le due domande sono una sola perché hanno una sola risposta: il nome è la
/// codifica del documento ([`encode`]), quindi «è una bozza» vuol dire
/// esattamente «da qui esce un documento». Tenerle separate voleva dire
/// decodificare due volte, e dare a chi legge la possibilità di fare la prima
/// senza la seconda — che è come il campo dentro il record poteva restare
/// indietro rispetto al nome del file (difetto 0169).
///
/// Fa eccezione il nome accorciato ([`Drafts::path`]): l'encode non lascia mai
/// un `~` nudo, quindi la sua coda non si confonde con quella di una nota.
fn named_after(name: &str) -> Option<NamedAfter> {
    let stem = name.strip_suffix(&format!(".{EXT}"))?;
    if stem.is_empty() {
        return None;
    }
    if is_shortened(stem) {
        return Some(NamedAfter::Shortened);
    }
    let doc = decode(stem);
    (!doc.is_empty()).then(|| NamedAfter::Doc(DocId::new(doc)))
}

/// Che cosa dice il nome di un file di bozza.
enum NamedAfter {
    /// Il documento, per intero: vale più del record.
    Doc(DocId),
    /// Che è una bozza e basta: il documento lo dice il record.
    Shortened,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{DirEntry, MemStorage, Merge, Stat};
    use std::io;

    /// Un supporto che non lascia togliere niente: è il modo di fermare una
    /// migrazione **fra** le sue mutazioni, se ne ha più di una.
    struct NoDelete(MemStorage);

    impl VaultStorage for NoDelete {
        fn read(&self, path: &Utf8Path) -> io::Result<Vec<u8>> {
            self.0.read(path)
        }
        fn write(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
            self.0.write(path, bytes)
        }
        fn update(&self, path: &Utf8Path, merge_entries: Merge<'_>) -> io::Result<()> {
            self.0.update(path, merge_entries)
        }
        fn append(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<()> {
            self.0.append(path, bytes)
        }
        fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
            self.0.rename(from, to)
        }
        fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
            self.0.rename_no_replace(from, to)
        }
        fn remove(&self, _path: &Utf8Path) -> io::Result<()> {
            Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "il supporto non fa cancellare",
            ))
        }
        fn list(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
            self.0.list(dir)
        }
        fn stat(&self, path: &Utf8Path) -> io::Result<Stat> {
            self.0.stat(path)
        }
        fn remove_empty_dir(&self, dir: &Utf8Path) -> io::Result<()> {
            self.0.remove_empty_dir(dir)
        }
    }

    /// Un supporto che sa leggere, scrivere e spostare ma non sa dire di un
    /// path se c'è.
    struct StatFails(MemStorage);

    impl VaultStorage for StatFails {
        fn read(&self, path: &Utf8Path) -> io::Result<Vec<u8>> {
            self.0.read(path)
        }
        fn write(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
            self.0.write(path, bytes)
        }
        fn update(&self, path: &Utf8Path, merge_entries: Merge<'_>) -> io::Result<()> {
            self.0.update(path, merge_entries)
        }
        fn append(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<()> {
            self.0.append(path, bytes)
        }
        fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
            self.0.rename(from, to)
        }
        fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
            self.0.rename_no_replace(from, to)
        }
        fn remove(&self, path: &Utf8Path) -> io::Result<()> {
            self.0.remove(path)
        }
        fn list(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
            self.0.list(dir)
        }
        fn stat(&self, _path: &Utf8Path) -> io::Result<Stat> {
            Err(io::Error::other("il disco non risponde"))
        }
        fn remove_empty_dir(&self, dir: &Utf8Path) -> io::Result<()> {
            self.0.remove_empty_dir(dir)
        }
    }

    /// Una bozza di cui il supporto non sa dire se c'è **non è una bozza che
    /// non c'è**. `exists` rispondeva «no» a ogni errore: la rinomina lasciava
    /// la bozza sotto l'id morto dicendo «fatto», e scartarla diceva «fatto»
    /// senza toglierla — una bozza vecchia che tornava a proporsi.
    #[test]
    fn a_draft_the_support_cannot_stat_is_not_a_missing_draft() {
        let d = Drafts::open(
            Utf8Path::new("/vault"),
            Arc::new(StatFails(MemStorage::new())) as Arc<dyn VaultStorage>,
        );
        d.save(&doc("a.md"), "il mio testo", None, 10).unwrap();

        assert!(
            d.migrate(&doc("a.md"), &doc("b.md")).is_err(),
            "a draft left under the dead id was reported as migrated"
        );
        assert_eq!(d.get(&doc("a.md")).unwrap().unwrap().text, "il mio testo");

        assert!(
            d.discard(&doc("a.md")).is_err(),
            "a discard that removed nothing was reported as done"
        );
        assert!(d.get(&doc("a.md")).unwrap().is_some());
    }

    /// 0169 — **una migrazione a metà lasciava due bozze per un documento
    /// solo**, e nessuno le riconciliava: questo modulo dichiara di non
    /// raccogliere, apposta.
    ///
    /// Il supporto rifiuta la `remove`, cioè ferma la migrazione dopo che il
    /// record nuovo è già stato scritto — che è tutto ciò che serve quando le
    /// mutazioni sono due. Con una sola non c'è un «dopo» in cui fermarsi.
    #[test]
    fn a_draft_that_follows_the_rename_not_is_duplicates_if_the_support_stumbles() {
        let d = Drafts::open(
            Utf8Path::new("/vault"),
            Arc::new(NoDelete(MemStorage::new())) as Arc<dyn VaultStorage>,
        );
        d.save(&doc("a.md"), "il mio testo", None, 10).unwrap();

        let _ = d.migrate(&doc("a.md"), &doc("b.md"));

        let drafts = d.read().unwrap();
        assert_eq!(
            drafts.drafts.len(),
            1,
            "a note has one draft only, and two copies of the same text under \
             two names are a recovery that asks the user which of the two \
             is theirs: {:?}",
            drafts.drafts.iter().map(|d| &d.doc).collect::<Vec<_>>()
        );
        assert_eq!(
            drafts.drafts[0].doc,
            doc("b.md"),
            "and it is at the new name"
        );
        assert_eq!(drafts.drafts[0].text, "il mio testo");
    }

    /// 0169, l'altra metà — **di chi è una bozza lo dice dove sta**, non cosa
    /// c'è scritto dentro il record.
    ///
    /// È la configurazione che restava dall'altro verso della migrazione
    /// interrotta: il file al nome nuovo, il campo fermo a quello vecchio, cioè
    /// una bozza che dice di appartenere a una nota che non esiste più.
    #[test]
    fn of_who_and_a_draft_the_says_where_is() {
        let storage = Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>;
        let d = Drafts::open(Utf8Path::new("/vault"), storage.clone());
        d.save(&doc("a.md"), "il mio testo", None, 10).unwrap();

        let dir = drafts_dir(Utf8Path::new("/vault"));
        storage
            .rename(
                &dir.join(format!("{}.{EXT}", encode("a.md"))),
                &dir.join(format!("{}.{EXT}", encode("b.md"))),
            )
            .unwrap();

        let drafts = d.read().unwrap();
        assert_eq!(
            drafts.drafts[0].doc,
            doc("b.md"),
            "the record would say `a.md`, which is a note that is not there: \
             whoever offers recovery would offer it for the wrong document"
        );
    }

    fn drafts() -> Drafts {
        Drafts::open(
            Utf8Path::new("/vault"),
            Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>,
        )
    }

    fn doc(s: &str) -> DocId {
        DocId::new(s)
    }

    /// Una nota in fondo a molte cartelle: codificata non sta in un nome solo.
    fn deep(name: &str) -> DocId {
        doc(&format!(
            "{}{name}",
            "una cartella dal nome lungo/".repeat(12)
        ))
    }

    /// Ogni file di bozza ha un nome che un disco accetta.
    fn names_fit(d: &Drafts) {
        for entry in d.storage.list(&d.dir).unwrap() {
            let name = entry.path.file_name().unwrap();
            assert!(name.len() <= MAX_SEGMENT_BYTES, "{name}");
        }
    }

    #[test]
    fn a_note_with_a_very_long_path_has_its_draft() {
        let d = drafts();
        d.save(&deep("a.md"), "uno", None, 10).unwrap();
        d.save(&deep("b.md"), "due", None, 20).unwrap();
        names_fit(&d);
        let read = d.read().unwrap();
        let docs: Vec<_> = read.drafts.iter().map(|d| d.doc.clone()).collect();
        assert_eq!(docs, [deep("b.md"), deep("a.md")]);
        assert_eq!(d.get(&deep("a.md")).unwrap().unwrap().text, "uno");
        d.discard(&deep("a.md")).unwrap();
        assert_eq!(d.read().unwrap().drafts.len(), 1);
    }

    #[test]
    fn a_draft_follows_a_rename_to_and_from_a_very_long_path() {
        let d = drafts();
        d.save(&doc("a.md"), "mio", None, 10).unwrap();
        for (from, to) in [
            (doc("a.md"), deep("b.md")),
            (deep("b.md"), deep("c.md")),
            (deep("c.md"), doc("d.md")),
        ] {
            d.migrate(&from, &to).unwrap();
            names_fit(&d);
            let read = d.read().unwrap();
            assert_eq!(read.drafts.len(), 1);
            assert_eq!(read.drafts[0].doc, to);
            assert!(d.get(&from).unwrap().is_none());
        }
    }

    #[test]
    fn a_long_draft_that_finds_its_place_taken_is_still_recovered() {
        let d = drafts();
        let long = format!("cartella/{}.md", "è".repeat(120));
        for from in [deep("a.md"), doc(&long)] {
            d.save(&from, "mio", None, 10).unwrap();
            d.save(&deep("b.md"), "suo", None, 20).unwrap();
            let moved = d.migrate_tracked(&from, &deep("b.md")).unwrap();
            names_fit(&d);
            let read = d.read().unwrap();
            assert_eq!(read.drafts.len(), 2);
            let mine = read.drafts.iter().find(|d| d.text == "mio").unwrap();
            assert!(mine.doc.as_str().ends_with("~recovery.md"), "{}", mine.doc);
            let name = mine.doc.as_str().rsplit('/').next().unwrap();
            assert!(name.len() <= MAX_SEGMENT_BYTES);

            d.undo_move(&from, &deep("b.md"), &moved).unwrap();
            assert_eq!(d.get(&from).unwrap().unwrap().doc, from);
            assert_eq!(d.get(&deep("b.md")).unwrap().unwrap().text, "suo");
            d.discard(&from).unwrap();
        }
    }

    #[test]
    fn a_draft_is_writes_and_is_rereads() {
        let d = drafts();
        d.save(&doc("note/a.md"), "ciao", None, 10).unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(drafts.pruned, 0);
        assert_eq!(drafts.drafts.len(), 1);
        assert_eq!(drafts.drafts[0].text, "ciao");
        assert_eq!(drafts.drafts[0].doc, doc("note/a.md"));
    }

    #[test]
    fn the_document_survives_to_the_encoding_of_the_name() {
        // La proprietà che rende possibile il recupero: di ogni file si sa quale
        // nota nomina, anche quando il nome porta `/` e caratteri ostili.
        let d = drafts();
        let id = doc("cartella/sotto cartella/nota con spazi.md");
        d.save(&id, "x", None, 1).unwrap();
        assert_eq!(d.read().unwrap().drafts[0].doc, id);
        assert_eq!(d.get(&id).unwrap().unwrap().text, "x");
    }

    #[test]
    fn the_more_recent_becomes_first() {
        let d = drafts();
        d.save(&doc("a.md"), "vecchia", None, 1).unwrap();
        d.save(&doc("b.md"), "nuova", None, 99).unwrap();
        let drafts = d.read().unwrap().drafts;
        assert_eq!(drafts[0].doc, doc("b.md"));
    }

    #[test]
    fn rewrite_not_accumulates() {
        let d = drafts();
        d.save(&doc("a.md"), "uno", None, 1).unwrap();
        d.save(&doc("a.md"), "due", None, 2).unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(drafts.drafts.len(), 1);
        assert_eq!(drafts.drafts[0].text, "due");
    }

    #[test]
    fn discard_a_draft_that_not_c_and_not_and_a_error() {
        let d = drafts();
        assert!(d.discard(&doc("mai-esistita.md")).is_ok());
    }

    #[test]
    fn the_base_distinguishes_a_new_note_from_an_old_one() {
        let d = drafts();
        d.save(&doc("nuova.md"), "x", None, 1).unwrap();
        d.save(&doc("vecchia.md"), "y", Some(Revision::of("prima")), 2)
            .unwrap();
        let drafts = d.read().unwrap();
        let new = drafts.drafts.iter().find(|b| b.doc == doc("nuova.md"));
        let old = drafts.drafts.iter().find(|b| b.doc == doc("vecchia.md"));
        assert!(new.unwrap().base.is_none());
        assert_eq!(old.unwrap().base, Some(Revision::of("prima")));
    }

    #[test]
    fn a_draft_follows_the_rename() {
        let d = drafts();
        d.save(&doc("prima.md"), "testo", None, 1).unwrap();
        d.migrate(&doc("prima.md"), &doc("dopo.md")).unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(drafts.drafts.len(), 1);
        // Non basta che il file si sia spostato: il record deve dire il nome
        // nuovo, o la bozza rivendicherebbe una nota che non è la sua.
        assert_eq!(drafts.drafts[0].doc, doc("dopo.md"));
        assert_eq!(drafts.drafts[0].text, "testo");
    }

    #[test]
    fn a_rename_not_buries_the_draft_that_finds() {
        // Il caso che la garanzia dell'anagrafe non copre: `dopo.md` non è un
        // documento — non lo è mai stato — quindi il rename passa, e la bozza
        // che sta lì sotto è l'unica copia di ciò che qualcuno ha scritto.
        let d = drafts();
        d.save(&doc("prima.md"), "il testo che si sposta", None, 1)
            .unwrap();
        d.save(&doc("dopo.md"), "il testo che non esiste altrove", None, 2)
            .unwrap();

        d.migrate(&doc("prima.md"), &doc("dopo.md")).unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(
            drafts.drafts.len(),
            2,
            "neither of them was lost, and no text exists twice: \
             {:?}",
            drafts.drafts.iter().map(|b| &b.doc).collect::<Vec<_>>()
        );
        let text = |id: &str| {
            drafts
                .drafts
                .iter()
                .find(|b| b.doc == doc(id))
                .map(|b| b.text.as_str())
        };
        assert_eq!(text("dopo.md"), Some("il testo che non esiste altrove"));
        assert_eq!(
            text("prima~recovery.md"),
            Some("il testo che si sposta"),
            "and the one that could not land on the destination takes a \
             recovery name — the document extension preserved — which decodes \
             to a document that does not exist: the draft is read back as \
             orphan, and a recovery finds it"
        );
        assert!(
            text("prima.md").is_none(),
            "under the dead id nothing remains"
        );
    }

    #[test]
    fn a_recovery_name_already_taken_does_not_stop_the_migration() {
        // Il primo nome di recupero può essere già occupato — da un'altra
        // rinomina in collisione, o da una bozza orfana che c'era prima — e il
        // giro dopo deve trovarne un altro, non fallire.
        let d = drafts();
        d.save(&doc("prima.md"), "il testo che si sposta", None, 1)
            .unwrap();
        d.save(
            &doc("dopo.md"),
            "la destinazione che ha già una bozza",
            None,
            2,
        )
        .unwrap();
        d.save(
            &doc("prima~recovery.md"),
            "un recupero che c'era già",
            None,
            3,
        )
        .unwrap();

        d.migrate(&doc("prima.md"), &doc("dopo.md")).unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(
            drafts.drafts.len(),
            3,
            "no text is lost and none is duplicated"
        );
        let text = |id: &str| {
            drafts
                .drafts
                .iter()
                .find(|b| b.doc == doc(id))
                .map(|b| b.text.as_str())
        };
        assert_eq!(
            text("dopo.md"),
            Some("la destinazione che ha già una bozza")
        );
        assert_eq!(text("prima~recovery.md"), Some("un recupero che c'era già"));
        assert_eq!(
            text("prima~recovery-2.md"),
            Some("il testo che si sposta"),
            "the free recovery name is the second in the family"
        );
    }

    #[test]
    fn a_version_of_schema_unknown_is_counts_instead_of_disappear() {
        let d = drafts();
        let storage = Arc::clone(&d.storage);
        storage
            .write(
                &d.dir.join(format!("{}.{EXT}", encode("futura.md"))),
                br#"{"v":9999,"doc":"futura.md","at":1,"base":null,"text":"x"}"#,
            )
            .unwrap();
        let drafts = d.read().unwrap();
        assert!(drafts.drafts.is_empty());
        assert_eq!(drafts.pruned, 1, "the reader must know it did not read");
    }

    #[test]
    fn a_file_broken_not_stops_the_other() {
        let d = drafts();
        d.save(&doc("buona.md"), "ok", None, 5).unwrap();
        Arc::clone(&d.storage)
            .write(
                &d.dir.join(format!("{}.{EXT}", encode("rotta.md"))),
                b"{ nz",
            )
            .unwrap();
        let drafts = d.read().unwrap();
        assert_eq!(drafts.drafts.len(), 1);
        assert_eq!(drafts.pruned, 1);
    }

    /// IMP-1801: la bozza scritta durante un salvataggio dice quale revisione
    /// quel salvataggio produrrà. Col file già sul disco la bozza discende da
    /// lì; con un file diverso (mai scritto, o cambiato da fuori) vale la base
    /// scritta, e un cambio vero resta un conflitto.
    #[test]
    fn a_draft_written_during_a_save_descends_from_the_file_that_landed() {
        let storage = Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>;
        let d = Drafts::open(Utf8Path::new("/vault"), storage.clone());
        let before = Revision::of("uno\n");
        let saving = Revision::of("uno due\n");
        d.save_with(
            &doc("Home.md"),
            "uno due tre\n",
            Some(before.clone()),
            Some(saving.clone()),
            1,
        )
        .unwrap();
        let draft = d.get(&doc("Home.md")).unwrap().unwrap();
        assert_eq!(draft.saving, Some(saving.clone()), "the field is kept");

        assert_eq!(d.base_on_disk(&draft), Some(before.clone()), "no file yet");
        storage
            .write(Utf8Path::new("/vault/Home.md"), b"uno\n")
            .unwrap();
        assert_eq!(
            d.base_on_disk(&draft),
            Some(before.clone()),
            "the save did not land"
        );
        storage
            .write(Utf8Path::new("/vault/Home.md"), b"uno due\n")
            .unwrap();
        assert_eq!(d.base_on_disk(&draft), Some(saving), "the save landed");
        storage
            .write(Utf8Path::new("/vault/Home.md"), b"da fuori\n")
            .unwrap();
        assert_eq!(d.base_on_disk(&draft), Some(before), "changed from outside");
    }

    /// Il campo è un'aggiunta allo schema 1: un record di prima, che non lo
    /// ha, si legge com'era; un record senza salvataggio in volo non lo scrive,
    /// e resta byte per byte quello che una versione di prima scriveva e legge.
    #[test]
    fn the_saving_field_is_compatible_both_ways() {
        let storage = Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>;
        let d = Drafts::open(Utf8Path::new("/vault"), storage.clone());
        let path = d.path(&doc("a.md"));
        let old = br#"{"v":1,"doc":"a.md","at":5,"base":"sha256:00","text":"vecchio"}"#;
        storage.write(&path, old).unwrap();
        let read = d.get(&doc("a.md")).unwrap().unwrap();
        assert_eq!(read.saving, None);
        assert_eq!(read.base, Some(Revision::new("sha256:00")));
        assert_eq!(d.base_on_disk(&read), read.base);

        d.save(&doc("a.md"), "vecchio", Some(Revision::new("sha256:00")), 5)
            .unwrap();
        assert_eq!(storage.read(&path).unwrap(), old.to_vec());

        d.save_with(
            &doc("a.md"),
            "nuovo",
            None,
            Some(Revision::new("sha256:11")),
            6,
        )
        .unwrap();
        let written: serde_json::Value =
            serde_json::from_slice(&storage.read(&path).unwrap()).unwrap();
        assert_eq!(written["saving"], "sha256:11");
        assert_eq!(written["v"], 1, "the schema version does not move");
    }

    /// Il punto nel nome di una cartella non è l'inizio di un'estensione.
    #[test]
    fn a_recovery_name_ignores_the_dots_of_the_folders() {
        for (from, to) in [
            ("v1.2/Appunti", "v1.2/Appunti~recovery"),
            ("v1.2/.nota", "v1.2/.nota~recovery"),
            ("v1.2/Appunti.md", "v1.2/Appunti~recovery.md"),
        ] {
            let storage = Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>;
            let d = Arc::new(Drafts::open(Utf8Path::new("/vault"), storage));
            let port = DraftPort::new(Arc::clone(&d), Arc::new(crate::time::SystemClock));
            port.save(&doc(from), "testo", None, None).unwrap();
            let seen = port.get(&doc(from)).unwrap().unwrap();
            let moved = port.set_aside(&doc(from), &seen).unwrap().unwrap();
            assert_eq!(moved.as_str(), to);
        }
    }

    /// Una bozza che non si sa leggere si sposta a parte e resta fra le
    /// orfane, intatta; una scritta nel frattempo non si tocca.
    #[test]
    fn a_draft_set_aside_stays_as_an_orphan() {
        let storage = Arc::new(MemStorage::new()) as Arc<dyn VaultStorage>;
        let d = Arc::new(Drafts::open(Utf8Path::new("/vault"), storage.clone()));
        struct Seven;
        impl crate::time::Clock for Seven {
            fn now_unix_millis(&self) -> u64 {
                7
            }
        }
        let port = DraftPort::new(Arc::clone(&d), Arc::new(Seven));
        let lettera = doc("Lettera.docx");
        assert!(port.get(&lettera).unwrap().is_none());
        port.save(&lettera, "rotto", Some(Revision::new("1")), None)
            .unwrap();
        let seen = port.get(&lettera).unwrap().unwrap();
        assert_eq!((seen.at, seen.text.as_str()), (7, "rotto"));

        let newer = Draft {
            text: "un altro".into(),
            ..seen.clone()
        };
        assert_eq!(
            port.set_aside(&lettera, &newer).unwrap(),
            None,
            "not the one seen"
        );
        assert!(port.get(&lettera).unwrap().is_some());

        let moved = port.set_aside(&lettera, &seen).unwrap().unwrap();
        assert_eq!(moved.as_str(), "Lettera~recovery.docx");
        assert!(
            port.get(&lettera).unwrap().is_none(),
            "no longer offered here"
        );
        let read = d.read().unwrap();
        assert_eq!(read.drafts.len(), 1);
        assert_eq!(read.drafts[0].doc, moved);
        assert_eq!(read.drafts[0].text, "rotto", "intact");
        assert_eq!(
            port.set_aside(&lettera, &seen).unwrap(),
            None,
            "nothing left"
        );
    }
}
