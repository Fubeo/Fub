//! Il motore del disegno sullo strato dei motori (`docs/architecture/motori.md`,
//! `docs/architecture/disegno.md`), come quello dei fogli in
//! `crates/fub-format-xlsx/src/motore.rs`.
//!
//! - [`MotoreDisegno`] è ciò che la prima apertura prepara: i caratteri del
//!   processo (`Servizi::caratteri`, dati dall'host) e il catalogo dei
//!   comandi del motore. Sta dietro un [`Pigro`]: iscriversi non lo
//!   costruisce, la prima apertura sì.
//! - [`Disegni`] è il motore come lo vede il processo: il `Pigro`, i servizi
//!   e il conto delle istanze aperte. Quello del processo
//!   ([`Disegni::processo`]) si iscrive in [`Motori::processo`] con lo spazio
//!   [`SPAZIO`] e l'estensione `svg`, una volta sola.
//! - [`Disegno`] è un'istanza: il testo tenuto, la copia nel motore, la
//!   sessione che fa i gesti. Tiene una [`Presa`]: quando cade l'ultima, le
//!   cache si svuotano e la memoria torna al sistema.
//!
//! Il motore del disegno non ha oggi cache raggiungibili da fuori che valga
//! contare: [`MotoreDisegno::byte`] è zero e svuotare rende la memoria al
//! sistema. Con la feature `completo`, [`Disegni`] tiene anche le famiglie
//! ([`crate::famiglie`]): nascono al loro primo comando, contano nei byte del
//! motore e si liberano con lui.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};

use fub_abi::{
    DrawingCommandInfo, DrawingCommandRequest, DrawingGesture, DrawingOpen, DrawingOutcome,
    DrawingRefusal, DrawingSync, DrawingSynced, PluginError, MAX_DRAWING_TEXT_BYTES,
};
use fub_motori::{rilascia_al_sistema, Caratteri, ErroreMotore, Motori, Pigro, Servizi, Voce};
use serde_json::Value;
use vectorcraft_doc::{Document, NodeId};

use crate::apertura::{importa, Copia, ErroreApertura};
use crate::differenza::{Differenza, Rifiuto};
use crate::gesti::{esito_vuoto, Banco};
use crate::sincronia::{Pronta, Sincronia, ATTESA_MASSIMA};

/// Lo spazio del disegno nel registro dei motori.
pub const SPAZIO: &str = "disegno";

/// Le estensioni dei file che il motore del disegno apre.
pub const ESTENSIONI: [&str; 1] = ["svg"];

/// Il motore del disegno: ciò che la prima apertura prepara.
pub struct MotoreDisegno {
    caratteri: Arc<Caratteri>,
}

impl MotoreDisegno {
    /// Confina il motore fuori dal disco ([`crate::disco::confina`]), prende
    /// i caratteri del processo e prepara il catalogo dei comandi del
    /// motore. Senza caratteri il motore non si costruisce: l'host li dà
    /// con `Servizi::fornisci_caratteri` prima della prima apertura. Se il
    /// processo ha già altre radici per i file, il motore non nasce.
    fn crea(servizi: &Arc<Servizi>) -> Result<MotoreDisegno, ErroreMotore> {
        crate::disco::confina().map_err(|e| ErroreMotore::creazione(e.to_string()))?;
        let caratteri = servizi.caratteri().ok_or_else(|| {
            ErroreMotore::creazione("il motore del disegno non ha i caratteri: l'host li dà con Servizi::fornisci_caratteri")
        })?;
        vectorcraft_engine::guard::catch_panic(vectorcraft_engine::command_specs).map_err(
            |panico| {
                ErroreMotore::creazione(format!("il catalogo dei comandi del disegno: {panico}"))
            },
        )?;
        dai_caratteri(&caratteri);
        Ok(MotoreDisegno { caratteri })
    }

    /// I caratteri con cui il motore è nato.
    pub fn caratteri(&self) -> &Arc<Caratteri> {
        &self.caratteri
    }

    /// I byte delle cache del motore: nessuna si vede da fuori.
    pub fn byte(&self) -> u64 {
        0
    }

    /// Svuota le cache e dice quanti byte se ne sono andati.
    pub fn svuota(&self) -> u64 {
        0
    }
}

/// Dà al motore le facce di Fub: la `FontDb` del motore è quella del
/// processo (`FontDb::global`, che usano la disposizione del testo, i colpi
/// sui testi e l'import), e le facce entrano lì prima di quelle che il motore
/// troverebbe da sé. Una faccia già data (la stessa famiglia, lo stile e la
/// versione) non si aggiunge due volte, quindi un motore che rinasce non le
/// ripete; zero facce lasciano il ripiego del motore.
fn dai_caratteri(caratteri: &Caratteri) {
    let db = vectorcraft_text::FontDb::global();
    for faccia in caratteri.facce() {
        // Una faccia che non si legge resta fuori: il testo usa il ripiego.
        let _ = vectorcraft_engine::guard::catch_panic(|| db.add_font(faccia.to_vec()));
    }
}

/// Il motore del disegno come lo vede il processo.
pub struct Disegni {
    pigro: Arc<Pigro<MotoreDisegno>>,
    servizi: Arc<Servizi>,
    aperte: AtomicUsize,
    /// Le famiglie del Completo, sugli stessi servizi.
    #[cfg(feature = "completo")]
    famiglie: Arc<crate::famiglie::Famiglie>,
    /// Vero se si eseguono anche le righe da fare della mappa (solo le
    /// prove: [`Disegni::filtra`]).
    #[cfg(feature = "completo")]
    tutte: std::sync::atomic::AtomicBool,
}

impl Disegni {
    /// Il motore del disegno del processo, sui servizi del processo e
    /// iscritto nel suo registro. La prima chiamata iscrive; nessuna
    /// costruisce il motore.
    pub fn processo() -> Arc<Disegni> {
        static PROCESSO: OnceLock<Arc<Disegni>> = OnceLock::new();
        Arc::clone(PROCESSO.get_or_init(|| {
            let disegni = Disegni::nuovi(Servizi::processo());
            // Fallisce solo se lo spazio o l'estensione sono già di un altro:
            // il motore funziona lo stesso, il registro non lo vede.
            let _ = disegni.iscrivi(&Motori::processo());
            disegni
        }))
    }

    /// Un motore del disegno separato da quello del processo, sui servizi
    /// dati (per le prove). Non lo iscrive e non lo costruisce.
    #[doc(hidden)]
    pub fn nuovi(servizi: Arc<Servizi>) -> Arc<Disegni> {
        Arc::new(Disegni {
            pigro: Arc::new(Pigro::nuovo(MotoreDisegno::crea)),
            #[cfg(feature = "completo")]
            famiglie: crate::famiglie::Famiglie::nuove(Arc::clone(&servizi)),
            #[cfg(feature = "completo")]
            tutte: std::sync::atomic::AtomicBool::new(false),
            servizi,
            aperte: AtomicUsize::new(0),
        })
    }

    /// Iscrive il motore in `motori` con lo spazio [`SPAZIO`] e le
    /// [`ESTENSIONI`].
    pub fn iscrivi(self: &Arc<Self>, motori: &Motori) -> Result<(), ErroreMotore> {
        motori.registra(SPAZIO, &ESTENSIONI, Arc::clone(self) as Arc<dyn Voce>)
    }

    /// I servizi su cui il motore nasce.
    pub fn servizi(&self) -> &Arc<Servizi> {
        &self.servizi
    }

    /// Il motore, costruito adesso se non c'è.
    pub fn motore(&self) -> Result<Arc<MotoreDisegno>, ErroreMotore> {
        self.pigro.prendi(&self.servizi)
    }

    /// Il motore se c'è già, senza costruirlo.
    pub fn se_acceso(&self) -> Option<Arc<MotoreDisegno>> {
        self.pigro.se_acceso()
    }

    /// Quante istanze sono aperte sul motore.
    pub fn aperte(&self) -> usize {
        self.aperte.load(Ordering::SeqCst)
    }

    /// Le famiglie del Completo.
    #[cfg(feature = "completo")]
    pub fn famiglie(&self) -> &Arc<crate::famiglie::Famiglie> {
        &self.famiglie
    }

    /// Quali righe della mappa si eseguono. [`crate::famiglie::Filtro::Tutte`]
    /// è una configurazione delle prove: l'IPC non la accende.
    #[cfg(feature = "completo")]
    #[doc(hidden)]
    pub fn filtra(&self, filtro: crate::famiglie::Filtro) {
        let tutte = filtro == crate::famiglie::Filtro::Tutte;
        self.tutte.store(tutte, Ordering::SeqCst);
    }

    #[cfg(feature = "completo")]
    fn filtro(&self) -> crate::famiglie::Filtro {
        if self.tutte.load(Ordering::SeqCst) {
            crate::famiglie::Filtro::Tutte
        } else {
            crate::famiglie::Filtro::Fatte
        }
    }

    /// Libera le famiglie nate; zero senza la feature `completo`.
    fn libera_le_famiglie(&self) -> u64 {
        #[cfg(feature = "completo")]
        {
            self.famiglie.libera_tutte()
        }
        #[cfg(not(feature = "completo"))]
        {
            0
        }
    }

    fn prendi(self: &Arc<Self>, motore: Arc<MotoreDisegno>) -> Presa {
        self.aperte.fetch_add(1, Ordering::SeqCst);
        Presa {
            disegni: Arc::clone(self),
            motore,
        }
    }

    /// L'ultima istanza si è chiusa: le cache si svuotano e la memoria torna
    /// al sistema. Il motore resta, finché il budget non lo libera.
    fn chiusa_l_ultima(&self, motore: &MotoreDisegno) {
        motore.svuota();
        self.libera_le_famiglie();
        self.servizi.memoria().rispetta();
        rilascia_al_sistema();
    }
}

impl Voce for Disegni {
    fn acceso(&self) -> bool {
        self.pigro.acceso()
    }

    /// Accende il motore in sottofondo con i **suoi** servizi.
    fn scalda(&self, _servizi: &Arc<Servizi>) {
        self.pigro.scalda(Arc::clone(&self.servizi));
    }

    fn svuota(&self) -> u64 {
        let reso = self.se_acceso().map_or(0, |motore| motore.svuota()) + self.libera_le_famiglie();
        rilascia_al_sistema();
        reso
    }

    /// Spegne il motore, e con lui le famiglie. Le istanze aperte tengono il
    /// loro: se ne va con l'ultima.
    fn libera(&self) -> bool {
        if let Some(motore) = self.se_acceso() {
            motore.svuota();
        }
        self.libera_le_famiglie();
        self.pigro.libera()
    }

    fn byte(&self) -> u64 {
        let famiglie = {
            #[cfg(feature = "completo")]
            {
                self.famiglie.byte()
            }
            #[cfg(not(feature = "completo"))]
            {
                0
            }
        };
        self.se_acceso().map_or(0, |motore| motore.byte()) + famiglie
    }
}

/// La presa di un'istanza aperta sul motore: tiene vivo il motore e conta
/// l'istanza.
pub(crate) struct Presa {
    disegni: Arc<Disegni>,
    motore: Arc<MotoreDisegno>,
}

impl Drop for Presa {
    fn drop(&mut self) {
        if self.disegni.aperte.fetch_sub(1, Ordering::SeqCst) == 1 {
            self.disegni.chiusa_l_ultima(&self.motore);
        }
    }
}

/// Il numero dell'ultima istanza aperta nel processo.
static ISTANZE: AtomicU64 = AtomicU64::new(0);

/// Un disegno aperto nel motore.
pub struct Disegno {
    istanza: String,
    sincronia: Sincronia,
    copia: Copia,
    banco: Banco,
    servizi: Arc<Servizi>,
    /// Le preferenze del motore che i comandi hanno cambiato e che l'host
    /// non ha ancora preso ([`Disegno::prendi_le_preferenze_cambiate`]).
    preferenze: crate::preferenze::CambioPreferenze,
    /// La lingua dei nomi che si danno a ciò che nasce ([`Disegno::parla`]).
    lingua: crate::lingua::Lingua,
    // Ultima: cade dopo la sessione, e con l'ultima istanza svuota le cache.
    _presa: Presa,
}

fn errore_di_apertura(e: ErroreApertura) -> PluginError {
    match e {
        ErroreApertura::Scena(_) => PluginError::BadArgs(e.to_string().into()),
        ErroreApertura::Panico(_) => PluginError::Internal(e.to_string().into()),
    }
}

impl Disegno {
    /// Apre `testo` (a capo LF, come lo tiene il client) nel motore del
    /// processo, alla revisione 0.
    pub fn apri(testo: &str) -> Result<(Disegno, DrawingOpen), PluginError> {
        Self::apri_con(&Disegni::processo(), testo)
    }

    /// [`Disegno::apri`] su un motore dato.
    pub fn apri_con(
        disegni: &Arc<Disegni>,
        testo: &str,
    ) -> Result<(Disegno, DrawingOpen), PluginError> {
        let (disegno, aperto, _) = Self::apri_con_preferenze(disegni, testo, &Default::default())?;
        Ok((disegno, aperto))
    }

    /// [`Disegno::apri_con`] con le preferenze del motore salvate in
    /// `draw.motore` ([`crate::preferenze::componi`]): una chiave che non
    /// vale si salta e torna fra gli avvisi, il disegno si apre lo stesso.
    pub fn apri_con_preferenze(
        disegni: &Arc<Disegni>,
        testo: &str,
        preferenze: &serde_json::Map<String, Value>,
    ) -> Result<(Disegno, DrawingOpen, Vec<String>), PluginError> {
        if testo.len() > MAX_DRAWING_TEXT_BYTES {
            return Err(PluginError::BadArgs(
                format!(
                    "il disegno ha {} byte, al più {MAX_DRAWING_TEXT_BYTES}",
                    testo.len()
                )
                .into(),
            ));
        }
        let motore = disegni
            .motore()
            .map_err(|e| PluginError::Internal(e.to_string().into()))?;
        let presa = disegni.prendi(motore);
        let servizi = Arc::clone(disegni.servizi());
        let mut copia = servizi
            .lavori()
            .installa(|| importa(testo, 0))
            .map_err(errore_di_apertura)?;
        let (prefs, avvisi) = crate::preferenze::componi(preferenze);
        let banco = Banco::nuovo(&mut copia, prefs).map_err(|panico| {
            PluginError::Internal(format!("il motore si è fermato: {panico}").into())
        })?;
        let istanza = format!("disegno-{}", ISTANZE.fetch_add(1, Ordering::Relaxed) + 1);
        let aperto = DrawingOpen {
            instance: istanza.clone(),
            revision: 0,
            mapped: copia.mappati(),
            unmapped: copia.non_mappati(),
            losses: crate::perdite::da_mandare(&copia.perdite),
        };
        aperto.validate()?;
        Ok((
            Disegno {
                istanza,
                sincronia: Sincronia::nuova(testo.to_string()),
                copia,
                banco,
                servizi,
                preferenze: Default::default(),
                lingua: Default::default(),
                _presa: presa,
            },
            aperto,
            avvisi,
        ))
    }

    /// La lingua di chi disegna: i livelli, le tavole e i campioni che nascono
    /// da qui in poi si chiamano così, e i rifiuti si dicono così ([`crate::frasi`]). I nomi già nel
    /// file non cambiano.
    pub fn parla(&mut self, lingua: crate::lingua::Lingua) {
        self.lingua = lingua;
        self.copia.mappa.lingua = lingua;
    }

    /// L'istanza, come la nomina il contratto.
    pub fn istanza(&self) -> &str {
        &self.istanza
    }

    /// La revisione del testo tenuto.
    pub fn revisione(&self) -> u64 {
        self.sincronia.revisione()
    }

    /// La revisione da cui viene la copia nel motore.
    pub fn revisione_importata(&self) -> u64 {
        self.copia.revisione
    }

    /// Il testo tenuto.
    pub fn testo(&self) -> &str {
        self.sincronia.testo()
    }

    /// Quanti elementi il motore sa modificare e quanti no, nella copia.
    pub fn conti(&self) -> (u32, u32) {
        (self.copia.mappati(), self.copia.non_mappati())
    }

    /// Applica un `sync` al testo tenuto; la copia si reimporta in
    /// sottofondo.
    pub fn sincronizza(&mut self, sync: DrawingSync) -> Result<DrawingSynced, PluginError> {
        self.sincronia.applica(&sync, self.servizi.lavori())
    }

    /// Aspetta che la copia sia alla revisione del testo, fino a `massimo`;
    /// `Err` con il rifiuto per un gesto a `revisione`.
    fn pronta(
        &mut self,
        revisione: u64,
        massimo: std::time::Duration,
    ) -> Result<(), DrawingRefusal> {
        match self
            .sincronia
            .pronta(revisione, self.copia.revisione, massimo)?
        {
            Pronta::Gia => Ok(()),
            Pronta::Nuova(mut copia) => {
                if let Err(motivo) = self.banco.installa(&mut copia) {
                    self.sincronia.non_installata(motivo);
                    return Err(DrawingRefusal::Unsupported);
                }
                self.copia = *copia;
                self.copia.mappa.lingua = self.lingua;
                self.sincronia.installata();
                Ok(())
            }
        }
    }

    /// Aspetta il reimport della revisione tenuta (per le prove e per chi
    /// vuole i conti nuovi): vero se la copia è alla revisione del testo.
    pub fn aspetta_il_reimport(&mut self, massimo: std::time::Duration) -> bool {
        let revisione = self.sincronia.revisione();
        self.pronta(revisione, massimo).is_ok()
    }

    /// Se un gesto è cominciato e non è finito: un trascinamento, o un
    /// tracciato aperto che aspetta il suo `commit`.
    pub fn a_meta(&self) -> bool {
        self.banco.in_corso.is_some()
    }

    /// Un pezzo di gesto. Un gesto a una revisione diversa da quella del
    /// testo è `stale`; se il reimport non è finito lo aspetta.
    pub fn gesto(&mut self, gesto: DrawingGesture) -> Result<DrawingOutcome, PluginError> {
        gesto.validate()?;
        if let Err(rifiuto) = self.pronta(gesto.revision, ATTESA_MASSIMA) {
            if gesto.phase != fub_abi::DrawingPhase::Cancel || rifiuto != DrawingRefusal::Stale {
                return Ok(rifiutato(gesto.revision, rifiuto));
            }
        }
        let mut esito = self.banco.gesto(&self.copia, &gesto);
        crate::frasi::perdite(self.lingua, &mut esito.losses);
        esito.validate()?;
        Ok(esito)
    }

    /// I comandi del disegno sulla selezione, accesi o spenti sulla copia di
    /// adesso ([`crate::comandi`]): i tre di K5 e, con la feature
    /// `completo`, le righe «fatto» della mappa ([`crate::famiglie`]).
    pub fn comandi(&self, selezione: &[String]) -> Vec<DrawingCommandInfo> {
        #[allow(unused_mut)]
        let mut comandi = crate::comandi::elenco(&self.copia, selezione);
        #[cfg(feature = "completo")]
        comandi.extend(crate::famiglie::elenco(&self.copia, selezione));
        // Riseleziona ripete l'ultimo comando di selezione del banco: senza, è spento col
        // suo perché (il rifiuto `empty` non dice niente).
        if self.banco.ultimo_di_selezione.is_none() {
            for info in comandi
                .iter_mut()
                .filter(|i| i.id == "disegno.select.reselect")
            {
                info.enabled = false;
                info.disabled_reason = Some(fub_abi::DrawingDisabledReason::Other {
                    text: "Prima scegli un comando di selezione, per esempio Uguale o Oggetto."
                        .into(),
                });
            }
        }
        crate::frasi::comandi(self.lingua, &mut comandi);
        comandi
    }

    /// Un comando sulla selezione ([`crate::comandi`]): un valore che non
    /// vale è `BadArgs`, un id che il motore non serve `unsupported`.
    ///
    /// Le preferenze del motore che il comando cambia (`prefs.set`, le
    /// opzioni di uno strumento, i preset di una famiglia) restano per i
    /// gesti che vengono e si mettono da parte per l'host
    /// ([`Disegno::prendi_le_preferenze_cambiate`]).
    pub fn comando(
        &mut self,
        richiesta: DrawingCommandRequest,
    ) -> Result<DrawingOutcome, PluginError> {
        if e_preferenza(&richiesta.id) && !richiesta.preview {
            // Un gesto lasciato a metà si annulla.
            if self.banco.in_corso.is_some() {
                self.banco.ripristina(&self.copia);
            }
            self.banco.preferenze_del_disegno();
        }
        // Un comando che arriva a metà di un gesto vede le preferenze del disegno, non quelle del
        // gesto; se il gesto resta vivo (lo stato e le opzioni di uno strumento) le ritrova.
        let del_gesto = self
            .banco
            .in_corso
            .is_some()
            .then(|| self.banco.sessione.prefs.clone());
        if del_gesto.is_some() {
            self.banco.preferenze_del_disegno();
        }
        let prima = crate::preferenze::json_di(&self.banco.sessione.prefs);
        let esito = self.comando_e_basta(richiesta);
        let dopo = crate::preferenze::json_di(&self.banco.sessione.prefs);
        let cambi = crate::preferenze::differenza(&prima, &dopo);
        if prima != dopo {
            self.banco.prefs = crate::preferenze::con(&self.banco.prefs, &cambi);
            self.preferenze.aggiungi(&prima, &dopo);
        }
        if let Some(prefs) = del_gesto.filter(|_| self.banco.in_corso.is_some()) {
            self.banco.sessione.prefs = crate::preferenze::con(&prefs, &cambi);
        }
        crate::frasi::esito(self.lingua, esito)
    }

    /// Le preferenze del motore che i comandi hanno cambiato dall'ultima
    /// volta, chiave per chiave: l'host le salva in `draw.motore`.
    pub fn prendi_le_preferenze_cambiate(&mut self) -> crate::preferenze::CambioPreferenze {
        std::mem::take(&mut self.preferenze)
    }

    /// Rimette queste preferenze del motore (i valori di prima di un cambio
    /// che l'host non è riuscito a salvare): l'istanza torna a ciò che
    /// `draw.motore` dice ancora.
    pub fn rimetti_le_preferenze(&mut self, valori: &serde_json::Map<String, Value>) {
        if valori.is_empty() {
            return;
        }
        self.banco.prefs = crate::preferenze::con(&self.banco.prefs, valori);
        let prefs = crate::preferenze::con(&self.banco.sessione.prefs, valori);
        let sessione = &mut self.banco.sessione;
        if vectorcraft_engine::guard::catch_panic(|| sessione.apply_prefs(prefs)).is_err() {
            self.banco.ripristina(&self.copia);
        }
    }

    /// Le preferenze del motore della sessione, senza le cartelle.
    pub fn preferenze(&self) -> serde_json::Map<String, Value> {
        crate::preferenze::json_di(&self.banco.sessione.prefs)
    }

    /// `prefs.get`, `prefs.set`, `prefs.reset` e `prefs.list` sulle
    /// preferenze del disegno (non su quelle che uno strumento di K5 ha
    /// cambiato per il suo gesto). Non toccano il documento: non aspettano
    /// la copia, e la lettura torna senza le cartelle.
    fn preferenza(
        &mut self,
        id: &str,
        richiesta: &DrawingCommandRequest,
    ) -> Result<DrawingOutcome, PluginError> {
        if richiesta.preview {
            return Ok(rifiutato(richiesta.revision, DrawingRefusal::NoPreview));
        }
        // [`Disegno::comando`] ha già rimesso le preferenze del disegno.
        let sessione = &mut self.banco.sessione;
        let valore = richiesta.value.clone();
        let fatto = vectorcraft_engine::guard::catch_panic(|| sessione.execute(id, &valore));
        // `unitsGeneral` cambia anche le unità del documento: il documento
        // resta quello della copia (le unità di un disegno sono nel file).
        if id == "prefs.set" {
            self.banco.ripristina(&self.copia);
        }
        let lettura = match fatto {
            Ok(Ok(lettura)) => lettura,
            Ok(Err(vectorcraft_engine::EngineError::BadParams { msg, .. })) => {
                return Err(PluginError::BadArgs(msg.into()))
            }
            Ok(Err(e)) => return Err(PluginError::BadArgs(e.to_string().into())),
            Err(panico) => {
                return Err(PluginError::Internal(
                    format!("il motore si è fermato: {panico}").into(),
                ))
            }
        };
        let mut esito = esito_vuoto(richiesta.revision);
        esito.selection = richiesta.selection.clone();
        esito.reading = Some(crate::preferenze::lettura_senza_cartelle(lettura));
        esito.validate()?;
        Ok(esito)
    }

    fn comando_e_basta(
        &mut self,
        richiesta: DrawingCommandRequest,
    ) -> Result<DrawingOutcome, PluginError> {
        richiesta.validate()?;
        match richiesta.id.as_str() {
            // L'opzione di uno strumento non cambia il documento: non
            // aspetta la copia e non ha anteprima.
            fub_abi::DRAWING_COMMAND_TOOL_OPTION if richiesta.preview => {
                return Ok(rifiutato(richiesta.revision, DrawingRefusal::NoPreview));
            }
            fub_abi::DRAWING_COMMAND_TOOL_OPTION => {
                // `validate()` ha già controllato la forma del valore.
                let campo = |k: &str| richiesta.value.get(k);
                let strumento = campo("strumento")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let chiave = campo("chiave").and_then(Value::as_str).unwrap_or_default();
                let valore = campo("valore").cloned().unwrap_or(Value::Null);
                let esito = crate::gesti::strumento::opzione(
                    &mut self.banco,
                    &self.copia,
                    richiesta.revision,
                    strumento,
                    chiave,
                    &valore,
                );
                esito.validate()?;
                return Ok(esito);
            }
            // Lo stato di uno strumento non cambia niente: niente copia da
            // aspettare, niente anteprima.
            fub_abi::DRAWING_COMMAND_TOOL_STATE if richiesta.preview => {
                return Ok(rifiutato(richiesta.revision, DrawingRefusal::NoPreview));
            }
            fub_abi::DRAWING_COMMAND_TOOL_STATE => {
                let strumento = richiesta
                    .value
                    .get("strumento")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let esito = crate::gesti::strumento::stato_dello_strumento(
                    &mut self.banco,
                    &self.copia,
                    richiesta.revision,
                    strumento,
                );
                esito.validate()?;
                return Ok(esito);
            }
            // Preparare una famiglia non ha anteprima.
            fub_abi::DRAWING_COMMAND_FAMILY_PREPARE if richiesta.preview => {
                return Ok(rifiutato(richiesta.revision, DrawingRefusal::NoPreview));
            }
            // Non tocca il documento: non aspetta la copia. Senza la feature
            // `completo` non ci sono famiglie, ed è `unsupported` sotto.
            #[cfg(feature = "completo")]
            fub_abi::DRAWING_COMMAND_FAMILY_PREPARE => {
                let esito = crate::famiglie::prepara(self._presa.disegni.famiglie(), &richiesta)?;
                esito.validate()?;
                return Ok(esito);
            }
            _ => {}
        }
        // Un percorso, un comando escluso o uno che fa Fub (le righe `fub`
        // di disco.tsv) si rifiutano prima del motore, sull'id del motore.
        let id_del_motore = richiesta
            .id
            .strip_prefix("disegno.")
            .unwrap_or(&richiesta.id);
        crate::disco::controlla(id_del_motore, &richiesta.value)?;
        if e_preferenza(id_del_motore) {
            let id = id_del_motore.to_string();
            return self.preferenza(&id, &richiesta);
        }
        let azione = crate::comandi::Azione::di(&richiesta)?;
        if let Err(rifiuto) = self.pronta(richiesta.revision, ATTESA_MASSIMA) {
            return Ok(rifiutato(richiesta.revision, rifiuto));
        }
        let Some(azione) = azione else {
            // Ogni altro `disegno.<id>`: la sua famiglia, nel motore.
            #[cfg(feature = "completo")]
            {
                let disegni = &self._presa.disegni;
                let esito = crate::famiglie::esegui(
                    disegni.famiglie(),
                    disegni.filtro(),
                    &mut self.banco,
                    &self.copia,
                    &richiesta,
                )?;
                esito.validate()?;
                return Ok(esito);
            }
            #[cfg(not(feature = "completo"))]
            return Ok(rifiutato(richiesta.revision, DrawingRefusal::Unsupported));
        };
        let esito = crate::comandi::esegui(
            &mut self.banco,
            &self.copia,
            self.sincronia.testo(),
            &richiesta,
            &azione,
        );
        esito.validate()?;
        Ok(esito)
    }

    /// La differenza fra la copia e il documento del motore cambiato a mano
    /// da `f`, che riceve il documento e l'oggetto del motore di ogni
    /// percorso di Fub. Per le prove della differenza senza uno strumento.
    #[doc(hidden)]
    pub fn a_mano(
        &mut self,
        f: impl FnOnce(&mut Document, &dyn Fn(&[usize]) -> Option<NodeId>),
    ) -> Result<DrawingOutcome, PluginError> {
        let revisione = self.sincronia.revisione();
        if let Err(rifiuto) = self.pronta(revisione, ATTESA_MASSIMA) {
            return Ok(rifiutato(revisione, rifiuto));
        }
        let mappa = &self.copia.mappa;
        let trova = |percorso: &[usize]| {
            mappa
                .elementi()
                .iter()
                .find(|e| e.percorso == percorso)
                .and_then(|e| e.nodo)
        };
        let esito: Result<Differenza, Rifiuto> =
            self.banco.a_mano(&self.copia, |doc| f(doc, &trova));
        let mut fuori = esito_vuoto(revisione);
        match esito.and_then(|d| d.testo()) {
            Ok(ops) => fuori.ops = ops,
            Err(r) => fuori.refused = Some(r.rifiuto()),
        }
        Ok(fuori)
    }
}

/// Un comando delle preferenze del motore, con o senza `disegno.`.
fn e_preferenza(id: &str) -> bool {
    matches!(
        id.strip_prefix("disegno.").unwrap_or(id),
        "prefs.get" | "prefs.set" | "prefs.reset" | "prefs.list"
    )
}

fn rifiutato(revisione: u64, rifiuto: DrawingRefusal) -> DrawingOutcome {
    DrawingOutcome {
        refused: Some(rifiuto),
        ..esito_vuoto(revisione)
    }
}

#[allow(dead_code)]
fn _disegno_si_sposta_fra_thread() {
    fn manda<T: Send>() {}
    manda::<Disegno>();
}
