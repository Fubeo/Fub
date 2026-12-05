// Le opzioni dei Blocchi: quello che chi ospita l'editor dà alla maniglia, al
// menu del blocco e alla testata (la nota, i gesti del vault, gli avvisi).
// Stanno qui, non in `handles.ts`, perché le leggono anche la testata e i test.
import { Facet } from "@codemirror/state";
import type { NoticeMessage } from "../../../../../ui/notify";
import type { PageOptions, PageRenameAnswer } from "../page/header";
import type { SurfaceDropDocument } from "../../../../core/registry";
import type { MoveBlockPort } from "./move-to";
import type { BoardPort } from "./to-board";
import type { SyncBlockPort } from "./sync-to";
import type { PropertyType } from "../../../../../host/enums.generated";
import type { PropertyTypes } from "../page/properties/kind";
import type { NewOption, RelationPort } from "../page/properties/values";
import type { NoteType, NoteTypeList, NoteTypeState } from "../../../../../state/note-types";

export interface BlocksOptions extends Pick<PageOptions, "relationLinkers"> {
  /// La nota e il suo vault: i posti fuori dalla colonna (i titoli della sua
  /// Struttura) si chiedono per lei. Senza, il blocco staccato dal testo non
  /// ha bersagli e torna al suo posto.
  readonly document?: () => SurfaceDropDocument | null;
  /// Il nome della pagina, per il link al blocco: `[[Pagina#^id]]`.
  readonly page?: () => string | null;
  /// Dice all'utente com'è andata un'azione che non si vede nel testo.
  readonly notify?: (message: NoticeMessage, tone: "info" | "guasto") => void;
  /// La nota è la pagina di una cartella (`X/_index.md`): il titolo è il nome
  /// della cartella, e cambiarlo rinomina la cartella.
  readonly folderPage?: () => boolean;
  /// Rinomina la pagina col titolo scritto nella testata: `null` (o quanti
  /// link ha aggiornato) se è andata, altrimenti la frase che dice perché no.
  /// Senza, il titolo non si modifica.
  readonly rename?: (name: string) => Promise<PageRenameAnswer>;
  /// Il nome che la pagina prende rinominata col titolo `name`
  /// (`Archivio/Nuova` → `Nuova`): l'H1 ripiegato lo segue. Senza, il titolo
  /// scritto.
  readonly renamedPage?: (name: string) => string;
  /// Monta un'immagine (l'HTML della resa) nella copertina, e ne dà lo
  /// smontaggio: la stessa resa delle immagini della Live.
  readonly mountImage?: (root: HTMLElement, html: string) => () => void;
  /// «Nuova sottopagina»: la pagina diventa quella della sua cartella, se non
  /// lo è già, e lì nasce `name`. `null` se è andata, altrimenti la frase che
  /// dice perché no. Senza, la testata non la offre.
  readonly subpage?: (name: string) => Promise<string | null>;
  /// Il registro dei tipi delle proprietà del vault, per gli editor della
  /// testata (`page/properties/`).
  readonly propertyTypes?: () => PropertyTypes;
  /// Dichiara il tipo di una proprietà per il vault (`property.type.set`):
  /// `null` se è andata, altrimenti il perché no. Senza, il menu della
  /// proprietà non offre «Tipo».
  readonly setPropertyType?: (key: string, type: PropertyType) => Promise<string | null>;
  /// Aggiunge un'opzione di Selezione o di Stato nel registro del vault
  /// (`property.option.set`): `null` se è andata, altrimenti il perché no.
  /// Senza, l'editor delle opzioni non le crea.
  readonly addPropertyOption?: (key: string, option: NewOption) => Promise<string | null>;
  /// Le persone il cui nome combacia col testo, per l'editor delle persone.
  readonly searchPeople?: (text: string) => Promise<string[]>;
  /// La cartella delle persone, come in `PageOptions`.
  readonly peopleFolder?: () => string;
  /// Le note delle Relazioni della testata (T35), come in `PageOptions`.
  readonly relations?: RelationPort;
  /// «Sposta in…» (E13): le note del vault, i loro titoli e il comando che
  /// sposta il blocco. Senza, il menu non offre la voce e le note del cassetto
  /// non sono bersagli.
  readonly move?: MoveBlockPort;
  /// «Porta su una lavagna» (E25, T48): il comando che fa dei blocchi le
  /// schede di una lavagna. Senza, il menu non offre la voce e le lavagne
  /// aperte a lato non sono bersagli.
  readonly board?: BoardPort;
  /// Il tipo della nota (E5) e i suoi gesti, come in `PageOptions`
  /// (`../page/header.ts`): il tipo che `tipo` nomina, i tipi del vault per
  /// «Scegli il tipo», la nota di un tipo da aprire, «In evidenza» nel tipo.
  readonly noteType?: (raw: string) => NoteTypeState | null;
  readonly listTypes?: () => Promise<NoteTypeList>;
  readonly openType?: (doc: string) => void;
  readonly featureInType?: (type: NoteType, key: string, on: boolean) => void;
  /// Il blocco sincronizzato (E14): le note del vault e il comando che dà
  /// l'id al blocco e scrive la sua trasclusione in un'altra nota. Senza,
  /// il menu non offre «Sincronizza in un'altra nota».
  readonly sync?: SyncBlockPort;
  /// Esc è di chi ospita l'editor, che con lui ne esce (una scheda della
  /// lavagna): sul testo Esc non seleziona il blocco del cursore e passa
  /// all'ospite; una selezione di blocchi già fatta la chiude ancora.
  readonly escapeLeaves?: boolean;
  /// «Commenta» nel menu del blocco: il comando dei commenti (Ctrl Alt M) sul
  /// cursore, se adesso si può commentare. Senza, o `null`, la voce non c'è.
  readonly comment?: () => (() => void) | null;
}

export const blocksOptions = Facet.define<BlocksOptions, BlocksOptions>({ combine: (values) => values[0] ?? {} });
