// Le stringhe dell'editor dei disegni.
//
// Arrivano con la superficie del disegno, che la shell carica con un
// `import()` quando si apre un disegno (`lazy.ts`): chi non ne apre uno non le
// scarica. La lingua, la scala di ripiego, i nomi fra graffe e i plurali sono
// quelli della shell (`catalog` in `i18n/strings.ts`). Le stringhe che la
// shell mostra prima che la superficie arrivi, come gli avvisi di un file che
// non si apre, restano nel catalogo della shell.

import { catalog } from "../../i18n/strings";
import { TOOLS_EN, TOOLS_IT } from "./strings/tools";
import { DESCRIBE_EN, DESCRIBE_IT } from "./strings/describe";
import { PROPERTIES_EN, PROPERTIES_IT } from "./strings/properties";
import { EXPORT_EN, EXPORT_IT } from "./strings/export";
import { ARRANGE_EN, ARRANGE_IT } from "./strings/arrange";
import { LAYERS_EN, LAYERS_IT } from "./strings/layers";
import { SELECTION_EN, SELECTION_IT } from "./strings/selection";
import { CHROME_EN, CHROME_IT } from "./strings/chrome";
// Il Disegno completo: le finestre (K6 T6) e la scheda Risorse (K6 T10).
import { COLONNA_EN, COLONNA_IT, COMPLETO_EN, COMPLETO_IT, TEMI_EN, TEMI_IT } from "./strings/completo";
import { RISORSE_EN, RISORSE_IT } from "./strings/risorse";
import { OPZIONI_CORNICE_EN, OPZIONI_CORNICE_IT } from "./strings/cornice/opzioni";
import { SPOSTA_EN, SPOSTA_IT } from "./strings/cornice/sposta";
import { VASSOIO_EN, VASSOIO_IT } from "./strings/cornice/vassoio";
import { BANDA_EN, BANDA_IT } from "./strings/cornice/banda";
import { ASTUCCIO_EN, ASTUCCIO_IT } from "./strings/cornice/astuccio";
import { FOGLI_EN, FOGLI_IT } from "./strings/cornice/fogli";
import { MENU_EN, MENU_IT } from "./strings/cornice/menu";
import { BARRETTA_EN, BARRETTA_IT } from "./strings/cornice/barretta";
import { INVITI_EN, INVITI_IT } from "./strings/cornice/inviti";
import { BARRA_EN, BARRA_IT } from "./strings/cornice/barra";
import { COLORE_EN, COLORE_IT } from "./strings/cornice/colore";
import { RADIALE_EN, RADIALE_IT } from "./strings/cornice/radiale";
import { CARTA_EN, CARTA_IT } from "./strings/cornice/carta";
import { DESIGN_EN, DESIGN_IT } from "./strings/cornice/design";
import { CASSETTO_EN, CASSETTO_IT } from "./strings/cornice/cassetto";

/// Il catalogo italiano, che è anche la forma degli altri. Le voci stanno
/// per area in `strings/`, ciascuna con il suo inglese accanto; qui si
/// ricompongono nello stesso ordine.
const IT = {
  ...TOOLS_IT,
  ...DESCRIBE_IT,
  ...PROPERTIES_IT,
  ...EXPORT_IT,
  ...ARRANGE_IT,
  ...LAYERS_IT,
  ...SELECTION_IT,
  ...CHROME_IT,
  ...COMPLETO_IT,
  ...RISORSE_IT,
  ...TEMI_IT,
  ...COLONNA_IT,
  ...OPZIONI_CORNICE_IT,
  ...SPOSTA_IT,
  ...VASSOIO_IT,
  ...BANDA_IT,
  ...ASTUCCIO_IT,
  ...FOGLI_IT,
  ...MENU_IT,
  ...BARRETTA_IT,
  ...INVITI_IT,
  ...BARRA_IT,
  ...COLORE_IT,
  ...RADIALE_IT,
  ...CARTA_IT,
  ...DESIGN_IT,
  ...CASSETTO_IT,
} as const;

/// Una chiave del catalogo del disegno.
export type DrawKey = keyof typeof IT;

/// L'inglese, completo per tipo come quello della shell.
const EN: Record<DrawKey, string> = {
  ...TOOLS_EN,
  ...DESCRIBE_EN,
  ...PROPERTIES_EN,
  ...EXPORT_EN,
  ...ARRANGE_EN,
  ...LAYERS_EN,
  ...SELECTION_EN,
  ...CHROME_EN,
  ...COMPLETO_EN,
  ...RISORSE_EN,
  ...TEMI_EN,
  ...COLONNA_EN,
  ...OPZIONI_CORNICE_EN,
  ...SPOSTA_EN,
  ...VASSOIO_EN,
  ...BANDA_EN,
  ...ASTUCCIO_EN,
  ...FOGLI_EN,
  ...MENU_EN,
  ...BARRETTA_EN,
  ...INVITI_EN,
  ...BARRA_EN,
  ...COLORE_EN,
  ...RADIALE_EN,
  ...CARTA_EN,
  ...DESIGN_EN,
  ...CASSETTO_EN,
};

/// Il catalogo del disegno: `t` e `plural` come quelli della shell, sulle
/// chiavi del disegno.
export const drawStrings = catalog(IT, { en: EN });
export const { t, plural } = drawStrings;
