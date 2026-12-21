// **Quali scene si fotografano, e in quale luce.**
//
// Le scene di `SCENE` le aprono tutte il contrasto e la tastiera
// (`bench/a11y.mjs`), in tutte e due le luci. Le foto costano di più: si
// rifanno dal runner, si guardano una per una, e tengono ferma la PR finché non
// sono rifatte. Nelle PR dal 15 al 19 dicembre 2026 le foto erano rosse su 33
// PR, e un solo difetto l'avevano trovato loro; la conformità al prototipo e il
// contrasto, rossi su 10, ne avevano trovati 6. Quindi la foto resta dove nessun
// altro controllo guarda l'insieme della pagina, una volta per schermata:
//
// - le scene di `DUE_LUCI`, la schermata di ogni area e i suoi stati maggiori,
//   in tutte e due le luci;
// - le altre, anche quelle nuove, in una luce sola: metà nella scura e metà
//   nella chiara, sempre la stessa per la stessa scena, così i due job della CI
//   si dividono il lavoro e nessuna delle due luci resta senza;
// - la copia stretta di una scena già fotografata, nessuna foto, tranne quelle
//   di `STRETTE`, una per area;
// - il telefono, nessuna: la sua interfaccia va rifatta, e fino ad allora la
//   guardano il contrasto e la tastiera.

/// Le due luci del banco.
export const LIGHTS = Object.freeze(["dark", "light"]);

const elenco = (testo) => new Set(testo.trim().split(/\s+/));

/// Le scene che si fotografano in tutte e due le luci.
export const DUE_LUCI = elenco(`
  startup explore search menu menu-albero-nota menu-scheda toast notices inspector ispettore-calendario
  scrivania empty new-vault-profile narrow confirm-danger avvio-attesa avvio-guasto
  settings prefs-appearance prefs-theme-settings settings-components impostazioni-motore scorciatoie-disegno
  launcher-files launcher-commands launcher-empty
  reading source pagina-del-giorno concentration barra-formato mini-barra-selezione icone-emoji menu-selezione
  live-01-panoramica live-13-panoramica-fondo live-14-tabella-attiva live-31-pezzi promemoria-01-scelta
  formula-04-simboli formula-11-latex trasclusione-viva-01-passaggio slash-01-aperto
  testata-01-scrittura testata-02-lettura proprieta-01-righe proprieta-03-data opzioni-02-stato tipi-07-pagina
  blocchi-02-selezione blocchi-03-menu commenti-01-margine commenti-07-pannello
  diagramma-01-riposo diagramma-08-tracciato-casi diagramma-sorgente-01-accanto
  schede-vive-02-attiva estratti-02-estratto valori-cella-01-scrittura grafici-01-scrittura
  scheda-documento-01-riposo schede-pdf-01-riposo scheda-disegno-01-riposo scheda-lavagna-01-riposo
  scheda-craft-01-riposo
  base-barra base-stato-bacheca base-stato-tabella base-calendario base-mappa-tessere base-tempo base-nota
  grid-workbook grid-selection grid-ribbon grid-commands grid-result-table
  foglio-vassoio foglio-galleria foglio-griglia foglio-menu foglio-formula foglio-formula-completa foglio-piede foglio-commutatore
  documenti-lettera documenti-schede documenti-revisioni documenti-commenti documenti-lettura documenti-tabella documenti-mini-barra
    documenti-trova documenti-intestazione
  document-docx window-document
  draw-open draw-selection disegno-completo disegno-risorse disegno-design disegno-cassetto disegno-fam-colore
  disegno-fam-livelli disegno-tavolozza disegno-menu lavagna lavagna-attiva excalidraw-vista
  graph grafo-esplora grafo-modifica pdf-lungo nota-pdf photo-xmp craft-prepara raw
  esporta-pdf esporta-pdf-temi esporta-pdf-blocco cronologia-albero cronologia-confronto
  kit kit-documenti kit-popover kit-dialog catalog-components catalog-palette catalog-samples
`);

/// Le finestre strette che si fotografano: una per area, in una luce.
export const STRETTE = elenco(`
  nota-stretta pagina-del-giorno-stretta testata-03-lettura-stretta proprieta-08-data-stretta blocchi-04-stretta
  commenti-04-stretta schede-vive-04-stretta launcher-narrow
  base-calendario-stretto base-stato-bacheca-stretta foglio-stretto grid-large-intervallo-700
  documenti-lettera-stretta document-docx-narrow draw-narrow disegno-completo-800
  disegno-fam-elaborazione-prima-800 impostazioni-motore-800 esporta-pdf-stretta cronologia-stretta
`);

/// Il nome di una scena che ripete un'altra in una finestra stretta.
const STRETTA = /-(700|800|narrow|stretta|stretto)$/;

/// In quali luci si fotografa una scena: nessuna, una o tutte e due.
export function photoLights(scene) {
  if (scene.page === "mobile") return [];
  if (DUE_LUCI.has(scene.id)) return LIGHTS;
  if (STRETTA.test(scene.id) && !STRETTE.has(scene.id)) return [];
  const somma = [...scene.id].reduce((totale, lettera) => totale + lettera.charCodeAt(0), 0);
  return [LIGHTS[somma % LIGHTS.length]];
}
