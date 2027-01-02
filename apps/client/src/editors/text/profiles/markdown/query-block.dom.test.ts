// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { markdown } from "@codemirror/lang-markdown";

import { embeddedViewsDiscovered, setEmbeddedViewHost, type EmbeddedViewHost } from "../../../../ui/embedded-views";
import { openLifetime } from "../../../../ui/lifetime";
import { createTextEngine } from "../../engine";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { Race } from "../../../../ui/race";
import { matchingDocuments, vaultStatus } from "../../../../host/query";
import { forwardNotice } from "../../../../state/kernel";
import { embedTasksBlocks, fillQueryBlock, markTaskDues, TASKS_QUERY_VIEW } from "./query-block";
import { parsedView } from "./test-support";

// La ricerca del kernel, finta: ogni test decide quando e come risponde. La
// sintassi (`searchExpression`) resta quella vera.
vi.mock("../../../../host/query", async (importActual) => ({
  ...(await importActual<typeof import("../../../../host/query")>()),
  matchingDocuments: vi.fn(),
  vaultStatus: vi.fn(async () => ({ indexing: "ready" })),
}));

/// Chi monta le view, finto: ricorda cosa gli si chiede.
let known: Set<string>;
let host: {
  known: EmbeddedViewHost["known"];
  mount: Mock<EmbeddedViewHost["mount"]>;
  unmount: Mock<EmbeddedViewHost["unmount"]>;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
  known = new Set([TASKS_QUERY_VIEW]);
  host = {
    known: (view) => known.has(view),
    mount: vi.fn<EmbeddedViewHost["mount"]>(() => Promise.resolve()),
    unmount: vi.fn<EmbeddedViewHost["unmount"]>(),
  };
  setEmbeddedViewHost(host);
});

afterEach(() => {
  setEmbeddedViewHost(null);
  vi.useRealTimers();
  document.body.replaceChildren();
});

/// Un recinto come lo rende la Lettura: dichiarato o no.
function rendered(body: string, declared: boolean): HTMLElement {
  const container = document.createElement("div");
  const pre = document.createElement("pre");
  if (declared) pre.setAttribute("data-declared-fence", "");
  pre.dataset.mdFrom = "10";
  pre.dataset.mdTo = "40";
  const code = document.createElement("code");
  code.className = "language-tasks";
  code.textContent = body;
  pre.append(code);
  container.append(pre);
  document.body.append(container);
  return container;
}

describe("il recinto ```tasks```", () => {
  it("dichiarato, presta il posto alla vista del componente con le righe del recinto", () => {
    const container = rendered("not done\ndue before tomorrow\n", true);
    const life = openLifetime();
    embedTasksBlocks(container, life);

    const block = container.querySelector<HTMLElement>(".block-tasks");
    expect(block).not.toBeNull();
    expect(container.querySelector("pre")).toBeNull();
    expect(block!.dataset.mdFrom).toBe("10");
    expect(block!.dataset.mdTo).toBe("40");
    expect(host.mount).toHaveBeenCalledTimes(1);
    const [view, instance, target, params] = host.mount.mock.calls[0]!;
    expect(view).toBe(TASKS_QUERY_VIEW);
    expect(target).toBe(block);
    expect(params).toEqual({ query: "not done\ndue before tomorrow\n" });

    // Chiusa la resa, la vista se ne va con lei.
    life.close();
    expect(host.unmount).toHaveBeenCalledWith(TASKS_QUERY_VIEW, instance);
  });

  it("due recinti sono due esemplari", () => {
    const container = rendered("not done", true);
    container.append(rendered("done", true).firstElementChild!);
    embedTasksBlocks(container, openLifetime());
    const instances = host.mount.mock.calls.map((call) => call[1]);
    expect(instances).toHaveLength(2);
    expect(new Set(instances).size).toBe(2);
  });

  it("non dichiarato (componente spento) resta codice", () => {
    const container = rendered("not done", false);
    embedTasksBlocks(container, openLifetime());
    expect(container.querySelector("pre > code.language-tasks")).not.toBeNull();
    expect(container.querySelector(".block-tasks")).toBeNull();
    expect(host.mount).not.toHaveBeenCalled();
  });

  it("prima che le view siano note aspetta, e si monta alla scoperta", () => {
    known.clear();
    const container = rendered("not done", true);
    const life = openLifetime();
    embedTasksBlocks(container, life);
    expect(host.mount).not.toHaveBeenCalled();
    expect(container.querySelector(".block-tasks")?.textContent).toBe("Leggo i compiti…");

    known.add(TASKS_QUERY_VIEW);
    embeddedViewsDiscovered();
    expect(host.mount).toHaveBeenCalledTimes(1);
    embeddedViewsDiscovered();
    expect(host.mount).toHaveBeenCalledTimes(1);
  });

  it("spento il componente torna codice, riacceso torna vista", () => {
    const container = rendered("not done", true);
    const life = openLifetime();
    embedTasksBlocks(container, life);
    embeddedViewsDiscovered();
    expect(host.mount).toHaveBeenCalledTimes(1);
    const [, instance, block] = host.mount.mock.calls[0]!;

    // Il componente si spegne: la scoperta non trova più la view.
    known.clear();
    embeddedViewsDiscovered();
    expect(host.unmount).toHaveBeenCalledWith(TASKS_QUERY_VIEW, instance);
    expect(container.querySelector(".block-tasks")).toBeNull();
    expect(container.querySelector("pre > code.language-tasks")?.textContent).toBe("not done");

    // Un recinto reso mentre è spento resta codice, senza aspettare.
    const later = rendered("done", true);
    embedTasksBlocks(later, life);
    expect(later.querySelector("pre > code.language-tasks")).not.toBeNull();
    expect(later.querySelector(".block-tasks")).toBeNull();

    // Si riaccende: tutti e due tornano vista, il primo nello stesso posto.
    known.add(TASKS_QUERY_VIEW);
    embeddedViewsDiscovered();
    expect(host.mount).toHaveBeenCalledTimes(3);
    expect(container.querySelector(".block-tasks")).toBe(block);
    expect(container.querySelector("pre")).toBeNull();
    expect(later.querySelector(".block-tasks")).not.toBeNull();
    life.close();
    expect(host.unmount).toHaveBeenCalledTimes(3);
  });

  it("chiuso prima della scoperta non si monta più", () => {
    known.clear();
    const container = rendered("not done", true);
    const life = openLifetime();
    embedTasksBlocks(container, life);
    life.close();
    known.add(TASKS_QUERY_VIEW);
    embeddedViewsDiscovered();
    expect(host.mount).not.toHaveBeenCalled();
  });
});

describe("la pastiglia della scadenza", () => {
  it("in Lettura è arancio vicina, grigia lontana o fatta, segnata se la data non si legge", () => {
    const container = document.createElement("div");
    container.innerHTML = [
      "<ul>",
      '<li class="task" data-task=""><input type="checkbox" disabled>Vicina 📅 2026-11-16</li>',
      '<li class="task" data-task="x"><input type="checkbox" checked disabled>Fatta 📅 2026-11-16</li>',
      '<li class="task" data-task=""><input type="checkbox" disabled>Lontana 📅 2027-01-01</li>',
      '<li class="task" data-task=""><input type="checkbox" disabled>Refuso 📅 2026-02-30</li>',
      // Il testo dentro il codice conta: l'ultima 📅 è lì.
      '<li class="task" data-task=""><input type="checkbox" disabled>Nel codice 📅 2027-01-01 <code>📅 2026-11-15</code></li>',
      // Una sottovoce non è il compito.
      '<li class="task" data-task=""><input type="checkbox" disabled>Padre<ul><li>Figlio 📅 2026-11-16</li></ul></li>',
      '<li>Non un compito 📅 2026-11-16</li>',
      "</ul>",
    ].join("");
    markTaskDues(container, "2026-11-14");
    const pills = [...container.querySelectorAll<HTMLElement>(".task-due")];
    expect(pills.map((pill) => [pill.textContent, pill.className])).toEqual([
      ["📅 2026-11-16", "task-due task-due-near"],
      ["📅 2026-11-16", "task-due"],
      ["📅 2027-01-01", "task-due"],
      ["📅 2026-02-30", "task-due task-due-bad"],
      ["📅 2026-11-15", "task-due task-due-near"],
    ]);
    expect(pills[3]!.title).toContain("Data non leggibile");
    // Un codice che è tutto la scadenza sta dentro la pastiglia, non intorno.
    expect(pills[4]!.parentElement?.tagName).toBe("LI");
    expect(pills[4]!.querySelector("code")?.textContent).toBe("📅 2026-11-15");
    // Il testo resta quello del file, e una seconda passata non ne aggiunge.
    expect(container.querySelector("li")?.textContent).toBe("Vicina 📅 2026-11-16");
    markTaskDues(container, "2026-11-14");
    expect(container.querySelectorAll(".task-due")).toHaveLength(5);
  });

  // La regola è `due_urgency`, come nella vista e nel recinto: scaduta prima
  // di oggi, vicina da oggi a sei giorni dopo, lontana poi.
  const urgency = [
    ["- [ ] Ieri 📅 2026-11-13", "📅 2026-11-13", "overdue"],
    ["- [ ] Oggi 📅 2026-11-14", "📅 2026-11-14", "near"],
    ["- [ ] Fra quattro giorni 📅 2026-11-18", "📅 2026-11-18", "near"],
    ["- [ ] Fra dieci giorni 📅 2026-11-24", "📅 2026-11-24", ""],
  ] as const;

  it("in Lettura è rossa scaduta e arancio vicina", () => {
    const container = document.createElement("div");
    container.innerHTML = `<ul>${urgency.map(([line]) => `<li class="task" data-task=""><input type="checkbox" disabled>${line.slice(6)}</li>`).join("")}</ul>`;
    markTaskDues(container, "2026-11-14");
    expect([...container.querySelectorAll(".task-due")].map((pill) => [pill.textContent, pill.className])).toEqual(
      urgency.map(([, text, look]) => [text, look ? `task-due task-due-${look}` : "task-due"]),
    );
  });

  it("nella Live è rossa scaduta e arancio vicina", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    });
    try {
      engine.setDoc(urgency.map(([line]) => line).join("\n"));
      const pills = [...parent.querySelectorAll<HTMLElement>(".cm-fub-due")];
      expect(pills.map((pill) => [pill.textContent, pill.className.replace(/\s+/g, " ").trim()])).toEqual(
        urgency.map(([, text, look]) => [text, look ? `cm-fub-due cm-fub-due-${look}` : "cm-fub-due"]),
      );
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("in Lettura avvolge anche una data scritta fra due nodi", () => {
    const container = document.createElement("div");
    container.innerHTML = '<ul><li class="task" data-task=""><input type="checkbox" disabled>Pagare 📅 <code>2026-11-16</code> poi</li></ul>';
    markTaskDues(container, "2026-11-14");
    const pill = container.querySelector<HTMLElement>(".task-due");
    expect(pill?.textContent).toBe("📅 2026-11-16");
    expect(container.querySelector("li")?.textContent).toBe("Pagare 📅 2026-11-16 poi");
    // Il codice entra intero nella pastiglia: non se ne fa una copia.
    // (Anche quando è tutto la scadenza: vedi «Nel codice» sopra.)
    expect(container.querySelectorAll("code")).toHaveLength(1);
    expect(pill?.querySelector("code")?.textContent).toBe("2026-11-16");
  });

  it("in Lettura prende intero il link che porta la data, senza spezzarlo", () => {
    const container = document.createElement("div");
    container.innerHTML = '<ul><li class="task" data-task=""><input type="checkbox" disabled>Chiama <a class="wikilink" href="#" data-wikilink-page="Mario">Mario</a> 📅 <a class="wikilink" href="#" data-wikilink-page="2026-11-16">2026-11-16</a></li></ul>';
    markTaskDues(container, "2026-11-14");
    const pill = container.querySelector<HTMLElement>(".task-due");
    expect(pill?.className).toBe("task-due task-due-near");
    expect(pill?.textContent).toBe("📅 2026-11-16");
    const links = [...container.querySelectorAll("a")];
    expect(links.map((link) => [link.textContent, link.dataset.wikilinkPage])).toEqual([
      ["Mario", "Mario"],
      ["2026-11-16", "2026-11-16"],
    ]);
    expect(links[1]!.parentElement).toBe(pill);
  });

  it("in Lettura legge solo il primo paragrafo, anche di una voce stretta", () => {
    const container = document.createElement("div");
    container.innerHTML = [
      "<ul>",
      '<li class="task" data-task=""><input type="checkbox" disabled>Codice sotto<pre><code>📅 2026-11-16</code></pre></li>',
      '<li class="task" data-task=""><input type="checkbox" disabled>Citazione sotto<blockquote><p>📅 2026-11-16</p></blockquote></li>',
      '<li class="task" data-task=""><p><input type="checkbox" disabled>Larga</p><p>📅 2026-11-16</p></li>',
      '<li class="task" data-task=""><p><input type="checkbox" disabled>Larga 📅 2026-11-17</p><p>altro</p></li>',
      "</ul>",
    ].join("");
    markTaskDues(container, "2026-11-14");
    expect([...container.querySelectorAll(".task-due")].map((pill) => pill.textContent)).toEqual(["📅 2026-11-17"]);
  });

  it("nella Live è un segno sul testo, anche sulla riga del cursore", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    });
    try {
      engine.setDoc([
        "- [ ] Vicina 📅 2026-11-16",
        "- [x] Fatta 📅 2026-11-16",
        "- [ ] Lontana 📅 2027-01-01",
        "- [ ] Refuso 📅 2026-02-30",
        "- [ ] Nel codice `📅 2026-11-15`",
        "- [ ] Un [link](https://esempio.it/📅/2026-11-15) non è una data",
        "- Non un compito 📅 2026-11-16",
      ].join("\n"));
      parsedView(parent);
      const pills = [...parent.querySelectorAll<HTMLElement>(".cm-fub-due")];
      expect(pills.map((pill) => [pill.textContent, pill.className.replace(/\s+/g, " ").trim()])).toEqual([
        ["📅 2026-11-16", "cm-fub-due cm-fub-due-near"],
        ["📅 2026-11-16", "cm-fub-due"],
        ["📅 2027-01-01", "cm-fub-due"],
        ["📅 2026-02-30", "cm-fub-due cm-fub-due-bad"],
        ["📅 2026-11-15", "cm-fub-due cm-fub-due-near"],
      ]);
      expect(pills[3]!.title).toContain("Data non leggibile");
      // Il testo del documento non cambia.
      expect(engine.getDoc()).toContain("- [ ] Vicina 📅 2026-11-16");
    } finally {
      engine.destroy();
      parent.remove();
    }
  });

  it("nella Live legge le righe che continuano il compito, i wikilink, e non spezza la pastiglia", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const engine = createTextEngine(parent, {
      onChange() {},
      onSelectionChange() {},
      extensions: () => [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    });
    try {
      engine.setDoc([
        "Sopra",
        "",
        "- [ ] Chiama [[Mario]] 📅 [[2026-11-16]]",
        "- [ ] Pagare 📅 `2026-11-17 mattina` poi",
        "- [ ] Su due righe",
        "  📅 2026-11-18",
        "- [ ] Tutta nel codice `📅 2026-11-19`",
        "- [ ] Padre",
        "  ```",
        "  📅 2026-11-19",
        "  ```",
        "",
      ].join("\n"));
      parsedView(parent);
      const pills = [...parent.querySelectorAll<HTMLElement>(".cm-fub-due")];
      expect(pills.map((pill) => [pill.textContent, pill.className.replace(/\s+/g, " ").trim()])).toEqual([
        ["📅 2026-11-16", "cm-fub-due cm-fub-due-near"],
        ["📅 2026-11-17 mattina", "cm-fub-due cm-fub-due-near"],
        ["📅 2026-11-18", "cm-fub-due cm-fub-due-near"],
        ["📅 2026-11-19", "cm-fub-due cm-fub-due-near"],
      ]);
      // La pastiglia contiene il codice intero, non ne è tagliata.
      expect(pills[1]!.querySelector(".cm-fub-code")?.textContent).toBe("2026-11-17 mattina");
      // Un codice che è tutto la scadenza sta dentro la pastiglia, non intorno.
      expect(pills[3]!.closest(".cm-fub-code")).toBeNull();
      expect(pills[3]!.querySelector(".cm-fub-code")?.textContent).toBe("📅 2026-11-19");
    } finally {
      engine.destroy();
      parent.remove();
    }
  });
});

describe("il recinto ```query```", () => {
  type Found = Awaited<ReturnType<typeof matchingDocuments>>;
  const found = (docs: string[]): Found => ({ items: docs.map((doc) => ({ doc })), total: docs.length }) as unknown as Found;
  const indexAdvances = (): void => forwardNotice({ event: { type: "index_updated" } } as never);

  for (const ending of ["rigetta", "risolve"] as const) {
    it(`un giro scaduto la cui ricerca ${ending} non scrive nel blocco`, async () => {
      let answer!: (value: Found) => void;
      let refuse!: (error: unknown) => void;
      const slow = new Promise<Found>((yes, no) => { answer = yes; refuse = no; });
      const search = vi.mocked(matchingDocuments);
      search.mockReset();
      search.mockReturnValueOnce(slow);
      search.mockResolvedValueOnce(found(["Nuova.md"]));
      // Una sola Vita per i due giri: è il caso in cui `life.closed` non
      // salva il giro vecchio.
      const life = openLifetime();
      const race = new Race();
      const block = document.createElement("div");
      document.body.append(block);

      const first = race.last((expected) => fillQueryBlock(block, "vecchia", expected, life));
      await race.last((expected) => fillQueryBlock(block, "nuova", expected, life));
      expect(block.textContent).toContain("Nuova");

      if (ending === "rigetta") refuse(new Error("indice chiuso"));
      else answer(found(["Vecchia.md"]));
      await first;
      expect(block.textContent).not.toMatch(/non riuscita|indice chiuso|Vecchia/);
      expect(block.textContent).toContain("Nuova");
      life.close();
    });
  }

  it("mentre il vault indicizza non dice «nessuna nota», e si rifà quando l'indice è pronto", async () => {
    const search = vi.mocked(matchingDocuments);
    const status = vi.mocked(vaultStatus);
    search.mockReset();
    search.mockResolvedValue(found([]));
    status.mockResolvedValue({ indexing: "running" } as never);
    const block = document.createElement("div");
    const life = openLifetime();
    await new Race().last((expected) => fillQueryBlock(block, "nota", expected, life));
    expect(block.textContent).toBe("Indicizzazione in corso…");

    // A metà: ciò che c'è si vede, e si dice che non è tutto.
    search.mockResolvedValue(found(["Prima.md"]));
    indexAdvances();
    await vi.waitFor(() => expect(block.textContent).toContain("Prima"));
    expect(block.textContent).toContain("Indicizzazione in corso…");

    status.mockResolvedValue({ indexing: "ready" } as never);
    search.mockResolvedValue(found(["Prima.md", "Seconda.md"]));
    indexAdvances();
    await vi.waitFor(() => expect(block.textContent).toContain("Seconda"));
    expect(block.textContent).not.toContain("Indicizzazione");

    // Con l'indice pronto il blocco non segue più ogni salvataggio.
    const asked = search.mock.calls.length;
    indexAdvances();
    await Promise.resolve();
    expect(search).toHaveBeenCalledTimes(asked);
    life.close();
  });

  it("l'indice finito mentre la risposta è in volo non si perde, e una resa chiusa non chiede più", async () => {
    const search = vi.mocked(matchingDocuments);
    const status = vi.mocked(vaultStatus);
    let answer!: (value: Found) => void;
    search.mockReset();
    search.mockReturnValueOnce(new Promise<Found>((resolve) => { answer = resolve; }));
    search.mockResolvedValue(found(["Nuova.md"]));
    status.mockResolvedValueOnce({ indexing: "running" } as never);
    status.mockResolvedValue({ indexing: "running" } as never);
    const block = document.createElement("div");
    const life = openLifetime();
    const first = new Race().last((expected) => fillQueryBlock(block, "nota", expected, life));
    indexAdvances();
    answer(found([]));
    await first;
    await vi.waitFor(() => expect(block.textContent).toContain("Nuova"));

    life.close();
    const asked = search.mock.calls.length;
    indexAdvances();
    await Promise.resolve();
    expect(search).toHaveBeenCalledTimes(asked);
    status.mockResolvedValue({ indexing: "ready" } as never);
  });

  it("le note trovate si scrivono dalla cartella della nota che ha il blocco", async () => {
    const search = vi.mocked(matchingDocuments);
    search.mockReset();
    search.mockResolvedValueOnce(found(["Diario/Ieri.md", "Spese/Sconto 50%.md"]));
    const block = document.createElement("div");
    await new Race().last((expected) => fillQueryBlock(block, "nota", expected, openLifetime(), "Diario/Oggi.md"));
    const links = [...block.querySelectorAll<HTMLElement>("a.internal-path")];
    expect(links.map((link) => link.dataset.path)).toEqual(["Ieri.md", "../Spese/Sconto%2050%25.md"]);
    expect(links.map((link) => link.textContent)).toEqual(["Diario/Ieri", "Spese/Sconto 50%"]);
  });

  it("un errore vero del giro corrente si dice nel blocco", async () => {
    const search = vi.mocked(matchingDocuments);
    search.mockReset();
    search.mockRejectedValueOnce(new Error("indice chiuso"));
    const block = document.createElement("div");
    await new Race().last((expected) => fillQueryBlock(block, "nota", expected, openLifetime()));
    expect(block.textContent).toBe("Ricerca non riuscita: indice chiuso");
    expect(block.hasAttribute("aria-busy")).toBe(false);
  });

  it("un errore di sintassi si dice nel blocco senza interrogare il kernel", async () => {
    const search = vi.mocked(matchingDocuments);
    search.mockReset();
    const block = document.createElement("div");
    await new Race().last((expected) => fillQueryBlock(block, "\"aperta", expected, openLifetime()));
    expect(block.textContent).toMatch(/^Ricerca non riuscita: /);
    expect(search).not.toHaveBeenCalled();
  });
});
