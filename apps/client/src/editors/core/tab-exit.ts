// Come si esce da tastiera dal testo di una nota o di un documento.
//
// Nel testo Tab rientra (un elenco, una cella, un blocco di codice): è il suo
// lavoro, e chi scrive se lo aspetta. Chi naviga solo con la tastiera, però,
// deve poter uscire (UX-205). Le due strade, uguali nell'editor di testo e in
// quello dei documenti Word:
//
// - **Esc, poi Tab** (o Maiusc+Tab) entro due secondi porta il fuoco al
//   controllo dopo (o prima), come nei componenti accessibili di CodeMirror;
//   Esc lo dice al lettore di schermo.
// - L'impostazione `editor.tab-focus` (di serie spenta): Tab e Maiusc+Tab
//   spostano sempre il fuoco, e nel testo non rientrano più.
//
// F6 resta la terza strada, di tutta la finestra (`ui/a11y.ts`, `focusZone`).
import { settings } from "../../host/query";
import { onEvent } from "../../state/kernel";

/// L'impostazione del kernel: Tab sposta il fuoco invece di rientrare.
export const EDITOR_TAB_FOCUS_KEY = "editor.tab-focus";

/// Per quanto, dopo Esc, Tab esce dal testo: quanto in CodeMirror.
export const TAB_EXIT_MS = 2000;

/// Segue `editor.tab-focus` per una superficie che non legge già le
/// impostazioni dell'editor: `apply` riceve il valore letto e ogni cambio.
/// Una lettura vecchia non scrive sopra una nuova. Torna il disposer.
export function watchTabFocus(apply: (on: boolean) => void): () => void {
  let generation = 0;
  let stopped = false;
  const read = async (): Promise<void> => {
    const mine = ++generation;
    try {
      const entries = await settings();
      if (stopped || mine !== generation) return;
      apply(entries.find((entry) => entry.spec.key === EDITOR_TAB_FOCUS_KEY)?.value === true);
    } catch {
      // Senza impostazioni (nessun vault aperto) resta il comportamento di serie.
    }
  };
  const stop = onEvent("setting_changed", ({ key }) => {
    if (key === EDITOR_TAB_FOCUS_KEY) void read();
  });
  void read();
  return () => {
    stopped = true;
    stop();
  };
}
