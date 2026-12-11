// I profili `vector` e `pdf`, le loro modalità e i loro export, senza il codice
// del disegno: la famiglia `canvas` li dichiara all'avvio, e la superficie si
// carica solo quando si apre un disegno o delle annotazioni (`lazy.ts`).

import { t } from "../../i18n/strings";
import type { SurfaceExport, SurfaceMode } from "../core/registry";
import { PDF_PROFILE, VECTOR_PROFILE } from "../core/component-surfaces";

// I nomi dei profili stanno nel modulo leggero dei descrittori, che la shell
// legge all'avvio senza caricare i disegni.
export { PDF_PROFILE, VECTOR_PROFILE };

/// Visualizzazione, il documento intero come immagine, e Modifica, dove si
/// scrive sulla resa: nell'ordine e con i nomi del simulatore (`sheet.js`
/// 195-224), che il menu Modalità tiene così come sono dichiarate. Gli id
/// restano `read` e `draw`: la shell ricorda la modalità per famiglia, e la
/// predefinita è `read`, Visualizzazione, come nel simulatore (`svg-view.js`
/// 530, `pdf-view.js` 69); un disegno appena creato si apre in Modifica
/// (`showWritingMode`).
export const VECTOR_MODES: readonly SurfaceMode[] = [
  { id: "read", label: () => t("draw.mode.view"), presentation: "rendered", contextMode: "reading", looks: ["file"], icon: "owl", description: () => t("draw.mode.view.desc") },
  { id: "draw", label: () => t("draw.mode.edit"), presentation: "surface", contextMode: "live_preview", looks: ["file"], icon: "pencil", description: () => t("draw.mode.edit.desc") },
];

/// La terza modalità del riquadro di un disegno: il testo del file, dentro la
/// superficie stessa (`sheet.js` 201 del simulatore). Ha un id suo, non
/// `source`: la famiglia `canvas` ha anche la lavagna, la cui `source` è
/// un'altra cosa, e la shell ricorda la modalità per famiglia. La scheda
/// compatta non la offre (`lazy.ts`).
export const VECTOR_SOURCE_MODE: SurfaceMode = {
  id: "svg-source",
  label: () => t("mode.source"),
  presentation: "surface",
  contextMode: "source",
  looks: ["tema"],
  icon: "code",
  description: () => t("draw.mode.source.desc"),
};

/// Le modalità del riquadro, nell'ordine del simulatore: Visualizzazione,
/// Modifica, Sorgente.
export const VECTOR_PANE_MODES: readonly SurfaceMode[] = [...VECTOR_MODES, VECTOR_SOURCE_MODE];

/// Modalità della superficie Excalidraw (`.excalidraw.md`, Piano 9 T18), come
/// nel simulatore: Visualizzazione, Modifica, Sorgente. La predefinita è
/// `read` (`exv-surface.ts`), come `obs-exv.js` 1115.
export const EXV_MODES: readonly SurfaceMode[] = [
  { id: "read", label: () => t("draw.mode.view"), presentation: "rendered", contextMode: "reading", looks: ["file"], icon: "owl", description: () => t("exv.mode.view.desc") },
  { id: "draw", label: () => t("draw.mode.edit"), presentation: "surface", contextMode: "live_preview", looks: ["file"], icon: "pencil", description: () => t("exv.mode.edit.desc") },
  { id: "source", label: () => t("mode.source"), presentation: "surface", contextMode: "source", looks: ["tema"], icon: "code", description: () => t("exv.mode.source.desc") },
];

/// I due export di un disegno (`draw.png` e `draw.pdf` del bundle `fub.draw`).
/// Valgono per ogni documento del formato, anche per uno che si guarda
/// soltanto.
export const VECTOR_EXPORTS: readonly SurfaceExport[] = [
  { target: "draw.png", label: () => t("draw.export.png"), detail: () => t("draw.export.png.desc") },
  { target: "draw.pdf", label: () => t("draw.export.pdf"), detail: () => t("draw.export.pdf.desc") },
];


/// Visualizzazione, dove le pagine si sfogliano e accanto c'è l'elenco delle
/// annotazioni, e Modifica, dove si scrive sulle pagine del PDF: i nomi e le
/// figure del PDF (`pdf.mode.*`), come nel simulatore. Gli id sono quelli del
/// disegno: la shell ricorda la modalità per famiglia.
export const PDF_MODES: readonly SurfaceMode[] = [
  { id: "read", label: () => t("pdf.mode.view"), presentation: "rendered", contextMode: "reading", looks: ["file"], icon: "owl", description: () => t("pdf.mode.view.desc") },
  { id: "draw", label: () => t("pdf.mode.edit"), presentation: "surface", contextMode: "live_preview", looks: ["file"], icon: "pencil", description: () => t("pdf.mode.edit.desc") },
];

/// I due export delle annotazioni (`draw.annotated-pdf` e `draw.redacted-pdf`
/// del bundle `fub.draw`), con parole che non si confondono: il PDF annotato
/// tiene sotto le coperture ciò che coprono, il PDF redatto no. La parola fra
/// parentesi nel nome del file è nella lingua di chi esporta.
export const PDF_EXPORTS: readonly SurfaceExport[] = [
  {
    target: "draw.annotated-pdf",
    label: () => t("pdf.export.annotated"),
    detail: () => t("pdf.export.annotated.desc"),
    options: () => ({ suffix: t("pdf.export.annotated.suffix") }),
  },
  {
    target: "draw.redacted-pdf",
    label: () => t("pdf.export.redacted"),
    detail: () => t("pdf.export.redacted.desc"),
    options: () => ({ suffix: t("pdf.export.redacted.suffix") }),
  },
];
