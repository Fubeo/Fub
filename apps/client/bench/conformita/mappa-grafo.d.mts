// La forma della mappa del grafo della cornice, dal lato dei tipi: la legge `confronto.test.ts`.
import type { DaCoprire, Pezzo } from "./confronto.mjs";
import type { DaCoprireAnimazione, Voce } from "./confronto-animazioni.mjs";

export type Gesto = (page: unknown) => Promise<unknown>;

export const PROTOTIPO: { nome: string; ramo: string; file: string; radice?: string };
export const TRADUZIONE: Record<string, string[]>;
export const TRADUZIONI: Record<string, Record<string, string[]>>;
export const STATI: Record<
  string,
  {
    luce: "light" | "dark";
    prototipo: { luce: string; larghezza: string };
    finestra: { width: number; height: number };
  }
>;
export const VISTE: Record<
  string,
  {
    stati: string[];
    prototipo: { prepara: Gesto };
    app: { scena: string; prepara?: Gesto };
  }
>;
export const PEZZI: Array<
  Pezzo & {
    vista: string;
    stati?: string[];
    gesto?: { tipo: "hover" | "focus" | "click"; prototipo: string | string[]; app: string | string[] };
  }
>;
export const DA_COPRIRE: DaCoprire[];
export const ANIMAZIONI: Voce[];
export const DA_COPRIRE_ANIMAZIONI: DaCoprireAnimazione[];
