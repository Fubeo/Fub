//! Il ponte WebAssembly del motore dei documenti.
//!
//! Il worker dei documenti del client (ADR 0255) apre qui un pacchetto
//! `.docx`, ci fa girare i comandi di WordCraft, lo impagina e ne legge la
//! lista di disegno di ogni pagina; il disegno dei pixel resta alla finestra.
//! Come `fub-canvas-wasm`, due livelli:
//!
//! - [`api`], sicuro e provato in nativo: una tabella di documenti aperti per
//!   handle, JSON UTF-8 o byte dentro e fuori, ogni errore come
//!   `{"error": {"code", "message"}}`;
//! - [`abi`], l'unico `unsafe`: le funzioni `extern "C"` che il modulo
//!   esporta, senza nessun import.
//!
//! I comandi ammessi sono un elenco chiuso ([`commands::ALLOWED`]): il resto
//! del motore (file, finestre, stampa, voce, macro) non si raggiunge.
//! Il `.wasm` si fa con `cargo rustc -p fub-docx-wasm --lib --release
//! --target wasm32-unknown-unknown --crate-type cdylib`. Non è un contratto
//! pubblico: lo usano solo il worker e il `.wasm` della stessa build.

#![deny(unsafe_op_in_unsafe_fn)]

pub mod abi;
mod anchors;
pub mod api;
mod carry;
mod cells;
mod changes;
pub mod clicks;
pub mod commands;
pub mod comments;
pub mod display;
pub mod faces;
pub mod find;
pub mod geometry;
pub mod objects;
mod places;
pub mod proof;
pub mod running;
pub mod state;
mod stories;
pub mod styles;
#[cfg(test)]
mod typing_tests;
pub mod view;
