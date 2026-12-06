// Parte «pdf» del catalogo italiano: vista PDF della cornice, zoom, carta, ricerca,
// miniature, password e PDF firmati (T3). Solo dati, senza import.

export const IT_PDF = {
  // Modalità del foglio (da `PLAN-ui/src/sheet.js` 190–202)
  "pdf.mode.view": "Visualizzazione",
  "pdf.mode.view.desc": "Si legge, si cerca, si seleziona il testo",
  "pdf.mode.edit": "Modifica",
  "pdf.mode.edit.desc": "Compare l'astuccio: penne, forme, note",

  // Vassoio, zoom, miniature e carta
  "pdf.bar.label": "Comandi del PDF",
  "pdf.thumbs.toggle": "Miniature",
  "pdf.thumbs.label": "Miniature delle pagine",
  "pdf.zoom.label": "Ingrandimento",
  "pdf.zoom.in": "Ingrandisci",
  "pdf.zoom.out": "Rimpicciolisci",
  "pdf.zoom.fit_width": "Adatta alla larghezza",
  "pdf.zoom.fit_page": "Adatta alla pagina",
  "pdf.zoom.auto": "Automatico",
  "pdf.paper.system": "Segue il tema",
  "pdf.paper.light": "Carta chiara",
  "pdf.paper.dark": "Carta scura",
  "pdf.paper.schedule": "Scura di notte",

  // Ricerca nel PDF
  "pdf.find.placeholder": "Cerca nel documento",
  "pdf.find.label": "Cerca nel documento",
  "pdf.find.prev": "Risultato precedente",
  "pdf.find.next": "Risultato successivo",
  "pdf.find.none": "Nessun risultato",
  "pdf.find.count": "{current} di {total}",
  "pdf.find.case": "Distingui maiuscole",
  "pdf.find.whole": "Parole intere",

  // Stati, errori e password
  "pdf.state.loading": "Apro il PDF…",
  "pdf.state.failed": "Questo PDF non si apre.",
  "pdf.state.retry": "Riprova",
  "pdf.password.prompt": "Questo PDF è protetto da una password.",
  "pdf.password.placeholder": "Password",
  "pdf.password.open": "Apri",
  "pdf.password.wrong": "Password sbagliata. Riprova.",

  // Riga di stato e firme
  "pdf.status.page_only": "pagina {n} di {total}",
  "pdf.status.page_ann.one": "pagina {n} di {total} · {count} annotazione",
  "pdf.status.page_ann.other": "pagina {n} di {total} · {count} annotazioni",
  "pdf.signed": "Firmato",
  "pdf.signed.locked": "Firmato · non si può annotare",
  "pdf.signed.certified_notice": "Questo PDF è certificato: non si può annotare senza invalidare la firma.",

  // Menu contestuale (le chiavi media.open_external, media.pdf.copy_link, media.pdf.outline, media.pdf.annotate si riusano)
  "pdf.menu.show_annotations": "Mostra le annotazioni",
  "pdf.menu.open_in_canvas": "Apri nella lavagna",
} as const;
