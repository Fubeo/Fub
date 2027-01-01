//! Gli indirizzi che escono dall'app: un link web di una nota, di una
//! lavagna o di una pagina delle impostazioni va al browser di sistema, un
//! `mailto:` al programma di posta.
//!
//! La shell li chiede come li chiederebbe a un browser, con `window.open` o
//! un'ancora `target="_blank"`. La webview da sola non ne fa niente: la
//! richiesta arriva qui ([`outside`]), la finestra nuova si rifiuta sempre e
//! l'indirizzo, se ha uno degli schemi ammessi, passa al sistema. Uno solo è il
//! punto d'uscita, e guarda lo schema da sé: la shell non è fidata, e uno
//! schema qualunque farebbe partire un programma qualunque.
//!
//! Al sistema va l'indirizzo come l'ha riscritto il parser, che comincia
//! sempre con il suo schema: non può sembrare un'opzione né un percorso. Il
//! programma si cerca come per le voci del vault (`print.rs`), mai nel `PATH`
//! e mai attraverso una shell.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Runtime, Url};

use crate::resources::{tell_main, ViewerEvent};

/// Gli schemi che escono, gli stessi che il sanitizer della shell lascia nei
/// link (`LINK_SCHEMES` di `ui/sanitize.ts`).
const SCHEMES: &[&str] = &["http", "https", "mailto"];

/// L'indirizzo più lungo che si passa, in byte: oltre, qualche sistema lo
/// taglierebbe senza dirlo.
const MAX_BYTES: usize = 8 * 1024;

/// Vero se `url` può uscire dall'app.
fn leaves(url: &Url) -> bool {
    SCHEMES.contains(&url.scheme())
        && (url.scheme() == "mailto" || url.has_host())
        && url.as_str().len() <= MAX_BYTES
}

/// La risposta a una finestra nuova chiesta dalla principale: mai una
/// finestra, e l'indirizzo al sistema. Chi aspetta il programma è un altro
/// thread: questo è quello della finestra.
pub(crate) fn outside<R: Runtime>(app: &AppHandle<R>, url: Url) -> NewWindowResponse<R> {
    let app = app.clone();
    std::thread::spawn(move || {
        if !(leaves(&url) && handed_over(&url)) {
            tell_main(&app, ViewerEvent::NotOpened { url: url.into() });
        }
    });
    NewWindowResponse::Deny
}

#[cfg(not(target_os = "windows"))]
fn handed_over(url: &Url) -> bool {
    crate::print::opener(url.as_str()).is_some_and(crate::print::launched)
}

/// `explorer.exe` spezza un indirizzo alle virgole, quindi qui si chiede alla
/// shell di Windows, che prende l'indirizzo intero.
#[cfg(target_os = "windows")]
fn handed_over(url: &Url) -> bool {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, address) = (wide("open"), wide(url.as_str()));
    // SAFETY: `verb` e `address` sono nostri, finiscono con lo zero e vivono
    // oltre la chiamata; i puntatori nulli sono ammessi per la finestra, i
    // parametri e la cartella.
    let code = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            address.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    // Oltre 32 è riuscita: lo dice la documentazione di `ShellExecuteW`.
    code as usize > 32
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(address: &str) -> bool {
        leaves(&Url::parse(address).unwrap())
    }

    #[test]
    fn web_pages_and_mail_leave_the_app() {
        for address in [
            "https://example.org/a?b=c,d&e=f#g",
            "http://example.org/",
            "HTTPS://example.org/",
            "mailto:a@example.org?subject=ciao",
        ] {
            assert!(ok(address), "{address}");
        }
    }

    #[test]
    fn every_other_scheme_stays_inside() {
        for address in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,ciao",
            "about:blank",
            "fub://open/nota",
            "tauri://localhost/",
            "smb://server/cartella",
            "ms-msdt:/id",
            "vbscript:x",
        ] {
            assert!(!ok(address), "{address}");
        }
    }

    #[test]
    fn an_address_too_long_is_refused_whole() {
        let long = format!("https://example.org/{}", "a".repeat(MAX_BYTES));
        assert!(!ok(&long));
    }

    /// Ciò che parte comincia con lo schema: mai con un trattino, mai con uno
    /// spazio o un a capo che ne farebbe un altro argomento.
    #[test]
    fn the_address_cannot_read_as_an_option() {
        for raw in ["  https://example.org/a b", "https://example.org/\n--help"] {
            let url = Url::parse(raw).unwrap();
            assert!(url.as_str().starts_with("https://"), "{url}");
            assert!(!url.as_str().contains(char::is_whitespace), "{url}");
        }
    }
}
