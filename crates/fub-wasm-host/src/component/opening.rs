//! Ciò che un'apertura prepara prima del montaggio: l'istanza condivisa fra
//! plugin e formato, e chi la tiene.
//!
//! Un'istanza occupa uno dei posti di [`crate::budgets`]: qui la tiene solo chi
//! la usa. Il bundle resta nel registro del vault anche da spento, quindi la
//! consegna al primo montaggio e non la conserva; un montaggio successivo ne
//! crea un'altra.

use std::sync::{Arc, Mutex, MutexGuard};

use super::*;

/// L'istanza di un montaggio, o il perché non è nata.
pub(super) type SharedInstance = Result<Arc<Mutex<Instance>>, PluginError>;

/// L'interruttore di un provider di formato WASM: acceso finché il plugin è
/// scelto, **spento per sempre** quando viene disabilitato, revocato, rimosso o
/// aggiornato.
///
/// Il `FormatRegistry` di un vault aperto è fisso per la vita del workspace:
/// il provider resta lì, e senza interruttore il parser di un plugin ritirato
/// continuerebbe a girare fino alla riapertura. Spento, ogni chiamata fallisce
/// con un errore di formato: il codice del plugin non gira più e la sua istanza
/// è libera. Un plugin riacceso torna a servire il formato alla prossima
/// apertura, con un'istanza nuova; questa ha visto il suo `deactivate`.
#[derive(Clone, Default)]
pub(crate) struct FormatSwitch(Arc<Mutex<Served>>);

#[derive(Default)]
enum Served {
    /// Il provider non è ancora pronto.
    #[default]
    Waiting,
    By(Arc<Mutex<Instance>>),
    Retired,
}

impl FormatSwitch {
    fn state(&self) -> MutexGuard<'_, Served> {
        self.0.lock().unwrap_or_else(|poison| poison.into_inner())
    }

    /// Il provider è pronto e risponde con `instance`; ritirato nel frattempo,
    /// resta ritirato.
    pub(super) fn serve(&self, instance: Arc<Mutex<Instance>>) {
        let mut state = self.state();
        if matches!(*state, Served::Waiting) {
            *state = Served::By(instance);
        }
    }

    /// Spegne il provider e lascia la sua istanza. Non si riaccende. Una
    /// chiamata in corso finisce con l'istanza che ha già in mano.
    pub(crate) fn retire(&self) {
        // L'istanza cade fuori dal lucchetto.
        let _served = std::mem::replace(&mut *self.state(), Served::Retired);
    }

    /// Qualcuno oltre a chi lo tiene nel registro lo vede ancora? Un provider
    /// lasciato cadere con la sua sessione non ha più niente da spegnere.
    pub(crate) fn is_held(&self) -> bool {
        Arc::strong_count(&self.0) > 1
    }

    pub(super) fn served(&self) -> Result<Arc<Mutex<Instance>>, String> {
        match &*self.state() {
            Served::By(instance) => Ok(Arc::clone(instance)),
            Served::Waiting | Served::Retired => Err(
                "provider di formato ritirato: il plugin è stato disabilitato, revocato, \
                 rimosso o aggiornato; torna a servire alla prossima apertura del vault"
                    .into(),
            ),
        }
    }
}

/// Un componente preparato per una singola apertura: il primo montaggio e il
/// provider di formato condividono la stessa istanza.
pub(crate) struct WasmOpeningBundle {
    component: Component,
    manifest: PluginManifest,
    trust: Trust,
    /// L'istanza preparata, finché nessun montaggio l'ha presa.
    prepared: Mutex<Option<SharedInstance>>,
}

impl WasmBundle {
    pub(crate) fn prepare_opening(self) -> WasmOpeningBundle {
        let instance = Self::instance(&self.component);
        WasmOpeningBundle {
            component: self.component,
            manifest: self.manifest,
            trust: self.trust,
            prepared: Mutex::new(Some(instance)),
        }
    }
}

impl WasmOpeningBundle {
    fn prepared(&self) -> MutexGuard<'_, Option<SharedInstance>> {
        self.prepared
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    /// L'istanza preparata al primo che la chiede, una nuova agli altri.
    fn take_instance(&self) -> SharedInstance {
        let prepared = self.prepared().take();
        prepared.unwrap_or_else(|| WasmBundle::instance(&self.component))
    }

    /// Il provider di formato di questa apertura, dietro `switch`: chi lo
    /// prepara tiene l'interruttore per spegnerlo quando il plugin si ritira.
    /// Si chiede prima del montaggio, con cui condivide l'istanza.
    pub(crate) fn format_provider(
        &self,
        switch: FormatSwitch,
    ) -> Result<Option<Box<dyn FormatProvider>>, PluginError> {
        let prepared = self.prepared().clone();
        let inner = prepared.unwrap_or_else(|| WasmBundle::instance(&self.component))?;
        WasmBundle::format_provider_from_inner(inner, switch)
    }
}

impl Bundle for WasmOpeningBundle {
    fn manifest(&self) -> PluginManifest {
        self.manifest.clone()
    }

    fn trust(&self) -> Trust {
        self.trust
    }

    fn plugin(&self) -> Box<dyn Plugin> {
        match self.take_instance() {
            Ok(inner) => Box::new(WasmPlugin { inner }),
            Err(error) => Box::new(FailedPlugin {
                manifest: self.manifest.clone(),
                error,
            }),
        }
    }

    fn register(&self, _registrar: &mut Registrar<'_>) -> Vec<String> {
        vec!["WASM providers require a prepared bundle mount".to_string()]
    }

    fn prepare(&self) -> BundleMount<'_> {
        bundle_mount(self.take_instance(), self.manifest.clone())
    }
}

/// Plugin che rappresenta un'istanza che non è mai nata: fallisce in activate
/// così il montaggio resta atomico e restituisce la causa originale.
pub(super) struct FailedPlugin {
    pub(super) manifest: PluginManifest,
    pub(super) error: PluginError,
}

impl Plugin for FailedPlugin {
    fn manifest(&self) -> PluginManifest {
        self.manifest.clone()
    }

    fn activate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Err(self.error.clone())
    }

    fn deactivate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn run_job(
        &self,
        _job: &str,
        _payload: serde_json::Value,
        _host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        Err(self.error.clone())
    }
}
