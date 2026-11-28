/** L'anatomia del pezzo `skin/link-card.css`. La scheda al passaggio sui
 *  collegamenti (`shells/scrittoio/sheets/link-card.ts`), dentro il popover
 *  del kit: l'anteprima del prototipo (`.hovercard`). */
import { S, type PartAnatomy } from "./types";

export const LINK_CARD: PartAnatomy = {
  part: "link-card",
  layer: "cornice",
  components: [
    // Il popover che la porta: la scheda veste solo quello che la contiene
    // (`:has(> .link-card)`), non le altre schede al passaggio.
    { name: "link-card-popover", states: [S("rest")], hooks: ["kit-popover", "kit-hover-card"] },
    // Titolo, ritaglio della nota e i tre gesti (apri, di fianco, nuova
    // linguetta) o «Crea».
    {
      name: "link-card",
      states: [S("rest")],
      hooks: ["link-card", "link-card-head", "link-card-title", "link-card-where", "link-card-body", "link-card-note", "link-card-actions"],
    },
    {
      name: "link-card-action",
      states: [S("rest"), S("hover"), S("pressed"), S("focused")],
      hooks: ["link-card-action", "link-card-primary"],
    },
  ],
};
