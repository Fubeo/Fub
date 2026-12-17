// Lo strumento scelto segue la parte che la colonna del Completo mostra.
//
// Col motore attivo la colonna ha solo i suoi strumenti; senza, solo quelli di
// Fub (`Completo.colonna`). Quando la colonna passa da una parte all'altra (il
// motore arriva dopo l'apertura, si spegne, o si entra nel Completo dal
// Semplice) lo strumento scelto resterebbe dell'altra parte: nessuna casella
// accesa, e per esempio la scelta fatta con la Selezione di Fub si
// disegnerebbe coi riquadri di Fub invece che con le maniglie del motore.
// Allora lo strumento passa a quello della stessa casella nella parte nuova
// (`Completo.gemello`), o alla Selezione di quella parte.
//
// Si guarda solo il passaggio, non ogni avviso: col motore attivo uno
// strumento di Fub scelto apposta (la Mano e lo Zoom dal menu, il radiale)
// resta. Un gesto in corso finisce prima: cambiare strumento lo annullerebbe.

import { openLifetime, type Teardown } from "../../../../../ui/lifetime";
import type { ToolId, ToolSpec } from "../../registry";
import type { EditorContext } from "../context";
import { PREFISSO_MOTORE } from "./rail";

/// Ciò che il Completo aperto dice della sua colonna.
export interface ColonnaDelCompleto {
  /// La colonna ha gli strumenti del motore (`true`) o quelli di Fub.
  conMotore(): boolean;
  /// Lo strumento della colonna di adesso nella casella di `scelto`, o `null`.
  gemello(scelto: string, offerti: readonly ToolSpec[]): string | null;
}

type Contesto = Pick<EditorContext, "root" | "tools" | "tool" | "motoreTool" | "current" | "pressed" | "disposed" | "sceltaMotore" | "pickTool">;

export interface StrumentoDellaColonna {
  /// Rilegge la parte che la colonna mostra: dopo un avviso della colonna, un
  /// cambio di spazio o di componenti.
  riallinea(): void;
  /// Smette: toglie l'attesa della fine del gesto, se c'è.
  smetti: Teardown;
}

/// `colonna` dà la colonna del Completo quando lo spazio la mostra; `null` nel
/// Semplice, o col Completo spento.
export function seguiLaColonna(ctx: Contesto, colonna: () => ColonnaDelCompleto | null): StrumentoDellaColonna {
  /// La parte che la colonna mostrava all'ultima lettura: `null` fuori dal Completo.
  let prima: boolean | null = null;
  /// Un passaggio visto e non ancora applicato (un gesto era in corso).
  let daFare = false;
  let attesa: Teardown | null = null;

  const applica = (): void => {
    if (ctx.disposed || !daFare) return;
    const porta = colonna();
    if (porta === null) {
      daFare = false;
      return;
    }
    if (ctx.current !== null || ctx.pressed !== null) {
      aspettaIlGesto();
      return;
    }
    daFare = false;
    const conMotore = porta.conMotore();
    // Lo strumento è già della parte che la colonna mostra: scelto nel frattempo.
    if ((ctx.motoreTool !== null) === conMotore) return;
    const scelto = ctx.motoreTool !== null ? `${PREFISSO_MOTORE}${ctx.motoreTool}` : ctx.tool;
    const gemello = porta.gemello(scelto, ctx.tools);
    const delMotore = gemello?.startsWith(PREFISSO_MOTORE) === true;
    if (conMotore) {
      ctx.sceltaMotore(gemello !== null && delMotore ? gemello.slice(PREFISSO_MOTORE.length) : "selection");
    } else {
      ctx.sceltaMotore(null);
      ctx.pickTool(gemello !== null && !delMotore ? (gemello as ToolId) : "select");
    }
  };

  /// Il gesto in corso finisce col rilascio del puntatore o del tasto: dopo
  /// che l'editor l'ha chiuso (il turno dopo), si riprova.
  const aspettaIlGesto = (): void => {
    if (attesa !== null) return;
    const finestra = ctx.root.ownerDocument.defaultView;
    if (finestra === null) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finito = (): void => {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        smettiDiAspettare();
        applica();
      }, 0);
    };
    // Gli ascoltatori vivono quanto l'attesa: la chiude il gesto finito, o lo smontaggio (`smetti`).
    const vita = openLifetime();
    for (const evento of ["pointerup", "pointercancel", "keyup"] as const) vita.listen(finestra, evento, finito);
    attesa = () => {
      vita.close();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
  };
  const smettiDiAspettare = (): void => {
    attesa?.();
    attesa = null;
  };

  return {
    riallinea: () => {
      if (ctx.disposed) return;
      const porta = colonna();
      const ora = porta === null ? null : porta.conMotore();
      if (ora === prima) return;
      prima = ora;
      if (ora === null) {
        daFare = false;
        smettiDiAspettare();
        return;
      }
      daFare = true;
      applica();
    },
    smetti: smettiDiAspettare,
  };
}
