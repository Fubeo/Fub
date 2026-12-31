//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod colori_del_tema;
#[allow(unused_imports)]
mod common;
mod corpus_banco;
mod export;
mod forme_di_altri;
mod fuzz;
mod immagini_di_word;
mod importers;
mod innesto_storie;
mod link_da_campo;
mod link_e_tema;
mod migrazione_bozze;
mod motore;
mod odt;
mod pacchetto;
mod preservation;
mod revisioni;
mod segnalibri_e_a_capo;
mod tabelle_con_stile;
