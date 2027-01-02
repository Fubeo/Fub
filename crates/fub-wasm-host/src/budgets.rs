//! Budget aggregati di processo e modello di minaccia esplicito (P11.3, #58).
//!
//! I presidi per-store vivono in [`crate::limits`]: scadenza a epoche di circa
//! 5 secondi per chiamata, tetto di 64 MiB per la somma delle memorie lineari
//! di un'istanza, e un tetto comune a tutte le istanze. Questo modulo dichiara che cosa quei presidi garantiscono, che
//! cosa non garantiscono, e tiene il conto aggregato di ciò che il processo
//! spende davvero. La regola che lo governa è quella del piano: mantenere i
//! limiti per-store, valutare worker/processi isolati per quote forti,
//! dichiarare le garanzie effettive di ciascuna piattaforma — senza mai
//! spacciare un tetto di heap WASM per una quota RAM di processo.
//!
//! # Modello di minaccia
//!
//! L'attaccante è un componente WASM ostile o difettoso già installato con
//! consenso: il consenso copre *questi esatti byte*, non la buona condotta a
//! runtime. L'obiettivo dell'attaccante è negare il servizio (tempo CPU,
//! memoria, thread del pool) o uscire dal proprio recinto (file, rete,
//! capacità altrui). La vittima è l'app dell'utente, che deve restare viva e
//! responsiva e non deve perdere dati del vault.
//!
//! # Cosa è garantito (nel perimetro)
//!
//! - **Tempo per chiamata**: ogni attraversamento del confine arma una scadenza
//!   a epoche (`limits::renew` dentro ogni `with_guest`/`with_read_guest` e in
//!   ogni proxy di formato/view/grid). Un ciclo infinito dentro una chiamata
//!   viene interrotto con un trap, che il proxy traduce in errore tipizzato;
//!   l'host resta vivo (presidio `ciclo-wasm`).
//! - **Heap lineare per istanza**: `limits::Limiter` ferma a 64 MiB la somma
//!   delle memorie lineari di un'istanza, e ha un tetto agli elementi di ogni
//!   tabella. Non è una prenotazione: cresce a pagine su richiesta.
//! - **Heap lineare di tutte le istanze**: insieme stanno sotto
//!   `limits::PROCESS_MEMORY_CEILING` (1 GiB). Non è una quota RAM del
//!   processo: vedi sotto.
//! - **Recinto delle capacità**: il componente chiama solo le famiglie
//!   importate dal suo mondo e solo attraverso l'`HostApi` già incappucciato
//!   dal `Guard` del kernel (decisione 0021). Questo crate non decide permessi.
//! - **Niente rientranza**: `enter_instance` rifiuta la chiamata rientrante
//!   sulla stessa istanza; il kernel non consegna mai un evento dentro la
//!   chiamata che lo ha prodotto.
//! - **Panici contenuti**: ogni attraversamento passa da `safety::{external,
//!   calling, reporting}`; un provider che pania costa la chiamata, non il
//!   vault.
//!
//! # Cosa NON è garantito (fuori perimetro, dichiarato)
//!
//! - **Quota assoluta CPU del processo**: la scadenza è per chiamata, non un
//!   budget cumulato. N chiamate legittime da 4,9 secondi consumano N volte il
//!   budget senza mai violarlo; M istanze su M thread consumano M volte.
//! - **Quota assoluta RAM del processo**: i tetti valgono per la memoria
//!   lineare WASM. Restano fuori: heap dell'host per tradurre ciò che
//!   attraversa (alberi arena→modello, pagine di query, JSON dei job), numero
//!   di tabelle e di istanze core del componente, memoria del compilatore condivisa. Le traduzioni ostili sono
//!   contenute dai propri tetti (`MAX_MATERIALIZATION_UNITS` in `model.rs`,
//!   tetti analoghi in `ui.rs`), non da questo modulo.
//! - **Scheduler starvation**: i job girano su un pool condiviso; un plugin che
//!   occupa tutti i thread con lavoro quasi-sotto-soglia rallenta gli altri
//!   senza violare alcun limite.
//! - **Isolamento forte**: stesso processo, stessa address space. Un bug di
//!   wasmtime o una Spectre di turno sono fuori modello, come su qualunque
//!   runtime in-process.
//! - **Piattaforme mobili**: JIT/WASM, vincoli degli store e memoria dei
//!   dispositivi non sono verificati qui; nessuna garanzia di questo modulo va
//!   letta come valida su iOS/Android finché P14 non la misura.
//!
//! # Valutazione: perché il limite resta cooperativo
//!
//! Un worker o processo dedicato per plugin darebbe quote assolute vere (ulimit,
//! cgroup, kill), ma cambierebbe il modello di costo e di failure di ogni
//! chiamata (serializzazione totale, supervisione, restart) per una minaccia —
//! l'abuso CPU/RAM oltre i tetti per-store — che nei casi d'uso di questo
//! contratto (note, testo, query) non ha un vettore osservato: i vettori noti
//! (ciclo infinito, allocazione in ciclo) sono già chiusi dai presidi
//! per-store. La decisione è quindi: limiti cooperativi ora, isolamento di
//! processo rivalutato quando un plugin reale avrà bisogno di più di 5 secondi
//! per chiamata o di più di 64 MiB di heap, oppure quando P14 lo imporrà. Ciò
//! che si fa comunque ora è il conto aggregato qui sotto: osservare è il
//! prerequisito di qualunque quota futura.
//!
//! # Il conto aggregato
//!
//! [`snapshot`] fotografa quattro contatori di processo: istanze vive,
//! chiamate, chiamate fermate dalla scadenza, chiamate a cui è stata negata
//! memoria. Li muovono i punti da cui passa ogni istanza e ogni chiamata: la
//! nascita dell'istanza ne prende il posto e il suo store lo restituisce
//! morendo, `limits::renew` conta la chiamata, la traduzione della trap conta
//! la scadenza e il limitatore conta la memoria negata.
//!
//! [`MAX_LIVE_INSTANCES`] è un fermo operativo — impedisce l'accumulo
//! illimitato di istanze — e non una quota di sicurezza.

use std::sync::atomic::{AtomicU64, Ordering};

/// Fermo operativo sulle istanze vive contemporanee: **64**.
///
/// Un plugin acceso tiene un'istanza per vault aperto: 64 stanno ben sopra
/// l'uso legittimo e abbastanza sotto il punto in cui l'accumulo da solo mette
/// in ginocchio un desktop. Non è una quota di memoria: quella delle memorie
/// lineari è il tetto comune di `limits`.
pub const MAX_LIVE_INSTANCES: usize = 64;

/// Le istanze vive del processo.
pub(crate) static LIVE_INSTANCES: LiveInstances = LiveInstances::new(MAX_LIVE_INSTANCES);
static TOTAL_CALLS: AtomicU64 = AtomicU64::new(0);
static TIMED_OUT_CALLS: AtomicU64 = AtomicU64::new(0);
static OOM_CALLS: AtomicU64 = AtomicU64::new(0);

/// Fotografia dei contatori di processo, per diagnostica e smoke.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct BudgetSnapshot {
    /// Istanze vive in questo momento.
    #[serde(with = "fub_abi::ipc::u64_string")]
    pub live_instances: u64,
    /// Attraversamenti del confine cominciati, qualunque sia l'esito.
    #[serde(with = "fub_abi::ipc::u64_string")]
    pub total_calls: u64,
    /// Chiamate interrotte dalla scadenza a epoche.
    #[serde(with = "fub_abi::ipc::u64_string")]
    pub timed_out_calls: u64,
    /// Chiamate a cui un tetto ha negato memoria lineare, che il componente
    /// sia caduto o se la sia cavata.
    #[serde(with = "fub_abi::ipc::u64_string")]
    pub oom_calls: u64,
}

/// Il rifiuto del fermo operativo: tipizzato, non una stringa.
#[derive(Clone, Copy, Debug, thiserror::Error, PartialEq, Eq)]
#[error("troppi componenti attivi insieme: il massimo è {max}")]
pub struct TooManyInstances {
    /// Il fermo, cioè [`MAX_LIVE_INSTANCES`].
    pub max: usize,
}

/// Il conto delle istanze vive, con il suo fermo.
#[derive(Debug)]
pub(crate) struct LiveInstances {
    live: AtomicU64,
    max: usize,
}

impl LiveInstances {
    const fn new(max: usize) -> Self {
        Self {
            live: AtomicU64::new(0),
            max,
        }
    }

    /// Prende un posto o rifiuta oltre il fermo. Si chiede prima di allocare
    /// qualunque cosa del componente: un rifiuto non lascia residui.
    pub(crate) fn acquire(&'static self) -> Result<InstanceLease, TooManyInstances> {
        self.live
            .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |live| {
                (live < self.max as u64).then_some(live + 1)
            })
            .map(|_| InstanceLease { of: self })
            .map_err(|_| TooManyInstances { max: self.max })
    }

    fn count(&self) -> u64 {
        self.live.load(Ordering::Relaxed)
    }
}

/// Il posto di un'istanza: lo tiene il suo store, e alla sua morte il conto
/// scende da sé. Non è `Clone`: un'istanza, un posto.
#[derive(Debug)]
pub(crate) struct InstanceLease {
    of: &'static LiveInstances,
}

impl Drop for InstanceLease {
    fn drop(&mut self) {
        self.of.live.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Conta un attraversamento che comincia.
pub(crate) fn note_call() {
    TOTAL_CALLS.fetch_add(1, Ordering::Relaxed);
}

/// Conta una chiamata fermata dalla scadenza a epoche.
pub(crate) fn note_call_timed_out() {
    TIMED_OUT_CALLS.fetch_add(1, Ordering::Relaxed);
}

/// Conta una chiamata a cui un tetto ha negato memoria.
pub(crate) fn note_call_refused_memory() {
    OOM_CALLS.fetch_add(1, Ordering::Relaxed);
}

/// Fotografia dei contatori, per diagnostica e per lo smoke centrale.
pub fn snapshot() -> BudgetSnapshot {
    BudgetSnapshot {
        live_instances: LIVE_INSTANCES.count(),
        total_calls: TOTAL_CALLS.load(Ordering::Relaxed),
        timed_out_calls: TIMED_OUT_CALLS.load(Ordering::Relaxed),
        oom_calls: OOM_CALLS.load(Ordering::Relaxed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_operational_cap_refuses_without_hiding_the_count() {
        static LIVE: LiveInstances = LiveInstances::new(3);
        let mut leases: Vec<_> = (0..3)
            .map(|_| LIVE.acquire().expect("sotto il fermo si passa"))
            .collect();
        assert_eq!(
            LIVE.acquire().expect_err("oltre il fermo si rifiuta"),
            TooManyInstances { max: 3 }
        );
        assert_eq!(LIVE.count(), 3, "il rifiuto non occupa un posto");
        drop(leases.pop());
        let again = LIVE.acquire().expect("un posto liberato torna disponibile");
        drop(again);
        drop(leases);
        assert_eq!(LIVE.count(), 0);
    }
}
