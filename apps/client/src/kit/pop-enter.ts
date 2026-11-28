// L'entrata dei pannelli sopra la pagina, quella del prototipo della cornice
// (`popin`, PLAN-ui/editor.html righe 470-471): 140 ms, da 4 px verso l'ancora
// e da scala 0,98, trasparente. La spendono il popover del kit, il menu aperto
// da un pulsante (`ui/motion.ts`) e il pannello del «/». Col moto ridotto la
// superficie c'è e basta, come nel prototipo (righe 667-668).
//
// Un modulo senza dipendenze: lo leggono il kit e `ui/` senza cicli.
export const POP_ENTER = { ms: 140, offset: 4, scale: 0.98, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" } as const;
