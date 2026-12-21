// La shell: i documenti nell'editor nuovo (piano `piano/cornice-office`, dal
// T21). Le scene stanno in `scene/documenti/<area>.mjs`, una per area della
// mappa `conformita/mappa-documenti.mjs`; ciascuna nasce col lavoro che porta
// i pezzi della sua area. Un pezzo di `bench/scene.mjs`, che le monta in
// `SCENE` dopo `S_FOGLIO`. Una riga per area: due rami che ne aggiungono una si
// uniscono da soli (`merge=union` in `.gitattributes`).
import { SCENE as correttore } from "./documenti/correttore.mjs";
import { SCENE as lettera } from "./documenti/lettera.mjs";
import { SCENE as immissione } from "./documenti/immissione.mjs";
import { SCENE as inchiostro } from "./documenti/inchiostro.mjs";
import { SCENE as oggetti } from "./documenti/oggetti.mjs";
import { SCENE as pannelli } from "./documenti/pannelli.mjs";
import { SCENE as schede } from "./documenti/schede.mjs";
import { SCENE as stati } from "./documenti/stati.mjs";
import { SCENE as vassoio } from "./documenti/vassoio.mjs";
import { SCENE as viste } from "./documenti/viste.mjs";

export const S_DOCUMENTI = [
  ...lettera,
  ...immissione,
  ...pannelli,
  ...schede,
  ...correttore,
  ...vassoio,
  ...viste,
  ...oggetti,
  ...inchiostro,
  ...stati,
];
