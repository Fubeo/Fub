// La pelle della serie Scrittoio si scrive a pezzi e si monta in un file.
//
// Vale ciò che valeva per la serie precedente: in CSS l'ordine di due regole
// della stessa specificità decide chi vince, quindi l'ordine è **dichiarato**
// qui e non dedotto dalla cartella; e un pezzo scritto ma non elencato non si
// monta, quindi `assemble` lo rifiuta invece di uscire più corta in silenzio.
// Il montaggio è quello comune a pelle e struttura (`../assemble.ts`).
//
// Ogni pezzo ha accanto il suo modulo di anatomia (`../anatomia/<pezzo>.ts`):
// l'elenco qui sotto e quello di `../anatomia.ts` sono lo stesso, e un presidio
// li confronta.
import { assemblePieces } from "../assemble";

/// I pezzi, nell'ordine in cui si montano: dal generale al particolare.
///
/// Le fondamenta e le primitive (`kit`) per prime; poi la cornice della
/// finestra, i fogli, ciò che sta dentro i fogli, le superfici che si aprono
/// sopra; il foglio stretto della cornice quasi in fondo, perché stringe ciò
/// che i pezzi prima hanno misurato per il foglio largo; il moto per ultimo,
/// perché tocca componenti che gli altri pezzi hanno già vestito.
export const ORDER = [
  "foundation",
  "controls",
  "kit",
  "kit-colore",
  "link-card",
  "cornice",
  "frame",
  "drawers",
  "tree",
  "search",
  "sheets",
  "pane-head",
  "document",
  "document-page",
  "document-icon",
  "document-blocks",
  "document-meta",
  "tabella",
  "math",
  "editors",
  "docx",
  "xlsx",
  "grid",
  "canvas",
  "canvas-cards",
  "base-bar",
  "base-views",
  "rich",
  "transclusion",
  "live-cards",
  "draw",
  "draw-vassoio",
  "exv",
  "draw-banda",
  "draw-astuccio",
  "draw-opzioni",
  "draw-fogli",
  "draw-menu",
  "draw-griglia",
  "draw-barretta",
  "draw-inviti",
  "draw-colore",
  "draw-radiale",
  "draw-design",
  "media",
  "vassoio",
  "pdf",
  "astuccio",
  "nodes",
  "graph",
  "graph-bench",
  "graph-vicini",
  "menus",
  "menus-slash",
  "diagrams",
  "launcher",
  "tab-switcher",
  "centres",
  "notices",
  "export",
  "export-pagina",
  "export-moto",
  "draw-dialogs",
  "settings",
  "settings-campi",
  "settings-pagine",
  "settings-anteprima",
  "settings-anteprima-scene",
  "settings-temi",
  "settings-gruppi",
  "welcome",
  "history",
  "floating-bar",
  "floating-bar-cust",
  "floating-bar-boxes",
  "floating-bar-v71",
  "floating-bar-deck",
  "floating-bar-library",
  // dopo le basi `.gb` dei vassoi (`vassoio`, `floating-bar`): come nel
  // simulatore, dove `office.css` segue `graph.css`, i bottoni d'ufficio
  // (`.of-b`, `.of-zb`, la fila senza spazi) vincono a parità di peso.
  "ufficio",
  "fogli-stretti",
  "sollevamento",
  "calendario",
  "margine",
  "scrivania",
  "legato",
  "jump",
  "motion",
] as const;

export type SkinPart = (typeof ORDER)[number];

/// Il file che i pezzi compongono, relativo a `src/theme/scrittoio/`.
export const SKIN = "skin.css";

const HEADER = `/* La pelle della serie Scrittoio.
 *
 * GENERATO da \`theme/scrittoio/skin/\`: non si modifica qui. Si tocca il pezzo
 * e si rigenera con \`npm run theme:generate\`; una regola scritta a mano in
 * questo file sparisce alla prima rigenerazione.
 *
 * Qui sta ciò che si vede: fondi, fili, rilievo, caratteri, e la geometria
 * interna dei componenti. La griglia della finestra, i piani e le garanzie
 * (\`[hidden]\`, anello del fuoco, moto ridotto) stanno nella struttura
 * (\`theme/scrittoio/structure.css\`), che è della shell. I valori stanno nei
 * fogli: questa pelle li consuma e non li dichiara.
 */
`;

/// Monta la pelle dai suoi pezzi. `content` è il testo di ogni pezzo, per nome.
export function assemble(content: Readonly<Record<string, string>>): string {
  return assemblePieces({ order: ORDER, header: HEADER, folder: "skin", label: "pelle", content });
}
