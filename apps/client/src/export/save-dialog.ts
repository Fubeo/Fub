// Il dialogo «Salva il PDF» dello spazio di esportazione: il nome del file e
// la cartella del vault in cui va. È un dialogo della shell e non quello del
// sistema: il PDF lo scrive il core dentro il vault, e una cartella fuori dal
// vault non si potrebbe scegliere; così il nome si controlla mentre lo si
// scrive, e un nome che il core rifiuta torna qui, detto sotto il campo.

import { t } from "../i18n/strings";
import { actions, openFrame } from "../ui/dialogs";
import { pdfFileName, type PdfTarget, type SaveRequest } from "./save";

let dialogCount = 0;

/// Chiede dove salvare il PDF: `null` se si annulla.
export function askPdfTarget(request: SaveRequest): Promise<PdfTarget | null> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: PdfTarget | null): void => {
      if (settled) return;
      settled = true;
      frame.close();
      resolve(value);
    };
    const frame = openFrame(t("pdf_export.save.title"), () => settle(null));
    const id = ++dialogCount;
    const form = document.createElement("form");
    form.className = "palette-form";
    form.noValidate = true;

    const nameLabel = document.createElement("label");
    const nameText = document.createElement("span");
    nameText.className = "palette-label";
    nameText.textContent = t("pdf_export.save.name");
    const name = document.createElement("input");
    name.type = "text";
    name.name = "name";
    name.value = request.name;
    name.spellcheck = false;
    name.autocomplete = "off";
    nameLabel.append(nameText, name);

    const folderLabel = document.createElement("label");
    const folderText = document.createElement("span");
    folderText.className = "palette-label";
    folderText.textContent = t("pdf_export.save.folder");
    const folder = document.createElement("select");
    folder.name = "folder";
    const root = new Option(t("pdf_export.save.root"), "");
    folder.append(root, ...request.folders.map((path) => new Option(path, path)));
    folder.value = request.folder;
    folderLabel.append(folderText, folder);

    // Il problema si dice sotto i campi, legato al nome: è il nome che va
    // cambiato.
    const problem = document.createElement("p");
    problem.className = "palette-error";
    problem.id = `pdf-save-problem-${id}`;
    problem.setAttribute("role", "alert");
    const say = (text: string | null): void => {
      problem.hidden = text === null;
      problem.textContent = text ?? "";
      if (text === null) name.removeAttribute("aria-invalid");
      else name.setAttribute("aria-invalid", "true");
    };
    name.setAttribute("aria-describedby", problem.id);
    say(request.problem);
    name.addEventListener("input", () => {
      if (!problem.hidden) say(null);
    });

    form.append(nameLabel, folderLabel, problem);
    if (request.more > 0) {
      const more = document.createElement("p");
      more.textContent = t("pdf_export.save.more_folders", { count: request.more });
      form.append(more);
    }
    form.append(actions(t("pdf_export.save.ok"), () => settle(null)));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const checked = pdfFileName(name.value);
      if ("problem" in checked) {
        say(checked.problem);
        name.focus();
        return;
      }
      settle({ folder: folder.value, name: checked.name });
    });
    frame.box.append(form);
    name.focus();
    // Selezionato il nome senza `.pdf`: si riscrive il nome, non l'estensione.
    const dot = name.value.toLowerCase().endsWith(".pdf") ? name.value.length - 4 : name.value.length;
    name.setSelectionRange(0, dot);
  });
}
