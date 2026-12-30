//! I riferimenti a carattere di una pagina: numerici e con tutti i nomi
//! dell'HTML (`&copy;`, `&eacute;`), come li mostra il browser.
//!
//! La gemella `decodeEntities` di `apps/clipper/src/convert.js` ha una tabella
//! corta: riceve la pagina dal browser, che ha già sciolto tutto fuorché
//! `&amp;`, `&lt;`, `&gt;`, `&quot;` e `&nbsp;`. Un file importato, invece, è
//! come l'ha scritto chi l'ha fatto.

use std::collections::HashMap;
use std::sync::OnceLock;

/// Il testo del nome fra `&` e `;`, dalla tabella dell'HTML.
fn named(name: &str) -> Option<&'static str> {
    static NAMES: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    NAMES
        .get_or_init(|| {
            ::entities::ENTITIES
                .iter()
                .filter_map(|known| {
                    let name = known.entity.strip_prefix('&')?.strip_suffix(';')?;
                    Some((name, known.characters))
                })
                .collect()
        })
        .get(name)
        .copied()
}

/// Scioglie i riferimenti a carattere in una passata sola: `&amp;lt;` è
/// `&lt;`, e un nome sconosciuto resta com'è.
pub(super) fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        match entity_at(rest) {
            Some((decoded, len)) => {
                out.push_str(&decoded);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// Il riferimento a carattere all'inizio di `s` (che comincia con `&`) e la
/// sua lunghezza: `&#x` e da uno a sei esadecimali, `&#` e da una a sette
/// cifre, o un nome di 2..=32 lettere e cifre, sempre chiusi da `;`.
fn entity_at(s: &str) -> Option<(String, usize)> {
    let b = s.as_bytes();
    let run = |from: usize, max: usize, ok: fn(&u8) -> bool| {
        b.get(from..).map_or(0, |tail| {
            tail.iter().take(max).take_while(|c| ok(c)).count()
        })
    };
    let closed = |end: usize| b.get(end) == Some(&b';');
    let numeric = |digits: &str, radix: u32| {
        let code = u32::from_str_radix(digits, radix).unwrap_or(0);
        let valid = code != 0 && !(0xd800..=0xdfff).contains(&code);
        char::from_u32(code)
            .filter(|_| valid)
            .unwrap_or('\u{fffd}')
            .to_string()
    };
    match (b.get(1), b.get(2)) {
        (Some(b'#'), Some(b'x' | b'X')) => {
            let n = run(3, 6, u8::is_ascii_hexdigit);
            (n > 0 && closed(3 + n)).then(|| (numeric(&s[3..3 + n], 16), 4 + n))
        }
        (Some(b'#'), _) => {
            let n = run(2, 7, u8::is_ascii_digit);
            (n > 0 && closed(2 + n)).then(|| (numeric(&s[2..2 + n], 10), 3 + n))
        }
        (Some(first), _) if first.is_ascii_alphabetic() => {
            let n = run(2, 31, u8::is_ascii_alphanumeric);
            (n > 0 && closed(2 + n)).then(|| {
                let name = &s[1..2 + n];
                let decoded = named(name).unwrap_or(&s[..3 + n]);
                (decoded.to_string(), 3 + n)
            })
        }
        _ => None,
    }
}
