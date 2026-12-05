// Lo stato del documento accanto al percorso: si scrive tutto, in parte o per
// niente, perché, e che cosa si può fare. La shell disegna il chip e il suo
// riquadro (`panels/standing.ts`); qui si decide che cosa dicono.
//
// Le ragioni sono quelle del formato: la sola lettura arriva con la
// proiezione, i blocchi chiusi e il solo corpo anche (`closed.ts`).
import type { Node as PmNode } from "prosemirror-model";
import type { SurfaceStandingAction, SurfaceStandingPlace, SurfaceStandingState } from "../core/registry";
import { plural, t, type Key } from "../../i18n/strings";
import { blockStart, closedPlaces, excerptAt, goToBlock, type ClosedPlace } from "./closed";
import type { RichEngine } from "./engine";
import type { Missing, MissingWhat, ReadOnlyReason } from "./projection";
import { setTracking } from "./track";

const READ_ONLY_KEYS: Readonly<Record<ReadOnlyReason, Key>> = {
  revisions: "rich.readonly.revisions",
  track_changes: "rich.readonly.track_changes",
  protected: "rich.readonly.protected",
  projection: "rich.readonly.projection",
  codec: "rich.readonly.codec",
  import: "rich.readonly.import",
};

/// Che cosa manca, detto da chi scrive, quando non ha un blocco.
const MISSING_KEYS: Readonly<Record<MissingWhat, Key>> = {
  format: "rich.standing.missing.format",
  header: "rich.standing.missing.header",
  footer: "rich.standing.missing.footer",
  note: "rich.standing.missing.note",
  comment: "rich.standing.missing.comment",
  text_box: "rich.standing.missing.text_box",
  changed: "rich.standing.missing.changed",
  outside: "rich.standing.missing.outside",
};

/// Che cosa manca in un blocco, che `{place}` nomina.
const PLACED_KEYS: Readonly<Record<"format" | "changed", Key>> = {
  format: "rich.standing.missing.format.at",
  changed: "rich.standing.missing.changed.at",
};

/// I formati che hanno un nome da dire.
const FORMAT_KEYS: Readonly<Record<string, Key>> = {
  docx: "rich.prop.format.docx",
  odt: "rich.prop.format.odt",
  rtf: "rich.prop.format.rtf",
  doc: "rich.prop.format.doc",
};

/// La riga sopra i comandi quando il documento non si scrive: che è in sola
/// lettura, perché, e che i comandi che lo cambierebbero sono spenti. `null`
/// quando si scrive, o quando il testo non c'è ancora (la barra lo dice già).
export function readOnlyNotice(engine: Pick<RichEngine, "editable" | "intake">): string | null {
  if (engine.editable()) return null;
  const intake = engine.intake();
  if (intake.kind !== "ok") return null;
  return intake.readonly
    ? t("rich.ribbon.readonly.notice", { reason: t(READ_ONLY_KEYS[intake.readonly]) })
    : t("rich.ribbon.readonly.notice.plain");
}

export interface RichStandingHost {
  /// Il formato del file (`docx`), per dire dove si salva.
  readonly format?: string;
  /// Il formato registra le modifiche: il riquadro offre di accenderle.
  readonly review?: boolean;
  /// Apre la ricerca del documento.
  find(): void;
  /// I commenti del documento: quanti fili ha e come aprirne la scheda. Senza
  /// (una scheda della lavagna, che non ha il pannello) il chip non li offre.
  readonly comments?: {
    count(): number;
    show(): void;
  };
}

/// Che cosa dice il chip del documento di `engine`; `null` finché il
/// documento non si legge.
export function richStanding(engine: RichEngine, host: RichStandingHost): () => SurfaceStandingState | null {
  /// Il nome di un blocco: le sue prime parole, o che cos'è, e la pagina.
  const named = (pos: number): string => {
    const [table, excerpt] = engine.read((state) => [state.doc.nodeAt(pos)?.type.name === "table", excerptAt(state.doc, pos)] as const);
    const what = table ? t("rich.standing.place.table") : excerpt ? t("rich.standing.place.para", { excerpt }) : t("rich.standing.place.empty");
    const page = engine.sheetFor(pos);
    return page === null ? what : t("rich.standing.place.page", { place: what, page });
  };
  const place = (at: ClosedPlace): SurfaceStandingAction => ({ label: named(at.pos), run: () => void engine.browse(goToBlock(at.pos)) });
  /// Una voce di «Che cosa manca?»: con il suo blocco, un «Vai».
  const missing = (item: Missing): SurfaceStandingPlace => {
    const at = item.block;
    const pos = at === undefined ? null : engine.read((state) => blockStart(state.doc, at));
    const placed = item.what === "format" || item.what === "changed" ? PLACED_KEYS[item.what] : null;
    if (pos === null || placed === null) return { label: t(MISSING_KEYS[item.what]) };
    return { label: t(placed, { place: named(pos) }), run: () => void engine.browse(goToBlock(pos)) };
  };
  /// Gli inchiostri che il file porta e che qui non si leggono: restano come
  /// sono, col loro ripiego, e si dice dove.
  const ink = (): SurfaceStandingPlace[] =>
    engine.read((state) => opaqueInk(state.doc)).map((pos) => ({ label: t("rich.standing.missing.ink.at", { place: named(pos) }), run: () => void engine.browse(goToBlock(pos)) }));
  /// «Leggi i commenti», in ogni stato, quando il documento ne ha: il testo
  /// commentato ha soltanto uno sfondo, e chi cerca il commento non sa che
  /// sta nella scheda Commenti (IMP-422).
  const comments = (): SurfaceStandingAction[] => {
    const count = host.comments?.count() ?? 0;
    if (!host.comments || count === 0) return [];
    const open = host.comments;
    return [{ label: plural(count, "rich.standing.comments.one", "rich.standing.comments", { count }), run: () => open.show() }];
  };
  return () => {
    const intake = engine.intake();
    if (intake.kind !== "ok") return null;
    const recording = engine.tracking();
    const sign = { recording, recordingHint: t("rich.track.notice") };
    const formatKey = host.format ? FORMAT_KEYS[host.format] : undefined;
    const format = formatKey ? t(formatKey) : null;
    if (intake.readonly) {
      // Lo stesso perché della riga sopra i comandi (`readOnlyNotice`): con la
      // barra ritirata lo dice il chip, nel suggerimento e al lettore di schermo.
      const reason = t("rich.standing.reason", { reason: t(READ_ONLY_KEYS[intake.readonly]) });
      return {
        kind: "readonly",
        text: t("rich.standing.readonly"),
        title: t("rich.standing.readonly.title"),
        body: t("rich.standing.readonly.body"),
        source: reason,
        reason,
        ...whatIsMissing(engine.missing().map(missing)),
        actions: [{ label: t("rich.standing.find"), run: host.find }, ...comments()],
        ...sign,
      };
    }
    const closed = engine.read((state) => closedPlaces(state.doc));
    if (closed.length > 0) {
      const count = closed.length;
      return {
        kind: "closed",
        text: plural(count, "rich.standing.closed.one", "rich.standing.closed", { count }),
        title: plural(count, "rich.standing.closed.title.one", "rich.standing.closed.title", { count }),
        body: t("rich.standing.closed.body"),
        source: t("rich.standing.closed.source"),
        places: closed.map(place),
        actions: [{ label: t("rich.standing.closed.first"), run: () => void engine.browse(goToBlock(closed[0]!.pos)) }, ...comments()],
        ...sign,
      };
    }
    if (engine.bodyOnly()) {
      return {
        kind: "body",
        text: t("rich.standing.body"),
        title: t("rich.standing.body.title"),
        body: t("rich.standing.body.body"),
        ...(format ? { source: t("rich.standing.body.source", { format }) } : {}),
        ...whatIsMissing(ink()),
        actions: comments(),
        ...sign,
      };
    }
    const flip = setTracking(!recording);
    const actions: SurfaceStandingAction[] = [
      ...(host.review && engine.allows(flip)
        ? [{ label: t(recording ? "rich.standing.track.stop" : "rich.standing.track"), run: () => void engine.apply(setTracking(!engine.tracking())) }]
        : []),
      ...comments(),
    ];
    return {
      kind: "writes",
      text: t("rich.standing.writes"),
      title: t("rich.standing.writes.title"),
      body: t("rich.standing.writes.body"),
      ...(format ? { source: t("rich.standing.writes.source", { format }) } : {}),
      ...whatIsMissing(ink()),
      actions,
      ...sign,
    };
  };
}

/// Dove cominciano i paragrafi con un inchiostro che non si legge: un atomo
/// `ink` senza tratti, che si mostra soltanto col suo ripiego.
export function opaqueInk(doc: PmNode): number[] {
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "para") return true;
    node.forEach((child) => {
      if (child.type.name === "atom" && child.attrs.kind === "ink" && !child.attrs.ink && out[out.length - 1] !== pos) out.push(pos);
    });
    return false;
  });
  return out;
}

/// L'elenco di «Che cosa manca?», se il formato lo sa dire.
function whatIsMissing(places: readonly SurfaceStandingPlace[]): Pick<SurfaceStandingState, "places" | "placesAsk"> {
  return places.length > 0 ? { places, placesAsk: t("rich.standing.missing") } : {};
}
