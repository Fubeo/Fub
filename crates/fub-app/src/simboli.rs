//! I simboli C già caricati nel processo (Linux): una funzione di GTK, WebKitGTK
//! o libdrm che c'è o non c'è secondo la versione del sistema.

use std::ffi::{c_void, CStr};

/// Il simbolo `nome` visto da `dove` (`RTLD_DEFAULT`, o `RTLD_NEXT` per quello
/// che viene dopo l'eseguibile); `None` se non c'è.
///
/// # Safety
///
/// `T` è un puntatore a funzione con la firma C del simbolo.
pub(crate) unsafe fn simbolo<T: Copy>(dove: *mut c_void, nome: &CStr) -> Option<T> {
    // SAFETY: `dlsym` con un nome terminato da zero; un puntatore non nullo
    // è l'indirizzo della funzione, che chi chiama tipizza.
    let indirizzo = unsafe { libc::dlsym(dove, nome.as_ptr()) };
    (!indirizzo.is_null()).then(|| unsafe { std::mem::transmute_copy(&indirizzo) })
}
