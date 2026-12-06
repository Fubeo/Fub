// **Le prove della tela del grafo (`g1`–`g6`, T23).**
//
//     npm run bench:grafo-tela
//     npm run bench:grafo-tela -- --port=1432 --only=g5
//     npm run bench:grafo-tela -- --light=dark --only=g1,g3
//
// Porta contro l'app vera le sei prove di `PLAN-ui/prove/scena-grafo2.mjs`:
// verifica sul browser reale che le etichette non lampeggino mentre il grafo
// si muove (trascinamento a otto, densità alta + rotella, spostamento breve,
// respiro continuo, passaggio sullo snodo) e che il carico di prova giri senza
// errori di pagina.
//
// Riferimento misurato sul prototipo (`PLAN-ui/grafo.html @ f0d8b7024`,
// Chromium 1228, 1280×800, luce chiara):
//   g1:       lampeggianti 0, cambiDiLato 9   (430 fotogrammi)
//   g2-drag:  lampeggianti 0, cambiDiLato 30  (430 fotogrammi)
//   g2-wheel: lampeggianti 16, cambiDiLato 3  (258 fotogrammi; zoom fuori/dentro)
//   g3:       lampeggianti 0, cambiDiLato 6   (230 fotogrammi)
//   g4:       lampeggianti 0, cambiDiLato 1, inMoto true (360 fotogrammi)
//   g5:       a 2, b 8, c 2 (b > a e c <= a)
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OUTPUT, openPage, openStage, portFromArgs } from "../stage.mjs";

const PROTOTIPO = {
  commit: "f0d8b7024b5a114d304bc4b0533ac83ce087ceda",
  g1: { lampeggianti: 0, cambiDiLato: 9 },
  g2Drag: { lampeggianti: 0, cambiDiLato: 30 },
  g2Wheel: { lampeggianti: 16, cambiDiLato: 3 },
  g3: { lampeggianti: 0, cambiDiLato: 6 },
  g4: { lampeggianti: 0, cambiDiLato: 1, inMoto: true },
  g5: { a: 2, b: 8, c: 2 },
};

/// Soglie esplicite con tolleranza motivata rispetto alla misura del prototipo
/// (differenze di tempistica `rAF` e layout iniziale deterministico):
const SOGLIE = {
  g1: { maxLampeggianti: 1, maxCambiDiLato: 14 },
  g2Drag: { maxLampeggianti: 2, maxCambiDiLato: 40 },
  g2Wheel: { maxLampeggianti: 22, maxCambiDiLato: 8 },
  g3: { maxLampeggianti: 0, maxCambiDiLato: 10 },
  g4: { maxLampeggianti: 1, maxCambiDiLato: 4 },
};

const TUTTE = ["g1", "g2", "g3", "g4", "g5", "g6"];

const opzione = (nome) =>
  process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(`--${nome}=`.length);

const light = opzione("light") === "dark" ? "dark" : "light";
const soloArg = opzione("only");
const scelte = soloArg
  ? soloArg.split(",").map((s) => s.trim()).filter(Boolean)
  : TUTTE;
const ignote = scelte.filter((id) => !TUTTE.includes(id));
if (ignote.length > 0) {
  console.error(`prove sconosciute in --only: ${ignote.join(", ")} (ammesse: ${TUTTE.join(", ")})`);
  process.exit(2);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function apriGrafo(page, base) {
  await page.goto(`${base}/index.html?light=${light}&grafo=cornice`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.bench === "ready", null, {
    timeout: 30_000,
  });
  const rightPane = page.locator("#right-pane");
  if (await rightPane.isVisible()) {
    await page.click("#toggle-inspector");
    await rightPane.waitFor({ state: "hidden" });
  }
  await page.click('#views-ribbon .rail-btn-main[data-panel="graph"]');
  await page.waitForSelector("canvas.graph-main");
  await page.evaluate(() => window.bench?.grafo?.ready?.());
  await page.waitForFunction(() => {
    const snap = window.bench?.grafo?.snapshot?.();
    return Boolean(snap && snap.n > 0 && snap.hub);
  }, null, { timeout: 30_000 });
  await wait(2500);
}

async function startRec(page) {
  await page.evaluate(() => {
    const R = {
      was: new Map(),
      flips: new Map(),
      sides: new Map(),
      frames: 0,
      slides: 0,
      max: 0,
      stop: false,
    };
    window.__fubTelaRec = R;
    const tick = () => {
      if (R.stop) return;
      R.frames++;
      const snap = window.bench?.grafo?.snapshot?.();
      if (snap) {
        const now = new Set();
        for (const l of snap.labels) {
          if (l.a > 0.5) now.add(l.i);
          const prevSide = R.sides.get(l.i);
          if (prevSide !== undefined && prevSide !== l.side && l.a > 0.5) R.slides++;
          R.sides.set(l.i, l.side);
        }
        R.max = Math.max(R.max, now.size);
        for (const i of new Set([...now, ...R.was.keys()])) {
          const on = now.has(i);
          const before = R.was.get(i);
          if (before !== undefined && before !== on) {
            R.flips.set(i, (R.flips.get(i) || 0) + 1);
          }
          R.was.set(i, on);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopRec(page) {
  return page.evaluate(() => {
    const R = window.__fubTelaRec;
    R.stop = true;
    const snap = window.bench?.grafo?.snapshot?.();
    const flips = [...R.flips.values()];
    return {
      fotogrammi: R.frames,
      cambi: flips.reduce((a, b) => a + b, 0),
      nomiCheCambiano: flips.length,
      lampeggianti: flips.filter((x) => x >= 2).length,
      peggiore: flips.length > 0 ? Math.max(...flips) : 0,
      cambiDiLato: R.slides,
      accesiAlMassimo: R.max,
      accesiAllaFine: snap ? snap.labels.filter((l) => l.on).length : 0,
    };
  });
}

async function readHub(page) {
  const hub = await page.evaluate(() => window.bench?.grafo?.snapshot?.()?.hub ?? null);
  if (!hub) throw new Error("snodo principale non disponibile da window.bench.grafo.snapshot()");
  return hub;
}

async function figureEightDrag(page) {
  const h = await readHub(page);
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await startRec(page);
  const cx = h.left + h.width / 2;
  const cy = h.top + h.height / 2;
  const steps = 70;
  for (let s = 1; s <= steps; s++) {
    const a = (s / steps) * Math.PI * 2;
    await page.mouse.move(cx + Math.sin(a) * h.width * 0.3, cy + Math.sin(a * 2) * h.height * 0.26);
    await wait(50);
  }
  await page.mouse.up();
  await wait(2500);
  return stopRec(page);
}

async function nudgeHub(page) {
  const h = await readHub(page);
  await page.mouse.move(h.x, h.y);
  await wait(300);
  await startRec(page);
  await page.mouse.down();
  for (let s = 1; s <= 20; s++) {
    await page.mouse.move(h.x + s * 9, h.y - s * 5);
    await wait(50);
  }
  await page.mouse.up();
  await wait(2500);
  return stopRec(page);
}

async function switchGraphMode(page, index) {
  await page.click("footer.pane-status .status-mode");
  await page.waitForSelector('#context-menu [role="menuitemradio"]');
  await page.locator('#context-menu [role="menuitemradio"]').nth(index).click();
}

const PROVE = {
  async g1(page) {
    const r = await figureEightDrag(page);
    const pass = r.lampeggianti <= SOGLIE.g1.maxLampeggianti && r.cambiDiLato <= SOGLIE.g1.maxCambiDiLato;
    return { pass, metrics: r, threshold: SOGLIE.g1 };
  },

  async g2(page) {
    await page.evaluate(() => window.bench?.grafo?.setLabelDensity(0.9));
    await wait(600);
    const drag = await figureEightDrag(page);
    const h = await readHub(page);
    await page.mouse.move(h.left + h.width / 2, h.top + h.height / 2);
    await startRec(page);
    for (let s = 0; s < 24; s++) {
      await page.mouse.wheel(0, s < 12 ? -60 : 60);
      await wait(70);
    }
    await wait(1500);
    const wheel = await stopRec(page);
    const pass =
      drag.lampeggianti <= SOGLIE.g2Drag.maxLampeggianti &&
      drag.cambiDiLato <= SOGLIE.g2Drag.maxCambiDiLato &&
      wheel.lampeggianti <= SOGLIE.g2Wheel.maxLampeggianti &&
      wheel.cambiDiLato <= SOGLIE.g2Wheel.maxCambiDiLato;
    return {
      pass,
      metrics: { drag, wheel },
      threshold: { drag: SOGLIE.g2Drag, wheel: SOGLIE.g2Wheel },
    };
  },

  async g3(page) {
    const r = await nudgeHub(page);
    const pass = r.lampeggianti <= SOGLIE.g3.maxLampeggianti && r.cambiDiLato <= SOGLIE.g3.maxCambiDiLato;
    return { pass, metrics: r, threshold: SOGLIE.g3 };
  },

  async g4(page) {
    await page.evaluate(() => window.bench?.grafo?.setTemperature(40));
    const h = await readHub(page);
    await page.mouse.move(h.x, h.y);
    await page.mouse.down();
    await page.mouse.move(h.x + 6, h.y + 4);
    await page.mouse.move(h.x + 12, h.y + 8);
    await page.mouse.up();
    await page.mouse.move(h.left + 40, h.top + h.height - 40);
    await wait(2500);
    await startRec(page);
    await wait(6000);
    const r = await stopRec(page);
    const inMoto = await page.evaluate(() => window.bench?.grafo?.snapshot?.()?.hot === true);
    const pass =
      inMoto === true &&
      r.lampeggianti <= SOGLIE.g4.maxLampeggianti &&
      r.cambiDiLato <= SOGLIE.g4.maxCambiDiLato;
    return { pass, metrics: { ...r, inMoto }, threshold: { ...SOGLIE.g4, inMoto: true } };
  },

  async g5(page) {
    const countOn = () =>
      page.evaluate(() => {
        const snap = window.bench?.grafo?.snapshot?.();
        return snap ? snap.labels.filter((l) => l.on).length : 0;
      });
    await page.evaluate(() => window.bench?.grafo?.setLabelDensity(0.15));
    const h0 = await readHub(page);
    await page.mouse.move(h0.left + 40, h0.top + h0.height - 40);
    await page.mouse.move(h0.left + 44, h0.top + h0.height - 44);
    await wait(900);
    const a = await countOn();
    const h = await readHub(page);
    await page.mouse.move(h.x, h.y);
    await wait(450);
    const b = await countOn();
    await page.mouse.move(h0.left + 40, h0.top + h0.height - 40);
    await wait(700);
    const c = await countOn();
    const pass = b > a && c <= a;
    return { pass, metrics: { a, b, c }, threshold: { rule: "b > a && c <= a" } };
  },

  async g6(page) {
    const baseN = await page.evaluate(() => window.bench?.grafo?.snapshot?.()?.n ?? 0);
    await switchGraphMode(page, 1);
    await page.waitForSelector(".gbench:not([hidden])");
    await wait(400);
    await page.locator('.gbench [data-gact="adv"]').click();
    await page.waitForSelector('[data-gsec="motore"] .gsec-h');
    await page.locator('[data-gsec="motore"] .gsec-h').click();
    await page.waitForSelector("[data-loads] button[data-v]");
    const loadSize = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll("[data-loads] button[data-v]")];
      const target = buttons.find((el) => Number(el.dataset.v) > 0);
      if (target) target.click();
      return target ? Number(target.dataset.v) : 0;
    });
    await wait(5000);
    const loadedN = await page.evaluate(() => window.bench?.grafo?.snapshot?.()?.n ?? 0);
    const nudge = await nudgeHub(page);
    await page.evaluate(() => {
      document.querySelector('[data-loads] button[data-v="0"]')?.click();
    });
    await switchGraphMode(page, 0);
    await wait(800);
    const restoredN = await page.evaluate(() => window.bench?.grafo?.snapshot?.()?.n ?? 0);
    const pass = loadSize > 0 && loadedN > baseN && restoredN === baseN;
    return {
      pass,
      metrics: { baseN, loadSize, loadedN, restoredN, nudge },
      threshold: { rule: "loadSize > 0 && loadedN > baseN && restoredN === baseN" },
    };
  },
};

const stage = await openStage({ port: portFromArgs(), watch: false });
const results = {};
let allPass = true;

try {
  for (const id of scelte) {
    const page = await openPage(stage.browser, light, { clock: false, reducedMotion: "no-preference" });
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(String(err?.message ?? err)));
    try {
      await apriGrafo(page, stage.base);
      const outcome = await PROVE[id](page);
      const pass = outcome.pass && pageErrors.length === 0;
      results[id] = { ...outcome, pageErrors, pass };
      if (!pass) allPass = false;
      console.log(`${pass ? "VERDE" : "ROSSO"} ${id}: ${JSON.stringify(results[id].metrics)}${pageErrors.length ? ` · pageErrors=${pageErrors.length}` : ""}`);
    } catch (err) {
      allPass = false;
      results[id] = {
        pass: false,
        error: String(err?.message ?? err),
        pageErrors,
      };
      console.error(`ROSSO ${id}: ${results[id].error}`);
    } finally {
      await page.context().close().catch(() => {});
    }
  }
} finally {
  await stage.close();
}

const outDir = join(OUTPUT, "conformita");
await mkdir(outDir, { recursive: true });
const outPath = join(outDir, "grafo-tela.json");
const report = {
  pass: allPass,
  light,
  selected: scelte,
  prototypeBaseline: PROTOTIPO,
  thresholds: SOGLIE,
  results,
};
await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Referto tela del grafo → ${outPath} (${allPass ? "VERDE" : "ROSSO"})`);
if (!allPass) process.exit(1);
