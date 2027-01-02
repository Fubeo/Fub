//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod bear_e_textbundle;
mod codifiche;
mod comandi_in_italiano;
mod errori_in_due_lingue;
mod import_senza_perdite;
mod notion_daily;
mod notion_export;
mod roam_e_logseq;
mod testi_interi;
mod transfer_paths;
