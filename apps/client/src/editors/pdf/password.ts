// Stato del PDF protetto da password (T5; il campo password arriva con PdfCraft in T42).
// Scelta D9: scatola `.pdv-fail` col solo pulsante «Apri con un'altra app» quando disponibile.
import { t } from "../../i18n/strings";
import type { PdfViewState } from "./state";

export function showLocked(state: PdfViewState, box: HTMLElement): void {
  box.replaceChildren();
  const card = document.createElement("div");
  card.className = "pdv-fail";

  const title = document.createElement("b");
  title.textContent = t("pdf.password.prompt");
  card.append(title);

  if (state.openExternal) {
    const ext = document.createElement("button");
    ext.type = "button";
    ext.className = "pbtn";
    ext.dataset.pdv = "external";
    ext.textContent = t("media.open_external");
    card.append(ext);
  }

  box.append(card);
}
