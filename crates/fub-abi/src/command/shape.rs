//! La forma di un parametro di testo: cosa c'è dentro, detto a chi compila un
//! modulo.
//!
//! [`ParamKind`](super::ParamKind) dice *cosa viaggia* (un testo) e resta il
//! solo vincolo che l'host fa rispettare. La forma è un'aggiunta: dice di che
//! testo si tratta, perché una palette possa proporre i valori giusti invece di
//! un campo vuoto, e una CLI possa spiegarli. Non cambia ciò che il comando
//! accetta: un testo qualunque resta valido, e a convalidarlo è il comando.
//!
//! È **additiva** nel JSON del confine: un parametro senza forma non porta il
//! campo, e una shell che non la conosce (o non conosce una sua specie) disegna
//! il campo di testo di sempre. Per questo non è una variante di `ParamKind`:
//! quella è un discriminante dell'ABI, e una specie nuova lì romperebbe chi
//! non la sa leggere invece di ripiegare sul testo.

use serde::{Deserialize, Serialize};

/// Cosa contiene un parametro di testo.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ParamShape {
    /// Il nome di una nota del vault, di regola una della cartella che
    /// l'impostazione `setting` del componente `component` nomina,
    /// sottocartelle comprese (la cartella dei modelli, per i modelli). Chi
    /// compila propone quelle note per nome; una nota fuori dalla cartella si
    /// scrive ancora per intero. Un'impostazione vuota vale il suo default.
    NoteInFolder { component: String, setting: String },
    /// Un oggetto JSON di proprietà, nome → valore (`{"stato":"da fare"}`).
    /// Chi compila può chiederle come righe nome e valore e tenere il testo
    /// grezzo come scelta avanzata.
    Properties,
}

impl ParamShape {
    /// La forma di un parametro che nomina una nota della cartella tenuta
    /// dall'impostazione `setting` di `component`.
    pub fn note_in_folder(component: impl Into<String>, setting: impl Into<String>) -> Self {
        ParamShape::NoteInFolder {
            component: component.into(),
            setting: setting.into(),
        }
    }
}
