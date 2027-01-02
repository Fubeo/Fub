//! Le parole del pannello dei collegamenti, in italiano e in inglese.

use super::*;

/// Le stringhe del pannello backlink, nelle due lingue che questo repo scrive.
///
/// Il catalogo sta **qui e non nella shell** perché è di chi lo scrive: un
/// plugin di terzi porterà il proprio nel proprio manifest, e la shell non deve
/// conoscere le chiavi di nessuno. Le chiavi sono nude — la qualifica è il
/// catalogo stesso, che appartiene a un componente solo.
pub fn catalog() -> Vec<StringCatalog> {
    crate::formats::speaking(vec![
        StringCatalog::new("it")
            .with(VIEW_TITLE, "Collegamenti")
            .with(NO_ACTIVE_DOC, "Nessuna nota aperta.")
            .with(INCOMING, "In entrata")
            .with(PROPERTY_LINKS, "Dalle proprietà")
            .with(PROPERTY_LINKS_COUNT, "Dalle proprietà · {count}")
            .with(PROPERTY_LINK_KEYS, "Proprietà: {keys}")
            .with(
                EMPTY_PROPERTY_LINKS,
                "Nessuna nota la nomina in una proprietà.",
            )
            .with(OUTGOING, "In uscita")
            .with(UNLINKED, "Menzioni non collegate")
            .with(OUTBOUND_UNLINKED, "Menzioni uscenti non collegate")
            .with(
                FILTER_STATE,
                "Filtra le menzioni (come nella ricerca: tag:progetto, path:note/…)",
            )
            .with(FILTER_INVALID, "Il filtro non si legge dal carattere {at}.")
            .with(
                FILTER_INVALID_JSON,
                "Il filtro JSON non si legge dal carattere {at}: correggilo lì, o scrivilo come \
                 nella ricerca.",
            )
            .with(FILTER_TOO_LONG, "Il filtro è troppo lungo: accorcialo.")
            .with(
                FILTER_TOO_MANY,
                "Il filtro ha troppe condizioni: togline qualcuna.",
            )
            .with(
                MENTION_CHANGED,
                "La menzione è cambiata: il pannello si aggiorna.",
            )
            .with(NOTE_CHANGED, "La nota è cambiata: il pannello si aggiorna.")
            .with(EMPTY, "Nessun collegamento entrante.")
            .with(EMPTY_OUTGOING, "Nessun collegamento uscente.")
            .with(EMPTY_UNLINKED, "Nessuna menzione non collegata.")
            .with(FAILED, "Impossibile caricare questa sezione.")
            .with(
                MENTIONS_NEED_SEARCH,
                "Le menzioni si cercano nel testo delle note: serve la ricerca, che \
                 in questo vault non è attiva.",
            )
            .with(
                MENTIONS_ONLY_IN_NOTES,
                "Le menzioni uscenti si cercano nel testo di una nota: questo \
                 documento non è una nota, quindi non ne ha.",
            )
            .with(
                MENTIONS_NOTE_TOO_LONG,
                "Questa nota è troppo lunga per cercarci le menzioni.",
            )
            .with(CONVERT_LABEL, "Collega")
            .with(INCOMING_COUNT, "In entrata · {count}")
            .with(OUTGOING_COUNT, "In uscita · {count}")
            .with(UNLINKED_COUNT, "Menzioni non collegate · {count}")
            .with(
                OUTBOUND_UNLINKED_COUNT,
                "Menzioni uscenti non collegate · {count}",
            )
            .with(FILTER_SECTION, "Filtro avanzato")
            .with(STATUS_TITLE, "Collegamenti entranti")
            .with(STATUS_COUNT, "In entrata: {count}")
            .with(format!("{MENTION_LINK}.title"), "Collega la menzione")
            .with(
                format!("{MENTION_LINK}.desc"),
                "Trasforma una menzione non collegata in un collegamento alla nota, \
                 se il testo è ancora quello letto e non è già un collegamento o \
                 codice.",
            )
            .with(format!("{MENTION_LINK}.doc.title"), "Nota")
            .with(
                format!("{MENTION_LINK}.doc.desc"),
                "La nota che contiene la menzione.",
            )
            .with(format!("{MENTION_LINK}.target.title"), "Bersaglio")
            .with(
                format!("{MENTION_LINK}.target.desc"),
                "La nota a cui porta il collegamento.",
            )
            .with(format!("{MENTION_LINK}.mention.title"), "Menzione")
            .with(
                format!("{MENTION_LINK}.mention.desc"),
                "Le parole da collegare, come sono scritte.",
            )
            .with(format!("{MENTION_LINK}.start.title"), "Inizio")
            .with(
                format!("{MENTION_LINK}.start.desc"),
                "Dove comincia la menzione, in byte.",
            )
            .with(format!("{MENTION_LINK}.end.title"), "Fine")
            .with(
                format!("{MENTION_LINK}.end.desc"),
                "Dove finisce la menzione, in byte.",
            )
            .with(format!("{MENTION_LINK}.revision.title"), "Revisione")
            .with(
                format!("{MENTION_LINK}.revision.desc"),
                "La revisione della nota che è stata letta.",
            )
            .with(mentions::N_LINKED, "Collegata «{mention}» in {doc}")
            .with(mentions::P_LINK, "Collegherebbe «{mention}» in {doc}")
            .with(mentions::U_LINK, "il collegamento di «{mention}» in {doc}")
            .with(
                mentions::E_CHANGED,
                "{doc} è cambiata da quando è stata letta: non ho collegato niente. Il \
                 pannello si aggiorna.",
            )
            .with(
                mentions::E_NOT_A_MENTION,
                "«{mention}» lì non è più una menzione da collegare (è già un \
                 collegamento, o sta nel codice): non ho collegato niente.",
            )
            .with(
                mentions::E_ARGS,
                "Per collegare una menzione servono la nota, il bersaglio, le parole, \
                 dove stanno e la revisione letta.",
            ),
        StringCatalog::new("en")
            .with(STATUS_TITLE, "Incoming links")
            .with(STATUS_COUNT, "Incoming: {count}")
            .with(VIEW_TITLE, "Links")
            .with(NO_ACTIVE_DOC, "No note open.")
            .with(INCOMING, "Incoming")
            .with(PROPERTY_LINKS, "From properties")
            .with(PROPERTY_LINKS_COUNT, "From properties · {count}")
            .with(PROPERTY_LINK_KEYS, "Properties: {keys}")
            .with(EMPTY_PROPERTY_LINKS, "No note names it in a property.")
            .with(OUTGOING, "Outgoing")
            .with(UNLINKED, "Unlinked mentions")
            .with(OUTBOUND_UNLINKED, "Outgoing unlinked mentions")
            .with(
                FILTER_STATE,
                "Filter mentions (as in search: tag:project, path:notes/…)",
            )
            .with(
                FILTER_INVALID,
                "The filter cannot be read from character {at}.",
            )
            .with(
                FILTER_INVALID_JSON,
                "The JSON filter cannot be read from character {at}: fix it there, or write it as \
                 in the search.",
            )
            .with(FILTER_TOO_LONG, "The filter is too long: shorten it.")
            .with(
                FILTER_TOO_MANY,
                "The filter has too many conditions: remove some.",
            )
            .with(
                MENTION_CHANGED,
                "The mention changed: the panel is refreshing.",
            )
            .with(NOTE_CHANGED, "The note changed: the panel is refreshing.")
            .with(EMPTY, "No backlinks.")
            .with(EMPTY_OUTGOING, "No outgoing links.")
            .with(EMPTY_UNLINKED, "No unlinked mentions.")
            .with(FAILED, "Could not load this section.")
            .with(
                MENTIONS_NEED_SEARCH,
                "Mentions are found in the notes' text: this needs search, which is \
                 not active in this vault.",
            )
            .with(
                MENTIONS_ONLY_IN_NOTES,
                "Outgoing mentions are found in the text of a note: this document \
                 is not a note, so it has none.",
            )
            .with(
                MENTIONS_NOTE_TOO_LONG,
                "This note is too long to search for mentions.",
            )
            .with(CONVERT_LABEL, "Link")
            .with(INCOMING_COUNT, "Incoming · {count}")
            .with(OUTGOING_COUNT, "Outgoing · {count}")
            .with(UNLINKED_COUNT, "Unlinked mentions · {count}")
            .with(
                OUTBOUND_UNLINKED_COUNT,
                "Outgoing unlinked mentions · {count}",
            )
            .with(FILTER_SECTION, "Advanced filter")
            .with(format!("{MENTION_LINK}.title"), "Link the mention")
            .with(
                format!("{MENTION_LINK}.desc"),
                "Turns an unlinked mention into a link to the note, if the text \
                 is still the one that was read and is not already a link or code.",
            )
            .with(format!("{MENTION_LINK}.doc.title"), "Note")
            .with(
                format!("{MENTION_LINK}.doc.desc"),
                "The note that holds the mention.",
            )
            .with(format!("{MENTION_LINK}.target.title"), "Target")
            .with(
                format!("{MENTION_LINK}.target.desc"),
                "The note the link points to.",
            )
            .with(format!("{MENTION_LINK}.mention.title"), "Mention")
            .with(
                format!("{MENTION_LINK}.mention.desc"),
                "The words to link, as written.",
            )
            .with(format!("{MENTION_LINK}.start.title"), "Start")
            .with(
                format!("{MENTION_LINK}.start.desc"),
                "Where the mention starts, in bytes.",
            )
            .with(format!("{MENTION_LINK}.end.title"), "End")
            .with(
                format!("{MENTION_LINK}.end.desc"),
                "Where the mention ends, in bytes.",
            )
            .with(format!("{MENTION_LINK}.revision.title"), "Revision")
            .with(
                format!("{MENTION_LINK}.revision.desc"),
                "The revision of the note that was read.",
            )
            .with(mentions::N_LINKED, "Linked “{mention}” in {doc}")
            .with(mentions::P_LINK, "Would link “{mention}” in {doc}")
            .with(mentions::U_LINK, "linking “{mention}” in {doc}")
            .with(
                mentions::E_CHANGED,
                "{doc} changed since it was read: nothing was linked. The panel is \
                 refreshing.",
            )
            .with(
                mentions::E_NOT_A_MENTION,
                "“{mention}” is no longer an unlinked mention there (it is already \
                 a link, or it sits in code): nothing was linked.",
            )
            .with(
                mentions::E_ARGS,
                "To link a mention, Fub needs the note, the target, the words, \
                 where they are and the revision that was read.",
            ),
    ])
}

#[cfg(test)]
mod tests {
    use super::super::filter_query;
    use super::*;
    use crate::refusal::tests::{plain, speaking};
    use fub_abi::traits::HostApi;

    /// Un filtro JSON scritto male dice dove, non la prosa del parser.
    #[test]
    fn a_broken_json_filter_says_where_in_words() {
        for (language, expected) in [("it", "correggilo lì"), ("en", "fix it there")] {
            let mut host = speaking(language).with_instance("backlinks-1");
            let api: &mut dyn HostApi = &mut host;
            api.set_view_state(FILTER_STATE, Some("{x".into())).unwrap();
            let error = filter_query(&host).expect_err("non si legge");
            let text = plain(&host, &catalog(), error.message());
            assert!(text.contains(expected), "{text}");
            assert!(!text.contains("key must be"), "{text}");
        }
    }
}
