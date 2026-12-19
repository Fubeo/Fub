// La shell: il foglio di calcolo nella cornice (piano `piano/cornice-office`,
// T34). Le scene stanno in `scene/foglio/<area>.mjs`, una per area della mappa
// `conformita/mappa-xlsx.mjs`; ciascuna nasce qui e prende il suo aspetto col
// lavoro che porta i suoi pezzi. Un pezzo di `bench/scene.mjs`, che le monta
// in `SCENE` dopo `S_BASE_GRIGLIA`.
import { SCENE as formula } from "./foglio/formula.mjs";
import { SCENE as griglia } from "./foglio/griglia.mjs";
import { SCENE as menu } from "./foglio/menu.mjs";
import { SCENE as miniatura } from "./foglio/miniatura.mjs";
import { SCENE as modi } from "./foglio/modi.mjs";
import { SCENE as piede } from "./foglio/piede.mjs";
import { SCENE as riquadriPop } from "./foglio/riquadri-pop.mjs";
import { SCENE as riquadri } from "./foglio/riquadri.mjs";
import { SCENE as stretto, TELEFONO } from "./foglio/stretto.mjs";
import { SCENE as vassoio } from "./foglio/vassoio.mjs";

export const S_FOGLIO = [...vassoio, ...riquadriPop, ...riquadri, ...miniatura, ...menu, ...formula, ...piede, ...griglia, ...modi, ...stretto];
/// Le scene del foglio al telefono: nella pagina `mobile`, con quelle di `S_TELEFONO`.
export const S_FOGLIO_TELEFONO = TELEFONO;
