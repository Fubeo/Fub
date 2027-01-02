// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { resolvedLanguage } from "../../../i18n/strings";
import docx from "../../../theme/scrittoio/skin/docx.css?raw";
import { renderCommentsPanel } from "../../grid/riquadri/commenti";
import { renderCommentThread, renderDocCommentsPanel } from "./comments";
import { renderDocPropertiesPanel } from "./properties";
import { renderRevisionsPanel, type DocRevisionItem } from "./revisions";

describe("editors/documenti/side (Piano 7 T29)", () => {
  it("rende Revisioni con accetta/rifiuta/tutte, paginazione per 1000 revisioni, anonimo e sola lettura", () => {
    const host = document.createElement("div");
    const onToggleTrack = vi.fn();
    const onSelect = vi.fn();
    const onAccept = vi.fn();
    const onReject = vi.fn();
    const onAcceptAll = vi.fn();
    const onRejectAll = vi.fn();

    const many: DocRevisionItem[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `r${i}`,
      kind: i === 0 ? "rep" : i % 2 === 0 ? "ins" : "del",
      author: i === 0 ? "" : "Elena",
      when: "oggi",
      text: `vecchio ${i}`,
      text2: `nuovo ${i}`,
    }));

    renderRevisionsPanel(host, {
      tracking: true,
      items: many,
      pageSize: 50,
      onToggleTrack,
      onSelect,
      onAccept,
      onReject,
      onAcceptAll,
      onRejectAll,
    });

    // Renderizza a fette (50 su 1000) con pulsante "Mostra altre"
    expect(host.querySelectorAll(".dx-card")).toHaveLength(50);
    expect(host.querySelector(".dx-card b")?.textContent).toBe("Anonimo");
    expect(host.querySelector("[data-dx-more]")).not.toBeNull();

    host.querySelector<HTMLButtonElement>('[data-dx-acc="r0"]')!.click();
    expect(onAccept).toHaveBeenCalledWith("r0");
    expect(onSelect).not.toHaveBeenCalled();

    host.querySelector<HTMLButtonElement>('[data-dx-rej="r0"]')!.click();
    expect(onReject).toHaveBeenCalledWith("r0");

    host.querySelector<HTMLButtonElement>('[data-dx-all="1"]')!.click();
    expect(onAcceptAll).toHaveBeenCalledTimes(1);

    // Sola lettura: nessun pulsante accetta/rifiuta
    renderRevisionsPanel(host, {
      tracking: false,
      items: many.slice(0, 2),
      readOnly: true,
      onToggleTrack,
      onSelect,
      onAccept,
      onReject,
      onAcceptAll,
      onRejectAll,
    });
    expect(host.querySelector("[data-dx-acc]")).toBeNull();
    expect(host.querySelector("[data-dx-all]")).toBeNull();
  });

  it("rende Commenti, filo di discussione e Proprietà", () => {
    const host = document.createElement("div");
    const onSelect = vi.fn();
    const onToggleDone = vi.fn();
    const onDelete = vi.fn();
    const onReply = vi.fn();

    const item = {
      id: "c1",
      quote: "frase citata",
      author: "Marco",
      when: "ieri",
      text: "Controllare data",
      replies: [{ author: "Anna", when: "oggi", text: "Fatto" }],
      done: true,
    };

    renderDocCommentsPanel(host, {
      items: [item],
      activeId: "c1",
      onSelect,
      onToggleDone,
      onDelete,
    });

    const card = host.querySelector<HTMLDivElement>('[data-dx-cm="c1"]')!;
    expect(card.getAttribute("aria-current")).toBe("true");
    expect(card.hasAttribute("data-done")).toBe(true);
    expect(card.querySelector(".dx-res")?.textContent).toBe("Risolto");
    card.querySelector<HTMLButtonElement>('[data-dx-done="c1"]')!.click();
    expect(onToggleDone).toHaveBeenCalledWith("c1");

    const thread = renderCommentThread(document, {
      comment: item,
      onReply,
      onToggleDone,
      onDelete,
    });
    const ta = thread.querySelector<HTMLTextAreaElement>("textarea")!;
    ta.value = "Grazie";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onReply).toHaveBeenCalledWith("c1", "Grazie", null);

    renderDocPropertiesPanel(host, {
      title: "Relazione",
      author: "",
      lastModifiedBy: "Bruno",
      created: "",
      modified: "3 dic 2026, 10:00",
      pages: 3,
      words: 1512,
      paragraphs: 40,
      revisions: 2,
      comments: 1,
    });
    const rows = [...host.querySelectorAll(".tree-row")].map((row) => row.querySelector(".row-count")!.textContent);
    // Senza autore il file è anonimo; una data che manca è un trattino.
    expect(rows).toContain("Anonimo");
    expect(rows.filter((value) => value === "—")).toHaveLength(1);
    expect(rows).toContain(new Intl.NumberFormat(resolvedLanguage()).format(1512));
    expect(host.querySelectorAll(".tree-row")).toHaveLength(10);
  });

  it("un commento e le sue risposte tengono gli a capo nel pannello, nei documenti e nel foglio", () => {
    const text = "Prima riga\nSeconda riga";
    const style = document.createElement("style");
    style.textContent = docx;
    const reply = { id: "r1", author: "Anna", when: "oggi", text };
    const words = document.createElement("div");
    renderDocCommentsPanel(words, { items: [{ id: "c1", quote: "", author: "Marco", when: "ieri", text, replies: [reply], done: false }], activeId: null, onSelect: vi.fn(), onToggleDone: vi.fn(), onDelete: vi.fn() });
    const cells = document.createElement("div");
    renderCommentsPanel(cells, { items: [{ cell: "B2", author: "Marco", when: "ieri", text, replies: [reply] }], activeCell: "A1", onSelect: vi.fn() } as unknown as Parameters<typeof renderCommentsPanel>[1]);
    for (const host of [words, cells]) host.className = "dx-side";
    document.head.append(style);
    document.body.append(words, cells);
    const shown = [...document.querySelectorAll<HTMLElement>(".dx-side p")];
    expect(shown.map((p) => [p.textContent, getComputedStyle(p).whiteSpace])).toEqual(Array(4).fill([text, "pre-wrap"]));
    style.remove();
    words.remove();
    cells.remove();
  });

  it("senza il testo commentato il filo non mostra la citazione vuota, e chiede il nome a chi non ne ha uno", () => {
    const item = { id: "c2", quote: "", author: "Marco", when: "ieri", text: "Rivedere", replies: [], done: false };
    const host = document.createElement("div");
    renderDocCommentsPanel(host, { items: [item], activeId: null, onSelect: vi.fn(), onToggleDone: vi.fn(), onDelete: vi.fn() });
    expect(host.querySelector("q")).toBeNull();

    const onReply = vi.fn();
    const thread = renderCommentThread(document, { comment: item, askName: true, onReply, onToggleDone: vi.fn(), onDelete: vi.fn() });
    expect(thread.querySelector("q")).toBeNull();
    const name = thread.querySelector<HTMLInputElement>('input[data-x="name"]')!;
    expect(name.closest("label")?.textContent).toBeTruthy();
    name.value = "Anna Bianchi";
    const ta = thread.querySelector<HTMLTextAreaElement>("textarea")!;
    ta.value = "Va bene";
    thread.querySelector<HTMLButtonElement>('[data-x="re"]')!.click();
    expect(onReply).toHaveBeenCalledWith("c2", "Va bene", "Anna Bianchi");
    expect(ta.value).toBe("");
  });
  it("Invio su un pulsante dentro una scheda è il clic del pulsante, non la scelta della scheda", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const onSelect = vi.fn();
    renderRevisionsPanel(host, {
      tracking: true,
      items: [{ id: "r1", kind: "ins", author: "Elena", when: "oggi", text: "nuovo" }],
      pageSize: 50,
      onToggleTrack: vi.fn(),
      onSelect,
      onAccept: vi.fn(),
      onReject: vi.fn(),
      onAcceptAll: vi.fn(),
      onRejectAll: vi.fn(),
    });
    renderDocCommentsPanel(host.appendChild(document.createElement("div")), {
      items: [{ id: "c1", quote: "", author: "Marco", when: "ieri", text: "Nota", replies: [], done: false }],
      activeId: null,
      onSelect,
      onToggleDone: vi.fn(),
      onDelete: vi.fn(),
    });
    for (const sel of ['[data-dx-acc="r1"]', '[data-dx-rej="r1"]', '[data-dx-done="c1"]', '[data-dx-drop="c1"]']) {
      const button = host.querySelector<HTMLButtonElement>(sel)!;
      for (const key of ["Enter", " "]) {
        const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
        button.dispatchEvent(ev);
        // Il browser fa il clic del pulsante solo se nessuno ha fermato il tasto.
        expect(ev.defaultPrevented, `${sel} ${key}`).toBe(false);
      }
    }
    expect(onSelect).not.toHaveBeenCalled();
    const card = host.querySelector<HTMLDivElement>('[data-dx-rev="r1"]')!;
    const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    card.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(onSelect).toHaveBeenCalledWith("r1");
    host.remove();
  });
});
