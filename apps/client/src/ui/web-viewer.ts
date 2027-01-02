// Il visore web, visto dalla finestra principale.
//
// La pagina gira in una finestra sua (`fub-viewer`, in `fub-app`): profilo
// isolato, nessun ponte verso l'host, soltanto https e soltanto i siti che
// l'utente ha approvato su questa macchina (`viewer.hosts`). Qui stanno le tre
// cose che a quella finestra mancano:
//
// - **il consenso.** Un sito che non è nella lista si apre soltanto dopo il sì,
//   e il sì lo aggiunge alla lista: le impostazioni lo mostrano e lo tolgono.
//   Una pagina che porta su un altro sito viene fermata dalla finestra, e qui
//   diventa la stessa domanda invece di un clic che non fa niente;
// - **la barra**, con l'indirizzo della pagina e i gesti: indietro, avanti,
//   ricarica, porta davanti, chiudi;
// - **il salvataggio come nota**: `web.clip` dell'host riscarica la pagina, la
//   converte in Markdown col clipper e la scrive con la fonte. Rilegge lui i
//   siti approvati: la shell non gli dice che cosa è stato concesso.
//
// Un indirizzo che non è https va al browser di sistema, come prima.
import { api } from "../host/ipc";
import type { SettingValue, ViewerAction, ViewerEvent } from "../host/contract";
import { errorText } from "../host/errors";
import { settings } from "../host/query";
import { t } from "../i18n/strings";
import { textButton } from "../kit/button";
import { onEvent } from "../state/kernel";
import type { ConfirmOptions } from "../platform/confirm";
import type { Lifetime } from "./lifetime";

export const VIEWER_HOSTS = "viewer.hosts";
export const VIEWER_LINKS = "viewer.links";
export const WEB_CLIP = "web.clip";

/// L'host di un indirizzo che il visore può aprire: https, senza credenziali,
/// sulla porta 443, nella forma canonica del parser URL (punycode, IPv4
/// esteso), così combacia con la finestra nativa e con `viewer_host`.
export function viewerSite(url: string): string | null {
  const trimmed = url.trim();
  const match = /^https:\/\/([^/?#]*)/i.exec(trimmed);
  if (!match) return null;
  const authority = match[1];
  if (!authority || authority.includes("@") || authority.startsWith("[")) return null;
  const [host, port, ...rest] = authority.split(":");
  if (rest.length > 0 || !host || (port !== undefined && port !== "443")) return null;
  if (/[\s\p{Cc}\\%]/u.test(host)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.port !== "" ||
      !parsed.hostname
    ) {
      return null;
    }
    return parsed.hostname;
  } catch {
    return null;
  }
}

export interface WebViewerPorts {
  confirm(message: string, opts: ConfirmOptions): Promise<boolean>;
  notify(message: string, level: "info" | "guasto"): void;
  /// Apre la nota appena salvata.
  show(doc: string): Promise<void>;
  /// Il browser di sistema, per ciò che il visore non apre.
  openExternal(url: string): void;
}

export interface WebViewer {
  /// Apre `url` nel visore, dopo il consenso se il sito è nuovo. `false` se non
  /// si è aperto: rifiutato, non https, o la finestra non c'è.
  open(url: string): Promise<boolean>;
  /// Un link web di una nota: nel visore se la preferenza lo vuole o se lo
  /// chiede l'Alt, altrimenti nel browser di sistema.
  openLink(url: string, viaViewer: boolean): void;
  /// Una pagina incorporata in una nota (T37): soltanto nel visore, col
  /// consenso di sempre; mai il browser di sistema.
  openEmbed(url: string): Promise<EmbedOpening>;
}

/// Com'è andata l'apertura di una pagina incorporata: aperta, rifiutata dalla
/// persona alla domanda del consenso, o il visore che non la apre (non https,
/// finestra assente o guasta: il guasto lo dice già il visore).
export type EmbedOpening = "opened" | "refused" | "unavailable";

/// Il visore della finestra, finché è montato.
let declared: WebViewer | null = null;

/// Un indirizzo che il ripiego del browser di sistema può aprire: http(s).
/// Un disegno o una nota possono portare qualunque schema.
const webAddress = (url: string): boolean => /^https?:\/\//i.test(url);

/// Apre una pagina nel visore della finestra; senza visore montato, nel
/// browser di sistema, e soltanto se è http(s).
export function openWebPage(url: string): Promise<boolean> {
  if (declared) return declared.open(url);
  if (!webAddress(url)) return Promise.resolve(false);
  window.open(url, "_blank", "noopener,noreferrer");
  return Promise.resolve(true);
}

/// Una pagina incorporata in una nota (T37): la apre soltanto il visore
/// della finestra. Senza visore montato non si apre niente: il browser di
/// sistema non è il visore isolato che il segnaposto promette.
export function openWebEmbed(url: string): Promise<EmbedOpening> {
  return declared ? declared.openEmbed(url) : Promise.resolve("unavailable");
}

/// Un link web cliccato in una nota. `viaViewer` è l'Alt del clic.
export function openWebLink(url: string, viaViewer: boolean): void {
  if (declared) declared.openLink(url, viaViewer);
  else if (webAddress(url)) window.open(url, "_blank", "noopener,noreferrer");
}

const listOf = (value: SettingValue | undefined): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export function mountWebViewer(life: Lifetime, parent: HTMLElement, ports: WebViewerPorts): WebViewer {
  let sites: string[] = [];
  let linksInViewer = false;
  /// Le domande sui siti nuovi non si accavallano. `refused` vale solo per i
  /// redirect della pagina mostrata nel visore: si svuota al cambio pagina,
  /// alla chiusura o quando il sito viene approvato. Ogni pagina ha il suo
  /// insieme, così un no arrivato dopo il cambio resta a quella di prima.
  let asking: { site: string; answer: Promise<boolean> } | null = null;
  let refused = new Set<string>();
  /// L'ultima lettura delle impostazioni cominciata e l'ultima accolta: due
  /// che si accavallano valgono entrambe, purché la più vecchia non torni
  /// sopra la più nuova.
  let readTurn = 0;
  let appliedTurn = 0;
  let moves = 0;
  let saving = false;
  let current = "";

  const bar = document.createElement("div");
  bar.className = "web-viewer-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("viewer.bar"));
  bar.hidden = true;
  const address = document.createElement("span");
  address.className = "web-viewer-address";
  const control = (action: ViewerAction) => {
    api.viewerControl(action).catch((error: unknown) => {
      if (!life.closed) ports.notify(t("viewer.failed", { reason: errorText(error) }), "guasto");
    });
  };
  const gesture = (label: string, onPress: () => void) => textButton({ label, onPress, lifetime: life });
  const saveButton = textButton({ label: t("viewer.save"), kind: "primary", onPress: () => void save(), lifetime: life });
  bar.append(
    address,
    gesture(t("viewer.back"), () => control("back")),
    gesture(t("viewer.forward"), () => control("forward")),
    gesture(t("viewer.reload"), () => control("reload")),
    gesture(t("viewer.focus"), () => control("focus")),
    saveButton,
    gesture(t("viewer.close"), () => control("close")),
  );
  parent.append(bar);
  life.add(() => bar.remove());

  const showAt = (url: string) => {
    if (url !== current) refused = new Set();
    current = url;
    address.textContent = url;
    bar.hidden = false;
  };

  async function reread(): Promise<void> {
    const turn = ++readTurn;
    // Senza impostazioni il visore chiede per ogni sito: la lista vuota è la
    // risposta prudente, non un guasto da dire.
    const entries = await settings().catch(() => null);
    if (!entries || life.closed || turn < appliedTurn) return;
    appliedTurn = turn;
    sites = listOf(entries.find((entry) => entry.spec.key === VIEWER_HOSTS)?.value);
    linksInViewer = entries.find((entry) => entry.spec.key === VIEWER_LINKS)?.value === true;
  }

  /// Il sì per `site`, chiesto una volta sola alla volta e ricordato. Chi apre
  /// un altro sito mentre una domanda è davanti ha la sua subito dopo; un
  /// redirect no: una pagina potrebbe metterne in fila quante ne vuole.
  async function consent(site: string, url: string, leaving: boolean): Promise<boolean> {
    while (!sites.includes(site)) {
      if (life.closed) return false;
      if (!asking) return ask(site, url, leaving);
      if (asking.site === site) return asking.answer;
      if (leaving) return false;
      // Un guasto della domanda di un altro sito lo dice chi l'ha fatta.
      await asking.answer.catch(() => false);
    }
    return true;
  }

  function ask(site: string, url: string, leaving: boolean): Promise<boolean> {
    const page = refused;
    const answer = (async () => {
      const yes = await ports.confirm(
        t(leaving ? "viewer.consent.leaving" : "viewer.consent.message", { site, url }),
        { title: t("viewer.consent.title"), okLabel: t("viewer.consent.ok") },
      );
      if (!yes || life.closed) {
        if (leaving && !life.closed) page.add(site);
        return false;
      }
      refused.delete(site);
      // La domanda può restare davanti a lungo: la lista si riscrive da quella
      // di adesso, o un sito tolto intanto tornerebbe dentro.
      await reread();
      if (life.closed) return false;
      const next = sites.includes(site) ? sites : [...sites, site];
      let saved = false;
      try {
        await api.setSetting(VIEWER_HOSTS, next);
        saved = true;
      } catch (error) {
        // Senza la lista scritta la finestra si apre lo stesso: il sì è stato
        // detto. Il salvataggio come nota, che la rilegge, lo dirà.
        if (!life.closed) {
          ports.notify(t("viewer.remember_failed", { site, reason: errorText(error) }), "guasto");
        }
      }
      sites = next;
      appliedTurn = ++readTurn;
      if (saved && !life.closed) void reread();
      return true;
    })().finally(() => {
      asking = null;
    });
    asking = { site, answer };
    return answer;
  }

  /// Il browser di sistema riceve soltanto http(s): `openExternal` non
  /// guarda lo schema, e un disegno o una nota possono portarne qualunque.
  function external(url: string): void {
    if (webAddress(url)) ports.openExternal(url);
  }

  /// Apre `url` di `site` nel visore, dopo il consenso.
  async function attempt(url: string, site: string, leaving: boolean): Promise<EmbedOpening> {
    const href = new URL(url.trim()).href;
    await reread();
    if (life.closed) return "unavailable";
    if (!(await consent(site, href, leaving))) return "refused";
    if (life.closed) return "unavailable";
    const move = ++moves;
    try {
      await api.viewerOpen(href, site, { allowRemote: true, allowlist: sites });
    } catch (error) {
      if (!life.closed) ports.notify(t("document.viewer_unavailable", { reason: errorText(error) }), "guasto");
      return "unavailable";
    }
    if (!life.closed && moves === move) showAt(href);
    return "opened";
  }

  async function open(url: string, leaving = false): Promise<boolean> {
    const site = viewerSite(url);
    if (!site) {
      external(url);
      return false;
    }
    return (await attempt(url, site, leaving)) === "opened";
  }

  /// Un embed non ripiega sul browser di sistema: ciò che il visore non apre
  /// resta chiuso.
  function openEmbed(url: string): Promise<EmbedOpening> {
    const site = viewerSite(url);
    return site ? attempt(url, site, false) : Promise.resolve("unavailable");
  }

  async function save(): Promise<void> {
    if (!current || saving) return;
    saving = true;
    saveButton.setAttribute("aria-busy", "true");
    try {
      const done = await api.invokeCommand(WEB_CLIP, { url: current }, "apply");
      if (life.closed) return;
      if (done.notify) ports.notify(done.notify, "info");
      if (done.effect.kind === "navigate") await ports.show(done.effect.doc);
    } catch (error) {
      if (!life.closed) ports.notify(t("viewer.save_failed", { reason: errorText(error) }), "guasto");
    } finally {
      saving = false;
      saveButton.removeAttribute("aria-busy");
    }
  }

  function heard(event: ViewerEvent): void {
    if (life.closed) return;
    if (event.kind === "closed") {
      moves++;
      refused = new Set();
      bar.hidden = true;
      current = "";
      return;
    }
    if (event.kind === "navigated") {
      if (event.url !== "about:blank") {
        moves++;
        showAt(event.url);
      }
      return;
    }
    if (event.kind === "not_opened") {
      ports.notify(t("viewer.not_opened", { url: event.url }), "guasto");
      return;
    }
    // Fermata dalla finestra: un sito nuovo si chiede, uno rifiutato tace, e
    // un indirizzo che il visore non apre mai va al browser solo se lo si vuole.
    const site = viewerSite(event.url);
    if (!site) {
      ports.notify(t("viewer.blocked", { url: event.url }), "guasto");
      return;
    }
    // Un sito già approvato ma fermato è una finestra aperta con la lista di
    // prima: si riapre con quella di adesso, senza domande.
    if (!sites.includes(site) && refused.has(site)) return;
    void open(event.url, true);
  }

  void api.onViewer(heard).then(
    (off) => (life.closed ? off() : life.add(off)),
    () => {
      // Un host senza visore non ha niente da raccontare.
    },
  );
  life.add(onEvent("setting_changed", ({ key }) => {
    if (key === VIEWER_HOSTS || key === VIEWER_LINKS) void reread();
  }));
  void reread();

  const viewer: WebViewer = {
    open: (url) => open(url),
    openLink: (url, viaViewer) => {
      if ((viaViewer || linksInViewer) && viewerSite(url)) void open(url);
      else external(url);
    },
    openEmbed,
  };
  declared = viewer;
  life.add(() => {
    if (declared === viewer) declared = null;
  });
  return viewer;
}
