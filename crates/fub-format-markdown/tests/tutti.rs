//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod context_window;
#[allow(dead_code, unused_imports)]
mod corpus;
mod depth_limit;
mod entry_store_e2e;
mod frontmatter_is_not_lost;
mod frontmatter_readability;
mod hard_and_soft_break;
mod index_queries_e2e;
mod linear_parse;
mod math_between_dollars;
mod parsed_model_e2e;
mod serialize_does_not_delete;
mod spans_and_terminators;
mod superscript_and_strikethrough;
mod tab_nei_contenitori;
mod task_reminder_text;
mod the_pass_returns_to_bytes;
mod vault_e2e;
mod what_the_text_says;
mod where_the_bytes_live;
