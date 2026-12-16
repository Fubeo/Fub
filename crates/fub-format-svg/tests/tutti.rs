//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod annotations;
mod conformance;
mod fuzz;
mod links;
mod memory_host;
mod model;
mod render;
mod retitle;
mod serialize;
