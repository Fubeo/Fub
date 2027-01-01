//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod annotated_export;
mod backlinks_view_e2e;
mod backup_e2e;
mod base_commands_e2e;
mod both_hosts_answer_alike;
mod catalogs;
mod commands_e2e;
mod conformance;
mod custom_blocks_e2e;
mod data_channel_e2e;
mod draw_export;
mod draw_interop;
mod draw_interop_opacity;
mod draw_templates;
mod extract_notes_e2e;
mod first_snapshot_does_not_rewrite_the_index;
mod folders_e2e;
mod gergo;
mod graph_has_two_halves;
mod graph_view_e2e;
mod heading_rename_e2e;
mod history_view_e2e;
mod lavagna;
mod lavagna_link;
mod lavagna_link_altre;
#[allow(clippy::module_inception)]
mod lavagna_nota;
mod link_texts_e2e;
mod merge_notes_e2e;
mod move_notes_e2e;
mod outline_view_e2e;
mod panel_counts_what_it_declares;
mod pdf_book_e2e;
mod pdf_export_e2e;
mod people_property_e2e;
mod properties_date_time_e2e;
mod properties_kind_e2e;
mod properties_text_e2e;
mod properties_view_e2e;
mod property_kind_names;
mod property_links_rename_e2e;
mod queries_e2e;
mod rename_counts_links_e2e;
mod stats_view_e2e;
mod table_sheet_e2e;
mod tags_rename_e2e;
mod tags_view_e2e;
mod tasks_e2e;
mod template_e2e;
mod template_moves_e2e;
mod trash_view_e2e;
mod versioning_e2e;
mod view_refresh_masks;
mod who_answers_opens_the_bytes;
