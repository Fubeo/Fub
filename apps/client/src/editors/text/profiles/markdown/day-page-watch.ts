// La pagina del giorno segue ciò che decide se una nota è una giornaliera: la
// cartella, il formato e i nomi dei mesi possono arrivare dopo l'editor, e la
// nota cambiare nome.
import type { EditorView } from "@codemirror/view";
import { onLanguage } from "../../../../i18n/strings";
import { onEvent } from "../../../../state/kernel";
import { on } from "../../../../state/store";
import type { Lifetime } from "../../../../ui/lifetime";
import { type DayPageSource, refreshDayPage } from "./day-page";

/// La giornaliera che `docId` è adesso, col giorno che `dateOf` legge dal nome.
export function dayPageSource(docId: () => string, dateOf: (doc: string) => string | null): DayPageSource {
  return {
    current: () => {
      const doc = docId();
      const date = dateOf(doc);
      return date === null ? null : { doc, date };
    },
  };
}

/// Rilegge la pagina finché `life` è aperta; `run` esegue sull'editor vivo.
export function followDayPage(run: (command: (view: EditorView) => boolean) => unknown, docId: () => string, life: Lifetime): void {
  const check = (): void => {
    run((view) => {
      refreshDayPage(view);
      return true;
    });
  };
  life.add(on("dates", check));
  life.add(onLanguage(check));
  life.add(onEvent("document_renamed", (event) => {
    if (event.to === docId()) check();
  }));
}
