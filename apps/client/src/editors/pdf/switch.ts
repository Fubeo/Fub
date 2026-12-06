// Interruttore di sviluppo per la vista nuova del PDF (T5; l'astuccio è sempre attivo da T25).
// In produzione `import.meta.env.DEV` è `false` e Vite elimina il ramo.
function devFlag(name: string): boolean {
  if (!import.meta.env.DEV) return false;
  if (typeof location === "undefined") return false;
  return new URLSearchParams(location.search).get(name) === "1";
}

export const PDF_FRAME: boolean = devFlag("pdf-cornice");
