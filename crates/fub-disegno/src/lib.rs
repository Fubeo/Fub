//! L'adattatore del motore del disegno (piano K5): l'unico crate di Fub che
//! nomina il motore. Apre un SVG nel motore, tiene la scena in sincronia con il
//! file, traduce i gesti e i comandi di Fub e dice ciò che il motore non sa
//! modificare. I moduli sono vuoti: li riempiono i task del piano che li
//! nominano.

// Senza le famiglie restano aiuti che solo loro chiamano.
#![cfg_attr(not(feature = "completo"), allow(dead_code))]
#![forbid(unsafe_code)]

/// Aprire un disegno nel motore a partire dai byte del file.
pub mod apertura;
/// I campioni del documento fra il file e il motore.
pub mod campioni;
/// I campioni predefiniti del motore portati nel formato (`swatch.resetDefaults`).
#[cfg(feature = "completo")]
mod campioni_predefiniti;
/// L'indice dei comandi del Disegno completo, letto dalla mappa.
#[cfg(feature = "completo")]
pub mod catalogo;
/// I collegamenti che una fusione toglierebbe senza dirlo.
mod collegamenti;
/// I comandi del motore tradotti in comandi di Fub.
pub mod comandi;
/// La differenza fra due stati della scena, scritta come operazioni.
pub mod differenza;
/// Il motore non tocca il disco: le radici del processo e la guardia prima
/// del motore.
pub mod disco;
/// La maschera e il filtro dei livelli, com'erano scritti nel file.
mod effetti_dei_livelli;
/// Il corpo espanso di un oggetto con la ricetta: la grafica del motore.
mod espansa;
/// Le famiglie del Disegno completo, ognuna con il suo stato pigro.
#[cfg(feature = "completo")]
pub mod famiglie;
/// Ciò che il file dice di una forma e il motore non tiene.
mod forma_letta;
/// `fub:geom` di una forma portato dove la forma è andata.
mod forma_mossa;
/// Le frasi del motore nella lingua dell'app.
pub mod frasi;
/// I gesti delle forme, della selezione e del testo.
pub mod gesti;
/// Le guide del righello di `fub:guides` nel motore.
mod guide;
/// Gli identificatori stabili degli elementi del disegno.
pub mod id;
/// La lingua dei nomi che il motore dà a ciò che crea.
pub mod lingua;
/// I livelli senza oggetti, che l'import del motore salta.
mod livelli_vuoti;
/// La mappa fra gli elementi della scena di Fub e gli oggetti del motore.
pub mod mappa;
/// Il motore iscritto in `fub-motori`, costruito alla prima richiesta.
pub mod motore;
/// Gli oggetti del file da copiare com'è scritto.
mod oggetti_scritti;
mod parole;
/// Ciò che il motore non sa modificare e che resta com'è nel file.
pub mod perdite;
mod pezzi;
/// Le preferenze del motore come impostazione di Fub (`draw.motore`).
pub mod preferenze;
/// Lo spessore delle linee a spessore variabile: il profilo e il contorno.
mod profilo;
mod resto;
/// La ricetta di un oggetto ricco accanto all'elemento.
pub mod ricetta;
mod ritocco;
/// Le sfumature del motore scritte come risorse private della scena.
mod sfumature;
mod simboli;
/// La sincronia fra il documento del motore e il file sul disco.
pub mod sincronia;
mod tavole;
mod trasformazioni_css;
mod trasparenza;
