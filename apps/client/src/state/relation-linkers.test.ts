// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocumentMatch, KernelEvent, KernelNotice, Page, Paged } from "../host/contract";
import type { PropertyType } from "../host/enums.generated";
import type { PropertyTypes } from "../editors/text/profiles/markdown/page/properties/kind";

// La porta vera passa dal canale dati: qui la si sostituisce per vedere che
// cosa chiede.
const fake = vi.hoisted(() => ({ matching: vi.fn(async (..._args: unknown[]) => ({ items: [], offset: 0, total: 0 })) }));
vi.mock("../host/ipc", () => ({ api: { queryIndex: (...args: unknown[]) => fake.matching(...args) } }));

import { forwardNotice } from "./kernel";
import { emit } from "./store";
import {
  changeTouchesLinkers,
  followRelationLinkers,
  INDEX_LINKER_PORTS,
  LINKERS_SETTLE_MS,
  LINKERS_SHOWN,
  LINKERS_WATCH,
  readRelationLinkers,
  relationKeys,
  sameLinkers,
  type RelationLinkers,
  type RelationLinkersPorts,
} from "./relation-linkers";

// «Collegata da» (#479, parte A): la gemella client di
// `fub_features::properties::linked_from` (`relation.rs`), che ha i suoi test.

const DUNE = "Libri/Dune.md";

function types(entries: Record<string, PropertyType>): PropertyTypes {
  return new Map(Object.entries(entries));
}

function page(docs: string[], total = docs.length): Paged<DocumentMatch> {
  return { items: docs.map((doc) => ({ doc, excerpt: null }) as unknown as DocumentMatch), offset: 0, total };
}

function notice(event: KernelEvent): KernelNotice {
  return { event, origin: { actor: { kind: "kernel" }, batch: null } };
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const flush = () => new Promise<void>((done) => setTimeout(done, 0));

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length) stops.pop()!();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("la lettura di «Collegata da»", () => {
  it("una domanda per Relazione dichiarata, coi doc nell'ordine della porta e il payload esatto", async () => {
    const asked: { doc: string; key: string; window: Page }[] = [];
    const ports: RelationLinkersPorts = {
      linkers: async (doc, key, window) => {
        asked.push({ doc, key, window });
        return key === "libri" ? page(["Autori/Herbert.md", "Autori/Asimov.md"]) : page([]);
      },
    };
    const linkers = await readRelationLinkers(DUNE, types({ autore: "relation", libri: "relation", titolo: "text" }), ports);
    expect(linkers).toEqual([{ key: "libri", docs: ["Autori/Herbert.md", "Autori/Asimov.md"], more: 0 }]);
    expect(asked.map((a) => a.key)).toEqual(["autore", "libri"]);
    expect(asked[0]!.window).toEqual({ offset: 0, limit: LINKERS_SHOWN });
  });

  it("una chiave Persone conta come una Relazione", async () => {
    const linkers = vi.fn(async () => page(["Riunione.md"]));
    const declared = types({ invitati: "people", libri: "relation", titolo: "text" });
    expect(relationKeys(declared)).toEqual(["invitati", "libri"]);
    expect(await readRelationLinkers("Persone/Anna.md", types({ invitati: "people" }), { linkers }))
      .toEqual([{ key: "invitati", docs: ["Riunione.md"], more: 0 }]);
  });

  it("la porta vera manda la foglia `fub:property-link` con solo `targets` e `key`, senza estratti", async () => {
    fake.matching.mockResolvedValueOnce({ kind: "documents", value: page([]) } as never);
    await INDEX_LINKER_PORTS.linkers(DUNE, "libri", { offset: 0, limit: 20 });
    const [query] = fake.matching.mock.calls[0]! as [{ matching: { any: { all: { predicate: unknown }[] }[] }; excerpts: string; page: Page }];
    expect(query.matching.any[0]!.all[0]!.predicate).toEqual({ kind: "custom", ns: "fub:property-link", predicate: { targets: [DUNE], key: "libri" } });
    expect(query.excerpts).toBe("omit");
    expect(query.page).toEqual({ offset: 0, limit: 20 });
  });

  it("senza Relazioni dichiarate non chiede niente e non c'è riga", async () => {
    const linkers = vi.fn(async () => page(["X.md"]));
    expect(await readRelationLinkers(DUNE, types({}), { linkers })).toEqual([]);
    expect(await readRelationLinkers(DUNE, types({ titolo: "text", autore: "text" }), { linkers })).toEqual([]);
    expect(linkers).not.toHaveBeenCalled();
  });

  it("una nota che lega sé stessa compare", async () => {
    const linkers = await readRelationLinkers(DUNE, types({ seguito: "relation" }), { linkers: async (doc) => page([doc]) });
    expect(linkers).toEqual([{ key: "seguito", docs: [DUNE], more: 0 }]);
  });

  it("una chiave con spazi, accenti, punti e virgolette arriva alla porta byte per byte", async () => {
    const strange = "Libri letti.è \"x\"";
    const keys: string[] = [];
    const linkers = await readRelationLinkers(DUNE, types({ [strange]: "relation" }), {
      linkers: async (_doc, key) => {
        keys.push(key);
        return page(["A.md"]);
      },
    });
    expect(keys).toEqual([strange]);
    expect(linkers[0]!.key).toBe(strange);
  });

  it("l'indice che non c'è (`unserved`) lascia vuoto il suo gruppo, senza eccezioni", async () => {
    const linkers = await readRelationLinkers(DUNE, types({ autore: "relation", libri: "relation" }), {
      linkers: (_doc, key) => key === "autore" ? Promise.reject({ kind: "unserved" }) : Promise.resolve(page(["A.md"])),
    });
    expect(linkers).toEqual([{ key: "libri", docs: ["A.md"], more: 0 }]);
  });

  it("oltre i venti nomi, «e altre N»", async () => {
    const docs = Array.from({ length: 20 }, (_, i) => `N${String(i).padStart(2, "0")}.md`);
    const linkers = await readRelationLinkers(DUNE, types({ libri: "relation" }), { linkers: async () => page(docs, 25) });
    expect(linkers[0]!.docs).toHaveLength(20);
    expect(linkers[0]!.more).toBe(5);
  });

  it("le chiavi nell'ordine della `BTreeMap` del core: per punto di codice", () => {
    expect(relationKeys(types({ b: "relation", a: "relation", B: "relation", c: "text" }))).toEqual(["B", "a", "b"]);
    // Una coppia surrogata (U+1F4DA) viene dopo U+FFFD, come in UTF-8.
    expect(relationKeys(types({ "\u{1F4DA}": "relation", "�": "relation" }))).toEqual(["�", "\u{1F4DA}"]);
  });

  it("due letture uguali sono la stessa riga", () => {
    const a: RelationLinkers = [{ key: "libri", docs: ["A.md"], more: 0 }];
    expect(sameLinkers(a, [{ key: "libri", docs: ["A.md"], more: 0 }])).toBe(true);
    expect(sameLinkers(a, [{ key: "libri", docs: ["A.md"], more: 1 }])).toBe(false);
    expect(sameLinkers(a, [])).toBe(false);
    expect(sameLinkers(null, [])).toBe(false);
  });
});

describe("seguire «Collegata da»", () => {
  it("una risposta vecchia non sovrascrive quella nuova", async () => {
    const first = deferred<Paged<DocumentMatch>>();
    const second = deferred<Paged<DocumentMatch>>();
    const answers = [first.promise, second.promise];
    const drawn = vi.fn();
    let again!: () => void;
    const follow = followRelationLinkers(() => DUNE, () => types({ libri: "relation" }), drawn,
      { linkers: () => answers.shift()! },
      (_doc, _keys, wake) => {
        again = wake;
        return () => {};
      });
    stops.push(() => follow.stop());
    again();
    second.resolve(page(["Nuova.md"]));
    await flush();
    first.resolve(page(["Vecchia.md"]));
    await flush();
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(drawn).toHaveBeenCalledWith([{ key: "libri", docs: ["Nuova.md"], more: 0 }]);
  });

  it("un'altra nota che cambia una Relazione rilegge; un cambio del solo testo no", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => page(["A.md"]));
    const drawn = vi.fn();
    const follow = followRelationLinkers(() => DUNE, () => types({ libri: "relation" }), drawn, { linkers: read }, LINKERS_WATCH);
    stops.push(() => follow.stop());
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    forwardNotice(notice({ type: "document_changed", id: "Autori/Asimov.md", changes: { aspects: ["body"], properties: [], tags_added: [], tags_removed: [] } }));
    forwardNotice(notice({ type: "document_changed", id: "Autori/Asimov.md", changes: { aspects: ["frontmatter"], properties: ["titolo"], tags_added: [], tags_removed: [] } }));
    await vi.advanceTimersByTimeAsync(LINKERS_SETTLE_MS * 2);
    expect(read).toHaveBeenCalledTimes(1);
    // Più occasioni vicine sono una lettura sola.
    forwardNotice(notice({ type: "document_changed", id: "Autori/Asimov.md", changes: { aspects: ["frontmatter"], properties: ["libri"], tags_added: [], tags_removed: [] } }));
    forwardNotice(notice({ type: "document_renamed", from: "Autori/Herbert.md", to: "Autori/F. Herbert.md" }));
    await vi.advanceTimersByTimeAsync(LINKERS_SETTLE_MS - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("l'indice non pronto: la riga manca, e torna al segnale `documents`", async () => {
    vi.useFakeTimers();
    let ready = false;
    const drawn = vi.fn();
    const follow = followRelationLinkers(() => DUNE, () => types({ libri: "relation" }), drawn,
      { linkers: () => ready ? Promise.resolve(page(["A.md"])) : Promise.reject({ kind: "unserved" }) }, LINKERS_WATCH);
    stops.push(() => follow.stop());
    await vi.advanceTimersByTimeAsync(0);
    expect(drawn).toHaveBeenLastCalledWith([]);
    ready = true;
    emit("documents");
    await vi.advanceTimersByTimeAsync(LINKERS_SETTLE_MS);
    expect(drawn).toHaveBeenLastCalledWith([{ key: "libri", docs: ["A.md"], more: 0 }]);
  });

  it("smontato, nessun listener resta, nessun timer e nessun disegno", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => page(["A.md"]));
    const drawn = vi.fn();
    const follow = followRelationLinkers(() => DUNE, () => types({ libri: "relation" }), drawn, { linkers: read }, LINKERS_WATCH);
    await vi.advanceTimersByTimeAsync(0);
    expect(drawn).toHaveBeenCalledTimes(1);
    // Un'occasione in volo, poi lo smontaggio: il timer non scatta.
    emit("documents");
    follow.stop();
    follow.stop();
    forwardNotice(notice({ type: "batch_ended", batch: "1", changed: ["X.md"] }));
    forwardNotice(notice({ type: "document_removed", id: "X.md" }));
    emit("documents");
    follow.again();
    await vi.advanceTimersByTimeAsync(LINKERS_SETTLE_MS * 4);
    expect(read).toHaveBeenCalledTimes(1);
    expect(drawn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("quali cambi toccano «Collegata da»", () => {
    expect(changeTouchesLinkers(null, ["libri"])).toBe(true);
    expect(changeTouchesLinkers({ aspects: ["links"], properties: [] }, [])).toBe(true);
    expect(changeTouchesLinkers({ aspects: ["frontmatter"], properties: ["libri"] }, ["libri"])).toBe(true);
    expect(changeTouchesLinkers({ aspects: ["frontmatter"], properties: ["titolo"] }, ["libri"])).toBe(false);
    expect(changeTouchesLinkers({ aspects: ["body", "outline"], properties: [] }, ["libri"])).toBe(false);
  });
});
