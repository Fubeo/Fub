// La sezione «Uscita» dello spazio «Esporta in PDF» (E28; il prototipo, riga
// 4634: `pxRow("Pagine")`, `pxSeg("img")`, `pxTog("tagged")`, `pxTog("pdfa")`).
//
// Le pagine da esportare si scrivono come nella stampa («1-3, 5»): mentre si
// scrive le pagine fuori dall'intervallo si spengono (`pages.ts`, il
// prototipo `pxMarkRange`), e «Esporta» manda solo quelle dentro. Immagini,
// PDF accessibile e PDF/A stanno nel profilo e li usa chi scrive il PDF
// (`headless-run.ts`).
//
// Ogni controllo ha un `id` stabile: il pannello si ridisegna dopo un gesto e
// il fuoco torna sul controllo che l'aveva.

import { t, type Key } from "../../i18n/strings";
import type { ExportProfile, ProfileOutput } from "../profile";
import { row, segments, toggle } from "./fonts";
import type { SectionContext } from "./index";

/// Le immagini nel PDF: i valori del file e il loro nome.
const IMAGES: readonly (readonly ["piene" | "alleggerite", Key])[] = [
  ["piene", "pdf_export.output.images.full"],
  ["alleggerite", "pdf_export.output.images.light"],
];

export function outputBody(context: SectionContext): HTMLElement {
  const body = document.createElement("div");
  body.className = "export-content-section";
  const set = (next: Partial<ProfileOutput>, live = false) => {
    const now: ExportProfile = context.profile;
    context.change({ ...now, uscita: { ...now.uscita, ...next } }, live ? { live: true } : undefined);
  };
  const output = context.profile.uscita;

  // Mentre si scrive cambiano solo le pagine; a campo lasciato il pannello si
  // ridisegna, e la testa dice l'intervallo.
  const range = document.createElement("input");
  range.type = "text";
  range.className = "export-input";
  range.id = "export-output-range";
  range.value = output.pagine;
  range.placeholder = t("pdf_export.output.pages_placeholder");
  range.setAttribute("aria-label", t("pdf_export.output.pages_label"));
  range.addEventListener("input", () => set({ pagine: range.value }, true));
  range.addEventListener("change", () => set({ pagine: range.value }));

  const images = output.immagini === "alleggerite" ? "alleggerite" : "piene";
  const note = document.createElement("p");
  note.className = "export-note";
  note.textContent = t("pdf_export.output.note");
  body.append(
    row(t("pdf_export.output.pages"), range),
    row(t("pdf_export.output.images"), segments("export-output-images", t("pdf_export.output.images"), IMAGES, images, (immagini) => set({ immagini }))),
    toggle("export-output-accessible", "pdf_export.output.accessible", "pdf_export.output.accessible_hint", output.accessibile, () => set({ accessibile: !context.profile.uscita.accessibile })),
    toggle("export-output-pdfa", "pdf_export.output.pdfa", "pdf_export.output.pdfa_hint", output.pdfa, () => set({ pdfa: !context.profile.uscita.pdfa })),
    note,
  );
  return body;
}
