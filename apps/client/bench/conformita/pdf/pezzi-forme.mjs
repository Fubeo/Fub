// La mappa del PDF, le forme e la copertura (T21). Nessuna delle viste del
// banco disegna una forma o una copertura: le parti stanno in `DA_COPRIRE`
// finché T21 non aggiunge la sua vista e i suoi pezzi.
import { daCoprire } from "./comuni.mjs";

export const PEZZI = [];

export const DA_COPRIRE = [
  daCoprire("forme.copertura", '.pdv[data-mode="modifica"] .pdk-cv', "nessuna vista disegna una copertura: la porta T21 con la sua vista"),
  daCoprire("forme.tratto", ".ink-live[data-shape]", "la forma mentre si disegna: nessuna vista la tiene a metà tratto"),
];

export const ANIMAZIONI = [];
