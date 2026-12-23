// Il velo dietro un cassetto aperto arriva in fondo alla finestra: si fermava
// all'altezza della vecchia banda di stato e lasciava una fascia scoperta.
import { describe, expect, it } from "vitest";
import structure from "./structure.css?raw";

describe("il velo del cassetto", () => {
  it("copre fino al fondo, e lascia vivi la barra del titolo e il binario", () => {
    const rule = /\n\.drawer-scrim \{([^}]*)\}/.exec(structure)?.[1] ?? "";
    expect(rule).toContain("inset: var(--titlebar-h) 0 0 var(--rail-w);");
  });
});
