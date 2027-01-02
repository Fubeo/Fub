//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod cli_contract;
mod clipper_native;
mod mcp;
mod mcp_letture;
mod mcp_piani;
mod sessione;
mod through_app;
