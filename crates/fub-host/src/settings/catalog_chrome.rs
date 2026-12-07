//! I testi delle impostazioni della cornice dell'interfaccia, in ogni lingua:
//! fuori da `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane della cornice.
pub(super) fn chrome_it(it: StringCatalog) -> StringCatalog {
    it.with(C_GROUP_CHROME, "Interfaccia")
        .with(
            C_CHROME_SCHEMA,
            "Versione configurazione dell'interfaccia",
        )
        .with(
            C_CHROME_SCHEMA_DESC,
            "Versione del formato locale; per cambiare versione è necessaria una riapertura.",
        )
        .with(C_CHROME_RAIL, "Mostra barra laterale")
        .with(
            C_CHROME_RAIL_DESC,
            "Mostra la colonna di icone che apre i pannelli.",
        )
        .with(C_CHROME_ORDER, "Ordine della barra laterale")
        .with(
            C_CHROME_ORDER_DESC,
            "ID dei pannelli nell'ordine desiderato; quelli non elencati restano visibili.",
        )
        .with(C_CHROME_HIDDEN, "Pannelli nascosti dalla barra laterale")
        .with(
            C_CHROME_HIDDEN_DESC,
            "ID dei pannelli che la barra laterale non mostra.",
        )
        .with(C_CHROME_SIDEBAR, "Mostra il pannello a sinistra")
        .with(
            C_CHROME_SIDEBAR_DESC,
            "Lo affianca ai riquadri quando la finestra è larga abbastanza; altrimenti si apre a richiesta.",
        )
        .with(C_CHROME_INSPECTOR, "Mostra il pannello a destra")
        .with(
            C_CHROME_INSPECTOR_DESC,
            "Lo affianca ai riquadri quando la finestra è larga abbastanza; altrimenti si apre a richiesta.",
        )
        .with(C_CHROME_STATUS, "Mostra lo stato del documento")
        .with(
            C_CHROME_STATUS_DESC,
            "Mostra salvataggio e statistiche nella barra del riquadro.",
        )
        .with(C_CHROME_TOOLBAR, "Mostra strumenti del pannello")
        .with(
            C_CHROME_TOOLBAR_DESC,
            "Mostra i comandi contestuali del pannello.",
        )
        .with(C_CHROME_FORMATBAR, "Mostra la barra di formattazione")
        .with(
            C_CHROME_FORMATBAR_DESC,
            "Spenta, i comandi di formattazione compaiono sulla selezione.",
        )
        .with(C_CHROME_FRAME, "Cornice finestra")
        .with(
            C_CHROME_FRAME_DESC,
            "Il cambio di cornice richiede la riapertura e dipende dalle capacità del sistema.",
        )
        .with(C_FRAME_SYSTEM, "Del sistema")
        .with(C_FRAME_CUSTOM, "Personalizzata")
        .with(C_CHROME_TABS, "Pillole dei file aperti")
        .with(
            C_CHROME_TABS_DESC,
            "Nell'intestazione del riquadro il numero dice quanti file sono aperti lì: un clic apre le loro pillole, un altro le richiude. «Sempre in vista» le tiene aperte in ogni riquadro. Ctrl Tab e la tavola dei file aperti valgono in tutti e due i modi.",
        )
        .with(C_CHROME_TABS_HEAD, "Al clic sul numero")
        .with(C_CHROME_TABS_TABS, "Sempre in vista")
        .with(C_CHROME_KEYS, "Aiuti dei tasti")
        .with(
            C_CHROME_KEYS_DESC,
            "In fondo alla tavola dei file aperti e al lanciatore, la riga che ricorda i tasti. Minimale la toglie: i tasti valgono lo stesso, e si ritrovano in Scorciatoie.",
        )
        .with(C_CHROME_KEYS_MIN, "Minimale")
        .with(C_CHROME_KEYS_SHOW, "Comandi in vista")
        .with(C_CHROME_PANES_MAX, "Numero massimo di riquadri")
        .with(
            C_CHROME_PANES_MAX_DESC,
            "Quanti riquadri affiancati si possono aprire nella stessa finestra, da 2 a 8. Di serie 4.",
        )
}

/// Come [`chrome_it`], in inglese.
pub(super) fn chrome_en(en: StringCatalog) -> StringCatalog {
    en.with(C_GROUP_CHROME, "Interface")
        .with(C_CHROME_SCHEMA, "Interface configuration version")
        .with(
            C_CHROME_SCHEMA_DESC,
            "Local format version; a version change requires reopening.",
        )
        .with(C_CHROME_RAIL, "Show side rail")
        .with(
            C_CHROME_RAIL_DESC,
            "Show the column of icons that opens panels.",
        )
        .with(C_CHROME_ORDER, "Side rail order")
        .with(
            C_CHROME_ORDER_DESC,
            "Panel IDs in preferred order; unlisted panels remain visible.",
        )
        .with(C_CHROME_HIDDEN, "Panels hidden from the side rail")
        .with(
            C_CHROME_HIDDEN_DESC,
            "Panel IDs the side rail does not show.",
        )
        .with(C_CHROME_SIDEBAR, "Show the left panel")
        .with(
            C_CHROME_SIDEBAR_DESC,
            "Shown beside the panes when the window is wide enough; otherwise it opens on request.",
        )
        .with(C_CHROME_INSPECTOR, "Show the right panel")
        .with(
            C_CHROME_INSPECTOR_DESC,
            "Shown beside the panes when the window is wide enough; otherwise it opens on request.",
        )
        .with(C_CHROME_STATUS, "Show document status")
        .with(
            C_CHROME_STATUS_DESC,
            "Show save state and statistics in the pane bar.",
        )
        .with(C_CHROME_TOOLBAR, "Show pane tools")
        .with(C_CHROME_TOOLBAR_DESC, "Show contextual pane commands.")
        .with(C_CHROME_FORMATBAR, "Show the formatting bar")
        .with(
            C_CHROME_FORMATBAR_DESC,
            "When off, formatting commands appear on the selection.",
        )
        .with(C_CHROME_FRAME, "Window frame")
        .with(
            C_CHROME_FRAME_DESC,
            "Frame changes require reopening and depend on platform capabilities.",
        )
        .with(C_FRAME_SYSTEM, "System")
        .with(C_FRAME_CUSTOM, "Custom")
        .with(C_CHROME_TABS, "Open file pills")
        .with(
            C_CHROME_TABS_DESC,
            "In the pane header, the count shows how many files are open there: clicking opens their pills, clicking again closes them. “Always visible” keeps them open in every pane. Ctrl Tab and the open files switcher work either way.",
        )
        .with(C_CHROME_TABS_HEAD, "On clicking the count")
        .with(C_CHROME_TABS_TABS, "Always visible")
        .with(C_CHROME_KEYS, "Key hints")
        .with(
            C_CHROME_KEYS_DESC,
            "The row at the bottom of the open files switcher and the launcher that reminds you of the keys. Minimal hides it: the keys still work, and you can find them in Shortcuts.",
        )
        .with(C_CHROME_KEYS_MIN, "Minimal")
        .with(C_CHROME_KEYS_SHOW, "Show hints")
        .with(C_CHROME_PANES_MAX, "Maximum number of panes")
        .with(
            C_CHROME_PANES_MAX_DESC,
            "How many panes can stay open side by side in the same window, from 2 to 8. Default is 4.",
        )
}
