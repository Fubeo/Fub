// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createTextEngine } from "../../engine";
import { PLACEHOLDER, ProofClient, sharedProofCache, type ProofPorts } from "../../../core/proof";
import { createMarkdownProfile } from "./profile";
import { markdownGrammar } from "./grammar";
import { extractProse, frontmatterLanguage, locate, markdownProof, proofTheme } from "./proof";
import { parsed, parsedView } from "./test-support";

/// Uno stato con l'albero completo e già consegnato (`parsed`).
function state(doc: string): EditorState {
  return parsed(EditorState.create({ doc, extensions: markdown({ base: markdownGrammar }) }));
}

function prose(doc: string): string[] {
  const s = state(doc);
  return extractProse(s, [{ from: 0, to: s.doc.length }]).map((segment) => segment.text);
}

describe("extractProse", () => {
  it("tiene la prosa di titoli, paragrafi, voci, caselle, citazioni e celle", () => {
    expect(prose([
      "# Il titolo",
      "",
      "Un paragrafo",
      "su due righe.",
      "",
      "- una voce",
      "- [ ] una casella",
      "",
      "> una citazione",
      "> che continua",
      "",
      "| uno | due |",
      "|---|---|",
      "| tre | quattro |",
    ].join("\n"))).toEqual([
      "Il titolo",
      "Un paragrafo\nsu due righe.",
      "una voce",
      "una casella",
      "una citazione\nche continua",
      "uno", "due", "tre", "quattro",
    ]);
  });

  it("segna come voci d'elenco i paragrafi delle voci e i compiti, non gli altri", () => {
    const s = state([
      "Un paragrafo",
      "",
      "- primo punto",
      "  - sotto punto",
      "",
      "1. uno",
      "",
      "- [ ] attività da fare",
      "",
      "> una citazione",
      "",
      "- voce",
      "",
      "  > citazione nella voce",
    ].join("\n"));
    const marked = extractProse(s, [{ from: 0, to: s.doc.length }]).map((segment) => [segment.text, segment.listItem === true]);
    expect(marked).toEqual([
      ["Un paragrafo", false],
      ["primo punto", true],
      ["sotto punto", true],
      ["uno", true],
      ["attività da fare", true],
      ["una citazione", false],
      ["voce", true],
      ["citazione nella voce", false],
    ]);
  });

  it("toglie il markup e lascia intera la parola che racchiude", () => {
    expect(prose("Una **parola** in _corsivo_, ~~barrata~~ e ==evidenziata==.")).toEqual([
      "Una parola in corsivo, barrata e evidenziata.",
    ]);
    expect(prose("Un [link](https://esempio.it \"titolo\") qui.")).toEqual(["Un link qui."]);
  });

  it("mette un segnaposto dove non c'è prosa", () => {
    const o = PLACEHOLDER;
    expect(prose("Vedi [[Nota|alias]], #tag, `codice`, $x^2$, <b>html</b> e https://fub.app ora.")).toEqual([
      `Vedi ${o}, ${o}, ${o}, ${o}, ${o}html${o} e ${o} ora.`,
    ]);
    expect(prose("Una nota[^1] e un commento %%nascosto%% qui. ^blocco")).toEqual([
      `Una nota${o} e un commento ${o} qui.`,
    ]);
  });

  it("una parentesi dentro il codice non spezza il segnaposto del codice", () => {
    const o = PLACEHOLDER;
    expect(prose("Scrivi `uno [[Nota]] speling` e `x[^1] y` qui.")).toEqual([`Scrivi ${o} e ${o} qui.`]);
  });

  it("una parentesi a cavallo di un codice o di un'immagine non porta via la prosa", () => {
    const o = PLACEHOLDER;
    expect(prose("Scrivi `[[a` speling `]]` qui.")).toEqual([`Scrivi ${o} speling ${o} qui.`]);
    expect(prose("Vedi ![[Nota]](speling.png) qui.")).toEqual([`Vedi ${o} qui.`]);
    expect(prose("Vedi [[A &amp; B]] qui.")).toEqual([`Vedi ${o} qui.`]);
  });

  it("non legge codice, frontmatter e definizioni di riferimento", () => {
    expect(prose([
      "---",
      "title: speling",
      "lang: it",
      "---",
      "",
      "```js",
      "const speling = 1;",
      "```",
      "",
      "    codice rientrato",
      "",
      "[ref]: https://esempio.it",
      "",
      "Solo questo.",
    ].join("\n"))).toEqual(["Solo questo."]);
  });

  it("legge il testo di una nota a piè di pagina, non la sua etichetta", () => {
    expect(prose("Testo[^a].\n\n[^a]: La nota vera.")).toEqual([`Testo${PLACEHOLDER}.`, "La nota vera."]);
  });

  it("una formula è un segnaposto, comunque sia scritta", () => {
    const o = PLACEHOLDER;
    expect(prose("Prima.\n\n$$\n\\text{speling} x\n$$\n\nDopo.")).toEqual(["Prima.", "Dopo."]);
    for (const formula of ["$$speling x$$", "$a_1 speling b_1$", "$\\{ speling \\}$", "$a *speling* b$", "$a\nspeling$"]) {
      expect(prose(`Vale ${formula} qui.`), formula).toEqual([`Vale ${o} qui.`]);
    }
    expect(prose("| a |\n|---|\n| $x \\| speling$ |")).toEqual(["a"]);
    expect(prose("Costa $5 e $6 in tutto.")).toEqual(["Costa $5 e $6 in tutto."]);
  });

  it("un commento è un segnaposto anche su più righe e con altro dentro", () => {
    const o = PLACEHOLDER;
    expect(prose("Un %%commento **con** speling%% qui.")).toEqual([`Un ${o} qui.`]);
    expect(prose("Un %%commento\nsu due speling%% qui.")).toEqual([`Un ${o} qui.`]);
  });

  it("di una discussione legge il passo, non il messaggio", () => {
    const doc = "Un {==pasò==}{>>messaggio speling<<} qui.";
    expect(prose(doc)).toEqual(["Un pasò qui."]);
    const s = state(doc);
    const [segment] = extractProse(s, [{ from: 0, to: doc.length }]);
    expect(locate(segment!, 3, 7)).toMatchObject({ from: 6, to: 10 });
  });

  it("non legge il tipo di un riquadro né la casella di uno stato personale", () => {
    expect(prose("> [!warning] Titolo\n> Corpo.")).toEqual(["Titolo\nCorpo."]);
    expect(prose("> [!warning]- Titolo\n> Corpo.")).toEqual(["Titolo\nCorpo."]);
    expect(prose("> [!warning]\n> Corpo.")).toEqual(["Corpo."]);
    expect(prose("- [/] in corso\n- [-] tolto")).toEqual(["in corso", "tolto"]);
  });

  it("una nota in riga non si attacca alla parola che la porta", () => {
    expect(prose("Una parola^[nota qui] e altro.")).toEqual(["Una parola (nota qui) e altro."]);
  });

  it("pedici e apici non portano i loro segni", () => {
    expect(prose("Un H~2~O e x^2^.")).toEqual(["Un H2O e x2."]);
  });

  it("scrive il carattere di un escape senza la barra", () => {
    expect(prose("Un \\*asterisco\\* letterale.")).toEqual(["Un *asterisco* letterale."]);
  });
});

describe("locate", () => {
  const doc = "Una **parola** sbagliata 😀 qui";
  const s = state(doc);
  const [segment] = extractProse(s, [{ from: 0, to: doc.length }]);

  it("riporta esatto ciò che sta dentro un tratto copiato", () => {
    const start = segment.text.indexOf("sbagliata");
    const where = locate(segment, start, start + "sbagliata".length)!;
    expect(where.exact).toBe(true);
    expect(doc.slice(where.from, where.to)).toBe("sbagliata");
    const after = segment.text.indexOf("qui");
    expect(doc.slice(locate(segment, after, after + 3)!.from, locate(segment, after, after + 3)!.to)).toBe("qui");
  });

  it("mostra ma non rende correggibile ciò che attraversa il markup", () => {
    const start = segment.text.indexOf("Una");
    const where = locate(segment, start, segment.text.indexOf("parola") + 6)!;
    expect(where.exact).toBe(false);
    expect(doc.slice(where.from, where.to)).toBe("Una **parola");
  });

  it("non riporta un intervallo vuoto o fuori dal segmento", () => {
    expect(locate(segment, 3, 3)).toBeNull();
    expect(locate(segment, 0, segment.text.length + 5)).toBeNull();
  });
});

describe("frontmatterLanguage", () => {
  it("legge `lang` dal frontmatter", () => {
    expect(frontmatterLanguage(state("---\nlang: en-GB\n---\nTesto"))).toBe("en-GB");
    expect(frontmatterLanguage(state("---\ntitle: x\n---\nTesto"))).toBeNull();
    expect(frontmatterLanguage(state("lang: en\n"))).toBeNull();
  });

  it("scrive la lingua come la vuole `Intl`: «it_IT» diventa «it-IT»", () => {
    expect(frontmatterLanguage(state("---\nlang: it_IT\n---\nTesto"))).toBe("it-IT");
    expect(frontmatterLanguage(state("---\nlanguage: \"pt_BR\"\n---\nTesto"))).toBe("pt-BR");
  });
});

/// Un host che segna «speling» con il suggerimento «spelling».
function ports(overrides: Partial<ProofPorts> = {}): ProofPorts {
  const encoder = new TextEncoder();
  return {
    queryIndex: async (query) => {
      if (query.kind !== "custom") throw new Error("query inattesa");
      const q = query.query as { segments: string[]; language: string };
      return {
        kind: "custom",
        value: {
          language: { code: q.language, spelling: true, grammar: true, missing_dictionary: null },
          segments: q.segments.map((segment) => {
            const out = [];
            for (let at = segment.indexOf("speling"); at >= 0; at = segment.indexOf("speling", at + 1)) {
              const start = encoder.encode(segment.slice(0, at)).length;
              out.push({ start, end: start + 7, kind: "spelling", message: "Parola sconosciuta", suggestions: ["spelling"] });
            }
            return out;
          }),
        },
      };
    },
    invokeCommand: vi.fn(async () => ({ notify: "aggiunta" })),
    settings: async () => [{
      spec: { key: "proof.language", label: "", description: "", group: "", scope: "vault" },
      value: "auto",
      source: "default",
    }] as never,
    interfaceLanguage: () => "it",
    watch: () => () => {},
    ...overrides,
  };
}

/// `slowParser`: durante l'apertura ogni lettura dell'orologio salta 25 ms,
/// così il budget di 20 ms del parser finisce dopo un solo passo, come su una
/// macchina carica, e l'albero consegnato copre solo l'inizio.
function mount(text: string, client: ProofClient, options: { slowParser?: boolean } = {}) {
  vi.useFakeTimers();
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const changes = vi.fn();
  const profile = createMarkdownProfile({
    callbacks: { openWikilink: () => {}, searchTag: () => {}, mountRendered: () => () => {} } as never,
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  profile.setProof([markdownProof({ client }), proofTheme]);
  const engine = createTextEngine(parent, {
    onChange: changes,
    onSelectionChange: () => {},
    extensions: () => profile.extensions(),
  });
  let clock = Date.now();
  const slow = options.slowParser ? vi.spyOn(Date, "now").mockImplementation(() => (clock += 25)) : null;
  engine.setDoc(text);
  slow?.mockRestore();
  const view = EditorView.findFromDOM(parent)!;
  // Senza `slowParser` l'albero completo arriva alla vista prima del test,
  // come quando il parser in sottofondo ha già finito.
  if (!options.slowParser) parsedView(view);
  return { engine, view, changes, parent };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await vi.advanceTimersByTimeAsync(500);
  }
}

function diagnostics(view: EditorView): Diagnostic[] {
  const out: Diagnostic[] = [];
  forEachDiagnostic(view.state, (diagnostic, from, to) => out.push({ ...diagnostic, from, to }));
  return out;
}

describe("markdownProof", () => {
  // La cache dei segmenti è dell'app: ogni prova parte da vuota.
  beforeEach(() => sharedProofCache.clear());

  it("segna una parola e la corregge come una battuta annullabile", async () => {
    const client = new ProofClient(ports());
    const { engine, view, changes } = mount("Un **testo** con 😀 speling qui.", client);
    await settle();
    const [found] = diagnostics(view);
    expect(view.state.sliceDoc(found.from, found.to)).toBe("speling");
    expect(found.actions?.map((action) => action.name)).toEqual(["spelling", "Aggiungi al dizionario", "Ignora"]);

    changes.mockClear();
    found.actions![0].apply(view, found.from, found.to);
    expect(engine.getDoc()).toBe("Un **testo** con 😀 spelling qui.");
    expect(changes).toHaveBeenCalledTimes(1);
    undo(view);
    expect(engine.getDoc()).toBe("Un **testo** con 😀 speling qui.");
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("non chiede la maiuscola alla prima parola di una voce d'elenco", async () => {
    // Un host che fa come la route: la prima parola minuscola è un rilievo
    // di grammatica, tranne nei segmenti che la richiesta dice voci.
    const client = new ProofClient(ports({
      queryIndex: async (query) => {
        if (query.kind !== "custom") throw new Error("query inattesa");
        const q = query.query as { segments: string[]; language: string; list_items?: number[] };
        const lists = new Set(q.list_items ?? []);
        return {
          kind: "custom",
          value: {
            language: { code: q.language, spelling: false, grammar: true, missing_dictionary: "it_IT" },
            segments: q.segments.map((segment, at) => {
              const first = /^\p{Ll}\p{L}*/u.exec(segment);
              if (!first || lists.has(at)) return [];
              return [{ start: 0, end: new TextEncoder().encode(first[0]).length, kind: "grammar", message: "Maiuscola a inizio frase", suggestions: [] }];
            }),
          },
        };
      },
    }));
    const { engine, view } = mount("minuscolo qui.\n\n- primo punto\n- [ ] attività da fare\n1. uno", client);
    await settle();
    expect(diagnostics(view).map((found) => view.state.sliceDoc(found.from, found.to))).toEqual(["minuscolo"]);
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("non sostituisce un testo cambiato sotto un'azione rimasta aperta", async () => {
    const client = new ProofClient(ports());
    const { engine, view } = mount("Uno speling.", client);
    await settle();
    const [found] = diagnostics(view);
    view.dispatch({ changes: { from: found.from, to: found.to, insert: "spelinx" } });
    found.actions![0].apply(view, found.from, found.to);
    expect(engine.getDoc()).toBe("Uno spelinx.");
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("aggiunge al dizionario con il comando e toglie subito il segno", async () => {
    const p = ports();
    const client = new ProofClient(p);
    const { engine, view } = mount("Uno speling e un altro speling.", client);
    await settle();
    expect(diagnostics(view)).toHaveLength(2);
    const [found] = diagnostics(view);
    found.actions!.find((action) => action.name === "Aggiungi al dizionario")!.apply(view, found.from, found.to);
    await settle();
    expect(p.invokeCommand).toHaveBeenCalledWith("proof.word.add", { word: "speling" });
    expect(diagnostics(view)).toHaveLength(0);
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("una parola che il dizionario non prende torna segnata", async () => {
    const p = ports({ invokeCommand: vi.fn(async () => { throw new Error("disco pieno"); }) });
    const client = new ProofClient(p);
    const { engine, view } = mount("Uno speling.", client);
    await settle();
    const [found] = diagnostics(view);
    found.actions!.find((action) => action.name === "Aggiungi al dizionario")!.apply(view, found.from, found.to);
    await settle();
    expect(p.invokeCommand).toHaveBeenCalled();
    expect(diagnostics(view)).toHaveLength(1);
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("non offre correzioni in sola lettura", async () => {
    const client = new ProofClient(ports());
    const { engine, view } = mount("Uno speling.", client);
    engine.setReadOnly(true);
    await settle();
    const [found] = diagnostics(view);
    expect(found.actions?.map((action) => action.name)).toEqual(["Aggiungi al dizionario", "Ignora"]);
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("senza la feature non segna niente e l'editor scrive come prima", async () => {
    const client = new ProofClient(ports({
      queryIndex: async () => {
        throw { kind: "unserved", message: "namespace non montato" };
      },
    }));
    const { engine, view, changes } = mount("Uno speling.", client);
    await settle();
    expect(diagnostics(view)).toHaveLength(0);
    view.dispatch({ changes: { from: 0, insert: "Ancora " }, userEvent: "input" });
    expect(engine.getDoc()).toBe("Ancora Uno speling.");
    expect(changes).toHaveBeenCalled();
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("controlla anche la prosa che il parser raggiunge dopo l'apertura", async () => {
    // Su una macchina carica il parser si ferma presto: all'apertura l'albero
    // copre solo l'inizio, e il resto arriva dal parser in sottofondo.
    const client = new ProofClient(ports());
    const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragrafo ${i} corretto.`);
    const text = ["Uno speling.", ...paragraphs, "Ultimo speling."].join("\n\n");
    const { engine, view } = mount(text, client, { slowParser: true });
    expect(syntaxTree(view.state).length, "l'albero consegnato all'apertura deve essere a metà").toBeLessThan(text.length);
    await settle();
    expect(syntaxTree(view.state).length).toBe(text.length);
    expect(diagnostics(view).map((found) => found.from)).toEqual([text.indexOf("speling"), text.lastIndexOf("speling")]);
    engine.destroy();
    client.dispose();
    vi.useRealTimers();
  });

  it("smette di chiedere quando la superficie è distrutta", async () => {
    const queryIndex = vi.fn(ports().queryIndex);
    const client = new ProofClient(ports({ queryIndex }));
    const { engine } = mount("Uno speling.", client);
    engine.destroy();
    await settle();
    expect(queryIndex).not.toHaveBeenCalled();
    client.dispose();
    vi.useRealTimers();
  });

  it("rimontata sulla stessa nota segna senza richiedere niente", async () => {
    const text = "Primo paragrafo con speling.\n\nSecondo paragrafo pulito.";
    const queryIndex = vi.fn(ports().queryIndex);
    const first = new ProofClient(ports({ queryIndex }));
    const a = mount(text, first);
    await settle();
    expect(diagnostics(a.view)).toHaveLength(1);
    expect(queryIndex).toHaveBeenCalledTimes(1);
    a.engine.destroy();
    first.dispose();
    vi.useRealTimers();

    const second = new ProofClient(ports({ queryIndex }));
    const b = mount(text, second);
    await settle();
    expect(diagnostics(b.view)).toHaveLength(1);
    expect(queryIndex).toHaveBeenCalledTimes(1);
    b.engine.destroy();
    second.dispose();
    vi.useRealTimers();
  });
});
