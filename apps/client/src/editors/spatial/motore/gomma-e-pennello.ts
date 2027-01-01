// La Gomma dei punti e il Pennello tondo nell'editor: un tratto, un comando al
// rilascio (`gomma-punti.ts`, `pennello-tondo.ts`), e il suo esito sul foglio.

import type { DrawingOutcome } from "../../../host/contract";
import { t, type DrawKey } from "../strings";
import type { EditorContext } from "../tools/editor/context";
import { ATTESA_APERTURA_MS, type MotoreDelDisegno } from "./apertura";
import { opsDellEsito } from "./gesti-conversioni";
import { CodaGommaPunti, STRUMENTO_GOMMA_PUNTI } from "./gomma-punti";
import { livelloPerMotore } from "./livello-gesto";
import { scriviOps } from "./livello-provvisorio";
import { CodaPennello, STRUMENTO_PENNELLO } from "./pennello-tondo";
import { motivoDelRifiuto } from "./rifiuto";

/// Mette `ctx.gommaPuntiEnd` e `ctx.pennelloEnd`. `pronto` dice se la famiglia di
/// uno strumento è arrivata.
export function installGommaEPennello(ctx: EditorContext, porta: MotoreDelDisegno | undefined, pronto: (id: string) => Promise<boolean>): void {
  // La Gomma dei punti (K6 T12, giro 2): a rilascio il tratto va al motore in
  // un solo comando, uno alla volta (`gomma-punti.ts`). Dopo la chiusura
  // dell'editor non parte più niente e non si dice più niente.
  const applicaEsito = (esito: DrawingOutcome, vuoto: DrawKey): void => {
    // Le parti che il motore non sa tenere si elencano come quelle di un gesto.
    if (esito.losses.length > 0) porta?.trovate(esito.losses);
    if (esito.refused !== null) {
      ctx.select(esito.selection, true);
      if (esito.refused === "empty") ctx.announce(t(vuoto));
      else ctx.announce(t("draw.rejected", { reason: t(motivoDelRifiuto(esito.refused) ?? "draw.reason.invalid") }));
      return;
    }
    const read = opsDellEsito(esito.ops);
    if ("reason" in read) {
      console.error(`motore del disegno: un'operazione dell'esito non vale (${read.reason}): ${read.detail}`);
      ctx.announce(t("draw.rejected", { reason: t("draw.reason.invalid") }));
      return;
    }
    if (read.ops.length > 0 && !scriviOps(ctx, "draw.engine.tool", read.ops)) return;
    ctx.select(esito.selection, true);
    if (read.ops.length > 0) ctx.announce(`${t("draw.engine.done")} ${ctx.objects()}`);
  };
  const gomma = new CodaGommaPunti({
    inViaggio: porta?.inViaggio,
    sessione: async () => {
      if (porta === undefined || ctx.disposed) return null;
      // Come il gesto del motore: la famiglia dello strumento dev'essere pronta.
      const pronta = await pronto(STRUMENTO_GOMMA_PUNTI);
      return pronta ? porta.pronta(ATTESA_APERTURA_MS) : null;
    },
    selezione: () => ctx.selection,
    esito: (esito) => {
      if (!ctx.disposed) applicaEsito(esito, "draw.gomma_punti.vuota");
    },
    dici: (frase) => {
      if (!ctx.disposed) ctx.announce(t(frase));
    },
    rifiutati: (rifiutati) => {
      if (!ctx.disposed) ctx.announce(rifiutati.message);
    },
  });
  ctx.gommaPuntiEnd = (punti) => gomma.lancia(punti);
  // Il Pennello tondo (K6 T12, giro 2): un colpo, un comando, col colore di adesso (`pennello-tondo.ts`).
  const pennello = new CodaPennello({
    inViaggio: porta?.inViaggio,
    sessione: async () => {
      if (porta === undefined || ctx.disposed) return null;
      const pronta = await pronto(STRUMENTO_PENNELLO);
      return pronta ? porta.pronta(ATTESA_APERTURA_MS) : null;
    },
    esito: (esito) => {
      if (!ctx.disposed) applicaEsito(esito, "draw.pennello.vuoto");
    },
    dici: (frase) => {
      if (!ctx.disposed) ctx.announce(t(frase));
    },
    rifiutati: (rifiutati) => {
      if (!ctx.disposed) ctx.announce(rifiutati.message);
    },
  });
  ctx.pennelloEnd = (punti, colore) => pennello.lancia(punti, colore, livelloPerMotore(ctx));
}
