// Gli appunti del Disegno completo (piano K6, T11, «Gli appunti»): copiare,
// tagliare e incollare passano dal motore, così un costrutto ricco resta tale
// fra due disegni; gli appunti di sistema restano SVG, PNG e testo, come nel
// Semplice (`tools/clipboard.ts`, `tools/editor/clipboard-commands.ts`).
//
// - **Copia e taglia.** `edit.copy`, poi `clipboard.flavours`, e l'SVG, il PNG
//   e il testo che il motore rende (`clipboard.exportSvg`, `exportPng`,
//   `exportText`) vanno negli appunti di sistema con `writeClipboardData`. Il
//   testo è quello del motore, o l'SVG se non ce n'è. Taglia chiede prima
//   l'anteprima di `edit.cut`: un taglio rifiutato lascia gli appunti di
//   sistema com'erano. `edit.cut`, col suo passo, parte per ultimo, quando la
//   copia è già negli appunti.
// - **Impronta.** Il Completo ricorda l'SVG che ha messo negli appunti di
//   sistema, e l'SVG che ha portato al motore. Se negli appunti di sistema c'è
//   lo stesso, il motore ha ancora quegli oggetti: si fa solo `edit.paste`.
//   Altrimenti i byte passano al motore (`clipboard.importSvg`, `importImage`,
//   `importText`), poi `edit.paste`. Ogni copia azzera l'impronta prima di
//   chiedere al motore, e la rimette solo quando il sistema ha scritto.
// - **Conflitti di nomi.** `clipboard.conflicts` dice quali campioni hanno nel
//   disegno un altro colore: si chiede una volta sola, «Unisci» o «Aggiungi».
// - **Cancella cronologia.** Una conferma del kit; poi svuota i passi di
//   annulla della superficie e quelli del motore. Il file e le sue versioni
//   restano come sono.
// - **Fuori:** la posizione (il motore mette l'incolla dove dice il suo default,
//   senza il cursore), e le immagini oltre `MAX_IMAGE_BYTES`, che si rifiutano.

import { clipboardSupports, readClipboard, writeClipboardData, type ClipboardEntry } from "../../../platform/clipboard";
import type { DrawingOutcome } from "../../../host/contract";
import { openDialog } from "../../../kit/dialog";
import { displayBinding } from "../../../ui/commands";
import type { Lifetime } from "../../../ui/lifetime";
import { foreignDrawing } from "../import/foreign";
import { MAX_IMAGE_BYTES } from "../scene/analysis";
import { MAX_EDIT_BYTES } from "../scene/read";
import { utf8Length } from "../scene/text";
import { plural, t, type DrawKey } from "../strings";
import type { MotoreDelDisegno } from "../motore/gesti";
import { motivoDellaRisposta } from "../motore/in-viaggio";
import { ACCANTO_AI_SCELTI, colLivello } from "../motore/livello-gesto";
import type { ArgomentiRifiutati } from "../motore/sessione";
import {
  cronologiaDi,
  leggiAppuntiDaVoci,
  PASTE_PROBLEMS,
  readPaste,
  SVG_TYPE,
  type AppuntiCompleto,
  type ComandoIncolla,
  type LetturaAppunti,
  type OpzioniIncolla,
} from "../tools/clipboard";

/// Quanto un comando aspetta la sessione del motore: come `esegui.ts`.
const ATTESA_MOTORE_MS = 2_000;

/// Dove va ciò che si incolla: il livello corrente, e gli oggetti scelti per chi incolla accanto.
interface DoveIncolla {
  readonly livello: string | null;
  readonly accanto: readonly string[];
}

/// Ciò che il Completo dà alla sua copia degli appunti: il motore, la vita del
/// disegno, la selezione, e come si mostra un esito (`applicaEsito` di
/// `esegui.ts`, che porta il passo della cronologia).
export interface DipendenzeAppunti {
  readonly motore: MotoreDelDisegno;
  /// Il livello corrente e la regola di Fub, come in `DipendenzeComando`.
  readonly livello?: () => string | null;
  readonly diFub?: (id: string) => boolean;
  readonly vita: Lifetime;
  /// La selezione adesso, come id del motore.
  readonly selezione: () => readonly string[];
  /// Mostra un esito del motore: la selezione, le operazioni in un passo, il messaggio.
  readonly applica: (esito: DrawingOutcome, etichetta: string) => void;
  /// Come `applica`, per ciò che è appena entrato: si sceglie e si muove con la
  /// Selezione, anche se era preso uno strumento che disegna.
  readonly applicaEntrato: (esito: DrawingOutcome, etichetta: string) => void;
  readonly annuncia: (testo: string) => void;
  /// Dice perché una copia o un incolla non si è fatto, anche a chi guarda.
  readonly rifiuta: (testo: string) => void;
}

/// Una sessione del motore, come la dà `pronta`.
type Sessione = NonNullable<Awaited<ReturnType<MotoreDelDisegno["pronta"]>>>;

/// Il limite di una dimensione in parole («20 MiB»).
function limite(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

/// Il testo di un SVG senza differenze di fine riga: gli appunti di sistema
/// possono riscriverle.
function stessoTesto(a: string, b: string): boolean {
  const normale = (testo: string): string => testo.replace(/\r\n?/g, "\n");
  return normale(a) === normale(b);
}

/// I byte di un PNG in base64, come li dà il motore.
function bytesDiBase64(base64: string, tipo: string): Blob {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: tipo });
}

/// Un'immagine in base64, come la vuole `clipboard.importImage`. A pezzi, per
/// non far crescere lo stack di `String.fromCharCode`.
async function base64Di(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

/// Il valore di un campo di una lettura del motore, se è testo.
function testoDi(letto: Record<string, unknown> | null, campo: string): string | null {
  const valore = letto?.[campo];
  return typeof valore === "string" ? valore : null;
}

/// Le stringhe di un elenco che il motore dà (`flavours`), e nient'altro.
function stringheDi(valore: unknown): string[] {
  return Array.isArray(valore) ? valore.filter((x): x is string => typeof x === "string") : [];
}

/// I nomi dei campioni in conflitto che `clipboard.conflicts` dà.
function nomiDeiCampioni(letto: Record<string, unknown> | null): string[] {
  const campioni: unknown = letto?.swatches;
  if (!Array.isArray(campioni)) return [];
  return campioni.flatMap((campione: unknown) => {
    const nome = (campione as { readonly name?: unknown } | null)?.name;
    return typeof nome === "string" ? [nome] : [];
  });
}

/// La lettura che il motore dà a un comando di sola lettura; `null` se non c'è.
function letturaDi(esito: DrawingOutcome | null): Record<string, unknown> | null {
  if (esito === null || esito.refused !== null || esito.ops !== null) return null;
  const letto = esito.reading;
  return typeof letto === "object" && letto !== null && !Array.isArray(letto) ? (letto as Record<string, unknown>) : null;
}

/// Il motore non ha fatto il comando. `empty` non è un rifiuto: il comando è
/// andato, e il disegno non è cambiato.
function rifiutata(esito: DrawingOutcome): boolean {
  return esito.refused !== null && esito.refused !== "empty";
}

/// Perché un SVG non si incolla, a parole; `null` se va bene.
function problemaSvg(testo: string): DrawKey | null {
  const letto = readPaste(testo);
  return typeof letto === "string" ? PASTE_PROBLEMS[letto] : null;
}

/// Gli appunti del Completo per il motore `dipendenze.motore`. Il Semplice li
/// chiama dove fa copia, taglia e incolla, mentre il Completo è aperto
/// (`tools/clipboard.ts`); `esegui.ts` li chiama per il menu e la tavolozza.
export function creaAppuntiCompleto(dipendenze: DipendenzeAppunti): AppuntiCompleto {
  const { motore, vita, applica, applicaEntrato, annuncia, rifiuta } = dipendenze;
  /// L'SVG che gli appunti del motore e quelli di sistema hanno in comune; `null`
  /// se non c'è niente di sicuro.
  let impronta: string | null = null;

  /// Il comando al motore, come `esegui.ts`: gli argomenti rifiutati con la
  /// frase del motore; `null` se il motore non risponde.
  async function risposta(id: string, valore: unknown, selezione: readonly string[], soloLettura = false, preview = false): Promise<DrawingOutcome | ArgomentiRifiutati | null> {
    try {
      const pronta: Promise<Sessione | null> = motore.pronta(ATTESA_MOTORE_MS);
      // Un motore che non si apre non ha fatto la modifica: chi chiude lo sa.
      if (!soloLettura) void motore.inViaggio?.segue(pronta, (sessione) => (sessione === null ? motivoDellaRisposta(null) : null));
      const sessione = await pronta;
      if (sessione === null) return null;
      const richiesta = { id, selection: [...selezione], value: valore, preview };
      const esito = await (soloLettura ? sessione.comando(richiesta, { nonScrive: true }) : sessione.comando(richiesta));
      if (esito === null || ("kind" in esito && esito.kind === "assente")) return null;
      return esito;
    } catch {
      // Un motore che lancia non ha fatto il comando: chi chiede lo dice, senza
      // lasciare una promessa rifiutata.
      return null;
    }
  }

  /// Una lettura del motore: `null` se non risponde o non ne prende gli argomenti.
  async function chiama(id: string, valore: unknown, selezione: readonly string[] = []): Promise<DrawingOutcome | null> {
    const esito = await risposta(id, valore, selezione, true);
    return esito === null || "kind" in esito ? null : esito;
  }

  /// Un comando che fa qualcosa: senza esito lo dice da sé, con la frase del
  /// motore se ne ha rifiutato gli argomenti, se no che non è riuscito; poi `null`.
  /// Con `prova` il motore dice solo se lo farebbe.
  async function fai(id: string, valore: unknown, selezione: readonly string[] = [], prova = false): Promise<DrawingOutcome | null> {
    const esito = await risposta(id, valore, selezione, prova, prova);
    if (esito !== null && !("kind" in esito)) return esito;
    if (!vita.closed) rifiuta(esito === null ? t("draw.completo.key.failed") : esito.message);
    return null;
  }

  /// Un incolla in viaggio per chi chiude Fub: si lascia mentre una finestra
  /// aspetta la persona, e si riprende dopo la sua risposta.
  function tieni(): { lascia(): void; riprendi(): void } {
    let fine = motore.inViaggio?.parte();
    return {
      lascia: () => {
        fine?.();
        fine = undefined;
      },
      riprendi: () => {
        fine ??= motore.inViaggio?.parte();
      },
    };
  }

  // --- Copia e taglia ---------------------------------------------------------

  /// Copia la selezione; Taglia la toglie dal foglio solo quando la copia è negli
  /// appunti di sistema: se no l'incolla dopo darebbe il contenuto di prima, e gli
  /// oggetti tornerebbero solo con Annulla.
  async function copia(tipo: "copy" | "cut"): Promise<void> {
    const selezione = dipendenze.selezione();
    if (selezione.length === 0) {
      rifiuta(t("draw.selected.none"));
      return;
    }
    // Finché il motore non ha copiato, gli appunti di sistema non sono più la
    // sua copia: l'impronta vecchia non vale.
    impronta = null;
    // Un taglio che il motore rifiuta (sola lettura, un oggetto bloccato) si ferma
    // prima di toccare gli appunti di sistema.
    if (tipo === "cut") {
      const prova = await fai("disegno.edit.cut", {}, selezione, true);
      if (vita.closed || prova === null) return;
      if (rifiutata(prova)) {
        applica(prova, t("draw.cut"));
        return;
      }
    }
    const esito = await fai("disegno.edit.copy", {}, selezione);
    if (vita.closed || esito === null) return;
    if (rifiutata(esito)) {
      applica(esito, t(tipo === "cut" ? "draw.cut" : "draw.copy"));
      return;
    }
    // Il motore dice che cosa sa dare agli appunti; `flavours` vuoto: niente.
    const elenco = stringheDi(letturaDi(await chiama("disegno.clipboard.flavours", {}))?.flavours);
    if (vita.closed) return;
    const svg = testoDi(letturaDi(await chiama("disegno.clipboard.exportSvg", {})), "svg");
    const png = elenco.includes("image/png") ? testoDi(letturaDi(await chiama("disegno.clipboard.exportPng", {})), "dataBase64") : null;
    const testo = testoDi(letturaDi(await chiama("disegno.clipboard.exportText", {})), "text") ?? svg;
    if (vita.closed) return;
    const contenuto: Record<string, Blob> = {};
    if (testo !== null) contenuto["text/plain"] = new Blob([testo], { type: "text/plain" });
    if (svg !== null && clipboardSupports(SVG_TYPE)) contenuto[SVG_TYPE] = new Blob([svg], { type: SVG_TYPE });
    if (png !== null && clipboardSupports("image/png")) contenuto["image/png"] = bytesDiBase64(png, "image/png");
    try {
      if (Object.keys(contenuto).length === 0) throw new Error("il motore non dà niente agli appunti");
      await writeClipboardData(contenuto);
    } catch {
      if (!vita.closed) rifiuta(t("draw.copy.failed"));
      return;
    }
    if (vita.closed) return;
    impronta = svg;
    if (tipo === "cut") {
      const tolti = await fai("disegno.edit.cut", {}, selezione);
      if (vita.closed || tolti === null) return;
      applica(tolti, t("draw.cut"));
      if (tolti.ops === null) return;
    }
    annuncia(
      tipo === "cut"
        ? plural(selezione.length, "draw.cut.one", "draw.cut.other")
        : plural(selezione.length, "draw.copied.one", "draw.copied.other"),
    );
  }

  // --- Incolla ----------------------------------------------------------------

  /// Fa il comando d'incolla `comando` con quello che il motore ha negli appunti,
  /// dopo aver chiesto i conflitti di nomi: tutte le varianti vogliono la stessa
  /// scelta. `false` se il motore non ha niente da incollare.
  async function incollaDalMotore(comando: ComandoIncolla, etichetta: string, dove: DoveIncolla, viaggio: ReturnType<typeof tieni>): Promise<boolean> {
    const nomi = nomiDeiCampioni(letturaDi(await chiama("disegno.clipboard.conflicts", {})));
    let scelta: "merge" | "add" = "merge";
    if (nomi.length > 0) {
      viaggio.lascia();
      const risposta = await chiediConflitti(nomi);
      if (risposta === null || vita.closed) return true;
      viaggio.riprendi();
      scelta = risposta;
    }
    const id = `disegno.${comando}`;
    const esito = await fai(id, colLivello(id, { swatchConflict: scelta }, dove.livello), dove.accanto);
    if (vita.closed || esito === null) return true;
    if (esito.refused === "empty") return false;
    applicaEntrato(esito, etichetta);
    return true;
  }

  /// La scelta sui campioni con lo stesso nome: `null` se si annulla.
  function chiediConflitti(nomi: readonly string[]): Promise<"merge" | "add" | null> {
    return openDialog<"merge" | "add" | null>({
      title: t("draw.swatches.conflict.title"),
      description: t("draw.swatches.conflict.body", { names: nomi.join(", ") }),
      actions: [
        { id: "cancel", label: t("draw.window.cancel"), value: null },
        { id: "add", label: t("draw.swatches.add"), value: "add" },
        { id: "merge", label: t("draw.swatches.merge"), kind: "primary", value: "merge", autofocus: true },
      ],
      dismissValue: null,
      lifetime: vita,
    }).result;
  }

  /// Porta `lettura` negli appunti del motore: `true` se ci sono, `false` se
  /// non si può (il motore non risponde, o il formato non si legge, o è troppo
  /// grande: in quei casi lo si dice qui).
  /// Un disegno di Excalidraw o di draw.io negli appunti, come SVG: il lettore
  /// dell'importazione lo fa, come nel Semplice. `null` se non si legge.
  async function disegnoEstero(testo: string): Promise<string | null> {
    try {
      const { pastedDrawing } = await import("../import/paste");
      const fatto = await pastedDrawing(testo);
      if (fatto.notes.length > 0) rifiuta(fatto.notes.join(" "));
      return fatto.svg;
    } catch {
      rifiuta(t("draw.paste.foreign.failed"));
      return null;
    }
  }

  /// Mette negli appunti del motore ciò che si incolla: `false`, detto qui, se
  /// non lo prende. Incollare lo stesso darebbe gli oggetti della copia di prima.
  async function importa(id: string, valore: unknown): Promise<boolean> {
    const esito = await fai(id, valore);
    if (esito === null) return false;
    if (!rifiutata(esito)) return true;
    if (!vita.closed) applica(esito, t("draw.paste"));
    return false;
  }

  async function porta(lettura: LetturaAppunti): Promise<boolean> {
    let svg = lettura.svg;
    if (svg === null && lettura.testo !== null && foreignDrawing(lettura.testo) !== null) {
      svg = await disegnoEstero(lettura.testo);
      if (svg === null) return false;
    }
    if (svg !== null) {
      const problema = problemaSvg(svg);
      if (problema !== null) {
        rifiuta(t(problema, { limit: limite(MAX_EDIT_BYTES) }));
        return false;
      }
      if (!(await importa("disegno.clipboard.importSvg", { svg }))) return false;
      // L'impronta è dell'SVG che sta anche negli appunti di sistema: un disegno
      // estero non ci sta, e allora non ne ha.
      impronta = lettura.svg;
      return true;
    }
    const immagine = lettura.immagini[0];
    if (immagine !== undefined) {
      if (immagine.byte.size > MAX_IMAGE_BYTES) {
        rifiuta(t("draw.paste.image_too_large", { limit: limite(MAX_IMAGE_BYTES) }));
        return false;
      }
      const dataBase64 = await base64Di(immagine.byte);
      return importa("disegno.clipboard.importImage", { dataBase64, mime: immagine.tipo });
    }
    if (lettura.testo !== null) {
      if (utf8Length(lettura.testo) > MAX_EDIT_BYTES) {
        rifiuta(t("draw.paste.too_large", { limit: limite(MAX_EDIT_BYTES) }));
        return false;
      }
      return importa("disegno.clipboard.importText", { text: lettura.testo });
    }
    rifiuta(lettura.altri.length > 0 ? t("draw.paste.format_unsupported") : t("draw.paste.nothing"));
    return false;
  }

  /// Incolla `lettura` con il comando d'incolla di `opzioni` (per default «Incolla»):
  /// la lettura, i conflitti e i limiti sono gli stessi per tutte le varianti.
  async function incolla(lettura: LetturaAppunti, opzioni: OpzioniIncolla = {}): Promise<void> {
    if (vita.closed) return;
    const viaggio = tieni();
    try {
      await incollaIn(lettura, opzioni, viaggio);
    } finally {
      viaggio.lascia();
    }
  }

  async function incollaIn(lettura: LetturaAppunti, opzioni: OpzioniIncolla, viaggio: ReturnType<typeof tieni>): Promise<void> {
    const comando = opzioni.comando ?? "edit.paste";
    const etichetta = opzioni.etichetta ?? t("draw.paste");
    // Il livello corrente è nascosto o bloccato: lo si è detto, e non si incolla.
    if (dipendenze.diFub?.(`disegno.${comando}`) === true) return;
    // Dove si incolla lo dice il momento del comando, non quello in cui il motore risponde.
    const dove: DoveIncolla = {
      livello: dipendenze.livello?.() ?? null,
      accanto: ACCANTO_AI_SCELTI.has(`disegno.${comando}`) ? [...dipendenze.selezione()] : [],
    };
    // Gli stessi appunti di una copia del Completo: il motore ha già gli oggetti.
    if (lettura.svg !== null && impronta !== null && stessoTesto(impronta, lettura.svg)) {
      if (await incollaDalMotore(comando, etichetta, dove, viaggio)) return;
    }
    impronta = null;
    if (!(await porta(lettura)) || vita.closed) return;
    await incollaDalMotore(comando, etichetta, dove, viaggio);
  }

  async function incollaDaMenu(opzioni: OpzioniIncolla = {}): Promise<void> {
    let voci: readonly ClipboardEntry[];
    try {
      voci = await readClipboard();
    } catch {
      if (!vita.closed) rifiuta(t("draw.paste.keys", { key: displayBinding("Mod-v") }));
      return;
    }
    if (vita.closed) return;
    await incolla(await leggiAppuntiDaVoci(voci), opzioni);
  }

  // --- Cancella cronologia ----------------------------------------------------

  /// Una conferma del kit: la cronologia della superficie, non le versioni del
  /// file. Annullata, non chiama niente.
  async function cancellaCronologia(): Promise<void> {
    const confermato = await openDialog<boolean>({
      title: t("draw.clear_history.title"),
      description: t("draw.clear_history.body"),
      actions: [
        { id: "cancel", label: t("draw.window.cancel"), value: false },
        { id: "clear", label: t("draw.clear_history.ok"), kind: "danger", value: true },
      ],
      dismissValue: false,
      lifetime: vita,
    }).result;
    if (!confermato || vita.closed) return;
    // Prima il motore: se non risponde, i passi restano tutti e lo si dice.
    const esito = await fai("disegno.edit.clearHistory", {});
    if (vita.closed || esito === null) return;
    if (rifiutata(esito)) {
      applica(esito, t("draw.clear_history.ok"));
      return;
    }
    cronologiaDi(motore)?.();
    annuncia(t("draw.clear_history.done"));
  }

  return {
    copia: (tipo) => {
      const lavoro = copia(tipo);
      return motore.inViaggio?.segue(lavoro) ?? lavoro;
    },
    incolla: (lettura, opzioni) => incolla(lettura, opzioni),
    incollaDaMenu,
    cancellaCronologia,
  };
}
