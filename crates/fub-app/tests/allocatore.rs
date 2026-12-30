//! Il limite delle arene vale davvero nella glibc, contate da `malloc_info`.
//! Un file da solo: il limite conta se arriva prima dei thread del processo.
#![cfg(all(target_os = "linux", target_env = "gnu"))]

use std::sync::{Arc, Barrier};

/// Quante arene ha adesso il processo.
fn arene() -> usize {
    let mut testo: *mut libc::c_char = std::ptr::null_mut();
    let mut lungo: libc::size_t = 0;
    // SAFETY: `open_memstream` scrive nei due puntatori, vivi fino a `fclose`;
    // dopo, `testo` è una stringa della glibc che si libera con `free`.
    let xml = unsafe {
        let file = libc::open_memstream(&mut testo, &mut lungo);
        assert!(!file.is_null());
        assert_eq!(libc::malloc_info(0, file), 0);
        libc::fclose(file);
        let xml = std::ffi::CStr::from_ptr(testo)
            .to_string_lossy()
            .into_owned();
        libc::free(testo.cast());
        xml
    };
    xml.matches("<heap nr=").count()
}

#[test]
fn tanti_thread_insieme_restano_su_due_arene() {
    assert!(fub_app_lib::allocatore::limita());
    let insieme = Arc::new(Barrier::new(17));
    let thread: Vec<_> = (0..16)
        .map(|_| {
            let insieme = Arc::clone(&insieme);
            std::thread::spawn(move || {
                let tenuto = vec![1u8; 100_000];
                insieme.wait();
                insieme.wait();
                tenuto.len()
            })
        })
        .collect();
    insieme.wait();
    let contate = arene();
    insieme.wait();
    for t in thread {
        assert_eq!(t.join().unwrap(), 100_000);
    }
    assert_eq!(contate, fub_app_lib::allocatore::ARENE as usize);
}
