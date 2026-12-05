// L'entrata e l'uscita di ogni finestra di dialogo, una sola (UX-043).
//
// Il dialogo del kit entrava con la molla `wide` (circa 750 ms) e la `.modale`
// della shell con la molla `soft` (circa 330 ms): due domande sì o no, una
// lenta il doppio dell'altra. Adesso hanno la stessa corsa, quella della
// finestra modale del prototipo della cornice (lo spazio comandi, `.veil` e
// `.k`): il velo sfuma (`fade`, 120 ms `ease-out`) e la scatola scende appena
// dall'alto stringendosi un poco (`kin`, 200 ms, da 6 px più su e da scala
// 0,975, `cubic-bezier(.2, .8, .2, 1)`). Le durate sono i token del moto più
// vicini a quelle del prototipo, gli stessi di `--duration-fast` e
// `--duration-med` in `foundation.css`: 140 ms per il velo e 220 per la
// scatola. Esce come ogni superficie: un'immagine che sfuma in `swap`.
//
// Col moto ridotto non si muove niente, né il velo né la scatola: come nella
// cornice approvata, dove `tween` e `spring` non partono (`core.js`), e come
// ogni altra superficie (UX-042).
//
// Lo spendono il dialogo del kit (`kit/dialog.ts`) e la `.modale` della shell
// (`ui/motion.ts`).
import { DURATION } from "../moto";

export const DIALOG_MOTION = {
  /// Il velo: dissolvenza in entrata.
  veil: { ms: DURATION.swap, easing: "ease-out" },
  /// La scatola: da dove entra e con che corsa.
  box: {
    from: { opacity: 0, y: -6, scale: 0.975 },
    ms: DURATION.short,
    easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  },
  /// L'uscita, velo e scatola insieme.
  leave: { ms: DURATION.swap, easing: "ease-in" },
} as const;
