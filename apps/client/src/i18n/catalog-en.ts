// L'inglese del catalogo delle stringhe della shell: **solo dati**, come
// `catalog.ts`, che lo riesporta. Sta in un file suo perché le due lingue
// insieme passavano il budget di un chunk (`shell-strings-en` in
// `vite.config.ts`). L'import della forma è di soli tipi: a runtime questo
// file non dipende da niente.

import type { Key } from "./catalog";
import { EN_CORNICE } from "./catalog-en-cornice";
import { EN_ESPLORA } from "./catalog-en-esplora";
import { EN_FINESTRA } from "./catalog-en-finestra";
import { EN_TELEFONO } from "./catalog-en-telefono";
import { EN_LAVAGNA } from "./catalog-en-lavagna";
import { EN_MENU } from "./catalog-en-menu";
import { EN_IMPOSTAZIONI } from "./catalog-en-impostazioni";
import { EN_IMPOSTAZIONI_CAMPI } from "./catalog-en-impostazioni-campi";
import { EN_IMPOSTAZIONI_PAGINE } from "./catalog-en-impostazioni-pagine";
import { EN_IMPOSTAZIONI_ANTEPRIMA } from "./catalog-en-impostazioni-anteprima";
import { EN_CANCELLO_TEMA } from "./catalog-en-cancello-tema";
import { EN_IMPOSTAZIONI_TEMI } from "./catalog-en-impostazioni-temi";
import { EN_SCORCIATOIE } from "./catalog-en-scorciatoie";
import { EN_TIPI } from "./catalog-en-tipi";
import { EN_GRAFO } from "./catalog-en-grafo";
import { EN_CRONOLOGIA } from "./catalog-en-cronologia";
import { EN_CALENDARIO } from "./catalog-en-calendario";
import { EN_MARGINE } from "./catalog-en-margine";
import { EN_LEGATO } from "./catalog-en-legato";
import { EN_SCRIVANIA } from "./catalog-en-scrivania";
import { EN_PDF } from "./catalog-en-pdf";
import { EN_PEN_CASE } from "./catalog-en-astuccio";
import { EN_BARRA } from "./catalog-en-barra";

/// L'inglese. Il tipo è ciò che lo tiene completo: togliere una riga qui è un
/// errore di compilazione, non una chiave nuda scoperta da qualcuno.
export const EN: Record<Key, string> = {
  ...EN_CORNICE,
  ...EN_ESPLORA,
  ...EN_FINESTRA,
  ...EN_TELEFONO,
  ...EN_LAVAGNA,
  ...EN_MENU,
  ...EN_IMPOSTAZIONI,
  ...EN_IMPOSTAZIONI_CAMPI,
  ...EN_IMPOSTAZIONI_PAGINE,
  ...EN_IMPOSTAZIONI_ANTEPRIMA,
  ...EN_CANCELLO_TEMA,
  ...EN_IMPOSTAZIONI_TEMI,
  ...EN_SCORCIATOIE,
  ...EN_TIPI,
  ...EN_GRAFO,
  ...EN_CRONOLOGIA,
  ...EN_CALENDARIO,
  ...EN_MARGINE,
  ...EN_LEGATO,
  ...EN_SCRIVANIA,
  ...EN_PDF,
  ...EN_PEN_CASE,
  ...EN_BARRA,
};
