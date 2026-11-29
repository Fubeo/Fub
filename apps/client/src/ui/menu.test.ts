// @vitest-environment happy-dom
//
// Le due finestrelle di `ui/menu.ts`, e la domanda che nessuno faceva loro:
// **cosa resta appeso quando si chiudono?**
//
// Erano due difetti misurati e sono uno solo: il menu contestuale registrava un
// `click` su `document` da dentro un `setTimeout`, e se il menu si chiudeva
// prima — con Escape, o scegliendo una voce da tastiera — quell'ascoltatore si
// attaccava un istante dopo a un menu che non c'era più, e restava lì fino al
// primo click qualunque; il selettore di icona, riaperto, si toglieva il nodo da
// sotto (`getElementById("icon-picker")?.remove()`) senza passare per il proprio
// `chiudi()`, e lasciava attaccati l'ascoltatore su `document` e la trappola del
// fuoco della finestrella precedente.
//
// Sono due sintomi della stessa causa — *chi registra non ha modo di
// disiscriversi* — e si chiudono insieme perché adesso i due condividono la
// forma: una `Lifetime` per finestrella aperta, e chiudere è chiuderla.
//
// # Come si guarda un ascoltatore che non deve esserci
//
// Emettendo l'evento e guardando chi risponde, mai aspettando. Per la trappola
// del fuoco la spia è `defaultPrevented` su un Tab: la trappola **mangia** il
// tasto, quindi un Tab che passa è un Tab che nessuno ha intercettato. È la
// forma scrivibile in `happy-dom`, dove il layout non esiste (buco n. 5 della
// [0112](../../../docs/decisions/0196-test-e-artefatti-generati.md)) e quindi non si può
// guardare *dove* è finito il fuoco.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setMotionDriver, setMotionPreference } from "../moto";
import { createManualDriver } from "../moto/driver";
import { closeContextMenu, menuKeyFoot, menuKeys, menuPointFor, pickIcon, registerMenuSearch, showContextMenu } from "./menu";
import { openLifetime } from "./lifetime";
import { WEBKIT_COMPOSING } from "../kit/testing";
import { mountFrameIcons } from "../shells/scrittoio/icons";
import { channels, contrast } from "../theme/contrast";
import sheetLight from "../theme/scrittoio/sheet-light.css?raw";
import sheetLightHigh from "../theme/scrittoio/sheet-light-high.css?raw";
import sheetDark from "../theme/scrittoio/sheet-dark.css?raw";
import sheetDarkHigh from "../theme/scrittoio/sheet-dark-high.css?raw";

/** Il nome che il menu dà a una parte della voce, senza quello del kit accanto. */
const menuPart = (part: Element): string => [...part.classList].filter((name) => !name.startsWith("kit-")).join(" ");

/** Un evento di mouse verosimile, che è tutto ciò che le due funzioni leggono. */
function clickEvent(): MouseEvent {
  return new MouseEvent("contextmenu", { clientX: 10, clientY: 10 });
}

/** Un Tab annullabile: torna l'evento, così si può chiedergli chi lo ha fermato. */
function tab(): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key: "Tab", cancelable: true, bubbles: true });
  document.dispatchEvent(e);
  return e;
}

describe("il menu contestuale", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: undefined,
    });
  });

  it("sta nell'area di lavoro, e nel dialogo modale quando l'area di lavoro è inerte sotto", () => {
    const workspace = document.createElement("div");
    workspace.id = "workspace";
    const own = document.createElement("button");
    workspace.append(own);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const inside = document.createElement("button");
    dialog.append(inside);
    document.body.append(workspace, dialog);
    showContextMenu(own, [{ label: "Uno", run: () => {} }]);
    expect(document.getElementById("context-menu")?.parentElement).toBe(workspace);
    closeContextMenu();
    // Lo spazio «Esporta in PDF» rende inerte l'area di lavoro: un menu lì
    // si vedrebbe e non si potrebbe cliccare.
    workspace.inert = true;
    showContextMenu(inside, [{ label: "Uno", run: () => {} }]);
    expect(document.getElementById("context-menu")?.parentElement).toBe(dialog);
    closeContextMenu();
    // Aperto in un punto (il sottomenu del dito): il dialogo che sta lì.
    const atPoint = vi.spyOn(document, "elementFromPoint").mockReturnValue(inside);
    showContextMenu({ x: 30, y: 40 }, [{ label: "Uno", run: () => {} }]);
    expect(atPoint).toHaveBeenCalledWith(30, 40);
    expect(document.getElementById("context-menu")?.parentElement).toBe(dialog);
    atPoint.mockRestore();
  });

  it("un menu chiuso prima del tempo non porta via quello dopo", () => {
    // Il menu si apre e si chiude subito — è il gesto di chi preme Escape, o
    // sceglie una voce col ritorno a capo. Poi il timer scatta.
    showContextMenu(clickEvent(), [{ label: "Rinomina", run: () => {} }]);
    closeContextMenu();
    vi.runAllTimers();

    // Un secondo menu, e un click qualunque prima che *il suo* timer sia
    // scattato: nessuno deve chiuderlo.
    showContextMenu(clickEvent(), [{ label: "Elimina", run: () => {} }]);
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(document.getElementById("context-menu")).not.toBeNull();
  });

  it("chiudere un menu stacca la trappola del fuoco", () => {
    showContextMenu(clickEvent(), [{ label: "Rinomina", run: () => {} }]);
    // Col fuoco scappato fuori, la trappola aperta lo riporta dentro: il Tab
    // dal menu stesso, invece, lo chiude (UX-206).
    (document.activeElement as HTMLElement | null)?.blur();
    expect(tab().defaultPrevented).toBe(true);

    closeContextMenu();
    expect(tab().defaultPrevented).toBe(false);
  });

  it("entra ed esce col moto, senza catturare il menu in una View Transition", () => {
    const start = vi.fn(() => {
      throw new Error("View Transition non disponibile nel WebKit della shell");
    });
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: start,
    });

    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }]);
    expect(document.getElementById("context-menu")).not.toBeNull();
    expect(start).not.toHaveBeenCalled();

    closeContextMenu();
    vi.runAllTimers();
    expect(start).not.toHaveBeenCalled();
  });
});
describe("tastiera e fuoco del menu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("entra sulla voce selezionata e mantiene un solo stop Tab", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    showContextMenu(clickEvent(), [
      { label: "Prima", run: () => {} },
      { label: "Scelta", selected: true, run: () => {} },
      { label: "Terza", run: () => {} },
    ]);

    const menu = document.getElementById("context-menu")!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
    expect(document.activeElement).toBe(items[1]);
    expect(items.map((item) => item.tabIndex)).toEqual([-1, 0, -1]);

    items[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
    expect(items.map((item) => item.tabIndex)).toEqual([-1, -1, 0]);
    items[2]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    items[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
    items[2]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
  });

  it("aperto col tasto destro del mouse non mette l'anello su una voce: la prima freccia la sceglie", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10, button: 2 }), [
      { label: "Prima", run: () => {} },
      { label: "Seconda", run: () => {} },
    ]);
    const menu = document.getElementById("context-menu")!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
    expect(document.activeElement, "il fuoco è nel menu, non su una voce").toBe(menu);
    expect(items.map((item) => item.tabIndex)).toEqual([0, -1]);
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    closeContextMenu();

    showContextMenu({ x: 10, y: 10 }, [
      { label: "Prima", run: () => {} },
      { label: "Seconda", run: () => {} },
    ], { pointer: true });
    const again = document.getElementById("context-menu")!;
    expect(document.activeElement).toBe(again);
    again.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement, "e la freccia su va all'ultima").toBe([...again.querySelectorAll("[role=menuitem]")][1]);
  });

  it("aprendosi sposta il fuoco una volta sola, dal puntatore e dalla tastiera", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      // In WebKit ogni `focus()` ricalcola lo stile della pagina: la trappola
      // metteva il fuoco sulla prima voce e il menu lo rimetteva subito dove
      // voleva lui, due ricalcoli nel fotogramma del clic.
      showContextMenu(clickEvent(), [{ label: "Prima", run: () => {} }, { label: "Seconda", run: () => {} }], { pointer: true });
      expect(focus).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(document.getElementById("context-menu"));
      closeContextMenu();
      vi.runAllTimers();
      expect(document.activeElement, "il fuoco torna da dove era partito").toBe(opener);

      focus.mockClear();
      showContextMenu(clickEvent(), [{ label: "Prima", run: () => {} }, { label: "Seconda", run: () => {} }], { pointer: false });
      expect(focus).toHaveBeenCalledTimes(1);
      expect(document.activeElement?.textContent).toContain("Prima");
    } finally {
      focus.mockRestore();
    }
  });

  it("attiva una sola volta e restituisce il fuoco anche chiudendo con Escape", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const run = vi.fn();
    showContextMenu(clickEvent(), [{ label: "Esegui", run }]);
    const item = document.querySelector<HTMLButtonElement>("[role=menuitem]")!;

    item.click();
    expect(run).toHaveBeenCalledTimes(1);
    item.click();
    expect(run).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement).toBe(opener);

    showContextMenu(clickEvent(), [{ label: "Chiudi", run }]);
    document.querySelector<HTMLElement>("#context-menu")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // UX-206: nei menu il Tab non faceva niente, il fuoco girava fra le voci.
  // Come nei menu WAI-ARIA, Tab e Maiusc+Tab chiudono il menu e lasciano al
  // browser il passo dal pulsante che l'aveva aperto al controllo dopo.
  it("Tab e Maiusc+Tab chiudono il menu e lasciano andare avanti il fuoco", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    for (const shiftKey of [false, true]) {
      opener.focus();
      showContextMenu(clickEvent(), [{ label: "Nota", run: () => {} }, { label: "Cartella", run: () => {} }], { pointer: false });
      const item = document.activeElement as HTMLElement;
      expect(item.getAttribute("role")).toBe("menuitem");
      const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      item.dispatchEvent(tab);
      expect(tab.defaultPrevented, "lo spostamento lo fa il browser").toBe(false);
      vi.runAllTimers();
      expect(document.getElementById("context-menu")).toBeNull();
      expect(document.activeElement, "il Tab riparte da chi ha aperto il menu").toBe(opener);
    }
  });

  // IMP-151: il clic nel testo con il menu aperto dava il fuoco all'editor, e
  // la chiusura del menu lo riportava al pulsante che l'aveva aperto. Le
  // battute dopo andavano al pulsante e si perdevano.
  it("un clic fuori su ciò che prende il fuoco glielo lascia; su ciò che non lo prende torna al pulsante", async () => {
    const opener = document.createElement("button");
    opener.textContent = "Ordina";
    const text = document.createElement("div");
    text.contentEditable = "true";
    text.tabIndex = 0;
    const plain = document.createElement("p");
    plain.textContent = "niente da mettere a fuoco";
    document.body.append(opener, text, plain);

    // Il menu col sottomenu aperto: nemmeno il sottomenu riporta il fuoco alla
    // sua voce, che sta per sparire.
    opener.focus();
    showContextMenu(opener, [{ label: "Formato", items: [{ label: "Grassetto", run: () => {} }] }]);
    vi.runAllTimers();
    const parent = document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!;
    parent.focus();
    parent.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    // Il clic del puntatore: il `mousedown` dà il fuoco, poi arriva il `click`.
    text.focus();
    text.click();
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement, "il fuoco resta nel testo cliccato").toBe(text);

    // Un clic su ciò che non prende il fuoco lo lascia al body: torna al pulsante.
    opener.focus();
    showContextMenu(opener, [{ label: "Esegui", run: () => {} }]);
    vi.runAllTimers();
    (document.activeElement as HTMLElement).blur();
    plain.click();
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement, "nessuno l'ha preso: torna al pulsante").toBe(opener);

    // Escape, dopo, torna al pulsante come sempre: la regola è del clic.
    showContextMenu(opener, [{ label: "Esegui", run: () => {} }]);
    vi.runAllTimers();
    document.querySelector<HTMLElement>("#context-menu")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(opener);
  });
});

describe("le voci a scelta", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("dicono il loro stato, mostrano i colori e restano comandi da un click", () => {
    const run = vi.fn();
    showContextMenu(clickEvent(), [
      { label: "Aurora", description: "Colori vivi", swatches: ["#15122c", "#8d6eff"], choice: "radio", checked: true, run },
      { label: "Inchiostro", choice: "radio", checked: false, run: () => {} },
      { label: "Solo qui", choice: "checkbox", checked: false, separator: true, run: () => {} },
      { label: "Semplice", run: () => {} },
    ]);
    const menu = document.getElementById("context-menu")!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button")];
    expect(items.map((item) => [item.getAttribute("role"), item.getAttribute("aria-checked")])).toEqual([
      ["menuitemradio", "true"],
      ["menuitemradio", "false"],
      ["menuitemcheckbox", "false"],
      ["menuitem", null],
    ]);
    const first = items[0]!;
    expect([...first.querySelectorAll<HTMLElement>(".menu-swatch")].map((swatch) => swatch.style.background))
      .toHaveLength(2);
    expect(first.querySelector(".menu-swatches")!.getAttribute("aria-hidden")).toBe("true");
    expect(first.querySelector(".menu-label")!.textContent).toBe("Aurora");
    expect(first.querySelector(".menu-description")!.textContent).toBe("Colori vivi");
    expect(first.querySelector(".menu-check")!.textContent).toBe("✓");
    expect(items[1]!.querySelector(".menu-check")!.textContent).toBe("");
    expect(items[3]!.querySelector(".menu-check")).toBeNull();
    // Il nome accessibile resta il nome, seguito dalla sua spiegazione.
    expect(first.textContent).toBe("AuroraColori vivi✓");
    first.click();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("le voci con un'icona", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("la disegnano prima del nome, nascosta ai lettori di schermo", () => {
    showContextMenu(clickEvent(), [
      { label: "Chiudi", icon: "close", run: () => {} },
      { label: "Senza", run: () => {} },
    ]);
    const [withIcon, without] = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    const picture = withIcon!.querySelector<HTMLElement>(".menu-icon")!;
    expect(picture.getAttribute("aria-hidden")).toBe("true");
    expect(picture.querySelector("svg")).not.toBeNull();
    expect([...withIcon!.children].map(menuPart)).toEqual(["menu-icon", "menu-label"]);
    // Il nome accessibile resta il nome: la figura non scrive niente.
    expect(withIcon!.textContent).toBe("Chiudi");
    // Una voce senza figura ne tiene il posto, vuoto, perché i nomi stiano allineati.
    expect([...without!.children].map(menuPart)).toEqual(["menu-icon", "menu-label"]);
    expect(without!.querySelector(".menu-icon")!.getAttribute("aria-hidden")).toBe("true");
    expect(without!.querySelector(".menu-icon")!.childElementCount).toBe(0);
    expect(without!.textContent).toBe("Senza");
  });

  it("senza nessuna figura non c'è nemmeno il posto, e una figura ignota non conta", () => {
    showContextMenu(clickEvent(), [
      { label: "Una", run: () => {} },
      { label: "Ignota", icon: "questa-icona-non-esiste", run: () => {} },
    ]);
    expect(document.querySelectorAll("#context-menu .menu-icon")).toHaveLength(0);
  });

  it("un'icona che non esiste non disegna niente: ne tiene il posto soltanto se un'altra voce ne ha una", () => {
    showContextMenu(clickEvent(), [{ label: "Ignota", icon: "questa-icona-non-esiste", run: () => {} }]);
    const item = document.querySelector<HTMLButtonElement>("#context-menu button")!;
    expect(item.querySelector(".menu-icon")).toBeNull();
    expect([...item.children].map(menuPart)).toEqual(["menu-label"]);
    showContextMenu(clickEvent(), [
      { label: "Ignota", icon: "questa-icona-non-esiste", run: () => {} },
      { label: "Nota", icon: "close", run: () => {} },
    ]);
    const [unknown, known] = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    expect(unknown!.querySelector(".menu-icon")!.childElementCount).toBe(0);
    expect(known!.querySelector(".menu-icon svg")).not.toBeNull();
  });

  it("un'anteprima sta al posto dell'icona, nascosta, coi suoi caratteri o il suo quadratino", () => {
    showContextMenu(clickEvent(), [
      { label: "Titolo", sample: { text: "Aa", css: { "font-weight": "700", color: "rgb(0 114 178)" } }, run: () => {} },
      { label: "Riquadro", sample: { text: "", css: { background: "rgb(230 159 0)", "border-style": "dashed" } }, run: () => {} },
      { label: "Nuovo stile…", icon: "questa-icona-non-esiste", run: () => {} },
    ]);
    const [text, box, command] = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    const sample = text!.querySelector<HTMLElement>(".menu-icon .menu-sample")!;
    expect(sample.closest(".menu-icon")!.getAttribute("aria-hidden")).toBe("true");
    expect(sample.textContent).toBe("Aa");
    expect(sample.style.fontWeight).toBe("700");
    expect(sample.classList.contains("menu-sample-box")).toBe(false);
    const square = box!.querySelector<HTMLElement>(".menu-sample")!;
    expect(square.classList.contains("menu-sample-box")).toBe(true);
    expect(square.style.borderStyle).toBe("dashed");
    // Il nome accessibile resta il nome, e chi non ha anteprima ne tiene il posto.
    expect(text!.querySelector(".menu-label")!.textContent).toBe("Titolo");
    expect(command!.querySelector(".menu-icon")!.childElementCount).toBe(0);
  });

  it("una voce a scelta con l'icona tiene il suo stato, col segno in fondo", () => {
    const run = vi.fn();
    showContextMenu(clickEvent(), [
      { label: "Acceso", icon: "close", choice: "radio", checked: true, run },
      { label: "Spento", icon: "minus", choice: "radio", checked: false, run: () => {} },
    ]);
    const items = [...document.querySelectorAll<HTMLButtonElement>("#context-menu button")];
    expect(items.map((item) => [item.getAttribute("role"), item.getAttribute("aria-checked")])).toEqual([
      ["menuitemradio", "true"],
      ["menuitemradio", "false"],
    ]);
    expect([...items[0]!.children].map(menuPart)).toEqual(["menu-icon", "menu-label", "menu-check"]);
    expect(items[0]!.querySelector(".menu-check")!.textContent).toBe("✓");
    expect(items[1]!.querySelector(".menu-check")!.textContent).toBe("");
    // La figura non cambia il nome della voce, né la sua azione.
    expect(items[0]!.textContent).toBe("Acceso✓");
    items[0]!.click();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("il selettore di icona", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it("riaprirlo non lascia appesa la finestrella di prima", () => {
    const choices: (string | null)[] = [];
    pickIcon(clickEvent(), (i) => choices.push(i));
    pickIcon(clickEvent(), (i) => choices.push(i));

    // Uno solo a schermo: è la parte che già funzionava.
    expect(document.querySelectorAll("#icon-picker")).toHaveLength(1);

    // Si chiude il secondo per la sua via — quella che passa da `chiudi()`.
    document.querySelector<HTMLButtonElement>("#icon-picker .icon-none")!.click();
    vi.runAllTimers();
    expect(choices).toEqual([null]);
    expect(document.getElementById("icon-picker")).toBeNull();

    // E adesso: chi risponde? Nessuno. Prima rispondeva la trappola del fuoco
    // della **prima** finestrella, che nessuno aveva mai sciolto — e mangiava
    // il linguetta di una superficie che non c'era più.
    expect(tab().defaultPrevented).toBe(false);
  });

  it("a metà di una composizione Invio ed Esc nel campo restano al metodo d'immissione", () => {
    const choices: (string | null)[] = [];
    pickIcon(clickEvent(), (i) => choices.push(i));
    const input = document.querySelector<HTMLInputElement>("#icon-picker input")!;
    input.value = "★";
    for (const name of ["Enter", "Escape"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...WEBKIT_COMPOSING }));
    }
    vi.runAllTimers();
    expect(choices).toEqual([]);
    expect(document.getElementById("icon-picker")).not.toBeNull();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    vi.runAllTimers();
    expect(choices).toEqual(["★"]);
  });

  it("scegliere un'emoji chiude e riporta la scelta una volta sola", () => {
    const choices: (string | null)[] = [];
    pickIcon(clickEvent(), (i) => choices.push(i));
    document.querySelector<HTMLButtonElement>("#icon-picker .icon-grid--emoji button")!.click();
    vi.runAllTimers();

    expect(choices).toEqual(["📝"]);
    expect(document.getElementById("icon-picker")).toBeNull();
    expect(tab().defaultPrevented).toBe(false);
  });

  it("è un dialogo modale col suo nome: la trappola del fuoco lo dice", () => {
    pickIcon(clickEvent(), () => {});
    const pop = document.getElementById("icon-picker")!;
    expect(pop.getAttribute("role")).toBe("dialog");
    expect(pop.getAttribute("aria-modal")).toBe("true");
    expect(pop.getAttribute("aria-label")).toBe("Scegli un'icona");
    expect(pop.contains(document.activeElement)).toBe(true);
  });

  it("le figure vengono prima delle emoji, ciascun gruppo col suo titolo", () => {
    pickIcon(clickEvent(), () => {});
    const pop = document.getElementById("icon-picker")!;
    const titles = [...pop.querySelectorAll<HTMLElement>(".icon-picker-title")];
    expect(titles.map((title) => title.textContent)).toEqual(["Figure", "Emoji"]);
    const [figures, emoji] = [...pop.querySelectorAll<HTMLElement>(".icon-grid")];
    expect(figures!.classList.contains("icon-grid--figures")).toBe(true);
    expect(emoji!.classList.contains("icon-grid--emoji")).toBe(true);
    // Ogni gruppo prende il nome dal suo titolo.
    expect(figures!.getAttribute("role")).toBe("group");
    expect(document.getElementById(figures!.getAttribute("aria-labelledby")!)).toBe(titles[0]);
    // Le figure, disegnate, con il valore e il nome per chi ascolta. Senza la
    // cornice nessuno disegna la stella, e la stella non si offre.
    const drawn = [...figures!.querySelectorAll<HTMLButtonElement>("button")];
    expect(drawn.map((button) => button.dataset.icon)).toEqual([
      "fub:vault", "fub:notes", "fub:book", "fub:calendar", "fub:home", "fub:flag", "fub:bulb",
      "fub:inbox", "fub:archive", "fub:image", "fub:heart", "fub:briefcase", "fub:people", "fub:music",
    ]);
    expect(drawn.every((button) => button.querySelector("svg") !== null)).toBe(true);
    expect(drawn[2]!.getAttribute("aria-label")).toBe("Libro");
    // Anche un'emoji dice il suo valore.
    expect(emoji!.querySelector<HTMLButtonElement>("button")!.dataset.icon).toBe("📝");
    // Il campo per incollarne una resta, e ha il fuoco.
    expect(document.activeElement).toBe(pop.querySelector("input"));
    pop.querySelector<HTMLButtonElement>(".icon-none")!.click();
    vi.runAllTimers();
  });

  it("con la cornice c'è anche la stella, dopo la casa", () => {
    const life = openLifetime();
    mountFrameIcons(life);
    try {
      pickIcon(clickEvent(), () => {});
      const values = [...document.querySelectorAll<HTMLButtonElement>("#icon-picker .icon-grid--figures button")].map((button) => button.dataset.icon);
      expect(values).toHaveLength(15);
      expect(values.slice(4, 6)).toEqual(["fub:home", "fub:star"]);
      document.querySelector<HTMLButtonElement>("#icon-picker .icon-none")!.click();
      vi.runAllTimers();
    } finally {
      life.close();
    }
  });

  it("scegliere una figura riporta `fub:<nome>`", () => {
    const choices: (string | null)[] = [];
    pickIcon(clickEvent(), (i) => choices.push(i));
    document.querySelector<HTMLButtonElement>('#icon-picker [data-icon="fub:heart"]')!.click();
    vi.runAllTimers();

    expect(choices).toEqual(["fub:heart"]);
    expect(document.getElementById("icon-picker")).toBeNull();
  });

  it("l'icona di oggi è premuta, le altre no", () => {
    pickIcon(clickEvent(), () => {});
    expect(document.querySelectorAll('#icon-picker [aria-pressed="true"]')).toHaveLength(0);
    vi.runAllTimers();
    pickIcon(clickEvent(), () => {}, { current: "fub:book" });
    const pressed = [...document.querySelectorAll<HTMLElement>('#icon-picker [aria-pressed="true"]')];
    expect(pressed.map((button) => button.dataset.icon)).toEqual(["fub:book"]);
    // Chiuso per la sua via: il caso dopo parte senza una trappola aperta.
    document.querySelector<HTMLButtonElement>("#icon-picker .icon-none")!.click();
    vi.runAllTimers();
  });

  it("Escape chiude il selettore e il fuoco torna dov'era", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const choices: (string | null)[] = [];
    pickIcon(clickEvent(), (i) => choices.push(i));
    expect(document.activeElement).not.toBe(opener);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    vi.runAllTimers();

    expect(document.getElementById("icon-picker")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(choices).toEqual([]);
  });
});

describe("un menu aperto da un pulsante", () => {
  // Il layout in happy-dom non c'è: il pulsante, il menu e la finestra
  // dicono le misure che il caso vuole.
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  let size: [number, number] = [0, 0];
  const saved = ["innerWidth", "innerHeight"].map((name) => [name, Object.getOwnPropertyDescriptor(window, name)] as const);
  const window_ = (width: number, height: number): void => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  };
  const button = (left: number, top: number): HTMLButtonElement => {
    const trigger = document.createElement("button");
    trigger.getBoundingClientRect = () => rect(left, top, 80, 24);
    document.body.appendChild(trigger);
    return trigger;
  };
  const open = (trigger: HTMLElement): HTMLElement => {
    showContextMenu(trigger, [{ label: "Una", run: () => {} }]);
    return document.getElementById("context-menu")!;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return this.id === "context-menu" ? rect(0, 0, size[0], size[1]) : rect(0, 0, 0, 0);
    });
  });

  afterEach(() => {
    closeContextMenu();
    vi.restoreAllMocks();
    vi.useRealTimers();
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) delete (window as unknown as Record<string, unknown>)[name];
      else Object.defineProperty(window, name, descriptor);
    }
  });

  it("gli si apre sotto, allineato a sinistra, staccato di poco", () => {
    window_(1024, 768);
    size = [160, 120];
    const menu = open(button(100, 200));
    expect([menu.style.left, menu.style.top, menu.style.maxHeight]).toEqual(["100px", "228px", ""]);
  });

  it("dove sotto non c'è posto e sopra ce n'è di più, si apre sopra senza coprirlo", () => {
    window_(1024, 700);
    size = [160, 200];
    // Sotto 64 e sopra 588: il menu, alto 200, finisce 4 prima del pulsante.
    const menu = open(button(100, 600));
    expect([menu.style.top, menu.style.maxHeight]).toEqual(["396px", ""]);
  });

  it("più alto del posto, scorre dalla parte dove ce n'è di più", () => {
    window_(1024, 400);
    size = [160, 500];
    // Sotto 214 e sopra 138: sotto, alto quanto il posto.
    let menu = open(button(100, 150));
    expect([menu.style.top, menu.style.maxHeight]).toEqual(["178px", "214px"]);
    // Sotto 64 e sopra 288: sopra, fino al margine della finestra.
    menu = open(button(100, 300));
    expect([menu.style.top, menu.style.maxHeight]).toEqual(["8px", "288px"]);
  });

  it("se cerca dappertutto, sotto tiene l'altezza del posto anche quando ci sta", () => {
    window_(1024, 768);
    size = [160, 120];
    const anchor = button(100, 200);
    showContextMenu(anchor, [{ label: "Una", run: () => {} }], { search: true, fullSearch: true });
    const menu = document.getElementById("context-menu")!;
    // Sotto 768 - 8 - (224 + 4) = 532: una ricerca che trova di più scorre lì.
    expect([menu.style.top, menu.style.maxHeight]).toEqual(["228px", "532px"]);
  });

  it("vicino al bordo destro si allinea al lato destro del pulsante", () => {
    window_(400, 768);
    size = [160, 120];
    const menu = open(button(300, 100));
    expect(menu.style.left).toBe("220px");
  });

  it("aperto da un gesto resta dove si è cliccato", () => {
    window_(1024, 768);
    size = [160, 120];
    showContextMenu(clickEvent(), [{ label: "Una", run: () => {} }]);
    const menu = document.getElementById("context-menu")!;
    expect([menu.style.left, menu.style.top, menu.style.maxHeight]).toEqual(["10px", "10px", ""]);
    expect(menu.style.transformOrigin).toBe("0px 0px");
  });

  it("spinto dal bordo, cresce ancora dal puntatore", () => {
    window_(1024, 768);
    size = [160, 300];
    // In basso a destra: il menu si ribalta sopra e a sinistra del puntatore,
    // e l'origine è il puntatore dentro il menu, cioè l'angolo in basso a destra.
    showContextMenu({ x: 1000, y: 700 }, [{ label: "Una", run: () => {} }]);
    const menu = document.getElementById("context-menu")!;
    expect([menu.style.left, menu.style.top]).toEqual(["840px", "460px"]);
    expect(menu.style.transformOrigin).toBe("160px 240px");
  });

  // Dalla tastiera su una cosa scelta (la scheda della lavagna, la riga del
  // cursore): il menu sa che cosa non coprire.
  const card = { left: 112, top: 421, right: 242, bottom: 485 };
  const fromKeys = (avoid = card): HTMLElement => {
    showContextMenu(menuPointFor(avoid), [{ label: "Una", run: () => {} }]);
    return document.getElementById("context-menu")!;
  };
  const place = (menu: HTMLElement): [string, string] => [menu.style.left, menu.style.top];

  it("dalla tastiera, dove sotto ci sta, resta sotto la cosa scelta", () => {
    window_(1280, 800);
    size = [316, 200];
    expect(place(fromKeys())).toEqual(["112px", "489px"]);
  });

  it("dalla tastiera, senza posto sotto, va sopra la cosa scelta invece di coprirla", () => {
    window_(1280, 800);
    size = [316, 320];
    // Spinto dal bordo starebbe a 472, sopra la scheda: va sopra, a 421 - 4 - 320.
    expect(place(fromKeys())).toEqual(["112px", "97px"]);
  });

  it("dalla tastiera, né sotto né sopra, le si apre accanto (la scheda della lavagna a 700 px)", () => {
    window_(700, 800);
    size = [316, 464];
    // Prima il menu andava a 112,328 sopra la scheda; ora a destra, allineato
    // al suo bordo alto finché la finestra lo lascia.
    const menu = fromKeys();
    expect(place(menu)).toEqual(["246px", "328px"]);
    expect(menu.style.transformOrigin).toBe("0px 93px");
    // Vicino al bordo destro si ribalta a sinistra del punto, e già così non
    // la copre: resta lì.
    expect(place(fromKeys({ left: 462, top: 524, right: 592, bottom: 567 }))).toEqual(["146px", "328px"]);
    // Una cosa larga che non lascia posto a destra: a sinistra di lei.
    expect(place(fromKeys({ left: 350, top: 300, right: 650, bottom: 700 }))).toEqual(["30px", "300px"]);
  });

  it("dalla tastiera, senza posto da nessuna parte, resta dentro la finestra", () => {
    window_(400, 500);
    size = [316, 464];
    expect(place(fromKeys({ left: 60, top: 100, right: 340, bottom: 300 }))).toEqual(["60px", "28px"]);
  });

  it("col mouse resta dove si è cliccato, anche sopra la cosa", () => {
    window_(700, 800);
    size = [316, 464];
    showContextMenu({ x: 152, y: 461 }, [{ label: "Una", run: () => {} }]);
    expect(place(document.getElementById("context-menu")!)).toEqual(["152px", "328px"]);
  });

  it("aperto sopra il pulsante, cresce dal suo lato", () => {
    window_(1024, 700);
    size = [160, 200];
    const menu = open(button(100, 600));
    expect(menu.style.transformOrigin).toBe("0px 200px");
    expect(open(button(100, 200)).style.transformOrigin).toBe("0px 0px");
  });
});

describe("i sottomenu a cascata", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  const press = (target: Element, key: string): KeyboardEvent => {
    const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };

  it("→ apre di lato col fuoco dentro, ← torna alla voce, e una scelta chiude tutto", async () => {
    const run = vi.fn();
    showContextMenu(clickEvent(), [
      { label: "Prima", run: () => {} },
      { label: "Formato", items: [{ label: "Grassetto", run }, { label: "Corsivo", run: () => {} }] },
    ]);
    const menu = document.getElementById("context-menu")!;
    const parent = menu.querySelectorAll<HTMLButtonElement>("[role=menuitem]")[1]!;
    expect(parent.getAttribute("aria-haspopup")).toBe("menu");
    expect(parent.getAttribute("aria-expanded")).toBe("false");
    parent.focus();
    press(parent, "ArrowRight");
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    const sub = document.querySelector<HTMLElement>(".context-submenu")!;
    expect(sub.getAttribute("aria-label")).toBe("Formato");
    expect(parent.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(sub.querySelector("[role=menuitem]"));

    press(document.activeElement!, "ArrowLeft");
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(document.activeElement).toBe(parent);
    expect(document.getElementById("context-menu")).not.toBeNull();

    parent.click();
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    document.querySelector<HTMLButtonElement>(".context-submenu [role=menuitem]")!.click();
    expect(run).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.querySelector(".context-submenu")).toBeNull();
  });

  it("Tab nel sottomenu chiude anche il menu da cui parte (UX-206)", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    showContextMenu(clickEvent(), [{ label: "Formato", items: [{ label: "Grassetto", run: () => {} }] }], { pointer: false });
    const parent = document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!;
    press(parent, "ArrowRight");
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    const tab = press(document.activeElement!, "Tab");
    expect(tab.defaultPrevented).toBe(false);
    vi.runAllTimers();
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("Escape nel sottomenu chiude solo lui, e il puntatore fermo lo apre dopo una pausa", async () => {
    showContextMenu(clickEvent(), [
      { label: "Altro", items: async () => [{ label: "Dentro", run: () => {} }] },
      { label: "Fuori", run: () => {} },
    ]);
    const [parent, other] = document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]");
    parent!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    expect(document.querySelector(".context-submenu")).toBeNull();
    await vi.advanceTimersByTimeAsync(260);
    expect(document.querySelector(".context-submenu")).not.toBeNull();

    press(document.querySelector(".context-submenu [role=menuitem]")!, "Escape");
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(document.getElementById("context-menu")).not.toBeNull();

    parent!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await vi.advanceTimersByTimeAsync(260);
    expect(document.querySelector(".context-submenu")).not.toBeNull();
    other!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await vi.advanceTimersByTimeAsync(260);
    expect(document.querySelector(".context-submenu")).toBeNull();
  });

  it("verso il sottomenu aperto il puntatore attraversa le voci senza chiuderlo", async () => {
    showContextMenu(clickEvent(), [
      { label: "Altro", items: async () => [{ label: "Dentro", run: () => {} }] },
      { label: "Fuori", run: () => {} },
    ]);
    const menu = document.getElementById("context-menu")!;
    const [parent, other] = document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]");
    parent!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await vi.advanceTimersByTimeAsync(110);
    const sub = document.querySelector<HTMLElement>(".context-submenu")!;
    sub.getBoundingClientRect = () => ({ left: 200, right: 360, top: 0, bottom: 200, width: 160, height: 200, x: 200, y: 0, toJSON: () => ({}) }) as DOMRect;
    // In diagonale verso il sottomenu: la voce sotto non lo chiude subito.
    menu.dispatchEvent(new PointerEvent("pointermove", { clientX: 100, clientY: 10 }));
    menu.dispatchEvent(new PointerEvent("pointermove", { clientX: 130, clientY: 30 }));
    other!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse", clientX: 130, clientY: 30 }));
    await vi.advanceTimersByTimeAsync(150);
    expect(document.querySelector(".context-submenu")).not.toBeNull();
    // Arrivato, il sottomenu resta.
    sub.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await vi.advanceTimersByTimeAsync(400);
    expect(document.querySelector(".context-submenu")).not.toBeNull();
  });

  it("allontanandosi dal sottomenu, la voce nuova lo chiude dopo una pausa breve", async () => {
    showContextMenu(clickEvent(), [
      { label: "Altro", items: async () => [{ label: "Dentro", run: () => {} }] },
      { label: "Fuori", run: () => {} },
    ]);
    const menu = document.getElementById("context-menu")!;
    const [parent, other] = document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]");
    parent!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    await vi.advanceTimersByTimeAsync(110);
    const sub = document.querySelector<HTMLElement>(".context-submenu")!;
    sub.getBoundingClientRect = () => ({ left: 200, right: 360, top: 0, bottom: 200, width: 160, height: 200, x: 200, y: 0, toJSON: () => ({}) }) as DOMRect;
    menu.dispatchEvent(new PointerEvent("pointermove", { clientX: 100, clientY: 10 }));
    menu.dispatchEvent(new PointerEvent("pointermove", { clientX: 60, clientY: 40 }));
    other!.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse", clientX: 60, clientY: 40 }));
    await vi.advanceTimersByTimeAsync(110);
    expect(document.querySelector(".context-submenu")).toBeNull();
  });

  it("chiudere il menu chiude anche il sottomenu aperto", async () => {
    showContextMenu(clickEvent(), [{ label: "Altro", items: [{ label: "Dentro", run: () => {} }] }]);
    document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!.click();
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    closeContextMenu();
    vi.runAllTimers();
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(tab().defaultPrevented).toBe(false);
  });
});

describe("la ricerca per iniziale e i gruppi", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("in un menu a tendina una lettera porta alla prossima voce che comincia così, accenti a parte", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    showContextMenu(trigger, [
      { label: "Taglia", run: () => {} },
      { label: "Copia", run: () => {} },
      { label: "Incolla", run: () => {} },
      { label: "Cerca", run: () => {} },
      { label: "È tutto", run: () => {} },
    ]);
    const items = [...document.querySelectorAll<HTMLButtonElement>("#context-menu [role=menuitem]")];
    items[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    items[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    items[3]!.dispatchEvent(new KeyboardEvent("keydown", { key: "e", bubbles: true }));
    expect(document.activeElement).toBe(items[4]);
  });

  it("le voci con un gruppo stanno in un gruppo con nome, staccato da una riga", () => {
    showContextMenu(clickEvent(), [
      { label: "Taglia", group: "Appunti", run: () => {} },
      { label: "Copia", group: "Appunti", run: () => {} },
      { label: "Cerca", run: () => {} },
    ]);
    const group = document.querySelector("#context-menu [role=group]")!;
    expect(group.getAttribute("aria-label")).toBe("Appunti");
    expect(group.querySelectorAll("[role=menuitem]")).toHaveLength(2);
    expect(document.querySelectorAll("#context-menu [role=separator]")).toHaveLength(1);
  });
});

describe("la barra sopra il menu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("vive quanto il menu, Tab ci entra e ne esce, un click dentro non chiude", () => {
    const unmount = vi.fn();
    showContextMenu(
      { x: 40, y: 200 },
      [{ label: "Copia", run: () => {} }],
      {
        stripLabel: "Formato",
        strip: (host) => {
          for (const name of ["G", "C"]) {
            const b = document.createElement("button");
            b.textContent = name;
            host.append(b);
          }
          return unmount;
        },
      },
    );
    const strip = document.querySelector<HTMLElement>(".context-strip")!;
    expect(strip.getAttribute("role")).toBe("toolbar");
    expect(strip.getAttribute("aria-label")).toBe("Formato");
    const item = document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!;
    expect(document.activeElement).toBe(item);
    const [bold, italic] = strip.querySelectorAll("button");
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(bold);
    tab();
    expect(document.activeElement).toBe(italic);
    tab();
    expect(document.activeElement).toBe(item);

    vi.runAllTimers();
    bold!.click();
    expect(document.getElementById("context-menu")).not.toBeNull();
    document.body.click();
    vi.runAllTimers();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(document.querySelector(".context-strip")).toBeNull();
    expect(unmount).toHaveBeenCalledTimes(1);
  });

  it("menuPointFor apre sotto il riquadro, mai in 0,0", () => {
    expect(menuPointFor({ left: 120.4, bottom: 300 })).toEqual({ x: 120, y: 304 });
    // Col riquadro intero, anche che cosa non coprire.
    expect(menuPointFor({ left: 120.4, top: 280, right: 200, bottom: 300 }))
      .toEqual({ x: 120, y: 304, avoid: { left: 120.4, top: 280, right: 200, bottom: 300 } });
  });
});

describe("la testata, la riga degli appunti e il piede", () => {
  const key = (target: EventTarget, name: string): KeyboardEvent => {
    const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const type = (text: string): void => {
    for (const ch of text) key(document.activeElement ?? document.body, ch);
  };
  const labels = (): string[] =>
    [...document.querySelectorAll<HTMLElement>("#context-menu .menu-items [role^=menuitem]")].map((b) => b.querySelector(".menu-label")!.textContent!);
  const clip = (label: string, run = (): void => {}) => ({ label, hint: "Ctrl+X", icon: "cut", run });

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("la testata dice che cosa si è toccato, non si sceglie e dà il nome al menu", () => {
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { header: { icon: "link", kind: "Link alla nota", name: "Media" } });
    const menu = document.getElementById("context-menu")!;
    const head = menu.querySelector<HTMLElement>(".menu-head")!;
    expect(head.textContent).toContain("Link alla nota");
    expect(head.querySelector(".menu-head-name")!.textContent).toBe("Media");
    expect(head.getAttribute("aria-hidden")).toBe("true");
    expect(head.querySelector("button, [tabindex]")).toBeNull();
    expect(menu.getAttribute("aria-label")).toBe("Link alla nota · Media");
  });

  it("gli appunti stanno in una riga di pulsanti in cima, solo se ne servono almeno due", () => {
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { clipboard: [clip("Taglia"), clip("Copia"), clip("Incolla")] });
    const row = document.querySelector<HTMLElement>("#context-menu .menu-clipboard")!;
    expect(row.getAttribute("role")).toBe("group");
    expect([...row.querySelectorAll("[role=menuitem]")].map((b) => b.textContent)).toEqual(["Taglia", "Copia", "Incolla"]);
    closeContextMenu();
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { clipboard: [clip("Incolla")] });
    expect(document.querySelector("#context-menu .menu-clipboard")).toBeNull();
    expect(labels()).toEqual(["Incolla", "Apri"]);
  });

  it("aperto da tastiera parte dalla prima voce: ↑ sale alla barra, ← e → ne cambiano la parte, ↓ dall'ultima ci torna", () => {
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }, { label: "Chiudi", run: () => {} }], {
      clipboard: [clip("Taglia"), clip("Copia"), clip("Incolla")],
      pointer: false,
    });
    const [cut, copy, paste] = [...document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-clipboard button")];
    const [open, close] = [...document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-items [role=menuitem]")];
    expect(document.activeElement, "la prima voce, non la barra").toBe(open);
    key(open!, "ArrowUp");
    expect(document.activeElement).toBe(cut);
    key(cut!, "ArrowLeft");
    expect(document.activeElement, "← si ferma alla prima parte").toBe(cut);
    key(cut!, "ArrowRight");
    key(copy!, "ArrowRight");
    expect(document.activeElement).toBe(paste);
    key(paste!, "ArrowRight");
    expect(document.activeElement, "→ si ferma all'ultima").toBe(paste);
    key(paste!, "ArrowLeft");
    expect(document.activeElement).toBe(copy);
    key(copy!, "ArrowDown");
    expect(document.activeElement).toBe(open);
    key(open!, "ArrowDown");
    expect(document.activeElement).toBe(close);
    key(close!, "ArrowDown");
    expect(document.activeElement, "↓ dall'ultima torna sulla parte accesa per ultima").toBe(copy);
    key(copy!, "ArrowUp");
    expect(document.activeElement, "↑ dalla barra va all'ultima voce").toBe(close);
  });

  it("la scelta è una sola: barra o elenco, accesa dal puntatore e ferma quando il puntatore esce", () => {
    showContextMenu(new MouseEvent("contextmenu", { clientX: 10, clientY: 10, button: 2 }), [
      { label: "Apri", run: () => {} },
      { label: "Chiudi", run: () => {} },
    ], { clipboard: [clip("Taglia"), clip("Copia")] });
    const menu = document.getElementById("context-menu")!;
    const bar = menu.querySelector<HTMLElement>(".menu-clipboard")!;
    const [cut, copy] = [...bar.querySelectorAll<HTMLButtonElement>("button")];
    const [open, close] = [...menu.querySelectorAll<HTMLButtonElement>(".menu-items [role=menuitem]")];
    const lit = (): Element[] => [...menu.querySelectorAll(".menu-lit")];
    const move = (target: Element): void => {
      target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    };
    expect(lit(), "aperto col mouse non accende niente").toEqual([]);
    move(open!);
    expect(lit(), "il primo movimento è il menu che nasce sotto il puntatore").toEqual([]);
    move(open!);
    expect(lit()).toEqual([open]);
    expect(document.activeElement).toBe(open);
    menu.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
    expect(lit(), "uscito il puntatore la voce resta accesa").toEqual([open]);
    move(copy!);
    expect(lit(), "mai due accese").toEqual([copy]);
    expect(bar.classList.contains("is-on")).toBe(true);
    expect(menu.querySelector<HTMLElement>(".menu-glide")!.hidden).toBe(true);
    key(copy!, "ArrowLeft");
    expect(lit()).toEqual([cut]);
    move(close!);
    expect(lit()).toEqual([close]);
    expect(bar.classList.contains("is-on")).toBe(false);
    expect(menu.querySelector<HTMLElement>(".menu-glide")!.hidden).toBe(false);
  });

  it("una parte degli appunti premuta si fa d'accento, poi il menu si chiude e il gesto si fa una volta", () => {
    const run = vi.fn();
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { clipboard: [clip("Taglia"), clip("Copia", run)], pointer: false });
    const bar = document.querySelector<HTMLElement>("#context-menu .menu-clipboard")!;
    const copy = bar.querySelectorAll<HTMLButtonElement>("button")[1]!;
    copy.click();
    copy.click();
    key(copy, "Enter");
    expect(copy.classList.contains("menu-pressed")).toBe(true);
    expect(bar.classList.contains("menu-pressed")).toBe(true);
    expect(run, "prima la spunta").not.toHaveBeenCalled();
    expect(document.getElementById("context-menu")).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.getElementById("context-menu")).toBeNull();
  });

  it("il piede è una fascia che invita a scrivere; il tasto di tutti i comandi sta sulla sua voce", () => {
    const off = registerMenuSearch({ hint: () => "Ctrl+Maiusc+P", run: () => {} });
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { pointer: false });
    const foot = document.querySelector<HTMLElement>("#context-menu .menu-foot")!;
    expect(foot.getAttribute("aria-hidden")).toBe("true");
    expect(foot.textContent).toBe("Scrivi per trovare altro");
    expect(foot.querySelector("kbd")).toBeNull();
    type("zz");
    expect(foot.classList.contains("menu-finding")).toBe(true);
    expect(foot.querySelector(".menu-foot-query")!.textContent).toBe("zz");
    const offer = document.querySelector<HTMLButtonElement>("#context-menu .menu-items [role=menuitem]")!;
    expect(offer.querySelector(".menu-hint")!.textContent).toBe("Ctrl Maiusc P");
    off();
  });

  it("scrivendo, prima le voci del menu e poi, sotto «Altri comandi», quelle che si trovano solo scrivendo", () => {
    showContextMenu(clickEvent(), [{ label: "Copia", run: () => {} }, { label: "Apri", run: () => {} }], {
      searchable: [{ label: "Copia il percorso", run: () => {} }],
      pointer: false,
    });
    type("cop");
    expect(labels()).toEqual(["Copia", "Copia il percorso"]);
    const heading = document.querySelector<HTMLElement>("#context-menu .menu-group-label")!;
    expect(heading.textContent).toBe("Altri comandi");
    const group = heading.closest(".menu-group")!;
    expect(group.getAttribute("role")).toBe("group");
    expect(group.querySelector(".menu-label")!.textContent).toBe("Copia il percorso");
    key(document.activeElement!, "Backspace");
    key(document.activeElement!, "Backspace");
    key(document.activeElement!, "Backspace");
    expect(document.querySelector("#context-menu .menu-group-label")).toBeNull();
    expect(labels()).toEqual(["Copia", "Apri"]);
  });

  it("un menu a tendina non ha piede: una lettera va all'iniziale", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    showContextMenu(trigger, [{ label: "Apri", run: () => {} }]);
    expect(document.querySelector("#context-menu .menu-foot")).toBeNull();
  });

  it("scrivere filtra le voci, anche dei sottomenu e quelle che si trovano solo scrivendo, col loro percorso", () => {
    showContextMenu(
      clickEvent(),
      [
        { label: "Apri", run: () => {} },
        { label: "Inserisci", items: [{ label: "Tabella", run: () => {} }, { label: "Riga orizzontale", run: () => {} }] },
      ],
      { searchable: [{ label: "Seleziona tutto", run: () => {} }], pointer: false },
    );
    type("tab");
    expect(labels()).toEqual(["Tabella"]);
    const hit = document.querySelector<HTMLElement>("#context-menu .menu-items [role=menuitem]")!;
    expect(hit.querySelector(".menu-path")!.textContent).toBe("Inserisci ›");
    expect(document.activeElement).toBe(hit);
    const foot = document.querySelector<HTMLElement>("#context-menu .menu-foot")!;
    expect(foot.querySelector(".menu-foot-query")!.textContent).toBe("tab");
    expect(foot.textContent, "il conto lo dice soltanto il menu che cerca dappertutto").not.toContain("voce");
    key(document.activeElement!, "Backspace");
    key(document.activeElement!, "Backspace");
    key(document.activeElement!, "Backspace");
    expect(labels()).toEqual(["Apri", "Inserisci"]);
    type("sel");
    expect(labels()).toEqual(["Seleziona tutto"]);
  });

  it("Esc svuota la ricerca prima di chiudere il menu", () => {
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }, { label: "Copia", run: () => {} }], { pointer: false });
    type("co");
    expect(labels()).toEqual(["Copia"]);
    key(document.activeElement!, "Escape");
    expect(document.getElementById("context-menu")).not.toBeNull();
    expect(labels()).toEqual(["Apri", "Copia"]);
    key(document.activeElement!, "Escape");
    expect(document.getElementById("context-menu")).toBeNull();
  });

  it("lo spazio entra nella ricerca solo dopo una lettera: prima sceglie la voce", () => {
    let runs = 0;
    showContextMenu(clickEvent(), [{ label: "Apri a lato", run: () => runs++ }, { label: "Apri", run: () => {} }], { pointer: false });
    type("apri a");
    expect(labels()).toEqual(["Apri a lato"]);
    expect(runs).toBe(0);
  });

  it("se non trova niente offre di cercare fra tutti i comandi con ciò che si è scritto", () => {
    const asked: string[] = [];
    const off = registerMenuSearch({ hint: () => "Ctrl+Maiusc+P", run: (query) => asked.push(query) });
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { pointer: false });
    type("zz");
    const offer = document.querySelector<HTMLButtonElement>("#context-menu .menu-items [role=menuitem]")!;
    expect(offer.textContent).toContain("Cerca «zz» fra tutti i comandi");
    offer.click();
    expect(asked).toEqual(["zz"]);
    expect(document.getElementById("context-menu")).toBeNull();
    off();
  });

  it("senza chi cerca fra tutti i comandi, dice soltanto che non c'è niente", () => {
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { pointer: false });
    type("zz");
    expect(labels()).toEqual([]);
    expect(document.querySelector("#context-menu .menu-empty")!.textContent).toBe("Niente qui");
  });
});

describe("il moto del menu", () => {
  let driver: ReturnType<typeof createManualDriver>;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    driver = createManualDriver();
    setMotionDriver(driver);
  });

  afterEach(() => {
    closeContextMenu();
    setMotionDriver(null);
    setMotionPreference("system");
    vi.useRealTimers();
  });

  it("aperto in un punto nasce da lì in 190 ms; le parti a 20 ms più 15 per posto, la ricerca al 9; l'icona salta (cxrow, cxpop)", () => {
    showContextMenu(clickEvent(), [
      { label: "Apri", run: () => {} },
      { label: "Chiudi", run: () => {} },
    ], { header: { icon: "notes", kind: "Link", name: "Media" }, clipboard: [{ label: "Taglia", run: () => {} }, { label: "Copia", run: () => {} }] });
    const menu = document.getElementById("context-menu")!;
    const play = driver.plays.find((p) => p.el === menu)!;
    expect([play.timing.duration, play.keyframes[0]!.transform]).toEqual([190, expect.stringContaining("scale(0.94")]);
    const icon = menu.querySelector(".menu-head > svg")!;
    const parts = driver.plays.filter((p) => p.el !== menu && p.el !== icon && menu.contains(p.el));
    const rows = [...menu.querySelectorAll(".menu-items [role=menuitem]")];
    expect(parts.map((p) => p.el)).toEqual([menu.querySelector(".menu-head"), menu.querySelector(".menu-clipboard"), ...rows, menu.querySelector(".menu-foot")]);
    expect(parts.map((p) => [p.timing.delay, p.timing.duration])).toEqual([[20, 240], [35, 240], [50, 240], [65, 240], [155, 240]]);
    expect(driver.plays.find((p) => p.el === icon)).toMatchObject({ timing: { duration: 340, delay: 40 }, keyframes: [{ transform: expect.stringContaining("rotate(-12deg)") }, {}] });
  });

  it("a tendina entra come i pannelli del prototipo: 140 ms, 4 px più su, scala 0,98", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    showContextMenu(trigger, [{ label: "Apri", run: () => {} }]);
    const play = driver.plays.find((p) => p.el.id === "context-menu")!;
    expect(play).toBeDefined();
    expect(play.timing.duration).toBe(140);
    expect(String(play.keyframes[0]!.transform)).toMatch(/translate\(0px, -4px\).*scale\(0\.98/);
  });

  it("il sottomenu entra da destra", async () => {
    showContextMenu(clickEvent(), [{ label: "Inserisci", items: [{ label: "Tabella", run: () => {} }] }], { pointer: false });
    const parent = document.querySelector<HTMLButtonElement>("#context-menu [role=menuitem]")!;
    parent.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await vi.runAllTimersAsync();
    const sub = document.querySelector<HTMLElement>(".context-submenu")!;
    const play = driver.plays.find((p) => p.el === sub)!;
    expect(play.keyframes[0]!.transform).toContain("translate(12px");
    expect(play.timing.duration).toBeLessThanOrEqual(200);
  });

  it("la barra sopra il menu esce con la sua immagine intera, smontata solo dopo", () => {
    // jsdom non misura: senza un riquadro l'uscita non lascerebbe immagini.
    const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains("context-strip") ? 16 + 30 * this.childElementCount : 120;
      return DOMRect.fromRect({ x: 40, y: 150, width, height: 36 });
    });
    const seenAtUnmount: string[] = [];
    try {
      showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], {
        strip: (host) => {
          const bar = document.createElement("div");
          bar.className = "mini-bar";
          bar.append(document.createElement("button"), document.createElement("button"));
          host.append(bar);
          return () => {
            const ghost = document.querySelector('.context-strip[aria-hidden="true"]');
            seenAtUnmount.push(ghost?.querySelectorAll(".mini-bar button").length.toString() ?? "senza immagine");
            bar.remove();
          };
        },
      });
      closeContextMenu();
      const ghost = document.querySelector<HTMLElement>('.context-strip[aria-hidden="true"]');
      expect(ghost).not.toBeNull();
      expect(ghost!.style.width).toBe("46px");
      expect(ghost!.querySelectorAll(".mini-bar button")).toHaveLength(2);
      expect(seenAtUnmount).toEqual(["2"]);
      expect(document.querySelector('.context-strip:not([aria-hidden="true"])')).toBeNull();
    } finally {
      measure.mockRestore();
    }
  });

  it("col moto ridotto non si muove affatto, e una parte premuta si fa subito", () => {
    setMotionPreference("reduced");
    const run = vi.fn();
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }], { clipboard: [{ label: "Taglia", run: () => {} }, { label: "Copia", run }] });
    expect(driver.plays).toHaveLength(0);
    document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-quick")[1]!.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.getElementById("context-menu")).toBeNull();
  });
});

describe("«Copia come» nella riga", () => {
  const key = (target: EventTarget, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  };
  const copyAs = (runs: string[]) => ({
    label: "Copia come",
    items: [
      { label: "Markdown", icon: "copy-markdown", run: () => void runs.push("md") },
      { label: "HTML", icon: "copy-html", run: () => void runs.push("html") },
      { label: "testo senza formattazione", run: () => void runs.push("text") },
    ],
  });

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("la formula tiene in riga i suoi segni, anche quando le scelte sono due", () => {
    const formula = (withImage: boolean) => ({
      label: "Copia come",
      items: [
        { label: "LaTeX", icon: "copy-latex", run: () => {} },
        ...(withImage ? [{ label: "immagine", icon: "copy-image", run: () => {} }] : []),
        { label: "equazione", icon: "copy-equation", run: () => {} },
      ],
    });
    for (const [withImage, names] of [
      [true, ["Copia come LaTeX", "Copia come immagine", "Copia come equazione"]],
      [false, ["Copia come LaTeX", "Copia come equazione"]],
    ] as const) {
      showContextMenu(clickEvent(), [{ label: "Modifica", run: () => {} }, formula(withImage)], { pointer: false });
      const signs = [...document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-choices .menu-choice")];
      expect(signs.map((b) => b.getAttribute("aria-label"))).toEqual(names);
      expect(signs.map((b) => b.querySelector("svg")?.getAttribute("data-icon"))).toEqual(
        withImage ? ["copy-latex", "copy-image", "copy-equation"] : ["copy-latex", "copy-equation"],
      );
      expect(document.querySelector("#context-menu [aria-haspopup]"), "niente sottomenu").toBeNull();
      closeContextMenu();
    }
  });

  it("tiene i tre segni nella riga, col nome del formato per chi ascolta e per chi guarda la riga accesa", () => {
    const runs: string[] = [];
    showContextMenu(clickEvent(), [{ label: "Apri", run: () => {} }, copyAs(runs)], { pointer: false });
    const row = document.querySelector<HTMLElement>("#context-menu .menu-choices")!;
    expect(row.getAttribute("role")).toBe("group");
    const signs = [...row.querySelectorAll<HTMLButtonElement>(".menu-choice")];
    expect(signs.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Copia come Markdown",
      "Copia come HTML",
      "Copia come testo senza formattazione",
    ]);
    expect(signs.every((b) => b.querySelector("svg") !== null), "il testo trova il suo segno dal nome").toBe(true);
    expect(document.querySelector("#context-menu [aria-haspopup]"), "niente sottomenu").toBeNull();
    const name = row.querySelector(".menu-choice-name")!;
    expect(name.textContent).toBe("");

    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement).toBe(signs[0]);
    expect(row.classList.contains("menu-lit")).toBe(true);
    expect(name.textContent).toBe("Markdown");
    key(signs[0]!, "ArrowRight");
    expect(document.activeElement).toBe(signs[1]);
    expect(name.textContent).toBe("HTML");
    key(signs[1]!, "ArrowRight");
    key(signs[2]!, "ArrowRight");
    expect(document.activeElement, "→ si ferma all'ultimo").toBe(signs[2]);
    expect(row.querySelector(".menu-label")!.textContent).toBe("Copia cometesto senza formattazione");
    key(signs[2]!, "ArrowLeft");
    expect(name.textContent).toBe("HTML");
    key(signs[1]!, "ArrowUp");
    expect(name.textContent, "spenta la riga, il nome sparisce").toBe("");
    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement, "la riga ricorda la scelta").toBe(signs[1]);

    signs[1]!.click();
    key(signs[1]!, "Enter");
    expect(signs[1]!.classList.contains("menu-pressed")).toBe(true);
    expect(runs).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(runs).toEqual(["html"]);
    expect(document.getElementById("context-menu")).toBeNull();
  });

  it("più di tre scelte, o una senza segno, restano un sottomenu", () => {
    showContextMenu(clickEvent(), [
      { label: "Esporta", items: [{ label: "PDF", run: () => {} }, { label: "Word", run: () => {} }] },
    ], { pointer: false });
    expect(document.querySelector("#context-menu .menu-choices")).toBeNull();
    expect(document.querySelector("#context-menu [aria-haspopup]")).not.toBeNull();
  });
});

describe("il menu che cerca dappertutto", () => {
  const key = (target: EventTarget, name: string): KeyboardEvent => {
    const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const type = (text: string): void => {
    for (const ch of text) key(document.activeElement ?? document.body, ch);
  };
  const rows = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-items [role^=menuitem]")];
  const labels = (): string[] => rows().map((b) => b.querySelector(".menu-label")!.textContent!);
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Voce a${i}`, run: () => {} }));
  let trigger: HTMLButtonElement;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    trigger = document.createElement("button");
    document.body.appendChild(trigger);
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("senza l'opzione, la ricerca resta col suo tetto e salta le voci spente", () => {
    showContextMenu(clickEvent(), [...many(20), { label: "Voce spenta", disabled: true }], { pointer: false });
    type("voce");
    expect(rows()).toHaveLength(9);
    expect(labels()).not.toContain("Voce spenta");
  });

  it("trova tutte le voci, anche cento, e il piede le conta", () => {
    showContextMenu(trigger, many(120), { search: true, fullSearch: true, pointer: false });
    type("a");
    expect(rows()).toHaveLength(120);
    expect(document.querySelector("#context-menu .menu-foot")!.textContent).toContain("120 voci");
  });

  it("le spente vengono dopo le accese, col loro perché, e il percorso distingue i nomi uguali", () => {
    showContextMenu(
      trigger,
      [
        { label: "Home", items: [{ label: "Bordi", disabled: true, description: "Prima seleziona una cella" }, { label: "Copia", run: () => {} }] },
        { label: "Tabella", items: [{ label: "Bordi", run: () => {} }] },
      ],
      { search: true, fullSearch: true, reachDisabled: true, pointer: false },
    );
    type("bordi");
    expect(labels()).toEqual(["Bordi", "Bordi"]);
    const [on, off] = rows();
    expect(on!.querySelector(".menu-path")!.textContent).toBe("Tabella ›");
    expect(off!.querySelector(".menu-path")!.textContent).toBe("Home ›");
    expect(off!.getAttribute("aria-disabled")).toBe("true");
    expect(off!.querySelector(".menu-description")!.textContent).toBe("Prima seleziona una cella");
  });

  it("trova nei sottomenu preparati quando servono, anche annidati", async () => {
    showContextMenu(
      trigger,
      [{ label: "Formule", items: [{ label: "Funzioni", items: async () => [{ label: "SOMMA", run: () => {} }] }] }],
      { search: true, fullSearch: true, pointer: false },
    );
    type("som");
    await vi.waitFor(() => expect(labels()).toEqual(["SOMMA"]));
    expect(rows()[0]!.querySelector(".menu-path")!.textContent).toBe("Formule › Funzioni ›");
  });

  it("senza risultati dice che non c'è niente, senza il rimando agli altri comandi", () => {
    const off = registerMenuSearch({ hint: () => "Ctrl+Maiusc+P", run: () => {} });
    showContextMenu(trigger, many(3), { search: true, fullSearch: true, pointer: false });
    type("zz");
    expect(rows()).toHaveLength(0);
    expect(document.querySelector("#context-menu .menu-empty")!.textContent).toBe("Niente qui");
    off();
  });

  it("le voci spente si raggiungono con le frecce e non si attivano", () => {
    const run = vi.fn();
    showContextMenu(trigger, [{ label: "Prima", run: () => {} }, { label: "Spenta", disabled: true, run }, { label: "Terza", run: () => {} }], {
      reachDisabled: true,
      pointer: false,
    });
    const [, off] = rows();
    key(document.activeElement!, "ArrowDown");
    expect(document.activeElement).toBe(off);
    expect(key(off!, "Enter").defaultPrevented).toBe(true);
    off!.click();
    expect(run).not.toHaveBeenCalled();
    expect(document.getElementById("context-menu")).not.toBeNull();
  });

  it("una lettera scritta in un sottomenu cerca dal menu principale", async () => {
    showContextMenu(trigger, [{ label: "Home", items: [{ label: "Copia", run: () => {} }] }, { label: "Incolla", run: () => {} }], {
      search: true,
      fullSearch: true,
      pointer: false,
    });
    key(document.activeElement!, "ArrowRight");
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    type("inc");
    expect(document.querySelector(".context-submenu")).toBeNull();
    expect(labels()).toEqual(["Incolla"]);
  });

  it("le voci cambiano a menu aperto: il fuoco e il sottomenu restano dove stavano", async () => {
    const tree = (enabled: boolean) => [
      { label: "Prima", run: () => {} },
      { label: "Home", items: [{ label: "Copia", run: () => {} }, { label: "Incolla", disabled: !enabled, run: () => {} }] },
    ];
    const menu = showContextMenu(trigger, tree(false), { search: true, fullSearch: true, reachDisabled: true, pointer: false });
    key(document.activeElement!, "ArrowDown");
    key(document.activeElement!, "ArrowRight");
    await vi.waitFor(() => expect(document.querySelector(".context-submenu")).not.toBeNull());
    key(document.activeElement!, "ArrowDown");
    const sub = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".context-submenu [role=menuitem]")];
    expect(sub()[1]!.getAttribute("aria-disabled")).toBe("true");
    menu.update(tree(true));
    expect(document.querySelectorAll(".context-submenu")).toHaveLength(1);
    expect(sub()[1]!.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(sub()[1]);
    expect(rows()[1]!.getAttribute("aria-expanded")).toBe("true");
    // ← torna alla voce ridisegnata.
    key(document.activeElement!, "ArrowLeft");
    expect(document.activeElement).toBe(rows()[1]);
  });

  it("le voci cambiano mentre si cerca: la ricerca si rifà", () => {
    const menu = showContextMenu(trigger, [{ label: "Copia", disabled: true, description: "No" }], { search: true, fullSearch: true, reachDisabled: true, pointer: false });
    type("cop");
    expect(rows()[0]!.getAttribute("aria-disabled")).toBe("true");
    menu.update([{ label: "Copia", run: () => {} }]);
    expect(labels()).toEqual(["Copia"]);
    expect(rows()[0]!.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(rows()[0]);
  });
});

/// Il grigio delle scorciatoie e delle spiegazioni regge su ogni fondo del
/// menu, nelle quattro luci: sul rialzo, sotto la pastiglia della scelta, nella
/// barra degli appunti e nel piede. I veli si compongono sul rialzo prima di
/// contare (`theme/contrast.ts` non legge l'alfa).
describe("i tasti nelle voci", () => {
  afterEach(() => closeContextMenu());

  it("si scrivono come nel prototipo: i tasti separati da uno spazio, coi nomi italiani", () => {
    expect(menuKeys("Ctrl+K")).toBe("Ctrl K");
    expect(menuKeys("Ctrl+Shift+V")).toBe("Ctrl Maiusc V");
    expect(menuKeys("Ctrl+Maiusc+P")).toBe("Ctrl Maiusc P");
    expect(menuKeys("Del")).toBe("Canc");
    expect(menuKeys("Shift+Tab")).toBe("Maiusc Tab");
    expect(menuKeys("/")).toBe("/");
    // Un tasto «+» da solo resta sé stesso; la forma del Mac non si tocca.
    expect(menuKeys("Ctrl++")).toBe("Ctrl +");
    expect(menuKeys("⌘K")).toBe("⌘K");
  });

  it("la voce mostra la forma del menu, ma a chi ascolta dice la scorciatoia com'è", () => {
    showContextMenu(clickEvent(), [{ label: "Collega a una nota…", hint: "Ctrl+K", run: () => {} }], { pointer: false });
    const row = document.querySelector<HTMLElement>("#context-menu [role=menuitem]")!;
    expect(row.querySelector(".menu-hint")!.textContent).toBe("Ctrl K");
    expect(row.getAttribute("aria-keyshortcuts")).toBe("Ctrl+K");
  });
});

describe("il menu col campo, il titolo e il piede dei tasti", () => {
  const key = (target: EventTarget, name: string): KeyboardEvent => {
    const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const write = (input: HTMLInputElement, text: string): void => {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const rows = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("#context-menu .menu-items [role^=menuitem]")];
  const labels = (): string[] => rows().map((b) => b.querySelector(".menu-label")!.textContent!);
  let runs: string[];
  const open = (): HTMLInputElement => {
    runs = [];
    const item = (label: string) => ({ label, run: () => void runs.push(label) });
    showContextMenu(clickEvent(), [item("Duplica"), item("Copia il link al blocco"), item("Elimina")], {
      pointer: true,
      field: "Cerca un'azione…",
      title: "Riquadro",
      label: "Blocco · Riquadro",
      searchable: [item("Sposta su"), item("Affianca in colonne")],
      keys: menuKeyFoot(),
    });
    return document.querySelector<HTMLInputElement>("#context-menu .menu-field-input")!;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
  });

  afterEach(() => {
    closeContextMenu();
    vi.useRealTimers();
  });

  it("si apre col fuoco nel campo, il titolo sopra le voci e il piede «↵ sceglie · → apre · Esc chiude»", () => {
    const input = open();
    const menu = document.getElementById("context-menu")!;
    expect(document.activeElement).toBe(input);
    expect(input.placeholder).toBe("Cerca un'azione…");
    expect(input.getAttribute("aria-label")).toBe("Cerca un'azione…");
    expect(menu.getAttribute("aria-label")).toBe("Blocco · Riquadro");
    const title = menu.querySelector<HTMLElement>(".menu-items .menu-title")!;
    expect(title.textContent).toBe("Riquadro");
    expect(title.getAttribute("aria-hidden")).toBe("true");
    const foot = menu.querySelector<HTMLElement>(".menu-foot.menu-foot-keys")!;
    expect(foot.getAttribute("aria-hidden")).toBe("true");
    expect([...foot.querySelectorAll(".menu-foot-key")].map((part) => part.textContent)).toEqual(["↵ sceglie", "→ apre", "Esc chiude"]);
    expect([...foot.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual(["↵", "→", "Esc"]);
    // Le voci che si trovano solo scrivendo non si vedono; la prima è accesa,
    // come nel prototipo, e Invio la sceglie.
    expect(labels()).toEqual(["Duplica", "Copia il link al blocco", "Elimina"]);
    expect([...menu.querySelectorAll(".menu-items .menu-lit")]).toEqual([rows()[0]]);
    key(input, "Enter");
    expect(runs).toEqual(["Duplica"]);
  });

  it("a metà di una composizione Invio ed Esc nel campo sono del metodo d'immissione", () => {
    const input = open();
    write(input, "dup");
    for (const name of ["Enter", "Escape"]) {
      for (const composing of [{ isComposing: true }, WEBKIT_COMPOSING]) {
        const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...composing });
        input.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(false);
      }
    }
    expect(runs).toEqual([]);
    expect(input.value).toBe("dup");
    expect(document.getElementById("context-menu")).not.toBeNull();
    key(input, "Enter");
    expect(runs).toEqual(["Duplica"]);
  });

  it("scrivendo filtra, anche fra le voci nascoste, accende la prima e Invio la sceglie", () => {
    const input = open();
    write(input, "sposta");
    expect(document.activeElement).toBe(input);
    expect(labels()).toEqual(["Sposta su"]);
    expect(document.querySelector("#context-menu .menu-title")).toBeNull();
    expect(rows()[0]!.classList.contains("menu-lit")).toBe(true);
    key(input, "Enter");
    expect(runs).toEqual(["Sposta su"]);
  });

  it("↓ dal campo va alla voce dopo l'accesa, ↑ dalla prima torna al campo; le lettere su una voce vanno nel campo", () => {
    const input = open();
    key(input, "ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    key(rows()[1]!, "ArrowUp");
    expect(document.activeElement).toBe(rows()[0]);
    key(rows()[0]!, "ArrowUp");
    expect(document.activeElement).toBe(input);
    expect(rows()[0]!.classList.contains("menu-lit"), "torna accesa la voce di prima").toBe(true);
    key(input, "ArrowUp");
    expect(document.activeElement, "↑ dal campo fa il giro in fondo").toBe(rows()[2]);
    key(document.activeElement!, "e");
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("e");
    expect(labels()).toContain("Elimina");
  });

  it("il campo non sta dentro il menu: un dialogo modale tiene il campo e il menu delle voci, col suo nome", () => {
    const input = open();
    const surface = document.getElementById("context-menu")!;
    expect(surface.getAttribute("role")).toBe("dialog");
    expect(surface.getAttribute("aria-modal")).toBe("true");
    expect(surface.hasAttribute("aria-orientation")).toBe(false);
    const list = surface.querySelector<HTMLElement>(".menu-items")!;
    expect(list.getAttribute("role")).toBe("menu");
    expect(list.getAttribute("aria-orientation")).toBe("vertical");
    expect(list.getAttribute("aria-labelledby")).toBe("context-menu");
    expect(input.closest('[role="menu"]'), "nessun menu attorno al campo").toBeNull();
    expect(rows().every((row) => row.closest('[role="menu"]') === list)).toBe(true);
  });

  it("aperto dal puntatore il campo ha il fuoco senza anello; il Tab o il fuoco che torna dalla tastiera lo accendono", () => {
    let input = open();
    expect(input.classList.contains("menu-field-pointer")).toBe(true);
    key(input, "Tab");
    expect(input.classList.contains("menu-field-pointer"), "il Tab chiede dove si è").toBe(false);
    closeContextMenu();
    input = open();
    key(input, "ArrowDown");
    key(document.activeElement!, "ArrowUp");
    key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(input);
    expect(input.classList.contains("menu-field-pointer"), "tornato dalla voce").toBe(false);
    closeContextMenu();
    showContextMenu(document.body, [{ label: "Duplica", run: () => {} }], { pointer: false, field: "Cerca un'azione…" });
    input = document.querySelector<HTMLInputElement>("#context-menu .menu-field-input")!;
    expect(document.activeElement).toBe(input);
    expect(input.classList.contains("menu-field-pointer"), "aperto da tastiera").toBe(false);
  });

  it("Esc prima svuota il campo, poi chiude", () => {
    const input = open();
    write(input, "dup");
    expect(labels()).toEqual(["Duplica"]);
    key(input, "Escape");
    expect(input.value).toBe("");
    expect(labels()).toEqual(["Duplica", "Copia il link al blocco", "Elimina"]);
    expect(document.getElementById("context-menu")).not.toBeNull();
    key(input, "Escape");
    expect(document.getElementById("context-menu")).toBeNull();
  });
});

describe("il contrasto dei grigi del menu", () => {
  const sheets = { "sheet-light": sheetLight, "sheet-light-high": sheetLightHigh, "sheet-dark": sheetDark, "sheet-dark-high": sheetDarkHigh };
  const token = (css: string, name: string): string => {
    const found = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
    if (found === null) throw new Error(`--${name} manca`);
    return found[1]!.trim();
  };
  /// Un velo `rgb(r g b / a%)` sopra un colore pieno, con un peso in più per
  /// le mescolanze (`color-mix` del piede).
  const over = (veil: string, base: string, weight = 1): string => {
    const m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)%\s*\)$/.exec(veil);
    if (m === null) throw new Error(`«${veil}» non è un velo`);
    const alpha = (Number(m[4]) / 100) * weight;
    const under = channels(base);
    const mixed = [1, 2, 3].map((i, k) => Math.round(Number(m[i]) * alpha + under[k]! * (1 - alpha)));
    return `rgb(${mixed.join(", ")})`;
  };

  for (const [name, css] of Object.entries(sheets)) {
    it(`${name}: le scorciatoie, la riga accesa, la barra e il piede`, () => {
      const elev = token(css, "bg-elev");
      const muted = token(css, "muted");
      const text = token(css, "text");
      const lit = over(token(css, "overlay-hover"), elev);
      const tray = over(token(css, "overlay-hover"), elev);
      const foot = over(token(css, "overlay-hover"), elev, 0.55);
      const measured = {
        "grigio sul rialzo": contrast(muted, elev),
        "grigio sotto la pastiglia": contrast(muted, lit),
        "grigio nella barra": contrast(muted, tray),
        "grigio nel piede": contrast(muted, foot),
        "testo sotto la pastiglia": contrast(text, lit),
        "nome del formato sotto la pastiglia": contrast(token(css, "accent"), lit),
        "parte premuta": contrast(token(css, "accent-contrast"), token(css, "accent")),
        "voce distruttiva accesa": contrast(token(css, "danger-contrast"), token(css, "danger")),
        "voce distruttiva a riposo": contrast(token(css, "danger"), elev),
      };
      for (const [what, ratio] of Object.entries(measured)) expect(ratio, what).toBeGreaterThanOrEqual(4.5);
    });
  }
});
