//! I confini dei motori vendorizzati: quali crate di Fub li nominano, e che il
//! core non li raggiunga. Parte di `dependency_invariant.rs`, che ne tiene gli
//! strumenti (`metadata`, `Graph`, `in_families`).

use super::*;

/// Chi può dichiarare un crate di WordCraft, quale e di che genere: `None` è
/// la dipendenza normale, `Some("dev")` quella di prova. Il motore entra in Fub
/// da due adattatori e dal ponte del client (ADR 0255), e un altro è una decisione da prendere qui (vedi
/// ../../../../docs/decisions/0213-provenienza-dei-motori-esterni.md).
const WORDCRAFT_OWNERS: &[(&str, &str, Option<&str>)] = &[
    ("fub-format-rich", "wordcraft-doc", None),
    ("fub-format-rich", "wordcraft-docx", None),
    ("fub-format-rich", "wordcraft-formats", None),
    ("fub-format-rich", "wordcraft-docbin", None),
    // I caratteri installati nel sistema per l'editor dei documenti
    // (`fub_format_rich::assets`): il catalogo e la lettura di WordCraft.
    ("fub-format-rich", "wordcraft-fonts", None),
    // Le rese delle immagini TIFF, EMF e WMF (`fub_format_rich::assets`): le
    // regole di disegno dei metafile e il testo di WordCraft.
    ("fub-format-rich", "wordcraft-layout", None),
    // Il decodificatore delle immagini di WordCraft, per le rese dei TIFF.
    ("fub-format-rich", "wordcraft-geom", None),
    ("fub-host", "wordcraft-formats", Some("dev")),
    // Il ponte dei documenti nel worker del client (ADR 0255): il motore con
    // le sue sessioni, l'impaginazione e i caratteri.
    ("fub-docx-wasm", "wordcraft-engine", None),
    ("fub-docx-wasm", "wordcraft-layout", None),
    ("fub-docx-wasm", "wordcraft-fonts", None),
    ("fub-docx-wasm", "wordcraft-doc", None),
    ("fub-docx-wasm", "wordcraft-docx", None),
    // I nomi dei formati di carta (`paper_name`), per lo stato del vassoio.
    ("fub-docx-wasm", "wordcraft-geom", None),
    ("fub-docx-wasm", "wordcraft-fonts", Some("dev")),
];

/// I crate che non devono vedere WordCraft nemmeno attraverso qualcun altro: il
/// contratto, il core e ciò che un guest importa.
const WORDCRAFT_FREE: &[&str] = &["fub-abi", "fub-kernel", "fub-sdk"];

/// Chi può dichiarare un crate di craft-libs, le librerie su cui WordCraft
/// poggia dalla 0.19: il correttore, che WordCraft stesso prende da lì e che
/// Fub chiama ancora `wordcraft-proof` (vedi
/// ../../../../vendor/craft-libs/UPSTREAM.md), e l'adattatore dei documenti,
/// già proprietario di WordCraft, per il lettore dei metafile che WordCraft
/// usa (le rese delle immagini dei documenti; il writer soltanto nelle prove).
const CRAFT_LIBS_OWNERS: &[(&str, &str, Option<&str>)] = &[
    ("fub-features", "craft-proof", None),
    ("fub-format-rich", "craft-metafile", None),
    ("fub-format-rich", "craft-metafile", Some("dev")),
];

/// Chi può dichiarare un crate di GridCraft, come [`WORDCRAFT_OWNERS`]: il
/// foglio di calcolo entra da un adattatore soltanto, che legge le cartelle di
/// Excel (vedi ../../../../docs/decisions/0214-gridcraft-motore-del-foglio-di-calcolo.md).
const GRIDCRAFT_OWNERS: &[(&str, &str, Option<&str>)] = &[
    ("fub-format-xlsx", "gridcraft-calc", None),
    ("fub-format-xlsx", "gridcraft-chart", None),
    ("fub-format-xlsx", "gridcraft-core", None),
    ("fub-format-xlsx", "gridcraft-engine", None),
    ("fub-format-xlsx", "gridcraft-model", None),
    ("fub-format-xlsx", "gridcraft-numfmt", None),
    ("fub-format-xlsx", "gridcraft-xlsx", None),
];

/// I crate che non devono vedere GridCraft nemmeno attraverso qualcun altro.
const GRIDCRAFT_FREE: &[&str] = &["fub-abi", "fub-kernel", "fub-sdk"];

/// Chi può dichiarare un crate di VectorCraft, come [`GRIDCRAFT_OWNERS`]: il
/// motore del disegno entra da un adattatore soltanto, `fub-disegno` (vedi
/// ../../../../docs/decisions/0239-il-disegno-sul-motore-vettoriale.md).
const VECTORCRAFT_OWNERS: &[(&str, &str, Option<&str>)] = &[
    ("fub-disegno", "vectorcraft-color", None),
    ("fub-disegno", "vectorcraft-doc", None),
    ("fub-disegno", "vectorcraft-engine", None),
    ("fub-disegno", "vectorcraft-geom", None),
    ("fub-disegno", "vectorcraft-svg", None),
    ("fub-disegno", "vectorcraft-text", None),
    ("fub-disegno", "vectorcraft-tools", None),
];

/// I crate che non devono vedere VectorCraft nemmeno attraverso qualcun altro.
const VECTORCRAFT_FREE: &[&str] = &["fub-abi", "fub-kernel", "fub-sdk"];

/// I crate di un motore (`family`) fra le dipendenze dichiarate di un membro,
/// con il genere e se sono opzionali.
pub(super) fn engine_declared<'a>(
    graph: &Graph<'a>,
    member: &str,
    family: &str,
) -> Vec<(&'a str, Option<&'a str>, bool)> {
    let pkg = arr(graph.metadata, "packages")
        .iter()
        .find(|p| str_of(p, "name") == member)
        .unwrap_or_else(|| panic!("`{member}` non è nel workspace"));
    arr(pkg, "dependencies")
        .iter()
        .filter(|d| in_families(str_of(d, "name"), &[family]))
        .map(|d| {
            (
                str_of(d, "name"),
                d.get("kind").and_then(Value::as_str),
                d.get("optional").and_then(Value::as_bool).unwrap_or(false),
            )
        })
        .collect()
}

/// Ogni membro che nomina un crate del motore `family` è fra i suoi
/// proprietari, e ogni riga di `owners` c'è ancora. Si guardano **tutti** i
/// membri, e tutti i generi di dipendenza: anche un test che costruisce un
/// documento del motore lega quel crate al motore.
fn only_owners_name(family: &str, owners: &[(&str, &str, Option<&str>)], hint: &str) {
    let metadata = metadata();
    let graph = Graph::new(&metadata);

    let mut guilty = Vec::new();
    for member in graph.members() {
        // I crate del motore si nominano fra loro: non sono adattatori.
        if in_families(member, &[family]) {
            continue;
        }
        for (name, kind, _) in engine_declared(&graph, member, family) {
            let allowed = owners
                .iter()
                .any(|(m, n, k)| *m == member && *n == name && *k == kind);
            if !allowed {
                guilty.push(format!("{member} → {name} ({})", kind.unwrap_or("normale")));
            }
        }
    }
    assert!(
        guilty.is_empty(),
        "{guilty:?}: dipendenze da {family} fuori dall'elenco dei proprietari.\n{hint}"
    );

    for (member, name, kind) in owners {
        assert!(
            engine_declared(&graph, member, family)
                .iter()
                .any(|(n, k, _)| n == name && k == kind),
            "l'elenco dei proprietari di {family} ha {member} → {name}, che non c'è \
             più: togli la riga, l'elenco descrive il presente."
        );
    }
}

/// Nessun crate di `free` raggiunge il motore `family` fra le dipendenze
/// normali, nemmeno attraverso un altro.
fn the_core_does_not_reach(family: &str, free: &[&str], what: &str) {
    let metadata = metadata();
    let graph = Graph::new(&metadata);

    for member in free {
        let reached: Vec<&str> = graph
            .closure(member)
            .into_iter()
            .filter(|n| in_families(n, &[family]))
            .collect();
        assert!(
            reached.is_empty(),
            "`{member}` raggiunge {reached:?} fra le dipendenze normali: il\n\
             contratto, il core e l'SDK non conoscono {what}."
        );
    }
}

/// I proprietari di WordCraft (F4 di `piano_motori_craft.md`): il motore cambia
/// in fretta, e ogni crate che lo nomina è un posto in più da correggere a ogni
/// aggiornamento.
#[test]
fn only_the_adapters_name_wordcraft() {
    only_owners_name(
        "wordcraft",
        WORDCRAFT_OWNERS,
        "Il motore entra da `fub-format-rich` (documenti) e da `fub-features`\n\
         (correttore, feature `proof`). Un altro crate passa da quegli\n\
         adattatori; se davvero serve, è una decisione da prendere aggiornando\n\
         `WORDCRAFT_OWNERS` qui e l'ADR 0213, con chi possiede `fub-format-rich`.",
    );
}

#[test]
fn the_core_does_not_reach_wordcraft() {
    the_core_does_not_reach("wordcraft", WORDCRAFT_FREE, "il motore dei documenti");
    the_core_does_not_reach(
        "craft",
        WORDCRAFT_FREE,
        "le librerie del motore dei documenti",
    );
}

/// craft-libs ha lo stesso confine di WordCraft, che la usa: ogni crate che la
/// nomina è un posto in più da correggere a ogni aggiornamento.
#[test]
fn only_the_owners_name_craft_libs() {
    only_owners_name(
        "craft",
        CRAFT_LIBS_OWNERS,
        "Le librerie di WordCraft entrano soltanto da `fub-features` (il correttore)\n\
         e da `fub-format-rich` (il lettore dei metafile). Il resto passa dai crate\n\
         `wordcraft-*` di `fub-format-rich`; se davvero\n\
         serve un altro proprietario, è una decisione da prendere aggiornando\n\
         `CRAFT_LIBS_OWNERS` qui e l'ADR 0213.",
    );
}

/// I proprietari di GridCraft: lo stesso confine, per il foglio di calcolo.
#[test]
fn only_the_adapter_names_gridcraft() {
    only_owners_name(
        "gridcraft",
        GRIDCRAFT_OWNERS,
        "Il motore entra soltanto da `fub-format-xlsx`. Un altro crate passa da\n\
         quell'adattatore; se davvero serve, è una decisione da prendere\n\
         aggiornando `GRIDCRAFT_OWNERS` qui e l'ADR 0214.",
    );
}

#[test]
fn the_core_does_not_reach_gridcraft() {
    the_core_does_not_reach(
        "gridcraft",
        GRIDCRAFT_FREE,
        "il motore del foglio di calcolo",
    );
}

/// I proprietari di VectorCraft: lo stesso confine, per il disegno.
#[test]
fn only_the_adapter_names_vectorcraft() {
    only_owners_name(
        "vectorcraft",
        VECTORCRAFT_OWNERS,
        "Il motore del disegno entra soltanto da `fub-disegno`. Un altro crate\n\
         passa da quell'adattatore; se davvero serve, è una decisione da\n\
         prendere aggiornando `VECTORCRAFT_OWNERS` qui e l'ADR 0239.",
    );
}

#[test]
fn the_core_does_not_reach_vectorcraft() {
    the_core_does_not_reach("vectorcraft", VECTORCRAFT_FREE, "il motore del disegno");
}
