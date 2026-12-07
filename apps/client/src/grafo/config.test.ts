import { describe, expect, it } from "vitest";
import { CONF_KEY_V2, CONF_KEY_V3, loadConf, saveConf, type StorageLike } from "./config";
import { lookOf } from "./looks";
import { PRESETS } from "./sim";

function memStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k]! : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe("grafo/config", () => {
  it("valore di serie e giro scrivi/rileggi", () => {
    const st = memStorage();
    const def = loadConf(st);
    expect(def.v).toBe(3);
    expect(def.preset).toBe("organico");
    expect(def.base).toBe("organico");
    expect(def.nodeStyle).toBe("cerchi");
    expect(def.physics).toEqual(PRESETS.organico());
    expect(def.graphics).toEqual(lookOf("organico"));

    const custom = {
      ...def,
      preset: "custom" as const,
      nodeStyle: "sfumato" as const,
      physics: { ...def.physics, temperature: 250, swirl: -1.5 },
      graphics: { ...def.graphics, labelDensity: 0.9 },
    };
    saveConf(custom, st);
    const back = loadConf(st);
    expect(back.preset).toBe("custom");
    expect(back.nodeStyle).toBe("sfumato");
    expect(back.physics.temperature).toBe(250);
    expect(back.physics.swirl).toBe(-1.5);
    expect(back.graphics.labelDensity).toBe(0.9);
  });

  it("spazzatura, NaN, stringhe e valori fuori corsa tornano sani", () => {
    expect(loadConf(memStorage({ [CONF_KEY_V3]: "{rotto" })).preset).toBe("organico");
    const dirty = loadConf(
      memStorage({
        [CONF_KEY_V3]: JSON.stringify({
          v: 3,
          preset: "custom",
          base: "ignoto",
          nodeStyle: "boh",
          physics: { spread: 999, repulsion: "cento", temperature: Number.NaN },
          graphics: { edgeWidth: -5, arrows: "invalid" },
        }),
      }),
    );
    expect(dirty.base).toBe("organico");
    expect(dirty.nodeStyle).toBe("cerchi");
    expect(dirty.physics.spread).toBe(2.5);
    expect(dirty.physics.repulsion).toBe(PRESETS.organico().repulsion);
    expect(dirty.graphics.edgeWidth).toBe(0.5);
    expect(dirty.graphics.arrows).toBe("hover");
  });

  it("migra ogni preset della v2 e lascia intatta la chiave v2", () => {
    const cases: [string, string][] = [
      ["organica", "organico"],
      ["gelatina", "elastico"],
      ["costellazione", "arioso"],
      ["alveare", "compatto"],
      ["nebulosa", "arioso"],
      ["rigido", "lettura"],
      ["custom", "organico"],
    ];
    for (const [oldPreset, expectedBase] of cases) {
      const v2Payload = JSON.stringify({
        preset: oldPreset,
        graphics: { arrows: true, nodeSize: 2.0, edgeCurvature: 99, glow: true },
      });
      const st = memStorage({ [CONF_KEY_V2]: v2Payload });
      const migrated = loadConf(st);
      expect(migrated.base).toBe(expectedBase);
      expect(migrated.preset).toBe("custom");
      expect(migrated.graphics.arrows).toBe("always");
      expect(migrated.graphics.nodeSize).toBe(2.0);
      // v2 resta intatta
      expect(st.data[CONF_KEY_V2]).toBe(v2Payload);
    }
  });

  it("regge localStorage che lancia in lettura e in scrittura", () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    const conf = loadConf(broken);
    expect(conf.preset).toBe("organico");
    expect(() => saveConf(conf, broken)).not.toThrow();
  });
});
