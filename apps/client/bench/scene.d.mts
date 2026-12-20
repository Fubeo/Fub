// **La forma delle scene, dal lato dei tipi.**
//
// `scene.mjs` gira in Node — lo legge il fotografo, che sta fuori dal browser e
// fuori da Vite — e `tsconfig.json` tiene i `.mjs` di questa cartella fuori dal
// controllo dei tipi apposta: è la riga di confine scritto lì. Ma il presidio
// (`scene.test.ts`) è un `.ts`, e da questo lato del confine la forma va
// dichiarata, o `SCENE` arriva come `any` e un presidio scritto su `any` non
// presidia niente.
//
// Il rischio di una dichiarazione senza compilatore che la tenga è che menta.
// Qui non può mentire a lungo: `scene.test.ts` verifica **a mano**, su ogni
// scena, che ci sia un id, un titolo e un `prepare` che sia una funzione. Se
// questo file e quello vero divergono, è quel test a diventare rosso.

/// Le due luci del banco.
export type Light = "dark" | "light";

/// Una scena: cosa si guarda, come ci si arriva, e su quale delle due pagine
/// del banco (la shell vera, il telefono, la finestra documento, i cataloghi).
export interface Scene {
  /// L'id, che è anche il nome del file della foto.
  id: string;
  /// Cosa si sta guardando, per chi legge il foglio di contatto.
  title: string;
  /// La query string con cui si apre la pagina (vault vuoto, quale catalogo).
  query?: string;
  /// `"shell"` per la finestra principale, `"catalog"` per il catalogo del tema,
  /// `"kit"` per quello delle primitive, `"mobile"` per il telefono e
  /// `"document"` per la finestra documento.
  page?: string;
  /// La finestra, quando la scena è uno stato che a 1280×800 non esiste.
  viewport?: { width: number; height: number };
  /// La condizione d'arrivo, al posto di `data-bench="ready"`: la valuta
  /// `waitForFunction` nella pagina. Serve alle scene dell'avvio, che non
  /// finisce mai (l'attesa) o finisce nel guasto.
  ready?: () => boolean;
  /// Quanto `ready` può farsi aspettare (ms); di serie 30 s.
  readyTimeout?: number;
  /// La scena accende il tocco emulato da Chromium, che non si spegne più per
  /// la pagina: queste scene stanno in fondo a `SCENE`.
  touch?: boolean;
  /// I gesti che portano la pagina davanti all'obiettivo. Riceve la pagina di
  /// Playwright, che da questo lato del confine non ha un tipo — i tipi di
  /// Playwright sono di Node, e Node qui non c'è.
  prepare: (page: unknown) => Promise<void>;
  /// Dove si lascia il puntatore, quando la scena fotografa un hover: il
  /// palco lo toglie da sopra l'ultimo controllo e poi chiama questo.
  hover?: (page: unknown) => Promise<void>;
}

export declare const SCENE: readonly Scene[];
/// Le scene dei gesti, senza foto di riferimento (la cartella grande).
export declare const GESTURE_SCENE: readonly Scene[];
export declare const LIGHTS: readonly Light[];
/// In quali luci si fotografa una scena: nessuna, una o tutte e due.
export declare function photoLights(scene: Pick<Scene, "id" | "page">): readonly Light[];
export declare function photoFilename(scene: Pick<Scene, "id">, light: Light): string;
export declare function sceneUrl(base: string, scene: Scene, light: Light): string;

/// Una scatola in coordinate della pagina, come `getBoundingClientRect`.
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/// Dove cliccare il velo del cassetto, in coordinate del velo, lontano dalle
/// scatole `avoid` (il cassetto, i bordi da cui i cassetti si affacciano).
export declare function scrimClickPoint(scrim: Box, avoid: readonly Box[], top?: number): { x: number; y: number };
