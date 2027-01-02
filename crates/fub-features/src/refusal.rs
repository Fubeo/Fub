//! Un errore detto **dentro la frase di un altro**: «Non spostate: «a.md» (c'è
//! già un elemento con quel nome…)».
//!
//! La `Display` di [`PluginError`] è la riga di un log («already exists:
//! a.md»), e il suo testo può essere una chiave che qui nessuno risolverebbe
//! più, perché un argomento è una stringa già composta. Chi deve mettere un
//! errore in una frase passa da qui: [`reason`] dà la clausola nella lingua di
//! chi usa Fub, e manda la forma tecnica al log.

use fub_abi::command::Failure;
use fub_abi::error::PluginError;
use fub_abi::text::{StringCatalog, Strings};
use fub_abi::traits::HostApi;

/// La clausola di ogni specie, in italiano e in inglese: che cosa non va, poi
/// che cosa fare. Senza maiuscola né punto, perché sta fra parentesi o dopo i
/// due punti.
fn of_kind(error: &PluginError) -> (&'static str, &'static str) {
    match error {
        PluginError::AlreadyExists(_) => (
            "c'è già un elemento con quel nome: rinominane uno, o scegli un altro posto",
            "there is already an item with that name: rename one of them, or choose another place",
        ),
        PluginError::NotFound(_) => (
            "l'elemento non c'è più: controlla se è stato spostato, rinominato o cestinato",
            "the item is no longer there: check whether it was moved, renamed or trashed",
        ),
        PluginError::Conflict(_) => (
            "nel frattempo è cambiato: guarda com'è adesso e riprova",
            "it changed in the meantime: look at it as it is now and try again",
        ),
        PluginError::BadArgs(_) => (
            "Fub non accetta questo nome o questo contenuto: controllalo e riprova",
            "Fub does not accept this name or this content: check it and try again",
        ),
        PluginError::PermissionDenied(_) => (
            "non c'è il permesso di farlo: controlla i permessi del file e della cartella",
            "there is no permission to do it: check the permissions of the file and the folder",
        ),
        // Anche un file troppo grande o senza un formato che lo legga: il
        // kernel risponde con la stessa specie.
        PluginError::Unserved(_) => (
            "Fub qui non può farlo: il file può essere troppo grande o di un formato che non \
             legge, o la funzione può essere spenta nelle impostazioni",
            "Fub cannot do it here: the file may be too large or in a format it does not read, \
             or the feature may be turned off in the settings",
        ),
        PluginError::UnknownCommand(_)
        | PluginError::UnknownView(_)
        | PluginError::UnknownJob(_) => (
            "questa funzione qui non è disponibile: controlla che sia accesa nelle impostazioni",
            "this feature is not available here: check that it is turned on in the settings",
        ),
        PluginError::Io(_) => (
            "un file non si è potuto leggere o scrivere: controlla lo spazio sul disco, i \
             permessi, e che non sia aperto in un altro programma",
            "a file could not be read or written: check the disk space, the permissions, and \
             that it is not open in another program",
        ),
        PluginError::Cancelled(_) => (
            "è stato fermato prima della fine: riprova",
            "it was stopped before the end: try again",
        ),
        PluginError::Internal(_) => (
            "c'è stato un problema imprevisto: riprova, e se succede ancora segnalalo",
            "something unexpected went wrong: try again, and report it if it happens again",
        ),
    }
}

/// Il perché di `error`, pronto per stare dentro un'altra frase. Un errore di
/// chi chiama, con la sua frase in `catalogs`, tiene quella; degli altri, che
/// portano un percorso o la prosa di un log, si dice la specie.
pub(crate) fn reason(
    error: &PluginError,
    catalogs: &[StringCatalog],
    host: &dyn HostApi,
) -> String {
    tracing::warn!(%error, "un errore è finito nella frase di un esito");
    own(error, catalogs, host).unwrap_or_else(|| kind(error, host))
}

/// `error` com'è, ma un guasto del disco detto con la frase della sua specie.
///
/// Un `Io` che arriva dall'host porta la riga di un log («I/O su /percorso:
/// Permission denied (os error 13)»), e chi ha chiesto il comando la mette
/// nella sua frase («Non riesco a mettere «Idee» nel cestino: …»). Le altre
/// specie restano: il loro testo può essere l'id su cui il chiamante decide.
pub(crate) fn disk_in_words(mut error: PluginError, host: &dyn HostApi) -> PluginError {
    if matches!(&error, PluginError::Io(text) if text.as_literal().is_some()) {
        let said = reason(&error, &[], host);
        *error.message_mut() = said.into();
    }
    error
}

/// La frase che `error` porta già, se la sua chiave è di `catalogs`.
fn own(error: &PluginError, catalogs: &[StringCatalog], host: &dyn HostApi) -> Option<String> {
    let locale = host.user_locale();
    let strings = Strings::new(catalogs, "it", &locale);
    let message = error.message().as_message()?;
    strings.template(&message.key)?;
    Some(
        strings
            .render(error.message())
            .trim_end_matches('.')
            .to_string(),
    )
}

fn kind(error: &PluginError, host: &dyn HostApi) -> String {
    let (it, en) = of_kind(error);
    // Le due righe passano dalla stessa scelta della lingua dei cataloghi.
    let catalogs = [
        StringCatalog::new("it").with("kind", it),
        StringCatalog::new("en").with("kind", en),
    ];
    let locale = host.user_locale();
    Strings::new(&catalogs, "it", &locale).render(&fub_abi::text::Text::key("kind"))
}

/// I perché dei guasti, in una riga: `«nota.md» (nel frattempo è cambiato…)`.
///
/// Un guasto senza soggetto viene da un altro comando, di cui il kernel ha già
/// risolto la frase: quella resta, e la specie le sta accanto perché può anche
/// essere solo un percorso.
pub(crate) fn why(failures: &[Failure], catalogs: &[StringCatalog], host: &dyn HostApi) -> String {
    let said = |failure: &Failure| {
        let error = &failure.error;
        let literal = error.message().as_literal().filter(|text| !text.is_empty());
        match (&failure.subject, literal) {
            (Some(doc), _) => format!("«{doc}» ({})", reason(error, catalogs, host)),
            (None, Some(text)) => format!(
                "{} ({})",
                text.trim_end_matches('.'),
                reason(error, catalogs, host)
            ),
            (None, None) => reason(error, catalogs, host),
        }
    };
    failures.iter().map(said).collect::<Vec<_>>().join("; ")
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use fub_abi::locale::Locale;
    use fub_abi::text::Text;
    use fub_abi::traits::HostEnv;
    use fub_sdk::testing::MemoryHost;

    /// Un host che parla `language`.
    pub(crate) fn speaking(language: &str) -> MemoryHost {
        MemoryHost::new().with_locale(Locale {
            language: language.into(),
            ..Locale::default()
        })
    }

    /// `text` com'è a schermo per `host`, e il presidio comune: dentro non ci
    /// sono né i prefissi tecnici di `PluginError` né una chiave di catalogo.
    pub(crate) fn plain(host: &MemoryHost, catalogs: &[StringCatalog], text: &Text) -> String {
        let locale = host.user_locale();
        let said = Strings::new(catalogs, "it", &locale).render(text);
        for technical in [
            "already exists: ",
            "not found: ",
            "invalid arguments: ",
            "permission denied: ",
            "internal plugin error: ",
            "document changed in the meantime: ",
            "no index serves this query: ",
            "cancelled: ",
            "I/O error: ",
            "err.",
            "{",
        ] {
            assert!(!said.contains(technical), "«{technical}» in «{said}»");
        }
        said
    }

    /// Un guasto del disco esce in parole, nella lingua di chi legge e con la
    /// sua specie; un errore con la sua frase, o di un'altra specie, non cambia.
    #[test]
    fn a_disk_error_is_told_in_words_and_keeps_its_kind() {
        for (language, expected) in [
            ("it", "un file non si è potuto leggere o scrivere"),
            ("en", "a file could not be read or written"),
        ] {
            let host = speaking(language);
            let raw = "I/O su /v/a.md: Permission denied (os error 13)";
            let told = disk_in_words(PluginError::Io(raw.into()), &host);
            assert!(matches!(told, PluginError::Io(_)));
            let said = plain(&host, &[], told.message());
            assert!(said.starts_with(expected), "{said}");
            let id = Text::from("a.md");
            for kept in [
                PluginError::Io(Text::key("sua.frase")),
                PluginError::NotFound(id),
            ] {
                assert_eq!(disk_in_words(kept.clone(), &host), kept);
            }
        }
    }

    /// Ogni specie dice due cose, che cosa non va e che cosa fare, nelle due
    /// lingue; e la forma tecnica resta fuori.
    #[test]
    fn every_kind_has_its_sentence_in_both_languages() {
        let kinds: [fn(Text) -> PluginError; 12] = [
            PluginError::UnknownCommand,
            PluginError::UnknownView,
            PluginError::UnknownJob,
            PluginError::BadArgs,
            PluginError::PermissionDenied,
            PluginError::Internal,
            PluginError::Conflict,
            PluginError::Unserved,
            PluginError::Cancelled,
            PluginError::NotFound,
            PluginError::AlreadyExists,
            PluginError::Io,
        ];
        for kind in kinds {
            let error = kind("a/Uno.md".into());
            let [it, en] = ["it", "en"].map(|language| {
                let host = speaking(language);
                let text = reason(&error, &[], &host);
                assert!(text.contains(": "), "che cosa fare: {text}");
                assert!(!text.contains("a/Uno.md"), "{text}");
                plain(&host, &[], &text.into())
            });
            assert_ne!(it, en);
        }
    }

    /// Una frase di chi chiama resta la sua, una chiave di altri non esce mai.
    #[test]
    fn only_a_resolved_sentence_is_kept() {
        let catalogs = [StringCatalog::new("it").with("err.mine", "Manca «{doc}».")];
        let host = speaking("it");
        let mine = PluginError::NotFound(Text::message(
            "err.mine",
            vec![fub_abi::text::Arg::text("doc", "a.md")],
        ));
        assert_eq!(reason(&mine, &catalogs, &host), "Manca «a.md»");
        let foreign = PluginError::NotFound(Text::key("err.foreign"));
        assert!(reason(&foreign, &catalogs, &host).starts_with("l'elemento non c'è più"));
    }

    /// Un passo dell'annullamento è un comando: la frase che il kernel ha già
    /// composto non si perde.
    #[test]
    fn a_failure_without_a_subject_keeps_what_it_says() {
        let host = speaking("it");
        let failure = Failure::other(PluginError::Internal("Il foglio è nel cestino.".into()));
        let text = why(&[failure], &[], &host);
        assert!(
            text.starts_with("Il foglio è nel cestino (c'è stato un problema"),
            "{text}"
        );
    }
}
