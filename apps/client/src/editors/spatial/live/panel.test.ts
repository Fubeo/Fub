// @vitest-environment happy-dom
// Il pannello della sessione live: ciò che dice del codice mentre si aspetta
// un tablet, quando il codice scade e quando il tablet già entrato cade.

import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n/strings";
import { openLivePanel, type LivePanel } from "./panel";
import type { LiveControl, LiveState } from "./session";

const STATO: LiveState = {
  phase: "waiting",
  pairing: null,
  pairingLeftMs: null,
  unused: false,
  writer: null,
  resumeLeftMs: null,
  median: null,
  p95: null,
  rtt: null,
  lost: 0,
  applied: 0,
  refused: 0,
  addresses: [],
  addr: "192.168.1.2:4000",
  follow: false,
};

let aperto: LivePanel | null = null;
afterEach(() => {
  aperto?.close();
  aperto = null;
});

/// Il testo visibile del pannello aperto su `stato`.
function visibile(stato: Partial<LiveState>): string {
  const control = { state: () => ({ ...STATO, ...stato }), subscribe: () => () => undefined } as unknown as LiveControl;
  aperto = openLivePanel(control, vi.fn());
  return [...document.querySelectorAll<HTMLElement>("p")].filter((riga) => !riga.hidden).map((riga) => riga.textContent).join("\n");
}

describe("il codice nel pannello della sessione live", () => {
  it("scaduto senza che nessuno sia entrato, dice di chiederne uno nuovo", () => {
    expect(visibile({ phase: "waiting" })).toContain(t("live.expired"));
  });

  it("col tablet caduto, che rientra da sé, non lo dice scaduto", () => {
    expect(visibile({ phase: "away", resumeLeftMs: 60_000 })).not.toContain(t("live.expired"));
  });

  it("col tablet caduto e un codice nuovo, dice quanto vale", () => {
    const pairing = { qrSvg: "<svg viewBox='0 0 25 25'/>" } as unknown as LiveState["pairing"];
    expect(visibile({ phase: "away", resumeLeftMs: 60_000, pairing, pairingLeftMs: 60_000 })).toContain(t("live.expires", { time: "1:00" }));
  });
});
