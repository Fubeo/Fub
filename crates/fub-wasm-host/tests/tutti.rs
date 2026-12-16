//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod a_component_that_talks;
mod catalog_signed;
mod commands_cross_the_boundary;
#[allow(unused_imports)]
mod common;
mod component_timing;
mod deferred_providers;
mod discovery;
mod format_crosses;
mod grid_bytes_crosses;
mod installed_inventory;
mod instance_door;
mod legacy_compat;
mod managed;
mod new_case_and_function;
mod published_record_does_not_grow;
mod the_first_component;
mod the_instance_and_the_turn;
mod the_model_crosses;
mod view_boundary_failures;
mod view_crosses_the_boundary;
