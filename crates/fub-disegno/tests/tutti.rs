//! I test d'integrazione del crate in un solo eseguibile: ogni file di
//! `tests/` è un modulo qui, e il collegamento si paga una volta invece
//! che per file. I file che toccano lo stato del processo restano
//! eseguibili a sé (vedi `[[test]]` nel Cargo.toml).

mod aggiungi_punti;
mod applica_radice;
mod argomenti_rifiutati;
mod aspetto_ereditato;
mod blocchi_ereditati;
mod campioni;
mod campioni_gruppi;
mod campioni_ordine;
#[cfg(feature = "completo")]
#[allow(unused_imports)]
mod casi;
mod collegamenti_consumati;
mod collegamenti_tenuti;
mod colore;
mod colore_campioni_legati;
mod comandi;
#[allow(unused_imports)]
mod common;
mod contagocce;
mod copia_aspetto;
mod copia_attributi;
mod copia_col_filtro;
#[cfg(feature = "completo")]
mod copia_collegamento;
mod copia_immagine;
mod copia_livello_maschera;
#[cfg(feature = "completo")]
mod copia_tratto_scalato;
mod copie_delle_forme;
mod differenza;
mod disegno_intatto;
mod effetti;
mod famiglie_inter;
mod forma_parametrica;
mod forme_composte;
mod frasi;
mod fusione;
mod generatore_forme;
mod gesti_forme;
mod gesti_motore;
mod gesti_selezione;
mod gesti_testo;
mod gruppo_riscritto;
mod gruppo_ritoccato;
mod guide_con_la_tavola;
mod letture_colore;
mod librerie_colore;
mod linea_trasformata;
mod livelli_carta;
mod livello_corrente;
mod livello_isolato;
mod livello_vuoto;
mod lunghezze_della_scena;
mod maglia;
mod marionetta_riapre;
mod modo_di_disegno;
mod nome_delle_tavole_nuove;
mod oggetti_sul_tracciato;
mod parole_dei_contorni;
mod pathfinder_tocco;
mod pezzi_riscritti;
mod pezzi_scelti;
mod pittura_dinamica;
mod pixel_testo;
mod preferenze;
mod profilo_dello_spessore;
mod quote;
mod regola_di_riempimento;
mod riapertura_aspetto;
mod ricetta;
mod ricette_riapertura;
mod riquadro_trasforma;
mod ritagli;
mod ritagli_forma;
mod ritagli_interi;
mod ritagli_riscritti;
mod sagomatore;
mod scrittura_fedele;
mod semplifica_testo_forme;
mod sfumature_preimpostate;
mod spessore;
mod sposta_leggermente;
mod sposta_tracciato_fori;
mod strumenti_grafici;
mod strumenti_simboli;
mod strumenti_testo;
#[cfg(feature = "completo")]
mod taglia_e_incolla;
mod temi_colore;
mod testo_in_area;
mod testo_in_gruppo;
mod testo_trasformato;
mod testo_verticale;
mod tracciati_matrice;
mod tracciati_punti;
mod trasparenza_nuova;
mod trasparenza_tolta;
mod tratto_avanzato;
#[cfg(feature = "completo")]
mod unisci_livelli;
#[cfg(feature = "completo")]
mod uso_dei_comandi;
#[cfg(feature = "completo")]
mod voci_coi_valori;
