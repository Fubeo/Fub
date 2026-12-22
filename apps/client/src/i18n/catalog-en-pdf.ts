// English part "pdf": PDF view, zoom, paper mode, find, thumbnails, password and signed PDFs (T3).
// Data only, no imports.

export const EN_PDF = {
  // Sheet modes
  "pdf.mode.view": "View",
  "pdf.mode.view.desc": "Read, search and select text",
  "pdf.mode.edit": "Edit",
  "pdf.mode.edit.desc": "Opens the pen case: pens, shapes and notes",

  // Bar, zoom, thumbnails and paper
  "pdf.bar.label": "PDF controls",
  "pdf.thumbs.toggle": "Thumbnails",
  "pdf.thumbs.label": "Page thumbnails",
  "pdf.zoom.label": "Zoom",
  "pdf.zoom.in": "Zoom in",
  "pdf.zoom.out": "Zoom out",
  "pdf.zoom.fit_width": "Fit width",
  "pdf.zoom.fit_page": "Fit page",
  "pdf.zoom.auto": "Automatic",
  "pdf.paper.label": "Page paper",
  "pdf.paper.system": "Follow theme",
  "pdf.paper.light": "Light paper",
  "pdf.paper.dark": "Dark paper",
  "pdf.paper.schedule": "Dark at night",

  // Find
  "pdf.find.placeholder": "Find in document",
  "pdf.find.label": "Find in document",
  "pdf.find.prev": "Previous match",
  "pdf.find.next": "Next match",
  "pdf.find.none": "No matches",
  "pdf.find.count": "{current} of {total}",
  "pdf.find.case": "Match case",
  "pdf.find.whole": "Whole words",

  // States, errors and password
  "pdf.state.loading": "Opening PDF…",
  "pdf.state.failed": "This PDF could not be opened.",
  "pdf.state.damaged": "The file is damaged or incomplete.",
  "pdf.state.failed_hint": "Try again, or open it with another program.",
  "pdf.state.retry": "Try again",
  "pdf.password.prompt": "This PDF is password protected.",
  "pdf.password.placeholder": "Password",
  "pdf.password.open": "Open",
  "pdf.password.wrong": "Wrong password. Try again.",

  // Status bar and signatures
  "pdf.status.page_only": "page {n} of {total}",
  "pdf.status.page_ann.one": "page {n} of {total} · {count} annotation",
  "pdf.status.page_ann.other": "page {n} of {total} · {count} annotations",
  "pdf.signed": "Signed",
  "pdf.signed.locked": "Signed · cannot be annotated",
  "pdf.signed.certified_notice": "This PDF is certified: it cannot be annotated without invalidating the signature.",

  // Context menu
  "pdf.menu.show_annotations": "Show annotations",
  "pdf.menu.open_in_canvas": "Open in canvas",

  // Margin boxes (T15)
  "pdf.box.outline": "Contents",
  "pdf.box.notes": "Annotations",
  "pdf.box.info": "Document properties",
  "pdf.box.loading": "Opening document…",
  "pdf.box.loading.help": "Once ready, this panel will follow it.",
  "pdf.box.loading.outline_help": "If it has a table of contents, its entries appear here and jump to the page.",
  "pdf.box.failed": "The document could not be opened.",
  "pdf.box.failed.outline_help": "Retry from the sheet: its table of contents appears here.",
  "pdf.box.outline.empty": "This PDF has no table of contents.",
  "pdf.box.notes.empty": "No annotations.",
  "pdf.box.notes.empty_help": "Switch to Edit and pick a pen from the case: everything you mark appears here, page by page.",
  "pdf.box.info.pages": "Pages",
  "pdf.box.info.format": "Format",
  "pdf.box.info.annotations": "Annotations",
  "pdf.box.info.file": "File",
  "pdf.box.info.folder": "Folder",
  "pdf.box.info.vault": "Vault",
  "pdf.ann.pen": "Pen",
  "pdf.ann.hi": "Highlighter",
  "pdf.ann.rect": "Rectangle",
  "pdf.ann.ellipse": "Ellipse",
  "pdf.ann.line": "Line",
  "pdf.ann.arrow": "Arrow",
  "pdf.ann.cover": "Cover",
  "pdf.ann.note": "Note",
  "pdf.ann.lost": "The last marks on “{doc}” were not saved: {reason}",
  "pdf.ann.lost_file": "the annotations file cannot be written",
  "pdf.ann.lost_gone": "the annotations file was removed in the meantime",
  "pdf.ann.lost_locked": "the PDF has become read-only in the meantime",
  "pdf.ann.lost_note": "the note was removed while you were writing it",
  "pdf.ann.lost_text": "“{text}” did not enter a note on “{doc}” and is no longer open ({reason}), copy it from here if you need it",
  "pdf.ann.lost_vault": "another vault was opened in the meantime",
} as const;
