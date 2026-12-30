// @vitest-environment happy-dom
//
// **La shell intera** (§17.2): la finestra senza vault e ciò che arriva da fuori.
//
// Una parte delle prove che montano `main.ts` sulla scocca vera contro
// l'host finto; il perché, il montaggio e gli aiuti stanno in
// `shell-e2e-support.ts`.
import { describe, expect, it, vi } from "vitest";
import { appendToTextEditor as typeInEditor, mountedTextEditors as editorViews } from "./editors/text/test-support";
import type { FakeHost } from "./host/fake";
import type { KernelNotice, SettingEntry, CommandSpec, KnownVault } from "./host/contract";
import { SHELL_KEYS } from "./ui/shell-keys.generated";
import { start, settle, waitFor, shortcut, row, contextMenu, splitRight, typeInDocument, VAULT, useShellHarness } from "./shell-e2e-support";

// Ogni gesto monta la shell vera: qui un giro sta fra 0,5 e 3 s, sul runner CI
// è circa tre volte più lento e i 5 s del default li superava ora un gesto ora
// un altro. Il tetto vale per il file intero; un blocco vero resta fermo ben
// oltre.
vi.setConfig({ testTimeout: 20_000 });

// L'host finto vive in una scatola che `vi.mock` possa vedere: i factory dei
// mock sono issati sopra gli import, quindi non possono chiudere su una
// variabile normale di questo modulo. La scatola sì, perché a leggerla è la
// factory quando il modulo viene chiesto — cioè dopo che il test l'ha riempita.
const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  /// Cosa si risponde a una conferma, che sia quella del sistema o quella che
  /// lo Scrittoio disegna dentro la finestra. Negli e2e è un `true`.
  confirm: true,
  /// Quante volte una conferma è stata chiesta.
  asked: 0,
  /// I vault che la macchina ricorda, per la schermata senza vault.
  known: [] as KnownVault[],
}));

// Il modulo mimato è **uno solo per tutto il file**, e delega all'host di
// adesso a ogni chiamata. Non è un vezzo: `vi.resetModules()` svuota il
// registro dei moduli ma **non** quello dei mock, quindi una factory che
// restituisse `scatola.host.module` verrebbe eseguita una volta sola e ogni
// prova dalla seconda in poi parlerebbe col vault della prima — con la shell
// rimontata a dovere, che è il modo migliore per non accorgersene. È costato
// due giri di misura, e sta scritto qui perché al terzo nessuno lo rifaccia.
vi.mock("./host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) =>
      now().onKernelEvent(handler as never),
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => now().onClose(first, onFailure),
    // `finestra` è il manico della titlebar custom (§Fase 1): in test non
    // tocchiamo finestre vere, e i metodi sono tutti no-op o ritornano
    // valori neutri.
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => {
    box.asked++;
    return Promise.resolve(box.confirm);
  },
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

// Il motore dei documenti senza il modulo WebAssembly: il documento è il suo testo.
vi.mock("./editors/documenti/engine/load", async () => {
  const { createFakeDocWorker } = await import("./editors/documenti/engine/fake-worker");
  return { createDocWorkerPort: () => createFakeDocWorker() };
});

useShellHarness(box);

describe("la finestra senza vault", () => {
  it("conosce comunque le scorciatoie riconfigurate, che sono della macchina", async () => {
    // Il caso per cui la famiglia `keys.shell.*` è di macchina e non di vault
    // (§16.3): `shell.vault.open` è il comando che serve ad aprire il primo
    // vault, e una sua chiave che vivesse dentro un vault esisterebbe solo dopo
    // — cioè quando serve meno. Qui non c'è nessun vault, e l'accordo che
    // l'utente ha scelto è già quello che vale.
    const chord = { ...shortcut("shell.palette"), value: "Mod-Alt-p", source: "machine" };
    await start({}, [chord as SettingEntry], null);
    expect(document.querySelector("#vault-path")?.textContent).not.toBe("/vault");

    // La domanda si pone al **registro** e non premendo, per il limite del banco
    // scritto qui sopra: su un `document` che nessuno smonta, un tasto premuto
    // qui lo riceve anche la tastiera dei gesti precedenti. Ciò che questa riga
    // difende è l'**ordine dell'avvio** — gli accordi si rileggono prima di
    // sapere se un vault c'è — e quello si vede dal registro.
    const registry = await import("./ui/commands");
    const palette = registry.allCommands().find((e) => e.id === "shell.palette");
    expect(palette?.binding).toBe("Mod-Alt-p");
    expect(palette?.declared).toBe(SHELL_KEYS["shell.palette"]);
  });

  it("chiede l'avviso di sessione all'avvio, e lo mostra se c'è", async () => {
    // §25.5: la diagnosi «la cartella di configurazione non si può scrivere»
    // nasce all'avvio del backend, quando nessun ascoltatore esiste — una
    // spinta sarebbe persa, e la porta è un tiraggio. Questo gesto tiene ferma
    // la catena intera: la shell lo chiede (il registro del finto lo vede),
    // e lo consegna al router come un evento qualunque (lo storico dei toast
    // lo mostra). Si fa rosso in due versi: senza la chiamata in `init()`
    // il registro non vede nulla, senza l'inoltro il toast non appare.
    const notice: KernelNotice = {
      event: {
        type: "trouble",
        severity: "warning",
        subject: null,
        error: { kind: "io", message: "`/config` non si può scrivere" },
        gate: null,
      },
      origin: { actor: { kind: "kernel" }, batch: null },
    };
    const host = await start({}, [], null, notice);

    // Un tiraggio per l'avviso, uno che risponde vuoto e ferma il ciclo.
    expect(host.atGate("sessionNotice").length).toBe(2);
    const { recentNotices } = await import("./ui/notify");
    expect(recentNotices().some((a) => a.text.includes("non si può scrivere"))).toBe(true);

    // E una sessione sana non dice niente: il tiraggio c'è, la risposta è
    // vuota, e lo storico resta pulito. `recentNotices` si ri-importa dopo
    // ogni `start`: `vi.resetModules` ricarica i moduli, e l'istanza di prima
    // è quella della sessione con l'avviso.
    const healthy = await start({}, [], null);
    const { recentNotices: healthyRecent } = await import("./ui/notify");
    expect(healthy.atGate("sessionNotice").length).toBe(1);
    expect(healthyRecent().some((a) => a.text.includes("non si può scrivere"))).toBe(false);
  });

  it("dopo la diagnosi tira gli avvisi del percorso di disegno e li mostra", async () => {
    // Il driver disallineato nasce in `fub_app::run` prima di GTK, e arriva
    // in coda all'avviso di sessione come `custom` col topic `rendering`:
    // senza il ciclo dei tiraggi si vedrebbe solo il primo.
    const trouble: KernelNotice = {
      event: {
        type: "trouble",
        severity: "warning",
        subject: null,
        error: { kind: "io", message: "`/config` non si può scrivere" },
        gate: null,
      },
      origin: { actor: { kind: "kernel" }, batch: null },
    };
    const rendering: KernelNotice = {
      event: {
        type: "custom",
        topic: "rendering",
        payload: { kind: "driver_mismatch", kernel: "550.163.01", library: "595.112.07" },
      },
      origin: { actor: { kind: "kernel" }, batch: null },
    };
    const host = await start({}, [], null, [trouble, rendering]);

    expect(host.atGate("sessionNotice").length).toBe(3);
    const { recentNotices } = await import("./ui/notify");
    const texts = recentNotices().map((a) => a.text);
    expect(texts.some((text) => text.includes("non si può scrivere"))).toBe(true);
    expect(texts.some((text) => text.includes("riavvia il computer") && text.includes("550.163.01"))).toBe(true);
  });
});

describe("i vault recenti nella schermata senza vault", () => {
  it("si tolgono dall'elenco senza toccare la cartella, e il fuoco resta nell'elenco", async () => {
    const vault = (root: string, name: string): KnownVault => ({
      root, name, icon: null, favorite: false, last_opened: 0, keys_seen: {}, keys_seen_profiles: {},
    });
    box.known = [vault("/Vecchio", "Vecchio"), vault("/Appunti", "Appunti")];
    const host = await start({}, [], null);
    await waitFor("i recenti", () => document.querySelectorAll("#onboarding-recent li").length === 2);
    const forget = document.querySelector<HTMLButtonElement>("#onboarding-recent li .onboarding-forget")!;
    expect(forget.getAttribute("aria-label")).toContain("Vecchio");
    forget.focus();
    forget.click();
    await waitFor("l'elenco ridisegnato", () => document.querySelectorAll("#onboarding-recent li").length === 1);
    expect(host.atGate("forgetVault").map((call) => call.args[0])).toEqual(["/Vecchio"]);
    expect(document.querySelector("#onboarding-recent li")?.textContent).toContain("Appunti");
    await waitFor("il fuoco nell'elenco", () => document.activeElement?.closest("#onboarding-recent") !== null);
  });
});

describe("una rinomina che questa finestra non ha chiesto", () => {
  it("porta con sé il buffer sporco, e il salvataggio in attesa con lui", async () => {
    // Un `mv` da terminale, un'altra applicazione, un sync: la rinomina arriva
    // come evento mentre qui c'è del testo battuto e non ancora salvato. È il
    // caso che `renameDoc` non produce mai — chi rinomina da questa finestra
    // mette in salvo i buffer prima di chiedere — e quindi il solo modo di
    // provarlo è dall'evento.
    const host = await start(VAULT);
    typeInEditor("testo non ancora salvato");
    host.renameFromOutside("Benvenuto.md", "Fuori.md");

    await waitFor("il salvataggio in attesa arriva", () => host.atGate("writeDocument").length > 0);
    const written = host.atGate("writeDocument")[0];
    expect(written.args[0]).toBe("Fuori.md");
    expect(String(written.args[1])).toContain("testo non ancora salvato");
    // E il path vecchio **non** rinasce: era il difetto gemello, e sarebbe
    // passato per una nota duplicata invece che per una battuta persa.
    expect(Object.keys(host.files())).not.toContain("Benvenuto.md");
  });

  it("lascia l'editor dov'era: stesso editor, stesso fuoco, stesso cursore (IMP-046)", async () => {
    // La scheda segue il nome nuovo, ma rimontare la superficie buttava via il
    // fuoco: le battute dopo un `mv` da fuori finivano sul body, perse.
    const host = await start(VAULT);
    const before = editorViews()[0]!;
    before.focus();
    before.dispatch({ selection: { anchor: 3 } });
    expect(document.activeElement?.closest(".cm-content")).not.toBeNull();

    host.renameFromOutside("Benvenuto.md", "Fuori.md");
    await waitFor("la linguetta segue la rinomina", () =>
      [...document.querySelectorAll<HTMLElement>(".tab-name")].some((el) => el.textContent === "Fuori"));
    await settle();

    const after = editorViews();
    expect(after).toHaveLength(1);
    expect(after[0]).toBe(before);
    expect(before.dom.isConnected).toBe(true);
    expect(document.activeElement?.closest(".cm-content")).not.toBeNull();
    expect(before.state.selection.main.head).toBe(3);

    // La battuta dopo la rinomina va alla sessione col nome nuovo, e da lì sul disco.
    before.dispatch({ changes: { from: 3, insert: "dopo" }, userEvent: "input.type" });
    await waitFor("il salvataggio parte col nome nuovo", () =>
      host.atGate("writeDocument").some((w) => w.args[0] === "Fuori.md" && String(w.args[1]).includes("dopo")));
    expect(Object.keys(host.files())).not.toContain("Benvenuto.md");
  });

  it("con il fuoco in un altro pannello, la rinomina non lo sposta (IMP-046)", async () => {
    const host = await start(VAULT);
    const rail = document.querySelector<HTMLElement>("#rail button")!;
    rail.focus();
    expect(document.activeElement).toBe(rail);

    host.renameFromOutside("Benvenuto.md", "Fuori.md");
    await waitFor("la linguetta segue la rinomina", () =>
      [...document.querySelectorAll<HTMLElement>(".tab-name")].some((el) => el.textContent === "Fuori"));
    await settle();
    expect(document.activeElement).toBe(rail);
  });

  it("cambiata l'estensione l'editor si rimonta, e fuoco e cursore tornano dov'erano (IMP-046)", async () => {
    // `.md` → `.markdown`: un'altra estensione chiede un montaggio nuovo, ma
    // per chi scrive la nota è la stessa: la battuta dopo deve entrarci.
    const host = await start(VAULT);
    const before = editorViews()[0]!;
    before.focus();
    before.dispatch({ selection: { anchor: 3 } });
    typeInEditorAt(before, 3, "prima");

    host.renameFromOutside("Benvenuto.md", "Benvenuto.markdown");
    await waitFor("l'editor si rimonta sul nome nuovo", () => {
      const now = editorViews();
      return now.length === 1 && now[0] !== before;
    });
    await settle();
    const after = editorViews()[0]!;
    expect(document.activeElement?.closest(".cm-content")).toBe(after.contentDOM);
    expect(after.state.selection.main.head).toBe(3 + "prima".length);

    after.dispatch({ changes: { from: after.state.selection.main.head, insert: "dopo" }, userEvent: "input.type" });
    await waitFor("tutto il testo arriva al nome nuovo", () =>
      host.atGate("writeDocument").some((w) => w.args[0] === "Benvenuto.markdown" && String(w.args[1]).includes("primadopo")));
    expect(Object.keys(host.files())).not.toContain("Benvenuto.md");
  });

  it("cambiata l'estensione col fuoco altrove, il montaggio nuovo non lo prende (IMP-046)", async () => {
    const host = await start(VAULT);
    const rail = document.querySelector<HTMLElement>("#rail button")!;
    rail.focus();
    const before = editorViews()[0]!;

    host.renameFromOutside("Benvenuto.md", "Benvenuto.markdown");
    await waitFor("l'editor si rimonta sul nome nuovo", () => {
      const now = editorViews();
      return now.length === 1 && now[0] !== before;
    });
    await settle();
    expect(document.activeElement).toBe(rail);
  });
});

describe("un documento Word rinominato da fuori", () => {
  /// Apre il Word dall'albero e aspetta che si possa scrivere.
  async function openLetter(): Promise<FakeHost> {
    const host = await start({ ...VAULT, "Lettera.docx": "ciao" });
    const row = () => document.querySelector<HTMLElement>('#file-list li[data-path="Lettera.docx"] > .tree-row');
    await waitFor("il Word è nell'albero", () => !!row());
    row()!.click();
    await waitFor("il documento è aperto", () => document.querySelector(".pane.focus .dx")?.hasAttribute("data-loading") === false);
    await settle();
    return host;
  }

  const field = () => document.querySelector<HTMLTextAreaElement>(".pane.focus .dx-ime");
  const written = (host: FakeHost, id: string): string | null => {
    const file = host.packages.files.get(id);
    return file ? new TextDecoder().decode(file.bytes) : null;
  };

  it("la pagina resta quella, col fuoco e il cursore, e la battuta dopo va sul nome nuovo (IMP-046)", async () => {
    const host = await openLetter();
    const page = field()!;
    page.focus();
    typeInDocument("a");
    await waitFor("la battuta arriva nel file", () => written(host, "Lettera.docx") === "aciao");

    host.renameFromOutside("Lettera.docx", "Lettera nuova.docx");
    await waitFor("la linguetta segue la rinomina", () =>
      [...document.querySelectorAll<HTMLElement>(".tab-name")].some((el) => el.textContent === "Lettera nuova"));
    await settle();

    expect(field()).toBe(page);
    expect(page.isConnected).toBe(true);
    expect(document.activeElement).toBe(page);

    typeInDocument("b");
    await waitFor("la battuta dopo entra al cursore di prima, nel nome nuovo", () => written(host, "Lettera nuova.docx") === "abciao");
    expect(host.packages.files.has("Lettera.docx")).toBe(false);
  });

  it("il testo non salvato prima della rinomina arriva sul disco col nome nuovo", async () => {
    const host = await openLetter();
    const unlock = host.throttle("writePackage");
    field()!.focus();
    typeInDocument("z");
    await waitFor("il salvataggio parte", () => host.atGate("writePackage").length > 0);

    host.renameFromOutside("Lettera.docx", "Archivio.docx");
    await settle();
    unlock();
    await waitFor("il testo arriva al nome nuovo", () => written(host, "Archivio.docx") === "zciao");
    expect(host.packages.files.has("Lettera.docx")).toBe(false);
  });

  it("con il fuoco in un altro pannello, la rinomina non lo sposta", async () => {
    const host = await openLetter();
    const rail = document.querySelector<HTMLElement>("#rail button")!;
    rail.focus();
    host.renameFromOutside("Lettera.docx", "Lettera nuova.docx");
    await waitFor("la linguetta segue la rinomina", () =>
      [...document.querySelectorAll<HTMLElement>(".tab-name")].some((el) => el.textContent === "Lettera nuova"));
    await settle();
    expect(document.activeElement).toBe(rail);
  });
});

/// Scrive `text` a `at` come una battuta della persona, nella vista data.
function typeInEditorAt(view: ReturnType<typeof editorViews>[number], at: number, text: string): void {
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.type" });
}

describe("una nota cancellata da fuori con testo non salvato", () => {
  it("«Ricrea la nota» riscrive il testo e toglie la bozza che lo teneva (IMP-047)", async () => {
    // La bozza scritta alla cancellazione ha come base la revisione del file
    // sparito: lasciata lì dopo la ricreazione, alla riapertura dava un
    // conflitto con un disco uguale a lei.
    const host = await start(VAULT);
    const unlock = host.throttle("saveDraft");
    typeInEditor(" e il testo non salvato");
    host.removeFromOutside("Benvenuto.md");
    await waitFor("la bozza parte", () => host.atGate("saveDraft").some((call) => call.args[0] === "Benvenuto.md"));

    await waitFor("il riquadro offre di ricrearla", () =>
      !!document.querySelector('.sheet-notice[data-notice="removed"]'));
    const notice = document.querySelector<HTMLElement>('.sheet-notice[data-notice="removed"]')!;
    const action = [...notice.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Ricrea la nota");
    expect(action).toBeDefined();
    action!.click();
    await waitFor("il file torna col testo", () =>
      host.files()["Benvenuto.md"]?.includes("il testo non salvato") === true);
    await settle();
    // La bozza è ancora in scrittura: scartarla prima la lascerebbe dopo.
    expect(host.atGate("discardDraft")).toHaveLength(0);

    unlock();
    await waitFor("la bozza se ne va", () => host.atGate("discardDraft").some((call) => call.args[0] === "Benvenuto.md"));
  });

  const BORN = "Il testo di chi l'ha rifatta.\n";
  const MINE = "il testo non salvato";
  const offers = () => [...document.querySelectorAll<HTMLButtonElement>('.sheet-notice[data-notice="removed"] button')]
    .filter((button) => button.textContent === "Ricrea la nota");
  const toastOffers = () => [...document.querySelectorAll<HTMLButtonElement>(".toast .toast-action")]
    .filter((button) => button.textContent === "Ricrea la nota");
  const banner = () => document.querySelector<HTMLElement>(".conflict-banner:not([hidden])");
  const said = async (part: string): Promise<boolean> => {
    const { recentNotices } = await import("./ui/notify");
    return recentNotices().some((notice) => notice.text.includes(part));
  };
  /// Benvenuto aperta con testo non salvato, e tolta da fuori: resta l'avviso.
  const orphaned = async (panes = 1, commands: CommandSpec[] = [], prepare: (host: FakeHost) => void = () => {}): Promise<FakeHost> => {
    const host = await start(VAULT, [], undefined, null, commands);
    prepare(host);
    if (panes === 2) {
      await splitRight();
      await waitFor("il secondo riquadro si apre", () => editorViews().length === 2);
      await settle();
    }
    typeInEditor(` ${MINE}`);
    host.removeFromOutside("Benvenuto.md");
    await waitFor("ogni riquadro offre di ricrearla", () => offers().length === panes);
    await waitFor("il testo è in bozza", () =>
      host.atGate("saveDraft").some((call) => call.args[0] === "Benvenuto.md" && String(call.args[1]).includes(MINE)));
    await settle();
    return host;
  };

  for (const [from, offer] of [["dal riquadro", offers], ["dall'avviso a galla", toastOffers]] as const) {
    it(`rinata con un altro testo, «Ricrea la nota» ${from} non la tocca e apre la scelta fra i due`, async () => {
      const host = await orphaned();
      const errors = vi.spyOn(console, "error");
      host.writeFromOutside("Benvenuto.md", BORN);
      await settle();
      offer()[0]!.click();
      await settle(20);
      expect(host.files()["Benvenuto.md"]).toBe(BORN);

      await waitFor("la scelta fra i due testi compare", () => banner() !== null);
      await settle();
      expect(host.files()["Benvenuto.md"]).toBe(BORN);
      expect(editorViews()[0]!.state.doc.toString()).toContain(MINE);
      expect(host.atGate("discardDraft")).toHaveLength(0);
      expect(await said("Fub non l'ha toccato")).toBe(true);
      expect(offers()).toHaveLength(0);
      expect(toastOffers()).toHaveLength(0);
      // Il gesto arriva in fondo: niente di ciò che segue la scelta si rompe.
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });
  }

  it("rinata mentre «Ricrea la nota» sta scrivendo, vince chi è arrivato e il testo resta", async () => {
    const host = await orphaned();
    offers()[0]!.click();
    host.writeFromOutside("Benvenuto.md", BORN);
    await waitFor("la scelta fra i due testi compare", () => banner() !== null);
    await settle();
    expect(host.files()["Benvenuto.md"]).toBe(BORN);
    expect(editorViews()[0]!.state.doc.toString()).toContain(MINE);
  });

  it("rinata con lo stesso testo, si apre senza conflitto e la bozza se ne va", async () => {
    const host = await orphaned();
    const draft = String(host.atGate("saveDraft").slice(-1)[0]!.args[1]);
    host.writeFromOutside("Benvenuto.md", draft);
    await settle();
    offers()[0]!.click();
    await waitFor("la bozza se ne va", () => host.atGate("discardDraft").some((call) => call.args[0] === "Benvenuto.md"));
    await waitFor("la nota si apre", () => editorViews()[0]?.state.doc.toString().includes(MINE) === true);
    await settle();
    expect(host.files()["Benvenuto.md"]).toBe(draft);
    expect(banner()).toBeNull();
    expect(offers()).toHaveLength(0);
  });

  it("aperta in due riquadri, un gesto solo la ricrea e toglie tutti gli avvisi", async () => {
    const host = await orphaned(2);
    const [first, second] = offers();
    first!.click();
    second!.click();
    await waitFor("gli avvisi se ne vanno", () => offers().length === 0);
    await waitFor("la nota si riapre", () => editorViews().some((view) => view.state.doc.toString().includes(MINE)));
    await settle();
    expect(host.files()["Benvenuto.md"]).toContain(MINE);
    expect(host.atGate("resourceWrite").filter((call) => call.args[0] === "Benvenuto.md")).toHaveLength(1);
    expect(toastOffers()).toHaveLength(0);
    expect(banner()).toBeNull();
  });

  it("se la scrittura non riesce lo dice, e «Ricrea la nota» resta e riprova", async () => {
    const host = await orphaned();
    const repair = host.fault("resourceWrite", "disco pieno");
    offers()[0]!.click();
    await waitFor("l'errore viene detto", () => toastOffers().some((button) => button.closest(".toast")!.textContent!.includes("disco pieno")));
    repair();
    expect(offers()).toHaveLength(1);
    expect(toastOffers()).toHaveLength(1);
    expect(host.atGate("discardDraft")).toHaveLength(0);
    toastOffers()[0]!.click();
    await waitFor("la seconda volta il file torna", () => host.files()["Benvenuto.md"]?.includes(MINE) === true);
    await waitFor("l'avviso se ne va", () => offers().length === 0);
  });

  it("riaperta e modificata, le modifiche nuove non si coprono e l'avviso resta", async () => {
    const host = await orphaned();
    host.writeFromOutside("Benvenuto.md", BORN);
    const { openDocument } = await import("./state/document-controller");
    await openDocument("Benvenuto.md");
    await settle();
    typeInEditor("altra battuta");
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastOffers().some((button) => button.closest(".toast")!.textContent!.includes("altre modifiche non salvate")));
    expect(editorViews()[0]!.state.doc.toString()).toContain("altra battuta");
    expect(editorViews()[0]!.state.doc.toString()).not.toContain(MINE);
    expect(host.files()["Benvenuto.md"]).not.toContain(MINE);
  });

  it("cambiato vault, la nota rinata nel vault di prima non si tocca e qui non si apre niente", async () => {
    const host = await orphaned();
    host.writeFromOutside("Benvenuto.md", BORN);
    await settle();
    // Il vault di prima resta aperto nell'host: la risposta sul file è vera.
    host.fault("closeVault", "occupato");
    const { openVault } = await import("./desktop-shell");
    await openVault("/altro");
    await settle();
    const { documentSessions } = await import("./state/document-session");
    // Un campo in cui si scrive nel vault nuovo non c'entra: non gli si chiede niente.
    const { declareField } = await import("./state/open-fields");
    const { panes } = await import("./state/document-controller-state");
    const input = document.createElement("input");
    [...panes.values()][0].root.append(input);
    input.focus();
    const commit = vi.fn(() => { throw new Error("rifiutato"); });
    const stop = declareField({ name: () => "Campo", holds: () => true, text: () => "x", at: () => input, commit });
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastOffers().some((button) => button.closest(".toast")!.textContent!.includes("nel vault di prima")));
    await settle();
    expect(host.atGate("resourceWrite").slice(-1)[0]!.args[3]).toBe("/vault");
    expect(commit).not.toHaveBeenCalled();
    stop();
    input.remove();
    expect(host.files()["Benvenuto.md"]).toBe(BORN);
    expect(documentSessions.isDirty("Benvenuto.md")).toBe(false);
    expect(banner()).toBeNull();
  });

  /// Le bozze come le tiene l'host, per vault: soltanto quelle scritte davvero.
  const keepDrafts = (host: FakeHost): Map<string, string> => {
    const drafts = new Map<string, string>();
    const { api } = host.module;
    const { saveDraft, discardDraft, queryIndex } = api;
    const key = (doc: string, vault?: string | null) => `${vault ?? "/vault"}:${doc}`;
    api.saveDraft = async (doc, text, base, vault, saving) => {
      await saveDraft(doc, text, base, vault, saving);
      drafts.set(key(doc, vault), text);
    };
    api.discardDraft = async (doc, vault) => {
      await discardDraft(doc, vault);
      drafts.delete(key(doc, vault));
    };
    api.queryIndex = async (query, vault) => {
      // Anche per le bozze risponde prima l'host: un vault chiuso rifiuta.
      const answer = await queryIndex(query, vault);
      if (query.kind !== "drafts") return answer;
      const items = [...drafts].filter(([at]) => at.startsWith(`${vault ?? "/vault"}:`)).map(([at, text]) => ({
        doc: at.slice(at.indexOf(":") + 1), at: 0, base: null, exists: true, current: null, text,
      }));
      return { kind: "drafts", value: { items, offset: 0, total: items.length } };
    };
    return drafts;
  };
  const KEEP: CommandSpec = {
    id: "version.keep", title: "Conserva un testo nella cronologia", description: "", keybinding: null, params: [],
    scope: { writes: true, reach: "document", reversible: true }, surfaces: [],
  };
  const kept = (host: FakeHost) => host.atGate("invokeCommand").filter((call) => call.args[0] === "version.keep");
  const toastText = () => toastOffers().map((button) => button.closest(".toast")!.textContent).join("\n");
  /// La nota rinata, riaperta e modificata: il gesto trova un testo non suo.
  const reopenedDirty = async (host: FakeHost): Promise<void> => {
    host.writeFromOutside("Benvenuto.md", BORN);
    const { openDocument } = await import("./state/document-controller");
    await openDocument("Benvenuto.md");
    await settle();
    typeInEditor("altra battuta");
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastText().includes("altre modifiche non salvate"));
  };

  it("salvate le altre modifiche e ripremuto, il testo in conflitto è davvero in bozza", async () => {
    let drafts!: Map<string, string>;
    const host = await orphaned(1, [], (made) => { drafts = keepDrafts(made); });
    await reopenedDirty(host);
    const { documentSessions } = await import("./state/document-session");
    await documentSessions.flush("Benvenuto.md");
    await waitFor("il salvataggio pulito scarta la bozza", () => drafts.size === 0);

    toastOffers()[0]!.click();
    await waitFor("la scelta compare", () => banner() !== null);
    await waitFor("la bozza c'è", () => drafts.get("/vault:Benvenuto.md")?.includes(MINE) === true);
    await waitFor("l'offerta si ritira", () => offers().length + toastOffers().length === 0);
  });

  it("finché il testo in conflitto non entra in bozza lo si dice e l'offerta resta", async () => {
    let drafts!: Map<string, string>;
    let repair!: () => void;
    const host = await orphaned(1, [], (made) => {
      drafts = keepDrafts(made);
      repair = made.fault("saveDraft", "disco pieno");
    });
    host.writeFromOutside("Benvenuto.md", BORN);
    await settle();
    offers()[0]!.click();
    await waitFor("la scelta compare", () => banner() !== null);
    await waitFor("lo dice", () => toastText().includes("non si riesce a metterlo in bozza"));
    expect(offers().length + toastOffers().length).toBeGreaterThan(0);
    expect(host.files()["Benvenuto.md"]).toBe(BORN);

    repair();
    toastOffers()[0]!.click();
    await waitFor("la bozza c'è", () => drafts.get("/vault:Benvenuto.md")?.includes(MINE) === true);
    await waitFor("l'offerta si ritira", () => offers().length + toastOffers().length === 0);
  });

  it("prima di dire che ci sono altre modifiche mette il testo nella Cronologia, una volta sola", async () => {
    const host = await orphaned(1, [KEEP]);
    await reopenedDirty(host);
    expect(toastText()).toContain("nella Cronologia");
    toastOffers()[0]!.click();
    await settle(20);
    expect(toastText()).toContain("nella Cronologia");
    expect(kept(host)).toHaveLength(1);
    expect(kept(host)[0]!.args[1]).toMatchObject({ doc: "Benvenuto.md", text: expect.stringContaining(MINE) });
  });

  it("senza Cronologia dice che il testo sta solo nell'avviso", async () => {
    const host = await orphaned();
    await reopenedDirty(host);
    expect(toastText()).toContain("solo in questo avviso");
  });

  for (const [name, commands, drafted, part] of [
    ["in bozza, se c'è davvero", [KEEP], true, "è in bozza"],
    ["nella Cronologia di quel vault, se la bozza non c'è", [KEEP], false, "nella Cronologia"],
    ["solo nell'avviso, se non c'è altro", [], false, "solo in questo avviso"],
  ] as const) {
    it(`cambiato vault, dice dove sta il testo: ${name}`, async () => {
      const host = await orphaned(1, [...commands], (made) => {
        keepDrafts(made);
        if (!drafted) made.fault("saveDraft", "disco pieno");
      });
      host.writeFromOutside("Benvenuto.md", BORN);
      host.fault("closeVault", "occupato");
      const { openVault } = await import("./desktop-shell");
      await openVault("/altro");
      await settle();
      toastOffers()[0]!.click();
      await waitFor("lo dice", () => toastText().includes("nel vault di prima"));
      expect(toastText()).toContain(part);
      if (part === "nella Cronologia") expect(kept(host)[0]!.args[3]).toBe("/vault");
      if (drafted) expect(kept(host)).toHaveLength(0);
    });
  }

  it("se il vault cambia mentre la nota rinata si apre, l'offerta resta e il testo non passa all'omonimo", async () => {
    const host = await orphaned(1, [], (made) => { keepDrafts(made); made.fault("saveDraft", "disco pieno"); });
    host.writeFromOutside("Benvenuto.md", BORN);
    await settle();
    const { documentSessions } = await import("./state/document-session");
    const { state } = await import("./state/store");
    const { openVault } = await import("./desktop-shell");
    const answers = host.throttle("openVault");
    const changing = openVault("/altro");
    await waitFor("il vault nuovo si sta aprendo", () => host.atGate("openVault").some((call) => call.args[0] === "/altro"));
    const publishes = host.throttle("setActiveContext");
    toastOffers()[0]!.click();
    await waitFor("il testo rientra", () => documentSessions.inspect("Benvenuto.md")?.result === "conflitto");
    answers();
    await waitFor("il vault è cambiato", () => state.vaultRoot === "/altro");
    publishes();
    await changing;
    await settle(20);
    expect(toastOffers().length).toBeGreaterThan(0);
    expect(toastText()).toContain("nel vault di prima");
    expect(documentSessions.isDirty("Benvenuto.md")).toBe(false);
    expect(editorViews().some((view) => view.state.doc.toString().includes(MINE))).toBe(false);
    expect(host.files()["Benvenuto.md"]).toBe(BORN);
  });

  it("se le sessioni si chiudono mentre il file rinato si legge, il testo non entra nel vault nuovo", async () => {
    const host = await orphaned(1, [], (made) => { keepDrafts(made); });
    host.writeFromOutside("Benvenuto.md", BORN);
    await settle();
    const { documentSessions } = await import("./state/document-session");
    const { openVault } = await import("./desktop-shell");
    const reads = host.throttle("readDocument");
    toastOffers()[0]!.click();
    await waitFor("la lettura è partita", () => host.atGate("readDocument").some((call) => call.args[0] === "Benvenuto.md"));
    const closes = host.throttle("closeVault");
    const changing = openVault("/altro");
    await waitFor("il vault di prima si sta chiudendo", () => host.atGate("closeVault").length > 0);
    reads();
    await waitFor("lo dice", () => toastText().includes("nel vault di prima"));
    // La finestra non è in nessun vault: nessuna bozza può rientrare adesso.
    expect(documentSessions.restore("Altra.md", "testo", null)).toBeNull();
    closes();
    await changing;
    await settle(20);
    expect(documentSessions.isDirty("Benvenuto.md")).toBe(false);
    expect(documentSessions.text("Benvenuto.md") ?? "").not.toContain(MINE);
    expect(editorViews().some((view) => view.state.doc.toString().includes(MINE))).toBe(false);
    expect(banner()).toBeNull();
    expect(toastOffers().length).toBeGreaterThan(0);
    expect(documentSessions.restore("Altra.md", "testo", null)).not.toBeNull();
  });

  /// Il testo è rientrato e l'apertura non è ancora finita: `act`, poi finisce.
  const whileOpening = async (host: FakeHost, act: () => void | Promise<void>): Promise<void> => {
    host.writeFromOutside("Benvenuto.md", BORN);
    await settle();
    const { documentSessions } = await import("./state/document-session");
    const publishes = host.throttle("setActiveContext");
    toastOffers()[0]!.click();
    await waitFor("il testo rientra", () => documentSessions.inspect("Benvenuto.md")?.result === "conflitto");
    await settle();
    await act();
    await settle();
    publishes();
    await settle(20);
  };

  it("se la nota sparisce di nuovo mentre si apre, il testo non si dà per salvo", async () => {
    const host = await orphaned(1, [], (made) => { keepDrafts(made); made.fault("saveDraft", "disco pieno"); });
    await whileOpening(host, () => { host.removeFromOutside("Benvenuto.md"); });
    await waitFor("lo dice", () => toastText().includes("non è più aperta"));
    expect(toastText()).toContain("solo in questo avviso");
  });

  it("se la nota cambia nome mentre si apre, in bozza ci va col nome nuovo", async () => {
    let drafts!: Map<string, string>;
    let repair!: () => void;
    const host = await orphaned(1, [], (made) => { drafts = keepDrafts(made); repair = made.fault("saveDraft", "disco pieno"); });
    const { documentSessions } = await import("./state/document-session");
    await whileOpening(host, () => { documentSessions.rename("Benvenuto.md", "Rinominata.md"); repair(); });
    expect(toastOffers()).toHaveLength(0);
    expect(drafts.get("/vault:Rinominata.md")).toContain(MINE);
  });

  for (const doc of ["Benvenuto.md", "Conti.xlsx"]) {
    it(`chiuso il vault di prima, non dice niente del file che non può guardare (${doc})`, async () => {
      const host = await start({ ...VAULT, "Conti.xlsx": "" });
      const drafts = keepDrafts(host);
      drafts.set(`/vault:${doc}`, "testo");
      const { offerRecreate } = await import("./state/recreate-note");
      const recreate = offerRecreate({ doc, vault: "/vault", text: "testo" }, "document.deleted_dirty");
      const { openVault } = await import("./desktop-shell");
      await openVault("/altro");
      await settle();
      await recreate();
      expect(toastText()).toContain("non è più aperto");
      expect(toastText()).toContain("Se era in bozza");
      expect(toastText()).not.toContain("il file non c'è");
      expect(toastText()).not.toContain("Nessun vault aperto");

      // Riaperto quel vault, lo stesso gesto torna a sapere del file.
      await openVault("/vault");
      await settle();
      await recreate();
      expect(toastText()).not.toContain("non è più aperto");
      const { documentSessions } = await import("./state/document-session");
      expect(documentSessions.inspect(doc)).toMatchObject({ result: "conflitto", text: "testo" });
    });
  }

  it("l'avviso che tiene l'unica copia del testo non cade per far posto ad altri", async () => {
    const host = await orphaned();
    await reopenedDirty(host);
    const { notify, openHistory } = await import("./ui/notify");
    for (let i = 0; i < 5; i++) notify(`altro ${i}`, "info", { label: "Apri", run: () => {} });
    expect(toastText()).toContain("solo in questo avviso");
    document.querySelector<HTMLElement>(".toast-more")!.click();
    expect(toastText()).toContain("solo in questo avviso");
    // Anche col centro notifiche aperto il gesto ripremuto lo ridice a galla.
    openHistory(true);
    toastOffers()[0]!.click();
    await settle(20);
    expect(toastText()).toContain("solo in questo avviso");
  });

  /// Un foglio: il suo testo è il giornale delle celle.
  const offerSheet = async (): Promise<() => Promise<void>> => {
    const { offerRecreate } = await import("./state/recreate-note");
    return offerRecreate({ doc: "Conti.xlsx", vault: "/vault", text: "giornale" }, "document.deleted_dirty");
  };
  const sheetWrites = (host: FakeHost) =>
    [...host.atGate("writeDocument"), ...host.atGate("resourceWrite")].filter((call) => call.args[0] === "Conti.xlsx");

  for (const drafted of [true, false]) {
    it(`un foglio che manca non si scrive, e si dice dove sono le celle (${drafted ? "in bozza" : "solo qui"})`, async () => {
      const host = await start(VAULT);
      const drafts = keepDrafts(host);
      if (drafted) drafts.set("/vault:Conti.xlsx", "giornale");
      host.fault("readDocument", { kind: "not_found", message: "Conti.xlsx" });
      await (await offerSheet())();
      expect(sheetWrites(host)).toHaveLength(0);
      expect(toastText()).toContain("non si può ricreare da qui");
      expect(toastText()).toContain(drafted ? "è in bozza" : "solo in questo avviso");
    });
  }

  for (const choice of ["mine", "theirs"] as const) {
    it(`un foglio rinato si apre fermo in conflitto, e innesta le celle solo se lo si sceglie (${choice})`, async () => {
      const host = await start({ ...VAULT, "Conti.xlsx": "" }, [], undefined, null, [KEEP]);
      await (await offerSheet())();
      const { documentSessions } = await import("./state/document-session");
      expect(documentSessions.inspect("Conti.xlsx")).toMatchObject({ result: "conflitto", text: "giornale" });
      expect(sheetWrites(host)).toHaveLength(0);
      expect(toastOffers()).toHaveLength(0);
      expect(host.atGate("saveDraft").some((call) => call.args[0] === "Conti.xlsx" && call.args[1] === "giornale")).toBe(true);

      await waitFor("la scelta compare", () => banner() !== null);
      const { resolveDiscardingMine, resolveKeepingMine } = await import("./state/document-controller-save");
      await (choice === "mine" ? resolveKeepingMine : resolveDiscardingMine)("Conti.xlsx");
      await settle();
      expect(sheetWrites(host).map((call) => call.args[1])).toEqual(choice === "mine" ? ["giornale"] : []);
      expect(kept(host)).toHaveLength(0);
      expect(documentSessions.inspect("Conti.xlsx")).toMatchObject({ dirty: false, text: "" });
    });
  }

  it("il testo che una superficie tiene ancora conta come una modifica, e non si copre", async () => {
    const host = await orphaned();
    host.writeFromOutside("Benvenuto.md", BORN);
    const { openDocument } = await import("./state/document-controller");
    await openDocument("Benvenuto.md");
    await settle();
    const { documentSessions } = await import("./state/document-session");
    let held: string | null = `${BORN}tenuto`;
    const listeners: ((pending: boolean) => void)[] = [];
    documentSessions.attachSurface("Benvenuto.md", {
      id: "tiene",
      sync: () => {},
      pendingText: () => held,
      commitPending: () => {
        if (held === null) return "nothing";
        const text = held;
        held = null;
        documentSessions.acceptSurfaceChange("Benvenuto.md", "tiene", {
          text, operation: { edits: [{ from: BORN.length, to: BORN.length, deleted: "", inserted: "tenuto" }], beforeLength: BORN.length, afterLength: text.length },
        });
        for (const listener of listeners) listener(false);
        return undefined;
      },
      watchPending: (listener) => { listeners.push(listener); listener(true); return () => {}; },
    });
    toastOffers()[0]!.click();
    await waitFor("lo dice", () => toastText().includes("altre modifiche non salvate"));
    expect(documentSessions.text("Benvenuto.md")).toBe(`${BORN}tenuto`);
  });

  it("ricreata ma non aperta, lo dice senza far sembrare persa la nota", async () => {
    const host = await orphaned();
    const { panesWithDoc } = await import("./state/layout");
    const { panes } = await import("./state/document-controller-state");
    const pane = [...panes.values()][0]!;
    const broken = vi.spyOn(pane.root.classList, "toggle").mockImplementation(() => { throw new Error("riquadro guasto"); });
    offers()[0]!.click();
    await waitFor("il file torna", () => host.files()["Benvenuto.md"]?.includes(MINE) === true);
    try {
      const { recentNotices } = await import("./ui/notify");
      await waitFor("lo dice", () => recentNotices().some((notice) => notice.text.includes("è stata ricreata, ma non si apre")));
    } finally { broken.mockRestore(); }
    expect(panesWithDoc("Benvenuto.md").length).toBeLessThan(2);
    expect(toastOffers()).toHaveLength(0);
  });

  it("si apre col nome che l'host ha dato al file, anche se quello di prima era scomposto", async () => {
    const host = await start(VAULT);
    const { api } = host.module;
    const { resourceWrite } = api;
    api.resourceWrite = (id, ...rest) => resourceWrite(id.normalize("NFC"), ...rest);
    const { offerRecreate } = await import("./state/recreate-note");
    await offerRecreate({ doc: "Caff\u0065\u0301.md", vault: "/vault", text: "testo" }, "document.deleted_dirty")();
    const { activeDoc } = await import("./state/layout");
    expect(activeDoc()).toBe("Caff\u00e9.md");
  });
});

describe("segui un link dentro la nota", () => {
  it("un `[[#Sezione]]` chiede al kernel col documento che lo ospita", async () => {
    // Il gesto è il click sul wikilink **reso** senza pagina, e la cosa che si
    // guarda sta di qua dal confine: *quale domanda* è partita. Un
    // `[[#Sezione]]` non nomina una nota, nomina questa — e chi lo risolve non
    // può saperlo se non gli si dice da dove si sta guardando.
    const host = await start({
      "Benvenuto.md": "Vedi [[#Appunti]] più sotto.\n\n## Appunti\n\nEccoli.\n",
    });
    const { setMode } = await import("./panels/document");
    await setMode("reading");
    await settle();
    const link = document.querySelector<HTMLElement>(".pane-preview.markdown-rendered a.wikilink");
    expect(link, "la lettura non ha reso il wikilink").not.toBeNull();
    link!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle();

    const requested = host
      .atGate("queryIndex")
      .map((c) => c.args[0] as { kind: string; target?: { value: { page: string } }; from?: string | null })
      .filter((q) => q.kind === "resolve");
    expect(requested).toHaveLength(1);
    expect(requested[0]!.target?.value.page).toBe("");
    expect(requested[0]!.from).toBe("Benvenuto.md");
  });
});

describe("la palette flussa prima di un comando che scrive", () => {
  // Il flush-before-patch di M3: un comando che scrive documenti riscrive
  // file — il kernel muove i wikilink entranti, la rinomina sposta la nota —
  // e un buffer rimasto sporco li ricoprirebbe col testo di prima al
  // salvataggio successivo. È la stessa guardia di `nonInSalvo`
  // dell'esploratore, e si prova qui perché la palette è l'altro posto in cui
  // un comando parte: la spec dichiara `writes`, e chi invoca deve salvare
  // prima di calcolare le patch.
  //
  // La spec è quella vera di `vault.replace` (commands/provider.rs): due
  // testi obbligatori e raggio `documents`, cioè il comando che riscrive le
  // note sul disco. `note.create` non serve più qui: nella palette lo presenta
  // la «Nuova nota» della shell (`covers`), che non passa dal modulo.
  const specReplace: CommandSpec = {
    id: "vault.replace",
    title: "Sostituisci in tutte le note",
    description: "",
    keybinding: null,
    params: [
      { name: "find", title: "Cerca", description: "", kind: { kind: "text" }, required: true },
      { name: "replace", title: "Sostituisci con", description: "", kind: { kind: "text" }, required: true },
    ],
    scope: { writes: true, reach: "documents", reversible: true },
    surfaces: [],
  };

  /// Apre il lanciatore sui comandi con l'accordo di serie, cerca il comando
  /// del kernel e lo sceglie: prosegue nel modulo della palette. La riga si
  /// riconosce dal titolo e dalla portata scritta accanto, che ha soltanto un
  /// comando del kernel.
  async function chooseCommand(spec: CommandSpec): Promise<void> {
    const { scopeLabel } = await import("./ui/palette");
    document.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "p", ctrlKey: true, shiftKey: true }),
    );
    await settle();
    const input = document.querySelector<HTMLInputElement>(".launcher-input")!;
    input.value = spec.title;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const row = (): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>(".launcher-row")].find(
        (each) =>
          each.querySelector(".launcher-row-title")?.textContent === spec.title &&
          (each.querySelector(".launcher-row-main")?.textContent ?? "").includes(scopeLabel(spec)),
      );
    await waitFor(`il lanciatore offre «${spec.title}» del kernel`, () => row() !== undefined);
    row()!.click();
    await waitFor("la palette mostra il modulo", () => document.querySelector(".palette-form") !== null);
  }

  it("un buffer sporco si salva prima che vault.replace parta", async () => {
    const host = await start(VAULT, [], undefined, null, [specReplace]);
    typeInEditor("testo non ancora salvato");

    // Il lanciatore si apre sui comandi con la scorciatoia di default, come da
    // un browser, e il comando si sceglie da lì.
    await chooseCommand(specReplace);

    // Il comando ha due parametri: la palette mostra il form.
    const [find, replace] = [...document.querySelectorAll<HTMLInputElement>(".palette-form input")];
    find!.value = "gatto";
    replace!.value = "cane";
    // Il buffer si sporca subito prima dell'invio, a palette aperta:
    // l'autosave parte 400 ms dopo l'ultima battuta, e su una macchina carica
    // aprire la palette ne prende di più. Così non può arrivare prima del
    // comando, e un `writeDocument` prima di lui è soltanto il flush.
    typeInEditor("testo non ancora salvato");
    const form = document.querySelector<HTMLFormElement>(".palette-form")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();

    const flush = host.calls.findIndex((c) => c.gate === "writeDocument");
    const invoked = host.calls.findIndex(
      (c) => c.gate === "invokeCommand" && c.args[0] === "vault.replace",
    );
    expect(invoked, "vault.replace non è arrivato al kernel").toBeGreaterThan(-1);
    expect(flush, "il buffer sporco non è stato salvato affatto").toBeGreaterThan(-1);
    // **Il momento che conta.** Senza il flush, `writeDocument` non c'è (il
    // debounce di 400 ms non è scaduto) e il comando parte col testo solo in
    // RAM: `flush` sarebbe -1 e questa riga rossa.
    expect(flush, "il comando è partito prima del flush").toBeLessThan(invoked);
  });

  it("un comando di sola lettura non flussa", async () => {
    // La spec è quella vera di `search.open` (commands.rs): nessuno scope
    // dichiarato, quindi `read_only` per default. Un comando che non scrive
    // non deve pagare il giro del flush — e il banco lo prova col buffer
    // sporco: se la palette flussasse comunque, `writeDocument` avrebbe una
    // chiamata.
    const specSearchOpen: CommandSpec = {
      id: "search.open",
      title: "Cerca nel vault",
      description: "",
      keybinding: null,
      params: [{ name: "query", title: "Query", description: "", kind: { kind: "text" }, required: true }],
      scope: { writes: false, reach: "session", reversible: true },
      surfaces: [],
    };
    const host = await start(VAULT, [], undefined, null, [specSearchOpen]);

    await chooseCommand(specSearchOpen);

    const field = document.querySelector<HTMLInputElement>(".palette-form input")!;
    field.value = "rust";
    // Come sopra: il buffer si sporca subito prima dell'invio, perché
    // l'autosave non arrivi prima del comando.
    typeInEditor("testo non ancora salvato");
    const form = document.querySelector<HTMLFormElement>(".palette-form")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();

    const invoked = host.calls.findIndex(
      (c) => c.gate === "invokeCommand" && c.args[0] === "search.open",
    );
    expect(invoked, "search.open non è arrivato al kernel").toBeGreaterThan(-1);
    // L'autosave, 400 ms dopo la battuta, può arrivare dopo il comando; un
    // flush della palette verrebbe prima.
    expect(
      host.calls.slice(0, invoked).filter((c) => c.gate === "writeDocument"),
      "un comando di sola lettura non deve salvare i buffer",
    ).toHaveLength(0);
  });
});

describe("una nota tolta o spostata da Fub non è un fatto «da fuori» (IMP-154)", () => {
  const removedNotices = () => [...document.querySelectorAll<HTMLElement>('.sheet-notice[data-notice="removed"]')];
  const tabsOf = (name: string) =>
    [...document.querySelectorAll(".pane .tab")].filter((tab) => tab.textContent?.includes(name));
  const saidFromOutside = async (): Promise<boolean> => {
    const { recentNotices } = await import("./ui/notify");
    return recentNotices().some((n) => n.text.includes("da fuori"));
  };
  const twoPanesOnBenvenuto = async (): Promise<void> => {
    await splitRight();
    await waitFor("il secondo riquadro si apre", () => editorViews().length === 2);
    await settle();
    expect(tabsOf("Benvenuto")).toHaveLength(2);
  };

  it("cestinata dall'albero mentre è aperta in due riquadri, le linguette si chiudono con «è nel cestino»", async () => {
    const host = await start(VAULT);
    await twoPanesOnBenvenuto();

    await contextMenu(row("Benvenuto"), "Sposta nel cestino");
    await waitFor("la nota è nel cestino", () => host.trash().length === 1);
    await waitFor("le linguette si chiudono", () => tabsOf("Benvenuto").length === 0);
    await settle();

    // Il kernel dice che l'ha chiesto la persona (`user`): nessun riquadro
    // racconta che il file è sparito da sé.
    expect(removedNotices()).toHaveLength(0);
    expect(await saidFromOutside()).toBe(false);
    const { recentNotices } = await import("./ui/notify");
    // Resta l'avviso del gesto (il suo «Annulla» viene dall'esito del kernel,
    // che l'host finto non dà: lo prova `panels/trash.test.ts`).
    expect(recentNotices().some((n) => n.text === "«Benvenuto» è nel cestino.")).toBe(true);
  });

  it("cestinata da un comando del registro (la strada della palette), la linguetta si chiude senza «da fuori»", async () => {
    const host = await start(VAULT);
    await twoPanesOnBenvenuto();
    const { api } = await import("./host/ipc");

    // L'avviso del gesto, con «Annulla», lo mostra la palette dall'esito.
    await api.invokeCommand("note.trash", { doc: "Benvenuto.md" });
    await waitFor("le linguette si chiudono", () => tabsOf("Benvenuto").length === 0);
    await settle();
    expect(host.trash()).toHaveLength(1);
    expect(removedNotices()).toHaveLength(0);
    expect(await saidFromOutside()).toBe(false);
  });

  it("spostata e rinominata da Fub, le linguette la seguono col nome nuovo e non avvisano", async () => {
    const host = await start(VAULT);
    await twoPanesOnBenvenuto();
    const { api } = await import("./host/ipc");

    await api.invokeCommand("note.rename", { doc: "Benvenuto.md", to: "note/Accoglienza.md" });
    await waitFor("le linguette seguono il nome nuovo", () => tabsOf("Accoglienza").length === 2);
    await settle();
    expect(tabsOf("Benvenuto")).toHaveLength(0);
    expect(Object.keys(host.files())).toContain("note/Accoglienza.md");
    expect(removedNotices()).toHaveLength(0);
    expect(await saidFromOutside()).toBe(false);
  });

  it("tolta davvero da fuori, ognuno dei due riquadri lo dice come prima", async () => {
    const host = await start(VAULT);
    await twoPanesOnBenvenuto();

    host.removeFromOutside("Benvenuto.md");
    await waitFor("le linguette si chiudono", () => tabsOf("Benvenuto").length === 0);
    await waitFor("i riquadri lo dicono", () => removedNotices().length === 2);
    expect(removedNotices()[0]?.textContent).toContain("«Benvenuto» è stato rimosso da fuori");
  });
});
