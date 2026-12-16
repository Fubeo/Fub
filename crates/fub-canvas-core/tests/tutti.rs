//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod check;
mod commit;
mod describe;
mod grid_n6;
mod ink_runs;
mod ink_vectors;
mod js_encoder;
mod layout_vectors;
mod op_vectors;
mod parts_vectors;
mod patch;
mod patch_vectors;
mod read_rules;
mod read_vectors;
mod short_forms;
mod source_edit;
mod spec;
mod text_vectors;
