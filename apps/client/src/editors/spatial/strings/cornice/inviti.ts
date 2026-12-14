// Stringhe della cornice del disegno: inviti del foglio vuoto (Piano 8 T14).

export const INVITI_IT = {
  "draw.cornice.empty.title": "Il foglio è vuoto",
  "draw.cornice.empty.pick": "Prendi uno strumento {side}",
  "draw.cornice.empty.side.basso": "qui sotto",
  "draw.cornice.empty.side.sinistra": "qui a sinistra",
  "draw.cornice.empty.side.destra": "qui a destra",
  "draw.cornice.empty.letter.prefix": " (o la sua lettera: ",
  "draw.cornice.empty.letter.suffix": ")",
  "draw.cornice.empty.tool.rect": "rettangolo",
  "draw.cornice.empty.tool.ink": "inchiostro",
  "draw.cornice.empty.tool.pen": "penna",
  "draw.cornice.empty.search.lead": "Non lo trovi? ",
  "draw.cornice.empty.search.tail": " e scrivi che cosa vuoi fare",
  "draw.cornice.empty.search.full": "Non lo trovi? Apri «{all}», in fondo agli strumenti, e cercalo per nome",
} as const;

export const INVITI_EN: Record<keyof typeof INVITI_IT, string> = {
  "draw.cornice.empty.title": "The canvas is empty",
  "draw.cornice.empty.pick": "Pick a tool {side}",
  "draw.cornice.empty.side.basso": "below",
  "draw.cornice.empty.side.sinistra": "on the left",
  "draw.cornice.empty.side.destra": "on the right",
  "draw.cornice.empty.letter.prefix": " (or its key: ",
  "draw.cornice.empty.letter.suffix": ")",
  "draw.cornice.empty.tool.rect": "rectangle",
  "draw.cornice.empty.tool.ink": "ink",
  "draw.cornice.empty.tool.pen": "pen",
  "draw.cornice.empty.search.lead": "Can't find it? ",
  "draw.cornice.empty.search.tail": " and type what you want to do",
  "draw.cornice.empty.search.full": "Can't find it? Open “{all}” at the end of the tools and search for it by name",
};
