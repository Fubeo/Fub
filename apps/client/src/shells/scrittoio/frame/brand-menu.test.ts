// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { createManualDriver, setMotionDriver, setMotionPreference, type ManualDriver } from "../../../moto";
import { mountAppMenu } from "../../../ui/app-menu";
import { closeContextMenu } from "../../../ui/menu";
import { BRAND_HIDDEN_QUERY, COVERS_PILL, brandMenuItems, mountBrandMenu } from "./brand-menu";

/// Gli osservatori consegnano a fine giro.
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/// Il marchio e la striscia del menu come stanno in `index.html`, più un
/// punto qualunque della finestra dove cliccare «altrove».
function markup(): void {
  document.body.innerHTML = `
    <header id="topbar">
      <button id="brand-menu" type="button" aria-haspopup="true" aria-expanded="false"><span id="brand-mark"></span></button>
      <nav id="app-menu" class="app-menu" role="menubar"><button id="menu-file" type="button">File</button><button id="menu-edit" type="button">Modifica</button></nav>
    </header>
    <main id="workspace"><button id="elsewhere" type="button"></button></main>`;
  place(8, 30);
}

/// Dove il layout mette il marchio e la barra: happy-dom non impagina.
function box(target: HTMLElement, left: number, width: number): void {
  target.getBoundingClientRect = () => DOMRect.fromRect({ x: left, y: 0, width, height: 24 });
}

const el = (id: string): HTMLElement => document.getElementById(id)!;
const brand = (): HTMLElement => el("brand-menu");
const menu = (): HTMLElement => el("app-menu");
const isOpen = (): boolean => menu().classList.contains("open");
const expanded = (): string | null => brand().getAttribute("aria-expanded");

/// Il marchio dentro la barra, che comincia dal bordo.
function place(left: number, width: number): void {
  box(el("topbar"), 0, 1000);
  box(brand(), left, width);
}

function press(target: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

let lifetime: Lifetime;
/// Testimoni fuori dal modulo: ciò che arriva fino al documento o alle voci.
let witness: Lifetime;

beforeEach(() => {
  markup();
  lifetime = openLifetime();
  witness = openLifetime();
});

afterEach(() => {
  lifetime.close();
  witness.close();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("il marchio a riposo", () => {
  it("dice che il menu è chiuso, e non lo apre", () => {
    mountBrandMenu(lifetime);
    expect(expanded()).toBe("false");
    expect(isOpen()).toBe(false);
  });

  it("montato su un menu già aperto lo dice subito", () => {
    menu().classList.add("open");
    mountBrandMenu(lifetime);
    expect(expanded()).toBe("true");
  });
});

describe("il marchio premuto", () => {
  it("apre la striscia subito dopo di sé e porta il fuoco sulla prima voce", async () => {
    mountBrandMenu(lifetime);
    brand().click();
    expect(isOpen()).toBe(true);
    // 8 di margine, 30 di marchio, 4 di spazio prima della prima voce.
    expect(el("topbar").style.getPropertyValue("--brand-end")).toBe("42px");
    expect(document.activeElement).toBe(el("menu-file"));
    await settled();
    expect(expanded()).toBe("true");
  });

  it("premuto di nuovo la richiude", async () => {
    mountBrandMenu(lifetime);
    brand().click();
    await settled();
    brand().click();
    expect(isOpen()).toBe(false);
    await settled();
    expect(expanded()).toBe("false");
  });

  it("rimisura dov'è a ogni apertura", () => {
    mountBrandMenu(lifetime);
    brand().click();
    brand().click();
    place(12, 44);
    brand().click();
    expect(el("topbar").style.getPropertyValue("--brand-end")).toBe("60px");
  });

  it("col marchio nel binario la striscia parte dal bordo della barra", () => {
    // Il binario largo 40, il marchio a 8 largo 24, la barra da 40 in poi.
    box(el("topbar"), 40, 960);
    box(brand(), 8, 24);
    mountBrandMenu(lifetime);
    brand().click();
    expect(el("topbar").style.getPropertyValue("--brand-end")).toBe("4px");
  });

  it("un clic su ciò che contiene vale come un clic sul marchio", () => {
    mountBrandMenu(lifetime);
    el("brand-mark").click();
    expect(isOpen()).toBe(true);
  });

  it("il clic resta suo: non arriva a chi ascolta il documento", () => {
    const outside = vi.fn();
    witness.listen(document, "click", outside);
    mountBrandMenu(lifetime);
    brand().click();
    expect(outside).not.toHaveBeenCalled();
  });

  it("senza la barra del titolo si apre lo stesso", () => {
    document.body.append(brand(), menu());
    el("topbar").remove();
    mountBrandMenu(lifetime);
    expect(() => brand().click()).not.toThrow();
    expect(isOpen()).toBe(true);
  });

  it("un menu ancora senza voci si apre senza spostare il fuoco", () => {
    menu().replaceChildren();
    mountBrandMenu(lifetime);
    brand().focus();
    expect(() => brand().click()).not.toThrow();
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(brand());
  });
});

describe("lo stato è della striscia, non del marchio", () => {
  it("chi toglie o mette `open` da fuori, il marchio lo viene a sapere", async () => {
    mountBrandMenu(lifetime);
    menu().classList.add("open");
    await settled();
    expect(expanded()).toBe("true");
    menu().classList.remove("open");
    await settled();
    expect(expanded()).toBe("false");
  });
});

describe("Escape nella striscia", () => {
  it("la chiude, riporta il fuoco sul marchio e non arriva alle voci", async () => {
    const reached = vi.fn();
    witness.listen(el("menu-file"), "keydown", reached);
    mountBrandMenu(lifetime);
    brand().click();
    const event = press(el("menu-file"), "Escape");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(brand());
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    await settled();
    expect(expanded()).toBe("false");
  });

  it("a striscia chiusa non è affar suo", () => {
    const reached = vi.fn();
    witness.listen(el("menu-file"), "keydown", reached);
    mountBrandMenu(lifetime);
    const event = press(el("menu-file"), "Escape");
    expect(event.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it("gli altri tasti passano alle voci, e la striscia resta aperta", () => {
    const reached = vi.fn();
    witness.listen(el("menu-file"), "keydown", reached);
    mountBrandMenu(lifetime);
    brand().click();
    const event = press(el("menu-file"), "ArrowRight");
    expect(event.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(true);
  });
});

describe("un clic altrove", () => {
  it("richiude la striscia", async () => {
    mountBrandMenu(lifetime);
    brand().click();
    el("elsewhere").click();
    expect(isOpen()).toBe(false);
    await settled();
    expect(expanded()).toBe("false");
  });

  it("dentro la striscia no: le sue voci devono poter aprire le tendine", () => {
    mountBrandMenu(lifetime);
    brand().click();
    el("menu-edit").click();
    expect(isOpen()).toBe(true);
  });

  it("a striscia chiusa non apre niente", () => {
    mountBrandMenu(lifetime);
    el("elsewhere").click();
    expect(isOpen()).toBe(false);
  });
});

describe("il fuoco quando la striscia si richiude", () => {
  /// Una voce scelta: il fuoco è su una voce della striscia, e qualcuno la chiude.
  async function chooseAndClose(): Promise<void> {
    el("menu-file").focus();
    menu().classList.remove("open");
    await settled();
  }

  it("aperta col puntatore, torna dov'era prima del marchio", async () => {
    mountBrandMenu(lifetime);
    el("elsewhere").focus();
    brand().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    brand().click();
    await chooseAndClose();
    expect(document.activeElement).toBe(el("elsewhere"));
  });

  it("aperta da tastiera, torna sul marchio", async () => {
    mountBrandMenu(lifetime);
    brand().focus();
    brand().click();
    await chooseAndClose();
    expect(document.activeElement).toBe(brand());
  });

  it("se ciò che aveva il fuoco non c'è più, torna sul marchio", async () => {
    mountBrandMenu(lifetime);
    el("elsewhere").focus();
    brand().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    brand().click();
    el("elsewhere").remove();
    await chooseAndClose();
    expect(document.activeElement).toBe(brand());
  });

  it("se il comando scelto ha già portato il fuoco altrove, non lo riprende", async () => {
    mountBrandMenu(lifetime);
    brand().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    brand().click();
    const landed = document.createElement("button");
    el("workspace").append(landed);
    landed.focus();
    menu().classList.remove("open");
    await settled();
    expect(document.activeElement).toBe(landed);
  });
});

describe("il markup che manca", () => {
  it("senza il marchio non tocca la striscia", () => {
    brand().remove();
    mountBrandMenu(lifetime);
    menu().classList.add("open");
    el("elsewhere").click();
    expect(isOpen()).toBe(true);
  });

  it("senza la striscia orizzontale (computer) il marchio apre il menu di Fub, un elenco piatto senza sottomenu, e Alt lo apre da tastiera", () => {
    menu().remove();
    const teardown = mountAppMenu({ run: () => {}, has: () => true });
    try {
      mountBrandMenu(lifetime);
      const items = brandMenuItems();
      const labels = items.map((item) => item.label);
      for (const submenu of ["File", "Modifica", "Vista", "Vai", "Strumenti"]) expect(labels).not.toContain(submenu);
      expect(items.every((item) => item.icon !== undefined && item.items === undefined && !item.submenu)).toBe(true);
      expect(items.find((i) => i.label === "Cerca o esegui…")?.icon).toBe("search");
      expect(items.find((i) => i.label === "Impostazioni")?.icon).toBe("settings");
      expect(items.find((i) => i.label === "Aiuto e scorciatoie")?.icon).toBe("help");

      brand().click();
      expect(expanded()).toBe("true");
      expect(document.getElementById("context-menu")).not.toBeNull();
      closeContextMenu();
      expect(expanded()).toBe("false");

      // Alt tenuto durante un gesto del mouse (il lazo dei documenti) non è Alt da solo.
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", bubbles: true }));
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, altKey: true }));
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", bubbles: true }));
      expect(document.getElementById("context-menu")).toBeNull();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", bubbles: true }));
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", bubbles: true }));
      expect(expanded()).toBe("true");
      expect(document.getElementById("context-menu")).not.toBeNull();
      closeContextMenu();
    } finally {
      teardown();
    }
  });
});

describe("il marchio smontato", () => {
  it("non apre più, e non segue più la striscia", async () => {
    mountBrandMenu(lifetime);
    lifetime.close();
    brand().click();
    expect(isOpen()).toBe(false);
    expect(el("topbar").style.getPropertyValue("--brand-end")).toBe("");

    menu().classList.add("open");
    await settled();
    expect(expanded()).toBe("false");
  });

  it("una striscia rimasta aperta non si chiude più per causa sua", () => {
    mountBrandMenu(lifetime);
    brand().click();
    lifetime.close();

    const event = press(el("menu-file"), "Escape");
    expect(event.defaultPrevented).toBe(false);
    el("elsewhere").click();
    expect(isOpen()).toBe(true);
  });
});

describe("sul telefono in piedi, dove il marchio non si vede", () => {
  /// Il `matchMedia` della finestra, mosso a mano: happy-dom non ruota.
  class Orientation extends EventTarget {
    matches = false;
    readonly media = BRAND_HIDDEN_QUERY;
    turn(portrait: boolean): void {
      this.matches = portrait;
      this.dispatchEvent(new Event("change"));
    }
  }

  let orientation: Orientation;
  let asked: string[];

  beforeEach(() => {
    orientation = new Orientation();
    asked = [];
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
      asked.push(query);
      return orientation as unknown as MediaQueryList;
    });
    // La pillola sta nella stessa barra, dopo il marchio.
    const pill = document.createElement("button");
    pill.id = "pill";
    pill.type = "button";
    el("topbar").append(pill);
  });

  /// Ciò che fa `mobile.css` in piedi: il marchio resta nel DOM e non si vede.
  const hideBrand = (): void => {
    brand().style.display = "none";
  };

  it("ascolta la stessa soglia di `mobile.css`", () => {
    mountBrandMenu(lifetime);
    expect(asked).toEqual([BRAND_HIDDEN_QUERY]);
  });

  it("il menu aperto da sdraiato si chiude quando il telefono si raddrizza, e il fuoco va alla pillola", async () => {
    mountBrandMenu(lifetime);
    brand().focus();
    brand().click();
    expect(document.activeElement).toBe(el("menu-file"));
    hideBrand();
    orientation.turn(true);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(el("pill"));
    await settled();
    expect(expanded()).toBe("false");
    expect(document.activeElement).toBe(el("pill"));
  });

  it("aperto col puntatore, il fuoco va alla pillola e non dov'era prima", async () => {
    mountBrandMenu(lifetime);
    el("elsewhere").focus();
    brand().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    brand().click();
    el("menu-file").focus();
    hideBrand();
    orientation.turn(true);
    await settled();
    expect(document.activeElement).toBe(el("pill"));
  });

  it("se il fuoco era già altrove, chiude il menu e lo lascia dov'è", async () => {
    mountBrandMenu(lifetime);
    brand().click();
    el("elsewhere").focus();
    hideBrand();
    orientation.turn(true);
    expect(isOpen()).toBe(false);
    await settled();
    expect(document.activeElement).toBe(el("elsewhere"));
  });

  it("dove il marchio resta (il computer stretto) il menu resta aperto", () => {
    mountBrandMenu(lifetime);
    brand().click();
    orientation.turn(true);
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(el("menu-file"));
  });

  it("sdraiandosi non chiude niente", () => {
    mountBrandMenu(lifetime);
    brand().click();
    hideBrand();
    orientation.turn(false);
    expect(isOpen()).toBe(true);
  });

  it("Escape riporta il fuoco alla pillola, non al marchio nascosto", () => {
    mountBrandMenu(lifetime);
    brand().click();
    hideBrand();
    press(el("menu-file"), "Escape");
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(el("pill"));
  });

  it("il menu chiuso da fuori riporta il fuoco alla pillola", async () => {
    hideBrand();
    mountBrandMenu(lifetime);
    menu().classList.add("open");
    await settled();
    el("menu-file").focus();
    menu().classList.remove("open");
    await settled();
    expect(document.activeElement).toBe(el("pill"));
  });

  it("senza una pillola che si veda il fuoco resta al marchio, come prima", async () => {
    el("pill").remove();
    hideBrand();
    mountBrandMenu(lifetime);
    menu().classList.add("open");
    await settled();
    el("menu-file").focus();
    expect(() => press(el("menu-file"), "Escape")).not.toThrow();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).not.toBe(el("menu-file"));
  });

  it("smontato, il telefono che si raddrizza non chiude più niente", () => {
    mountBrandMenu(lifetime);
    brand().click();
    lifetime.close();
    hideBrand();
    orientation.turn(true);
    expect(isOpen()).toBe(true);
  });
});

describe("senza `matchMedia`", () => {
  it("il marchio monta lo stesso, e si apre", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "matchMedia", { value: undefined, configurable: true, writable: true });
    try {
      expect(() => mountBrandMenu(lifetime)).not.toThrow();
      brand().click();
      expect(isOpen()).toBe(true);
    } finally {
      Object.defineProperty(window, "matchMedia", { value: original, configurable: true, writable: true });
    }
  });
});

// UX-201: la striscia si chiudeva con Esc solo col fuoco dentro di lei, e un
// clic sulla pillola (che ferma il suo clic) la lasciava aperta.
describe("la striscia come ogni altro menu", () => {
  it("Esc la chiude anche col fuoco altrove, e il fuoco resta dov'è", async () => {
    mountBrandMenu(lifetime);
    brand().click();
    el("elsewhere").focus();
    const event = press(el("elsewhere"), "Escape");
    expect(isOpen()).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el("elsewhere"));
    await settled();
    expect(expanded()).toBe("false");
  });

  it("con una tendina aperta, Esc chiude prima la tendina: la striscia resta", () => {
    mountBrandMenu(lifetime);
    brand().click();
    const dropdown = document.createElement("div");
    dropdown.id = "context-menu";
    document.body.append(dropdown);
    const event = press(el("menu-file"), "Escape");
    expect(isOpen()).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  it("con una finestra modale aperta, Esc è suo", () => {
    mountBrandMenu(lifetime);
    brand().click();
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    press(dialog, "Escape");
    expect(isOpen()).toBe(true);
  });

  it("un clic su chi ferma il suo clic (la pillola) la chiude, e il clic gli arriva", () => {
    const pill = document.createElement("button");
    pill.id = "pill";
    el("topbar").append(pill);
    const opened = vi.fn();
    witness.listen(pill, "click", (event) => {
      event.stopPropagation();
      opened();
    });
    mountBrandMenu(lifetime);
    brand().click();
    pill.click();
    expect(isOpen()).toBe(false);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("una voce di una sua tendina la chiude dopo aver agito", () => {
    mountBrandMenu(lifetime);
    brand().click();
    const dropdown = document.createElement("div");
    dropdown.className = "context-menu";
    const item = document.createElement("button");
    dropdown.append(item);
    document.body.append(dropdown);
    let openWhenChosen: boolean | null = null;
    witness.listen(item, "click", () => {
      openWhenChosen = isOpen();
    });
    item.click();
    expect(openWhenChosen).toBe(true);
    expect(isOpen()).toBe(false);
  });
});

// UX-001: la striscia compariva e spariva di colpo, unica fra i menu.
describe("il moto della striscia", () => {
  let driver: ManualDriver;
  beforeEach(() => {
    setMotionPreference("system");
    driver = createManualDriver();
    setMotionDriver(driver);
    menu().getBoundingClientRect = () => new DOMRect(42, 0, 300, 36);
  });
  afterEach(() => {
    setMotionDriver(null);
    setMotionPreference("system");
  });

  it("entra con la corsa delle tendine ed esce lasciando un'immagine nella barra", () => {
    mountBrandMenu(lifetime);
    brand().click();
    expect(driver.plays.map((play) => play.el)).toEqual([menu()]);
    brand().click();
    expect(isOpen()).toBe(false);
    const ghost = driver.plays[driver.plays.length - 1]!.el;
    expect(ghost).not.toBe(menu());
    expect(ghost.closest("#topbar")).not.toBeNull();
    expect(ghost.classList.contains("open")).toBe(true);
    driver.advance(1000);
    expect(ghost.isConnected).toBe(false);
  });

  it("col moto ridotto c'è e basta, in entrata e in uscita", () => {
    setMotionPreference("reduced");
    mountBrandMenu(lifetime);
    brand().click();
    brand().click();
    expect(driver.plays).toHaveLength(0);
  });

  it("riaperta mentre esce, resta aperta: la vecchia uscita non la chiude", () => {
    mountBrandMenu(lifetime);
    brand().click();
    brand().click();
    driver.advance(30);
    brand().click();
    driver.advance(1000);
    expect(isOpen()).toBe(true);
    expect(el("topbar").querySelectorAll(".app-menu")).toHaveLength(1);
  });
});

// UX-100: la striscia aperta copriva l'inizio del campo centrale.
describe("la striscia e il campo centrale", () => {
  function pillAt(left: number): void {
    const pill = document.createElement("button");
    pill.id = "pill";
    pill.getBoundingClientRect = () => new DOMRect(left, 4, 400, 28);
    el("topbar").append(pill);
    menu().getBoundingClientRect = () => new DOMRect(42, 0, 314, 36);
  }

  it("dove la striscia arriverebbe sopra il campo, il campo si toglie finché è aperta", () => {
    pillAt(325);
    mountBrandMenu(lifetime);
    brand().click();
    expect(el("topbar").hasAttribute(COVERS_PILL)).toBe(true);
    brand().click();
    expect(el("topbar").hasAttribute(COVERS_PILL)).toBe(false);
  });

  it("dove c'è posto il campo resta", () => {
    pillAt(430);
    mountBrandMenu(lifetime);
    brand().click();
    expect(el("topbar").hasAttribute(COVERS_PILL)).toBe(false);
  });
});
