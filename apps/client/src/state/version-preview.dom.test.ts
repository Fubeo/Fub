// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { HistoryTreePreview } from "../host/contract-history";
import { createVersionPreview } from "./version-preview";

function makePreview(overrides: Partial<HistoryTreePreview> = {}): HistoryTreePreview {
  return {
    ts: Date.UTC(2026, 11, 6, 10, 30),
    kind: "text",
    text: "Primo paragrafo\n\nVecchio paragrafo\n\nParagrafo rimosso",
    current: "Primo paragrafo\n\nParagrafo modificato\n\nParagrafo aggiunto",
    words: 12,
    compare: false,
    added: 4,
    removed: 2,
    close: { action: "history.close", payload: {} },
    toggle: { action: "history.toggle", payload: {} },
    restore: { action: "history.restore", payload: { ts: 1 } },
    copy: { action: "history.copy", payload: { ts: 1 } },
    ...overrides,
  };
}

describe("state/version-preview (Piano 4 T7)", () => {
  it("monta banda con i bottoni giusti, segna dif-add/dif-chg/dif-del>.dif-gone, Esc manda close, dispose no", () => {
    const pane = document.createElement("div");
    const head = document.createElement("div");
    head.className = "pane-head";
    const editor = document.createElement("div");
    editor.className = "editor-body";
    pane.append(head, editor);
    document.body.append(pane);

    const onAction = vi.fn();
    const dismissPeek = vi.fn();
    const preview = createVersionPreview({
      hostFor: () => pane,
      dismissNotePeek: dismissPeek,
      renderHeader: (_doc, _text, _life) => {
        const h = document.createElement("div");
        h.className = "cm-fub-page";
        const title = document.createElement("div");
        title.className = "cm-fub-page-title";
        title.textContent = "note";
        h.append(title);
        return h;
      },
    });

    // Vista normale con tutti i bottoni; la testata del riquadro non diventa inert
    preview.show(makePreview(), "note.md", onAction);
    expect(preview.isOpen()).toBe(true);
    expect(dismissPeek).toHaveBeenCalledTimes(1);
    expect(pane.classList.contains("is-version-preview")).toBe(true);
    expect(head.inert).toBe(false);
    expect(editor.inert).toBe(true);
    expect(pane.querySelector(".version-preview-page.markdown-rendered .cm-fub-page")).not.toBeNull();
    expect(pane.querySelector('[data-action="toggle"]')).not.toBeNull();
    expect(pane.querySelector('[data-action="restore"]')).not.toBeNull();
    expect(pane.querySelector('[data-action="copy"]')).not.toBeNull();
    expect(pane.querySelector('[data-action="close"]')).not.toBeNull();

    // Vista confronto: segna dif-chg, dif-add e dif-del > .dif-gone
    preview.show(
      makePreview({
        compare: true,
        text: "Uguale\n\nRiga prima\n\nRiga sparita",
        current: "Uguale\n\nRiga dopo\n\nRiga nuova",
      }),
      "note.md",
      onAction,
    );
    expect(pane.querySelector(".dif-chg")).not.toBeNull();

    // Test specifico con aggiunta e rimozione distinte
    preview.show(
      makePreview({
        compare: true,
        added: 5,
        removed: 0,
        text: "A\n\nRimossa\n\nB",
        current: "A\n\nB\n\nAggiunta",
      }),
      "note.md",
      onAction,
    );
    expect(pane.querySelector(".dif-del > .dif-gone")).not.toBeNull();
    expect(pane.querySelector(".dif-add")).not.toBeNull();
    // Con removed=0 non mostra «−0»
    expect(pane.querySelector(".preview-banner small")?.textContent).toContain("+5");
    expect(pane.querySelector(".preview-banner small")?.textContent).not.toContain("−0");

    // File testo non nota usa <pre>
    preview.show(makePreview({ text: "chiave = valore" }), "config.toml", onAction);
    expect(pane.querySelector(".version-preview-page > pre")?.textContent).toBe("chiave = valore");

    // Versione binaria senza toggle né copy
    preview.show(
      makePreview({ kind: "binary", toggle: undefined, copy: undefined }),
      "file.pdf",
      onAction,
    );
    expect(pane.querySelector('[data-action="toggle"]')).toBeNull();
    expect(pane.querySelector('[data-action="copy"]')).toBeNull();
    expect(pane.querySelector(".version-preview-cannot-show")).not.toBeNull();

    // Primo Esc già consumato arma, secondo Esc chiude (modello escArmed)
    const preventedEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    preventedEsc.preventDefault();
    document.dispatchEvent(preventedEsc);
    expect(preview.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(preview.isOpen()).toBe(false);
    expect(onAction).toHaveBeenCalledWith({ action: "history.close", payload: {} }, []);
    expect(pane.classList.contains("is-version-preview")).toBe(false);
    expect(editor.inert).toBe(false);

    // dispose() chiude senza mandare close
    onAction.mockClear();
    preview.show(makePreview(), "note.md", onAction);
    preview.dispose();
    expect(preview.isOpen()).toBe(false);
    expect(onAction).not.toHaveBeenCalled();
    expect(pane.classList.contains("is-version-preview")).toBe(false);
    expect(editor.inert).toBe(false);

    pane.remove();
  });

  it("il confronto di un testo che non è una nota segna le righe aggiunte e quelle sparite", () => {
    const pane = document.createElement("div");
    document.body.append(pane);
    const preview = createVersionPreview({ hostFor: () => pane, dismissNotePeek: vi.fn() });
    const show = (text: string, current: string, compare = true) => {
      preview.show(makePreview({ compare, text, current }), "registro.txt", vi.fn());
      const pre = pane.querySelector("pre")!;
      return [...pre.childNodes].map((n) => [
        n instanceof HTMLElement ? n.className : "",
        n.textContent,
      ]);
    };
    expect(show("uno\ndue\ntre", "uno\ntre\nquattro")).toEqual([
      ["", "uno\n"],
      ["dif-del", "due\n"],
      ["", "tre\n"],
      ["dif-add", "quattro"],
    ]);
    expect(pane.querySelector(".dif-del > .dif-gone")?.textContent).toBe("due\n");
    // Solo un'aggiunta: nessuna riga vuota inventata fra le sparite.
    expect(show("uno\ntre", "uno\ndue\ntre")).toEqual([
      ["", "uno\n"],
      ["dif-add", "due\n"],
      ["", "tre"],
    ]);
    expect(show("uguale", "uguale")).toEqual([["", "uguale"]]);
    // Un file lungo con una riga in più si confronta lo stesso.
    const long = Array.from({ length: 5000 }, (_, i) => `riga ${i}`).join("\n");
    expect(show(long, `${long}\nin fondo`).filter(([kind]) => kind !== "")).toEqual([
      ["dif-add", "in fondo"],
    ]);
    expect(show("prima", "adesso", false)).toEqual([["", "prima"]]);
    preview.dispose();
  });

  it("avvisa chi disegna la testata quando il riquadro prende e lascia la versione di prima", () => {
    const pane = document.createElement("div");
    const editor = document.createElement("div");
    editor.className = "editor-body";
    pane.append(editor);
    document.body.append(pane);
    const seen: boolean[] = [];
    const preview = createVersionPreview({
      hostFor: () => pane,
      dismissNotePeek: () => {},
      renderHeader: () => document.createElement("div"),
      onHostChange: (host) => {
        expect(host).toBe(pane);
        seen.push(host.classList.contains("is-version-preview"));
      },
    });

    preview.show(makePreview(), "note.md", () => {});
    expect(seen).toEqual([true]);
    preview.dispose();
    expect(seen).toEqual([true, false]);

    pane.remove();
  });

  it("un confronto che non si è potuto fare non dice «niente di diverso» e lascia tornare al testo", () => {
    const pane = document.createElement("div");
    document.body.append(pane);
    const onAction = vi.fn();
    const preview = createVersionPreview({ hostFor: () => pane });
    const meta = (): string => pane.querySelector(".preview-banner small")?.textContent ?? "";

    for (const kind of ["too_large", "binary"] as const) {
      preview.show(
        makePreview({
          kind,
          compare: true,
          text: undefined,
          current: undefined,
          words: undefined,
          added: undefined,
          removed: undefined,
          note: "bozza",
        }),
        "note.md",
        onAction,
      );
      expect(meta()).toBe("bozza");
      expect(pane.querySelector(".version-preview-cannot-show")).not.toBeNull();
      pane.querySelector<HTMLButtonElement>('[data-action="toggle"]')?.click();
      expect(onAction).toHaveBeenLastCalledWith({ action: "history.toggle", payload: {} }, []);
    }

    // Un confronto fatto davvero, senza differenze, continua a dirlo.
    preview.show(makePreview({ compare: true, added: 0, removed: 0 }), "note.md", onAction);
    expect(meta()).not.toBe("");

    preview.dispose();
    pane.remove();
  });
});
