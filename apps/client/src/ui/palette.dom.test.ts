// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../host/contract";

const fake = vi.hoisted(() => ({
  listCommands: vi.fn(),
  invokeCommand: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("../host/ipc", () => ({ api: fake }));
vi.mock("../host/query", () => ({ settings: fake.settings }));

import { drawingCreateSpec } from "../host/fake";
import { allCommands, registerCommandForm, resetCommandForms, type CommandEntry } from "./commands";
import { state } from "../state/store";
import { commitFields, fieldsHold } from "../state/open-fields";
import { closeCommandPalette, deliverOutcome, DOCUMENT_ASK_DELAY_MS, openCommandPalette, openSlashPalette, startCommand } from "./palette";

function command(id: string, title: string): CommandSpec {
  return {
    id,
    title,
    description: `${title} description`,
    keybinding: null,
    params: [],
    scope: { writes: false, reach: "session", reversible: true },
    surfaces: [],
  };
}

const specs = [command("cmd.alpha", "Alpha"), command("cmd.beta", "Beta"), command("cmd.gamma", "Gamma")];
const host = {
  onEffect: vi.fn(),
  notify: vi.fn(),
  listDocuments: vi.fn(async () => []),
  flushPendingSave: vi.fn(async () => []),
};

async function openPalette(entries = specs): Promise<{
  overlay: HTMLElement;
  input: HTMLInputElement;
  list: HTMLUListElement;
}> {
  fake.listCommands.mockResolvedValue(entries);
  fake.settings.mockResolvedValue([]);
  await openCommandPalette(host);
  const overlay = document.getElementById("command-palette")!;
  const input = overlay.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const list = overlay.querySelector<HTMLUListElement>('ul[role="listbox"]')!;
  return { overlay, input, list };
}

function options(list: HTMLUListElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>('li[role="option"]:not(.palette-empty)'));
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
  fake.listCommands.mockReset();
  fake.invokeCommand.mockReset();
  fake.settings.mockReset();
  fake.invokeCommand.mockResolvedValue({ notify: null, effect: { kind: "done" }, undo: null, partial: null });
  host.onEffect.mockReset();
  host.notify.mockReset();
  resetCommandForms();
  state.commandSpecs = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
  closeCommandPalette();
  vi.runAllTimers();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("combobox della palette", () => {
  it("dichiara il popup e mantiene il fuoco sull'input", async () => {
    const { input, list } = await openPalette();
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-controls")).toBe(list.id);
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-autocomplete")).toBe("list");
    expect(list.id).toBe("command-palette-list");
    expect(list.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(input);

    const rows = options(list);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    expect(input.getAttribute("aria-activedescendant")).toBe(rows[0]!.id);
    expect(rows.filter((row) => row.getAttribute("aria-selected") === "true")).toEqual([rows[0]]);
  });

  it("Arrow aggiorna la selezione, conserva gli id nel filtro e non sposta il fuoco", async () => {
    const { input, list } = await openPalette();
    const alphaId = options(list)[0]!.id;
    const before = options(list);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));

    const afterArrow = options(list);
    expect(document.activeElement).toBe(input);
    expect(afterArrow[1]!.getAttribute("aria-selected")).toBe("true");
    expect(afterArrow.filter((row) => row.getAttribute("aria-selected") === "true")).toEqual([afterArrow[1]]);
    expect(input.getAttribute("aria-activedescendant")).toBe(afterArrow[1]!.id);
    // La freccia sposta la scelta sulle righe che ci sono, senza ricostruirle.
    expect(afterArrow).toEqual(before);
    afterArrow.forEach((row, index) => expect(row).toBe(before[index]));

    input.value = "alpha";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(options(list)).toHaveLength(1);
    expect(options(list)[0]!.id).toBe(alphaId);
    expect(input.getAttribute("aria-activedescendant")).toBe(alphaId);
    expect(document.activeElement).toBe(input);
  });

  it("rende un vuoto non selezionabile e toglie il descendant attivo", async () => {
    const { input, list } = await openPalette();
    input.value = "missing";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    const empty = list.querySelector<HTMLElement>(".palette-empty")!;
    expect(empty.getAttribute("role")).toBe("option");
    expect(empty.getAttribute("aria-disabled")).toBe("true");
    expect(empty.getAttribute("aria-selected")).toBe("false");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it("Invio della composizione (IME) non lancia il comando", async () => {
    const { input } = await openPalette();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }));
    // WebKit: la composizione è già chiusa, il keydown arriva col codice 229.
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }));
    await Promise.resolve();

    expect(fake.invokeCommand).not.toHaveBeenCalled();
    expect(input.isConnected).toBe(true);
  });

  it("Enter attiva il comando evidenziato", async () => {
    const { input } = await openPalette();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await Promise.resolve();

    expect(fake.invokeCommand).toHaveBeenCalledWith("cmd.beta", {}, "apply");
  });

  it("un piano senza una frase sua dice che cosa fa il comando", async () => {
    fake.invokeCommand.mockResolvedValue({
      notify: null,
      effect: { kind: "plan", summary: "", docs: [], edits: [] },
      undo: null,
      partial: null,
    });
    const { overlay, input } = await openPalette([{
      ...command("vault.cmd", "Sul vault"),
      description: "Scrive un rapporto in un file.",
      scope: { writes: true, reach: "vault", reversible: false },
    }]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(overlay.querySelector(".palette-summary")).not.toBeNull());
    expect(overlay.querySelector(".palette-summary")?.textContent).toBe("Scrive un rapporto in un file.");
  });

  it("un piano sul vault senza note si approva e poi si applica", async () => {
    const vaultCommand: CommandSpec = {
      ...command("vault.cmd", "Sul vault"),
      scope: { writes: true, reach: "vault", reversible: true },
    };
    fake.invokeCommand.mockImplementation(async (_id: string, _args: unknown, mode: string) =>
      mode === "dry_run"
        ? {
            notify: null,
            effect: { kind: "plan", summary: "Crea la cartella «a»", docs: [], edits: [] },
            undo: null,
            partial: null,
          }
        : { notify: null, effect: { kind: "done" }, undo: null, partial: null },
    );
    const { overlay, input } = await openPalette([vaultCommand]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(overlay.querySelector(".palette-summary")).not.toBeNull());

    expect(overlay.querySelector(".palette-summary")?.textContent).toBe("Crea la cartella «a»");
    const apply = overlay.querySelector<HTMLButtonElement>(".palette-actions button.primary")!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await vi.waitFor(() =>
      expect(fake.invokeCommand).toHaveBeenLastCalledWith("vault.cmd", {}, "apply"),
    );
    expect(fake.invokeCommand.mock.calls.map((call) => call[2])).toEqual(["dry_run", "apply"]);
  });

  it("il piano di «Nuova sottopagina» dice che cosa diventa che cosa: freccia, didascalia, percorsi (UX-711)", async () => {
    const subpage: CommandSpec = {
      ...command("note.subpage", "Nuova sottopagina"),
      scope: { writes: true, reach: "vault", reversible: true },
    };
    // Il sommario come lo scrive il kernel (`plan.subpage`), in due righe.
    const summary = "«Pagina iniziale.md» → «Pagina iniziale/_index.md»: la nota diventa la pagina della sua cartella\nNuova nota: «Pagina iniziale/Checkout.md»";
    fake.invokeCommand.mockResolvedValue({
      notify: null,
      effect: { kind: "plan", summary, docs: ["Pagina iniziale.md", "Pagina iniziale/_index.md", "Pagina iniziale/Checkout.md"], edits: [] },
      undo: null,
      partial: null,
    });
    const { overlay, input } = await openPalette([subpage]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(overlay.querySelector(".palette-plan")).not.toBeNull());

    expect(overlay.querySelector(".palette-summary")?.textContent).toContain("→");
    // La didascalia sta sopra l'elenco e gli dà il nome.
    const caption = overlay.querySelector<HTMLElement>(".palette-plan-caption")!;
    const list = overlay.querySelector<HTMLElement>(".palette-plan")!;
    expect(caption.textContent).toBe("Note coinvolte");
    expect(caption.nextElementSibling).toBe(list);
    expect(list.getAttribute("aria-labelledby")).toBe(caption.id);
    // Due righe col nome «Pagina iniziale» non si distinguerebbero: i percorsi sì.
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Pagina iniziale.md",
      "Pagina iniziale/_index.md",
      "Pagina iniziale/Checkout.md",
    ]);
  });

  /// IMP-4805: «Nota di oggi» crea un documento solo, come «Nuova nota»; il
  /// suo raggio è `document`, quindi Invio la esegue senza il passo
  /// «Anteprima» → «Applica», che resta a chi tocca più note.
  it("un comando che crea una nota sola parte con Invio, in un passo, senza piano", async () => {
    const text = (name: string) => ({ name, title: name, description: "", kind: { kind: "text" as const }, required: false });
    const daily = (reach: "document" | "vault"): CommandSpec => ({
      ...command("note.daily", "Nota di oggi"),
      params: [text("date"), text("folder"), text("template")],
      scope: { writes: true, reach, reversible: true },
    });
    fake.invokeCommand.mockResolvedValue({ notify: null, effect: { kind: "navigate", doc: "Diario/2026-11-29.md" }, undo: null, partial: null });
    const { input } = await openPalette([daily("document")]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const form = document.querySelector<HTMLFormElement>("#command-palette form")!;
    expect(form.querySelector<HTMLButtonElement>("button[type=submit], button.primary")?.textContent).not.toMatch(/Anteprima/);
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(host.onEffect).toHaveBeenCalledWith({ kind: "navigate", doc: "Diario/2026-11-29.md" }));
    expect(fake.invokeCommand.mock.calls.map((call) => [call[0], call[2]])).toEqual([["note.daily", "apply"]]);
    expect(document.getElementById("command-palette")).toBeNull();

    // La stessa forma con raggio sul vault passerebbe dal piano: è il raggio
    // a decidere, non il nome del comando.
    closeCommandPalette();
    fake.invokeCommand.mockClear();
    const again = await openPalette([daily("vault")]);
    again.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    document.querySelector<HTMLFormElement>("#command-palette form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(fake.invokeCommand).toHaveBeenCalled());
    expect(fake.invokeCommand.mock.calls[0]![2]).toBe("dry_run");
  });

  it("un «Applica» rifiutato dice perché e si ripreme, rimesso a posto il vault (UX-6204)", async () => {
    const vaultCommand: CommandSpec = {
      ...command("vault.cmd", "Sul vault"),
      scope: { writes: true, reach: "vault", reversible: true },
    };
    const missing = { kind: "not_found", message: "Il modello «Modelli/Riunione.md» non c'è nel vault" };
    let applies = 0;
    fake.invokeCommand.mockImplementation(async (_id: string, _args: unknown, mode: string) => {
      if (mode === "dry_run") {
        return { notify: null, effect: { kind: "plan", summary: "Crea «Nota.md»", docs: [], edits: [] }, undo: null, partial: null };
      }
      applies += 1;
      if (applies === 1) throw missing;
      return { notify: null, effect: { kind: "done" }, undo: null, partial: null };
    });
    const { overlay, input } = await openPalette([vaultCommand]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(overlay.querySelector(".palette-summary")).not.toBeNull());
    const apply = overlay.querySelector<HTMLButtonElement>(".palette-actions button.primary")!;
    apply.click();
    await vi.waitFor(() => expect(overlay.querySelector(".palette-error")).not.toBeNull());

    expect(overlay.querySelector(".palette-error")?.textContent).toContain("Modelli/Riunione.md");
    expect(apply.disabled).toBe(false);
    // Detto una volta sola, qui, e annunciato: niente avviso con la stessa frase.
    expect(overlay.querySelector(".palette-error")?.getAttribute("role")).toBe("alert");
    expect(host.notify).not.toHaveBeenCalled();
    apply.click();
    await vi.waitFor(() => expect(applies).toBe(2));
    expect(fake.invokeCommand.mock.calls.map((call) => call[2])).toEqual(["dry_run", "apply", "apply"]);
  });

  it("un rifiuto arrivato a palette chiusa resta un avviso", async () => {
    let refuse: (error: unknown) => void = () => undefined;
    fake.invokeCommand.mockImplementation(() => new Promise((_, reject) => { refuse = reject; }));
    const { input } = await openPalette([
      { ...command("vault.cmd", "Sul vault"), scope: { writes: true, reach: "vault", reversible: true } },
    ]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(fake.invokeCommand).toHaveBeenCalled());
    closeCommandPalette();
    refuse({ kind: "not_found", message: "Il modello non c'è" });
    await vi.waitFor(() => expect(host.notify).toHaveBeenCalledWith(expect.stringContaining("Il modello non c'è"), "guasto"));
  });

  it("una copia completa chiude prima le finestre di documento, e se una resta non parte", async () => {
    const snapshot: CommandSpec = {
      ...command("vault.snapshot.apply", "Ripristina"),
      scope: { writes: true, reach: "vault", reversible: false },
    };
    const steps: string[] = [];
    fake.invokeCommand.mockImplementation(async (_id: string, _args: unknown, mode: string) => {
      steps.push(mode);
      return mode === "dry_run"
        ? { notify: null, effect: { kind: "plan", summary: "Ripristina", docs: [], edits: [] }, undo: null, partial: null }
        : { notify: null, effect: { kind: "done" }, undo: null, partial: null };
    });
    let closes = false;
    const closing = vi.fn(async () => { steps.push("finestre"); return closes; });
    Object.assign(host, { closeDocumentWindows: closing });
    try {
      const { overlay, input } = await openPalette([snapshot]);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(overlay.querySelector(".palette-summary")).not.toBeNull());
      const apply = overlay.querySelector<HTMLButtonElement>(".palette-actions button")!;
      const button = [...overlay.querySelectorAll<HTMLButtonElement>(".palette-actions button")].find((one) => one.classList.contains("danger")) ?? apply;
      button.click();
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      expect(steps).toEqual(["dry_run", "finestre"]);
      closes = true;
      button.click();
      await vi.waitFor(() => expect(steps).toEqual(["dry_run", "finestre", "finestre", "apply"]));
    } finally {
      Reflect.deleteProperty(host, "closeDocumentWindows");
    }
  });

  it("un comando da simulare che non dà un piano si chiude prima di consegnare l'esito: la nota aperta tiene il fuoco", async () => {
    const vaultCommand: CommandSpec = {
      ...command("vault.cmd", "Sul vault"),
      scope: { writes: true, reach: "vault", reversible: true },
    };
    fake.invokeCommand.mockResolvedValue({ notify: null, effect: { kind: "navigate", doc: "Nota.md" }, undo: null, partial: null });
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const editor = document.createElement("textarea");
    document.body.appendChild(editor);
    // La shell apre la nota e le dà il fuoco, come `openDocument`.
    host.onEffect.mockImplementation(async () => {
      editor.focus();
    });
    try {
      const { input } = await openPalette([vaultCommand]);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(host.onEffect).toHaveBeenCalledWith({ kind: "navigate", doc: "Nota.md" }));
      await Promise.resolve();
      vi.runAllTimers();
      expect(fake.invokeCommand.mock.calls.map((call) => call[2])).toEqual(["dry_run"]);
      expect(document.getElementById("command-palette")).toBeNull();
      expect(document.activeElement).toBe(editor);
    } finally {
      host.onEffect.mockReset();
    }
  });

  it("un kernel che non risponde non tiene chiusa la palette, e i suoi comandi arrivano dopo", async () => {
    await openPalette([command("cmd.old", "Vecchio")]);
    closeCommandPalette();
    vi.runAllTimers();
    let answer!: (value: CommandSpec[]) => void;
    fake.listCommands.mockReturnValue(new Promise<CommandSpec[]>((resolve) => { answer = resolve; }));
    fake.settings.mockResolvedValue([]);
    const opening = openCommandPalette(host);
    await vi.advanceTimersByTimeAsync(400);
    const overlay = document.getElementById("command-palette");
    expect(overlay).not.toBeNull();
    const titles = () => [...overlay!.querySelectorAll(".palette-title")].map((node) => node.textContent);
    expect(titles()).toContain("Vecchio");
    const input = overlay!.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.value = "uo";
    input.dispatchEvent(new Event("input"));
    answer([command("cmd.new", "Nuovo")]);
    await opening;
    // L'elenco nuovo, filtrato da ciò che era già scritto.
    expect(input.value).toBe("uo");
    expect(titles()).toContain("Nuovo");
    expect(titles()).not.toContain("Vecchio");
  });

  it("chiudendo rimuove la superficie e restituisce il fuoco", async () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    await openPalette();
    closeCommandPalette();
    vi.runAllTimers();

    expect(document.getElementById("command-palette")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe("la scatola accanto al cursore", () => {
  it("dice quanto posto ha dal suo lato, e non lo lascia alla palette seguente", async () => {
    const slash = { ...command("cmd.slash", "Slash"), surfaces: ["slash" as const] };
    fake.listCommands.mockResolvedValue([slash]);
    fake.settings.mockResolvedValue([]);
    const owner = document.createElement("div");
    document.body.append(owner);
    const open = (top: number) =>
      openSlashPalette(owner, "", () => true, { ...host, publishContext: async () => {} }, undefined, {
        left: 100, right: 101, top, bottom: top + 20,
      });
    const box = () => document.querySelector<HTMLElement>("#command-palette .palette-box")!;
    await open(100);
    expect(box().style.getPropertyValue("--caret-room")).toBe(`${window.innerHeight - 126 - 6}px`);
    await open(window.innerHeight - 40);
    expect(box().style.getPropertyValue("--caret-room")).toBe(`${window.innerHeight - 40 - 6 - 6}px`);
    await openPalette();
    expect(box().style.getPropertyValue("--caret-room")).toBe("");
  });
});

describe("un comando scelto dal menu del tasto destro", () => {
  it("dà il fuoco al primo campo del modulo quando la scatola si vede", async () => {
    const asks: CommandSpec = {
      ...command("cmd.asks", "Asks"),
      surfaces: ["slash" as const],
      params: [{ name: "name", title: "Nome", description: "", kind: { type: "text" }, required: false }],
    } as unknown as CommandSpec;
    fake.listCommands.mockResolvedValue([asks]);
    fake.settings.mockResolvedValue([]);
    const owner = document.createElement("div");
    document.body.append(owner);
    // Un browser non dà il fuoco a ciò che è nascosto; jsdom sì.
    const real = HTMLElement.prototype.focus;
    const spy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options) {
      if (!this.closest("[hidden]")) real.call(this, options);
    });
    try {
      await openSlashPalette(owner, "", () => true, { ...host, publishContext: async () => {} }, undefined, null, "cmd.asks");
      const field = document.querySelector("#command-palette .palette-form input");
      expect(field).not.toBeNull();
      expect(document.activeElement).toBe(field);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("il modulo proprio di un comando", () => {
  /// La voce di `drawing.create` come la vede la tastiera.
  function creation(): CommandEntry {
    state.commandSpecs = [drawingCreateSpec()];
    return allCommands().find((entry) => entry.id === "drawing.create")!;
  }

  it("Invio su un comando che ha un modulo chiude la palette e apre il modulo, senza invocare niente", async () => {
    const opened: Record<string, string>[] = [];
    registerCommandForm("drawing.create", (prefill) => opened.push({ ...prefill }));
    const { input } = await openPalette([drawingCreateSpec(), command("cmd.alpha", "Alpha")]);
    input.value = "nuovo disegno";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    vi.runAllTimers();
    await Promise.resolve();

    expect(opened).toEqual([{}]);
    expect(document.getElementById("command-palette")).toBeNull();
    expect(fake.invokeCommand).not.toHaveBeenCalled();
  });

  it("una scorciatoia lo apre senza passare dalla palette, col prefill di chi lo lancia", () => {
    const opened: Record<string, string>[] = [];
    registerCommandForm("drawing.create", (prefill) => opened.push({ ...prefill }));
    startCommand(creation(), host, { folder: "Schemi" });

    expect(opened).toEqual([{ folder: "Schemi" }]);
    expect(document.getElementById("command-palette")).toBeNull();
    expect(fake.invokeCommand).not.toHaveBeenCalled();
  });

  it("un comando che crea e apre chiede prima alla scheda che si vede: rifiutato, non c'è né modulo né file", async () => {
    let gives = false;
    const leavesForNew = vi.fn(async () => gives);
    Object.assign(host, { leavesForNew });
    const opened: Record<string, string>[] = [];
    registerCommandForm("drawing.create", (prefill) => opened.push({ ...prefill }));
    const daily: CommandSpec = { ...command("note.daily", "Nota del giorno"), scope: { writes: true, reach: "document", reversible: true } };
    const entry = (spec: CommandSpec): CommandEntry => ({ ...creation(), id: spec.id, title: spec.title, spec });
    try {
      startCommand(creation(), host);
      startCommand(entry(daily), host);
      await vi.runAllTimersAsync();
      expect(leavesForNew).toHaveBeenCalledTimes(2);
      expect(opened).toEqual([]);
      expect(fake.invokeCommand).not.toHaveBeenCalled();
      expect(document.getElementById("command-palette")).toBeNull();

      const { input } = await openPalette([daily]);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      await vi.runAllTimersAsync();
      expect(fake.invokeCommand).not.toHaveBeenCalled();
      expect(document.getElementById("command-palette")).toBeNull();

      startCommand(entry(command("cmd.alpha", "Alpha")), host);
      await vi.runAllTimersAsync();
      expect(leavesForNew).toHaveBeenCalledTimes(3);
      expect(fake.invokeCommand).toHaveBeenCalledTimes(1);

      gives = true;
      startCommand(creation(), host);
      await vi.runAllTimersAsync();
      expect(opened).toEqual([{}]);
    } finally {
      Reflect.deleteProperty(host, "leavesForNew");
    }
  });

  it("se la palette era aperta, la chiude e apre il modulo una volta sola", async () => {
    await openPalette([drawingCreateSpec()]);
    expect(document.getElementById("command-palette")).not.toBeNull();
    const opened: Record<string, string>[] = [];
    registerCommandForm("drawing.create", (prefill) => opened.push({ ...prefill }));
    startCommand(creation(), host);
    vi.runAllTimers();
    expect(opened).toEqual([{}]);
    expect(document.getElementById("command-palette")).toBeNull();
  });

  it("senza un modulo registrato il comando passa dal modulo generico, e il prefill riempie i campi", async () => {
    // happy-dom non mette `Option` fra i globali, e il modulo generico lo usa
    // per le scelte.
    vi.stubGlobal(
      "Option",
      function (text: string, value: string) {
        const option = document.createElement("option");
        option.textContent = text;
        option.value = value;
        return option;
      },
    );
    startCommand(creation(), host, { folder: "Schemi", template: "slide" });
    const overlay = document.getElementById("command-palette")!;
    const fields = [...overlay.querySelectorAll<HTMLInputElement | HTMLSelectElement>("form input, form select")];
    const byLabel = (title: string) =>
      fields.find((field) => field.closest("label")?.querySelector(".palette-label")?.textContent === title)!;
    expect(byLabel("Cartella").value).toBe("Schemi");
    expect(byLabel("Modello").value).toBe("slide");
    expect(byLabel("Nome").value).toBe("");
    expect(fake.invokeCommand).not.toHaveBeenCalled();

    overlay.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() =>
      expect(fake.invokeCommand).toHaveBeenCalledWith(
        "drawing.create",
        expect.objectContaining({ folder: "Schemi", template: "slide" }),
        "apply",
      ),
    );
  });

  it("una casella facoltativa nasce né sì né no: intatta non si manda, spenta vale «no»", async () => {
    const spec = {
      ...command("note.merge", "Unisci"),
      params: [{ name: "trash", title: "Cestina", description: "", kind: { kind: "bool" as const }, required: false }],
    };
    const send = async (clicks: number) => {
      fake.invokeCommand.mockClear();
      startCommand({ id: spec.id, title: spec.title, spec } as unknown as CommandEntry, host);
      const box = document.querySelector<HTMLInputElement>('#command-palette input[type="checkbox"]')!;
      expect(box.indeterminate).toBe(true);
      for (let i = 0; i < clicks; i += 1) {
        box.checked = i % 2 === 0;
        box.indeterminate = false;
      }
      document.querySelector("#command-palette form")!.dispatchEvent(new Event("submit", { cancelable: true }));
      await vi.waitFor(() => expect(fake.invokeCommand).toHaveBeenCalled());
      const sent = fake.invokeCommand.mock.calls[0]![1];
      closeCommandPalette();
      vi.runAllTimers();
      return sent;
    };
    expect(await send(0)).not.toHaveProperty("trash");
    expect(await send(1)).toMatchObject({ trash: true });
    expect(await send(2)).toMatchObject({ trash: false });
  });

  it("un elenco di note obbligatorio non dice che vuoto vale tutto il vault", () => {
    const hint = (required: boolean) => {
      const docs = { name: "docs", title: "Note", description: "", kind: { kind: "documents" as const }, required };
      const spec = { ...command("vault.archive", "Archivia"), params: [docs] };
      startCommand({ id: spec.id, title: spec.title, spec } as unknown as CommandEntry, host);
      const text = document.querySelector<HTMLTextAreaElement>("#command-palette textarea")!.placeholder;
      closeCommandPalette();
      vi.runAllTimers();
      return text;
    };
    expect(hint(false)).toContain("vault");
    expect(hint(true)).not.toContain("vault");
  });

  it("un comando di shell non ha moduli: parte com'è", () => {
    const run = vi.fn();
    registerCommandForm("shell.qualcosa", () => {
      throw new Error("un comando di shell non ha un modulo");
    });
    startCommand(
      { id: "shell.qualcosa", title: "Qualcosa", description: "", layer: "global", binding: null, declared: null, spec: null, run },
      host,
    );
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("consegnare l'esito di un comando", () => {
  it("avvisa, ricorda il comando e passa l'effetto alla shell: lo stesso giro della palette", async () => {
    const effect = { kind: "navigate" as const, doc: "Schemi/Disegno.svg" };
    await deliverOutcome({ notify: "Creato", effect, undo: null, partial: null }, host, "drawing.create");
    expect(host.notify).toHaveBeenCalledWith("Creato", "info", undefined);
    expect(host.onEffect).toHaveBeenCalledWith(effect);
  });

  it("un «Annulla» che non riesce dice di quale documento parla", async () => {
    const undo = { label: "Togli", steps: [{ kind: "command" as const, command: "note.trash", args: { doc: "Schemi/Disegno.svg" } }] };
    await deliverOutcome({ notify: "Creato", effect: { kind: "done" }, undo, partial: null }, host);
    const notify = vi.mocked(host.notify);
    fake.invokeCommand.mockRejectedValueOnce(new Error("il disco è pieno"));
    await (notify.mock.calls[notify.mock.calls.length - 1]![2] as { run: () => unknown }).run();
    expect(notify).toHaveBeenLastCalledWith("L'annullamento su «Disegno» non è riuscito: il disco è pieno", "guasto");
  });

  it("un esito a metà si avvisa col tono del guasto", async () => {
    await deliverOutcome(
      { notify: "Creato a metà", effect: { kind: "done" }, undo: null, partial: { done: 1, total: 2 } as never },
      host,
    );
    expect(host.notify).toHaveBeenCalledWith("Creato a metà", "guasto", undefined);
  });
});

describe("i comandi della superficie col fuoco", () => {
  function surfaceEntry(id: string, title: string, unavailable: string | null, run: () => void): CommandEntry {
    return { id, title, description: "Scheda Home della barra", layer: "surface", binding: null, declared: null, spec: null, run, group: "Foglio", unavailable };
  }

  it("li mostra col gruppo, e uno spento col suo motivo, che non si esegue", async () => {
    const bold = vi.fn();
    const undo = vi.fn();
    const editorCommands = () => [surfaceEntry("fogli.home.bold", "Grassetto", null, bold), surfaceEntry("fogli.edit.undo", "Annulla", "nothing to undo", undo)];
    fake.listCommands.mockResolvedValue([]);
    fake.settings.mockResolvedValue([]);
    await openCommandPalette({ ...host, editorCommands });
    const overlay = document.getElementById("command-palette")!;
    const input = overlay.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    const list = overlay.querySelector<HTMLUListElement>('ul[role="listbox"]')!;
    input.value = "annulla";
    input.dispatchEvent(new Event("input"));
    const [off] = options(list);
    expect(off!.querySelector(".palette-title")!.textContent).toBe("Annulla");
    expect(off!.querySelector(".palette-scope")!.textContent).toBe("Foglio");
    expect(off!.getAttribute("aria-disabled")).toBe("true");
    expect(off!.querySelector(".palette-desc")!.textContent).toBe("nothing to undo");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(undo).not.toHaveBeenCalled();
    expect(host.notify).toHaveBeenCalledWith("nothing to undo", "info");
    expect(document.getElementById("command-palette")).toBeNull();

    await openCommandPalette({ ...host, editorCommands });
    const again = document.getElementById("command-palette")!.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    again.value = "grassetto";
    again.dispatchEvent(new Event("input"));
    again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(bold).toHaveBeenCalledTimes(1);
  });

  it("startCommand non esegue un comando spento", () => {
    const run = vi.fn();
    startCommand(surfaceEntry("fogli.edit.undo", "Annulla", "nothing to undo", run), host);
    expect(run).not.toHaveBeenCalled();
    expect(host.notify).toHaveBeenCalledWith("nothing to undo", "info");
  });
});

describe("i suggerimenti dei campi documento (#237 R06)", () => {
  function moveEntry(): CommandEntry {
    const spec: CommandSpec = {
      ...command("doc.move", "Sposta"),
      params: [{ name: "doc", title: "Documento", description: "", kind: { kind: "document" }, required: true }],
    };
    return { id: spec.id, title: spec.title, description: spec.description, layer: "global", binding: null, declared: null, spec, run: null };
  }
  const suggestions = () =>
    [...document.querySelectorAll<HTMLOptionElement>("#palette-docs option")].map((option) => option.value);
  const documentField = () => document.querySelector<HTMLInputElement>('#command-palette input[list="palette-docs"]')!;
  const type = (text: string) => {
    documentField().value = text;
    documentField().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };

  it("il documento obbligatorio parte da quello aperto, scelto per intero", async () => {
    const withOpen = { ...host, listDocuments: async () => [], activeDocument: () => "Note/aperta.md" };
    startCommand(moveEntry(), withOpen);
    await settle();
    const field = documentField();
    expect(field.value).toBe("Note/aperta.md");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    // La proposta non è testo dell'utente: chiudere non chiede niente.
    expect(fieldsHold()).toBe(false);
    closeCommandPalette();

    // Ciò che il chiamante sa già vince sulla nota aperta.
    startCommand(moveEntry(), withOpen, { doc: "Note/scelta.md" });
    await settle();
    expect(documentField().value).toBe("Note/scelta.md");
    closeCommandPalette();

    // Un campo facoltativo o con un altro nome resta com'era.
    for (const change of [{ required: false }, { name: "to" }]) {
      const entry = moveEntry();
      entry.spec!.params[0] = { ...entry.spec!.params[0]!, ...change };
      startCommand(entry, withOpen);
      await settle();
      expect(documentField().value).toBe("");
      closeCommandPalette();
    }
  });

  it("un modulo a metà ferma chi chiude Fub, vuoto no, ed Esc lo lascia", async () => {
    startCommand(moveEntry(), { ...host, listDocuments: async () => [] });
    await settle();
    documentField().focus();
    expect(fieldsHold()).toBe(false);
    type("Nota.md");
    expect(await commitFields()).toEqual([{ doc: moveEntry().title, reason: expect.stringContaining("non è ancora confermato") }]);
    expect(document.activeElement).toBe(documentField());
    documentField().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(fieldsHold()).toBe(false);
  });

  it("scrivendo, chiede per nome dopo l'attesa e trova la nota fuori dalla finestra", async () => {
    const window = Array.from({ length: 200 }, (_, i) => `nota-${i}.md`);
    const listDocuments = vi.fn(async (text = "") => (text ? ["Archivio/lontana.md"] : window));
    startCommand(moveEntry(), { ...host, listDocuments });
    await settle();
    // La domanda a campo vuoto parte subito, all'apertura.
    expect(listDocuments).toHaveBeenCalledTimes(1);
    expect(suggestions()).toHaveLength(200);
    expect(suggestions()).not.toContain("Archivio/lontana.md");

    type("lont");
    vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS);
    await settle();
    expect(suggestions()).toEqual(["Archivio/lontana.md"]);
    expect(listDocuments).toHaveBeenLastCalledWith("lont");
  });

  it("più battute di fila fanno una domanda sola, per il testo dell'ultima", async () => {
    const listDocuments = vi.fn(async (text = "") => (text ? [`${text}.md`] : []));
    startCommand(moveEntry(), { ...host, listDocuments });
    await settle();
    listDocuments.mockClear();

    for (const text of ["l", "lo", "lon", "lont"]) {
      type(text);
      vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS - 1);
    }
    expect(listDocuments).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await settle();
    expect(listDocuments.mock.calls).toEqual([["lont"]]);
    expect(suggestions()).toEqual(["lont.md"]);
  });

  it("chiusa la palette, la domanda in attesa non parte", async () => {
    const listDocuments = vi.fn(async () => [] as string[]);
    startCommand(moveEntry(), { ...host, listDocuments });
    await settle();
    listDocuments.mockClear();

    type("lont");
    closeCommandPalette();
    vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS * 2);
    await settle();
    expect(listDocuments).not.toHaveBeenCalled();
  });

  it("vince l'ultima battuta: una risposta lenta non riscrive quella nuova", async () => {
    const pending: Record<string, (docs: string[]) => void> = {};
    const listDocuments = vi.fn((text = "") =>
      text ? new Promise<string[]>((resolve) => { pending[text] = resolve; }) : Promise.resolve(["prima.md"]));
    startCommand(moveEntry(), { ...host, listDocuments });
    await settle();
    expect(suggestions()).toEqual(["prima.md"]);

    type("l");
    vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS);
    type("lo");
    vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS);
    pending["lo"]!(["lontana.md"]);
    await settle();
    expect(suggestions()).toEqual(["lontana.md"]);
    pending["l"]!(["lago.md", "lontana.md"]);
    await settle();
    expect(suggestions()).toEqual(["lontana.md"]);
  });
});

describe("la nota nuova da un modello si sceglie da un elenco (UX-311, UX-414)", () => {
  const SHAPE = { kind: "note_in_folder", component: "fub.template", setting: "template.folder" } as const;
  function fromTemplate(shaped = true): CommandEntry {
    const spec: CommandSpec = {
      ...command("note.from_template", "Nuova nota da un modello"),
      params: [
        { name: "template", title: "Modello", description: "", kind: { kind: "text" }, required: true, ...(shaped ? { shape: SHAPE } : {}) },
        { name: "name", title: "Nome", description: "", kind: { kind: "text" }, required: false },
      ],
    };
    return { id: spec.id, title: spec.title, description: spec.description, layer: "global", binding: null, declared: null, spec, run: null };
  }
  const picker = () => document.querySelector<HTMLInputElement>('#command-palette .palette-form input[role="combobox"]');
  const proposals = () =>
    [...document.querySelectorAll<HTMLElement>('#command-palette .palette-pick li[role="option"]')].map((option) => [
      option.dataset.value,
      option.textContent,
    ]);
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  const folderNotes = () =>
    vi.fn(async (_shape: unknown, text: string) => ({
      folder: "Templates",
      notes: text ? ["Templates/Libri/Scheda di lettura.md"] : ["Templates/Modello riunione.md", "Templates/Libri/Scheda di lettura.md"],
    }));

  it("si sceglie un modello dall'elenco, per nome, e la nota nasce da quello", async () => {
    const listFolderNotes = folderNotes();
    startCommand(fromTemplate(), { ...host, listFolderNotes });
    await settle();
    expect(listFolderNotes).toHaveBeenCalledWith(SHAPE, "");
    // Il nome, e accanto la sottocartella quando c'è.
    expect(proposals()).toEqual([
      ["Templates/Modello riunione.md", "Modello riunione"],
      ["Templates/Libri/Scheda di lettura.md", "Scheda di lettura" + "Libri"],
    ]);
    // Il nome della nota non è un modello: un solo elenco.
    expect(document.querySelectorAll("#command-palette .palette-pick")).toHaveLength(1);

    document.querySelectorAll<HTMLElement>('#command-palette .palette-pick li[role="option"]')[1]!.click();
    expect(picker()!.value).toBe("Templates/Libri/Scheda di lettura.md");
    document.querySelector<HTMLFormElement>("#command-palette form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(fake.invokeCommand).toHaveBeenCalledWith(
      "note.from_template",
      { template: "Templates/Libri/Scheda di lettura.md" },
      "apply",
    );
  });

  it("scrivendo si filtra; frecce e Invio scelgono senza mandare il modulo", async () => {
    const listFolderNotes = folderNotes();
    startCommand(fromTemplate(), { ...host, listFolderNotes });
    await settle();
    const field = picker()!;
    field.value = "scheda";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    vi.advanceTimersByTime(DOCUMENT_ASK_DELAY_MS);
    await settle();
    expect(listFolderNotes).toHaveBeenLastCalledWith(SHAPE, "scheda");
    expect(proposals().map(([value]) => value)).toEqual(["Templates/Libri/Scheda di lettura.md"]);

    field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    const option = document.querySelector<HTMLElement>('#command-palette .palette-pick li[role="option"]')!;
    expect(option.getAttribute("aria-selected")).toBe("true");
    expect(field.getAttribute("aria-activedescendant")).toBe(option.id);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(field.value).toBe("Templates/Libri/Scheda di lettura.md");
    expect(fake.invokeCommand).not.toHaveBeenCalled();
    // Nessun campo documento: la finestra dei documenti non si chiede.
    expect(host.listDocuments).not.toHaveBeenCalled();
  });

  it("Invio subito dopo aver riscritto non rimette la proposta scelta prima", async () => {
    startCommand(fromTemplate(), { ...host, listFolderNotes: folderNotes() });
    await settle();
    const field = picker()!;
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(field.hasAttribute("aria-activedescendant")).toBe(true);
    field.value = "Altrove/Mio modello.md";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(field.hasAttribute("aria-activedescendant")).toBe(false);
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(field.value).toBe("Altrove/Mio modello.md");
  });

  it("scrivere il percorso a mano va ancora", async () => {
    startCommand(fromTemplate(), { ...host, listFolderNotes: folderNotes() });
    await settle();
    picker()!.value = "Altrove/Mio modello.md";
    document.querySelector<HTMLFormElement>("#command-palette form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(fake.invokeCommand).toHaveBeenCalledWith("note.from_template", { template: "Altrove/Mio modello.md" }, "apply");
  });

  it("una cartella vuota lo dice, nominandola", async () => {
    startCommand(fromTemplate(), { ...host, listFolderNotes: vi.fn(async () => ({ folder: "Modelli", notes: [] })) });
    await settle();
    expect(document.querySelector("#command-palette .palette-pick .palette-empty")?.textContent).toContain("«Modelli»");
  });

  it("senza la fonte, o senza la forma (un kernel di prima), il campo resta un testo libero", async () => {
    startCommand(fromTemplate(), host);
    await settle();
    expect(document.querySelector("#command-palette .palette-pick")).toBeNull();
    closeCommandPalette();
    startCommand(fromTemplate(false), { ...host, listFolderNotes: folderNotes() });
    await settle();
    expect(document.querySelector("#command-palette .palette-pick")).toBeNull();
    expect(document.querySelector<HTMLInputElement>('#command-palette .palette-form input[type="text"]')).not.toBeNull();
  });
});

describe("le proprietà della nota nuova sono righe nome e valore (UX-511)", () => {
  function newNote(): CommandEntry {
    const spec: CommandSpec = {
      ...command("note.create", "Nuova nota"),
      params: [
        { name: "name", title: "Nome", description: "Come si chiamerà la nota.", kind: { kind: "text" }, required: false },
        {
          name: "properties",
          title: "Proprietà",
          description: "Facoltative: le informazioni con cui nasce la nota.",
          kind: { kind: "text" },
          required: false,
          shape: { kind: "properties" },
        },
      ],
    };
    return { id: spec.id, title: spec.title, description: spec.description, layer: "global", binding: null, declared: null, spec, run: null };
  }
  const submit = async () => {
    document.querySelector<HTMLFormElement>("#command-palette form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  const row = (n: number) => document.querySelectorAll<HTMLElement>("#command-palette .palette-props-row")[n]!;
  const type = (input: HTMLInputElement | null, value: string) => {
    input!.value = value;
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  };

  /// Ciò che si legge nella vista di serie: il testo e i suggerimenti dei
  /// campi, senza il contenuto della parte avanzata chiusa (il suo titolo sì).
  function visibleText(): string {
    const form = document.querySelector<HTMLElement>("#command-palette")!.cloneNode(true) as HTMLElement;
    for (const details of form.querySelectorAll("details:not([open])")) {
      for (const child of [...details.children]) if (child.tagName !== "SUMMARY") child.remove();
    }
    const hints = [...form.querySelectorAll("[placeholder], [aria-label], [title]")].flatMap((node) =>
      ["placeholder", "aria-label", "title"].map((name) => node.getAttribute(name) ?? ""));
    return [form.textContent ?? "", ...hints].join(" ");
  }

  it("la vista di serie non dice «JSON» né «frontmatter»", async () => {
    startCommand(newNote(), host);
    expect(document.querySelector("#command-palette .palette-props-row")).not.toBeNull();
    expect(visibleText()).not.toMatch(/json|frontmatter/i);
  });

  it("le righe diventano l'oggetto che il comando accetta; quelle vuote non contano", async () => {
    startCommand(newNote(), host);
    type(row(0).querySelector(".palette-props-name"), " stato ");
    type(row(0).querySelector(".palette-props-value"), "da fare");
    document.querySelector<HTMLButtonElement>("#command-palette .palette-props-add")!.click();
    document.querySelector<HTMLButtonElement>("#command-palette .palette-props-add")!.click();
    type(row(2).querySelector(".palette-props-name"), "voto");
    type(row(2).querySelector(".palette-props-value"), "3");
    await submit();
    expect(fake.invokeCommand).toHaveBeenCalledWith("note.create", { properties: '{"stato":"da fare","voto":"3"}' }, "apply");
  });

  it("nessuna proprietà: il parametro non parte", async () => {
    startCommand(newNote(), host);
    await submit();
    expect(fake.invokeCommand).toHaveBeenCalledWith("note.create", {}, "apply");
  });

  it("un valore senza nome o un nome ripetuto si dicono, e il comando non parte", async () => {
    startCommand(newNote(), host);
    type(row(0).querySelector(".palette-props-value"), "da fare");
    await submit();
    expect(document.querySelector("#command-palette .palette-error")?.textContent).toContain("«da fare»");
    type(row(0).querySelector(".palette-props-name"), "stato");
    document.querySelector<HTMLButtonElement>("#command-palette .palette-props-add")!.click();
    type(row(1).querySelector(".palette-props-name"), "stato");
    await submit();
    expect(document.querySelector("#command-palette .palette-error")?.textContent).toContain("«stato»");
    expect(fake.invokeCommand).not.toHaveBeenCalled();
    // Togliere la riga di troppo basta.
    row(1).querySelector<HTMLButtonElement>(".palette-props-remove")!.click();
    await submit();
    expect(fake.invokeCommand).toHaveBeenCalledWith("note.create", { properties: '{"stato":"da fare"}' }, "apply");
  });

  it("il testo grezzo resta, come scelta avanzata", async () => {
    startCommand(newNote(), host);
    const raw = document.querySelector<HTMLDetailsElement>("#command-palette details.palette-props-raw")!;
    expect(raw.open).toBe(false);
    raw.querySelector("textarea")!.value = '{"voto": 3}';
    await submit();
    expect(fake.invokeCommand).toHaveBeenCalledWith("note.create", { properties: '{"voto": 3}' }, "apply");
  });
});
