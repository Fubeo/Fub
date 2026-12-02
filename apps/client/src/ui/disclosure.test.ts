// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRef, UiNode } from "../host/contract";
import { mountTree, unmountTree } from "./node";
import { DISCLOSURE_NS } from "./disclosure";

// UX-032: le righe della Cronologia si aprivano solo al clic, e niente lo
// diceva. Sono nodi `fub.disclosure`: il fallback è la riga, il payload dice
// se è aperta.
describe("la voce che si apre (fub.disclosure)", () => {
  let host: HTMLElement;
  const open: ActionRef = { action: "preview", payload: { doc: "Uno.md", ts: "7" } };
  const close: ActionRef = { action: "close_preview", payload: null };
  const row = (key: string, expanded: boolean): UiNode =>
    ({
      key,
      node: "custom",
      ns: DISCLOSURE_NS,
      payload: { expanded },
      fallback: [
        {
          node: "list_item",
          title: `18/11/2026 14:2${key}`,
          subtitle: "Versione attuale",
          action: expanded ? close : open,
          selected: expanded,
        },
      ],
    }) as UiNode;
  const history = (openKey: string | null): UiNode =>
    ({ node: "list", items: [row("1", openKey === "1"), row("2", openKey === "2")] }) as UiNode;
  const items = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".ui-disclosure > .ui-list-item")];

  beforeEach(() => {
    host = document.createElement("div");
    host.className = "declared-view";
    document.body.appendChild(host);
  });
  afterEach(() => {
    unmountTree(host);
    host.remove();
  });

  it("dice a chi guarda e a chi ascolta che la riga si apre, e se è aperta", () => {
    mountTree(host, history(null), async () => {});
    const [first, second] = items();
    expect(items()).toHaveLength(2);
    for (const item of [first, second]) {
      expect(item.getAttribute("aria-expanded")).toBe("false");
      // Una voce d'elenco che si attiva è un bottone, dentro la voce che la
      // racchiude: il lettore di schermo annuncia «pulsante, compresso».
      expect(item.getAttribute("role")).toBe("button");
      expect(item.tabIndex).toBe(0);
      expect(item.parentElement!.getAttribute("role")).toBe("listitem");
    }
  });

  it("si apre da tastiera come col clic", () => {
    const onAction = vi.fn(async () => {});
    mountTree(host, history(null), onAction);
    const [first] = items();
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onAction).toHaveBeenCalledWith(open, expect.anything());
  });

  it("al ridisegno gira lo stato, e il fuoco resta sulla voce aperta", () => {
    mountTree(host, history(null), async () => {});
    const [, before] = items();
    const wrapper = before.parentElement;
    before.focus();
    mountTree(host, history("2"), async () => {});
    const [first, second] = items();
    // La voce che la racchiude è la stessa (la chiave), e il fuoco passa alla
    // voce ridisegnata: un secondo Invio la richiude.
    expect(second.parentElement).toBe(wrapper);
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute("aria-expanded")).toBe("true");
    expect(first.getAttribute("aria-expanded")).toBe("false");
    mountTree(host, history(null), async () => {});
    expect(items()[1].getAttribute("aria-expanded")).toBe("false");
  });

  it("con un payload che non regge la forma la voce resta chiusa", () => {
    mountTree(
      host,
      { node: "list", items: [{ ...row("1", true), payload: { expanded: "sì" } } as UiNode] } as UiNode,
      async () => {},
    );
    expect(items()[0].getAttribute("aria-expanded")).toBe("false");
  });
});
