// Canvas di misura del testo condiviso fra ricerca (T10) e strato testo (T11),
// portato da `pdvMeas()` di `PLAN-ui/src/pdf-view.js` (T5).
export { PDV_FAM } from "./layout";

let sharedCtx: CanvasRenderingContext2D | null = null;

export function pdvMeas(): CanvasRenderingContext2D | null {
  if (sharedCtx) return sharedCtx;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  sharedCtx = canvas.getContext("2d");
  return sharedCtx;
}
