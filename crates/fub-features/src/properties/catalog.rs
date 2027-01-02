//! Le stringhe del pannello e dei comandi delle proprietà.

use super::*;

/// Le stringhe del pannello e dei comandi. Vedi
/// [`backlinks::catalog`](crate::backlinks::catalog) per il perché stiano qui.
pub fn catalog() -> Vec<StringCatalog> {
    let mut catalogs = crate::note_types::speaking(crate::formats::speaking(vec![
        super::type_page::type_page_strings_it(options_it(StringCatalog::new("it")))
            .with(VIEW_TITLE, "Proprietà")
            .with(EMPTY_NO_NOTES, "Nessuna nota aperta.")
            .with(EMPTY_NO_PROPS, "Questa nota non ha proprietà.")
            .with(
                EMPTY_NO_FORMAT,
                "Questo file non è una nota: non ha proprietà da mostrare.",
            )
            .with(ADD_KEY_LABEL, "Chiave")
            .with(ADD_VALUE_LABEL, "Valore")
            .with(ADD_SUBMIT, "Aggiungi")
            .with(ADD_SECTION, "Nuova proprietà")
            .with(REMOVE_LABEL, "Rimuovi")
            .with(E_EMPTY_KEY, "Manca il nome della proprietà.")
            .with(E_SAME_KEY, "La proprietà si chiama già «{key}».")
            .with(E_KEY_OTHER_TYPE, "Nel vault «{key}» ha già un tipo diverso: scegli un altro nome o cambia prima il tipo.")
            .with(E_KEY_TAKEN, "La nota ha già una proprietà «{key}».")
            .with(E_OBJECT, "«{key}» ha dentro altre voci, che andrebbero perse: si cambia nel sorgente della nota.")
            .with(AND_NO_NOTES, "Nessuna nota su cui scrivere la proprietà.")
            .with(E_UNSAFE, "Non ho cambiato «{key}»: scrivendola si rovinerebbero altre proprietà della nota. Si cambia nel sorgente.")
            .with(E_YAML, "Non ho potuto scrivere le proprietà della nota: {reason}")
            .with(P_SET, "Proprietà «{key}» in {doc}")
            .with(P_REMOVE, "Tolta «{key}» da {doc}")
            .with(P_REMOVE_MISSING, "«{key}» non c'era in {doc}")
            .with(U_SET, "Annulla: proprietà «{key}» in {doc}")
            .with(U_REMOVE, "Annulla: togli «{key}» da {doc}")
            .with(FAILED, "Non ho aggiornato le proprietà: {reason}")
            .with(DAILY_LABEL, "Nota del giorno")
            .with(SAME_DAY_LABEL, "Stesso giorno")
            .with(SAME_DAY_TITLE, "Altre note del {date}")
            .with(SAME_DAY_NONE, "Nessun'altra nota ha la data {date}.")
            .with(SAME_DAY_MORE, "e altre {count}")
            .with(SAME_DAY_MORE_ONE, "e un'altra")
            .with(E_DAILY, "Non ho aperto la nota del {date}: {reason}")
            .with(
                E_DAILY_OFF,
                "La nota del giorno non c'è: i modelli di nota sono spenti.",
            )
            .with(E_BOTH_FORMS, "{doc}: «{old}» e «{new}» ci sono entrambe")
            .with("note.property.set.title", "Imposta proprietà")
            .with(
                "note.property.set.desc",
                "Scrive una proprietà della nota, aggiungendola se non c'è.",
            )
            .with("note.property.set.doc.title", "Nota")
            .with(
                "note.property.set.doc.desc",
                "La nota da modificare. Assente: quella aperta.",
            )
            .with("note.property.set.key.title", "Chiave")
            .with("note.property.set.key.desc", "Il nome della proprietà.")
            .with("note.property.set.value.title", "Valore")
            .with(
                "note.property.set.value.desc",
                "Il valore, scritto in YAML: testo, numero, true/false, lista, [[link]].",
            )
            .with("note.property.remove.title", "Togli proprietà")
            .with(
                "note.property.remove.desc",
                "Toglie una proprietà dalla nota.",
            )
            .with("note.property.remove.doc.title", "Nota")
            .with(
                "note.property.remove.doc.desc",
                "La nota da modificare. Assente: quella aperta.",
            )
            .with("note.property.remove.key.title", "Chiave")
            .with(
                "note.property.remove.key.desc",
                "Il nome della proprietà da togliere.",
            )
            .with("note.property.set.expected.title", "Valore precedente")
            .with(
                "note.property.set.expected.desc",
                "JSON tagged del valore osservato, o absent.",
            )
            .with(
                "note.property.set.expected_revision.title",
                "Revisione precedente",
            )
            .with(
                "note.property.set.expected_revision.desc",
                "Revisione esatta della nota, se nota.",
            )
            .with("note.property.remove.expected.title", "Valore precedente")
            .with(
                "note.property.remove.expected.desc",
                "JSON tagged del valore osservato, o absent.",
            )
            .with(
                "note.property.remove.expected_revision.title",
                "Revisione precedente",
            )
            .with(
                "note.property.remove.expected_revision.desc",
                "Revisione esatta della nota, se nota.",
            )
            .with(SOURCE_ONLY, "«{key}»: solo sorgente ({value})")
            .with("mode.hidden", "Nascondi")
            .with("mode.structured", "Strutturato")
            .with("mode.source", "Sorgente")
            .with("source_open", "Apri il sorgente")
            .with(GLOBAL_TITLE, "Proprietà del vault")
            .with(STATUS_TITLE, "Proprietà della nota")
            .with(STATUS_COUNT, "Proprietà: {count}")
            .with(GLOBAL_EMPTY, "Nessuna proprietà trovata.")
            .with(GLOBAL_FILTER, "Cerca chiavi o valori")
            .with(GLOBAL_COUNT, "{key} · {count} note")
            .with(GLOBAL_VALUE_COUNT, "{value} · {count} note")
            .with(GLOBAL_DOCS, "Apri {doc}")
            .with(
                P_RENAME,
                "Rinominata «{old_key}» in «{new_key}» · Note: {count}",
            )
            .with(U_RENAME, "Annulla rinomina «{old_key}» in «{new_key}»")
            .with(P_DELETE, "Tolta «{key}» · Note: {count}")
            .with(U_DELETE, "Annulla rimozione di «{key}» dal vault")
            .with(P_MIGRATE, "Proprietà vecchie convertite · Note: {count}")
            .with(P_NO_NOTE, "Nessuna nota ha la proprietà «{key}».")
            .with(P_NOTHING_OLD, "Nessuna nota ha proprietà vecchie da convertire.")
            .with(U_MIGRATE, "Annulla la conversione delle proprietà vecchie")
            .with(
                "property.keys.migrate.title",
                "Converti le proprietà vecchie",
            )
            .with(
                "property.keys.migrate.desc",
                "Scrive tag, alias e cssclass come tags, aliases e cssclasses in tutto il vault, con anteprima e annullo.",
            )
            .with(P_ALIAS, "Alias «{alias}» aggiunto a {doc}")
            .with(P_ALIAS_PRESENT, "{doc} ha già l'alias «{alias}»")
            .with(U_ALIAS, "Annulla alias «{alias}»")
            .with(P_CLEAR, "Tolte le proprietà di {doc}")
            .with(P_CLEAR_NONE, "{doc} non ha proprietà")
            .with(U_CLEAR, "Rimetti le proprietà di {doc}")
            .with("property.type.set.title", "Dichiara tipo proprietà")
            .with(
                "property.type.set.desc",
                "Dichiara il tipo di una chiave per il vault.",
            )
            .with("property.type.set.key.title", "Chiave")
            .with(
                "property.type.set.key.desc",
                "Il nome della proprietà, com'è scritto nelle note.",
            )
            .with("property.type.set.type.title", "Tipo")
            .with(
                "property.type.set.type.desc",
                "Come si leggono e si scrivono i valori della chiave in tutte le note.",
            )
            .with("property.key.rename.title", "Rinomina proprietà nel vault")
            .with(
                "property.key.rename.desc",
                "Rinomina lessicalmente la chiave in tutte le note, con anteprima.",
            )
            .with("property.key.rename.old_key.title", "Vecchia chiave")
            .with("property.key.rename.old_key.desc", "Chiave esistente.")
            .with("property.key.rename.new_key.title", "Nuova chiave")
            .with(
                "property.key.rename.new_key.desc",
                "Chiave di destinazione.",
            )
            .with("property.key.delete.title", "Elimina proprietà dal vault")
            .with(
                "property.key.delete.desc",
                "Toglie la chiave da tutte le note che la portano, con anteprima.",
            )
            .with("property.key.delete.key.title", "Chiave")
            .with("property.key.delete.key.desc", "Chiave da togliere.")
            .with("note.alias.add.title", "Aggiungi alias")
            .with(
                "note.alias.add.desc",
                "Aggiunge un nome alternativo alla nota, nella lista aliases.",
            )
            .with("note.alias.add.alias.title", "Alias")
            .with("note.alias.add.alias.desc", "Il nome alternativo.")
            .with("note.alias.add.doc.title", "Nota")
            .with(
                "note.alias.add.doc.desc",
                "La nota; se manca, quella attiva.",
            )
            .with(
                "note.properties.clear.title",
                "Cancella le proprietà della nota",
            )
            .with(
                "note.properties.clear.desc",
                "Toglie tutte le proprietà della nota, con anteprima e annullo.",
            )
            .with(E_NOTE_CHANGED, "{doc} è cambiata mentre sceglievi: riprova.")
            .with(
                E_PROPERTY_CHANGED,
                "Intanto la proprietà «{key}» è cambiata: riprova.",
            )
            .with(
                P_NOTE_TYPE,
                "Tipo «{type}» per {doc} · proprietà aggiunte: {count}",
            )
            .with(P_TYPE_SAME, "{doc} è già di tipo «{type}»")
            .with(U_NOTE_TYPE, "Annulla: tipo «{type}» per {doc}")
            .with("note.type.set.title", "Cambia il tipo della nota")
            .with(
                "note.type.set.desc",
                "Dà un tipo alla nota: aggiunge le proprietà del tipo che mancano e non toglie niente.",
            )
            .with("note.type.set.doc.title", "Nota")
            .with(
                "note.type.set.doc.desc",
                "La nota; se manca, quella attiva.",
            )
            .with("note.type.set.type.title", "Tipo")
            .with(
                "note.type.set.type.desc",
                "Il tipo: un link come [[Tipi/Libro]], un percorso o un nome.",
            )
            .with("note.type.set.expected_revision.title", "Revisione della nota")
            .with(
                "note.type.set.expected_revision.desc",
                "La revisione della nota letta: se è cambiata, non si scrive niente.",
            )
            .with("note.type.list.title", "Elenca i tipi di nota")
            .with(
                "note.type.list.desc",
                "I tipi della cartella dei tipi, con quante note ha ognuno.",
            )
            .with("note.type.get.title", "Leggi un tipo di nota")
            .with(
                "note.type.get.desc",
                "Il tipo che un nome nomina: icona e proprietà, o che cosa non va.",
            )
            .with("note.type.get.type.title", "Tipo")
            .with(
                "note.type.get.type.desc",
                "Il tipo: un link come [[Tipi/Libro]], un percorso o un nome.",
            )
            .with("note.properties.clear.doc.title", "Nota")
            .with(
                "note.properties.clear.doc.desc",
                "La nota; se manca, quella attiva.",
            ),
        super::type_page::type_page_strings_en(options_en(StringCatalog::new("en")))
            .with(VIEW_TITLE, "Properties")
            .with(EMPTY_NO_NOTES, "No note open.")
            .with(EMPTY_NO_PROPS, "This note has no properties.")
            .with(
                EMPTY_NO_FORMAT,
                "This file is not a note: it has no properties to show.",
            )
            .with(ADD_KEY_LABEL, "Key")
            .with(ADD_VALUE_LABEL, "Value")
            .with(ADD_SUBMIT, "Add")
            .with(ADD_SECTION, "New property")
            .with(REMOVE_LABEL, "Remove")
            .with(E_EMPTY_KEY, "The property needs a name.")
            .with(E_SAME_KEY, "The property is already called «{key}».")
            .with(E_KEY_OTHER_TYPE, "In this vault «{key}» already has a different type: choose another name, or change the type first.")
            .with(E_KEY_TAKEN, "The note already has a property «{key}».")
            .with(E_OBJECT, "«{key}» holds other entries, which would be lost: change it in the note's source.")
            .with(AND_NO_NOTES, "No note to write the property on.")
            .with(E_UNSAFE, "«{key}» was not changed: writing it would damage other properties of the note. Change it in the source.")
            .with(E_YAML, "Could not write the note's properties: {reason}")
            .with(P_SET, "Property «{key}» in {doc}")
            .with(P_REMOVE, "Removed «{key}» from {doc}")
            .with(P_REMOVE_MISSING, "«{key}» was not in {doc}")
            .with(U_SET, "Undo: property «{key}» in {doc}")
            .with(U_REMOVE, "Undo: remove «{key}» from {doc}")
            .with(FAILED, "Could not update properties: {reason}")
            .with(DAILY_LABEL, "Daily note")
            .with(SAME_DAY_LABEL, "Same day")
            .with(SAME_DAY_TITLE, "Other notes on {date}")
            .with(SAME_DAY_NONE, "No other note has the date {date}.")
            .with(SAME_DAY_MORE, "and {count} more")
            .with(SAME_DAY_MORE_ONE, "and one more")
            .with(E_DAILY, "Could not open the note for {date}: {reason}")
            .with(
                E_DAILY_OFF,
                "There is no daily note: note templates are off.",
            )
            .with(E_BOTH_FORMS, "{doc}: both «{old}» and «{new}» are there")
            .with("note.property.set.title", "Set property")
            .with(
                "note.property.set.desc",
                "Writes a property of the note, adding it if missing.",
            )
            .with("note.property.set.doc.title", "Note")
            .with(
                "note.property.set.doc.desc",
                "The note to change. Absent: the open one.",
            )
            .with("note.property.set.key.title", "Key")
            .with("note.property.set.key.desc", "The property name.")
            .with("note.property.set.value.title", "Value")
            .with(
                "note.property.set.value.desc",
                "YAML fragment (text, number, true/false, list, [[wikilink]]).",
            )
            .with("note.property.remove.title", "Remove property")
            .with(
                "note.property.remove.desc",
                "Removes a property from the note.",
            )
            .with("note.property.remove.doc.title", "Note")
            .with(
                "note.property.remove.doc.desc",
                "The note to change. Absent: the open one.",
            )
            .with("note.property.remove.key.title", "Key")
            .with(
                "note.property.remove.key.desc",
                "The property name to remove.",
            )
            .with("note.property.set.expected.title", "Previous value")
            .with(
                "note.property.set.expected.desc",
                "Tagged JSON of the observed value, or absent.",
            )
            .with(
                "note.property.set.expected_revision.title",
                "Previous revision",
            )
            .with(
                "note.property.set.expected_revision.desc",
                "Exact note revision, if known.",
            )
            .with("note.property.remove.expected.title", "Previous value")
            .with(
                "note.property.remove.expected.desc",
                "Tagged JSON of the observed value, or absent.",
            )
            .with(
                "note.property.remove.expected_revision.title",
                "Previous revision",
            )
            .with(
                "note.property.remove.expected_revision.desc",
                "Exact note revision, if known.",
            )
            .with(SOURCE_ONLY, "«{key}»: source only ({value})")
            .with("mode.hidden", "Hide")
            .with("mode.structured", "Structured")
            .with("mode.source", "Source")
            .with("source_open", "Open source")
            .with(GLOBAL_TITLE, "Vault properties")
            .with(STATUS_TITLE, "Note properties")
            .with(STATUS_COUNT, "Properties: {count}")
            .with(GLOBAL_EMPTY, "No properties found.")
            .with(GLOBAL_FILTER, "Search keys or values")
            .with(GLOBAL_COUNT, "{key} · {count} notes")
            .with(GLOBAL_VALUE_COUNT, "{value} · {count} notes")
            .with(GLOBAL_DOCS, "Open {doc}")
            .with(
                P_RENAME,
                "Renamed «{old_key}» to «{new_key}» · Notes: {count}",
            )
            .with(U_RENAME, "Undo rename «{old_key}» to «{new_key}»")
            .with(P_DELETE, "Removed «{key}» · Notes: {count}")
            .with(U_DELETE, "Undo removing «{key}» from the vault")
            .with(P_MIGRATE, "Old properties converted · Notes: {count}")
            .with(P_NO_NOTE, "No note has the property «{key}».")
            .with(P_NOTHING_OLD, "No note has old properties to convert.")
            .with(U_MIGRATE, "Undo converting old properties")
            .with("property.keys.migrate.title", "Convert old properties")
            .with(
                "property.keys.migrate.desc",
                "Write tag, alias and cssclass as tags, aliases and cssclasses across the vault, with a preview and undo.",
            )
            .with(P_ALIAS, "Alias «{alias}» added to {doc}")
            .with(P_ALIAS_PRESENT, "{doc} already has the alias «{alias}»")
            .with(U_ALIAS, "Undo alias «{alias}»")
            .with(P_CLEAR, "Cleared the properties of {doc}")
            .with(P_CLEAR_NONE, "{doc} has no properties")
            .with(U_CLEAR, "Restore the properties of {doc}")
            .with("property.type.set.title", "Declare property type")
            .with(
                "property.type.set.desc",
                "Declare a key's type for this vault.",
            )
            .with("property.type.set.key.title", "Key")
            .with(
                "property.type.set.key.desc",
                "The property name, as written in the notes.",
            )
            .with("property.type.set.type.title", "Type")
            .with(
                "property.type.set.type.desc",
                "How the key's values are read and written in every note.",
            )
            .with("property.key.rename.title", "Rename vault property")
            .with(
                "property.key.rename.desc",
                "Rename the key lexically in all notes, with preview.",
            )
            .with("property.key.rename.old_key.title", "Old key")
            .with("property.key.rename.old_key.desc", "Existing key.")
            .with("property.key.rename.new_key.title", "New key")
            .with("property.key.rename.new_key.desc", "Destination key.")
            .with("property.key.delete.title", "Delete vault property")
            .with(
                "property.key.delete.desc",
                "Remove the key from every note that has it, with a preview.",
            )
            .with("property.key.delete.key.title", "Key")
            .with("property.key.delete.key.desc", "Key to remove.")
            .with("note.alias.add.title", "Add alias")
            .with(
                "note.alias.add.desc",
                "Add an alternative name to the note, in the aliases list.",
            )
            .with("note.alias.add.alias.title", "Alias")
            .with("note.alias.add.alias.desc", "The alternative name.")
            .with("note.alias.add.doc.title", "Note")
            .with(
                "note.alias.add.doc.desc",
                "The note; the active one if omitted.",
            )
            .with("note.properties.clear.title", "Clear note properties")
            .with(
                "note.properties.clear.desc",
                "Removes all the note's properties, with a preview and undo.",
            )
            .with("note.properties.clear.doc.title", "Note")
            .with(
                "note.properties.clear.doc.desc",
                "The note; the active one if omitted.",
            )
            .with(E_NOTE_CHANGED, "{doc} changed while you were choosing: try again.")
            .with(
                E_PROPERTY_CHANGED,
                "The property «{key}» changed in the meantime: try again.",
            )
            .with(
                P_NOTE_TYPE,
                "Type «{type}» for {doc} · properties added: {count}",
            )
            .with(P_TYPE_SAME, "{doc} is already of type «{type}»")
            .with(U_NOTE_TYPE, "Undo: type «{type}» for {doc}")
            .with("note.type.set.title", "Change note type")
            .with(
                "note.type.set.desc",
                "Gives the note a type: adds the type's missing properties and removes nothing.",
            )
            .with("note.type.set.doc.title", "Note")
            .with(
                "note.type.set.doc.desc",
                "The note; the active one if omitted.",
            )
            .with("note.type.set.type.title", "Type")
            .with(
                "note.type.set.type.desc",
                "The type: a link like [[Tipi/Libro]], where it sits in the vault, or a name.",
            )
            .with("note.type.set.expected_revision.title", "Note revision")
            .with(
                "note.type.set.expected_revision.desc",
                "The revision of the note that was read: if it changed, nothing is written.",
            )
            .with("note.type.list.title", "List note types")
            .with(
                "note.type.list.desc",
                "The types in the types folder, with how many notes each one has.",
            )
            .with("note.type.get.title", "Read a note type")
            .with(
                "note.type.get.desc",
                "The type a name points to: icon and properties, or what is wrong.",
            )
            .with("note.type.get.type.title", "Type")
            .with(
                "note.type.get.type.desc",
                "The type: a link like [[Tipi/Libro]], where it sits in the vault, or a name.",
            ),
    ]));
    // I nomi dei tipi, e l'esito del comando che ne dichiara uno: l'argomento
    // di un messaggio è un testo fermo, quindi l'esito ha una voce per tipo.
    crate::property_kinds::speak_kinds(
        &mut catalogs,
        &[(
            P_TYPE,
            "Tipo dichiarato per «{key}»: {kind}",
            "Declared type for «{key}»: {kind}",
        )],
    );
    catalogs
}

/// I nove colori e i tre gruppi, coi nomi dei colori dei Blocchi
/// (`blocks.color.*` in `markdown/strings.ts`).
const COLOR_NAMES_IT: [&str; 9] = [
    "Grigio",
    "Marrone",
    "Arancione",
    "Giallo",
    "Verde",
    "Blu",
    "Viola",
    "Rosa",
    "Rosso",
];
const COLOR_NAMES_EN: [&str; 9] = [
    "Gray", "Brown", "Orange", "Yellow", "Green", "Blue", "Purple", "Pink", "Red",
];
const GROUP_NAMES_IT: [&str; 3] = ["Da fare", "In corso", "Fatto"];
const GROUP_NAMES_EN: [&str; 3] = ["To do", "In progress", "Done"];

fn option_choices(
    mut catalog: StringCatalog,
    colors: [&str; 9],
    groups: [&str; 3],
) -> StringCatalog {
    for (color, title) in PropertyColor::ALL.iter().zip(colors) {
        catalog = catalog.with(
            format!("{PROPERTY_OPTION_SET}.{COLOR}.{}", color.as_key()),
            title,
        );
    }
    for (group, title) in StatusGroup::ALL.iter().zip(groups) {
        catalog = catalog.with(
            format!("{PROPERTY_OPTION_SET}.{GROUP}.{}", group.as_key()),
            title,
        );
    }
    catalog
}

/// Le opzioni di Selezione e Stato: il comando, il suo annullo, gli errori.
fn options_it(catalog: StringCatalog) -> StringCatalog {
    option_choices(catalog, COLOR_NAMES_IT, GROUP_NAMES_IT)
        .with(P_OPTION_ADD, "Opzione «{option}» aggiunta a «{key}»")
        .with(P_OPTION_SET, "Opzione «{option}» di «{key}» aggiornata")
        .with(P_OPTION_SAME, "L'opzione «{option}» di «{key}» è già così")
        .with(U_OPTION, "Annulla la modifica all'opzione «{option}» di «{key}»")
        .with(P_TYPES_RESTORE, "Tipi delle proprietà rimessi com'erano")
        .with(U_TYPES_RESTORE, "Annulla il ripristino dei tipi delle proprietà")
        .with(
            E_NOT_CHOICE,
            "«{key}» non è una Selezione né uno Stato: le opzioni sono solo per questi due tipi.",
        )
        .with(E_TYPES_SERIALIZE, "Non ho potuto salvare i tipi delle proprietà.")
        .with(E_TYPE_UNKNOWN, "«{value}» non è un tipo di proprietà.")
        .with(
            E_VALUE_OTHER_TYPE,
            "Il valore non va bene per il tipo dichiarato di «{key}»: correggi il valore o cambia il tipo.",
        )
        .with(
            E_EXPECTED_UNREADABLE,
            "Il valore precedente di «{key}» non si legge: lascialo vuoto, o rileggi la nota e riprova.",
        )
        .with(E_OPTION_EMPTY, "Il nome dell'opzione è vuoto.")
        .with(E_OPTION_TAKEN, "«{key}» ha già un'opzione «{option}».")
        .with(E_OPTION_MISSING, "«{key}» non ha un'opzione «{option}» da rinominare.")
        .with(E_COLOR, "«{value}» non è uno dei nove colori.")
        .with(E_GROUP, "«{value}» non è un gruppo: todo, doing o done.")
        .with(E_GROUP_NOT_STATUS, "Il gruppo vale solo per lo Stato, e «{key}» è una Selezione.")
        .with(
            E_TYPES_CHANGED,
            "I tipi delle proprietà sono cambiati nel frattempo: riprova.",
        )
        .with(
            E_TYPES_UNREADABLE,
            "I tipi delle proprietà ({key}) non si leggono o vengono da un Fub più nuovo: restano come sono.",
        )
        .with(
            "property.option.set.title",
            "Aggiungi o modifica un'opzione",
        )
        .with(
            "property.option.set.desc",
            "Aggiunge un'opzione a una Selezione o a uno Stato, o la rinomina, la colora e la raggruppa. Le note non cambiano.",
        )
        .with("property.option.set.key.title", "Proprietà")
        .with(
            "property.option.set.key.desc",
            "La chiave dichiarata Selezione o Stato.",
        )
        .with("property.option.set.option.title", "Opzione")
        .with(
            "property.option.set.option.desc",
            "Il nome dell'opzione; se non c'è, si aggiunge in fondo.",
        )
        .with("property.option.set.name.title", "Nuovo nome")
        .with(
            "property.option.set.name.desc",
            "Rinomina l'opzione. I valori già scritti nelle note restano com'erano.",
        )
        .with("property.option.set.color.title", "Colore")
        .with("property.option.set.color.desc", "Uno dei nove colori.")
        .with("property.option.set.group.title", "Gruppo")
        .with(
            "property.option.set.group.desc",
            "Solo per lo Stato: Da fare, In corso o Fatto.",
        )
        .with("property.option.set.expected.title", "Tipi letti")
        .with(
            "property.option.set.expected.desc",
            "I tipi delle proprietà com'erano alla lettura: se nel frattempo sono cambiati, non si scrive.",
        )
        .with(
            "property.types.restore.title",
            "Rimetti i tipi delle proprietà",
        )
        .with(
            "property.types.restore.desc",
            "Rimette i tipi delle proprietà com'erano, se nessuno li ha cambiati dopo: serve ad annullare una modifica alle opzioni o la rinomina di una proprietà.",
        )
        .with("property.types.restore.value.title", "Tipi di prima")
        .with(
            "property.types.restore.value.desc",
            "Il testo da rimettere.",
        )
        .with("property.types.restore.expected.title", "Tipi di adesso")
        .with(
            "property.types.restore.expected.desc",
            "Come devono essere i tipi adesso perché si rimettano quelli di prima.",
        )
        .with("property.types.restore.key.title", "Solo questa proprietà")
        .with(
            "property.types.restore.key.desc",
            "Se i tipi sono cambiati, rimette solo quello di questa proprietà, e solo se è ancora com'era stato lasciato.",
        )
        .with(P_TARGET_SET, "Le note di «{key}» si scelgono fra «{target}»")
        .with(P_TARGET_CLEAR, "Le note di «{key}» si scelgono fra tutte")
        .with(P_TARGET_SAME, "Il bersaglio di «{key}» è già così")
        .with(U_TARGET, "Annulla il cambio del bersaglio di «{key}»")
        .with(
            E_NOT_RELATION,
            "«{key}» non è una Relazione: il bersaglio vale solo per le Relazioni.",
        )
        .with(
            E_TARGET,
            "«{value}» non è un bersaglio: scrivi un tipo come [[Tipi/Libro]] o una cartella del vault come Libri.",
        )
        .with(
            E_LINKED_FROM,
            "Non ho potuto leggere le note che legano questa: l'indice ha dato una risposta inattesa ({kind}). Riprova; se succede ancora, ricostruisci l'indice.",
        )
        .with("property.target.set.title", "Scegli il bersaglio di una Relazione")
        .with(
            "property.target.set.desc",
            "Dice fra quali note si sceglie il valore di una Relazione: le note di un tipo o di una cartella. Senza bersaglio, tutte. Le note non cambiano.",
        )
        .with("property.target.set.key.title", "Proprietà")
        .with(
            "property.target.set.key.desc",
            "La chiave dichiarata Relazione.",
        )
        .with("property.target.set.target.title", "Bersaglio")
        .with(
            "property.target.set.target.desc",
            "Un tipo, come [[Tipi/Libro]], o una cartella, come Libri. Vuoto o assente toglie il bersaglio.",
        )
        .with("property.target.set.expected.title", "Tipi letti")
        .with(
            "property.target.set.expected.desc",
            "I tipi delle proprietà com'erano alla lettura: se nel frattempo sono cambiati, non si scrive.",
        )
}

fn options_en(catalog: StringCatalog) -> StringCatalog {
    option_choices(catalog, COLOR_NAMES_EN, GROUP_NAMES_EN)
        .with(P_OPTION_ADD, "Option «{option}» added to «{key}»")
        .with(P_OPTION_SET, "Option «{option}» of «{key}» updated")
        .with(P_OPTION_SAME, "Option «{option}» of «{key}» is already like that")
        .with(U_OPTION, "Undo the change to option «{option}» of «{key}»")
        .with(P_TYPES_RESTORE, "Property types put back as they were")
        .with(U_TYPES_RESTORE, "Undo restoring the property types")
        .with(
            E_NOT_CHOICE,
            "«{key}» is neither a Select nor a Status: options are only for these two types.",
        )
        .with(E_TYPES_SERIALIZE, "Could not save the property types.")
        .with(E_TYPE_UNKNOWN, "«{value}» is not a property type.")
        .with(
            E_VALUE_OTHER_TYPE,
            "The value does not fit the declared type of «{key}»: correct the value or change the type.",
        )
        .with(
            E_EXPECTED_UNREADABLE,
            "The previous value of «{key}» cannot be read: leave it empty, or read the note again and retry.",
        )
        .with(E_OPTION_EMPTY, "The option name is empty.")
        .with(E_OPTION_TAKEN, "«{key}» already has an option «{option}».")
        .with(E_OPTION_MISSING, "«{key}» has no option «{option}» to rename.")
        .with(E_COLOR, "«{value}» is not one of the nine colors.")
        .with(E_GROUP, "«{value}» is not a group: todo, doing or done.")
        .with(E_GROUP_NOT_STATUS, "Groups are only for Status, and «{key}» is a Select.")
        .with(
            E_TYPES_CHANGED,
            "The property types changed in the meantime: try again.",
        )
        .with(
            E_TYPES_UNREADABLE,
            "The property types ({key}) cannot be read or come from a newer Fub: they stay as they are.",
        )
        .with("property.option.set.title", "Add or change an option")
        .with(
            "property.option.set.desc",
            "Add an option to a Select or a Status, or rename, color and group it. Notes do not change.",
        )
        .with("property.option.set.key.title", "Property")
        .with(
            "property.option.set.key.desc",
            "The key declared as Select or Status.",
        )
        .with("property.option.set.option.title", "Option")
        .with(
            "property.option.set.option.desc",
            "The option name; added at the end if missing.",
        )
        .with("property.option.set.name.title", "New name")
        .with(
            "property.option.set.name.desc",
            "Rename the option. Values already written in notes stay as they are.",
        )
        .with("property.option.set.color.title", "Color")
        .with("property.option.set.color.desc", "One of the nine colors.")
        .with("property.option.set.group.title", "Group")
        .with(
            "property.option.set.group.desc",
            "Status only: To do, In progress or Done.",
        )
        .with("property.option.set.expected.title", "Types read")
        .with(
            "property.option.set.expected.desc",
            "The property types as they were read: if they changed in the meantime, nothing is written.",
        )
        .with("property.types.restore.title", "Put back property types")
        .with(
            "property.types.restore.desc",
            "Put the property types back as they were, if nobody changed them since: it undoes a change to the options or the renaming of a property.",
        )
        .with("property.types.restore.value.title", "Earlier types")
        .with("property.types.restore.value.desc", "The text to put back.")
        .with("property.types.restore.expected.title", "Current types")
        .with(
            "property.types.restore.expected.desc",
            "What the types must be now for the earlier ones to be put back.",
        )
        .with("property.types.restore.key.title", "This property only")
        .with(
            "property.types.restore.key.desc",
            "If the types changed, put back only this property's, and only if it is still as it was left.",
        )
        .with(P_TARGET_SET, "Notes for «{key}» are picked from «{target}»")
        .with(P_TARGET_CLEAR, "Notes for «{key}» are picked from all notes")
        .with(P_TARGET_SAME, "The target of «{key}» is already like that")
        .with(U_TARGET, "Undo the change to the target of «{key}»")
        .with(
            E_NOT_RELATION,
            "«{key}» is not a Relation: a target only applies to Relations.",
        )
        .with(
            E_TARGET,
            "«{value}» is not a target: write a type like [[Types/Book]] or a vault folder like Books.",
        )
        .with(
            E_LINKED_FROM,
            "Could not read the notes that link here: the index gave an unexpected answer ({kind}). Try again; if it happens again, rebuild the index.",
        )
        .with("property.target.set.title", "Choose the target of a Relation")
        .with(
            "property.target.set.desc",
            "Says which notes a Relation picks its value from: the notes of a type or of a folder. Without a target, all of them. Notes do not change.",
        )
        .with("property.target.set.key.title", "Property")
        .with(
            "property.target.set.key.desc",
            "The key declared as a Relation.",
        )
        .with("property.target.set.target.title", "Target")
        .with(
            "property.target.set.target.desc",
            "A type, like [[Types/Book]], or a folder, like Books. Empty or missing removes the target.",
        )
        .with("property.target.set.expected.title", "Types read")
        .with(
            "property.target.set.expected.desc",
            "The property types as they were read: if they changed in the meantime, nothing is written.",
        )
}
