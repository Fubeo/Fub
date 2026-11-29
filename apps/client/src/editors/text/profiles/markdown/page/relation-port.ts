// Le note delle Relazioni (T35) per la testata di una superficie: la ricerca
// e la creazione arrivano con un `import()` quando l'editor si apre. Il tipo
// di una nota lo dice il core; le risposte valgono finché l'editor cerca, e
// si richiedono quando si riapre (la ricerca vuota).
import { errorText } from "../../../../../host/errors";
import type { TypeLookup } from "../../../../../state/relations";
import type { RelationPort } from "./properties/values";

export interface RelationPortDeps {
  /// Le note il cui nome combacia con `text` (i suggerimenti dei link).
  readonly searchNotes: (text: string) => Promise<string[]>;
  /// Apre la pagina del link, risolta dalla nota della superficie.
  readonly openWikilink: (page: string, heading: string | null, block: string | null) => unknown;
  /// Dice un guasto all'utente.
  readonly notify: (message: string, tone: "guasto") => void;
}

export function relationPortFor(deps: RelationPortDeps): RelationPort {
  let relationLookup: TypeLookup | null = null;
  return {
    search: (text, target) => import("../../../../../state/relations").then((relations) => {
      if (relationLookup === null || text.trim() === "") relationLookup = relations.cachedTypeLookup();
      return relations.searchRelation(text, target, (written) => deps.searchNotes(written), relationLookup);
    }),
    create: (name, target) => import("../../../../../state/relations").then((relations) => relations.createRelation(name, target)),
    open: (link) => {
      const inner = link.trim().replace(/^\[\[/, "").replace(/\]\]$/, "").split("|")[0]!;
      const hash = inner.indexOf("#");
      const page = (hash < 0 ? inner : inner.slice(0, hash)).trim();
      const anchor = hash < 0 ? "" : inner.slice(hash + 1).trim();
      void Promise.resolve(deps.openWikilink(page, anchor.startsWith("^") ? null : anchor || null, anchor.startsWith("^") ? anchor.slice(1) : null))
        .catch((error: unknown) => deps.notify(errorText(error), "guasto"));
    },
  };
}
