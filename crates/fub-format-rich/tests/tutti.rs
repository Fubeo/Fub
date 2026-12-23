//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod casuali_odt;
#[allow(unused_imports)]
mod common;
mod corpus_banco;
mod corrispondenza;
mod elenchi_odt;
mod export;
mod formati_odt;
mod fuzz;
mod importers;
mod innesto_storie;
mod link_e_tema;
mod migrazione_bozze;
mod motore;
mod odt;
mod pacchetto;
mod preservation;
mod revisione_odt;
mod revisioni;
mod salvataggio_odt;
mod struttura_odt;
