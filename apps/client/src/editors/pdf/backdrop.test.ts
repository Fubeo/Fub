// @vitest-environment happy-dom
// Prove per `editors/pdf/backdrop.ts` (T17): elementi sconosciuti nell'immagine,
// confine di sicurezza (`<script>` e `<image href="https://…">` fermi in `<img>` da blob),
// esclusione dei segni vivi e avvisi di formato/versione.
import { describe, expect, it } from "vitest";
import { createBackdropImage, readBackdrop } from "./backdrop";

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf" fub:pages="3">
  <defs><linearGradient id="g1"><stop offset="0%" stop-color="#f00"/></linearGradient></defs>
  <g id="p0001" fub:page="1" fub:page-size="595 842">
    <rect id="live1" x="10" y="10" width="40" height="20" fill="#000000"/>
    <rect id="grad1" x="60" y="10" width="40" height="20" fill="url(#g1)"/>
    <script>window.__pwned = true;</script>
    <image href="https://example.invalid/tracker.png" x="0" y="0" width="10" height="10"/>
  </g>
</svg>`;

describe("editors/pdf/backdrop", () => {
  it("esclude i segni vivi e porta nello sfondo solo gli elementi residui, dentro un <img> da blob:", () => {
    const res = readBackdrop(SAMPLE, "Bando.pdf.fubann", "Bando.pdf", new Set(["live1"]));
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;

    const svg = res.backdrop.svg(1);
    expect(svg).not.toBeNull();
    expect(svg).not.toContain('id="live1"');
    expect(svg).toContain('id="grad1"');
    expect(svg).toContain("<defs>");
    expect(res.backdrop.svg(2)).toBeNull();

    // Confine di sicurezza: montato come <img> da blob:, nessuno script esegue.
    const { img, revoke } = createBackdropImage(svg!);
    document.body.append(img);
    expect(img.tagName).toBe("IMG");
    expect(img.src.startsWith("blob:")).toBe(true);
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
    img.remove();
    revoke();
  });

  it("segnala foreign, unreadable, elsewhere e PDF cambiato (pdf.changed / pdf.changed.pages)", () => {
    const foreign = readBackdrop(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`, "A.pdf.fubann", "A.pdf");
    expect(foreign).toEqual({ kind: "foreign", notice: "media.pdf.annotations_foreign" });

    const broken = readBackdrop(`<svg`, "A.pdf.fubann", "A.pdf");
    expect(broken).toEqual({ kind: "unreadable", notice: "media.pdf.annotations_unreadable" });

    const elsewhere = readBackdrop(SAMPLE, "Altro.pdf.fubann", "Altro.pdf");
    expect(elsewhere).toEqual({ kind: "elsewhere", notice: null });

    const changedPages = readBackdrop(SAMPLE, "Bando.pdf.fubann", "Bando.pdf", new Set(), {
      digest: "sha256:" + "a".repeat(64),
      pages: 5,
    });
    expect(changedPages.kind).toBe("ok");
    if (changedPages.kind === "ok") {
      expect(changedPages.notice).toBe("pdf.changed.pages");
    }
  });
});
