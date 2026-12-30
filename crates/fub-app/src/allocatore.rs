//! Quante arene usa l'allocatore della glibc nel processo dell'app.
//!
//! La glibc dà ai thread fino a otto arene per core, e ogni arena tiene per sé
//! le pagine liberate: aprendo e chiudendo file di ogni tipo la memoria in uso
//! resta uguale, ma quella libera e trattenuta cresce a ogni giro, perché ogni
//! lavoro cade su un'arena diversa. Con [`ARENE`] arene la memoria liberata da
//! un documento serve a quello dopo (`docs/development/webview-memory.md`,
//! «Le arene del processo dell'app»).
//!
//! Vale solo per questo processo: `mallopt` non passa ai processi di
//! WebKitGTK, una variabile d'ambiente sì.

use std::ffi::OsStr;

/// Le arene dell'app: una per il thread principale, una per gli altri.
pub const ARENE: i32 = 2;

/// Le variabili con cui chi avvia Fub sceglie da sé le arene.
pub const VARIABILI: [&str; 2] = ["MALLOC_ARENA_MAX", "GLIBC_TUNABLES"];

/// Vero se l'ambiente sceglie già le arene: allora Fub non le tocca.
fn scelte_da_fuori(arena_max: Option<&OsStr>, tunables: Option<&OsStr>) -> bool {
    arena_max.is_some()
        || tunables.is_some_and(|t| t.to_string_lossy().contains("glibc.malloc.arena_max"))
}

/// Limita le arene, all'avvio e prima di ogni thread: la glibc fissa il
/// limite quando ne crea di nuove. Vero se l'ha fatto.
pub fn limita() -> bool {
    let [arena_max, tunables] = VARIABILI.map(std::env::var_os);
    if scelte_da_fuori(arena_max.as_deref(), tunables.as_deref()) {
        return false;
    }
    // SAFETY: `mallopt` prende due interi e cambia soltanto un parametro
    // dell'allocatore, sotto il lucchetto suo.
    unsafe { libc::mallopt(libc::M_ARENA_MAX, ARENE) == 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chi_sceglie_le_arene_da_fuori_vince() {
        let s = |t: &'static str| Some(OsStr::new(t));
        assert!(!scelte_da_fuori(None, None));
        assert!(scelte_da_fuori(s("8"), None));
        assert!(scelte_da_fuori(None, s("glibc.malloc.arena_max=4")));
        assert!(!scelte_da_fuori(None, s("glibc.malloc.tcache_count=0")));
    }
}
