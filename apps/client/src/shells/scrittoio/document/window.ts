// La finestra documento sui ganci dello Scrittoio.
//
// Il ponte è quello di `state/document-bridge.ts`: la finestra non ha IPC,
// resta in sola lettura finché la finestra principale non risponde, le manda
// ogni battuta, mostra le due scelte quando qualcosa resta in sospeso,
// rispecchia il suo tema e alla chiusura distrugge l'editor soltanto se il
// ponte non ha più niente da consegnare.
//
// Cambia ciò che si vede: il testo sta su un foglio con la sua linguetta e la
// sua testata, e lo stato è detto nella testata col punto e la parola dello
// stato di salvataggio. Le parole sono quelle che questa finestra sa: non
// conosce lo stato del salvataggio — lo possiede la sessione, di là dal ponte —
// ma sa se è collegata, se la finestra principale sta salvando, se qualcosa è
// rimasto in sospeso.
import { consegna } from "../../../avvio/consegna";
import { TextEngine } from "../../../editors/text/engine";
import { textProfileExtensions } from "../../../editors/text/profiles/by-id";
import { errorText } from "../../../host/errors";
import { t } from "../../../i18n/strings";
import { isFolderPage, pageName } from "../../../rules/mirrored";
import { formatChipOf } from "../../../ui/format-chip";
import {
  attachChildBridge,
  type ChildBridge,
  type DocumentWindowRequest,
} from "../../../state/document-bridge";
import { asksBeforeLeaving } from "../../../state/open-fields";
import { mount, mountMirroredTheme, type MirroredTheme } from "../../../theme/loader";
import { openLifetime } from "../../../ui/lifetime";
import { followWidthSteps, unfollowWidthSteps } from "../../../ui/width-steps";

/// Gli strati della serie, per quando il tema della finestra principale non è
/// ancora arrivato.
export interface SeriesFallback {
  readonly fonts: string;
  readonly sheetLight: string;
  readonly sheetDark: string;
  readonly skin: string;
}

/// Ciò che la testata dice della finestra. I nomi di `data-state` sono quelli
/// dello stato di salvataggio, perché la pelle li conosce già: il punto spento
/// a riposo, acceso mentre qualcosa è in corso, rosso quando serve una scelta.
type Link = "waiting" | "linked" | "saving" | "held" | "lost";

const LINK_STATE: Record<Link, string> = {
  waiting: "in_corso",
  linked: "salvato",
  saving: "in_corso",
  held: "fallito",
  lost: "fallito",
};

export function documentWindowRequest(search: string): DocumentWindowRequest | null {
  const query = new URLSearchParams(search);
  const surface = query.get("surface");
  const channel = query.get("channel");
  const document = query.get("document");
  const vault = query.get("vault");
  const session = query.get("session");
  const surfaceId = query.get("surfaceId");
  const profile = query.get("profile");
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  if (surface !== "document" || !channel || !document || !vault || !session || !surfaceId || !profile
    || !new RegExp(`^docwin-${uuid}$`).test(channel)
    || !new RegExp(`^${uuid}$`).test(session)
    || !new RegExp(`^remote:${uuid}$`).test(surfaceId)
    || !/^[a-z0-9-]{1,64}$/.test(profile)) return null;
  return { surface, channel, document, vault, session, surfaceId, profile };
}

/// Questa finestra non ha IPC: il tema è quello della finestra principale, che
/// lo manda dal ponte come strati già montati. Finché non arriva vale la serie
/// con la luce del sistema, per non mostrare una pagina nuda a chi trova la
/// sessione già chiusa.
function mountSeriesFallback(series: SeriesFallback): "light" | "dark" {
  const light = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = light;
  mount(series.fonts, "caratteri");
  mount(light === "dark" ? series.sheetDark : series.sheetLight, "foglio");
  mount(series.skin, "pelle");
  return light;
}

export function bootDocumentWindow(series: SeriesFallback): void {
  const request = documentWindowRequest(window.location.search);
  const root = document.getElementById("document-window");
  const sheet = document.getElementById("document-window-sheet");
  const state = document.getElementById("document-window-state");
  const choices = document.getElementById("document-window-conflict");
  const keep = document.getElementById("document-window-keep");
  const discard = document.getElementById("document-window-discard");
  // La serie prima di tutto: anche la finestra che non ha un documento da
  // mostrare lo dice vestita, non su una pagina nuda.
  const light = mountSeriesFallback(series);
  /// Il titolo della pagina, per chi ascolta: non si vede.
  const heading = document.getElementById("document-window-heading");
  /// La finestra non ha un documento valido: lo dice, e non monta altro. Il
  /// titolo resta: una pagina che dice una frase sola ha comunque un nome.
  const invalid = (): void => {
    if (!root) return;
    root.classList.add("document-window-invalid");
    root.textContent = t("windows.invalid_request");
    if (heading) root.prepend(heading);
  };
  if (!request || !root || !sheet || !state || !choices || !keep || !discard) {
    invalid();
    // La serie è montata: la frase si vede vestita, e lo strato d'avvio se ne va.
    void consegna();
    return;
  }
  keep.textContent = t("windows.keep_local");
  discard.textContent = t("windows.discard_local");
  const name = pageName(request.document);
  document.title = name;
  if (heading) heading.textContent = name;

  // La testata a riga unica, come sui riquadri della finestra principale
  // (`panels/document-head.ts`): il chip del formato, la cartella e il nome;
  // il percorso intero nel suggerimento. La linguetta, per chi ascolta, prende
  // il nome dalla testata.
  const tabs = document.getElementById("document-window-tabs");
  const docBox = document.getElementById("document-window-doc");
  const format = document.getElementById("document-window-format");
  const folder = document.getElementById("document-window-folder");
  const tabName = document.getElementById("document-window-name");
  const link = document.getElementById("document-window-link");
  tabs?.setAttribute("aria-label", t("region.document"));
  if (tabName) tabName.textContent = name;
  const chip = formatChipOf(request.document);
  if (format && chip) {
    const mark = document.createElement("i");
    mark.className = "ph-chip";
    mark.dataset.f = chip.key;
    mark.textContent = chip.label;
    format.replaceChildren(mark);
  }
  const parts = (isFolderPage(request.document) ? request.document.slice(0, request.document.lastIndexOf("/")) : request.document).split("/");
  if (folder) folder.textContent = parts.length > 1 ? parts[parts.length - 2]! : "";
  if (docBox) docBox.title = request.document;
  const say = (next: Link, detail: string): void => {
    if (!link) return;
    link.dataset.state = LINK_STATE[next];
    link.textContent = t(
      next === "linked" ? "windows.linked"
        : next === "waiting" ? "windows.waiting"
        : next === "held" ? "windows.held"
        : next === "lost" ? "windows.lost"
        : "windows.saving",
    );
    link.title = detail;
  };
  /// La finestra ha mostrato un testo: da lì in poi ha qualcosa da tenere.
  let bootstrapped = false;
  /// Qualcosa è rimasto in sospeso: il motivo sta sotto la testata, a parole, e
  /// la regione viva lo annuncia. Prima del primo testo la finestra non ha
  /// niente di suo da tenere: dice soltanto come riavere la nota.
  const hold = (reason: string): void => {
    const text = bootstrapped ? t("windows.local_error", { reason }) : t("windows.never_shown");
    state.dataset.kind = "error";
    state.textContent = text;
    say("held", text);
  };
  say("waiting", t("windows.waiting.detail"));

  const host = document.createElement("section");
  host.id = "document-window-panel";
  host.className = "document-window-editor pane-editor";
  host.setAttribute("role", "tabpanel");
  host.setAttribute("aria-label", request.document);
  // La finestra staccata scrive il sorgente (`profiles/by-id.ts`): detto qui,
  // il foglio prende la colonna e il margine della modalità Sorgente.
  if (request.profile === "markdown") host.dataset.markdownMode = "source";
  sheet.appendChild(host);
  let bridge: ChildBridge;
  // Il profilo lo ha risolto il registro della finestra principale: qui si
  // monta com'è. Un id che il testo non possiede è una richiesta non valida,
  // come una senza canale.
  const extensions = textProfileExtensions(request.profile, {
    documentId: request.document,
    openWikilink: (page, heading, block) => bridge.navigate({ kind: "wikilink", page, heading, block }),
    openPath: (target) => bridge.navigate({ kind: "path", path: target }),
    searchTag: (tag) => bridge.navigate({ kind: "tag", tag }),
    openFigure: (doc) => bridge.navigate({ kind: "figure", doc }),
  });
  if (!extensions) {
    invalid();
    void consegna();
    return;
  }
  // Le soglie di larghezza si seguono solo per una finestra valida: il ramo
  // sopra stacca `host` e `sheet` prima che l'osservatore li veda mai.
  followWidthSteps(host);
  // Il foglio della finestra è il suo riquadro (`.pane` in `document.html`):
  // la testata e la barra di formato leggono la sua larghezza.
  followWidthSteps(sheet);
  const editor = new TextEngine(host, {
    onChange: (change) => {
      try {
        bridge.sendEdit(change.text, change.operation);
      } catch (error) {
        editor.setReadOnly(true);
        hold(errorText(error));
        choices.hidden = false;
      }
    },
    onSelectionChange: () => {},
    extensions,
    theme: light,
  });
  editor.setReadOnly(true);

  // «Scarta» in due tempi, come la conferma della finestra principale ma
  // dentro la pagina (questa finestra non ha i dialoghi di sistema): la prima
  // pressione chiede alla finestra principale se il testo resterà nella
  // Cronologia e lo dice; la seconda lo scarta, e con la Cronologia soltanto
  // dopo che il testo c'è entrato. Una conservazione mancata non scarta niente.
  /// `null` finché non si è chiesto niente; poi se lo scarto conserva.
  let asking: boolean | null = null;
  /// Una domanda alla finestra principale è in corso: le scelte aspettano.
  let busy = false;
  const calm = (): void => {
    asking = null;
    discard.textContent = t("windows.discard_local");
  };
  const tell = (text: string): void => {
    state.dataset.kind = "error";
    state.textContent = text;
  };
  const working = (on: boolean): void => {
    busy = on;
    keep.toggleAttribute("disabled", on);
    discard.toggleAttribute("disabled", on);
  };
  /// Scelto: le due scelte vanno via subito, perché una seconda pressione prima
  /// della risposta della finestra principale non avrebbe più un conflitto.
  const settle = (): void => {
    choices.hidden = true;
    state.dataset.kind = "waiting";
    state.textContent = "";
    say("waiting", t("windows.waiting.detail"));
  };
  const discardChosen = async (): Promise<void> => {
    if (busy) return;
    working(true);
    try {
      if (asking === null) {
        tell(t("windows.discard.checking"));
        const keeps = await bridge.discardKeeps();
        asking = keeps;
        discard.textContent = t("windows.discard_confirm");
        tell(t(keeps ? "windows.discard.kept" : "windows.discard.lost"));
        return;
      }
      const keeps = asking;
      calm();
      if (!keeps) {
        bridge.resolveConflict("theirs");
        settle();
        return;
      }
      tell(t("windows.discard.keeping"));
      await bridge.discardKeeping();
      settle();
    } catch (error) {
      calm();
      const text = t("windows.discard.keep_failed", { reason: errorText(error) });
      tell(text);
      say("held", text);
    } finally {
      working(false);
      // Il fuoco resta sulla scelta che si è premuta, se si vede ancora.
      if (!choices.hidden) discard.focus();
    }
  };

  bridge = attachChildBridge(
    request,
    (text, operation) => {
      if (!bootstrapped) {
        bootstrapped = true;
        editor.setDoc(text);
      } else {
        editor.syncDoc({ text, operation });
      }
    },
    () => editor.getDoc(),
    (status) => {
      calm();
      editor.setReadOnly(status.kind !== "ready");
      choices.hidden = status.kind !== "error" || !bootstrapped;
      if (status.kind === "error") {
        hold(status.reason ?? "");
        return;
      }
      if (status.kind === "lost") {
        // Si legge, si seleziona e si copia; scrivere no, perché nessuno salva.
        tell(t("windows.lost.detail"));
        say("lost", t("windows.lost.detail"));
        return;
      }
      state.dataset.kind = status.kind;
      state.textContent = status.kind === "frozen" ? t("windows.saving") : "";
      if (status.kind === "frozen") say("saving", t("windows.saving"));
      else say("linked", t("windows.linked.detail"));
    },
    (theme: MirroredTheme) => {
      mountMirroredTheme(theme);
      editor.setTheme(theme.light === "light" ? "light" : "dark");
    },
    // Aperta su un titolo o un blocco: ci arriva, come la finestra principale.
    (at) => editor.revealByteOffset(at),
  );
  // La finestra documento vive quanto la pagina: il suo proprietario è questo
  // `Lifetime`, chiuso dallo stesso `pagehide` che smonta tutto il resto.
  const page = openLifetime();
  page.add(() => {
    unfollowWidthSteps(host);
    unfollowWidthSteps(sheet);
  });
  page.listen(keep, "click", () => {
    if (busy) return;
    calm();
    try {
      bridge.resolveConflict("mine");
      settle();
    } catch (error) {
      hold(errorText(error));
    }
  });
  // Chi torna qui per scrivere sa subito se di là c'è ancora qualcuno.
  page.listen(window, "focus", () => bridge.check());
  page.listen(discard, "click", () => void discardChosen());
  // Una ricarica non aspetta il ponte: se la finestra principale non ha ancora
  // confermato del testo, la webview chiede prima di lasciare la pagina. La
  // chiusura non passa di qui: la guida la finestra principale, che lo svuota.
  page.listen(window, "beforeunload", (event) => {
    if (asksBeforeLeaving(() => bridge.undelivered())) event.preventDefault();
  });
  page.listen(window, "pagehide", () => {
    // Il ponte dice se ha consegnato tutto: se no, l'editor resta, col testo
    // che la finestra principale non ha ancora ricevuto.
    if (bridge.dispose()) editor.destroy();
    page.close();
  }, { once: true });
  // La finestra è montata. Il tema rispecchiato dal ponte può non arrivare
  // mai: non si aspetta, e quando arriva cambia i colori sotto. Per questo la
  // consegna non riceve un tema, e non salva i colori della serie come se
  // fossero quelli scelti.
  void consegna({ vita: page });
}
