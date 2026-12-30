// @vitest-environment happy-dom
// Il contagocce del Semplice con una scelta (Piano 8 T4, `svzDrop`, `svg-v27.js` 730):
// un clic fuori dalla scelta le dà riempimento e contorno dell'oggetto toccato, anche
// quando sono «nessuno», in un passo solo che Ctrl Z toglie.

import { describe, expect, it } from "vitest";
import { doc } from "../scene/test-support";
import { banco, drag, mount } from "./editor-test-support";
import { LAYER } from "./test-support";

const SORGENTE = doc(
  `<title>Prova</title>${LAYER}` +
    `<rect id="oaaaaaaaa" x="0" y="0" width="40" height="40" fill="#0072b2" stroke="#000000" stroke-width="2"/>` +
    `<rect id="obbbbbbbb" x="100" y="0" width="40" height="40" fill="none" stroke="#d55e00" stroke-width="6"/></g>`,
);

describe("contagocce del Semplice con una scelta", () => {
  it("dà alla scelta riempimento e contorno, «nessuno» compreso, in un passo", () => {
    mount(SORGENTE, { workspace: "simple" });
    banco.editor.select(["oaaaaaaaa"]);
    banco.editor.setTool("eyedropper");
    const prima = banco.editor.engine.text;
    drag([[101, 20], [101, 20]]);
    const dopo = banco.editor.engine.text;
    expect(dopo).toMatch(/<rect id="oaaaaaaaa" x="0" y="0" width="40" height="40" fill="none" stroke="#d55e00" stroke-width="2"\/>/);
    // Lo spessore non passa alla scelta: il contagocce le dà i colori, come il prototipo.
    expect(dopo).toContain(`<rect id="obbbbbbbb" x="100" y="0" width="40" height="40" fill="none" stroke="#d55e00" stroke-width="6"/>`);
    expect(banco.editor.tool).toBe("eyedropper");
    banco.editor.undo();
    expect(banco.editor.engine.text).toBe(prima);
  });

  it("una sfumatura e un campione passano alla scelta come sono, e non diventano «nessuno»", () => {
    mount(doc(
      `<title>Prova</title><defs id="fub-defs"><linearGradient id="fab123" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>` +
        `<linearGradient id="cade12" fub:role="swatch" fub:name="Mare" gradientUnits="userSpaceOnUse"><stop stop-color="#009e73"/></linearGradient></defs>${LAYER}` +
        `<rect id="oaaaaaaaa" x="0" y="0" width="40" height="40" fill="#0072b2" stroke="#000000" stroke-width="2"/>` +
        `<rect id="obbbbbbbb" x="100" y="0" width="40" height="40" fill="url(#fab123)" stroke="url(#cade12) #009e73" stroke-width="6"/></g>`,
    ), { workspace: "simple" });
    banco.editor.select(["oaaaaaaaa"]);
    banco.editor.setTool("eyedropper");
    drag([[101, 20], [101, 20]]);
    const rect = /<rect id="oaaaaaaaa"[^>]*>/.exec(banco.editor.engine.text)![0];
    expect(rect).toMatch(/ fill="url\(#[^)]+\)/);
    expect(rect).toContain('stroke="url(#cade12) #009e73"');
    expect(banco.editor.engine.text).toContain('stop-color="#ff0000"');
  });

  it("su un oggetto senza id gli dà un id solo, e i due colori", () => {
    const senzaId = doc(
      `<title>Prova</title>${LAYER}` +
        `<rect x="0" y="0" width="40" height="40" fill="#0072b2" stroke="#000000" stroke-width="2"/>` +
        `<rect id="obbbbbbbb" x="100" y="0" width="40" height="40" fill="none" stroke="#d55e00" stroke-width="6"/></g>`,
    );
    mount(senzaId, { workspace: "simple" });
    banco.editor.setTool("select");
    drag([[1, 20], [1, 20]]);
    expect(banco.editor.selection.length).toBe(1);
    banco.editor.setTool("eyedropper");
    drag([[101, 20], [101, 20]]);
    const rect = /<rect[^>]*x="0"[^>]*>/.exec(banco.editor.engine.text)?.[0] ?? "";
    expect(rect.match(/ id="/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(rect).toContain('fill="none"');
    expect(rect).toContain('stroke="#d55e00"');
  });
});
