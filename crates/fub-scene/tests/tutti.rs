//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod analysis;
mod annotation;
mod classify;
#[allow(unused_imports)]
mod common;
mod connectors;
mod diagnostics;
mod export_limits;
mod export_vectors;
mod ink;
mod labels;
mod ops_vectors;
mod parametric;
mod read;
mod repeat;
mod rulers;
mod varwidth;
