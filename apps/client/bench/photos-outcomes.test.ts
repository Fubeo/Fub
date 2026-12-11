// **Il presidio degli esiti del fotografo**: quando una foto si rifà, come si
// sommano i due scatti, che cosa fa cadere il banco e che cosa dice il
// riepilogo. Il fotografo vero (`photos.mjs`) apre un browser e non gira qui.
import { describe, expect, it } from "vitest";

import {
  OUTCOMES,
  SHEET_STYLE,
  combineShots,
  failures,
  isNear,
  NEAR_CLASS,
  nearRecord,
  needsSecondShot,
  outcomeClass,
  rowClass,
  stepSummary,
  unstableRecord,
  verifySummary,
  type Outcome,
  type PhotoRow,
} from "./photos-outcomes.mjs";
// Il fotografo apre un browser e non gira qui; il suo testo sì, per vedere
// quali classi mette nel foglio.
import photosSource from "./photos.mjs?raw";

const row = (outcome: Outcome, extra: Partial<PhotoRow> = {}): PhotoRow => ({
  scene: { id: "mini-barra-colore" },
  light: "dark",
  name: "mini-barra-colore-dark.png",
  outcome,
  different: 0,
  totale: 1_024_000,
  ...extra,
});

const changed = row(OUTCOMES.changed, { different: 4304, reason: "4304 pixel diversi su 1024000 (0.42%)" });
const timeout = row(OUTCOMES.unstable, { reason: "page.waitForSelector: Timeout 30000ms exceeded." });
const HINT = "npm run bench:update";

describe("il secondo scatto", () => {
  it("si fa per una foto cambiata o non arrivata allo scatto, soltanto in verifica", () => {
    expect(needsSecondShot(changed, { update: false })).toBe(true);
    expect(needsSecondShot(timeout, { update: false })).toBe(true);
    expect(needsSecondShot(changed, { update: true })).toBe(false);
    expect(needsSecondShot(timeout, { update: true })).toBe(false);
  });

  it("non si fa per una foto uguale, scritta o senza baseline", () => {
    for (const outcome of [OUTCOMES.equal, OUTCOMES.written, OUTCOMES.withoutBaseline, OUTCOMES.recovered]) {
      expect(needsSecondShot(row(outcome), { update: false }), outcome).toBe(false);
    }
  });

  it("uguale alla baseline: instabile ma ripresa, col motivo del primo", () => {
    const merged = combineShots(changed, row(OUTCOMES.equal, { different: 12 }));
    expect(merged.outcome).toBe(OUTCOMES.recovered);
    expect(merged.different).toBe(12);
    expect(merged.first).toEqual({ outcome: OUTCOMES.changed, reason: changed.reason, different: 4304 });
    expect(combineShots(timeout, row(OUTCOMES.equal)).first?.outcome).toBe(OUTCOMES.unstable);
  });

  it("diverso anche il secondo: resta cambiata, con la differenza del secondo", () => {
    const second = row(OUTCOMES.changed, { different: 4100, reason: "4100 pixel diversi" });
    expect(combineShots(changed, second)).toBe(second);
    expect(combineShots(timeout, second)).toBe(second);
  });

  it("il secondo non arriva allo scatto: vale il primo", () => {
    expect(combineShots(changed, timeout)).toBe(changed);
    expect(combineShots(timeout, row(OUTCOMES.unstable, { reason: "altro" }))).toBe(timeout);
  });

  it("un secondo scatto non si rifà: la foto combinata non chiede un terzo", () => {
    for (const second of [row(OUTCOMES.equal), changed, timeout]) {
      const merged = combineShots(changed, second);
      // Il fotografo chiama `needsSecondShot` sul primo soltanto; qui si dice
      // che anche chi la richiamasse sulla foto ripresa non ne otterrebbe un altro.
      if (merged.outcome === OUTCOMES.recovered) expect(needsSecondShot(merged, { update: false })).toBe(false);
    }
  });
});

describe("il riepilogo", () => {
  const recovered = combineShots(changed, row(OUTCOMES.equal));
  const equal = row(OUTCOMES.equal, { scene: { id: "kit" }, name: "kit-dark.png" });

  it("una foto ripresa non fa cadere il banco, ma ha la sua riga", () => {
    expect(failures([equal, recovered])).toBe(0);
    const { lines, exitCode } = verifySummary([equal, recovered], { updateHint: HINT });
    expect(exitCode).toBe(0);
    expect(lines[0]).toBe("2/2 foto uguali alle baseline");
    expect(lines[1]).toContain("1 instabili ma riprese al secondo scatto");
    expect(lines[1]).toContain("mini-barra-colore-dark.png (4304 pixel diversi su 1024000 (0.42%))");
    expect(lines.join("\n")).not.toContain(HINT);
  });

  it("cambiata, senza baseline e instabile fanno cadere il banco", () => {
    const report = [equal, changed, timeout, row(OUTCOMES.withoutBaseline), recovered];
    expect(failures(report)).toBe(3);
    const { lines, exitCode } = verifySummary(report, { updateHint: HINT });
    expect(exitCode).toBe(1);
    expect(lines[0]).toBe("2/5 foto uguali alle baseline · 3 da guardare");
    expect(lines[lines.length - 1]).toContain(HINT);
  });

  it("tutto uguale: una riga sola, nessun file delle instabili", () => {
    const { lines, exitCode } = verifySummary([equal], { updateHint: HINT });
    expect(exitCode).toBe(0);
    expect(lines).toEqual(["1/1 foto uguali alle baseline"]);
    expect(unstableRecord([equal])).toEqual([]);
    expect(stepSummary([equal])).toBe("");
  });

  it("instabili.json dice scena, luce, foto e il primo scatto", () => {
    expect(unstableRecord([equal, changed, recovered])).toEqual([
      {
        scena: "mini-barra-colore",
        luce: "dark",
        foto: "mini-barra-colore-dark.png",
        primo: { esito: OUTCOMES.changed, motivo: changed.reason, pixel: 4304 },
      },
    ]);
  });

  it("la pagina della corsa elenca le cadute e le riprese", () => {
    const text = stepSummary([equal, timeout, recovered]);
    expect(text).toContain("✗ `mini-barra-colore-dark.png`: instabile · page.waitForSelector");
    expect(text).toContain("⚠ `mini-barra-colore-dark.png`: instabile ma ripresa · al primo scatto 4304 pixel");
    expect(text).not.toContain("kit-dark.png");
  });
});

describe("sotto la soglia, ma non rumore", () => {
  // Un'icona di 14 × 14 punti cambiata: un centinaio di pixel su 1280 × 800.
  const icon = row(OUTCOMES.equal, { different: 120 });
  // Il rumore fra due corse dello stesso codice: lo 0,003% dei pixel.
  const noise = row(OUTCOMES.equal, { different: 30 });

  it("una foto uguale con una differenza sopra il rumore si dice, quella col rumore no", () => {
    expect(isNear(icon)).toBe(true);
    expect(isNear(noise)).toBe(false);
    expect(isNear(row(OUTCOMES.equal))).toBe(false);
    // Una foto cambiata o ripresa ha già il suo esito.
    expect(isNear(changed)).toBe(false);
    expect(isNear(combineShots(changed, icon))).toBe(false);
  });

  it("non fa cadere il banco, ma ha la sua riga, la sua classe e il suo file", () => {
    const { lines, exitCode } = verifySummary([icon, noise], { updateHint: HINT });
    expect(exitCode).toBe(0);
    expect(lines[0]).toBe("2/2 foto uguali alle baseline");
    expect(lines[1]).toContain("1 uguali ma sotto la soglia");
    expect(lines[1]).toContain("mini-barra-colore-dark.png (120 pixel)");
    expect(rowClass(icon)).toBe(NEAR_CLASS);
    expect(rowClass(noise)).toBe(outcomeClass(OUTCOMES.equal));
    expect(nearRecord([icon, noise])).toEqual([
      { scena: "mini-barra-colore", luce: "dark", foto: "mini-barra-colore-dark.png", pixel: 120 },
    ]);
    expect(stepSummary([icon])).toContain("uguale, ma 120 pixel diversi sotto la soglia");
  });
});

/// Le classi a cui `SHEET_STYLE` dà una regola, ciascuna con le dichiarazioni
/// della regola. Lo stile è piatto (niente `@media`), e basta leggere i blocchi.
function styledClasses(style: string): Map<string, string> {
  const classes = new Map<string, string>();
  for (const [, selectors, body] of style.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    for (const selector of selectors.split(",")) {
      for (const [, name] of selector.matchAll(/\.([\w-]+)/g)) {
        classes.set(name, `${classes.get(name) ?? ""}${body}`);
      }
    }
  }
  return classes;
}

describe("il foglio di contatto ha i suoi colori", () => {
  // Il 20/11 le classi del foglio erano diventate `esito-…` e lo stile diceva
  // ancora `.result-…`: il foglio è uscito senza colori (P-66).
  const styled = styledClasses(SHEET_STYLE);

  it("ogni esito ha la sua classe e un colore", () => {
    for (const outcome of Object.values(OUTCOMES)) {
      const name = outcomeClass(outcome);
      expect(styled.get(name), `la regola di .${name}`).toMatch(/(?:^|[\s;])color\s*:/);
    }
  });

  it("una foto sotto la soglia ha la sua classe e un colore", () => {
    expect(styled.get(NEAR_CLASS), `la regola di .${NEAR_CLASS}`).toMatch(/(?:^|[\s;])color\s*:/);
  });

  it("le classi degli esiti sono diverse fra loro", () => {
    const names = [...Object.values(OUTCOMES).map(outcomeClass), NEAR_CLASS];
    expect(new Set(names).size).toBe(names.length);
  });

  it("il fotografo usa la classe e lo stile di qui", () => {
    expect(photosSource).toContain("rowClass(r)");
    expect(photosSource).toContain("${SHEET_STYLE}");
    expect(photosSource).not.toMatch(/<style>(?!\s*\$\{SHEET_STYLE\})/);
  });

  it("ogni classe fissa del foglio ha una regola", () => {
    const fixed = [...photosSource.matchAll(/class="([^"]*)"/g)]
      .flatMap(([, list]) => list.split(/\s+/))
      // Le classi composte (`luce-${…}`, `${outcomeClass(…)}`) le controllano
      // i casi qui sopra o non hanno stile.
      .filter((name) => name !== "" && !name.includes("$"));
    expect(fixed.length).toBeGreaterThan(3);
    for (const name of fixed) expect(styled.has(name), `una regola per .${name}`).toBe(true);
  });
});
