//! L'interfaccia C del modulo: l'unico `unsafe` del ponte.
//!
//! Ogni funzione passa da [`crate::api::Docs`]; qui si traducono soltanto
//! puntatori e numeri. Le regole sono quelle di `fub-canvas-wasm`:
//!
//! - **Dentro.** Il chiamante chiede `len` byte a [`fub_alloc`], ci scrive
//!   l'ingresso, chiama una funzione con `(ptr, len)` e poi libera lui con
//!   [`fub_free`]`(ptr, len)`, anche se la chiamata è fallita. `len` zero è
//!   un ingresso vuoto; un puntatore nullo con `len` non zero è `request`.
//! - **Fuori.** Ogni chiamata (salvo `fub_alloc`, `fub_free` e le due qui
//!   sotto) mette la risposta, o l'errore, nell'uscita: [`fub_out_ptr`] e
//!   [`fub_out_len`] la descrivono, ed è del modulo. Vale fino alla chiamata
//!   dopo: si copia subito.
//! - **Esito.** `fub_open` dà l'handle, 0 se fallisce; `fub_page_count` le
//!   pagine, -1 se fallisce; le altre 0 se riescono e -1 se falliscono
//!   (l'uscita è allora `{"error": …}`).
//!
//! Lo stato è per filo: `wasm32-unknown-unknown` ne ha uno solo, e nei test
//! nativi ogni filo ha il suo modulo.

use std::alloc::{alloc, dealloc, Layout};
use std::cell::RefCell;
use std::ptr::{self, NonNull};

use wordcraft_doc::StoryRef;
use wordcraft_layout::display::Band;

use crate::api::{Docs, Failure, Handle, MAX_INPUT_BYTES};

struct Bridge {
    docs: Docs,
    out: Vec<u8>,
}

thread_local! {
    static BRIDGE: RefCell<Bridge> = RefCell::new(Bridge { docs: Docs::new(), out: Vec::new() });
}

const FAILED: i32 = -1;

fn with_bridge<R>(work: impl FnOnce(&mut Bridge) -> R) -> Option<R> {
    BRIDGE
        .try_with(|cell| {
            cell.try_borrow_mut()
                .ok()
                .map(|mut bridge| work(&mut bridge))
        })
        .ok()
        .flatten()
}

impl Bridge {
    fn answer(&mut self, outcome: Result<Vec<u8>, Failure>) -> i32 {
        match outcome {
            Ok(bytes) => {
                self.out = bytes;
                0
            }
            Err(failure) => {
                self.out = failure.to_json().into_bytes();
                FAILED
            }
        }
    }
}

/// L'ingresso `(ptr, len)` come fetta.
///
/// # Safety
///
/// Con `len` non zero e `ptr` non nullo, `ptr` deve indicare `len` byte
/// leggibili e inizializzati che nessuno cambia durante la chiamata (quelli
/// dati da [`fub_alloc`]`(len)` e scritti dal chiamante).
unsafe fn input<'a>(ptr: *const u8, len: usize) -> Result<&'a [u8], Failure> {
    if len == 0 {
        return Ok(&[]);
    }
    if len > MAX_INPUT_BYTES {
        return Err(Failure::new(
            "limit",
            format!("the input exceeds the {MAX_INPUT_BYTES}-byte limit"),
        ));
    }
    if ptr.is_null() {
        return Err(Failure::new(
            "request",
            "null input pointer with a non-zero length",
        ));
    }
    // SAFETY: `ptr` non è nullo, `len` è fra 1 e `MAX_INPUT_BYTES` (sotto
    // `isize::MAX`) e il chiamante garantisce che i byte siano leggibili,
    // inizializzati e fermi per tutta la chiamata (il contratto di questa
    // funzione). La fetta non esce dalla chiamata.
    Ok(unsafe { std::slice::from_raw_parts(ptr, len) })
}

fn layout(len: usize) -> Option<Layout> {
    if len == 0 || len > MAX_INPUT_BYTES {
        return None;
    }
    Layout::array::<u8>(len).ok()
}

/// Riserva `len` byte per un ingresso: nullo oltre il limite o senza
/// memoria, mai un panico. Per `len` zero un puntatore che non si usa.
#[no_mangle]
pub extern "C" fn fub_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return NonNull::<u8>::dangling().as_ptr();
    }
    let Some(layout) = layout(len) else {
        return ptr::null_mut();
    };
    // SAFETY: il layout ha dimensione non zero; `alloc` dà nullo se la
    // memoria non basta, e il nullo passa al chiamante.
    unsafe { alloc(layout) }
}

/// Libera un ingresso dato da [`fub_alloc`]. Nullo o `len` zero: niente.
///
/// # Safety
///
/// `ptr` deve venire da [`fub_alloc`]`(len)` con lo stesso `len`, non ancora
/// liberato.
#[no_mangle]
pub unsafe extern "C" fn fub_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    let Some(layout) = layout(len) else {
        return;
    };
    // SAFETY: `ptr` viene da `fub_alloc(len)` con questo layout e non è
    // ancora stato liberato (il contratto di questa funzione).
    unsafe { dealloc(ptr, layout) }
}

/// Aggiunge un carattere: `{"faces"}`.
///
/// # Safety
///
/// `(ptr, len)` dato da [`fub_alloc`] e scritto, o `len` zero.
#[no_mangle]
pub unsafe extern "C" fn fub_add_font(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let bytes = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = bytes
            .and_then(|bytes| b.docs.add_font(bytes))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Apre un pacchetto con le opzioni JSON: l'handle, o 0 con l'errore
/// nell'uscita; l'uscita è `{"handle", "pages"}`.
///
/// # Safety
///
/// Le due coppie come in [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_open(
    ptr: *const u8,
    len: usize,
    opts_ptr: *const u8,
    opts_len: usize,
) -> u32 {
    // SAFETY: il contratto di `input` è quello di questa funzione, per tutte e
    // due le coppie.
    let (package, options) = unsafe { (input(ptr, len), input(opts_ptr, opts_len)) };
    with_bridge(
        |b| match package.and_then(|p| options.and_then(|o| b.docs.open(p, o))) {
            Ok((handle, answer)) => {
                b.out = answer.into_bytes();
                handle
            }
            Err(failure) => {
                b.out = failure.to_json().into_bytes();
                0
            }
        },
    )
    .unwrap_or(0)
}

/// Un comando JSON: vedi [`Docs::command`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_cmd(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.command(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// La lista di disegno della pagina `page`.
#[no_mangle]
pub extern "C" fn fub_display(handle: Handle, page: u32) -> i32 {
    with_bridge(|b| {
        let outcome = b
            .docs
            .display(handle, page as usize)
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Come [`fub_display`] per la fascia della pagina fra le altezze `from` e `to`, in punti
/// (la pagina intera se `to` non viene dopo `from`). Con `watch` diverso da 0 i comandi
/// dopo dicono se la lista è cambiata (vedi [`Docs::display_in`]).
#[no_mangle]
pub extern "C" fn fub_display_in(handle: Handle, page: u32, from: f32, to: f32, watch: u32) -> i32 {
    let band = (from < to).then_some(Band {
        top: from,
        bottom: to,
    });
    with_bridge(|b| {
        let outcome = b
            .docs
            .display_in(handle, page as usize, band, watch != 0)
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Il punto `(x, y)` della pagina: `{"pos"}`. `within` dice in quale testo:
/// 0 quello che si vede lì, 1 l'intestazione o il piè di pagina, 2 soltanto il
/// corpo, 3 soltanto la parte `part`, 4 il testo della pagina solo se è proprio
/// lì (vedi [`Docs::hit`], [`Docs::hit_in`] e [`Docs::hit_seen`]).
#[no_mangle]
pub extern "C" fn fub_hit(
    handle: Handle,
    page: u32,
    x: f32,
    y: f32,
    within: u32,
    part: u32,
) -> i32 {
    with_bridge(|b| {
        let page = page as usize;
        let outcome = match within {
            0 | 1 => b.docs.hit(handle, page, x, y, within == 1),
            2 => b.docs.hit_in(handle, page, x, y, StoryRef::Body),
            4 => b.docs.hit_seen(handle, page, x, y),
            _ => b.docs.hit_in(handle, page, x, y, StoryRef::Part(part)),
        };
        b.answer(outcome.map(String::into_bytes))
    })
    .unwrap_or(FAILED)
}

/// Il cursore di una selezione: vedi [`Docs::caret`]; `len` 0 per quella
/// del documento.
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_caret(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.caret(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Gli oggetti di una pagina, sotto un punto o a certe posizioni: vedi
/// [`Docs::objects`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_objects(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.objects(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Mette o cambia un disegno di Fub: vedi [`Docs::set_drawing`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_set_drawing(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.set_drawing(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Lo stato dei comandi per il vassoio: una richiesta JSON `{"sel"?,
/// "ids"}` di `len` byte a `ptr`; la risposta di [`crate::api::Docs::state`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_state(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.state(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I paragrafi del corpo sulla pagina `page`, per il correttore di Fub:
/// la risposta di [`crate::api::Docs::proof_text`].
#[no_mangle]
pub extern "C" fn fub_proof_text(handle: Handle, page: u32) -> i32 {
    with_bridge(|b| {
        let outcome = b
            .docs
            .proof_text(handle, page as usize)
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I rettangoli dei pezzi che il correttore segna: una richiesta JSON
/// `{"page", "ranges"}` di `len` byte a `ptr`; la risposta di
/// [`crate::api::Docs::proof_rects`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_proof_rects(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.proof_rects(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Il testo scelto: una richiesta JSON `{"sel"}` di `len` byte a `ptr`; la
/// risposta di [`crate::api::Docs::selected_text`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_selected_text(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.selected_text(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Quante parole: una richiesta JSON `{"sel"}` di `len` byte a `ptr`; la
/// risposta di [`crate::api::Docs::count_words`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_count_words(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.count_words(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Dove sta un testo: una richiesta JSON `{"text", "from"}` di `len` byte a
/// `ptr`; la risposta di [`crate::api::Docs::find`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_find(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let req = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = req
            .and_then(|req| b.docs.find(handle, req))
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Quante pagine, o -1 con l'errore nell'uscita.
#[no_mangle]
pub extern "C" fn fub_page_count(handle: Handle) -> i32 {
    with_bridge(|b| match b.docs.page_count(handle) {
        Ok(n) => {
            b.out.clear();
            i32::try_from(n).unwrap_or(i32::MAX)
        }
        Err(failure) => {
            b.out = failure.to_json().into_bytes();
            FAILED
        }
    })
    .unwrap_or(FAILED)
}

/// Le misure della pagina: vedi [`Docs::page_size`].
#[no_mangle]
pub extern "C" fn fub_page_size(handle: Handle, page: u32) -> i32 {
    with_bridge(|b| {
        let outcome = b
            .docs
            .page_size(handle, page as usize)
            .map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I byte del pacchetto nell'uscita.
#[no_mangle]
pub extern "C" fn fub_serialize(handle: Handle) -> i32 {
    with_bridge(|b| {
        let outcome = b.docs.package(handle);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I caratteri che mancano: `{"fonts"}`.
#[no_mangle]
pub extern "C" fn fub_fonts_needed(handle: Handle) -> i32 {
    with_bridge(|b| {
        let outcome = b.docs.fonts_needed(handle).map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Rifà l'impaginazione dopo nuovi caratteri: `{"pages", "dirty", "revision"}`.
#[no_mangle]
pub extern "C" fn fub_relayout(handle: Handle) -> i32 {
    with_bridge(|b| {
        let outcome = b.docs.relayout(handle).map(String::into_bytes);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I byte della faccia `id` che una lista ha nominato.
#[no_mangle]
pub extern "C" fn fub_face(id: u32) -> i32 {
    with_bridge(|b| {
        let outcome = b.docs.face(id);
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// I byte dell'immagine con la chiave in ingresso (UTF-8): vedi
/// [`Docs::media`].
///
/// # Safety
///
/// Come [`fub_add_font`].
#[no_mangle]
pub unsafe extern "C" fn fub_media(handle: Handle, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: il contratto di `input` è quello di questa funzione.
    let key = unsafe { input(ptr, len) };
    with_bridge(|b| {
        let outcome = key
            .and_then(|key| {
                std::str::from_utf8(key)
                    .map_err(|_| Failure::new("request", "the image key is not UTF-8"))
            })
            .and_then(|key| b.docs.media(handle, key));
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Chiude il documento; l'uscita è vuota.
#[no_mangle]
pub extern "C" fn fub_close(handle: Handle) -> i32 {
    with_bridge(|b| {
        let outcome = b.docs.close(handle).map(|()| Vec::new());
        b.answer(outcome)
    })
    .unwrap_or(FAILED)
}

/// Dove comincia l'uscita dell'ultima chiamata.
#[no_mangle]
pub extern "C" fn fub_out_ptr() -> *const u8 {
    with_bridge(|b| b.out.as_ptr()).unwrap_or(NonNull::<u8>::dangling().as_ptr())
}

/// Quanti byte è lunga l'uscita dell'ultima chiamata.
#[no_mangle]
pub extern "C" fn fub_out_len() -> usize {
    with_bridge(|b| b.out.len()).unwrap_or(0)
}
