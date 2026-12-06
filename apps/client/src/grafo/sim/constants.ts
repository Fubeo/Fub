// Costanti del motore del grafo (portate da `PLAN-ui/graph-sim.js` righe 37–47 e 346).

export const TIME_SCALE = 400;
export const REP_REF = 120;
export const PERSONAL = 0.45;
export const PERSONAL_PUSH = 15;
export const ANNEAL = 0.12;
export const ANNEAL_FLOOR = 0.55;
export const G_DT = 1 / 60;
export const QUIET = 0.25;

/* quando fermarsi. Una disposizione non arriva mai a zero da sola: le note isolate continuano a scivolare lungo il loro anello a
   pochi pixel al secondo, per minuti, e un mucchio stretto dagli urti trema sul posto. Perciò a grafo freddo, quando in una
   finestra di SLEEP_WIN passi nessun nodo si è spostato davvero (meno di SLEEP_V px/s di deriva netta), il moto si considera
   finito e si posa (worldLand: le ultime velocità si spengono in un terzo di secondo, senza lo scatto di un fermo improvviso). */
export const SLEEP_V = 6;
export const SLEEP_ALPHA = 0.02;
export const LAND_STEPS = 20;
export const SLEEP_WIN = 20;

/* G_MIN: un filo di richiamo al centro c'è sempre, così niente si perde. REST_GAP e CONTACT_GAP: quanto spazio fra due dischi
   chiedono una molla e un contatto (la molla ne chiede di più: non tira mai dentro il contatto). CONTACT_K: quanto è dura la molla
   del contatto. BOUNCE_MIN: sotto questa velocità due dischi che si toccano non rimbalzano, si appoggiano. */
export const EDGE_CLEAR = 0.3;
export const EDGE_PUSH = 10;
export const CLEAR_ALPHA = 0.15;
export const ORPHAN_G = 1.5;
export const G_MIN = 0.0004;
export const THERMO = 0.7;
export const A_MAX = 6e5;
export const GAMMA = 2;
export const CONTACT_GAP = 4;
export const REST_GAP = 8;
export const BOUNCE_MIN = 40;
export const CONTACT_K = 24000;
export const LEAF = 8;
export const DEPTH = 24;

/* le celle «avanti»: ogni coppia di celle vicine si guarda da un lato solo */
export const FWD = [0, 0, 1, 0, 0, 1, 1, 1, 1, -1] as const;

/* ——— la gelatina (sim/wobble.ts): un nodo che corre si allunga nella direzione in cui va, poi oscilla e torna tondo ——— */
export const WOB = { omega: 2 * Math.PI * 4, zeta: 0.2, cap: 0.4, speed: 1500 } as const;
