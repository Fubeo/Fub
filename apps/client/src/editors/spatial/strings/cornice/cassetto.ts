// Stringhe della cornice del disegno: il cassetto «Tutti gli strumenti» (Piano 8 T8).

export const CASSETTO_IT = {
  "draw.chrome.drawer.title": "Tutti gli strumenti",
  "draw.chrome.drawer.filter": "Filtra…",
  "draw.chrome.drawer.filter_label": "Filtra gli strumenti",
  "draw.chrome.drawer.families": "Famiglie",
  "draw.chrome.drawer.none": "Nessuno strumento con «{query}».",
  "draw.chrome.drawer.grid": "Griglia e guide",
  "draw.chrome.drawer.to_simple": "Passa al Semplice",
  "draw.chrome.drawer.edit": "Modifica la colonna…",
  "draw.chrome.drawer.failed": "Il cassetto non si è aperto. Riprova.",
  "draw.chrome.drawer.group.pick": "Selezione",
  "draw.chrome.drawer.group.ink": "Disegna",
  "draw.chrome.drawer.group.shape": "Forme",
  "draw.chrome.drawer.group.text": "Testo",
} as const;

export const CASSETTO_EN: Record<keyof typeof CASSETTO_IT, string> = {
  "draw.chrome.drawer.title": "All tools",
  "draw.chrome.drawer.filter": "Filter…",
  "draw.chrome.drawer.filter_label": "Filter the tools",
  "draw.chrome.drawer.families": "Families",
  "draw.chrome.drawer.none": "No tool with “{query}”.",
  "draw.chrome.drawer.grid": "Grid and guides",
  "draw.chrome.drawer.to_simple": "Switch to Simple",
  "draw.chrome.drawer.edit": "Edit the column…",
  "draw.chrome.drawer.failed": "The drawer did not open. Try again.",
  "draw.chrome.drawer.group.pick": "Selection",
  "draw.chrome.drawer.group.ink": "Draw",
  "draw.chrome.drawer.group.shape": "Shapes",
  "draw.chrome.drawer.group.text": "Text",
};
