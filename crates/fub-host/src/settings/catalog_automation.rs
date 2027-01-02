//! Perché un collegamento `fub://` o una cattura si rifiuta, in ogni lingua:
//! le ragioni di `crate::automation`, da mostrare dopo «Il collegamento non è
//! valido:» o da sole. I nomi fra virgolette sono quelli dei parametri, com'è
//! scritto nel collegamento.

use super::*;

pub(super) fn automation_it(it: StringCatalog) -> StringCatalog {
    it
    .with(
        "host.link.empty",
        "«{what}» è vuoto: serve un valore.",
    )
    .with(
        "host.link.too_long_bytes",
        "«{what}» è troppo lungo: il massimo è {max} byte.",
    )
    .with(
        "host.link.too_long_chars",
        "«{what}» è troppo lungo: il massimo è {max} caratteri.",
    )
    .with(
        "host.link.too_large",
        "«{what}» è troppo grande: il massimo è {size}.",
    )
    .with(
        "host.link.bad_chars",
        "«{what}» contiene caratteri che lì non sono ammessi: toglili e riprova.",
    )
    .with(
        "host.link.outside",
        "«{what}» non è un percorso valido dentro il vault: scrivilo a partire dalla cartella del vault, senza «..» e senza caratteri riservati.",
    )
    .with(
        "host.link.value",
        "«{what}» ha un valore che Fub non riconosce: controlla com'è scritto.",
    )
    .with(
        "host.link.only",
        "«{what}» può valere soltanto: {value}.",
    )
    .with(
        "host.link.date",
        "«date» vuole un giorno che esiste, fra il 1970 e il 2100, scritto come 2027-01-31.",
    )
    .with(
        "host.link.web_address",
        "«source_url» vuole un indirizzo web completo, http o https, senza spazi e senza nome utente o password.",
    )
    .with(
        "host.link.note_needed",
        "per aggiungere a una nota serve «note», cioè quale nota.",
    )
    .with(
        "host.link.properties",
        "«properties» vuole un oggetto JSON, con nomi non vuoti e lunghi al più 128 byte.",
    )
    .with(
        "host.link.no_action",
        "dopo «fub://» serve soltanto l'azione, come in «fub://open?note=Diario».",
    )
    .with(
        "host.link.unknown_action",
        "Fub non conosce l'azione «{action}». Ci sono open, new, daily, unique, search, capture e choose-vault.",
    )
    .with(
        "host.link.unknown_param",
        "l'azione «{action}» non ha un parametro «{what}»: toglilo.",
    )
    .with(
        "host.link.twice",
        "«{what}» è scritto due volte: lasciane uno.",
    )
    .with(
        "host.link.unnamed",
        "c'è un parametro senza nome o con un nome troppo lungo.",
    )
    .with(
        "host.link.search_empty",
        "una ricerca vuole almeno uno fra «q», «tag» e «folder».",
    )
    .with(
        "host.link.callback",
        "chiede di aprire un altro indirizzo quando ha finito, e Fub non lo fa. Togli «success_callback» e «error_callback».",
    )
}

pub(super) fn automation_en(en: StringCatalog) -> StringCatalog {
    en
    .with(
        "host.link.empty",
        "“{what}” is empty: it needs a value.",
    )
    .with(
        "host.link.too_long_bytes",
        "“{what}” is too long: the limit is {max} bytes.",
    )
    .with(
        "host.link.too_long_chars",
        "“{what}” is too long: the limit is {max} characters.",
    )
    .with(
        "host.link.too_large",
        "“{what}” is too large: the limit is {size}.",
    )
    .with(
        "host.link.bad_chars",
        "“{what}” contains characters that are not allowed there: remove them and try again.",
    )
    .with(
        "host.link.outside",
        "“{what}” is not a valid path inside the vault: write it starting from the vault folder, without “..” and without reserved characters.",
    )
    .with(
        "host.link.value",
        "“{what}” has a value Fub does not recognise: check how it is written.",
    )
    .with(
        "host.link.only",
        "“{what}” can only be: {value}.",
    )
    .with(
        "host.link.date",
        "“date” needs a day that exists, between 1970 and 2100, written like 2027-01-31.",
    )
    .with(
        "host.link.web_address",
        "“source_url” needs a complete web address, http or https, without spaces and without a user name or password.",
    )
    .with(
        "host.link.note_needed",
        "adding to a note needs “note”, that is, which note.",
    )
    .with(
        "host.link.properties",
        "“properties” needs a JSON object, with names that are not empty and at most 128 bytes long.",
    )
    .with(
        "host.link.no_action",
        "after “fub://” only the action goes, as in “fub://open?note=Journal”.",
    )
    .with(
        "host.link.unknown_action",
        "Fub does not know the action “{action}”. There are open, new, daily, unique, search, capture and choose-vault.",
    )
    .with(
        "host.link.unknown_param",
        "the action “{action}” has no parameter “{what}”: remove it.",
    )
    .with(
        "host.link.twice",
        "“{what}” is written twice: keep one.",
    )
    .with(
        "host.link.unnamed",
        "there is a parameter with no name or with a name that is too long.",
    )
    .with(
        "host.link.search_empty",
        "a search needs at least one of “q”, “tag” and “folder”.",
    )
    .with(
        "host.link.callback",
        "it asks to open another address when it is done, and Fub does not do that. Remove “success_callback” and “error_callback”.",
    )
}
