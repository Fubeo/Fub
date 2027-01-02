// @vitest-environment happy-dom
// Il visore web dalla finestra principale: un sito nuovo si apre soltanto dopo
// il sì, che lo ricorda; uno rifiutato non si apre e non si richiede a ogni
// redirect; ciò che non è https va al browser; la pagina si salva come nota
// dall'host.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry, ViewerEvent } from "../host/contract";

const fake = vi.hoisted(() => ({
  open: vi.fn(),
  control: vi.fn(),
  invoke: vi.fn(),
  setSetting: vi.fn(),
  settings: vi.fn(),
  heard: null as null | ((event: ViewerEvent) => void),
}));
vi.mock("../host/ipc", () => ({
  api: {
    viewerOpen: fake.open,
    viewerControl: fake.control,
    invokeCommand: fake.invoke,
    setSetting: fake.setSetting,
    onViewer: (handler: (event: ViewerEvent) => void) => {
      fake.heard = handler;
      return Promise.resolve(() => { fake.heard = null; });
    },
  },
}));
vi.mock("../host/query", () => ({ settings: fake.settings }));
vi.mock("../state/kernel", () => ({ onEvent: () => () => {} }));

import { mountWebViewer, openWebEmbed, openWebLink, openWebPage, viewerSite, type WebViewerPorts } from "./web-viewer";
import { openLifetime } from "./lifetime";

const entry = (key: string, value: SettingEntry["value"]): SettingEntry =>
  ({ spec: { key }, value, source: "default" }) as unknown as SettingEntry;

type Mocked = { [K in keyof WebViewerPorts]: ReturnType<typeof vi.fn<WebViewerPorts[K]>> };

function ports(answer = true): Mocked {
  return {
    confirm: vi.fn<WebViewerPorts["confirm"]>(async () => answer),
    notify: vi.fn<WebViewerPorts["notify"]>(),
    show: vi.fn<WebViewerPorts["show"]>(async () => {}),
    openExternal: vi.fn<WebViewerPorts["openExternal"]>(),
  };
}

let approved: string[] = [];
let links = false;

beforeEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
  approved = [];
  links = false;
  fake.settings.mockImplementation(async () => [entry("viewer.hosts", [...approved]), entry("viewer.links", links)]);
  fake.setSetting.mockImplementation(async (_key: string, value: string[]) => { approved = value; });
  fake.open.mockResolvedValue("fub-viewer");
  fake.control.mockResolvedValue(undefined);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const bar = () => document.querySelector<HTMLElement>(".web-viewer-bar")!;

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("visore web", () => {
  it("il sito è quello che il visore apre: https, porta 443, senza credenziali", () => {
    expect(viewerSite("https://It.Wikipedia.org/wiki/Lago?x#y")).toBe("it.wikipedia.org");
    expect(viewerSite("https://esempio.it:443/")).toBe("esempio.it");
    expect(viewerSite("http://esempio.it/")).toBeNull();
    expect(viewerSite("https://esempio.it:8443/")).toBeNull();
    expect(viewerSite("https://io@esempio.it/")).toBeNull();
    expect(viewerSite("javascript:alert(1)")).toBeNull();
  });

  it("un host con un carattere di controllo non è un sito, come per `viewer_host` in Rust", () => {
    for (const control of ["\u0000", "\u0001", "\u001f", "\u007f", "\u0085"]) {
      expect(viewerSite(`https://esem${control}pio.it/`)).toBeNull();
    }
  });

  it("senza visore il browser di sistema riceve soltanto un indirizzo http(s)", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
        expect(await openWebPage(url)).toBe(false);
        openWebLink(url, false);
      }
      expect(open).not.toHaveBeenCalled();
      expect(await openWebPage("https://esempio.it/")).toBe(true);
      openWebLink("http://esempio.it/", false);
      expect(open.mock.calls.map((call) => call[0])).toEqual(["https://esempio.it/", "http://esempio.it/"]);
    } finally {
      open.mockRestore();
    }
  });

  it("un sito nuovo si apre dopo il sì, che lo ricorda; la volta dopo non si chiede", async () => {
    const p = ports(true);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    expect(await viewer.open("https://esempio.it/lago")).toBe(true);
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(fake.setSetting).toHaveBeenCalledWith("viewer.hosts", ["esempio.it"]);
    expect(fake.open).toHaveBeenCalledWith("https://esempio.it/lago", "esempio.it", {
      allowRemote: true,
      allowlist: ["esempio.it"],
    });
    expect(bar().hidden).toBe(false);
    expect(bar().textContent).toContain("https://esempio.it/lago");

    expect(await viewer.open("https://esempio.it/monti")).toBe(true);
    expect(p.confirm).toHaveBeenCalledTimes(1);
  });

  it("un altro sito aperto mentre una domanda è davanti ha la sua subito dopo", async () => {
    const p = ports(true);
    const first = deferred<boolean>();
    p.confirm.mockImplementationOnce(() => first.promise);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    const one = viewer.open("https://uno.it/");
    await settle();
    const two = viewer.open("https://due.it/");
    const again = viewer.open("https://due.it/altra");
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);
    first.resolve(false);
    expect(await one).toBe(false);
    expect(await two).toBe(true);
    expect(await again).toBe(true);
    expect(p.confirm).toHaveBeenCalledTimes(2);
    expect(approved).toEqual(["due.it"]);
  });

  it("i redirect arrivati mentre una domanda è davanti non ne mettono in fila altre", async () => {
    const p = ports(false);
    const first = deferred<boolean>();
    p.confirm.mockImplementationOnce(() => first.promise);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    const one = viewer.open("https://uno.it/");
    await settle();
    fake.heard!({ kind: "blocked", url: "https://due.it/" } as ViewerEvent);
    fake.heard!({ kind: "blocked", url: "https://tre.it/" } as ViewerEvent);
    await settle();
    first.resolve(false);
    expect(await one).toBe(false);
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);
  });

  it("un indirizzo che nessun programma ha preso si dice, e non tocca la pagina mostrata", async () => {
    const p = ports(true);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard!({ kind: "not_opened", url: "https://esempio.it/" });
    await settle();
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("https://esempio.it/"), "guasto");
    expect(p.confirm).not.toHaveBeenCalled();
    expect(fake.open).not.toHaveBeenCalled();
  });

  it("un no non apre niente e non ricorda niente", async () => {
    const p = ports(false);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    expect(await viewer.open("https://esempio.it/")).toBe(false);
    expect(fake.open).not.toHaveBeenCalled();
    expect(fake.setSetting).not.toHaveBeenCalled();
    expect(bar().hidden).toBe(true);
  });

  it("ciò che non è https va al browser di sistema, senza domande", async () => {
    const p = ports(true);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    expect(await viewer.open("http://esempio.it/")).toBe(false);
    expect(p.openExternal).toHaveBeenCalledWith("http://esempio.it/");
    expect(p.confirm).not.toHaveBeenCalled();
    expect(fake.open).not.toHaveBeenCalled();
  });

  it("con il visore montato il browser di sistema riceve soltanto un indirizzo http(s)", async () => {
    const p = ports(true);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    await settle();
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "ftp://esempio.it/"]) {
      expect(await viewer.open(url)).toBe(false);
      expect(await openWebPage(url)).toBe(false);
      viewer.openLink(url, false);
      openWebLink(url, true);
    }
    await settle();
    expect(p.openExternal).not.toHaveBeenCalled();
    expect(p.confirm).not.toHaveBeenCalled();
    expect(fake.open).not.toHaveBeenCalled();
  });

  it("una pagina fermata su un altro sito chiede una volta; rifiutato, tace", async () => {
    approved = ["esempio.it"];
    const p = ports(false);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard?.({ kind: "blocked", url: "https://altro.it/a" });
    await settle();
    fake.heard?.({ kind: "blocked", url: "https://altro.it/b" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(p.confirm).toHaveBeenCalledWith(expect.stringContaining("altro.it"), expect.anything());
    expect(fake.open).not.toHaveBeenCalled();
  });

  it("i link delle note vanno al browser, al visore con l'Alt o con la preferenza", async () => {
    approved = ["esempio.it"];
    const p = ports(true);
    const life = openLifetime();
    mountWebViewer(life, document.body, p);
    await settle();
    openWebLink("https://esempio.it/", false);
    expect(p.openExternal).toHaveBeenCalledWith("https://esempio.it/");
    openWebLink("https://esempio.it/", true);
    await settle();
    expect(fake.open).toHaveBeenCalledTimes(1);
    life.close();

    links = true;
    const again = ports(true);
    mountWebViewer(openLifetime(), document.body, again);
    await settle();
    openWebLink("https://esempio.it/", false);
    await settle();
    expect(again.openExternal).not.toHaveBeenCalled();
    expect(fake.open).toHaveBeenCalledTimes(2);
  });

  it("una pagina incorporata si apre soltanto nel visore, col consenso di sempre (T37)", async () => {
    const external = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      // Senza visore montato non si apre niente: nemmeno il browser.
      const gone = openLifetime();
      mountWebViewer(gone, document.body, ports());
      gone.close();
      expect(await openWebEmbed("https://www.youtube.com/watch?v=abc")).toBe("unavailable");
      expect(external).not.toHaveBeenCalled();

      const refusing = ports(false);
      const life = openLifetime();
      mountWebViewer(life, document.body, refusing);
      await settle();
      expect(await openWebEmbed("https://www.youtube.com/watch?v=abc")).toBe("refused");
      expect(refusing.confirm).toHaveBeenCalledWith(expect.stringContaining("www.youtube.com"), expect.anything());
      expect(fake.open).not.toHaveBeenCalled();
      // Chiesto di nuovo, il consenso si richiede: il no vale per i redirect.
      expect(await openWebEmbed("https://www.youtube.com/watch?v=abc")).toBe("refused");
      expect(refusing.confirm).toHaveBeenCalledTimes(2);
      // Ciò che il visore non apre non va al browser di sistema.
      expect(await openWebEmbed("http://www.youtube.com/watch?v=abc")).toBe("unavailable");
      expect(refusing.openExternal).not.toHaveBeenCalled();
      life.close();

      const accepting = ports(true);
      mountWebViewer(openLifetime(), document.body, accepting);
      await settle();
      expect(await openWebEmbed("https://www.youtube.com/watch?v=abc")).toBe("opened");
      expect(fake.open).toHaveBeenCalledWith("https://www.youtube.com/watch?v=abc", "www.youtube.com", {
        allowRemote: true,
        allowlist: ["www.youtube.com"],
      });
      fake.open.mockRejectedValueOnce(new Error("finestra assente"));
      expect(await openWebEmbed("https://www.youtube.com/watch?v=def")).toBe("unavailable");
      expect(accepting.notify).toHaveBeenCalledWith(expect.any(String), "guasto");
      expect(external).not.toHaveBeenCalled();
    } finally {
      external.mockRestore();
    }
  });

  it("salva la pagina mostrata come nota dall'host e la apre", async () => {
    approved = ["esempio.it"];
    fake.invoke.mockResolvedValue({ notify: "Pagina salvata in Web/Lago.md.", effect: { kind: "navigate", doc: "Web/Lago.md" } });
    const p = ports(true);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/lago" });
    const save = Array.from(bar().querySelectorAll("button")).find((button) => button.textContent === "Salva come nota")!;
    save.click();
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("web.clip", { url: "https://esempio.it/lago" }, "apply");
    expect(p.notify).toHaveBeenCalledWith("Pagina salvata in Web/Lago.md.", "info");
    expect(p.show).toHaveBeenCalledWith("Web/Lago.md");

    fake.heard?.({ kind: "closed" });
    expect(bar().hidden).toBe(true);
  });

  it("i gesti della barra arrivano alla finestra; smontato, il visore se ne va", async () => {
    const life = openLifetime();
    mountWebViewer(life, document.body, ports());
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/" });
    const press = (label: string) =>
      Array.from(bar().querySelectorAll("button")).find((button) => button.textContent === label)!.click();
    press("Indietro");
    press("Ricarica");
    press("Chiudi");
    expect(fake.control.mock.calls.map(([action]) => action)).toEqual(["back", "reload", "close"]);
    life.close();
    expect(document.querySelector(".web-viewer-bar")).toBeNull();
    expect(fake.heard).toBeNull();
    const external = vi.spyOn(window, "open").mockReturnValue(null);
    await openWebPage("https://esempio.it/");
    expect(external).toHaveBeenCalled();
    external.mockRestore();
  });

  it("viewerSite usa la forma canonica del parser senza accettare ciò che il parser riparerebbe", () => {
    expect(viewerSite("https://bücher.de/")).toBe("xn--bcher-kva.de");
    expect(viewerSite("https://127.1/")).toBe("127.0.0.1");
    expect(viewerSite("https://Esempio.it:443/a")).toBe("esempio.it");
    expect(viewerSite("https:///percorso")).toBeNull();
  });

  it("un sito con accenti viene approvato, aperto e salvato con l'host canonico", async () => {
    fake.invoke.mockResolvedValue({ notify: "Pagina salvata.", effect: { kind: "done" } });
    const p = ports(true);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    expect(await viewer.open("https://bücher.de/libri")).toBe(true);
    expect(fake.setSetting).toHaveBeenCalledWith("viewer.hosts", ["xn--bcher-kva.de"]);
    expect(fake.open).toHaveBeenCalledWith("https://xn--bcher-kva.de/libri", "xn--bcher-kva.de", {
      allowRemote: true,
      allowlist: ["xn--bcher-kva.de"],
    });
    const save = Array.from(bar().querySelectorAll("button")).find((button) => button.textContent === "Salva come nota")!;
    save.click();
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("web.clip", { url: "https://xn--bcher-kva.de/libri" }, "apply");
  });

  it("un sito rifiutato torna a chiedere dopo la chiusura o il cambio pagina", async () => {
    approved = ["esempio.it"];
    const p = ports(false);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/uno" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/a" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);

    fake.heard?.({ kind: "closed" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/b" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(2);

    fake.heard?.({ kind: "navigated", url: "https://esempio.it/uno" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/c" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(3);

    fake.heard?.({ kind: "navigated", url: "https://esempio.it/due" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/d" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(4);
  });

  it("un no a un indirizzo aperto da una nota non zittisce un redirect del visore", async () => {
    const p = ports(false);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    expect(await openWebPage("https://altro.it/")).toBe(false);
    expect(p.confirm).toHaveBeenCalledTimes(1);
    fake.heard?.({ kind: "blocked", url: "https://altro.it/pagina" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(2);
  });

  it("la barra non torna indietro quando viewerOpen risponde dopo un redirect, una chiusura o un'altra apertura", async () => {
    approved = ["esempio.it"];
    const viewer = mountWebViewer(openLifetime(), document.body, ports(true));
    await settle();

    const redirected = deferred<string>();
    fake.open.mockReturnValueOnce(redirected.promise);
    const first = viewer.open("https://esempio.it/partenza");
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/arrivo" });
    redirected.resolve("fub-viewer");
    expect(await first).toBe(true);
    expect(bar().hidden).toBe(false);
    expect(bar().querySelector(".web-viewer-address")?.textContent).toBe("https://esempio.it/arrivo");

    const closed = deferred<string>();
    fake.open.mockReturnValueOnce(closed.promise);
    const second = viewer.open("https://esempio.it/chiusa");
    await settle();
    fake.heard?.({ kind: "closed" });
    closed.resolve("fub-viewer");
    expect(await second).toBe(true);
    expect(bar().hidden).toBe(true);

    const slow = deferred<string>();
    const fast = deferred<string>();
    fake.open.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    const older = viewer.open("https://esempio.it/prima");
    await settle();
    const newer = viewer.open("https://esempio.it/seconda");
    await settle();
    fast.resolve("fub-viewer");
    expect(await newer).toBe(true);
    expect(bar().querySelector(".web-viewer-address")?.textContent).toBe("https://esempio.it/seconda");
    slow.resolve("fub-viewer");
    expect(await older).toBe(true);
    expect(bar().querySelector(".web-viewer-address")?.textContent).toBe("https://esempio.it/seconda");
  });

  it("una lettura vecchia delle impostazioni non cancella un sito appena approvato", async () => {
    const stale = deferred<SettingEntry[]>();
    fake.settings.mockReturnValueOnce(stale.promise);
    const p = ports(true);
    const viewer = mountWebViewer(openLifetime(), document.body, p);

    expect(await viewer.open("https://esempio.it/a")).toBe(true);
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);

    stale.resolve([entry("viewer.hosts", []), entry("viewer.links", false)]);
    await settle();

    fake.settings.mockRejectedValueOnce(new Error("impostazioni assenti"));
    expect(await viewer.open("https://esempio.it/b")).toBe(true);
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(fake.open).toHaveBeenLastCalledWith("https://esempio.it/b", "esempio.it", {
      allowRemote: true,
      allowlist: ["esempio.it"],
    });
  });

  it("un reread in volo durante il consenso viene annullato e l'apertura in attesa prosegue", async () => {
    const answer = deferred<boolean>();
    const p = ports(true);
    p.confirm.mockReturnValueOnce(answer.promise);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    await settle();

    const first = viewer.open("https://esempio.it/a");
    await settle();

    const pendingRead = deferred<SettingEntry[]>();
    fake.settings.mockReturnValueOnce(pendingRead.promise);
    const second = viewer.open("https://esempio.it/b");
    await settle();

    answer.resolve(true);
    expect(await first).toBe(true);

    pendingRead.resolve([entry("viewer.hosts", []), entry("viewer.links", false)]);
    expect(await second).toBe(true);
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(fake.open).toHaveBeenLastCalledWith("https://esempio.it/b", "esempio.it", {
      allowRemote: true,
      allowlist: ["esempio.it"],
    });
  });

  it("due letture accavallate: vale la prima che risponde, non la lista di prima", async () => {
    approved = ["esempio.it"];
    const p = ports(false);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    await settle();

    const older = deferred<SettingEntry[]>();
    const newer = deferred<SettingEntry[]>();
    fake.settings.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const first = viewer.open("https://esempio.it/a");
    const second = viewer.open("https://esempio.it/b");
    older.resolve([entry("viewer.hosts", []), entry("viewer.links", false)]);
    expect(await first).toBe(false);
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(fake.open).not.toHaveBeenCalled();
    newer.resolve([entry("viewer.hosts", []), entry("viewer.links", false)]);
    expect(await second).toBe(false);
  });

  it("un sito tolto mentre la domanda è davanti non torna nella lista", async () => {
    approved = ["tolto.it"];
    const answer = deferred<boolean>();
    const p = ports(true);
    p.confirm.mockReturnValueOnce(answer.promise);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    const opening = viewer.open("https://esempio.it/a");
    await settle();
    approved = [];
    answer.resolve(true);
    expect(await opening).toBe(true);
    expect(fake.setSetting).toHaveBeenCalledWith("viewer.hosts", ["esempio.it"]);
  });

  it("una pagina aperta da una nota dimentica i rifiuti di quella di prima", async () => {
    approved = ["esempio.it"];
    const p = ports(false);
    const viewer = mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/uno" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/a" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(await viewer.open("https://esempio.it/due")).toBe(true);
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/due" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/b" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(2);
  });

  it("un no detto dopo il cambio pagina non zittisce la pagina nuova", async () => {
    approved = ["esempio.it"];
    const answer = deferred<boolean>();
    const p = ports(false);
    p.confirm.mockReturnValueOnce(answer.promise);
    mountWebViewer(openLifetime(), document.body, p);
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/uno" });
    fake.heard?.({ kind: "blocked", url: "https://altro.it/a" });
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/due" });
    answer.resolve(false);
    await settle();
    fake.heard?.({ kind: "blocked", url: "https://altro.it/b" });
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(2);
  });

  it("due clic su «Salva come nota» mentre il salvataggio è in volo fanno una sola nota", async () => {
    approved = ["esempio.it"];
    const first = deferred<{ notify: string; effect: { kind: "done" } }>();
    const second = deferred<{ notify: string; effect: { kind: "done" } }>();
    fake.invoke.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    mountWebViewer(openLifetime(), document.body, ports(true));
    await settle();
    fake.heard?.({ kind: "navigated", url: "https://esempio.it/lago" });
    const save = Array.from(bar().querySelectorAll("button")).find((button) => button.textContent === "Salva come nota")!;

    save.click();
    save.click();
    expect(fake.invoke).toHaveBeenCalledTimes(1);
    expect(save.getAttribute("aria-busy")).toBe("true");

    first.resolve({ notify: "Salvata.", effect: { kind: "done" } });
    await settle();
    expect(save.getAttribute("aria-busy")).toBeNull();

    save.click();
    expect(fake.invoke).toHaveBeenCalledTimes(2);
    second.resolve({ notify: "Salvata di nuovo.", effect: { kind: "done" } });
    await settle();
    expect(save.getAttribute("aria-busy")).toBeNull();
  });

  it("un salvataggio della lista fallito dopo lo smontaggio non mostra avvisi", async () => {
    const writing = deferred<void>();
    fake.setSetting.mockReturnValueOnce(writing.promise);
    const life = openLifetime();
    const p = ports(true);
    const viewer = mountWebViewer(life, document.body, p);
    await settle();

    const opening = viewer.open("https://esempio.it/lago");
    await settle();
    life.close();
    writing.reject(new Error("disco pieno"));
    expect(await opening).toBe(false);
    expect(p.notify).not.toHaveBeenCalled();
  });
});
