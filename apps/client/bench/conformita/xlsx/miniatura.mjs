// La mappa del foglio, area «miniatura» (T45): la miniatura del foglio nel
// commutatore dei file (`xlThumb`, `.xl-th`).
import { attende } from "./comuni.mjs";

export const PEZZI = attende("T45", [
  { id: "miniatura.foglio", vista: "xl-commutatore", prototipo: ".xl-th", app: ".xl-th", proprieta: ["height", "border-radius", "background", "box-shadow"] },
  { id: "miniatura.cella", vista: "xl-commutatore", prototipo: ".xl-th td", app: ".xl-th td", proprieta: ["height", "padding", "border"] },
]);

export const ANIMAZIONI = [];
