// **Il presidio della ricetta** (§31.2): i fogli sono quelli che la ricetta
// produce, la scala è monotona, e il vocabolario non si rinomina.
//
// # Il primo presidio è il solo che conti davvero
//
// «Rigenerare dà gli stessi byte» è ciò che rende la ricetta la **sorgente** e i
// due fogli un derivato. Senza, sarebbero tre file che si somigliano: qualcuno
// ritoccherebbe un esadecimale a mano — con ragione, magari — e da quel momento
// la ricetta racconterebbe un tema che non esiste, senza che niente lo dica. È
// lo stesso schema dei `*.generated.ts` e la stessa ragione della
// [0020](../../../docs/decisions/README.md): un posto
// in cui scriverlo, due da cui leggerlo.
//
// Il confronto si fa qui e non solo in `tema/genera.mjs --verifica` perché
// questo gira dentro `npm test`, cioè nel cancello che tutti attraversano.
//
// # Gli altri sono proprietà, non valori
//
// La gerarchia dei piani e l'additività non guardano *quali* colori sono
// usciti: guardano che il foglio resti sopra la scrivania in ogni luce e che
// nessun ruolo abbia cambiato nome. Sono le cose che la generazione **non** può
// garantire da sola — la prima perché un foglio più scuro del piano si
// scriverebbe benissimo, la seconda perché rinominare un ruolo è un'operazione
// perfettamente legale che rompe ogni tema di terzi già scritto.
import { describe, expect, it } from "vitest";

import misureLogo from "../../../../assets/logo/misure.json?raw";

import { contrast } from "./contrast";
import { fromHex } from "./oklch";
import { THEME_2_OPTIONAL_PAIRS } from "./scrittoio/profile";
import {
  ACCENT_SWATCHES,
  CONTRASTS,
  CORNICE_ROLES,
  DEFAULT_ACCENT_HUE,
  LIGHTS,
  LOGO_ROLES,
  OPTIONAL_ROLES,
  SHEETS,
  STATUS_HUE_GAP,
  VARIANTS,
  accentPalette,
  logoColors,
  palette,
  roles,
  sheet,
  statusHue,
} from "./scrittoio/recipe";
import darkHigh from "./scrittoio/sheet-dark-high.css?raw";
import dark from "./scrittoio/sheet-dark.css?raw";
import lightHigh from "./scrittoio/sheet-light-high.css?raw";
import light from "./scrittoio/sheet-light.css?raw";

const ON_DISK = {
  dark: { normal: dark, high: darkHigh },
  light: { normal: light, high: lightHigh },
} as const;

describe("i quattro fogli sono quelli che la ricetta produce", () => {
  it.each(VARIANTS)("$light × $contrast: byte per byte", ({ light, contrast }) => {
    expect(
      sheet(light, contrast),
      `${SHEETS[light][contrast]} non è quello che la ricetta produce: «npm run theme:generate».`,
    ).toBe(ON_DISK[light][contrast]);
  });

  it("e la generazione è deterministica: due corse, gli stessi byte", () => {
    for (const { light, contrast } of VARIANTS) {
      expect(sheet(light, contrast)).toBe(sheet(light, contrast));
    }
  });
});

describe("il foglio sta sopra la scrivania, in ogni luce", () => {
  // È il primo principio dello Scrittoio: il contenuto è l'elemento più chiaro
  // e più rialzato, e al buio la gerarchia non si inverte. Si misura in
  // chiarezza percettiva (OKLab) e non in rapporto di contrasto: vicino al nero
  // il `+0,05` della WCAG schiaccia ogni gradino.
  const ORDER = ["bg", "bg-hover", "sheet-2", "sheet", "bg-elev"] as const;

  it.each(LIGHTS.flatMap((l) => CONTRASTS.map((c) => [l, c] as const)))(
    "%s × %s: scrivania, foglio, rialzo",
    (light, level) => {
      const values = palette(light, level);
      const l = (role: string): number => fromHex(values[role]!).l;
      expect(l("sheet"), "il foglio è più chiaro della scrivania").toBeGreaterThan(l("bg"));
      expect(l("bg-elev"), "ciò che galleggia non è più scuro del foglio").toBeGreaterThanOrEqual(l("sheet"));
      for (const role of ORDER) expect(values[role], role).toMatch(/^#[0-9a-f]{6}$/);
    },
  );

  it.each(LIGHTS)("%s: la carta del documento è il foglio, e non il nero o il bianco puri", (light) => {
    const values = palette(light, "normal");
    expect(values["doc-bg"]).toBe(values["sheet"]);
    expect(values["doc-bg"]).not.toBe(light === "dark" ? "#000000" : "#ffffff");
  });
});

describe("ogni pieno porta un controcolore che regge", () => {
  // I `--*-contrast` non sono scelti: la ricetta prende il nero o il bianco,
  // quello dei due che regge di più. Qui si verifica che il vincitore stia
  // sopra la soglia del **testo**, perché è testo — e che quindi la scelta
  // automatica non abbia lasciato passare un pieno su cui nessuno dei due
  // candidati funziona. È l'unico esito che quel conto non può evitare da solo.
  const SOLID_COLORS = ["accent", "danger", "warning", "success", "info"] as const;

  it.each(LIGHTS)("%s: il nero o il bianco reggono su ognuno dei cinque pieni", (light) => {
    const surfacePalette = palette(light, "normal");
    const weakColors = SOLID_COLORS.map((p) => {
      const solidColor = surfacePalette[p]!;
      const above = surfacePalette[`${p}-contrast`]!;
      return [p, contrast(above, solidColor)] as const;
    }).filter(([, v]) => v < 4.5);
    expect(
      weakColors.map(([p, v]) => `--${p}-contrast: ${v.toFixed(2)}:1`),
      "un pieno su cui né il nero né il bianco reggono è un pieno che non può " +
        "portare testo: si abbassa la mira del pieno, non si sceglie un terzo colore",
    ).toEqual([]);
  });
});

describe("i ruoli facoltativi: i segni sulle due carte", () => {
  // `--doc-ins`, `--doc-find`, `--paper-*`: la serie li dichiara tutti, un
  // tema di terzi può non dichiararli. Non entrano fra i ruoli obbligatori, o
  // ogni tema `theme-2` di oggi verrebbe rifiutato.
  it("non sono fra i ruoli obbligatori, e i ruoli obbligatori restano 154", () => {
    // 26 segni e carte, più i sei colori degli autori su ognuna delle due, la
    // scrivania del disegno, i sei segni della Live e dei Blocchi e i nove
    // colori del contenuto col loro fondo; poi il vassoio della barra e le
    // quattro ombre facoltative (il foglio, il foglio col fuoco, il rialzo,
    // ciò che si apre sopra tutto), i cinque colori del logo e i 26 ruoli
    // facoltativi della cornice (`CORNICE_ROLES`), e i 3 ruoli del disegno (T7).
    expect(OPTIONAL_ROLES.length).toBe(39 + 6 + 18 + 5 + 5 + 26 + 3);
    expect(roles().filter((role) => OPTIONAL_ROLES.includes(role))).toEqual([]);
    expect(roles()).toHaveLength(154);
  });

  it("ogni coppia facoltativa nomina due ruoli della serie, e almeno uno è facoltativo", () => {
    const declared = new Set([...roles(), ...OPTIONAL_ROLES]);
    for (const [ink, background] of THEME_2_OPTIONAL_PAIRS) {
      expect(declared.has(ink) && declared.has(background), `${ink} su ${background}`).toBe(true);
      expect(OPTIONAL_ROLES.includes(ink) || OPTIONAL_ROLES.includes(background), `${ink} su ${background}`).toBe(true);
    }
  });

  it.each(VARIANTS)("$light × $contrast: ogni ruolo c'è e ogni coppia regge", ({ light, contrast: level }) => {
    const values = palette(light, level);
    for (const role of OPTIONAL_ROLES) expect(values[role], role).toBeTruthy();
    const weak = THEME_2_OPTIONAL_PAIRS.map(
      ([ink, background, minimum, where]) => [where, contrast(values[ink]!, values[background]!), minimum] as const,
    ).filter(([, measured, minimum]) => measured < minimum);
    expect(weak.map(([where, measured]) => `${where}: ${measured.toFixed(2)}:1`)).toEqual([]);
  });

  it.each(LIGHTS)("%s: la carta di un file è bianca, anche di notte", (light) => {
    const values = palette(light, "normal");
    expect(values["paper-bg"]).toBe("#ffffff");
    expect(fromHex(values["paper-ink"]!).l).toBeLessThan(0.3);
  });
});

describe("i cinque livelli di elevazione", () => {
  const LEVELS = ["paper", "base", "chrome", "floating", "dialog"] as const;

  it.each(LIGHTS)("%s: ogni livello deriva superficie, filetto e ombra", (light) => {
    const values = palette(light, "normal");
    for (const level of LEVELS) {
      expect(values[`elevation-${level}-surface`], level).toBeDefined();
      expect(values[`elevation-${level}-border`], level).toBeDefined();
      expect(values[`elevation-${level}-shadow`], level).toBeDefined();
    }
  });

  it.each(LIGHTS)("%s: il flottante e il dialogo hanno ognuno la sua ombra", (light) => {
    // Un menu e una modale non stanno alla stessa altezza; il piano non ne ha.
    const values = palette(light, "normal");
    expect(values["elevation-base-shadow"]).toBe("none");
    expect(values["elevation-floating-shadow"]).not.toBe("none");
    expect(values["elevation-dialog-shadow"]).not.toBe("none");
    expect(values["elevation-floating-shadow"]).not.toBe(values["elevation-dialog-shadow"]);
  });
});

describe("il vocabolario cresce solo in modo additivo", () => {
  /// I ruoli che la ricetta dichiarava alla chiusura della §31.2. Non è una
  /// copia da tenere aggiornata: è un **lucchetto sul verso sbagliato**. Un
  /// ruolo nuovo si aggiunge in fondo e il presidio non se ne lamenta; un ruolo
  /// che sparisce o cambia nome diventa rosso, perché è la sola operazione che
  /// rompe ogni tema di terzi già scritto — e l'additività che la
  /// [0002](../../../docs/decisions/0180-compatibilita-wit-additiva.md) impone al
  /// contratto varrebbe meno di quella che ci si impone da soli.
  const ROLES_31_2 = [
    "space-1", "space-2", "space-3", "space-4", "space-5",
    "space-6", "space-7", "space-8", "space-9", "space-10",
    "radius-xs", "radius-sm", "radius-md", "radius-lg", "radius-pill",
    "font-ui", "font-mono",
    "text-xs", "text-sm", "text-base", "text-md", "text-lg", "text-xl",
    "weight-medium", "weight-bold", "leading-tight", "tracking-caps",
    "duration-fast", "duration-med", "duration-slow", "ease", "ease-out", "ease-in",
    "bg", "bg-chrome", "bg-elev", "bg-panel", "bg-input", "bg-hover", "bg-active",
    "overlay-hover", "border",
    "text", "muted",
    "accent", "accent-soft", "accent-contrast",
    "danger", "danger-wash", "danger-contrast",
    "warning", "warning-wash", "warning-contrast",
    "success", "success-wash", "success-contrast",
    "info", "info-wash", "info-contrast",
    "focus-ring", "focus-ring-width", "focus-ring-offset",
    "scrim", "shadow-sm", "shadow-md", "shadow-lg",
    "graph-node", "graph-node-active", "graph-node-hover",
    "doc-bg", "doc-active-line", "doc-selection", "doc-tooltip-bg",
    "doc-fill", "doc-fill-soft", "doc-rule", "doc-rule-soft", "doc-highlight",
    "doc-fg", "doc-link", "doc-heading", "doc-danger", "doc-gutter-fg", "doc-caret",
    "syn-keyword", "syn-name", "syn-function", "syn-literal", "syn-type",
    "syn-operator", "syn-comment", "syn-string", "syn-heading", "syn-invalid",
  ];

  it("nessun ruolo di allora è sparito o ha cambiato nome", () => {
    const currentRoles = new Set(roles());
    expect(
      ROLES_31_2.filter((r) => !currentRoles.has(r)),
      "un ruolo rinominato rompe ogni tema di terzi già scritto: si aggiunge il " +
        "nome nuovo e si tiene il vecchio, o si aspetta un freeze",
    ).toEqual([]);
  });

  it("e i nomi sono unici: nessun ruolo dichiarato due volte", () => {
    // Due voci con lo stesso nome darebbero un foglio in cui la seconda vince e
    // la prima è invisibile — e la ricetta direbbe una cosa che il CSS non fa.
    const roleNames = roles();
    const duplicates = roleNames.filter((n, i) => roleNames.indexOf(n) !== i);
    expect(duplicates).toEqual([]);
  });
});

describe("i colori di stato restano lontani dall'accento (D25)", () => {
  const STATUS = ["danger", "warning", "success", "info"] as const;
  /// Dieci tinte libere sulla ruota: due vicino al rosso (27) e all'ambra (70)
  /// dei segni, una sul «salvato» (155).
  const FREE_HUES = [0, 20, 40, 60, 95, 150, 180, 230, 290, 320] as const;
  const gap = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

  it("la serie è lo smeraldo, primo dei campioni, e la matita blu resta", () => {
    expect(DEFAULT_ACCENT_HUE).toBe(160);
    expect(ACCENT_SWATCHES[0]).toEqual({ id: "smeraldo", hue: 160 });
    expect(ACCENT_SWATCHES.find((s) => s.id === "matita-blu")?.hue).toBe(265);
  });

  it("statusHue sposta una tinta troppo vicina a 30°, dal lato dove stava, e lascia le altre", () => {
    expect(STATUS_HUE_GAP).toBe(30);
    expect(statusHue(155, 160)).toBe(130); // il salvato sotto lo smeraldo
    expect(statusHue(240, 265)).toBe(235); // l'informazione sotto la matita blu
    expect(statusHue(27, 160)).toBe(27);
    expect(statusHue(70, 160)).toBe(70);
    expect(statusHue(27, 40)).toBe(10); // una tinta libera vicina al rosso
    expect(statusHue(70, 60)).toBe(90); // e una vicina all'ambra
    expect(statusHue(10, 350)).toBe(20); // attraverso lo zero
    expect(statusHue(350, 10)).toBe(340);
    expect(statusHue(190, 160)).toBe(190); // a 30° esatti non si muove
  });

  it.each([...ACCENT_SWATCHES.map((s) => s.hue), ...FREE_HUES])("accento %i: ogni segno a 30° o più", (accent) => {
    for (const hue of [27, 25, 70, 75, 155, 240]) {
      expect(gap(statusHue(hue, accent), accent)).toBeGreaterThanOrEqual(STATUS_HUE_GAP);
    }
    // E nei colori che escono davvero, dove il gamut e gli otto bit possono
    // limare qualche grado.
    for (const { light, contrast } of VARIANTS) {
      const colors = palette(light, contrast, accent);
      const accentHue = fromHex(colors["accent"]!).h;
      for (const role of STATUS) {
        expect(gap(fromHex(colors[role]!).h, accentHue), `${role} in ${light} × ${contrast}`).toBeGreaterThanOrEqual(
          STATUS_HUE_GAP - 6,
        );
      }
    }
  });

  it("l'accento di serie non aggiunge un foglio di preferenze", () => {
    for (const { light, contrast } of VARIANTS) expect(accentPalette(light, contrast, DEFAULT_ACCENT_HUE)).toEqual({});
  });
});

describe("la cartella del logo segue la tinta e resta staccata dal fondo (D26)", () => {
  /// I valori attesi, misurati sul prototipo del piano (`script/logo-misure.mjs`).
  const MISURE = JSON.parse(misureLogo) as {
    tinte: { id: string; tinta: number; varianti: Record<string, { colori: Record<string, string> }> }[];
  };
  const FREE_HUES = [0, 20, 40, 60, 95, 150, 180, 230, 290, 320] as const;
  const UI: Readonly<Record<string, number>> = { normal: 3, high: 4.5 };
  const logoOf = (colors: Record<string, string>): Record<string, string> =>
    Object.fromEntries(LOGO_ROLES.map((role) => [role.replace(/^logo-/, ""), colors[role]!]));

  it("i ruoli sono cinque, facoltativi, e ogni foglio della serie li dichiara", () => {
    expect(LOGO_ROLES).toEqual([
      "logo-cartella",
      "logo-cartella-retro",
      "logo-cartella-ombra",
      "logo-foglio-1",
      "logo-foglio-2",
    ]);
    for (const role of LOGO_ROLES) expect(OPTIONAL_ROLES).toContain(role);
    for (const { light, contrast: level } of VARIANTS) {
      for (const role of LOGO_ROLES) expect(ON_DISK[light][level]).toContain(`--${role}: `);
    }
  });

  it("con 160 è il disegno dell'utente: Menta di notte, Smeraldo di giorno appena più scuro", () => {
    expect(logoOf(palette("dark", "normal"))).toEqual({
      cartella: "#89cca8",
      "cartella-retro": "#67ad88",
      "cartella-ombra": "#77b493",
      "foglio-1": "#006e46",
      "foglio-2": "#238b8b",
    });
    expect(palette("light", "normal")["logo-cartella"]).toBe("#37996c");
    expect(palette("light", "high")["logo-cartella"]).toBe("#077b50");
  });

  it.each(ACCENT_SWATCHES.map((swatch) => [swatch.id, swatch.hue] as const))(
    "%s: i colori sono quelli misurati nel piano",
    (id, hue) => {
      const expected = MISURE.tinte.find((tinta) => tinta.id === id);
      expect(expected?.tinta).toBe(hue);
      for (const { light, contrast: level } of VARIANTS) {
        expect(logoOf(palette(light, level, hue)), `${light} × ${level}`).toEqual(
          expected!.varianti[`${light}-${level}`]!.colori,
        );
      }
    },
  );

  it.each([...ACCENT_SWATCHES.map((s) => s.hue), ...FREE_HUES])(
    "tinta %i: la cartella e il retro reggono la soglia dei confini sui due fondi del logo",
    (hue) => {
      for (const { light, contrast: level } of VARIANTS) {
        const colors = palette(light, level, hue);
        for (const role of ["logo-cartella", "logo-cartella-retro"]) {
          for (const background of ["bg", "bg-elev"]) {
            const ratio = contrast(colors[role]!, colors[background]!);
            expect(ratio, `--${role} su --${background}, ${light} × ${level}`).toBeGreaterThanOrEqual(UI[level]!);
          }
        }
      }
    },
  );

  it("un accento quasi grigio fa una cartella quasi grigia, non verde", () => {
    const grey = logoColors("light", "normal", 160, ["#eeeeee", "#ffffff"], 0.01 / 0.08);
    for (const role of LOGO_ROLES) expect(fromHex(grey[role]).c, role).toBeLessThan(0.02);
    expect(contrast(grey["logo-cartella"], "#eeeeee")).toBeGreaterThanOrEqual(3);
  });
});

describe("i 26 ruoli facoltativi e le ombre della cornice (T1)", () => {
  it("CORNICE_ROLES sono 26, tutti facoltativi, e ogni foglio li dichiara", () => {
    expect(CORNICE_ROLES).toHaveLength(26);
    for (const role of CORNICE_ROLES) {
      expect(OPTIONAL_ROLES, role).toContain(role);
      expect(roles(), role).not.toContain(role);
    }
    for (const { light, contrast: level } of VARIANTS) {
      for (const role of CORNICE_ROLES) expect(ON_DISK[light][level]).toContain(`--${role}: `);
    }
  });

  it("nelle due luci i 26 ruoli coincidono coi valori del prototipo", () => {
    const pick = (values: Record<string, string>) =>
      Object.fromEntries(CORNICE_ROLES.map((role) => [role, values[role]]));

    expect(pick(palette("light", "normal"))).toEqual({
      page: "#f3f7f4",
      chip: "#ffffff",
      sel: "rgb(0 110 70 / 10%)",
      block: "rgb(0 110 70 / 4.5%)",
      slip: "#dde9e2",
      ins: "#007249",
      del: "#c80c19",
      "ins-wash": "rgb(0 114 73 / 10%)",
      "del-wash": "rgb(200 12 25 / 8%)",
      "chg-wash": "rgb(144 89 0 / 10%)",
      "ink-bg": "#1b2620",
      "ink-fg": "#eef3f0",
      "ink-accent": "#8fe0b5",
      "ink-muted": "#afb6b2",
      "ink-warning": "#f0b357",
      "ink-danger": "#ff8f86",
      g1: "#007331",
      g2: "#0065b1",
      g3: "#984b00",
      g4: "#7847a6",
      g5: "#9e366f",
      g6: "#84573e",
      g7: "#5d6b00",
      g8: "#1f6f73",
      "check-a": "#e6ebe7",
      "check-b": "#ffffff",
    });

    expect(pick(palette("dark", "normal"))).toEqual({
      page: "#050b07",
      chip: "#17221b",
      sel: "rgb(83 196 142 / 15%)",
      block: "rgb(83 196 142 / 6%)",
      slip: "#0d1c13",
      ins: "#53c48e",
      del: "#ff7b74",
      "ins-wash": "rgb(83 196 142 / 14%)",
      "del-wash": "rgb(255 123 116 / 12%)",
      "chg-wash": "rgb(238 177 84 / 14%)",
      "ink-bg": "#e9efeb",
      "ink-fg": "#142019",
      "ink-accent": "#006e46",
      "ink-muted": "#545e58",
      "ink-warning": "#7d4d00",
      "ink-danger": "#b0111a",
      g1: "#7fc48e",
      g2: "#78b6f6",
      g3: "#ec9c63",
      g4: "#c29feb",
      g5: "#e793bb",
      g6: "#cda894",
      g7: "#c2cb72",
      g8: "#7fcdd1",
      "check-a": "#2a332d",
      "check-b": "#1b221e",
    });
  });

  it("l'ombra del foglio porta l'anello del prototipo e soli strati netti senza sfocatura", () => {
    for (const light of LIGHTS) {
      const normal = palette(light, "normal")["shadow-sheet"]!;
      const high = palette(light, "high")["shadow-sheet"]!;
      expect(high).toBe(normal);
      const layers = normal.split(", ");
      expect(layers[0]).toBe(
        light === "light" ? "0 0 0 1px rgb(20 44 30 / 4.5%)" : "0 0 0 1px rgb(255 255 255 / 4%)",
      );
      // Ogni strato dopo l'anello è netto (`0 <y>px 0 <spread>px rgb(...)`), mai sfocato.
      expect(layers.length).toBeGreaterThan(5);
      for (const layer of layers.slice(1)) {
        expect(layer).toMatch(/^0 \d+px 0 -?\d+(?:\.\d+)?px rgb\(/);
        expect(layer).toContain(light === "light" ? "rgb(20 44 30 / " : "rgb(0 0 0 / ");
      }
    }
  });
});
