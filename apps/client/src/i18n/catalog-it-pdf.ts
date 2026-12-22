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
  "pdf.paper.label": "Carta delle pagine",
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
  "pdf.state.damaged": "Il file è rovinato o incompleto.",
  "pdf.state.failed_hint": "Riprova, o aprilo con un altro programma.",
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

  // Menu contestuale (le chiavi media.open_external, media.pdf.copy_link, media.pdf.annotate si riusano)
  "pdf.menu.show_annotations": "Mostra le annotazioni",
  "pdf.menu.open_in_canvas": "Apri nella lavagna",

  // Riquadri del margine (T15)
  "pdf.box.outline": "Indice",
  "pdf.box.notes": "Annotazioni",
  "pdf.box.info": "Proprietà del documento",
  "pdf.box.loading": "Apro il documento…",
  "pdf.box.loading.help": "Quando è pronto, questo riquadro lo segue.",
  "pdf.box.loading.outline_help": "Se ha un sommario, le sue voci compaiono qui e portano alla pagina.",
  "pdf.box.failed": "Il documento non si è aperto.",
  "pdf.box.failed.outline_help": "Riprova dal foglio: qui compare il suo sommario.",
  "pdf.box.outline.empty": "Questo PDF non ha un sommario.",
  "pdf.box.notes.empty": "Nessuna annotazione.",
  "pdf.box.notes.empty_help": "Passa a Modifica e prendi una penna dall'astuccio: ciò che segni compare qui, pagina per pagina.",
  "pdf.box.info.pages": "Pagine",
  "pdf.box.info.format": "Formato",
  "pdf.box.info.annotations": "Annotazioni",
  "pdf.box.info.file": "File",
  "pdf.box.info.folder": "Cartella",
  "pdf.box.info.vault": "Vault",
  "pdf.ann.pen": "Penna",
  "pdf.ann.hi": "Evidenziatore",
  "pdf.ann.rect": "Rettangolo",
  "pdf.ann.ellipse": "Ellisse",
  "pdf.ann.line": "Linea",
  "pdf.ann.arrow": "Freccia",
  "pdf.ann.cover": "Copertura",
  "pdf.ann.note": "Foglietto",
  // Un segno fatto prima che il PDF avesse il suo file delle annotazioni, e che non ci è entrato.
  "pdf.ann.lost": "Gli ultimi segni su «{doc}» non sono stati salvati: {reason}",
  "pdf.ann.lost_file": "il file delle annotazioni non si può scrivere",
  "pdf.ann.lost_gone": "il file delle annotazioni è stato tolto nel frattempo",
  "pdf.ann.lost_locked": "il PDF intanto è diventato di sola lettura",
  "pdf.ann.lost_note": "il foglietto è stato tolto mentre lo scrivevi",
  "pdf.ann.lost_text": "«{text}» non è entrato in un foglietto di «{doc}» e non è rimasto aperto ({reason}), copialo da qui se ti serve",
  "pdf.ann.lost_vault": "intanto è stato aperto un altro vault",
} as const;
