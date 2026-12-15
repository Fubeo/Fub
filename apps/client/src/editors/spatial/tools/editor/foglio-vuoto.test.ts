// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

// Chi si iscrive al cambio di lingua: il montaggio deve ridisegnare l'invito.
const ascoltaLingua = vi.hoisted(() => [] as (() => void)[]);
vi.mock("../../../../i18n/strings", async (original) => {
  const vero = await original<typeof import("../../../../i18n/strings")>();
  return {
    ...vero,
    onLanguage: (listener: () => void) => {
      ascoltaLingua.push(listener);
      const via = vero.onLanguage(listener);
      return () => {
        const i = ascoltaLingua.indexOf(listener);
        if (i >= 0) ascoltaLingua.splice(i, 1);
        via();
      };
    },
  };
});
import { displayBinding } from "../../../../ui/commands";
import { openLifetime } from "../../../../ui/lifetime";
import { SceneEngine } from "../../scene/engine";
import { elementChildren } from "../../scene/model";
import { createDrawEditor } from "../editor";
import { open } from "../test-support";
import {
  createEmptySheetInvite,
  fraseLatoStrumenti,
  haInchiostro,
  setLatoStrumenti,
  tastiEsempio,
  type EngineToolKeyEntry,
} from "./foglio-vuoto";

function svgModel(body: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">${body}</svg>`;
  return open(svg).engine.model!;
}

const EMPTY_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/><g id="l1" fub:layer="Livello 1"></g></svg>`;

describe("tools/editor/foglio-vuoto (Piano 8 T14)", () => {
  afterEach(() => {
    setLatoStrumenti("sinistra");
    document.body.innerHTML = "";
  });

  describe("haInchiostro", () => {
    it("considera vuoto null e un disegno con soli defs, metadati e contenitori vuoti", () => {
      expect(haInchiostro(null)).toBe(false);
      expect(
        haInchiostro(
          svgModel(
            `<title>Vuoto</title><desc>Nessun tratto</desc><style>.a{fill:red}</style><metadata/><defs><rect id="d1" width="10" height="10"/><linearGradient id="g1"><stop offset="0" stop-color="#000"/></linearGradient></defs><g id="l1" fub:layer="Livello 1"><g id="empty-group"></g><a href="#x"></a><switch></switch></g>`,
          ),
        ),
      ).toBe(false);
    });

    it("non conta la pagina e le tavole di Fub (fub:role paper e board)", () => {
      expect(
        haInchiostro(
          svgModel(
            `<rect id="fub-paper" fub:role="paper" fub:board="b1a2b3c4d" x="0" y="0" width="400" height="300" fill="#ffffff"/><view id="b1a2b3c4d" fub:role="board" viewBox="0 0 400 300"><title>Tavola 1</title></view><g id="l1" fub:layer="Livello 1"></g>`,
          ),
        ),
      ).toBe(false);
    });

    it("guarda dentro un svg annidato, uno switch e un gruppo estraneo, che il modello tiene come foglie", () => {
      expect(haInchiostro(svgModel(`<g id="l1" fub:layer="Livello 1"><svg x="0" y="0" width="50" height="50"><rect width="10" height="10"/></svg></g>`))).toBe(true);
      expect(haInchiostro(svgModel(`<switch><rect width="10" height="10"/></switch>`))).toBe(true);
      expect(haInchiostro(svgModel(`<svg x="0" y="0" width="50" height="50"><defs><rect id="d2" width="10" height="10"/></defs><g/><!-- <rect/> --></svg>`))).toBe(false);
      // Un gruppo con un attributo che il modello non sa modificare resta foglia.
      const estraneo = svgModel(`<g transform="skewX(10" data-x="1"><rect width="10" height="10"/></g>`);
      expect(elementChildren(estraneo.root).some((c) => c.kind === "leaf" && c.facts.local === "g")).toBe(true);
      expect(haInchiostro(estraneo)).toBe(true);
      expect(haInchiostro(svgModel(`<g transform="skewX(10" data-x="1"><title>t</title></g>`))).toBe(false);
    });

    it("legge le foglie tag per tag: prefissi, CDATA, rami annidati, un > tra virgolette", () => {
      const ns = `<svg xmlns:svg="http://www.w3.org/2000/svg" x="0" y="0" width="5" height="5">`;
      expect(haInchiostro(svgModel(`${ns}<svg:defs><svg:linearGradient id="g"/></svg:defs></svg>`))).toBe(false);
      expect(haInchiostro(svgModel(`${ns}<svg:rect width="1" height="1"/></svg>`))).toBe(true);
      expect(haInchiostro(svgModel(`<svg x="0" y="0" width="5" height="5"><defs><defs></defs><rect width="10" height="10"/></defs></svg>`))).toBe(false);
      expect(haInchiostro(svgModel(`<svg x="0" y="0" width="5" height="5"><desc><![CDATA[<rect/>]]></desc></svg>`))).toBe(false);
      expect(haInchiostro(svgModel(`<svg x="0" y="0" width="5" height="5"><title data-a="x>y"/></svg>`))).toBe(false);
      expect(haInchiostro(svgModel(`<svg x="0" y="0" width="5" height="5"><title data-a="x>y"/><rect width="1" height="1"/></svg>`))).toBe(true);
    });

    it("conta un rect nascosto (il foglio non è vuoto, è nascosto) e un'immagine", () => {
      expect(
        haInchiostro(
          svgModel(`<g id="l1" fub:layer="Livello 1"><rect id="r1" x="10" y="10" width="20" height="20" display="none"/></g>`),
        ),
      ).toBe(true);
      expect(
        haInchiostro(
          svgModel(`<g id="l1" fub:layer="Livello 1"><g id="g1"><rect id="r2" x="10" y="10" width="20" height="20" visibility="hidden"/></g></g>`),
        ),
      ).toBe(true);
      expect(
        haInchiostro(
          svgModel(`<g id="l1" fub:layer="Livello 1"><image id="i1" x="0" y="0" width="10" height="10" href="data:image/png;base64,"/></g>`),
        ),
      ).toBe(true);
    });
  });

  describe("invito: lettere dei due spazi, lato, Completo col motore", () => {
    it("costruisce tre righe con nodi DOM, lettere dal registro nel Semplice e ricerca Ctrl /", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const model = svgModel(`<g id="l1" fub:layer="Livello 1"></g>`);
      const invite = createEmptySheetInvite(host);

      invite.sync({
        model,
        editable: true,
        healthy: true,
        workspace: "simple",
        engineActive: false,
      });

      expect(invite.element.hidden).toBe(false);
      expect(invite.element.getAttribute("aria-hidden")).toBe("true");
      expect(invite.element.children).toHaveLength(3);
      expect(invite.element.children[0]!.tagName).toBe("B");
      expect(invite.element.children[0]!.textContent).toBe("Il foglio è vuoto");

      const line2 = invite.element.children[1]!;
      expect(line2.tagName).toBe("SPAN");
      expect(line2.textContent).toBe("Prendi uno strumento qui a sinistra (o la sua lettera: R rettangolo, P inchiostro)");
      const kbds2 = [...line2.querySelectorAll("kbd")].map((k) => k.textContent);
      expect(kbds2).toEqual(["R", "P"]);

      const line3 = invite.element.children[2]!;
      expect(line3.tagName).toBe("SPAN");
      expect(line3.querySelector("kbd")?.textContent).toBe(displayBinding("Mod-/"));
      expect(line3.textContent).toBe(`Non lo trovi? ${displayBinding("Mod-/")} e scrivi che cosa vuoi fare`);

      invite.destroy();
    });

    it("nel Completo col motore usa le lettere dall'indice del motore e toglie Ctrl /", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const model = svgModel(`<g id="l1" fub:layer="Livello 1"></g>`);
      const engineTools: readonly EngineToolKeyEntry[] = [
        { strumento: "rectangle", tasto: "M" },
        { strumento: "pen", tasto: "P" },
      ];
      const invite = createEmptySheetInvite(host);

      invite.sync({
        model,
        editable: true,
        healthy: true,
        workspace: "full",
        engineActive: true,
        engineTools,
        allTools: true,
      });

      const line2 = invite.element.children[1]!;
      expect(line2.textContent).toBe("Prendi uno strumento qui a sinistra (o la sua lettera: M rettangolo, P penna)");
      expect([...line2.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual(["M", "P"]);

      const line3 = invite.element.children[2]!;
      expect(line3.querySelector("kbd")).toBeNull();
      expect(line3.textContent).toBe("Non lo trovi? Apri «Tutti gli strumenti», in fondo agli strumenti, e cercalo per nome");

      // Senza quel pulsante (barra fluttuante, colonna scelta) manda alla ricerca.
      invite.sync({ model, editable: true, healthy: true, workspace: "full", engineActive: true, engineTools, allTools: false });
      expect(invite.element.children[2]!.textContent).toBe(`Non lo trovi? ${displayBinding("Mod-/")} e scrivi che cosa vuoi fare`);

      invite.destroy();
    });

    it("esclude dalla parentesi uno strumento senza lettera, e toglie la parentesi se nessuno ne ha", () => {
      expect(
        tastiEsempio("simple", false, {
          tools: [
            { id: "rect", shortcut: "" },
            { id: "pen", shortcut: "p" },
          ],
        }),
      ).toEqual([["P", "inchiostro"]]);

      expect(
        tastiEsempio("full", true, {
          engineTools: [
            { strumento: "rectangle", tasto: "M" },
            { strumento: "pen", tasto: null },
          ],
        }),
      ).toEqual([["M", "rettangolo"]]);

      const host = document.createElement("div");
      const invite = createEmptySheetInvite(host);
      invite.sync({
        model: svgModel(`<g id="l1" fub:layer="Livello 1"></g>`),
        editable: true,
        healthy: true,
        workspace: "full",
        engineActive: true,
        engineTools: [
          { strumento: "rectangle", tasto: null },
          { strumento: "pen", tasto: null },
        ],
      });
      expect(invite.element.children[1]!.textContent).toBe("Prendi uno strumento qui a sinistra");
      invite.destroy();
    });

    it("dice il lato del suo riquadro e non rifà i nodi se il testo non cambia", () => {
      const host = document.createElement("div");
      const invite = createEmptySheetInvite(host);
      const stato = {
        model: svgModel(`<g id="l1" fub:layer="Livello 1"></g>`),
        editable: true,
        healthy: true,
        workspace: "simple" as const,
        engineActive: false,
      };
      invite.sync(stato);
      const titolo = invite.element.children[0];
      invite.sync(stato);
      expect(invite.element.children[0]).toBe(titolo);
      invite.sync({ ...stato, lato: "basso" });
      expect(invite.element.children[1]!.textContent).toMatch(/^Prendi uno strumento qui sotto/);
      expect(invite.element.children[0]).not.toBe(titolo);
      invite.sync({ ...stato, editable: false });
      expect(invite.element.hidden).toBe(true);
      invite.sync(stato);
      expect(invite.element.hidden).toBe(false);
      expect(invite.element.children[1]!.textContent).toMatch(/^Prendi uno strumento qui a sinistra/);
      invite.destroy();
    });

    it("aggiorna la frase del lato dal vivo con setLatoStrumenti", () => {
      expect(fraseLatoStrumenti("basso")).toBe("qui sotto");
      expect(fraseLatoStrumenti("sinistra")).toBe("qui a sinistra");
      expect(fraseLatoStrumenti("destra")).toBe("qui a destra");

      const host = document.createElement("div");
      const invite = createEmptySheetInvite(host);
      invite.sync({
        model: svgModel(`<g id="l1" fub:layer="Livello 1"></g>`),
        editable: true,
        healthy: true,
        workspace: "simple",
        engineActive: false,
      });

      setLatoStrumenti("basso");
      expect(invite.element.children[1]!.textContent).toContain("qui sotto");
      setLatoStrumenti("destra");
      expect(invite.element.children[1]!.textContent).toContain("qui a destra");
      setLatoStrumenti("sinistra");
      expect(invite.element.children[1]!.textContent).toContain("qui a sinistra");
      invite.destroy();
    });

    it("resta nascosto in sola lettura, con motore in errore, in scheda compatta o con inchiostro", () => {
      const host = document.createElement("div");
      const invite = createEmptySheetInvite(host);
      const empty = svgModel(`<g id="l1" fub:layer="Livello 1"></g>`);
      const inked = svgModel(`<g id="l1" fub:layer="Livello 1"><rect id="r1" x="0" y="0" width="10" height="10"/></g>`);

      invite.sync({ model: empty, editable: false, healthy: true, workspace: "simple", engineActive: false });
      expect(invite.element.hidden).toBe(true);

      invite.sync({ model: empty, editable: true, healthy: false, workspace: "simple", engineActive: false });
      expect(invite.element.hidden).toBe(true);

      invite.sync({ model: empty, editable: true, healthy: true, workspace: "simple", engineActive: false, compact: true });
      expect(invite.element.hidden).toBe(true);

      invite.sync({ model: inked, editable: true, healthy: true, workspace: "simple", engineActive: false });
      expect(invite.element.hidden).toBe(true);

      invite.sync({ model: null, editable: true, healthy: true, workspace: "simple", engineActive: false });
      expect(invite.element.hidden).toBe(true);

      invite.destroy();
    });
  });

  describe("montaggio in stage.ts", () => {
    it("mostra l'invito nella tavola, lo toglie al primo tratto, lo rimette con Annulla e segue sola lettura", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const life = openLifetime();
      const editor = createDrawEditor(host, SceneEngine.open(EMPTY_SVG), life, { workspace: "simple" });

      const invite = host.querySelector<HTMLElement>(".draw-foglio-vuoto")!;
      expect(invite).not.toBeNull();
      // Nella tavola, come nel prototipo: centrato sul foglio, non sull'editor.
      expect(invite.parentElement?.classList.contains("draw-stage")).toBe(true);
      expect(invite.hidden).toBe(false);

      // Primo tratto / forma: sparisce subito al cambio del modello.
      const ok = editor.perform("draw.tool.rect", {
        op: "add",
        parent: "l1",
        pos: { last: true },
        elem: { tag: "rect", attrs: { id: "o1a2b3c4d", x: "10", y: "10", width: "40", height: "30", fill: "#000000" } },
      });
      expect(ok).toBe(true);
      expect(invite.hidden).toBe(true);

      // Annulla riporta al foglio vuoto: l'invito torna.
      editor.undo();
      expect(invite.hidden).toBe(false);

      // In sola lettura l'invito si nasconde; tolta, torna.
      editor.setReadOnly(true);
      expect(invite.hidden).toBe(true);
      editor.setReadOnly(false);
      expect(invite.hidden).toBe(false);

      life.close();
      expect(host.querySelector(".draw-foglio-vuoto")).toBeNull();
    });

    it("ridisegna l'invito montato quando cambia la lingua", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const life = openLifetime();
      createDrawEditor(host, SceneEngine.open(EMPTY_SVG), life, { workspace: "simple" });
      const invite = host.querySelector<HTMLElement>(".draw-foglio-vuoto")!;
      expect(invite.children[0]!.textContent).toBe("Il foglio è vuoto");
      const orig = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
      Object.defineProperty(navigator, "language", { value: "en-US", configurable: true });
      try {
        for (const run of [...ascoltaLingua]) run();
        expect(invite.children[0]!.textContent).toBe("The canvas is empty");
      } finally {
        if (orig) Object.defineProperty(navigator, "language", orig);
        else Object.defineProperty(navigator, "language", { value: "it-IT", configurable: true });
        life.close();
      }
    });

    it("l'invito da solo segue la lingua inglese e italiana", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const orig = Object.getOwnPropertyDescriptor(Navigator.prototype, "language");
      Object.defineProperty(navigator, "language", { value: "en-US", configurable: true });
      try {
        const invite = createEmptySheetInvite(host);
        invite.sync({
          model: svgModel(`<g id="l1" fub:layer="Livello 1"></g>`),
          editable: true,
          healthy: true,
          workspace: "simple",
          engineActive: false,
        });
        expect(invite.element.children[0]!.textContent).toBe("The canvas is empty");
        expect(invite.element.children[1]!.textContent).toBe("Pick a tool on the left (or its key: R rectangle, P ink)");
        expect(invite.element.children[2]!.textContent).toBe(`Can't find it? ${displayBinding("Mod-/")} and type what you want to do`);

        invite.sync({
          model: svgModel(`<g id="l1" fub:layer="Livello 1"></g>`),
          editable: true,
          healthy: true,
          workspace: "full",
          engineActive: true,
          engineTools: [
            { strumento: "rectangle", tasto: "M" },
            { strumento: "pen", tasto: "P" },
          ],
          allTools: true,
        });
        expect(invite.element.children[1]!.textContent).toBe("Pick a tool on the left (or its key: M rectangle, P pen)");
        expect(invite.element.children[2]!.textContent).toBe("Can't find it? Open “All tools” at the end of the tools and search for it by name");
        invite.destroy();
      } finally {
        if (orig) Object.defineProperty(navigator, "language", orig);
        else Object.defineProperty(navigator, "language", { value: "it-IT", configurable: true });
      }
    });

    it("non monta l'invito in una scheda compatta (cardChrome)", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const life = openLifetime();
      createDrawEditor(host, SceneEngine.open(EMPTY_SVG), life, { workspace: "simple", compact: true });

      expect(host.querySelector(".draw-foglio-vuoto")).toBeNull();
      life.close();
    });
  });
});
