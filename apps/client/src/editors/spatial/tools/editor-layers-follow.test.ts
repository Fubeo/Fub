// @vitest-environment happy-dom
// Il livello corrente senza id, che si chiama per percorso, quando il testo del
// disegno cambia senza che qui si sia scelto un altro livello: un altro
// riquadro, il file riletto, il sorgente, Annulla, un salto nella cronologia.
// Resta quel livello, o si torna al livello in cima e il pulsante lo dice: mai
// un altro che ne ha preso il posto.
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../ui/lifetime";
import { cellaLivello } from "../livello-corrente";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor } from "./editor";
import type { EditorContext } from "./editor/context";
import { banco, dialog, drag, field, mount, spoken, submit } from "./editor-test-support";

/// Il contesto dell'ultimo editor montato, per il salto nella cronologia.
const preso = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("./editor/operations", async (real) => {
  const vero = await real<typeof import("./editor/operations")>();
  return { ...vero, installOperations: (ctx: EditorContext) => {
    vero.installOperations(ctx);
    preso.ctx = ctx;
  } };
});

const rect = (x: number, fill: string): string => `<rect x="${x}" y="40" width="10" height="10" fill="${fill}"/>`;
const livello = (nome: string, ...dentro: string[]): string => `<g fub:layer="${nome}">${dentro.join("")}</g>`;
const A = livello("A", rect(0, "#000000"));
const B = livello("B", rect(20, "#e69f00"));
const C = livello("C", rect(40, "#0072b2"));
const D = livello("D", rect(60, "#009e73"));
const con = (...livelli: string[]): string => doc(`<title>Prova</title>${livelli.join("")}`);
const testo = (...livelli: string[]): SceneEngine => SceneEngine.open(con(...livelli));

const pulsante = (host: HTMLElement = banco.host): HTMLButtonElement => host.querySelector<HTMLButtonElement>(".draw-layer-button")!;
const corrente = (host: HTMLElement = banco.host): string => pulsante(host).querySelector(".draw-layer-name")!.textContent ?? "";
const voci = (): HTMLButtonElement[] => {
  const aperti = document.querySelectorAll<HTMLElement>(".context-menu");
  return [...aperti[aperti.length - 1]!.querySelectorAll<HTMLButtonElement>("button")];
};
const premi = (label: string): void => voci().find((voce) => voce.querySelector(".menu-label")!.textContent === label)!.click();
const scegli = (label: string): void => {
  pulsante().click();
  premi(label);
};
/// I nomi dei livelli, dal fondo, e quanti oggetti ha ciascuno.
const livelli = (editor: DrawEditor = banco.editor): string[] =>
  [...editor.engine.text.matchAll(/fub:layer="([^"]*)"[^>]*>([^]*?)<\/g>/g)].map(([, nome, dentro]) => `${nome}${dentro!.match(/<rect/g)?.length ?? 0}`);
const disegna = (): void => {
  banco.editor.setTool("rect");
  drag([[60, 60], [90, 80]]);
};

afterEach(() => {
  for (const aperto of document.querySelectorAll(".context-menu")) aperto.remove();
});

describe("un testo che viene da fuori", () => {
  it("un livello tolto o aggiunto prima di lui: si disegna sempre nel livello scelto", () => {
    mount(con(A, B, C, D));
    scegli("B");
    banco.editor.setEngine(testo(B, C, D));
    expect(corrente()).toBe("B");
    banco.editor.setEngine(testo(A, D, B, C));
    expect(corrente()).toBe("B");
    disegna();
    expect(livelli()).toEqual(["A1", "D1", "B2", "C1"]);
  });

  it("tolto lui, il pulsante torna al livello in cima e non a chi ha preso il suo posto", () => {
    mount(con(A, B, C, D));
    scegli("B");
    banco.editor.setEngine(testo(A, C, D));
    expect(corrente()).toBe("D");
    disegna();
    expect(livelli()).toEqual(["A1", "C1", "D2"]);
  });

  it("tolto e rimesso, torna corrente se nessuno ha scelto altro", () => {
    mount(con(A, B, C, D));
    scegli("B");
    banco.editor.setEngine(testo(A, C, D));
    banco.editor.setEngine(testo(A, C, D, B));
    expect(corrente()).toBe("B");
    banco.editor.setEngine(testo(A, C, D));
    expect(corrente()).toBe("D");
  });

  it("rinominato e poi spostato, lo dicono i suoi oggetti", () => {
    mount(con(A, B, C, D));
    scegli("B");
    const altro = livello("Bozze", rect(20, "#e69f00"));
    banco.editor.setEngine(testo(A, altro, C, D));
    expect(corrente()).toBe("Bozze");
    banco.editor.setEngine(testo(altro, A, C, D));
    expect(corrente()).toBe("Bozze");
  });

  it("due livelli gemelli, e uno se ne va: non si sa quale, e si torna in cima", () => {
    mount(con(B, B, C, D));
    scegli("B");
    banco.editor.setEngine(testo(B, C, D));
    expect(corrente()).toBe("D");
  });

  it("riceve un id da un altro riquadro: resta lui, anche spostato", () => {
    mount(con(A, B, C, D));
    scegli("B");
    const conId = B.replace("<g ", '<g id="l9" ');
    banco.editor.setEngine(testo(A, conId, C, D));
    expect(corrente()).toBe("B");
    banco.editor.setEngine(testo(A, C, D, conId));
    expect(corrente()).toBe("B");
  });

  it("il file riletto e il sorgente scritto valgono come un altro riquadro", () => {
    mount(con(A, B, C, D));
    scegli("B");
    banco.editor.load(testo(B, C, D));
    expect(corrente()).toBe("B");
    expect(banco.editor.recordText(testo(C, D, B))).toBe(true);
    expect(corrente()).toBe("B");
    banco.editor.undo();
    expect(corrente()).toBe("B");
    banco.editor.load(testo(C, D));
    expect(corrente()).toBe("D");
  });

  it("due riquadri sulla stessa scelta: il testo arriva a uno e poi all'altro, e il livello è lo stesso", () => {
    const cella = cellaLivello();
    mount(con(A, B, C, D), { livello: cella });
    const host = document.createElement("div");
    document.body.append(host);
    const vita = openLifetime();
    const altro = createDrawEditor(host, testo(A, B, C, D), vita, { livello: cella });
    scegli("B");
    expect(corrente(host)).toBe("B");
    for (const [nuovo, atteso] of [[[B, C, D], "B"], [[C, B, D], "B"], [[C, D], "D"], [[C, D, B], "B"]] as const) {
      banco.editor.setEngine(testo(...nuovo));
      altro.setEngine(testo(...nuovo));
      expect([corrente(), corrente(host)]).toEqual([atteso, atteso]);
    }
    vita.close();
    host.remove();
  });

  it("un riquadro aperto dopo un testo arrivato a nessuno ritrova il livello, o parte da quello in cima", () => {
    const apri = (...nuovo: string[]): string => {
      const cella = cellaLivello();
      cella.set({ key: "@2", text: con(A, B, C, D) });
      const host = document.createElement("div");
      document.body.append(host);
      const vita = openLifetime();
      createDrawEditor(host, testo(...nuovo), vita, { livello: cella });
      const nome = corrente(host);
      vita.close();
      host.remove();
      return nome;
    };
    expect(apri(A, B, C, D)).toBe("B");
    expect(apri(B, C, D)).toBe("B");
    expect(apri(A, C, D)).toBe("D");
  });
});

describe("i passi, Annulla e la cronologia", () => {
  it("il livello sotto si elimina e torna: il livello scelto resta lui", () => {
    mount(con(A, B, C, D));
    scegli("A");
    scegli("Elimina «A»");
    scegli("C");
    expect(livelli()).toEqual(["B1", "C1", "D1"]);
    banco.editor.undo();
    expect(livelli()).toEqual(["A1", "B1", "C1", "D1"]);
    expect(corrente()).toBe("C");
    banco.editor.redo();
    expect(corrente()).toBe("C");
    const ctx = preso.ctx as EditorContext;
    ctx.goToPoint(ctx.history.start, null);
    expect(corrente()).toBe("C");
  });

  it("prende l'id col primo disegno e lo perde con Annulla: resta lui, anche dopo un testo da fuori", () => {
    mount(con(A, B, C, D));
    scegli("B");
    disegna();
    expect(livelli()).toEqual(["A1", "B2", "C1", "D1"]);
    banco.editor.undo();
    expect(corrente()).toBe("B");
    banco.editor.setEngine(testo(B, C, D));
    expect(corrente()).toBe("B");
  });
});

describe("un comando chiesto prima che il testo arrivi", () => {
  it("«Rinomina…» aperta: il nome va al livello di cui si parlava, o a nessuno e lo si dice", async () => {
    mount(con(A, B, C, D));
    scegli("B");
    scegli("Rinomina «B»…");
    expect(dialog()).not.toBeNull();
    (field("name") as HTMLInputElement).value = "Bozze";
    banco.editor.setEngine(testo(B, C, D));
    await submit();
    expect(livelli()).toEqual(["Bozze1", "C1", "D1"]);

    banco.editor.setEngine(testo(B, C, D));
    scegli("C");
    scegli("Rinomina «C»…");
    (field("name") as HTMLInputElement).value = "Perso";
    banco.editor.setEngine(testo(B, D));
    await submit();
    expect(livelli()).toEqual(["B1", "D1"]);
    expect(spoken()).toBe("Il livello «C» non c’è più: non è cambiato niente.");
  });

  it("il menu dei livelli aperto: sceglie ed elimina il livello che nomina, o lo dice", () => {
    mount(con(A, B, C, D));
    pulsante().click();
    banco.editor.setEngine(testo(B, C, D));
    premi("B");
    expect(corrente()).toBe("B");

    pulsante().click();
    banco.editor.setEngine(testo(C, D));
    premi("Elimina «B»");
    expect(livelli()).toEqual(["C1", "D1"]);
    expect(spoken()).toBe("Il livello «B» non c’è più: non è cambiato niente.");
  });

  it("«Sposta in un livello» aperto: gli oggetti vanno nel livello che nomina", () => {
    mount(con(A, B, C, D));
    banco.editor.select(["@4.0"]);
    const ctx = preso.ctx as EditorContext;
    const voce = ctx.intoItems().find((item) => item.label === "B")!;
    banco.editor.setEngine(testo(B, C, D));
    voce.run!();
    expect(livelli()).toEqual(["B2", "C1", "D0"]);
  });
});

describe("il nome che si scrive nell'albero, e un testo da fuori", () => {
  const campo = (): HTMLInputElement | null => banco.host.querySelector<HTMLInputElement>(".draw-object-rename");
  const apri = (chiave: string): void => {
    banco.host.querySelector<HTMLButtonElement>('[data-command="outline"]')?.click();
    const { tree, showObjects } = preso.ctx as EditorContext;
    showObjects(true);
    expect(tree.rename(chiave)).toBe(true);
    campo()!.value = "Nuovo";
  };

  it("il campo resta sulla sua riga, col suo testo e il fuoco, e il nome va a quel livello", () => {
    mount(con(A, B, C, D));
    apri("@2");
    banco.editor.setEngine(testo(B, C, D));
    expect(campo()?.value).toBe("Nuovo");
    expect(campo()?.closest("[data-key]")?.textContent).toContain("B");
    expect(document.activeElement).toBe(campo());
    campo()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(livelli()).toEqual(["Nuovo1", "C1", "D1"]);
  });

  it("tolto quel livello, il campo se ne va, lo si dice e nessuno prende il nome", () => {
    mount(con(A, B, C, D));
    apri("@2");
    banco.editor.setEngine(testo(A, C, D));
    expect(campo()).toBeNull();
    expect(livelli()).toEqual(["A1", "C1", "D1"]);
    expect(spoken()).toContain("Nuovo");
  });
});
