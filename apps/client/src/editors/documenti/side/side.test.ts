// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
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
    expect(onReply).toHaveBeenCalledWith("c1", "Grazie");

    renderDocPropertiesPanel(host, {
      title: "Relazione",
      author: "",
      pages: 3,
      words: 512,
      chars: 2890,
      paper: "A4 verticale",
      margins: "Normali",
      revisions: 2,
      comments: 1,
      inkStrokes: 4,
      folder: "Documenti",
    });
    expect(host.querySelectorAll(".tree-row")).toHaveLength(11);
  });
});
