//! **Quanti file mancano** quando la sorveglianza del disco digerisce molto.
//!
//! Uno script che crea 170.000 file nel vault aperto arriva qui come una fila di
//! lotti del debouncer, uno ogni pochi decimi di secondo, ciascuno con migliaia
//! di path. Senza un job la barra di stato non aveva niente da dire: l'apertura
//! racconta il suo avanzamento con `vault.index`, la sorveglianza taceva.
//!
//! Il job è lo stesso, [`INDEX_JOB`](fub_kernel::INDEX_JOB): è indicizzazione
//! anche questa, e chi guarda (la barra di stato, il centro attività) non deve
//! distinguere da dove vengono i file. Lo apre il primo lotto di almeno
//! [`VISIBLE_FROM`] cambiamenti; i lotti che seguono ne allungano il totale,
//! così la fila intera è **un** lavoro e non una barra che riparte a ogni
//! lotto; lo chiude un thread suo dopo [`QUIET`] senza lotti. Un lotto conta
//! **per intero** ([`SyncProgress::enter`]): leggere migliaia di path prima di
//! applicarli, o scrivere gli indici dopo, su un disco lento dura più di
//! `QUIET`, e non è silenzio. Durante
//! l'apertura non se ne apre un secondo: il suo job dice già quanto manca.
//!
//! Il totale è quello dei cambiamenti **già arrivati**: quanti ne restano nella
//! coda del sistema operativo non lo sa nessuno, e il job non lo inventa.
//!
//! Un job così non si ferma dal pulsante del centro attività: fermarlo
//! lascerebbe l'indice indietro rispetto al disco. La richiesta resta senza
//! effetto, come per un job già finito.

use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use fub_abi::traits::{IndexingState, JobId, JobProgress};
use fub_kernel::Workspace;

use crate::jobs::with_event_drain;
use crate::Custody;

/// Da quanti cambiamenti in un lotto la sorveglianza apre un job: sotto, il
/// lotto finisce prima che una barra si possa leggere.
pub(super) const VISIBLE_FROM: usize = 200;

/// Ogni quanti cambiamenti applicati il job dice a che punto è. Ogni fetta
/// consegna anche gli eventi dei suoi documenti: l'albero e la ricerca vedono
/// arrivare i file mentre la fila scorre, non tutti alla fine.
pub(super) const SLICE: usize = 100;

/// Quanto silenzio chiude il job: più dell'intervallo del debouncer (300 ms),
/// così due lotti della stessa fila restano lo stesso lavoro.
pub(super) const QUIET: Duration = Duration::from_millis(1500);

struct Window {
    job: Option<JobId>,
    done: u64,
    total: u64,
    /// Da quando non gira nessun lotto; `None` mentre uno gira.
    idle_since: Option<Instant>,
    /// Quanto silenzio chiude il job: [`QUIET`], tranne nelle prove, che lo
    /// governano invece di gareggiare con l'orologio.
    quiet: Duration,
    /// Il sincronizzatore se n'è andato: il job si chiude subito.
    ended: bool,
}

/// L'avanzamento della sorveglianza: un job aperto, o nessuno.
pub(crate) struct SyncProgress {
    workspace: Custody<Workspace>,
    shared: Arc<(Mutex<Window>, Condvar)>,
    /// I thread che chiudono i job aperti: chi smette li aspetta tutti. Uno che
    /// aspetta il workspace può essere ancora lì quando nasce il job seguente.
    closers: Mutex<Vec<JoinHandle<()>>>,
}

impl SyncProgress {
    pub(crate) fn new(workspace: Custody<Workspace>) -> Self {
        Self {
            workspace,
            shared: Arc::new((
                Mutex::new(Window {
                    job: None,
                    done: 0,
                    total: 0,
                    idle_since: None,
                    quiet: QUIET,
                    ended: false,
                }),
                Condvar::new(),
            )),
            closers: Mutex::new(Vec::new()),
        }
    }

    /// Un lotto comincia, prima ancora di sapere quanti cambiamenti porta:
    /// finché il valore reso vive non c'è silenzio, e il job di una fila non si
    /// chiude sotto il lotto che la continua. Il silenzio parte quando cade.
    pub(crate) fn enter(&self) -> RunningBatch {
        if let Ok(mut window) = self.shared.0.lock() {
            window.idle_since = None;
        }
        self.shared.1.notify_all();
        RunningBatch(Arc::clone(&self.shared))
    }

    /// Il lotto in corso porta `count` cambiamenti. Torna il job che lo racconta,
    /// se ce n'è uno: aperto adesso, o da un lotto prima della stessa fila.
    pub(crate) fn begin(&self, count: usize) -> Option<JobId> {
        let (place, _) = &*self.shared;
        let mut window = place.lock().ok()?;
        if let Some(job) = window.job {
            window.total = window.total.saturating_add(count as u64);
            return Some(job);
        }
        if count < VISIBLE_FROM {
            return None;
        }
        drop(window);
        // Il job si apre fuori dal mutex della finestra: l'unico che apre è
        // il thread dei lotti, e il thread che chiude non tocca un job che
        // non c'è.
        let job = with_event_drain(&self.workspace, |ws| {
            (ws.indexing() == IndexingState::Ready).then(|| ws.begin_index_job())
        })
        .ok()
        .flatten()?;
        let mut window = place.lock().ok()?;
        window.job = Some(job);
        window.done = 0;
        window.total = count as u64;
        drop(window);
        let workspace = self.workspace.clone();
        let shared = Arc::clone(&self.shared);
        let spawned = std::thread::Builder::new()
            .name("fub-sorveglianza-job".into())
            .spawn(move || close_when_quiet(&workspace, &shared));
        match spawned {
            Ok(thread) => {
                self.keep(thread);
            }
            Err(error) => {
                // Senza il thread nessuno chiuderebbe il job: si chiude subito,
                // e la fila resta senza barra come prima.
                tracing::warn!(target: "fub.host", "il job della sorveglianza non ha il suo thread: {error}");
                if let Ok(mut window) = place.lock() {
                    window.job = None;
                }
                complete(&self.workspace, job, 0);
                return None;
            }
        }
        Some(job)
    }

    /// Tiene il thread di un job per aspettarlo alla fine; quelli già finiti
    /// se ne vanno.
    fn keep(&self, thread: JoinHandle<()>) {
        let mut closers = self.closers.lock().unwrap_or_else(|e| e.into_inner());
        closers.retain(|closer| !closer.is_finished());
        closers.push(thread);
    }

    /// `applied` cambiamenti in più sono nel workspace: il job lo dice. Si
    /// chiama sotto il prestito esclusivo del lotto, con il dispatch rimandato;
    /// l'evento esce con il drain della fetta.
    pub(crate) fn advance(&self, ws: &mut Workspace, job: JobId, applied: usize) {
        let (place, _) = &*self.shared;
        let Ok(mut window) = place.lock() else {
            return;
        };
        if window.job != Some(job) {
            return;
        }
        window.done = window.done.saturating_add(applied as u64);
        window.total = window.total.max(window.done);
        let progress = JobProgress {
            done: window.done,
            total: Some(window.total),
            label: None,
        };
        drop(window);
        ws.notes_job_progress(job, progress);
    }
}

/// Un lotto che gira (vedi [`SyncProgress::enter`]). Quando cade, per qualunque
/// strada il lotto esca, comincia il silenzio che chiude il job.
pub(crate) struct RunningBatch(Arc<(Mutex<Window>, Condvar)>);

impl Drop for RunningBatch {
    fn drop(&mut self) {
        let (place, bell) = &*self.0;
        if let Ok(mut window) = place.lock() {
            window.idle_since = Some(Instant::now());
            bell.notify_all();
        }
    }
}

impl Drop for SyncProgress {
    /// Chiude il job e aspetta che sia chiuso: dopo la sorveglianza nessun suo
    /// thread tocca più il vault.
    fn drop(&mut self) {
        let (place, bell) = &*self.shared;
        if let Ok(mut window) = place.lock() {
            window.ended = true;
            bell.notify_all();
        }
        let closers = self.closers.get_mut().unwrap_or_else(|e| e.into_inner());
        for thread in closers.drain(..) {
            let _ = thread.join();
        }
    }
}

/// Il thread di un job: aspetta `quiet` senza lotti, o la fine del
/// sincronizzatore, e lo chiude.
fn close_when_quiet(workspace: &Custody<Workspace>, shared: &(Mutex<Window>, Condvar)) {
    let (place, bell) = shared;
    let Ok(mut window) = place.lock() else {
        return;
    };
    loop {
        if window.ended {
            break;
        }
        match window.idle_since {
            Some(since) if since.elapsed() >= window.quiet => break,
            Some(since) => {
                let rest = window.quiet.saturating_sub(since.elapsed());
                window = match bell.wait_timeout(window, rest) {
                    Ok((window, _)) => window,
                    Err(_) => return,
                };
            }
            None => {
                window = match bell.wait(window) {
                    Ok(window) => window,
                    Err(_) => return,
                };
            }
        }
    }
    let Some(job) = window.job.take() else {
        return;
    };
    let done = window.done;
    drop(window);
    complete(workspace, job, done);
}

fn complete(workspace: &Custody<Workspace>, job: JobId, done: u64) {
    let closed = with_event_drain(workspace, |ws| {
        ws.complete_job(
            job,
            fub_kernel::INDEX_JOB,
            Ok(serde_json::json!({ "done": done })),
        );
    });
    if let Err(error) = closed {
        tracing::warn!(target: "fub.host", "il job della sorveglianza non si chiude: {error}");
    }
}

#[cfg(test)]
mod tests;
