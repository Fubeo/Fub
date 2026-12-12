// Il pavimento del moto della scocca (§29.1): le durate e le curve che il
// foglio dichiara, e la pelle che le spende senza inventarne.
//
// Il moto è parte del foglio — non della struttura, non della pelle — e sta
// in **entrambi** i gemelli col medesimo valore. La ragione è la stessa del
// presidio della struttura (`struttura.test.ts`) e del contrasto
// (`contrast.test.ts`): i token stanno scritti in un file, e il confronto è
// aritmetica su stringhe, non rendering. Qui il DOM non serve affatto, e non
// lo si monta: tre file si leggono col `?raw` di Vite e si interrogano.
//
// # Cosa presidia questo banco
//
// Otto token — cinque durate e tre curve — e il loro esatto valore, identico
// nei due fogli. La gemellatura del moto vale come quella della scala: una durata
// che divergesse fra scuro e chiaro sarebbe la duplicazione che diverge. La
// pelle, poi, li consuma e non li dichiara: un `--nome:` nel chrome vorrebbe
// dire che il moto ha una seconda scala, fuori dal foglio, e un tema di terzi
// che la ridefinisse ne troverebbe due in gara. Lo stesso divieto della pelle
// sui token di colore, e per la stessa ragione. Le molle no: le legge
// `src/moto/spring.ts`, e il loro presidio sta lì.
//
// # Ciò che il moto non è
//
// Un loop infinito è decorazione, non moto: la scocca non respira, il brand
// non ruota, un pallino non pulsa. L'unica eccezione è il lavoro in corso, che
// non sa quando finisce: una barra indeterminata, una tela che si carica. Chi scrive non deve vedere la pagina che
// si muove da sola: dentro il foglio vivono le transizioni del prototipo, ma
// le righe, la selezione e il margine restano `none` (`skin/motion.css`,
// provato su stili calcolati da `sheet-motion.test.ts`). Entrata e uscita delle
// superfici sovrane passano dallo stesso attributo; `[hidden]` arriva soltanto
// dopo l'uscita, e il moto ridotto resta immediato nella struttura.
//
// # Lime non è più un fascio
//
// Il fascio di terzi è stato rimosso: la cartella `terzi/lime` non esiste più,
// e nessun foglio di serie dichiara al suo nome. Ma il nome è stato lì, e un
// token o un keyframe che lo riprendesse — un `--lime-a`, un `@keyframes
// lime` — sarebbe il ritorno di ciò che si è tolto. Il banco lo cerca nei
// due fogli e nella pelle, e se lo trova è rosso: non per astio, ma perché la
// rimozione è una promessa, e la promessa si conta a ogni giro.
import { describe, expect, it } from "vitest";

import dark from "./scrittoio/sheet-dark.css?raw";
import light from "./scrittoio/sheet-light.css?raw";
import skin from "./scrittoio/skin.css?raw";

/// Gli otto token del moto: cinque durate e tre curve. È un elenco chiuso, e
/// un token di moto che non è qui non è moto — è debito. I valori attesi sono
/// il contratto (§5 del piano: 90, 140, 220, 360 ms, e 560 solo per le
/// scene): se il foglio ne dichiara uno diverso, è il foglio che deve cedere,
/// non il banco ad adattarsi.
const MOTION = {
  "duration-state": "90ms",
  "duration-fast": "140ms",
  "duration-med": "220ms",
  "duration-slow": "360ms",
  "duration-scene": "560ms",
  ease: "cubic-bezier(0.25, 0.1, 0.25, 1)",
  "ease-out": "cubic-bezier(0.22, 1, 0.36, 1)",
  "ease-in": "cubic-bezier(0.32, 0, 0.67, 0)",
} as const;

const MOTION_TOKEN = Object.keys(MOTION) as readonly (keyof typeof MOTION)[];

/// La durata delle scene è delle coreografie di `src/moto/`, non della pelle:
/// è dichiarata perché una pelle di terzi possa allinearsi, non per essere
/// spesa da quella di serie. Lo stesso vale per la curva d'uscita: le uscite
/// della shell passano da `exitGhost` con la curva di `moto`, e l'ultima regola
/// della pelle che la spendeva (il gesso della presentazione) se n'è andata
/// col livello Standard (decisione 0231).
const SPENT_BY_SKIN = MOTION_TOKEN.filter((name) => name !== "duration-scene" && name !== "ease-in");

/// Il corpo di un blocco `selettore { … }` di primo livello, coi commenti già
/// tolti: senza toglierli, un `--token: valore;` citato dentro una spiegazione
/// entrerebbe nella tavolozza come se fosse dichiarato. È lo stesso modo di
/// parsare di `struttura.test.ts` e `contrast.test.ts`.
function block(css: string, selector: string): string {
  const closed = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`^${closed}\\s*\\{([\\s\\S]*?)\\n\\}`, "m").exec(css);
  if (!found) throw new Error(`«${selector}» non è un blocco del file`);
  return found[1]!;
}

/// I token dichiarati in un corpo, come mappa `name → value` (valore grezzo,
/// spazi ai bordi tolti). È la stessa regex di `struttura.test.ts`: niente di
/// nuovo da mantenere.
function parseTokens(body: string): Record<string, string> {
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}

/// I token dichiarati in `:root` di un file, coi commenti già tolti.
function palette(file: string): Record<string, string> {
  const withoutComments = file.replace(/\/\*[\s\S]*?\*\//g, "");
  return parseTokens(block(withoutComments, ":root"));
}

/// La pelle coi commenti già tolti: le stringhe citate in una spiegazione
/// («niente infinite») non devono far rosso il banco. Lo stesso principio
/// della dichiarazione dei token: si contano fuori dai commenti.
const SKIN = skin.replace(/\/\*[\s\S]*?\*\//g, "");

const DARK = palette(dark);
const LIGHT = palette(light);

describe("gli otto token di moto esistono in entrambi i fogli, valori identici", () => {
  it("dichiarano ciascuno il valore atteso, in scuro e in chiaro", () => {
    // La gemellatura del moto vale come quella della scala: una durata o una
    // curva che divergesse fra i due fogli è la duplicazione che diverge. Il
    // valore atteso è il contratto: se il foglio ne dichiara uno diverso, è
    // il foglio che cede.
    const divergent = MOTION_TOKEN.filter((n) => {
      const s = DARK[n];
      const c = LIGHT[n];
      return s === undefined || c === undefined || s !== c || s !== MOTION[n];
    }).map((n) => {
      const s = DARK[n] ?? "<mancante>";
      const c = LIGHT[n] ?? "<mancante>";
      const expected = MOTION[n];
      return `${n}: scuro=${s} chiaro=${c} atteso=${expected}`;
    });
    expect(
      divergent,
      "gli otto token di moto stanno in entrambi i fogli col medesimo valore, " +
        "e il valore è quello del contratto: una durata che diverge è la " +
        "duplicazione che diverge",
    ).toEqual([]);
  });
});

describe("la pelle spende tutti i token di moto", () => {
  it("per ogni nome, la pelle contiene var(--<nome>)", () => {
    // Un token dichiarato e non speso è debito: la pelle lo consuma, non lo
    // dichiara, e un token che nessuno legge è una promessa non mantenuta.
    const unspent = SPENT_BY_SKIN.filter((n) => !SKIN.includes(`var(--${n})`));
    expect(
      unspent,
      "la pelle spende ogni token di moto: un `var(--duration-slow)` che non " +
        "c'è è una durata che il chrome non usa, cioè debito",
    ).toEqual([]);
  });
});

describe("la pelle non dichiara token", () => {
  it("non contiene nessuna riga di dichiarazione `--name:`", () => {
    // La pelle consume i ruoli del foglio e non li dichiara. Una dichiarazione
    // qui vorrebbe dire che il chrome porta una scala di moto propria, fuori
    // dal foglio, e un tema di terzi che la ridefinisse ne troverbbe due in
    // gara. Si cercano le dichiarazioni fuori dai commenti: una riga di
    // assegnazione a un custom property citata in una spiegazione non conta.
    // È lo stesso divieto della pelle sui token di colore (`struttura.test.ts`),
    // e per la stessa ragione.
    // `^\s*--` e non `--` in mezzo alla riga: un **modificatore BEM** e un
    // custom property si scrivono con gli stessi due caratteri, e
    // `.win-ctrl--close:hover {` letto come testo è indistinguibile da una
    // dichiarazione `--close: …`. Un selettore comincia con `.`, `#`, `[` o un
    // tag; una dichiarazione comincia con i due trattini. La differenza è dove
    // stanno nella riga, e finché nessuno aveva scritto un modificatore seguito
    // da una pseudo-classe il presidio passava per fortuna (§31.4).
    //
    // Ciò che resta ammesso è **ripuntare** un ruolo su un altro dentro una
    // superficie (`--bg: var(--sheet)` sulla tela del grafo, il cui pittore
    // legge `--bg`): nessun valore nuovo, nessuna scala propria.
    const declarations = [...SKIN.matchAll(/^[ \t]*--([\w-]+)\s*:\s*([^;]+);/gm)]
      .filter((m) => !/^var\(--[\w-]+\)$/.test(m[2]!.trim()))
      .map((m) => m[1]!);
    expect(
      declarations,
      "la pelle dichiara zero token, di moto come di colore: un `--name:` " +
        "qui vorrebbe dire che il chrome porta una scala propria",
    ).toEqual([]);
  });
});

describe("niente moto infinito, salvo il lavoro in corso", () => {
  it("un `infinite` sta solo su una regola di lavoro in corso", () => {
    // Si cerca fuori dai commenti: un commento che dica «niente infinite» non
    // deve far rosso il banco. Ogni regola che gira all'infinito deve dire nel
    // selettore che c'è un lavoro che non sa quando finisce.
    //
    // Una sola eccezione, nominata per intero: il taglio della tabella in Live
    // (`skin/tabella.css`, il prototipo `.tg-cut`). Il tratteggio che gira dice
    // che il taglio aspetta di essere incollato, come in ogni foglio di
    // calcolo, e smette con lui: a taglio chiuso il riquadro è `hidden`, e col
    // moto ridotto sta fermo.
    //
    // E il cursore disegnato dell'editor dei documenti (`skin/docx.css`,
    // `.dx-caret`): sta al posto del cursore di sistema, che lampeggia, e
    // sparisce quando l'editor perde il fuoco. Nessun altro selettore entra da
    // questa porta.
    //
    // E le due scene dell'anteprima delle impostazioni che mostrano proprio
    // quei due moti (`skin/settings-anteprima-scene.css`): il cursore che
    // lampeggia («Cursore che lampeggia») e il segno sulle celle copiate (il
    // tratteggio che pulsa). Girano solo mentre la voce li accende, dentro un
    // riquadro di prova, e col moto ridotto stanno fermi.
    const exceptions = new Set([
      ".cm-editor .cm-content .tb-grid .tb-cut",
      ".dx-caret",
      '.sc-pe[data-blink="on"] .pe-caret',
      '.sc-gx[data-mark="pulse"] .gx-copy, .sc-gx[data-mark="dash-pulse"] .gx-copy',
    ]);
    const looping = [...SKIN.matchAll(/([^{}]+)\{[^{}]*\binfinite\b[^{}]*\}/g)].map((m) => m[1]!.trim());
    expect(looping.length, "il presidio legge davvero le regole").toBeGreaterThan(0);
    expect(
      looping.filter((selector) => !/\[aria-busy="true"\]|:indeterminate/.test(selector) && !exceptions.has(selector)),
      "un loop infinito è decorazione, non moto: è ammesso solo dove un lavoro " +
        "è in corso (`[aria-busy=\"true\"]`, `:indeterminate`)",
    ).toEqual([]);
  });
});

describe("niente keyframe lime", () => {
  it("la pelle non dichiara @keyframes lime né usa nomi lime-", () => {
    // Lime non è più un fascio: se un keyframe o un nome col suo nome
    // ricomparisse, è il ritorno di ciò che si è tolto, ed è rosso. Lo si
    // cerca nella pelle — il foglio lo presidia il caso seguente — e lo si
    // cerca fuori dai commenti.
    expect(
      SKIN,
      "la pelle non contiene `@keyframes lime` né un nome `lime-`: il fascio " +
        "di terzi è rimosso, e il suo nome non deve tornare",
    ).not.toMatch(/@keyframes\s+lime\b|--lime-|lime-/);
  });
});

describe("hard-stop dell'editor", () => {
  it("la pelle ferma il moto su .cm-editor con animation: none", () => {
    // La scrittura sta ferma: le righe, la selezione e il margine di
    // `.cm-editor` hanno `none`. Chi scrive non deve vedere la pagina che si
    // muove da sola sotto le proprie mani. Basta che il file includa entrambe
    // le stringhe: il banco non ricostruisce la regola, ne presidia la
    // presenza; gli stili calcolati li prova `sheet-motion.test.ts`.
    expect(
      SKIN,
      "la pelle contiene `.cm-editor`: l'editor è il confine del moto",
    ).toContain(".cm-editor");
    expect(
      SKIN,
      "la pelle contiene `animation: none`: lì il moto si ferma, e la " +
        "scrittura non si anima",
    ).toContain("animation: none");
  });
});

describe("le superfici entrano ed escono con `moto`, non con la pelle", () => {
  it("la pelle non dichiara i fotogrammi d'entrata e d'uscita né lo stato che li guidava", () => {
    // Un moto solo: menu, modali, pannelli e avvisi passano da `ui/motion.ts`
    // e `src/moto`. Un `@keyframes fub-enter-*` o una regola su
    // `data-shell-motion` sarebbe una seconda coreografia, che non sente il
    // livello del moto e non si interrompe.
    expect(SKIN).not.toMatch(/@keyframes\s+fub-(enter|exit)-/);
    expect(SKIN).not.toContain("data-shell-motion");
  });
});

describe("niente fascio lime nei fogli di serie", () => {
  it("i fogli non dichiarano --lime-a né --duration-live", () => {
    // Il fascio di terzi è stato rimosso, e i suoi token con esso. Un
    // `--lime-a` in un foglio di serie sarebbe il ritorno di un colore che
    // non appartiene alla pelle di serie; un `--duration-live` sarebbe una
    // durata che il contratto non ha, e che nessuno spende. Entrambi sono
    // debito, e debito fuori contratto. Lo si cerca nel testo intero dei due
    // fogli, non solo nel `:root`: una regola che li usasse è già debito.
    const withoutCommentsDark = dark.replace(/\/\*[\s\S]*?\*\//g, "");
    const withoutCommentsLight = light.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(
      withoutCommentsDark,
      "il foglio scuro non dichiara `--lime-a`: il colore del fascio di " +
        "terzi non appartiene alla pelle di serie",
    ).not.toMatch(/--lime-a\b/);
    expect(
      withoutCommentsLight,
      "il foglio chiaro non dichiara `--lime-a`: il colore del fascio di " +
        "terzi non appartiene alla pelle di serie",
    ).not.toMatch(/--lime-a\b/);
    expect(
      withoutCommentsDark,
      "il foglio scuro non dichiara `--duration-live`: il contratto del " +
        "moto non ha quella durata, e nessuno la spende",
    ).not.toMatch(/--duration-live\b/);
    expect(
      withoutCommentsLight,
      "il foglio chiaro non dichiara `--duration-live`: il contratto del " +
        "moto non ha quella durata, e nessuno la spende",
    ).not.toMatch(/--duration-live\b/);
  });
});