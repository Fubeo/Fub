// Testi degli oggetti del documento (T26): le voci del menu e gli avvisi. I nomi degli oggetti e
// dell'editor dei disegni sono quelli di sempre (`rich.atom.*`, `rich.drawing.*`).
import { catalog } from "../../../i18n/strings";

const IT = {
  several: "{n} oggetti",
  readonly: "Il documento è in sola lettura: l'oggetto resta com'è.",
  failed: "Non è stato possibile cambiare l'oggetto.",
  wrap: "Testo intorno",
  inline: "In linea col testo",
  square: "Quadrato: il testo gli gira attorno",
  topAndBottom: "Sopra e sotto: il testo salta l'oggetto",
  inFrontOfText: "Davanti al testo",
  behindText: "Dietro al testo: il testo gli passa sopra",
  wrapBodyOnly: "Fuori dal testo della pagina un oggetto sta in linea col testo.",
  onlyOne: "Questa voce vale per un oggetto alla volta: scegline uno solo.",
  rotate: "Ruota e capovolgi",
  right: "Ruota a destra di 90°",
  left: "Ruota a sinistra di 90°",
  flipVertical: "Capovolgi in verticale",
  flipHorizontal: "Capovolgi in orizzontale",
  alt: "Testo alternativo…",
  altTitle: "Testo alternativo",
  altLabel: "Descrizione per chi non vede l'oggetto",
  forward: "Porta avanti",
  backward: "Porta indietro",
  remove: "Elimina",
  choose: "Scegli più oggetti",
} as const;

const EN: Record<keyof typeof IT, string> = {
  several: "{n} objects",
  readonly: "The document is read-only: the object stays as it is.",
  failed: "Couldn't change the object.",
  wrap: "Wrap text",
  inline: "In line with text",
  square: "Square: the text goes around it",
  topAndBottom: "Top and bottom: the text skips the object",
  inFrontOfText: "In front of text",
  behindText: "Behind text: the text passes over it",
  wrapBodyOnly: "Outside the page text an object stays in line with the text.",
  onlyOne: "This works on one object at a time: select just one.",
  rotate: "Rotate and flip",
  right: "Rotate right 90°",
  left: "Rotate left 90°",
  flipVertical: "Flip vertically",
  flipHorizontal: "Flip horizontally",
  alt: "Alt text…",
  altTitle: "Alt text",
  altLabel: "Description for people who can't see the object",
  forward: "Bring forward",
  backward: "Send backward",
  remove: "Delete",
  choose: "Select several objects",
};

const OBJECTS_CATALOG = catalog(IT, { en: EN });
export const objectsText = OBJECTS_CATALOG.t;
