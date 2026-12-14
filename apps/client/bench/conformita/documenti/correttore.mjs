// La mappa dei documenti, area «correttore» (T31). Il simulatore del piano
// non ha un correttore nei documenti: né sottolineature né menu nel
// `docx-*.js` e nel `docx.css`. Il correttore dei documenti prende allora
// l'aspetto di quello delle note (la sottolineatura ondulata e il menu della
// shell), che la mappa dell'editor confronta già. Qui resta una voce da
// coprire, così il buco si vede nel riassunto finché T31 non sceglie la
// scena e il pezzo da confrontare.
export const VISTE = {};
export const PEZZI = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE = [
  {
    id: "correttore.sottolineatura",
    prototipo: null,
    app: ".pane.focus .dx-marks",
    perche: "il simulatore del piano non ha il correttore dei documenti: T31 prende l'aspetto di quello delle note e sceglie qui il pezzo da confrontare",
  },
];
