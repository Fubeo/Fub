// I conti degli scenari F1–F3 (`frames.mjs`) e la CPU per processo
// (`cpuPercent` in `memory.mjs`).
import { describe, expect, it } from "vitest";

import { FINE_RECORDER_SCRIPT, blockedOf, blockedPerRepetition, blockedText, frameStats, medianMs, parseWebkitGpu, renderPath, switchBlocked } from "./frames.mjs";
import { cpuPercent } from "./memory.mjs";

describe("i fotogrammi rispetto al periodo", () => {
  it("a 60 Hz perfetti nessun fotogramma perso", () => {
    const stats = frameStats(Array(60).fill(16.67), 16.67);
    expect(stats).toMatchObject({ count: 60, median: 16.7, p95: 16.7, lost: 0, hz: 60 });
  });

  it("il tetto dei 60 Hz su uno schermo a 180: due fotogrammi persi ogni delta", () => {
    const stats = frameStats(Array(10).fill(16), 5.56);
    expect(stats.lost).toBe(20);
    expect(stats.hz).toBe(62.5);
  });

  it("un buco lungo conta i fotogrammi che copre", () => {
    expect(frameStats([16.7, 16.7, 50, 16.7], 16.67)).toMatchObject({ max: 50, lost: 2 });
    expect(frameStats([], 16.67)).toBeNull();
  });
});

describe("F4: il cambio fra la nota e il foglio", () => {
  it("le ripetizioni pari vanno al foglio, le dispari tornano alla nota", () => {
    const blocked = switchBlocked({
      marks: [0, 1000, 2000, 3000],
      gaps: [[100, 40], [200, 30], [1100, 6], [2100, 50], [3500, 8], [3600, 9]],
      stopped: 4000,
    });
    expect(blocked.sheet).toEqual({ longest: [40, 50], total: [70, 50], longestMedian: 40, totalMedian: 50 });
    expect(blocked.note).toEqual({ longest: [6, 9], total: [6, 17], longestMedian: 6, totalMedian: 6 });
  });

  it("una misura mancante non diventa un tempo", () => {
    expect(medianMs([30, 10, 20])).toBe(20);
    expect(medianMs([30, null])).toBeNull();
    expect(medianMs([])).toBeNull();
  });
});

describe("il thread principale bloccato per ripetizione", () => {
  it("il buco più lungo di ogni ripetizione, la mediana e i long task", () => {
    const blocked = blockedPerRepetition({
      marks: [0, 1000, 2000],
      // [fine del buco, durata]
      gaps: [[100, 8], [300, 95], [1500, 12], [2950, 60], [2960, 7]],
      stopped: 3000,
    });
    expect(blocked.perRep).toEqual([95, 12, 60]);
    expect(blocked.median).toBe(60);
    expect(blocked.max).toBe(95);
    expect(blocked.over50ms).toBe(155);
  });

  it("una ripetizione senza buchi vale zero", () => {
    expect(blockedPerRepetition({ marks: [0, 500], gaps: [], stopped: 1000 })).toMatchObject({ perRep: [0, 0], median: 0, max: 0 });
  });
});

describe("il registratore fine del thread principale", () => {
  // Lo script della pagina gira qui con il `MessageChannel` di Node.
  const mount = () => {
    const window = {};
    new Function("window", FINE_RECORDER_SCRIPT)(window);
    return window.__fubFine;
  };
  const turn = () => new Promise((resolve) => setTimeout(resolve, 5));
  const busy = (ms) => { const until = performance.now() + ms; while (performance.now() < until); };

  it("vede un blocco del thread e lo attribuisce alla sua ripetizione", async () => {
    const fine = mount();
    fine.start();
    fine.mark();
    await turn();
    fine.mark();
    await turn();
    busy(30);
    await turn();
    const recorded = fine.stop();
    const blocked = blockedPerRepetition(recorded);
    // Solo il blocco voluto: la prima ripetizione, su una macchina carica, può
    // avere anche lei un buco lungo dello scheduler.
    expect(blocked.perRep[1]).toBeGreaterThanOrEqual(30);
    expect(recorded.gaps.some(([end, gap]) => end >= recorded.marks[1] && gap >= 30)).toBe(true);
  });

  it("ripartito subito dopo lo stop registra, e fermato non registra più", async () => {
    const fine = mount();
    fine.start();
    await turn();
    fine.stop();
    fine.start();
    await turn();
    busy(10);
    await turn();
    const recorded = fine.stop();
    await turn();
    expect(recorded.gaps.some(([, gap]) => gap >= 10)).toBe(true);
    busy(10);
    await turn();
    expect(fine.stop().gaps).toEqual(recorded.gaps);
  });
});

/// Un pezzo di `webkit://gpu` su `macchina-di-prova` col driver disallineato.
const GPU_PAGE = ["VBlank type", "Timer", "VBlank refresh rate", "60Hz", "Renderer", "DMABuf (Supported buffers: Shared Memory)", "Threaded rendering", "GPU (2 threads)", "GL_RENDERER", "llvmpipe (LLVM 19.1.7, 256 bits)", "GL_VENDOR", "Mesa"].join("\n");

describe("il percorso di disegno", () => {
  it("llvmpipe è la CPU, un renderer vero è la GPU", () => {
    expect(renderPath({ webgl: "llvmpipe (LLVM 19.1.7, 256 bits)" }).path).toBe("cpu");
    expect(renderPath({ webgl: "NVIDIA GeForce RTX 4070/PCIe/SSE2" }).path).toBe("gpu");
    expect(renderPath({}).path).toBe("sconosciuto");
  });

  it("WebKitGTK nasconde il renderer a WebGL: vale webkit://gpu", () => {
    expect(renderPath({ webgl: "Apple GPU" })).toMatchObject({ path: "sconosciuto", renderer: null });
    const gpu = parseWebkitGpu(GPU_PAGE);
    expect(gpu).toEqual({ renderer: "llvmpipe (LLVM 19.1.7, 256 bits)", vblank: "Timer", vblankRate: "60Hz", buffers: "DMABuf (Supported buffers: Shared Memory)", threaded: "GPU (2 threads)" });
    expect(renderPath({ gpu, webgl: "Apple GPU" })).toMatchObject({ path: "cpu", source: "webkit://gpu", vblank: "Timer, 60Hz" });
    expect(parseWebkitGpu("niente\n")).toBeNull();
  });
});

describe("la CPU fra due letture", () => {
  it("per gruppo, in % di un core; un processo nato in mezzo conta da zero", () => {
    const before = [{ pid: 1, group: "webview", ticks: 100 }, { pid: 2, group: "app", ticks: 50 }];
    const after = [{ pid: 1, group: "webview", ticks: 300 }, { pid: 2, group: "app", ticks: 50 }, { pid: 3, group: "webview", ticks: 20 }];
    // 220 tick = 2,2 s di CPU in 1 s: 220 % di un core.
    expect(cpuPercent(before, after, 1000)).toEqual({ webview: 220, app: 0 });
    expect(cpuPercent(null, after, 1000)).toBeNull();
  });
});

describe("il thread bloccato di un gesto in soglia", () => {
  const timer = { median: 8, perRep: [8, 9] };
  it("col registratore fine, se c'è, perché il timer di WebKitGTK non scende sotto 8 ms (#525)", () => {
    const g = { mainBlocked: timer, fineBlocked: { median: 2, perRep: [2, 3] } };
    expect(blockedOf(g)).toBe(2);
    expect(blockedText(g)).toBe("2/3 ms (registratore fine; col timer 8/9 ms)");
  });
  it("col timer dove lo scenario non ha montato il registratore fine", () => {
    const g = { mainBlocked: timer };
    expect(blockedOf(g)).toBe(8);
    expect(blockedText(g)).toBe("8/9 ms");
  });
});
