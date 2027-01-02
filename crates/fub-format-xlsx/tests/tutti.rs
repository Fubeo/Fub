//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod aree_di_stampa;
mod celle_ferme;
mod commands;
mod commenti_letti;
#[allow(unused_imports)]
mod common;
mod cronologia;
mod display;
mod effetto;
mod file_di_altri;
mod filtro;
mod formato_testo;
mod formula_provata;
mod grid;
mod linguette;
mod nomi_esterni;
mod objects;
mod parts;
mod print;
mod provider;
mod rifiuti;
mod righe_con_buchi;
mod riquadri_letti;
mod riscritture_ammesse;
mod vassoio;
