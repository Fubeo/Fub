// @vitest-environment happy-dom
//
// Il presidio del catalogo della shell (§12.4).
//
// `strings.ts` si difende da sé per metà: `Key` è l'unione delle chiavi del
// catalogo italiano, e l'inglese è un `Record<Key, string>` — **una chiave
// dimenticata in inglese non compila**. Quella metà non ha bisogno di un test,
// e scriverglielo sarebbe scrivere un test al compilatore.
//
// Qui c'è l'altra metà, che è tutta fuori dalla portata dei tipi:
//
// 1. **Il testo fermo di `index.html`**, che nomina le chiavi dentro un
//    attributo. Per TypeScript è una stringa dentro un file che non guarda:
//    un `data-i18n="app.chiudi"` scritto male non è un errore, è un pulsante
//    che a runtime si chiama «app.chiudi».
// 2. **Gli templateArguments dei template**, che devono essere gli stessi in ogni
//    lingua. Un `{count}` diventato `{n}` traducendo non rompe niente e non lo
//    dice nessuno: la frase inglese mostra `{n}` a chi la legge, e il tipo è
//    soddisfatto perché una stringa è una stringa.
// 3. **La scala di ripiego**, che è la stessa del contratto (decisione 0040) e
//    per una ragione: due scale diverse vorrebbero dire una stringa della shell
//    e una di un provider in due lingue diverse sullo stesso schermo.
// 4. **Le chiavi morte**, che sono il modo in cui un catalogo marcisce: si
//    riscrive un pannello, la chiave resta, e la si traduce per anni.
import { afterEach, describe, expect, it, vi } from "vitest";
import html from "../../index.html?raw";
import { TOOLS_EN, TOOLS_IT } from "../editors/spatial/strings/tools";
import { applyStrings, catalog, catalogFor, catalogLanguage, expand, effectiveLanguage, plural, shownLanguage, t } from "./strings";

/// Gli attributi con cui `index.html` nomina una chiave. Lo stesso elenco sta
/// in `strings.ts`, come `CHIAVE_TEMA` sta in due posti e per la stessa
/// ragione: qui serve per **leggere l'HTML**, e importare quella tabella
/// vorrebbe dire presidiare un elenco con se stesso.
const ATTRIBUTES = ["data-i18n", "data-i18n-title", "data-i18n-placeholder", "data-i18n-label"];

const IT = catalogFor("it");
const EN = catalogFor("en");

/// `index.html` come documento, e non come testo.
///
/// La differenza non è di stile: la prima stesura di questo presidio cercava
/// `data-i18n="…">testo<` con un'espressione regolare, e ne trovava **dodici**
/// su venticinque — tutte e sole quelle in cui l'attributo era l'ultimo prima
/// del `>`. Le altre tredici (quelle con anche un `data-i18n-title`, cioè
/// quasi tutti i pulsanti) non erano presidiate, e il test passava lo stesso.
/// Un parser HTML non ha opinioni sull'ordine degli attributi.
const document = new DOMParser().parseFromString(html, "text/html");

/// Le chiavi che `index.html` nomina, con l'attributo da cui vengono: l'origine
/// serve al messaggio d'errore, che altrimenti direbbe «manca una chiave» senza
/// dire dove cercarla.
function htmlKeys(): Array<{ key: string; attribute: string }> {
  const found: Array<{ key: string; attribute: string }> = [];
  for (const attribute of ATTRIBUTES) {
    for (const el of document.querySelectorAll(`[${attribute}]`)) {
      found.push({ key: el.getAttribute(attribute)!, attribute });
    }
  }
  return found;
}

/// I nomi fra graffe di un template, come li vede `espandi`.
function templateArguments(template: string): string[] {
  return [...template.matchAll(/\{\{|\}\}|\{(\w+)\}/g)]
    .map((m) => m[1])
    .filter((n): n is string => n !== undefined)
    .sort();
}

describe("il testo fermo di index.html", () => {
  it("nomina solo chiavi che esistono", () => {
    // Il caso che questo presidio esiste per prendere: una chiave rinominata
    // nel catalogo e non nell'HTML. Non è un errore di compilazione, non è un
    // errore a runtime, ed è una parola che nell'interfaccia diventa
    // «trash.svuota» — visibile solo a chi apre quel pannello in quella lingua.
    const missing = htmlKeys().filter(({ key }) => !(key in IT));
    expect(
      missing,
      `keys nominate da index.html e assenti dal catalogo:\n${missing
        .map((m) => `  ${m.attribute}="${m.key}"`)
        .join("\n")}`,
    ).toEqual([]);
  });

  it("ne nomina abbastanza da far fallire questo presidio se il glob si rompe", () => {
    // La guardia contro il presidio che passa **a vuoto**: se un giorno
    // `?raw` restituisse la stringa vuota — è già successo coi CSS, ed è la
    // ragione del `css: true` in `vite.config.ts` — il test qui sopra
    // cercherebbe chiavi dentro zero caratteri, non ne troverebbe nessuna, e
    // direbbe che va tutto bene.
    expect(htmlKeys().length).toBeGreaterThan(30);
  });

  it("il testo scritto nell'HTML è già la lingua di ripiego", () => {
    // `applicaStringhe` gira al montaggio, non prima: ciò che si vede nel
    // frattempo — e ciò che si vede se non gira affatto — è il testo scritto a
    // mano nel file. Deve essere l'italiano del catalogo, o l'HTML è un secondo
    // catalogo che nessuno aggiorna, che è il difetto che questa voce è venuta
    // a togliere e non ad aggiungere.
    const elements = [...document.querySelectorAll("[data-i18n]")];
    for (const el of elements) {
      const key = el.getAttribute("data-i18n")!;
      expect(
        el.textContent?.trim(),
        `il testo fermo di «${key}» non è quello del catalogo italiano`,
      ).toBe(IT[key]);
    }
  });

  it("e lo stesso vale per i tre attributi", () => {
    // Un `title` scritto a mano che dice una cosa e un catalogo che ne dice
    // un'altra è la stessa divergenza, meno visibile: nessuno rilegge i
    // `title`.
    for (const [attribute, where] of [
      ["data-i18n-placeholder", "placeholder"],
      ["data-i18n-label", "aria-label"],
    ] as const) {
      for (const el of document.querySelectorAll(`[${attribute}]`)) {
        const key = el.getAttribute(attribute)!;
        const written = el.getAttribute(where);
        // L'attributo scritto a mano è **facoltativo**: `applicaStringhe` lo
        // mette lei. Ma se c'è, deve dire ciò che dice il catalogo.
        if (written === null) continue;
        expect(written, `il ${where} fermo di «${key}» non è quello del catalogo`).toBe(
          IT[key],
        );
      }
    }
  });
  it("ogni nome statico è legato a una chiave del catalogo", () => {
    const missing = [...document.querySelectorAll<HTMLElement>("[aria-label]")]
      .filter((el) => !el.hasAttribute("data-i18n-label"));
    expect(missing.map((el) => el.outerHTML)).toEqual([]);
  });
});


describe("i due cataloghi", () => {
  it("chiedono gli stessi argomenti, chiave per chiave", () => {
    // Il difetto che i tipi non vedono: `{count}` tradotto in `{n}`. La frase
    // inglese resta una stringa valida, il `Record<Key, string>` è
    // soddisfatto, e chi legge l'inglese vede `{n}` in mezzo a una frase.
    // `espandi` lascia a vista un nome senza argomento **apposta** (una frase
    // con un buco si nota), che è ciò che rende questo errore silenzioso solo
    // per chi lo ha scritto.
    for (const key of Object.keys(IT)) {
      expect(templateArguments(EN[key]!), `«${key}» chiede argomenti diversi in inglese`).toEqual(
        templateArguments(IT[key]!),
      );
    }
  });

  it("non hanno voci vuote", () => {
    // Una stringa vuota compila e non si vede: è una chiave che sparisce
    // dall'interfaccia senza lasciare traccia, che è peggio della chiave nuda.
    for (const key of Object.keys(IT)) {
      expect(IT[key]!.trim(), `«${key}» è vuota in italiano`).not.toBe("");
      expect(EN[key]!.trim(), `«${key}» è vuota in inglese`).not.toBe("");
    }
  });
  it("traducono le superfici di editing e i loro fallback", () => {
    expect(IT["surface.unavailable"]).toBe("Nessuna superficie disponibile");
    expect(EN["surface.unavailable"]).toBe("No surface available");
  });

  it("il pulsante «Massimizza» della finestra non ha il nome di un altro comando (UX-6301)", () => {
    // La finestra sta sempre in vista: un pulsante della vista con lo stesso
    // nome (lo zoom della lavagna, del PDF, del disegno) diventa due comandi
    // uguali per un lettore di schermo, e il clic per nome prende il primo.
    const languages: ReadonlyArray<readonly [string, Record<string, string>]> = [["it", { ...IT, ...TOOLS_IT }], ["en", { ...EN, ...TOOLS_EN }]];
    for (const [language, names] of languages) {
      const max = names["window.max"];
      const same = Object.entries(names).filter(([key, name]) => key !== "window.max" && name === max).map(([key]) => key);
      expect(same, `«${max}» in ${language}`).toEqual([]);
    }
  });

  it("una chiave sta in una sola parte del catalogo italiano", () => {
    // `IT` monta le parti con lo spread: una chiave in due parti varrebbe
    // quella della seconda, in silenzio.
    const parts = import.meta.glob<Record<string, Record<string, string>>>("./catalog-it-*.ts", { eager: true });
    expect(Object.keys(parts).length, "le parti del catalogo").toBeGreaterThan(1);
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [file, module] of Object.entries(parts)) {
      for (const part of Object.values(module)) {
        for (const key of Object.keys(part)) {
          if (seen.has(key)) twice.push(`${key}: ${seen.get(key)} e ${file}`);
          seen.set(key, file);
        }
      }
    }
    expect(twice).toEqual([]);
  });
});

describe("la scala di ripiego, che è quella del contratto", () => {
  it("`it-IT` scende a `it`", () => {
    // La lingua regionale non ha un catalogo suo e non deve averne bisogno:
    // scende alla lingua, che è il primo gradino della 0040.
    expect(catalogFor("it-IT")).toBe(catalogFor("it"));
    expect(catalogFor("en-GB")).toBe(catalogFor("en"));
    // Anche con l'underscore, che è come lo scrive un locale POSIX
    // (`it_IT.UTF-8`) — la stessa tolleranza che `HostEnv::user_locale` ha
    // dall'altro lato.
    expect(catalogFor("it_IT")).toBe(catalogFor("it"));
  });

  it("una lingua che non c'è scende al ripiego, che è l'italiano", () => {
    // Non all'inglese: il ripiego è la lingua in cui la shell è **scritta**, ed
    // è l'unica di cui si sappia che è completa per costruzione.
    expect(catalogFor("de")).toBe(IT);
    expect(catalogFor("ja-JP")).toBe(IT);
    expect(catalogFor("")).toBe(IT);
  });

  it("la lingua del catalogo è quella con cui si legge il testo", () => {
    // È la lingua giusta per `lang`: un sistema in tedesco legge l'italiano
    // del ripiego, e lo deve leggere con la voce italiana.
    expect(catalogLanguage("de-DE")).toBe("it");
    expect(catalogLanguage("en_GB")).toBe("en");
    expect(catalogLanguage("IT")).toBe("it");
  });

  it("un conteggio sceglie la forma singolare o plurale della lingua", () => {
    expect(plural(1, "vault.partial.one", "vault.partial")).toContain("Una nota");
    expect(plural(3, "vault.partial.one", "vault.partial")).toContain("3 note");
    expect(plural(0, "vault.partial.one", "vault.partial")).toContain("0 note");
  });

  it("l'ultimo gradino è la chiave nuda, ed è brutto apposta", () => {
    // La ragione sta nella 0040: una chiave mancante deve essere **visibile e
    // cercabile**, non plausibile. Una stringa vuota o un ripiego inventato
    // sarebbero entrambi «non è successo niente».
    expect(t("non.esiste" as never)).toBe("non.esiste");
  });

  it("una chiave che esiste solo in italiano non sparisce nelle altre lingue", () => {
    // Non può succedere per costruzione (il tipo lo vieta), ma `t` non se ne
    // fida: legge il catalogo della lingua, poi quello italiano, poi la chiave.
    // È il gradino che regge il giorno in cui una lingua arriverà da un file
    // dati invece che da questo modulo.
    expect(t("app.close")).toBe("Chiudi");
  });
});

describe("i nomi fra graffe", () => {
  it("si sostituiscono con l'argomento che si chiama così", () => {
    expect(expand("Note: {count}", { count: 3 })).toBe("Note: 3");
    expect(expand("{a} e {b}", { a: "x", b: "y" })).toBe("x e y");
  });

  it("una graffa raddoppiata è letterale", () => {
    // Serve a poter scrivere del JSON in un messaggio — `{{"chiave": valore}}`
    // — che è esattamente ciò che un errore di configurazione deve poter dire.
    expect(expand("{{\"chiave\": {valore}}}", { "valore": 1 })).toBe('{"chiave": 1}');
  });

  it("un nome senza argomento resta a vista", () => {
    // La regola meno ovvia delle due, ed è la stessa del motore del contratto:
    // una frase con un buco si nota, una frase a cui manca una parola no. Chi
    // sbaglia il nome di un argomento deve vederlo, non leggere una frase che
    // suona bene e dice una cosa in meno.
    expect(expand("Note: {count}", {})).toBe("Note: {count}");
    expect(expand("{a} e {b}", { a: "x" })).toBe("x e {b}");
  });

  it("un argomento che non compare nel template non compare nemmeno nel testo", () => {
    expect(expand("fermo", { count: 3 })).toBe("fermo");
  });

  it("un motivo che ha già il suo punto non ne fa uscire due", () => {
    const said = (reason: string) => t("windows.local_error", { reason });
    expect(said("il disco è pieno.")).toBe("Il tuo testo è ancora in questa finestra: il disco è pieno.");
    expect(said("il disco è pieno")).toBe("Il tuo testo è ancora in questa finestra: il disco è pieno.");
    // Vale anche per i cataloghi che arrivano dopo, e a metà della frase.
    const late = catalog({ "a.b": "No: {reason}. Riprova.", "a.file": "{name}.svg" }, { en: { "a.b": "No: {reason}. Retry.", "a.file": "{name}.svg" } });
    expect(late.t("a.b", { reason: "non si legge." })).toBe("No: non si legge. Riprova.");
    // Il punto di un'estensione non chiude niente, e resta.
    expect(late.t("a.file", { name: "S.p.A." })).toBe("S.p.A..svg");
  });

  it("chi chiama `t` con la chiave scritta deve passare i nomi del modello", () => {
    // I due cataloghi concordano fra loro (sopra), ma è il punto di chiamata
    // che sbagliava: `{ name, reason }` a un modello che chiedeva `{nome}` e
    // `{motivo}`. Il controllo è del compilatore (`npm run typecheck`); qui
    // resta la prova che la forma sbagliata non compila.
    // @ts-expect-error: il modello nomina `{name}` e `{reason}`.
    expect(t("explorer.bad_name", { nome: "a", motivo: "b" })).toContain("{name}");
    expect(t("explorer.bad_name", { name: "a", reason: "b" })).not.toContain("{");
  });
});

describe("un catalogo che arriva quando serve", () => {
  // Il catalogo di una parte del client caricata con un `import()`: chiavi
  // sue, ma la lingua, la scala e le regole della shell. Due lingue diverse
  // sullo stesso schermo sono il difetto che la scala comune evita.
  const PROVA = {
    "prova.nome": "Ciao, {name}",
    "prova.una": "Una prova",
    "prova.altre": "{count} prove",
  } as const;
  const prova = catalog(PROVA, { en: { "prova.nome": "Hello, {name}", "prova.una": "One test", "prova.altre": "{count} tests" } });

  afterEach(() => {
    // La lingua del banco, come la fissa `test-setup.ts`.
    vi.stubGlobal("navigator", { language: "it-IT" });
  });

  it("parla la lingua della shell, e la segue quando cambia", () => {
    expect(prova.t("prova.nome", { name: "Ada" })).toBe("Ciao, Ada");
    vi.stubGlobal("navigator", { language: "en-GB" });
    expect(prova.t("prova.nome", { name: "Ada" })).toBe("Hello, Ada");
    expect(prova.plural(3, "prova.una", "prova.altre")).toBe("3 tests");
    vi.stubGlobal("navigator", { language: "de-DE" });
    expect(prova.t("prova.nome", { name: "Ada" })).toBe("Ciao, Ada");
  });

  it("scende per la stessa scala", () => {
    expect(prova.catalogFor("en-GB")).toBe(prova.catalogFor("en"));
    expect(prova.catalogFor("it_IT")).toBe(PROVA);
    expect(prova.catalogFor("ja")).toBe(PROVA);
  });

  it("sceglie il plurale della lingua", () => {
    expect(prova.plural(1, "prova.una", "prova.altre")).toBe("Una prova");
    expect(prova.plural(0, "prova.una", "prova.altre")).toBe("0 prove");
  });

  it("ripiega sull'italiano, e poi sulla chiave nuda", () => {
    const monco = catalog(PROVA, { en: {} as never });
    vi.stubGlobal("navigator", { language: "en" });
    expect(monco.t("prova.una")).toBe("Una prova");
    expect(monco.t("non.esiste" as never)).toBe("non.esiste");
  });

  it("chiede i nomi del modello, come `t`", () => {
    // @ts-expect-error: il modello nomina `{name}`.
    expect(prova.t("prova.nome", { nome: "Ada" })).toBe("Ciao, {name}");
    // @ts-expect-error: senza argomenti il modello resta con il buco.
    expect(prova.t("prova.nome")).toBe("Ciao, {name}");
  });
});

describe("quale lingua vale", () => {
  it("una scelta esplicita vince sul sistema", () => {
    expect(effectiveLanguage("en", "it-IT")).toBe("en");
    expect(effectiveLanguage("it", "en-US")).toBe("it");
  });

  it("la stringa vuota è «come il sistema», che è il default dello schema", () => {
    expect(effectiveLanguage("", "en-US")).toBe("en-US");
    expect(effectiveLanguage("   ", "en-US")).toBe("en-US");
  });

  it("qualunque cosa che non sia una stringa è «come il sistema»", () => {
    // Gemella della regola del tema, e per la stessa ragione: un
    // `settings.json` scritto a mano non deve poter spegnere le stringhe.
    for (const strange of [null, undefined, 3, {}, [], true]) {
      expect(effectiveLanguage(strange, "it-IT")).toBe("it-IT");
    }
  });
});

describe("la lingua data a Intl", () => {
  it("un tag del catalogo resta com'è, e una lingua senza catalogo cade sul suo", () => {
    expect(shownLanguage("it-IT")).toBe("it-IT");
    expect(shownLanguage("en")).toBe("en");
    expect(shownLanguage("fr-FR")).toBe("it");
  });

  it("la forma POSIX diventa un tag che Intl accetta", () => {
    // «it_IT» passato com'era faceva lanciare `RangeError` a ogni data e
    // numero formattato della shell.
    expect(() => new Intl.NumberFormat("it_IT")).toThrow(RangeError);
    for (const [posix, tag] of [["it_IT", "it-IT"], ["en_us", "en-US"], ["it_IT.UTF-8", "it-IT"], ["de_DE@euro", "it"], ["en_GB@euro", "en-GB"]]) {
      expect(shownLanguage(posix!)).toBe(tag);
      expect(() => new Intl.NumberFormat(shownLanguage(posix!)).format(1.5)).not.toThrow();
    }
  });

  it("un tag che non si salva cade sulla lingua del catalogo", () => {
    expect(shownLanguage("it-!!")).toBe("it");
    expect(shownLanguage("en__US")).toBe("en");
  });
});

describe("il testo fermo si riempie", () => {
  it("nei quattro attributi, e ognuno nel posto suo", () => {
    // Quattro nomi e non un mini-linguaggio dentro un attributo: un pulsante ha
    // un testo **e** un `title`, e un campo ha un segnaposto **e** un nome
    // accessibile.
    const root = document.createElement("div");
    root.innerHTML = `
      <button data-i18n="app.close" data-i18n-title="app.close">xxx</button>
      <input data-i18n-placeholder="search.placeholder" data-i18n-label="search.hint" />
    `;
    applyStrings(root);

    const button = root.querySelector("button")!;
    expect(button.textContent).toBe("Chiudi");
    expect(button.getAttribute("title")).toBeNull();
    expect(button.getAttribute("data-i18n-title")).toBe("app.close");

    const field = root.querySelector("input")!;
    expect(field.getAttribute("placeholder")).toBe("Cerca nel vault…");
    expect(field.getAttribute("aria-label")).toBe("Cerca nel vault");
    expect(globalThis.document.documentElement.lang).toBe("it-IT");
  });

  it("e lascia in pace ciò che non ha chiesto niente", () => {
    const root = document.createElement("div");
    root.innerHTML = `<span title="mio">intatto</span>`;
    applyStrings(root);
    expect(root.querySelector("span")!.textContent).toBe("intatto");
    expect(root.querySelector("span")!.getAttribute("title")).toBe("mio");
  });
});
