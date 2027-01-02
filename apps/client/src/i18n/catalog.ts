// Il catalogo delle stringhe della shell: **solo dati**.
//
// Sta in file suoi, che non importano niente fuori dal catalogo, per una
// ragione di peso e una di forma. Di peso: è testo, cresce con ogni superficie
// e lo leggono tutte le finestre, quindi ha un chunk col suo nome
// (`shell-strings` in `vite.config.ts`) invece di consumare il margine del
// chunk condiviso. Di forma: `strings.ts` importa `host/query`, che importa
// `t` da `strings.ts`; un chunk che contenesse anche quel ciclo lo
// spezzerebbe fra due file. Qui non c'è niente da cui dipendere.
//
// Le voci stanno in parti per area (`catalog-it-<area>.ts`, ognuna senza
// import), montate qui in `IT` nell'ordine di sempre; l'inglese ha le stesse
// parti (`catalog-en-<area>.ts`), con le chiavi della parte italiana.
//
// Come si scelgono le stringhe, la scala di ripiego e `t()` stanno in
// `strings.ts`.

import { IT_CORNICE } from "./catalog-it-cornice";
import { IT_ESPLORA } from "./catalog-it-esplora";
import { IT_FINESTRA } from "./catalog-it-finestra";
import { IT_TELEFONO } from "./catalog-it-telefono";
import { IT_LAVAGNA } from "./catalog-it-lavagna";
import { IT_MENU } from "./catalog-it-menu";
import { IT_IMPOSTAZIONI } from "./catalog-it-impostazioni";
import { IT_IMPOSTAZIONI_CAMPI } from "./catalog-it-impostazioni-campi";
import { IT_IMPOSTAZIONI_PAGINE } from "./catalog-it-impostazioni-pagine";
import { IT_IMPOSTAZIONI_ANTEPRIMA } from "./catalog-it-impostazioni-anteprima";
import { IT_CANCELLO_TEMA } from "./catalog-it-cancello-tema";
import { IT_IMPOSTAZIONI_TEMI } from "./catalog-it-impostazioni-temi";
import { IT_SCORCIATOIE } from "./catalog-it-scorciatoie";
import { IT_TIPI } from "./catalog-it-tipi";
import { IT_GRAFO } from "./catalog-it-grafo";
import { IT_CRONOLOGIA } from "./catalog-it-cronologia";
import { IT_CALENDARIO } from "./catalog-it-calendario";
import { IT_MARGINE } from "./catalog-it-margine";
import { IT_LEGATO } from "./catalog-it-legato";
import { IT_SCRIVANIA } from "./catalog-it-scrivania";
import { IT_PDF } from "./catalog-it-pdf";
import { IT_PEN_CASE } from "./catalog-it-astuccio";
import { IT_BARRA } from "./catalog-it-barra";

/// Il catalogo italiano. È anche la **forma** del catalogo: le altre lingue
/// devono avere le sue chiavi, tutte, o non compilano.
export const IT = {
  ...IT_CORNICE,
  ...IT_ESPLORA,
  ...IT_FINESTRA,
  ...IT_TELEFONO,
  ...IT_LAVAGNA,
  ...IT_MENU,
  ...IT_IMPOSTAZIONI,
  ...IT_IMPOSTAZIONI_CAMPI,
  ...IT_IMPOSTAZIONI_PAGINE,
  ...IT_IMPOSTAZIONI_ANTEPRIMA,
  ...IT_CANCELLO_TEMA,
  ...IT_IMPOSTAZIONI_TEMI,
  ...IT_SCORCIATOIE,
  ...IT_TIPI,
  ...IT_GRAFO,
  ...IT_CRONOLOGIA,
  ...IT_CALENDARIO,
  ...IT_MARGINE,
  ...IT_LEGATO,
  ...IT_SCRIVANIA,
  ...IT_PDF,
  ...IT_PEN_CASE,
  ...IT_BARRA,
} as const;

/// Una chiave del catalogo della shell.
export type Key = keyof typeof IT;

/// L'inglese sta in `catalog-en.ts`, col suo chunk: le due lingue insieme
/// passavano il budget di un chunk.
export { EN } from "./catalog-en";
