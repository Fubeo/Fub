// Il passo con cui il blocco in mano raggiunge il puntatore.
//
// I coefficienti sono tarati su un fotogramma di 60 Hz (prototipo 2954) e si
// riscalano sul tempo davvero passato: a 120 o 144 Hz il blocco non diventa
// più rigido, e dopo un fotogramma perso non resta indietro.

/// Un fotogramma a 60 Hz (ms): la misura su cui sono tarati i passi.
export const FRAME_60_MS = 1000 / 60;
/// L'inclinazione più grande del blocco che corre di lato (gradi, prototipo 2954).
export const TILT_MAX = 1.1;

/// Dove sta il blocco (`cx`, `cy`, px), dove va (`tx`, `ty`) e quanto è
/// inclinato (gradi).
export interface Chase {
  tx: number;
  ty: number;
  cx: number;
  cy: number;
  tilt: number;
}

/// Un passo di `elapsed` ms verso il puntatore: in due o tre fotogrammi a
/// 60 Hz, inclinandosi appena quando corre di lato. Vicino all'arrivo si
/// posa esatto, così il ciclo dei fotogrammi sa quando spegnersi.
export function chase(at: Chase, elapsed = FRAME_60_MS): void {
  const frames = elapsed / FRAME_60_MS;
  const step = (perFrame: number) => 1 - Math.pow(1 - perFrame, frames);
  const vx = at.tx - at.cx;
  at.cx += vx * step(0.5);
  at.cy += (at.ty - at.cy) * step(0.72);
  at.tilt += (Math.max(-TILT_MAX, Math.min(TILT_MAX, vx * 0.045)) - at.tilt) * step(0.18);
  if (Math.abs(at.tx - at.cx) < 0.05) at.cx = at.tx;
  if (Math.abs(at.ty - at.cy) < 0.05) at.cy = at.ty;
  if (Math.abs(at.tilt) < 0.005 && at.cx === at.tx) at.tilt = 0;
}

/// Quanto il blocco resta fermo sul puntatore prima che il ciclo si spenga
/// (ms). Con fotogrammi lunghi (una macchina lenta) un passo solo arriva, e
/// spegnere subito vorrebbe dire togliere e rimettere lo strato a ogni
/// `pointermove`: un trascinamento lento lo pagherebbe a ogni fotogramma.
/// Due fotogrammi a 30 Hz bastano; più a lungo lo strato resta acceso dopo
/// che il blocco si è fermato, e alla ripresa del gesto lo si toglie e lo si
/// rimette in due fotogrammi di fila (il banco del moto lo vede).
export const REST_MS = 60;

/// Il blocco è arrivato ed è fermo da almeno `REST_MS`: conta il tempo che
/// passa da fermo e lo azzera appena il puntatore lo porta altrove.
export function arrived(at: Chase & { rest: number }, elapsed: number): boolean {
  const still = at.cx === at.tx && at.cy === at.ty && at.tilt === 0;
  at.rest = still ? at.rest + elapsed : 0;
  return at.rest >= REST_MS;
}
