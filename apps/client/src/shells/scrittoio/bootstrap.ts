// La composizione della shell Scrittoio.
//
// Sotto c'è la shell comune (`desktop-shell.ts`): sessioni, riquadri, comandi,
// pannelli. Qui sopra sta ciò che è di Scrittoio: la struttura della finestra,
// la serie del tema e le superfici della cornice. La shell comune non sa quale
// cornice ha attorno; trova per id i manici che `index.html` le lascia.
import "../../theme/scrittoio/structure.css";
import "./declare";
import { consegna } from "../../avvio/consegna";
import { startup as shellStartup } from "../../desktop-shell";
import { warmFonts } from "../../theme/font-warmup";
import { themeChoices, whenThemeSettled } from "../../theme/theme";
import { dropClipboardEchoes } from "../../ui/clipboard-echo";
import { openLifetime, type Teardown } from "../../ui/lifetime";
import { warmups } from "../../ui/warmup";
import { mountShellCommands } from "./commands";
import { mountConfirm } from "./confirm";
import { mountFrame } from "./frame";
import { mountFrameIcons } from "./icons";
import { mountLauncher } from "./launcher";
import { mountMotion } from "./motion";
import { mountPreferences } from "./preferences";
import { mountSheets } from "./sheets";
import { mountStageMotion } from "./stage-motion";
import { mountViewsMotion } from "./views-motion";
import { mountThemeSettingsSource } from "./theme-settings-source";

const lifetime = openLifetime();
// Subito, non con la cornice: il primo documento si apre mentre la shell comune
// si avvia, e ciò che disegna una volta sola (il «+» delle proprietà, gli occhi
// della maniglia) resterebbe senza figura.
mountFrameIcons(lifetime);
// Prima di ogni superficie: un tasto di copia vale una copia.
dropClipboardEchoes(lifetime);

export const startup: Promise<Teardown> = shellStartup.then(async (teardownShell) => {
  mountMotion(lifetime);
  mountViewsMotion(lifetime);
  mountConfirm(lifetime);
  // Prima i comandi, poi chi li preme: la cornice legge dal registro nomi e accordi.
  mountShellCommands(lifetime);
  mountFrame(lifetime);
  mountLauncher(lifetime);
  mountSheets(lifetime);
  // Dopo la cornice e i fogli: misura ciò che loro hanno appena disegnato.
  mountStageMotion(lifetime);
  // Prima la sorgente, poi la schermata che le chiede le voci.
  mountThemeSettingsSource(lifetime);
  mountPreferences(lifetime);
  // La fine vera dell'avvio: la cornice è montata, lo strato d'avvio lascia il
  // posto all'app, e solo dopo `startup` si risolve. Se la shell è caduta lo
  // strato resta, col guasto e Riprova.
  await consegna({ tema: { definitivo: whenThemeSettled, scelte: themeChoices }, vita: lifetime });
  // Le prime volte care si scaldano a riposo, dopo la consegna (`ui/warmup.ts`):
  // ciò che si è registrato montando la shell (il grafo), poi i caratteri che
  // i menu e il lanciatore userebbero per primi.
  lifetime.add(warmups.register((next) => warmFonts(next)));
  warmups.start(lifetime);
  return () => {
    lifetime.close();
    teardownShell();
  };
});
