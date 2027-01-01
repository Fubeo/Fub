import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IndexQuery, IndexResult, SettingEntry, SettingValue } from "../../host/contract";
import { ProofCache, ProofClient, primaryLanguage, proofLanguage, sharedProofCache, utf8ToUtf16, type ProofPorts } from "./proof";

function entry(key: string, value: SettingValue): SettingEntry {
  return {
    spec: { key, label: key, description: "", group: "", scope: "vault" } as SettingEntry["spec"],
    value,
    source: "default" as SettingEntry["source"],
  };
}

const SETTINGS = [
  entry("proof.language", "auto"),
  entry("proof.grammar", true),
  entry("proof.ignore-uppercase", true),
  entry("proof.ignore-numbers", false),
  entry("proof.words", ["fubvault"]),
];

type Check = {
  language: string;
  segments: string[];
  words: string[];
  options: Record<string, boolean>;
  list_items?: number[];
};

/// Un host che risponde come la route: segna ogni «speling», in byte.
function host(overrides: Partial<ProofPorts> = {}) {
  const checks: Check[] = [];
  let changed: (() => void) | null = null;
  const ports: ProofPorts = {
    queryIndex: vi.fn(async (query: IndexQuery): Promise<IndexResult> => {
      if (query.kind !== "custom") throw new Error("query inattesa");
      const q = query.query as Check;
      checks.push(q);
      const encoder = new TextEncoder();
      return {
        kind: "custom",
        value: {
          language: { code: q.language, spelling: true, grammar: true, missing_dictionary: null },
          segments: q.segments.map((segment) => {
            const at = segment.indexOf("speling");
            if (at < 0) return [];
            const start = encoder.encode(segment.slice(0, at)).length;
            return [{ start, end: start + 7, kind: "spelling", message: "Spelling", suggestions: ["spelling"] }];
          }),
        },
      };
    }),
    invokeCommand: vi.fn(async () => ({ notify: "aggiunta" })),
    settings: vi.fn(async () => SETTINGS),
    interfaceLanguage: () => "it",
    watch: (listener) => {
      changed = listener;
      return () => {
        changed = null;
      };
    },
    ...overrides,
  };
  return { ports, checks, change: () => changed?.() };
}

describe("utf8ToUtf16", () => {
  it("conta due unità per un carattere fuori dal piano base e un byte per l'ASCII", () => {
    const text = "é😀a";
    // é = 2 byte, 😀 = 4 byte e 2 unità, a = 1 byte.
    expect(utf8ToUtf16(text, [0, 2, 6, 7])).toEqual([0, 1, 3, 4]);
    expect(utf8ToUtf16(text, [7, 0])).toEqual([4, 0]);
  });

  it("porta un offset dentro un carattere al confine successivo", () => {
    expect(utf8ToUtf16("é", [1])).toEqual([1]);
  });
});

describe("proofLanguage", () => {
  it("tiene la regione e normalizza il separatore", () => {
    expect(proofLanguage("en-AU")).toBe("en-AU");
    expect(proofLanguage(" ES_419 ")).toBe("es-419");
    expect(proofLanguage("it")).toBe("it");
    expect(proofLanguage("sr-Latn-RS")).toBe("sr-Latn-RS");
  });

  it("lascia fuori estensioni e varianti, che il motore rifiuta oltre i 35 caratteri", () => {
    expect(proofLanguage("en-Latn-US-u-ca-gregory-kf-upper-kn-true")).toBe("en-Latn-US");
    expect(proofLanguage("de-DE-1996")).toBe("de-DE");
    expect(proofLanguage("en-x-private")).toBe("en");
    expect(proofLanguage("non una lingua")).toBeNull();
    expect(proofLanguage(undefined)).toBeNull();
  });
});

describe("primaryLanguage", () => {
  it("riduce un tag al codice primario e rifiuta ciò che non lo è", () => {
    expect(primaryLanguage("it-IT")).toBe("it");
    expect(primaryLanguage("pt_BR")).toBe("pt");
    expect(primaryLanguage("non una lingua")).toBeNull();
    expect(primaryLanguage(null)).toBeNull();
  });
});

describe("ProofClient", () => {
  // La cache dei segmenti è dell'app: ogni prova parte da vuota.
  beforeEach(() => sharedProofCache.clear());

  it("chiede con le impostazioni del vault e risponde in unità UTF-16", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    const result = await client.check(["Perché 😀 speling"]);
    expect(checks[0]).toMatchObject({
      language: "it",
      words: ["fubvault"],
      options: { grammar: true, ignore_uppercase: true, ignore_numbers: false, ignore_internet: true },
    });
    const issue = result!.segments[0][0];
    expect("Perché 😀 speling".slice(issue.start, issue.end)).toBe("speling");
    client.dispose();
  });

  it("segue la lingua dichiarata dal documento prima di quella delle impostazioni", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    await client.check(["testo"], "en-GB");
    await client.check(["testo"], "es_MX");
    // La regione arriva al motore: la grafia britannica, il dizionario `es_MX`.
    expect(checks.map((check) => check.language)).toEqual(["en-GB", "es-MX"]);
    client.dispose();
  });

  it("dice quali segmenti sono voci d'elenco, con gli indici della richiesta", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    await client.check(["primo punto", "Un paragrafo.", "due"], null, [true, false, true]);
    expect(checks[0].list_items).toEqual([0, 2]);
    // Senza voci il campo non c'è: la richiesta resta quella di prima.
    await client.check(["Un altro paragrafo."]);
    expect(checks[1]).not.toHaveProperty("list_items");
    // La stessa frase come voce e come paragrafo sono due domande diverse.
    await client.check(["primo punto", "Un paragrafo."], null, [false, true]);
    expect(checks[2].segments).toEqual(["primo punto", "Un paragrafo."]);
    expect(checks[2].list_items).toEqual([1]);
    client.dispose();
  });

  it("non richiede un segmento già controllato", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    await client.check(["uno speling", "due"]);
    await client.check(["uno speling", "tre"]);
    expect(checks.map((check) => check.segments)).toEqual([["uno speling", "due"], ["tre"]]);
    client.dispose();
  });

  it("dimentica tutto quando la configurazione cambia e avvisa chi segue", async () => {
    const { ports, checks, change } = host();
    const client = new ProofClient(ports);
    const listener = vi.fn();
    client.onChange(listener);
    await client.check(["uno"]);
    change();
    expect(listener).toHaveBeenCalledTimes(1);
    await client.check(["uno"]);
    expect(checks).toHaveLength(2);
    expect(ports.settings).toHaveBeenCalledTimes(2);
    client.dispose();
  });

  it("scarta una risposta arrivata dopo un cambio di configurazione", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = host();
    const { ports, change } = host({
      queryIndex: async (query) => {
        await gate;
        return base.ports.queryIndex(query);
      },
    });
    const client = new ProofClient(ports);
    const pending = client.check(["uno speling"]);
    await Promise.resolve();
    await Promise.resolve();
    change();
    release();
    expect(await pending).toBeNull();
    client.dispose();
  });

  it("tace senza la feature e non lancia", async () => {
    const queryIndex = vi.fn(async () => {
      throw { kind: "unserved", message: "namespace non montato" };
    });
    const { ports } = host({ queryIndex });
    const client = new ProofClient(ports);
    expect(await client.check(["uno"])).toBeNull();
    expect(await client.check(["due"])).toBeNull();
    expect(queryIndex).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("tace quando il vault non ha le impostazioni del correttore", async () => {
    const { ports, checks } = host({ settings: async () => [] });
    const client = new ProofClient(ports);
    expect(await client.check(["uno"])).toBeNull();
    expect(checks).toHaveLength(0);
    client.dispose();
  });

  it("una lettura fallita delle impostazioni non lo spegne: la domanda dopo ci riprova", async () => {
    let broken = true;
    const { ports, checks } = host({
      settings: async () => {
        if (broken) throw new Error("canale interrotto");
        return [...SETTINGS];
      },
    });
    const client = new ProofClient(ports);
    expect(await client.check(["uno"])).toBeNull();
    broken = false;
    expect(await client.check(["uno"])).not.toBeNull();
    expect(checks).toHaveLength(1);
    client.dispose();
  });

  it("spezza le richieste entro i limiti della route", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    const segments = Array.from({ length: 600 }, (_, i) => `parola ${i}`);
    const result = await client.check(segments);
    expect(checks.map((check) => check.segments.length)).toEqual([512, 88]);
    expect(result!.segments).toHaveLength(600);
    client.dispose();
  });

  it("non chiede un segmento oltre il limite e lo risponde senza rilievi", async () => {
    const { ports, checks } = host();
    const client = new ProofClient(ports);
    const huge = "speling ".repeat(9000);
    const result = await client.check([huge, "corto"]);
    expect(checks[0].segments).toEqual(["corto"]);
    expect(result!.segments[0]).toEqual([]);
    client.dispose();
  });

  it("aggiunge una parola con il comando della feature", async () => {
    const { ports } = host();
    const client = new ProofClient(ports);
    expect(await client.addWord("Fubvault")).toBe("aggiunta");
    expect(ports.invokeCommand).toHaveBeenCalledWith("proof.word.add", { word: "Fubvault" });
    client.dispose();
  });

  it("smette di seguire la configurazione quando è chiuso", async () => {
    const { ports, change } = host();
    const client = new ProofClient(ports);
    const listener = vi.fn();
    client.onChange(listener);
    client.dispose();
    change();
    expect(listener).not.toHaveBeenCalled();
    expect(await client.check(["uno"])).toBeNull();
  });
});

describe("la cache condivisa", () => {
  beforeEach(() => sharedProofCache.clear());

  it("un secondo client non richiede i segmenti che un altro ha già controllato", async () => {
    const { ports, checks } = host();
    const first = new ProofClient(ports);
    await first.check(["uno speling", "due"]);
    first.dispose();
    const second = new ProofClient(ports);
    const result = await second.check(["uno speling", "due", "tre"]);
    expect(checks.map((check) => check.segments)).toEqual([["uno speling", "due"], ["tre"]]);
    expect(result!.segments[0]).toHaveLength(1);
    expect(result!.language).toMatchObject({ code: "it", spelling: true });
    const third = new ProofClient(ports);
    expect((await third.check(["uno speling", "due", "tre"]))!.language.spelling).toBe(true);
    expect(checks).toHaveLength(2);
    second.dispose();
    third.dispose();
  });

  it("non ricorda una risposta senza il dizionario della lingua", async () => {
    let missing: string | null = "it_IT";
    const base = host();
    const { ports } = host({
      queryIndex: async (query) => {
        const response = await base.ports.queryIndex(query);
        const value = (response as { value: unknown }).value as { language: { missing_dictionary: string | null } };
        value.language.missing_dictionary = missing;
        return response;
      },
    });
    const first = new ProofClient(ports);
    expect((await first.check(["uno speling"]))!.language.missingDictionary).toBe("it_IT");
    first.dispose();
    // Il dizionario arriva senza avvisi: la superficie rimontata richiede.
    missing = null;
    const second = new ProofClient(ports);
    expect((await second.check(["uno speling"]))!.language.missingDictionary).toBeNull();
    second.dispose();
    expect(base.checks).toHaveLength(2);
    // Con il dizionario presente la terza montatura non richiede più.
    const third = new ProofClient(ports);
    const result = await third.check(["uno speling"]);
    expect(result!.language.missingDictionary).toBeNull();
    expect(result!.segments[0]).toHaveLength(1);
    expect(base.checks).toHaveLength(2);
    third.dispose();
  });

  it("dice una volta sola, per tutte le superfici, che manca il dizionario della lingua (IMP-615)", async () => {
    const cache = new ProofCache();
    const told: string[] = [];
    let missing: string | null = "it_IT";
    const base = host();
    const { ports, change } = host({
      queryIndex: async (query) => {
        const response = await base.ports.queryIndex(query);
        const value = (response as { value: unknown }).value as { language: { missing_dictionary: string | null } };
        value.language.missing_dictionary = missing;
        return response;
      },
      missingDictionary: (dictionary, language) => told.push(`${dictionary} ${language}`),
    });
    const first = new ProofClient(ports, cache);
    await first.check(["uno speling"]);
    await first.check(["due"]);
    // Una seconda superficie, e un'impostazione cambiata che svuota la cache.
    const second = new ProofClient(ports, cache);
    change();
    await second.check(["tre"]);
    expect(told).toEqual(["it_IT it"]);
    // Un altro dizionario mancante si dice anche lui; uno presente no.
    missing = "pt_BR";
    await second.check(["quattro"], "pt-BR");
    missing = null;
    await second.check(["cinque"], "en");
    expect(told).toEqual(["it_IT it", "pt_BR pt-BR"]);
    first.dispose();
    second.dispose();
  });

  it("chiudere un client non svuota la cache degli altri", async () => {
    const { ports, checks } = host();
    const first = new ProofClient(ports);
    const second = new ProofClient(ports);
    await first.check(["uno"]);
    first.dispose();
    await second.check(["uno"]);
    expect(checks).toHaveLength(1);
    second.dispose();
  });

  it("richiede con un'altra configurazione o un'altra lingua", async () => {
    const cache = new ProofCache();
    const a = host();
    const b = host({ settings: async () => [...SETTINGS.slice(0, 4), entry("proof.words", ["altra"])] });
    const c = host({ settings: async () => [entry("proof.grammar", false), ...SETTINGS.slice(2)] });
    const first = new ProofClient(a.ports, cache);
    await first.check(["uno"]);
    await first.check(["uno"], "en");
    expect(a.checks.map((check) => check.language)).toEqual(["it", "en"]);
    const second = new ProofClient(b.ports, cache);
    await second.check(["uno"]);
    expect(b.checks).toHaveLength(1);
    const third = new ProofClient(c.ports, cache);
    await third.check(["uno"]);
    expect(c.checks).toHaveLength(1);
    for (const client of [first, second, third]) client.dispose();
  });

  it("un avviso di configurazione la svuota per tutti", async () => {
    const cache = new ProofCache();
    const a = host();
    const b = host();
    const first = new ProofClient(a.ports, cache);
    const second = new ProofClient(b.ports, cache);
    await first.check(["uno"]);
    a.change();
    expect(cache.size).toBe(0);
    await second.check(["uno"]);
    expect(b.checks).toHaveLength(1);
    first.dispose();
    second.dispose();
  });

  it("non ricorda un risultato partito prima di un cambio di configurazione", async () => {
    const cache = new ProofCache();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = host();
    let asked = false;
    const slow = host({
      queryIndex: async (query) => {
        asked = true;
        await gate;
        return base.ports.queryIndex(query);
      },
    });
    const first = new ProofClient(slow.ports, cache);
    const pending = first.check(["uno speling"]);
    // La richiesta è in volo quando arriva l'avviso.
    await vi.waitFor(() => expect(asked).toBe(true));
    // L'avviso arriva a un altro client: la cache cambia epoca per tutti.
    const other = host();
    const second = new ProofClient(other.ports, cache);
    other.change();
    release();
    expect(await pending).toBeNull();
    expect(cache.size).toBe(0);
    await second.check(["uno speling"]);
    expect(other.checks).toHaveLength(1);
    first.dispose();
    second.dispose();
  });

  it("rispetta il tetto dei segmenti dimenticando i meno usati", async () => {
    const cache = new ProofCache(3);
    const { ports, checks } = host();
    const client = new ProofClient(ports, cache);
    await client.check(["a", "b", "c"]);
    await client.check(["a"]);
    const result = await client.check(["d speling", "e"]);
    expect(cache.size).toBe(3);
    expect(result!.segments[0]).toHaveLength(1);
    await client.check(["a", "e"]);
    expect(checks.map((check) => check.segments)).toEqual([["a", "b", "c"], ["d speling", "e"]]);
    await client.check(["b"]);
    expect(checks).toHaveLength(3);
    client.dispose();
  });

  it("risponde intero anche quando i segmenti superano il tetto", async () => {
    const cache = new ProofCache(2);
    const { ports } = host();
    const client = new ProofClient(ports, cache);
    const result = await client.check(["uno speling", "due", "tre speling", "quattro"]);
    expect(result!.segments.map((issues) => issues.length)).toEqual([1, 0, 1, 0]);
    expect(cache.size).toBe(2);
    client.dispose();
  });

  it("rispetta il tetto del testo", async () => {
    const cache = new ProofCache(100, 10);
    const { ports, checks } = host();
    const client = new ProofClient(ports, cache);
    await client.check(["abcd", "efgh", "ijkl", "troppo lungo per il tetto"]);
    await client.check(["efgh", "ijkl"]);
    expect(checks).toHaveLength(1);
    expect(cache.size).toBe(2);
    client.dispose();
  });

  it("dimentica i segmenti della configurazione più vecchia oltre il tetto", async () => {
    const cache = new ProofCache(100, 1000, 2);
    const { ports, checks } = host();
    const client = new ProofClient(ports, cache);
    await client.check(["uno"], "it");
    await client.check(["uno"], "en");
    await client.check(["uno"], "pt");
    expect(cache.size).toBe(2);
    await client.check(["uno"], "en");
    await client.check(["uno"], "it");
    expect(checks.map((check) => check.language)).toEqual(["it", "en", "pt", "it"]);
    client.dispose();
  });
});

describe("ProofClient.languageSupport", () => {
  it("dice che alla lingua di serie manca il dizionario, con una check senza segmenti", async () => {
    const base = host();
    const { ports } = host({
      queryIndex: async (query) => {
        const response = await base.ports.queryIndex(query);
        const value = (response as { value: { language: Record<string, unknown> } }).value;
        Object.assign(value.language, { spelling: false, missing_dictionary: "it_IT" });
        return response;
      },
      missingDictionary: () => {
        throw new Error("lo stato non è un avviso");
      },
    });
    const client = new ProofClient(ports);
    // `auto` segue la lingua dell'interfaccia.
    expect(await client.languageSupport()).toEqual({ code: "it", spelling: false, grammar: true, missingDictionary: "it_IT" });
    expect(base.checks).toEqual([expect.objectContaining({ language: "it", segments: [], words: [] })]);
    client.dispose();
  });

  it("col dizionario presente non segnala niente", async () => {
    const { ports } = host();
    const client = new ProofClient(ports);
    expect((await client.languageSupport())?.missingDictionary).toBeNull();
    client.dispose();
  });

  it("senza la feature o senza le impostazioni torna null", async () => {
    const unserved = new ProofClient(host({ queryIndex: async () => Promise.reject({ kind: "unserved", message: "no" }) }).ports);
    expect(await unserved.languageSupport()).toBeNull();
    unserved.dispose();
    const bare = host({ settings: async () => [] });
    const client = new ProofClient(bare.ports);
    expect(await client.languageSupport()).toBeNull();
    expect(bare.checks).toHaveLength(0);
    client.dispose();
  });
});
