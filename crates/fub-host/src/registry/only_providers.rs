//! Il plugin dei bundle che portano soltanto provider del kernel.

use fub_abi::traits::{HostApi, Plugin, PluginManifest};
use fub_abi::PluginError;

/// Plugin vuoto usato dai bundle che possiedono solo provider del kernel.
pub struct OnlyProviders(PluginManifest);

impl OnlyProviders {
    pub fn boxed(manifest: PluginManifest) -> Box<dyn Plugin> {
        Box::new(Self(manifest))
    }
}

impl Plugin for OnlyProviders {
    fn manifest(&self) -> PluginManifest {
        self.0.clone()
    }

    fn activate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn deactivate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }
}
