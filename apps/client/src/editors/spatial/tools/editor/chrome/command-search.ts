// La ricerca dei comandi del disegno (E3): Ctrl+/ apre la ricerca della cornice
// (`ricerca.ts`, Piano 8 T10) sul catalogo dei comandi (`commands.ts`), col tasto e il posto da cui vengono. Un comando spento si
// vede col perché, e non si sceglie. I comandi usati da poco stanno in cima.
// Con il Disegno completo aperto la ricerca cerca fra le voci del suo indice
// (K6 T9a, `completo/comandi.ts`): ogni voce col suo posto, il suo tasto e il
// suo perché. La prima apertura carica l'indice, e nessuna famiglia; se
// l'indice non arriva, lo dice, con «Riprova».
// La palette dello Scrittoio (Ctrl+Maiusc+P) resta sua.

import { fuzzyScore } from "../../../../../ui/fuzzy";
import type { MenuItem } from "../../../../../ui/menu";
import { t } from "../../../strings";
import type { ToolId } from "../../registry";
import type { EditorContext } from "../context";
import { azioniVoci, toolCommand, type CommandContext, type DrawCommand } from "./commands";
import { apriRicerca, type RicercaHandle, type TipoVoce, type VoceRicercata } from "./ricerca";

export interface CommandSearchContext {
  /// Apre la ricerca dei comandi.
  searchCommands: () => void;
  /// Il Disegno completo aperto, con le sue voci (K6 T9a); `null` senza il
  /// Completo, e allora menu e ricerca sono quelli di oggi.
  completoVoci?: () => VociCompleto | null;
}

/// Ciò che il Disegno completo dà al menu ≡ e alla ricerca (K6 T9a). Lo
/// implementa `completo/index.ts`: qui se ne dice solo la forma.
export interface VociCompleto {
  /// Le voci dei sottomenu del menu ≡; se l'indice non arriva, lo dice.
  menu(selezione: () => readonly string[], azioni: AzioniVociCompleto): Promise<readonly MenuItem[]>;
  /// Le voci per la ricerca; `null` se l'indice non arriva.
  ricerca(selezione: () => readonly string[], azioni: AzioniVociCompleto): Promise<readonly FoundCommand[] | null>;
  /// Le righe di «Tutto per questa scelta» del Design: i comandi che vogliono
  /// una scelta, col loro stato su `selezione`; `null` se il motore non risponde.
  tuttoPer?(selezione: readonly string[], azioni: AzioniVociCompleto): Promise<readonly RigaTuttoPer[] | null>;
}

/// Una riga di «Tutto per questa scelta» del Completo, come la dà il motore.
export interface RigaTuttoPer {
  readonly key: string;
  readonly label: string;
  /// Dove abita il comando: la sezione del foglio.
  readonly path: string;
  readonly hint?: string;
  readonly disabled: boolean;
  readonly description?: string;
  readonly finestra: boolean;
  readonly run: () => void;
}

/// Ciò che l'editor dà al Completo per una voce (K6 T9a).
export interface AzioniVociCompleto {
  /// Lo strumento del motore: l'editor lo sceglie. I comandi del motore non
  /// passano di qui: partono da `eseguiVoce`.
  readonly strumento: (id: string) => void;
  /// Una voce del client (la vista della banda, K6 T11): l'editor la fa con il suo id.
  readonly client: (id: string) => void;
  /// Rifà la richiesta dell'indice, per chi lo mostra.
  readonly riprova: () => void;
}

/// Un comando che si cerca: quelli del catalogo, o le voci del Completo.
export type FoundCommand = Pick<DrawCommand, "label" | "path" | "hint" | "icon" | "disabled" | "description" | "run"> & {
  /// Il posto del catalogo del Semplice: «selection» per le azioni della scelta.
  readonly context?: CommandContext;
  /// Strumento, comando o proprietà del Design: le pastiglie della ricerca lo filtrano.
  readonly tipo?: TipoVoce;
  /// Lo strumento del motore che la voce sceglie (Completo): la sua figura.
  readonly strumento?: string;
  /// L'id del catalogo: ciò che i recenti ricordano.
  readonly key: string;
  /// Il nome nelle altre lingue: la ricerca lo trova lo stesso (K6 T9a).
  readonly altreLingue?: readonly string[];
};

/// Quanti comandi recenti si ricordano.
const RECENT_LIMIT = 6;

/// I comandi per `query`, dai più pertinenti: prima quelli il cui nome
/// comincia con la ricerca, poi quelli che la contengono, poi quelli che ne
/// hanno le lettere in ordine, nel nome o nel posto; a parità i più compatti.
/// Senza ricerca, i recenti in cima e poi tutti nel loro ordine.
export function rankCommands(all: readonly FoundCommand[], query: string, recent: readonly string[]): FoundCommand[] {
  const q = query.trim().toLowerCase();
  if (q === "") {
    const first = recent.flatMap((key) => all.find((one) => one.key === key) ?? []);
    return [...first, ...all.filter((one) => !recent.includes(one.key))];
  }
  const scored: { one: FoundCommand; rank: number; score: number; at: number }[] = [];
  all.forEach((one, at) => {
    const label = one.label.toLowerCase();
    // Il nome nella lingua di adesso e quelli nelle altre: la ricerca li trova tutti.
    const nomi = [label, ...(one.altreLingue ?? []).map((nome) => nome.toLowerCase())];
    const posti = nomi.map((nome) => nome.indexOf(q)).filter((posto) => posto >= 0);
    if (nomi.some((nome) => nome.startsWith(q))) scored.push({ one, rank: 0, score: 0, at });
    else if (posti.length > 0) scored.push({ one, rank: 1, score: Math.min(...posti), at });
    else {
      const sparse = fuzzyScore(one.label, q);
      const placed = sparse === null ? fuzzyScore(`${one.path} ${one.label}`, q) : null;
      if (sparse !== null) scored.push({ one, rank: 2, score: sparse, at });
      else if (placed !== null) scored.push({ one, rank: 3, score: placed, at });
    }
  });
  scored.sort((a, b) => a.rank - b.rank || a.score - b.score || a.at - b.at);
  return scored.map(({ one }) => one);
}

/// Le voci per una ricerca scritta, come le mostra la cornice: le sezioni mettono gli
/// strumenti prima dei comandi, quindi le lettere sparse (`fuzzyScore`) restano solo se
/// nessun nome contiene la ricerca, come nel prototipo che cerca solo i nomi che la contengono.
export function trovaNellaCornice<V extends FoundCommand>(tutte: readonly V[], query: string, recent: readonly string[]): V[] {
  const q = query.trim().toLowerCase();
  const trovate = rankCommands(tutte, query, recent) as V[];
  const contiene = trovate.filter((one) => [one.label, ...(one.altreLingue ?? [])].some((nome) => nome.toLowerCase().includes(q)));
  return contiene.length > 0 ? contiene : trovate;
}

/// Le voci a ricerca vuota del Completo (`svzSearch`): con una scelta quello che
/// le serve, senza quello che serve per cominciare. Sono id dell'indice del motore.
const PER_LA_SCELTA = ["edit.duplicate", "object.group", "object.arrange.bringToFront", "align.horizontalCenter", "object.rotate", "object.lock", "object.hide", "edit.clear"];
const PER_COMINCIARE = ["select.all", "view.grid", "view.snapToGrid", "view.fitArtboard", "view.smartGuides", "object.unlockAll"];

/// Il tipo di una voce del catalogo del Semplice: gli strumenti hanno il loro id.
function tipoDi(one: FoundCommand): TipoVoce {
  return one.tipo ?? (one.key.startsWith(toolCommand("" as ToolId)) ? "strumento" : "comando");
}

export function installCommandSearch(ctx: EditorContext): void {
  const recent: string[] = [];
  /// La ricerca aperta: chiudere l'editor la chiude.
  let open: RicercaHandle | null = null;
  ctx.life.add(() => open?.close());

  /// Il catalogo com'è adesso, senza il Completo.
  const commands = (): FoundCommand[] => ctx.commands().map((one) => ({ ...one, key: one.id }));

  ctx.searchCommands = () => {
    if (ctx.asking || ctx.disposed) return;
    ctx.asking = true;
    ctx.cancelGesture();
    const completo = ctx.completoVoci?.() ?? null;
    type Voce = FoundCommand & VoceRicercata;
    // Gli strumenti del motore portano la figura della loro casella.
    const figura = (one: FoundCommand): string | undefined => one.icon ?? (one.strumento === undefined ? undefined : ctx.completo?.()?.strumentoMotore(one.strumento)?.icona);
    const comeVoce = (one: FoundCommand): Voce => {
      const icon = figura(one);
      return { ...one, tipo: tipoDi(one), ...(icon === undefined ? {} : { icon }) };
    };
    /// Le voci mostrate: quelle del catalogo, o quelle del Completo quando
    /// arrivano. `caricando` finché l'indice del Completo non risponde.
    let tutte: readonly Voce[] = completo === null ? commands().map(comeVoce) : [];
    let caricando = completo !== null;
    let aperta = true;
    const azioni = azioniVoci(ctx, () => carica());
    const perId = (ids: readonly string[]): Voce[] => ids.flatMap((id) => tutte.find((one) => one.key === id) ?? []);
    const ricerca = apriRicerca<Voce>({
      area: ctx.stage,
      completo: completo !== null,
      vuota: () => {
        if (caricando) return [];
        const scelta = ctx.selection.length > 0;
        // Nel Semplice gli id dell'indice non ci sono: con una scelta le azioni
        // della scelta, senza gli strumenti del Semplice.
        const ora = completo !== null
          ? perId(scelta ? PER_LA_SCELTA : PER_COMINCIARE)
          : tutte.filter((one) => (scelta ? one.context === "selection" : one.tipo === "strumento")).slice(0, 8);
        return [
          { titolo: t(scelta ? "draw.cornice.ricerca.sec.selection" : "draw.cornice.ricerca.sec.start"), voci: ora },
          { titolo: t("draw.cornice.ricerca.sec.recent"), voci: perId(recent) },
        ];
      },
      trova: (query) => (caricando ? [] : trovaNellaCornice(tutte, query, recent)),
      esegui: (voce) => {
        const at = recent.indexOf(voce.key);
        if (at >= 0) recent.splice(at, 1);
        recent.unshift(voce.key);
        recent.length = Math.min(recent.length, RECENT_LIMIT);
        voce.run();
      },
      chiusa: (motivo) => {
        aperta = false;
        ctx.asking = false;
        if (open === ricerca) open = null;
        // Il fuoco torna al disegno solo se la chiusura è nostra (Esc, una voce):
        // se è andato altrove (un clic, Tab fuori) non lo si riprende.
        if (motivo === "outside") return;
        if (!ctx.disposed && ctx.surface.isConnected && document.activeElement === document.body) ctx.surface.focus({ preventScroll: true });
      },
      lifetime: ctx.life,
    });
    open = ricerca;
    /// Chiede le voci al Completo: il primo giro carica l'indice, e nessuna
    /// famiglia. Se l'indice non arriva, lo dice, con «Riprova».
    const carica = (): void => {
      if (completo === null) return;
      caricando = true;
      ricerca.messaggio(t("draw.completo.indice.loading"));
      void completo.ricerca(() => [...ctx.selection], azioni).then((voci) => {
        if (!aperta || ctx.disposed) return;
        if (voci === null) {
          tutte = [];
          ricerca.messaggio(t("draw.completo.indice.failed"), { label: t("draw.window.retry"), run: () => carica() });
          return;
        }
        caricando = false;
        tutte = voci.map(comeVoce);
        if (tutte.length === 0) ricerca.messaggio(t("draw.completo.indice.empty"));
        else ricerca.ridisegna();
      });
    };
    carica();
  };
}
