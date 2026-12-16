//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod a_named_rule_is_declared;
mod context_has_four_fields;
mod one_escape_table;
mod one_fingerprint;
mod one_normalized_form;
mod public_surface_family_delivery;
mod serialize_non_riscrive;
mod single_folder;
mod superficie_della_radice;
