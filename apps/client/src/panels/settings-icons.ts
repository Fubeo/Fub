// Le figure della colonna delle impostazioni, portate dal simulatore
// (`icons.js`: `SET_PAGES[*].ico`, `filter` della riga «Solo modificate» e
// `restore` di «Ripristina gruppo»). Hanno un prefisso loro perché alcuni nomi
// della serie (`book`, `folder`, `keyboard`) disegnano già figure diverse. Si registrano al
// montaggio del pannello e si tolgono allo smontaggio dell'ultimo.
import { registerIcon } from "../ui/icons";
import type { Teardown } from "../ui/lifetime";

/// Pagina (o riga) → figura del simulatore, che dà anche il nome registrato.
export const SETTINGS_ICONS: Readonly<Record<string, readonly string[]>> = {
  "impostazioni-temi": [
    "M12 4.25l7.75 4.1L12 12.45 4.25 8.35z",
    "M4.25 12.2L12 16.3l7.75-4.1",
    "M4.25 16L12 20.1l7.75-4.1",
  ],
  "impostazioni-colore": [
    "M12 4.25s5.5 5.4 5.5 9.5a5.5 5.5 0 0 1-11 0c0-4.1 5.5-9.5 5.5-9.5z",
  ],
  "impostazioni-testo": [
    "M5.75 18.5V7a2.5 2.5 0 0 1 2.5-2.5H17a1.25 1.25 0 0 1 1.25 1.25v10.5H8a2.25 2.25 0 0 0 0 4.5h10.25v-4.5",
  ],
  "impostazioni-spazio": [
    "M13.75 4.75h5.5v5.5M10.25 19.25h-5.5v-5.5",
    "M19.25 4.75l-5.75 5.75M4.75 19.25l5.75-5.75",
  ],
  "impostazioni-editor": [
    "M5 19l.85-3.85L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.85 18.15z",
  ],
  "impostazioni-scrivi": [
    "M13.25 3.75L5.5 13.25h5.75l-1 7 7.75-9.5h-5.75z",
  ],
  "impostazioni-scorciatoie": [
    "M6.5 6.5h11a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15V9a2.5 2.5 0 0 1 2.5-2.5z",
    "M8 10.5h.01M12 10.5h.01M16 10.5h.01M9 14h6",
  ],
  "impostazioni-file": [
    "M4.25 7a2.5 2.5 0 0 1 2.5-2.5h2.6a2.5 2.5 0 0 1 1.9.87l.95 1.1a2.5 2.5 0 0 0 1.9.88h3.15a2.5 2.5 0 0 1 2.5 2.5v7.4a2.5 2.5 0 0 1-2.5 2.5H6.75a2.5 2.5 0 0 1-2.5-2.5z",
  ],
  "impostazioni-copie": [
    "M7.5 18.75a4 4 0 0 1-.75-7.93 5.75 5.75 0 0 1 11.2 1.18 3.4 3.4 0 0 1-.7 6.75z",
  ],
  "impostazioni-componenti": [
    "M12.5 4.5h-5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-5",
    "M4.5 9.5h8",
    "M17.75 2.75v6M14.75 5.75h6",
  ],
  "impostazioni-generali": [
    "M12 5.25a3.25 3.25 0 1 0 0 6.5a3.25 3.25 0 0 0 0-6.5z",
    "M5.5 19.25a6.5 6.5 0 0 1 13 0",
  ],
  "impostazioni-vault": [
    "M4.25 7a2.5 2.5 0 0 1 2.5-2.5h2.6a2.5 2.5 0 0 1 1.9.87l.95 1.1a2.5 2.5 0 0 0 1.9.88h3.15a2.5 2.5 0 0 1 2.5 2.5v7.4a2.5 2.5 0 0 1-2.5 2.5H6.75a2.5 2.5 0 0 1-2.5-2.5z",
    "M9.5 13.1a0.5 0.5 0 1 0 0 1a0.5 0.5 0 0 0 0-1zM14.5 13.1a0.5 0.5 0 1 0 0 1a0.5 0.5 0 0 0 0-1z",
  ],
  "impostazioni-finestra": [
    "M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z",
    "M4.5 9h15",
  ],
  "impostazioni-avanzate": [
    "M6 17.5a7.5 7.5 0 1 1 12 0",
    "M12 13l3.25-3.75",
    "M12 12.5a0.5 0.5 0 1 0 0 1a0.5 0.5 0 0 0 0-1z",
  ],
  "impostazioni-info": [
    "M19.25 8.6A8 8 0 1 1 15.4 4.75",
    "M9.75 9.6a2.35 2.35 0 1 1 3.55 2c-.8.5-1.3 1-1.3 2",
    "M12 16.75h.01",
  ],
  "impostazioni-modificate": [
    "M5 7.5h14M8 12h8M10.75 16.5h2.5",
  ],
  "impostazioni-ripristina": [
    "M4.75 12A7.25 7.25 0 1 0 12 4.75a7.85 7.85 0 0 0-5.43 2.2L4.75 8.75",
    "M4.75 4.75v4h4",
  ],
};

let mounted = 0;
let teardowns: Teardown[] = [];

/// Registra le figure (la prima volta) e torna chi le toglie.
export function useSettingsIcons(): Teardown {
  if (mounted === 0) {
    teardowns = Object.entries(SETTINGS_ICONS).map(([name, paths]) => registerIcon(name, paths));
  }
  mounted += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    mounted -= 1;
    if (mounted > 0) return;
    for (const stop of teardowns.splice(0)) stop();
  };
}
