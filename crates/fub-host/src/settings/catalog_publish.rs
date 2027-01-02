//! I testi della pubblicazione sul sito, in ogni lingua: fuori da
//! `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane della pubblicazione.
pub(super) fn publish_it(it: StringCatalog) -> StringCatalog {
    it.with(
        "host.publish.open_comment",
        "Il sito non è stato pubblicato: nel testo di «{doc}» c'è un «%%» che non chiude un commento, e ciò che lo segue potrebbe essere scritto solo per te. Se è un commento, chiudilo con un altro «%%» nello stesso paragrafo; se è testo, scrivi i due segni come codice, fra apici inversi.",
    )
    .with(
        "host.publish.link_outside",
        "Il sito non è stato pubblicato: in «{doc}» il link a «{target}» porta a qualcosa che nel sito non c'è. Pubblica anche quella nota, oppure togli il link.",
    )
    .with(
        "host.publish.image_outside",
        "Il sito non è stato pubblicato: in «{doc}» l'immagine «{target}» non è fra quelle da pubblicare. Scrivi il suo percorso nella proprietà publish_assets della nota, oppure togli l'immagine.",
    )
    .with(
        "host.publish.construct",
        "Il sito non è stato pubblicato: «{doc}» contiene qualcosa che una pagina del sito non sa mostrare ({what}).",
    )
    .with(
        "host.publish.names_hidden",
        "Il sito non è stato pubblicato: nel testo di «{doc}» si legge «{name}», il nome di un file che non è pubblico. Toglilo dal testo, oppure pubblica anche quel file.",
    )
    .with(
        "host.publish.unsafe_page",
        "Il sito non è stato pubblicato: il percorso di «{doc}» non può diventare una pagina del sito. Rinomina o sposta la nota, oppure togli publish.",
    )
    .with(
        "host.publish.assets_not_a_list",
        "Il sito non è stato pubblicato: in «{doc}» la proprietà publish_assets deve essere un elenco di percorsi.",
    )
    .with(
        "host.publish.unsafe_asset",
        "Il sito non è stato pubblicato: in «{doc}» la proprietà publish_assets nomina «{asset}», un percorso che il sito non può servire.",
    )
    .with(
        "host.publish.asset_missing",
        "Il sito non è stato pubblicato: «{asset}», scritto in publish_assets, non è fra i documenti del vault.",
    )
    .with(
        "host.publish.asset_too_big",
        "Il sito non è stato pubblicato: con «{asset}» si superano i 4 MB per file o i 32 MB in tutto.",
    )
    .with(
        "host.publish.asset_kind",
        "Il sito non è stato pubblicato: «{asset}» non è un file che il sito sa servire.",
    )
    .with(
        "host.publish.needs_preview",
        "Prima di pubblicare fai una prova del sito.",
    )
    .with(
        "host.publish.changed",
        "Il vault è cambiato dopo la prova: falla di nuovo, poi pubblica.",
    )
    .with(
        "host.publish.empty",
        "Nessuna nota è segnata da pubblicare. Per togliere il sito dalla rete usa «Ritira il sito».",
    )
}

/// Le righe inglesi della pubblicazione.
pub(super) fn publish_en(en: StringCatalog) -> StringCatalog {
    en.with(
        "host.publish.open_comment",
        "The site was not published: the text of “{doc}” has a “%%” that does not close a comment, and what follows it may be meant only for you. If it is a comment, close it with another “%%” in the same paragraph; if it is text, write the two signs as code, between backticks.",
    )
    .with(
        "host.publish.link_outside",
        "The site was not published: in “{doc}” the link to “{target}” leads to something the site does not have. Publish that note too, or remove the link.",
    )
    .with(
        "host.publish.image_outside",
        "The site was not published: in “{doc}” the image “{target}” is not among the files to publish. Write its path in the note's publish_assets property, or remove the image.",
    )
    .with(
        "host.publish.construct",
        "The site was not published: “{doc}” holds something a site page cannot show ({what}).",
    )
    .with(
        "host.publish.names_hidden",
        "The site was not published: the text of “{doc}” says “{name}”, the name of a file that is not public. Remove it from the text, or publish that file too.",
    )
    .with(
        "host.publish.unsafe_page",
        "The site was not published: the path of “{doc}” cannot become a site page. Rename or move the note, or remove publish.",
    )
    .with(
        "host.publish.assets_not_a_list",
        "The site was not published: in “{doc}” the publish_assets property must be a list of paths.",
    )
    .with(
        "host.publish.unsafe_asset",
        "The site was not published: in “{doc}” the publish_assets property names “{asset}”, a path the site cannot serve.",
    )
    .with(
        "host.publish.asset_missing",
        "The site was not published: “{asset}”, written in publish_assets, is not among the vault's documents.",
    )
    .with(
        "host.publish.asset_too_big",
        "The site was not published: “{asset}” goes past 4 MB per file or 32 MB in all.",
    )
    .with(
        "host.publish.asset_kind",
        "The site was not published: “{asset}” is not a file the site can serve.",
    )
    .with(
        "host.publish.needs_preview",
        "Do a dry run of the site before publishing.",
    )
    .with(
        "host.publish.changed",
        "The vault changed after the dry run: do it again, then publish.",
    )
    .with(
        "host.publish.empty",
        "No note is marked to publish. To take the site offline use “Unpublish”.",
    )
}
