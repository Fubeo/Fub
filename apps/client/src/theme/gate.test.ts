// @vitest-environment happy-dom
//
// **Il cancello dei temi** (§29.2, §29.3): un fascio si monta solo se passa
// ogni cancello, e un rifiuto lascia il tema precedente attivo e si dice
// come Trouble, non come console.warn.
//
// Il caricatore (`theme/loader.ts`) valida l'intero fascio — manifest, foglio,
// pelle, asset — e solo a cancello verde sostituisce i due strati in una sola
// commit atomica (`replaceTheme`). I motivi di rifiuto sono una lista: nessun
// cancello accorcia il report del successivo, e ognuno nomina ciò che è
// sbagliato — il ruolo mancante, l'hook sconosciuto, la coppia di contrasto
// caduta sotto la soglia AA.
//
// I fogli qui sotto sono quelli veri di serie (`?raw`), mutati da una riga:
// è il dogfooding del contratto — la serie passa dallo stesso cancello di
// un tema di terzi — e una mutazione mirata fa cadere **un** cancello solo,
// senza dover riscrivere a mano l'inventario dei ruoli obbligatori.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearHistory, recentNotices, type ThemeTrouble } from "../ui/notify";
import sheetLight from "./scrittoio/sheet-light.css?raw";
import sheetDark from "./scrittoio/sheet-dark.css?raw";
import sheetLightHigh from "./scrittoio/sheet-light-high.css?raw";
import sheetDarkHigh from "./scrittoio/sheet-dark-high.css?raw";
import skin from "./scrittoio/skin.css?raw";
import benchManifest from "../../theme/author/sample/manifest.json";
import benchSheet from "../../theme/author/sample/sheet-light.css?raw";
import benchSkin from "../../theme/author/sample/skin.css?raw";
import {
  count,
  declareThemeProfile,
  mountedCss,
  mountThemeBundle,
  themeProfile,
  validateThemeBundle,
  type ThemeBundleManifest,
  type ThemeMountResult,
} from "./loader";
import { SCRITTOIO_SERIES } from "./scrittoio/series";
import { declareThemeSeries } from "./theme";

const SERIES_MANIFEST: ThemeBundleManifest = SCRITTOIO_SERIES.manifest;

function bundle(sheet: string, skinText?: string) {
  return { manifest: SERIES_MANIFEST, sheet, skin: skinText, assets: {} };
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.adoptedStyleSheets = [];
});

describe("il cancello monta solo ciò che è valido", () => {
  it("il tema banco non-serie passa dalla stessa porta", () => {
    const result = mountThemeBundle(
      { manifest: benchManifest, sheet: benchSheet, skin: benchSkin, assets: {} },
      "light",
    );

    expect(result.mounted).toBe(true);
    expect(mountedCss("foglio")).toBe(benchSheet);
  });

  it("un tema valido monta foglio e pelle in una sola commit", () => {
    const result = mountThemeBundle(bundle(sheetLight, skin), "light");

    expect(result.mounted).toBe(true);
    expect(count("foglio")).toBe(1);
    expect(count("pelle")).toBe(1);
    expect(mountedCss("foglio")).toBe(sheetLight);
    expect(mountedCss("pelle")).toBe(skin);
  });

  it("due mount consecutivi lasciano un solo foglio e una sola pelle", () => {
    // Il montaggio è per sostituzione anche attraverso il cancello: il primo
    // fascio cede il posto al secondo, e nessun canale ne accatasta due.
    mountThemeBundle(bundle(sheetLight, skin), "light");
    expect(count("foglio")).toBe(1);
    expect(count("pelle")).toBe(1);

    mountThemeBundle(bundle(sheetDark, skin), "dark");

    expect(count("foglio"), "il secondo mount sostituisce, non accatasta").toBe(1);
    expect(count("pelle")).toBe(1);
    expect(mountedCss("foglio")).toBe(sheetDark);
  });

  it("la serie passa dal validatore in tutte e quattro le varianti", () => {
    // Dogfooding: i fogli di serie non sono codificati nell'app — passano dal
    // cancello come un tema di terzi, e questo banco lo dice a ogni variante.
    for (const [light, sheet] of [
      ["light", sheetLight],
      ["dark", sheetDark],
      ["light", sheetLightHigh],
      ["dark", sheetDarkHigh],
    ] as const) {
      const reasons = validateThemeBundle(bundle(sheet, skin), light);
      expect(reasons, `${light} deve passare il cancello senza motivi`).toEqual([]);
    }
  });

  it("la stessa pelle ricontrollata vale per il profilo in vigore, non per quello di prima", () => {
    // Il controllo di una pelle si ricorda (la serie è lunga), ma soltanto a
    // parità di testo, profilo e spazio degli asset.
    expect(validateThemeBundle(bundle(sheetLight, skin), "light")).toEqual([]);
    const restore = declareThemeProfile({ ...themeProfile(), hooks: themeProfile().hooks.filter((hook) => hook !== "context-menu") });
    try {
      const reasons = validateThemeBundle(bundle(sheetLight, skin), "light");
      expect(reasons.some((reason) => reason.startsWith("pelle:") && reason.includes(".context-menu")), reasons.join("\n")).toBe(true);
    } finally {
      restore();
    }
    expect(validateThemeBundle(bundle(sheetLight, skin), "light")).toEqual([]);
    // Un'altra stringa con lo stesso testo prende lo stesso esito.
    expect(validateThemeBundle(bundle(sheetLight, `${skin} `.trimEnd()), "light")).toEqual([]);
  });
});

describe("un rifiuto nomina la ragione, lascia il tema precedente e si dice come Trouble", () => {
  function rejected(
    sheet: string,
    report: (trouble: ThemeTrouble) => void,
    light: "light" | "dark" = "light",
  ): ThemeMountResult {
    return mountThemeBundle(bundle(sheet, skin), light, report);
  }

  it("un ruolo mancante rifiuta nominandolo, e lascia lo stato intatto", () => {
    const sheet = sheetLight.replace(/--muted: [^;]+;/, "");
    const troubles: ThemeTrouble[] = [];
    const report = (trouble: ThemeTrouble) => troubles.push(trouble);

    const result = rejected(sheet, report);

    expect(result.mounted).toBe(false);
    expect(troubles).toHaveLength(1);
    expect(troubles[0].theme).toBe("Scrittoio");
    expect(troubles[0].reasons.join("\n")).toContain("ruolo --muted mancante");
    expect(count("foglio"), "un foglio rifiutato non si monta").toBe(0);
    expect(count("pelle"), "la pelle del fascio rifiutato non si monta").toBe(0);
  });

  it("un hook fuori dal vocabolario rifiuta nominandolo", () => {
    const sheet = `${sheetLight}\n.ui-estraneo { color: var(--text); }`;
    const troubles: ThemeTrouble[] = [];

    const result = rejected(sheet, (trouble) => troubles.push(trouble));

    expect(result.mounted).toBe(false);
    expect(troubles[0].reasons.join("\n")).toContain("hook .ui-estraneo non dichiarato");
  });

  it("una pelle che veste le celle del foglio di calcolo rifiuta, e il tema precedente resta", () => {
    const troubles: ThemeTrouble[] = [];
    const result = mountThemeBundle(bundle(sheetLight, `${skin}\n.grid-cell { background-color: var(--sheet); }`), "light", (trouble) =>
      troubles.push(trouble),
    );

    expect(result.mounted).toBe(false);
    expect(troubles[0].reasons.join("\n")).toContain("pelle: content-look");
    expect(troubles[0].reasons.join("\n")).toContain(".look-tema .grid-cell");
    expect(mountedCss("pelle")).toBeNull();
  });

  it("un contrasto caduto sotto la soglia AA rifiuta nominando la coppia", () => {
    // `--muted` torna quasi del colore del fondo: la coppia `--muted` su
    // `--bg` (il corpo dell'app) scende sotto 4.5:1 e il cancello lo dice.
    const sheet = sheetLight.replace(/--muted: [^;]+;/, "--muted: #d4d4da;");
    const troubles: ThemeTrouble[] = [];

    const result = rejected(sheet, (trouble) => troubles.push(trouble));

    expect(result.mounted).toBe(false);
    expect(troubles[0].reasons.join("\n")).toContain("contrasto: --muted su --bg");
  });

  it("il contrasto si conta anche senza l'ultimo punto e virgola, e sotto ogni condizione", () => {
    const why = (sheet: string) => validateThemeBundle(bundle(sheet), "light").join("\n");
    expect(why(sheetLight)).not.toContain("contrasto:");
    // L'ultima dichiarazione di una regola può non avere il «;».
    expect(why(`${sheetLight}\n:root { --muted: #d4d4da }`)).toContain("contrasto: --muted su --bg");
    // Un foglio che si legge solo dentro un `@media` non è leggibile, e viceversa.
    const muted = /--muted: ([^;]+);/.exec(sheetLight)![1]!;
    const faint = sheetLight.replace(/--muted: [^;]+;/, "--muted: #d4d4da;");
    expect(why(`${faint}\n@media (max-width: 1px) { :root { --muted: ${muted}; } }`)).toContain("contrasto: --muted su --bg");
    expect(why(`${sheetLight}\n@media (min-width: 1px) { :root { --muted: #d4d4da; } }`)).toContain("contrasto: --muted su --bg");
    // Un canale che non è un numero non passa per leggibile.
    expect(why(sheetLight.replace(/--muted: [^;]+;/, "--muted: rgb(1.2.3, 0, 0);"))).toContain("--muted su --bg non misurabile");
  });

  it("il contrasto segue le condizioni e i selettori come il browser", () => {
    const why = (sheet: string) => validateThemeBundle(bundle(sheet), "light").join("\n");
    const low = "contrasto: --muted su --bg";
    const faint = ":root { --muted: #d4d4da; }";
    // Coi colori forzati dal sistema il foglio non decide; ma solo se la
    // condizione li chiede in ogni alternativa.
    expect(why(`${sheetLight}\n@media (forced-colors: active) { ${faint} }`)).not.toContain(low);
    expect(why(`${sheetLight}\n@media screen and (forced-colors: active) { ${faint} }`)).not.toContain(low);
    expect(why(`${sheetLight}\n@media (forced-colors: active), (min-width: 1px) { ${faint} }`)).toContain(low);
    expect(why(`${sheetLight}\n@media (forced-colors: active) or (min-width: 1px) { ${faint} }`)).toContain(low);
    expect(why(`${sheetLight}\n@media not (forced-colors: active) { ${faint} }`)).toContain(low);
    // Una condizione dentro un'altra ha sotto anche i valori di quella.
    const muted = /--muted: ([^;]+);/.exec(sheetLight)![1]!;
    const nested = `${sheetLight}\n@media (min-width: 1px) { :root { --bg: #101418; --muted: #d4d4da; } @media (min-width: 2px) { :root { --muted: ${muted}; } } }`;
    expect(why(nested)).toContain(low);
    // Vince il selettore più specifico, non l'ultimo; poi `!important`.
    expect(why(`:root:root { --muted: #d4d4da; }\n${sheetLight}`)).toContain(low);
    expect(why(`:root:root { --muted: #d4d4da; }\n${sheetLight}\n:root { --muted: ${muted} !important; }`)).not.toContain(low);
    // Un valore buono solo per una parte dell'app non salva il resto.
    expect(why(`${sheetLight}\n${faint}\n:root[data-prova] { --muted: ${muted}; }`)).toContain(low);
    expect(why(`${sheetLight}\n:root[data-prova] { --muted: #d4d4da; }`)).toContain(low);
  });

  it("un ruolo dichiarato solo sotto una condizione manca", () => {
    const sheet = sheetLight.replace(/--muted: [^;]+;/, "");
    const why = validateThemeBundle(bundle(`${sheet}\n@media (max-width: 1px) { :root { --muted: #57625b; } }`), "light").join("\n");
    expect(why).toContain("ruolo --muted mancante");
  });

  it("un colore che il browser butta non si dà per leggibile", () => {
    const why = (value: string) => validateThemeBundle(bundle(sheetLight.replace(/--muted: [^;]+;/, `--muted: ${value};`)), "light").join("\n");
    for (const value of ["rgb(0., 0., 0.)", "rgb(0,,0,0)", "rgb(0 0, 0)", "rgb(0, 0, 0 / 1)"]) {
      expect(why(value), value).toContain("--muted su --bg non misurabile");
    }
    for (const value of ["rgb(0, 0, 0)", "rgb(0 0 0)", "rgba(0, 0, 0, 1)", "rgb(0 0 0 / 100%)", "rgb(.5 1.5 0)"]) {
      expect(why(value), value).not.toContain("--muted su --bg");
    }
  });

  it("un rifiuto lascia attivo il tema precedente, strato per strato", () => {
    // Il fascio nuovo è rifiutato: foglio e pelle restano quelli del fascio
    // precedente — la sostituzione avviene solo a cancello verde.
    const first = mountThemeBundle(bundle(sheetLight, skin), "light");
    expect(first.mounted).toBe(true);

    const sheet = sheetLight.replace(/--muted: [^;]+;/, "");
    const second = rejected(sheet, () => {});

    expect(second.mounted).toBe(false);
    expect(count("foglio")).toBe(1);
    expect(count("pelle")).toBe(1);
    expect(mountedCss("foglio")).toBe(sheetLight);
    expect(mountedCss("pelle")).toBe(skin);
  });

  it("un rifiuto è un Trouble via notify, e non un console.warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      clearHistory();
      const sheet = sheetLight.replace(/--muted: [^;]+;/, "");
      const result = mountThemeBundle(bundle(sheet, skin), "light");

      expect(result.mounted).toBe(false);
      expect(warn, "il cancello non parla per console").not.toHaveBeenCalled();
      const notice = recentNotices()[0];
      expect(notice).toBeDefined();
      expect(notice.text).toContain("Tema «Scrittoio» rifiutato");
      expect(notice.text).toContain("ruolo --muted mancante");
      expect(notice.tone).toBe("guasto");
    } finally {
      warn.mockRestore();
    }
  });
});
describe("il cancello trasporta davvero gli asset e legge il moto dichiarato", () => {
  it("materializza gli asset IPC in URL dati, senza lasciare theme:// fantasma", () => {
    const asset = "theme://fub.serie/icon.png";
    const result = mountThemeBundle(
      {
        manifest: SERIES_MANIFEST,
        sheet: sheetLight,
        skin: `${skin}\n/* url("${asset}") */\n.shell-tooltip { content: "url(${asset})"; background-image: url("${asset}"); }`,
        assets: { [asset]: [1, 2, 3] },
      },
      "light",
    );

    expect(result.mounted).toBe(true);
    const mounted = mountedCss("pelle") ?? "";
    expect(mounted).toContain("data:image/png;base64,AQID");
    expect(mounted).toContain(`content: "url(${asset})"`);
    expect(mounted).toContain(`/* url("${asset}") */`);
    expect(mounted).not.toContain(`background-image: url("${asset}")`);
  });
  it("materializza le candidate image-set e i nomi url con escape, senza toccare commenti e content", () => {
    const quoted = "theme://fub.serie/quoted.svg";
    const escaped = "theme://fub.serie/escaped.png";
    const source = [
      skin,
      `.brand-mark {
        background-image: image-set( "${quoted}" 1x, u\\72 l( "${escaped}" ) 2x);
        content: "url(${quoted})";
      }`,
      `/* image-set("${quoted}" 1x) */`,
    ].join("\n");
    const result = mountThemeBundle(
      {
        manifest: SERIES_MANIFEST,
        sheet: sheetLight,
        skin: source,
        assets: {
          [quoted]: [1, 2, 3],
          [escaped]: [4, 5, 6],
        },
      },
      "light",
    );

    expect(result.mounted).toBe(true);
    const mounted = mountedCss("pelle") ?? "";
    expect(mounted).toContain(
      `background-image: image-set( "data:image/svg+xml;base64,AQID" 1x, u\\72 l( "data:image/png;base64,BAUG" ) 2x);`,
    );
    expect(mounted).toContain(`content: "url(${quoted})";`);
    expect(mounted).toContain(`/* image-set("${quoted}" 1x) */`);
  });


  it("la pelle vuota rifiuta chi non eredita, non chi eredita dalla serie", () => {
    // Per un tema con `extends` la pelle assente è il caso normale: lo veste
    // la serie, che resta montata sotto di lui (ADR 0240).
    expect(validateThemeBundle(bundle(sheetLight, " "), "light")).toContain("fascio: pelle vuota");
    const inheriting = { ...SERIES_MANIFEST, id: "acme.carta", asset_namespace: "theme://acme.carta/", extends: "fub.serie" };
    expect(
      validateThemeBundle({ ...bundle(sheetLight, " "), manifest: inheriting, inherited: { skin } }, "light"),
    ).toEqual([]);
  });

  it("rifiuta un moto malformato invece di inventarlo", () => {
    const manifest = { ...SERIES_MANIFEST, motion: ["opacity", "filter"] };
    const reasons = validateThemeBundle(
      { ...bundle(sheetLight, skin), manifest },
      "light",
    );

    expect(reasons.join("\n")).toContain("moto");
  });
});

describe("la pelle della serie nella versione costruita", () => {
  // Una serie da banco la cui pelle il cancello rifiuterebbe: così si vede chi
  // la convalida e chi no, senza spiare il validatore.
  const strayHook = "\n.ui-estraneo { color: var(--text); }";

  it("costruita, la pelle della serie dichiarata non si riconvalida; ogni altra sì", () => {
    vi.stubEnv("PROD", true);
    const restore = declareThemeSeries({ ...SCRITTOIO_SERIES, skin: `${skin}${strayHook}` });
    try {
      const seriesSkin = `${skin}${strayHook}`;
      expect(validateThemeBundle(bundle(sheetLight, seriesSkin), "light")).toEqual([]);
      // La stessa pelle portata da un tema con un altro spazio degli asset è sua.
      const foreign = { ...bundle(sheetLight, seriesSkin), manifest: { ...SERIES_MANIFEST, asset_namespace: "altro" } };
      expect(validateThemeBundle(foreign, "light").join("\n")).toContain("hook .ui-estraneo non dichiarato");
      // Un testo diverso, anche di un solo carattere, si convalida da capo.
      expect(validateThemeBundle(bundle(sheetLight, `${seriesSkin} `), "light").join("\n"))
        .toContain("hook .ui-estraneo non dichiarato");
    } finally {
      restore();
      vi.unstubAllEnvs();
    }
  });

  it("tornata la serie di prima, la sua pelle non è più fidata", () => {
    vi.stubEnv("PROD", true);
    const seriesSkin = `${skin}${strayHook}`;
    declareThemeSeries({ ...SCRITTOIO_SERIES, skin: seriesSkin })();
    try {
      expect(validateThemeBundle(bundle(sheetLight, seriesSkin), "light").join("\n"))
        .toContain("hook .ui-estraneo non dichiarato");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("in sviluppo la pelle della serie si convalida come ogni altra", () => {
    const restore = declareThemeSeries({ ...SCRITTOIO_SERIES, skin: `${skin}${strayHook}` });
    try {
      expect(validateThemeBundle(bundle(sheetLight, `${skin}${strayHook}`), "light").join("\n"))
        .toContain("hook .ui-estraneo non dichiarato");
    } finally {
      restore();
    }
  });
});
