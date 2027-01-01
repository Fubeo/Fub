// @vitest-environment happy-dom
//
// **La domanda sui conflitti, posta ai due registri insieme.**
//
// `commands.test.ts` la faceva già — `expect(conflitti(allCommands()))
// .toHaveLength(0)` — ma in un banco `allCommands()` vede solo il registry
// della shell: le spec del kernel arrivano a runtime da `list_commands`, e nei
// test `state.commandSpecs` è vuoto. Il presidio era verde perché guardava metà
// dei dati, ed è per questo che `Mod-Shift-f` ha potuto essere dichiarato da
// tutte e due le parti (0081).
//
// Qui i due registri arrivano da due sorgenti che non hanno bisogno dell'app
// accesa: gli accordi del kernel dalla fixture generata da `command_keys.rs`,
// quelli della shell da `SHELL_KEYS` — la tabella che esiste apposta perché i
// pannelli che dichiarano i comandi non si possono importare in un banco senza
// un `document`.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editorKeymap } from "../editors/text/test-support";
import kernelKeys from "../__fixtures__/command-keys.json";
import { obsidianKeymap, markdownKeymap } from "../editors/text/profiles/markdown/commands";
import { CANVAS_COMMANDS } from "../editors/canvas/chrome/commands";
import { RICH_CHORDS } from "../editors/documenti/bar/chords";
import { normalize, registerShellCommand, resetShellCommands, type CommandEntry } from "./commands";
import { conflictMessage, conflicts, keybindingIssues, shadowedPrefixes } from "./key-conflicts";
import { mountKeyboard } from "./keyboard";
import { trapFocus } from "./a11y";
import { state } from "../state/store";
import { openLifetime, type Lifetime } from "./lifetime";
import { SHELL_KEYS } from "./shell-keys.generated";

/// Una voce come la vedono `conflitti` e la tastiera. Titolo e descrizione sono
/// l'id perché qui non si legge testo: si contano accordi, e un id dice meglio
/// di un titolo tradotto **chi** sta litigando quando il test diventa rosso.
function entry(id: string, binding: string | null): CommandEntry {
  return { id, title: id, description: id, layer: "global", binding, declared: binding, spec: null, run: null };
}

/// Tutti i comandi che questa app spedisce, da tutti e due i registri.
function allRegisteredCommands(): CommandEntry[] {
  const fromKernel = Object.entries(kernelKeys as Record<string, string | null>).map(([id, k]) =>
    entry(id, k),
  );
  const fromShell = Object.entries(SHELL_KEYS as Record<string, string | null>).map(([id, k]) =>
    entry(id, k),
  );
  return [...fromKernel, ...fromShell];
}

describe("gli accordi dei due registri, guardati insieme", () => {
  it("nessuna scorciatoia è dichiarata due volte", () => {
    const groups = conflicts(allRegisteredCommands());
    // Il messaggio nomina i contendenti: chi rompe questo test vuole sapere
    // *con chi* ha litigato, non che ha litigato.
    expect(groups.map((g) => `${g[0]!.binding}: ${g.map((e) => e.id).join(" + ")}`)).toEqual([]);
  });

  it("di fabbrica nessun avviso all'avvio e nessuno nella scheda «Scorciatoie»", () => {
    // Anche `Mod-/` e `Mod-Shift-7`, che si battono uguali, sarebbero un
    // conflitto. Il grafo dichiara il suo accordo dal componente (`graph.rs`),
    // fuori dalla fixture del kernel.
    const all = [...allRegisteredCommands(), entry("graph.open", "Mod-Shift-g")];
    expect(conflictMessage(all)).toBeNull();
    expect(keybindingIssues(all)).toEqual([]);
  });

  it("gli editor si battono come la shell solo dove è scritto qui", () => {
    // Gli accordi di un editor non stanno nel registro, e non danno avvisi. Qui
    // si contano quelli che si scrivono diversi e su una tastiera italiana o
    // americana si battono uguali: «=» italiano è Maiusc+0.
    const editors = {
      note: markdownKeymap.map((b) => [b.key!, b.key!] as const),
      documenti: Object.entries(RICH_CHORDS),
      lavagna: CANVAS_COMMANDS.flatMap((c) => c.keys.map((key) => [c.id, key] as const)),
    };
    const found = Object.entries(editors).flatMap(([name, chords]) =>
      conflicts([...allRegisteredCommands(), ...chords.map(([id, key]) => entry(`${name}:${id}`, key))])
        .filter((group) => new Set(group.map((one) => normalize(one.binding!))).size > 1)
        .map((group) => group.map((one) => one.id).join(" + ")));
    expect(found).toEqual(["shell.zoom.in + documenti:rich.superscript + documenti:rich.subscript"]);
  });

  it("nessun id sta in tutti e due i registri", () => {
    // Due comandi omonimi non sarebbero un conflitto di tasti ma qualcosa di
    // peggio: la palette ne mostrerebbe due uguali e la tastiera ne
    // eseguirebbe uno solo, scelto dall'ordine di `allCommands`.
    const kernel = new Set(Object.keys(kernelKeys));
    expect(Object.keys(SHELL_KEYS).filter((id) => kernel.has(id))).toEqual([]);
  });

  // Il test del test: due tabelle vuote non litigherebbero mai, e un presidio
  // che non può fallire è peggio di nessun presidio. Se domani qualcuno
  // spostasse gli accordi altrove lasciando qui due elenchi senza tasti, il
  // primo caso resterebbe verde a vuoto — questi due lo impediscono.
  it("i due registri contengono davvero degli accordi", () => {
    const withChord = (o: object) => Object.values(o).filter((v) => v !== null).length;
    expect(withChord(kernelKeys)).toBeGreaterThan(0);
    expect(withChord(SHELL_KEYS)).toBeGreaterThan(5);
  });

  it("nessuna scorciatoia è il prefisso di un'altra", () => {
    // La domanda che la 0081 non poteva porsi, perché una scorciatoia era un
    // accordo solo e due accordi diversi non si possono contenere. Con le
    // sequenze (§18.2) si possono: `Mod-k` e `Mod-k d` non litigano per
    // `conflicts` — non sono lo stesso accordo — e però il secondo non si preme
    // mai, perché il primo vince e parte subito. È lo stesso genere di guasto
    // di `Mod-Shift-f` dichiarato due volte: invisibile a ogni banco che guardi
    // un registro per volta.
    const darkened = shadowedPrefixes(allRegisteredCommands());
    expect(
      darkened.map((o) => `${o.short.id} («${o.short.binding}») copre ${o.long.map((e) => e.id).join(" + ")}`),
    ).toEqual([]);
  });

  it("gli accordi dichiarati sono accordi che questa shell onora", () => {
    // `normalize` risponde `null` a una combinazione senza modificatori, e la
    // tastiera la ignora per non rubare una lettera a chi scrive: un comando
    // che dichiarasse `f` non avrebbe scorciatoia e non lo direbbe a nessuno.
    for (const [id, k] of [...Object.entries(kernelKeys), ...Object.entries(SHELL_KEYS)]) {
      if (k === null) continue;
      expect(normalize(k as string), `${id} dichiara "${k}"`).not.toBeNull();
    }
  });
});

// **Il terzo insieme di accordi: quelli montati dentro l'editor** (§26.2).
//
// I registri dichiarati e CodeMirror condividono ancora un accordo. Il banco
// statico li nomina; a runtime non serve duplicare questa lista: popup e keymap
// locali elaborano l'evento per primi e `mountKeyboard` rispetta il loro
// `defaultPrevented`. Se il gestore locale rifiuta il gesto, la shell resta
// libera di provarlo secondo i propri layer.
//
// # La forma letterale non è quella che si cerca
//
// La terza collisione non si trova con `grep 'Mod-Shift-\\'` dentro
// `node_modules`: in `@codemirror/commands` è scritta `Shift-Mod-\`. È lo stesso
// accordo — CodeMirror normalizza l'ordine dei modificatori, e `normalize` di
// qua fa lo stesso — e cercarla alla lettera porta a concludere che non esista.
// È la ragione per cui questo banco confronta **forme canoniche** e non stringhe.

/// Gli accordi che `basicSetup` monta, ricostruiti dalle sette keymap che lo
/// compongono, più `indentWithTab` che `editor.ts` aggiunge accanto.
///
/// È una ricostruzione e va detto: `editor.ts` importa `basicSetup` dal pacchetto
/// `codemirror`, che è un'estensione opaca, e da un'estensione non si estrae un
/// elenco di tasti. Se un giorno quel pacchetto cambiasse composizione, questo
/// elenco resterebbe indietro senza dirlo — è il solo punto in cui questo banco
/// crede a qualcosa invece di misurarlo.
const KEYMAP_EDITOR = editorKeymap;

/// Una collisione nota: la forma canonica, chi la dichiara nei due registri, e
/// il comando dell'editor che se la prende comunque.
type CollisionPair = readonly [canonicalChord: string, declared: string, editor: string];

/// Quelle che ci sono, e nessun'altra. `Mod-Shift-\\` (split in basso) e
/// `Mod-Shift-l` (Live) non hanno più accordo: dentro l'editor vinceva sempre
/// CodeMirror. Chi ne aggiunge una la vede qui.
const KNOWN_COLLISIONS: readonly CollisionPair[] = [
  // `Ctrl+F` era quella che scattava due volte davvero, ed è la prova che
  // l'evento risale: il pannello di CodeMirror e l'overlay della shell si
  // aprivano insieme. Da 0156 a runtime non scattano più entrambi: decide il
  // fuoco, e dentro l'editor vince l'editor.
  ["mod-f", "shell.doc.search", "openSearchPanel"],
  // Indietro e avanti come nei browser: fuori dall'editor (esplora, lettura,
  // toolbar) cambiano nota, dentro l'editor restano il salto di sintassi.
  ["alt-arrowleft", "shell.pane.back", "cursorSyntaxLeft"],
  ["alt-arrowright", "shell.pane.forward", "cursorSyntaxRight"],
  // Solo a barra di ricerca aperta: chiusa, il tasto passa al grafo.
  ["mod-shift-g", "graph.open", "run"],
];

/// Gli accordi dei due registri dichiarati, in forma canonica, con chi li porta.
function declared(): Map<string, string> {
  const for_chord = new Map<string, string>();
  for (const [id, k] of [...Object.entries(kernelKeys), ...Object.entries(SHELL_KEYS), ["graph.open", "Mod-Shift-g"]]) {
    const canonicalChord = k === null ? null : normalize(k as string);
    if (canonicalChord) for_chord.set(canonicalChord, id);
  }
  return for_chord;
}

/// Come si scrive una collisione quando il banco diventa rosso: chi, con chi, su
/// che cosa. Un elenco di accordi non basterebbe — la domanda che si fa chi
/// legge è *chi sta litigando*.
function formatCollision([canonicalChord, declared, editor]: CollisionPair): string {
  return `${canonicalChord}: ${declared} e ${editor}`;
}

describe("il terzo insieme: gli accordi che l'editor monta", () => {
  it("collide con i due registri dichiarati solo dove è scritto qui", () => {
    const known = declared();
    const found = new Set<string>();
    for (const b of KEYMAP_EDITOR) {
      // `linux` prima di `key`: una keymap di CodeMirror può dichiarare la
      // variante per piattaforma, e la CI gira su Linux come la maggior parte di
      // chi sviluppa. È la stessa scelta con cui la voce ha contato.
      const key = b.linux ?? b.key ?? "";
      // `shift` è un secondo accordo della stessa riga, con Maiuscole.
      for (const [chord, run] of [[key, b.run], [b.shift ? `Shift-${key}` : "", b.shift]] as const) {
        const canonicalChord = normalize(chord);
        const declared = canonicalChord ? known.get(canonicalChord) : undefined;
        if (canonicalChord && declared) {
          found.add(formatCollision([canonicalChord, declared, run?.name ?? "(anonimo)"]));
        }
      }
    }
    expect([...found].sort()).toEqual(KNOWN_COLLISIONS.map(formatCollision).sort());
  });

  it("nessun accordo dell'editor copre una sequenza dichiarata", () => {
    // L'altra metà della domanda della 0090, posta al terzo insieme: se un
    // comando dichiarasse `Mod-k d` e l'editor tenesse `Mod-k` — e lo tiene,
    // è `toggleWikilink` — dentro la nota la sequenza non partirebbe mai.
    // Oggi nessun registro dichiara una sequenza; il giorno che la dichiara,
    // questa riga è il posto in cui lo si scopre.
    const editorPrefixes = new Set(
      KEYMAP_EDITOR.map((b) => normalize(b.linux ?? b.key ?? "")).filter(
        (c): c is string => c !== null,
      ),
    );
    const coveredSequences: string[] = [];
    for (const [canonicalChord, id] of declared()) {
      const [first, ...rest] = canonicalChord.split(" ");
      if (rest.length > 0 && editorPrefixes.has(first!)) {
        coveredSequences.push(`${id} («${canonicalChord}»)`);
      }
    }
    expect(coveredSequences).toEqual([]);
  });

  // Il test del test, per la stessa ragione dell'altro: due elenchi vuoti non
  // collidono mai, e un `import` che domani rendesse `KEYMAP_EDITOR` vuoto
  // lascerebbe il primo caso verde a vuoto — con le tre collisioni sparite dai
  // dati e non dall'app.
  it("gli accordi dell'editor sono davvero tanti", () => {
    expect(obsidianKeymap.length).toBeGreaterThan(10);
    expect(KEYMAP_EDITOR.length).toBeGreaterThan(90);
  });
});

describe("chi tiene `Mod-Shift-f`", () => {
  // Il caso che ha fatto nascere il presidio, scritto per nome: la decisione
  // 0081 dice che quell'accordo è della shell — parità con Obsidian, dove
  // Ctrl+Shift+F porta la ricerca sotto gli occhi — e che `search.open`, che
  // vuole una `query` obbligatoria, si raggiunge dalla palette. Se un giorno
  // qualcuno rimette la scorciatoia sul comando del kernel, il primo test di
  // sopra diventa rosso; questo dice **perché** era così.
  it("la shell, e `search.open` non ne ha", () => {
    expect(SHELL_KEYS["shell.panel.search"]).toBe("Mod-Shift-f");
    expect((kernelKeys as Record<string, string | null>)["search.open"]).toBeNull();
  });
});

// Popup e keymap locali precedono l'arbitro della shell tramite il verdetto
// standard dell'evento, non tramite una lista di id o un controllo del target.
describe("popup ed editor locali precedono la shell", () => {
  const lifetimes: Lifetime[] = [];

  beforeEach(() => {
    resetShellCommands();
    registerShellCommand({
      id: "shell.doc.search",
      title: "commands.doc.search",
      description: "commands.doc.search.desc",
      layer: "document",
      run: () => {},
    });
    registerShellCommand({
      id: "shell.palette",
      title: "commands.palette",
      description: "commands.palette.desc",
      layer: "global",
      run: () => {},
    });
  });

  afterEach(() => {
    for (const lifetime of lifetimes) lifetime.close();
    lifetimes.length = 0;
    document.body.replaceChildren();
  });

  function mount(): string[] {
    const executed: string[] = [];
    const lifetime = openLifetime();
    lifetimes.push(lifetime);
    mountKeyboard(lifetime, (entry) => executed.push(entry.id));
    return executed;
  }

  function target(className?: string, prevent = false): Element {
    const element = document.createElement("div");
    if (className) element.className = className;
    if (prevent) element.addEventListener("keydown", (event) => event.preventDefault());
    document.body.appendChild(element);
    return element;
  }

  function keydown(element: Element, key: string, shift = false): void {
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        shiftKey: shift,
        bubbles: true,
        cancelable: true,
      }),
    );
  }

  it("lascia il gesto a una keymap locale che lo ha gestito", () => {
    const executed = mount();
    keydown(target("cm-editor", true), "f");
    expect(executed).toEqual([]);
  });

  it("lascia il gesto a una modalità transitoria che lo ha gestito", () => {
    const executed = mount();
    keydown(target("command-palette", true), "p", true);
    expect(executed).toEqual([]);
  });

  it("esegue la shell quando il gestore locale rifiuta il gesto", () => {
    const executed = mount();
    keydown(target("cm-editor"), "p", true);
    expect(executed).toEqual(["shell.palette"]);
  });

  it("rimuove l'unico listener insieme alla lifetime", () => {
    const executed = mount();
    lifetimes[0]!.close();
    keydown(document.body, "p", true);
    expect(executed).toEqual([]);
  });

  // IMP-152: con le Impostazioni aperte Ctrl+N creava una nota e Ctrl+W
  // chiudeva la scheda, dietro la finestra. Con una finestra modale aperta le
  // scorciatoie globali tacciono; Escape resta della finestra.
  it("con una finestra modale aperta le scorciatoie globali tacciono, ed Escape la chiude", () => {
    const executed = mount();
    const window = document.createElement("div");
    window.setAttribute("role", "dialog");
    window.setAttribute("aria-modal", "true");
    window.innerHTML = '<button id="dentro">Ok</button>';
    document.body.appendChild(window);
    let closed = 0;
    const release = trapFocus(window, () => {
      closed += 1;
      release();
    });
    const inside = document.getElementById("dentro")!;
    const event = new KeyboardEvent("keydown", { key: "p", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    inside.dispatchEvent(event);
    keydown(document.body, "p", true);
    expect(executed, "niente agisce sul fondo").toEqual([]);
    expect(event.defaultPrevented, "e il tasto non va oltre").toBe(true);

    // Un menu non modale sopra la finestra non la toglie di mezzo.
    const menu = document.createElement("div");
    document.body.appendChild(menu);
    const releaseMenu = trapFocus(menu, () => {});
    keydown(menu, "p", true);
    expect(executed).toEqual([]);
    releaseMenu();

    inside.focus();
    inside.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(closed, "Escape chiude la finestra").toBe(1);
    // Chiusa la finestra, le scorciatoie tornano.
    keydown(document.body, "p", true);
    expect(executed).toEqual(["shell.palette"]);
  });

  it("un menu non modale aperto non spegne le scorciatoie", () => {
    const executed = mount();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.appendChild(menu);
    const release = trapFocus(menu, () => {});
    keydown(menu, "p", true);
    release();
    expect(executed).toEqual(["shell.palette"]);
  });
});

// Un tasto dell'app non ruba un tasto di testo: Alt+← in un campo resta del
// campo (su Mac è Opzione+←, la parola precedente), fuori dal campo va indietro.
describe("i tasti senza Mod cedono ai campi", () => {
  const lifetimes: Lifetime[] = [];

  beforeEach(() => {
    resetShellCommands();
    registerShellCommand({ id: "shell.pane.back", title: "commands.palette", description: "commands.palette.desc", layer: "global", run: () => {} });
    registerShellCommand({ id: "shell.palette", title: "commands.palette", description: "commands.palette.desc", layer: "global", run: () => {} });
  });

  afterEach(() => {
    for (const lifetime of lifetimes) lifetime.close();
    lifetimes.length = 0;
    document.body.replaceChildren();
    delete (navigator as { platform?: string }).platform;
  });

  function mount(on: string): string[] {
    Object.defineProperty(navigator, "platform", { configurable: true, get: () => on });
    const executed: string[] = [];
    const lifetime = openLifetime();
    lifetimes.push(lifetime);
    mountKeyboard(lifetime, (entry) => executed.push(entry.id));
    return executed;
  }

  function field(html: string): HTMLElement {
    document.body.innerHTML = html;
    return document.body.firstElementChild as HTMLElement;
  }

  function press(element: Element, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    element.dispatchEvent(event);
    return event;
  }

  for (const on of ["Linux x86_64", "MacIntel"]) {
    describe(on, () => {
      const mod = on === "MacIntel" ? { metaKey: true } : { ctrlKey: true };

      for (const html of ['<input type="text">', '<input type="search">', "<textarea></textarea>", '<div contenteditable="true"></div>']) {
        it(`Alt+← in ${html} resta del campo`, () => {
          const executed = mount(on);
          const event = press(field(html), { key: "ArrowLeft", altKey: true });
          expect(executed).toEqual([]);
          expect(event.defaultPrevented).toBe(false);
        });
      }

      it("Alt+← fuori da un campo va indietro", () => {
        const executed = mount(on);
        const event = press(field("<div tabindex='0'></div>"), { key: "ArrowLeft", altKey: true });
        expect(executed).toEqual(["shell.pane.back"]);
        expect(event.defaultPrevented).toBe(true);
      });

      it("Alt+← su una casella o un campo di sola lettura va indietro", () => {
        const executed = mount(on);
        press(field('<input type="checkbox">'), { key: "ArrowLeft", altKey: true });
        press(field("<input readonly>"), { key: "ArrowLeft", altKey: true });
        expect(executed).toEqual(["shell.pane.back", "shell.pane.back"]);
      });

      // IMP-008: il WebView di Linux non lega Ctrl+Z ai campi; lo fa la
      // tastiera dell'app, sulla pila del campo stesso.
      describe("annulla e ripeti in un campo", () => {
        let steps: string[] = [];
        beforeEach(() => {
          steps = [];
          Object.defineProperty(document, "execCommand", {
            configurable: true,
            value: (command: string) => {
              steps.push(command);
              return true;
            },
          });
        });
        afterEach(() => {
          delete (document as { execCommand?: unknown }).execCommand;
        });

        for (const html of ['<input type="search">', "<textarea></textarea>"]) {
          it(`Mod+Z annulla e Mod+Maiusc+Z ripete in ${html}`, () => {
            mount(on);
            const input = field(html);
            const undo = press(input, { key: "z", ...mod });
            const redo = press(input, { key: "Z", shiftKey: true, ...mod });
            expect(steps).toEqual(["undo", "redo"]);
            expect(undo.defaultPrevented).toBe(true);
            expect(redo.defaultPrevented).toBe(true);
          });
        }

        it("non tocca un contenteditable, che ha la sua pila", () => {
          mount(on);
          const event = press(field('<div contenteditable="true"></div>'), { key: "z", ...mod });
          expect(steps).toEqual([]);
          expect(event.defaultPrevented).toBe(false);
        });

        it("un comando dell'app sullo stesso accordo vince", () => {
          // Un comando del kernel rilegato a Mod-z (l'annulla del vault, per
          // chi lo vuole lì): la tastiera lo esegue, e il campo non annulla.
          const spec = { id: "vault.undo", title: "vault.undo", description: "", keybinding: "Mod-z", scope: { reach: "vault" } };
          const specs = state.commandSpecs;
          state.commandSpecs = [spec as unknown as (typeof specs)[number]];
          try {
            const executed = mount(on);
            press(field("<input>"), { key: "z", ...mod });
            expect(steps).toEqual([]);
            expect(executed).toEqual(["vault.undo"]);
          } finally {
            state.commandSpecs = specs;
          }
        });
      });

      it("un accordo con Mod resta dell'app anche in un campo", () => {
        const executed = mount(on);
        press(field("<input>"), { key: "P", shiftKey: true, ...mod });
        expect(executed).toEqual(["shell.palette"]);
      });
    });
  }
});
