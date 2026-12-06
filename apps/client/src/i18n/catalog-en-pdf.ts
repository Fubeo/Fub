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
} as const;
