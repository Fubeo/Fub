import { describe, expect, it } from "vitest";
import { LINK_MAX, linkAddress, linkTarget } from "./links";

const note = (page: string, heading: string | null = null, block: string | null = null, path = page) => ({ kind: "note", link: { page, heading, block, path } });

describe("gli indirizzi dei link", () => {
  it("le pagine web e la posta vanno fuori, anche senza schema se cominciano per www", () => {
    expect(linkTarget(" https://fub.app/a?b=1 ")).toEqual({ kind: "web", url: "https://fub.app/a?b=1" });
    expect(linkTarget("www.fub.app")).toEqual({ kind: "web", url: "https://www.fub.app/" });
    expect(linkTarget("mailto:ada@example.org")).toEqual({ kind: "web", url: "mailto:ada@example.org" });
  });

  it("tutto il resto è una nota, col titolo, il blocco o l'alias", () => {
    expect(linkTarget("Mostra di primavera")).toEqual(note("Mostra di primavera"));
    expect(linkTarget("[[Mostra#Date|le date]]")).toEqual(note("Mostra", "Date", null, "Mostra#Date"));
    expect(linkTarget("[[Mostra#^b1]]")).toEqual(note("Mostra", null, "b1", "Mostra#^b1"));
    expect(linkTarget("../Note/Le%20barche.md")).toEqual(note("../Note/Le barche.md"));
    expect(linkTarget("100% lana")).toEqual(note("100% lana"));
  });

  it("gli altri schemi non si seguono e non si scrivono", () => {
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "\\\\server\\a", "//server/a", "https://", "a\u0000b", " "]) {
      expect(linkTarget(bad), bad).toBeNull();
      expect(linkAddress(bad), bad).toBeNull();
    }
    expect(linkTarget("#segnalibro")).toEqual({ kind: "anchor" });
  });

  it("nel documento si scrive ciò che si è battuto; www prende https", () => {
    expect(linkAddress(" [[Mostra|qui]] ")).toBe("[[Mostra|qui]]");
    expect(linkAddress("www.fub.app/x")).toBe("https://www.fub.app/x");
    expect(linkAddress("#segnalibro")).toBe("#segnalibro");
    expect(linkAddress("è".repeat(LINK_MAX / 2))).not.toBeNull();
    expect(linkAddress("è".repeat(LINK_MAX / 2 + 1))).toBeNull();
  });
});
