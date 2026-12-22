// La composizione dello Scrittoio su un telefono.
//
// Fa ciò che `../bootstrap.ts` fa sul desktop, senza le sue dichiarazioni: la
// shell e la serie le ha già dichiarate l'ingresso (`entrypoints/
// mobile.ts`), che per questo importa il modulo in modo dinamico.
// Sopra la cornice comune monta ciò che è del telefono.
import { consegna } from "../../../avvio/consegna";
import { startup as shellStartup } from "../../../desktop-shell";
import { themeChoices, whenThemeSettled } from "../../../theme/theme";
import { openLifetime, type Teardown } from "../../../ui/lifetime";
import { mountShellCommands } from "../commands";
import { mountConfirm } from "../confirm";
import { mountFrame } from "../frame";
import { mountFrameIcons } from "../icons";
import { mountLauncher } from "../launcher";
import { mountMotion } from "../motion";
import { mountSheets } from "../sheets";
import { mountMobileFrame } from "./frame";

export async function composeScrittoioMobile(): Promise<Teardown> {
  const lifetime = openLifetime();
  // Prima che la shell comune apra il primo documento, come in `bootstrap.ts`.
  mountFrameIcons(lifetime);
  const teardownShell = await shellStartup;
  mountMotion(lifetime);
  mountConfirm(lifetime);
  // Prima i comandi, poi chi li preme: la cornice legge dal registro nomi e accordi.
  mountShellCommands(lifetime);
  mountFrame(lifetime);
  mountLauncher(lifetime);
  mountSheets(lifetime);
  mountMobileFrame(lifetime);
  // Come in `bootstrap.ts`: lo strato d'avvio lascia il posto alla cornice.
  await consegna({ tema: { definitivo: whenThemeSettled, scelte: themeChoices }, vita: lifetime });
  return () => {
    lifetime.close();
    teardownShell();
  };
}
