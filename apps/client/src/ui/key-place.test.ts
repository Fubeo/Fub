// Maiusc e una cifra, coi tasti come li manda il browser vero: `key` è il segno
// che la tastiera scrive, `code` il tasto fisico.
import { afterEach, describe, expect, it, vi } from "vitest";
import { RICH_CHORDS } from "../editors/documenti/bar/chords";
import {
  advance,
  findByChord,
  matchesBinding,
  registerShellCommand,
  resetShellCommands,
  type CommandEntry,
  type KeyChord,
} from "./commands";
import { conflictMessage, conflicts, keybindingIssues, shadowedPrefixes } from "./key-conflicts";

vi.mock("../host/query", () => ({ settings: async () => [] }));
vi.mock("../state/components", () => ({ components: () => null }));

function entry(id: string, binding: string): CommandEntry {
  return { id, title: id, description: "", layer: "global", binding, declared: binding, spec: null, run: () => {} };
}

/// Ctrl+Maiusc e un tasto, salvo ciò che `mods` cambia.
function press(key: string, code: string, mods: Partial<KeyChord> = {}): KeyChord {
  return { key, code, ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, ...mods };
}

/// Che cosa scrive Maiusc sulle cifre, da 0 a 9.
const SHIFTED = { americana: ")!@#$%^&*(", italiana: "=!\"£$%&/()", francese: "0123456789" };

const run = (entries: CommandEntry[], e: KeyChord): string | null => {
  const result = advance(entries, null, e, "other");
  return result.type === "esegue" ? result.entry.id : null;
};

afterEach(() => resetShellCommands());

describe("Maiusc e una cifra coi tasti veri", () => {
  it.each(Object.entries(SHIFTED))("ogni cifra risponde sulla tastiera %s", (_name, signs) => {
    for (let digit = 0; digit <= 9; digit++) {
      const e = press(signs[digit]!, `Digit${digit}`);
      const binding = `Mod-Shift-${digit}`;
      expect(matchesBinding(e, binding, "other"), `${binding} con «${e.key}»`).toBe(true);
      expect(run([entry("cifra", binding)], e)).toBe("cifra");
      expect(findByChord([entry("cifra", binding)], e)?.id).toBe("cifra");
      // E nessun'altra cifra.
      expect(matchesBinding(e, `Mod-Shift-${(digit + 1) % 10}`, "other")).toBe(false);
    }
  });

  it("le liste di un documento Word: Ctrl+Maiusc+8 e Ctrl+Maiusc+7", () => {
    for (const e of [press("*", "Digit8"), press("(", "Digit8")]) {
      expect(matchesBinding(e, RICH_CHORDS["markdown.list.bullet"]!, "other")).toBe(true);
    }
    for (const e of [press("&", "Digit7"), press("/", "Digit7")]) {
      expect(matchesBinding(e, RICH_CHORDS["markdown.list.ordered"]!, "other")).toBe(true);
    }
  });

  it("gli altri modificatori contano, e Maiusc ci vuole", () => {
    expect(matchesBinding(press("*", "Digit8", { altKey: true }), "Mod-Shift-8", "other")).toBe(false);
    expect(matchesBinding(press("*", "Digit8", { ctrlKey: false }), "Mod-Shift-8", "other")).toBe(false);
    expect(matchesBinding(press("*", "Digit8"), "Mod-8", "other")).toBe(false);
    expect(matchesBinding(press("8", "Digit8", { shiftKey: false }), "Mod-Shift-8", "other")).toBe(false);
    // La tastiera francese scrive «_» sul tasto 8 senza Maiusc: resta «_».
    expect(matchesBinding(press("_", "Digit8", { shiftKey: false }), "Mod-Shift-8", "other")).toBe(false);
  });

  it("il tastierino e una lettera restano com'erano", () => {
    expect(matchesBinding(press("ArrowUp", "Numpad8"), "Mod-Shift-8", "other")).toBe(false);
    expect(matchesBinding(press("8", "Numpad8"), "Mod-Shift-8", "other")).toBe(true);
    expect(matchesBinding(press("*", "NumpadMultiply"), "Mod-Shift-8", "other")).toBe(false);
  });

  it("con AltGr il tasto scrive un carattere e non è una scorciatoia", () => {
    const e = press("™", "Digit8", { altKey: true, getModifierState: (name) => name === "AltGraph" });
    expect(matchesBinding(e, "Mod-Alt-Shift-8", "other")).toBe(false);
  });

  it("anche come secondo tasto di una sequenza", () => {
    const entries = [entry("lista", "Mod-k Shift-8")];
    const first = advance(entries, null, press("k", "KeyK", { shiftKey: false }), "other");
    const waiting = first.type === "attende" ? first.waiting : null;
    expect(advance(entries, waiting, press("(", "Digit8", { ctrlKey: false }), "other").type).toBe("esegue");
  });

  it("una sequenza che comincia con la cifra va avanti, e l'attesa si legge com'è scritta", () => {
    const entries = [entry("lista", "Mod-Shift-8 d")];
    const first = advance(entries, null, press("(", "Digit8"), "other");
    expect(first.type === "attende" && first.waiting.label).toBe("Mod-Shift-8");
    const waiting = first.type === "attende" ? first.waiting : null;
    expect(advance(entries, waiting, press("d", "KeyD", { ctrlKey: false, shiftKey: false }), "other").type).toBe("esegue");
  });
});

describe("il segno vince sulla cifra del tasto", () => {
  const italianSlash = press("/", "Digit7");
  const slash = entry("cerca", "Mod-/");
  const seven = entry("numerato", "Mod-Shift-7");

  it("Ctrl+/ italiano, che si batte Ctrl+Maiusc+7, resta di Ctrl+/ in qualunque ordine", () => {
    expect(run([slash, seven], italianSlash)).toBe("cerca");
    expect(run([seven, slash], italianSlash)).toBe("cerca");
    expect(findByChord([seven, slash], italianSlash)?.id).toBe("cerca");
    // Sulla tastiera americana i due tasti sono due.
    expect(run([seven, slash], press("&", "Digit7"))).toBe("numerato");
    expect(run([seven, slash], press("/", "Slash", { shiftKey: false }))).toBe("cerca");
  });

  it("«=» italiano è Maiusc+0, e resta dello zoom", () => {
    expect(run([entry("zero", "Mod-Shift-0"), entry("zoom", "Mod-=")], press("=", "Digit0"))).toBe("zoom");
  });

  it("chi scrive Maiusc e il segno vince su chi scrive il segno solo", () => {
    expect(run([slash, entry("maiusc", "Mod-Shift-/")], italianSlash)).toBe("maiusc");
  });

  it("una lettera accentata non è un segno: con Maiusc è un altro accordo", () => {
    expect(run([entry("a", "Mod-ä")], press("Ä", "Quote"))).toBeNull();
  });

  it("una superficie lascia il tasto al comando della shell che vuole quel segno", () => {
    expect(matchesBinding(italianSlash, "Mod-Shift-7", "other")).toBe(true);
    // Una scorciatoia di serie col segno: qui «dividi a destra», che un layout può avere su una cifra.
    registerShellCommand({ id: "shell.pane.split.right", title: "commands.conflict", description: "commands.conflict", layer: "global", run: () => {} });
    expect(matchesBinding(press("\\", "Digit7"), "Mod-Shift-7", "other")).toBe(false);
    expect(matchesBinding(italianSlash, "Mod-Shift-7", "other")).toBe(true);
  });

  it("senza il posto conta solo il segno", () => {
    expect(matchesBinding(press("(", "Digit8"), "Mod-Shift-8", "other", false)).toBe(false);
  });
});

describe("Maiusc e il tasto di «=» e «+»", () => {
  const zoom = entry("zoom", "Mod-=");
  const zoomPlus = entry("zoom", "Mod-+");
  const sup = entry("apice", "Mod-Shift-=");
  const american = press("+", "Equal");

  it("l'americana, che lì scrive «+», è Ctrl+Maiusc+= se qualcuno lo vuole", () => {
    expect(matchesBinding(american, RICH_CHORDS["rich.superscript"]!, "other")).toBe(true);
    for (const entries of [[zoom, sup], [sup, zoom], [zoomPlus, sup]]) {
      expect(run(entries, american)).toBe("apice");
      expect(findByChord(entries, american)?.id).toBe("apice");
    }
    // Senza Maiusc è «=», e l'apice non c'entra.
    const plain = press("=", "Equal", { shiftKey: false });
    expect(run([sup, zoom], plain)).toBe("zoom");
    expect(matchesBinding(plain, RICH_CHORDS["rich.superscript"]!, "other")).toBe(false);
  });

  it("vince sullo zoom della shell anche in una superficie", () => {
    registerShellCommand({ id: "shell.zoom.in", title: "commands.conflict", description: "commands.conflict", layer: "global", run: () => {} });
    expect(matchesBinding(american, "Mod-Shift-=", "other")).toBe(true);
  });

  it("se nessuno lo vuole resta il «+» dello zoom", () => {
    expect(run([zoom], american)).toBe("zoom");
    expect(run([zoomPlus], american)).toBe("zoom");
    expect(findByChord([zoom], american)?.id).toBe("zoom");
    expect(matchesBinding(american, "Mod-=", "other")).toBe(true);
  });

  it("l'italiana resta com'era: «+» ha un tasto suo, «=» è Maiusc+0", () => {
    const plus = press("+", "BracketRight", { shiftKey: false });
    expect(run([sup, zoom], plus)).toBe("zoom");
    expect(matchesBinding(plus, "Mod-Shift-=", "other")).toBe(false);
    const equal = press("=", "Digit0");
    expect(run([zoom, sup], equal)).toBe("apice");
    expect(run([zoom], equal)).toBe("zoom");
  });

  it("il «+» del tastierino e chi non guarda il posto restano com'erano", () => {
    expect(run([sup, zoom], press("+", "NumpadAdd"))).toBe("zoom");
    expect(matchesBinding(american, "Mod-Shift-=", "other", false)).toBe(false);
  });
});

describe("i conflitti di due scorciatoie che si battono uguali", () => {
  const ids = (groups: CommandEntry[][]) => groups.map((group) => group.map((one) => one.id).sort());

  it("la cifra con Maiusc e il segno che ci sta sopra, italiano o americano", () => {
    for (const sign of ["Mod-/", "Mod-&", "Mod-Shift-/", "Ctrl-/"]) {
      const pair = [entry("segno", sign), entry("cifra", "Mod-Shift-7")];
      expect(ids(conflicts(pair)), sign).toEqual([["cifra", "segno"]]);
      expect(keybindingIssues(pair).map((issue) => issue.type), sign).toEqual(["collision"]);
      expect(conflictMessage(pair)).toContain("cifra");
    }
  });

  it("due segni di tastiere diverse sullo stesso tasto non si contendono niente", () => {
    // «/» italiano e «&» americano stanno tutti e due sul 7.
    expect(conflicts([entry("a", "Mod-/"), entry("b", "Mod-&")])).toEqual([]);
    expect(conflicts([entry("a", "Mod-7"), entry("b", "Mod-Shift-7")])).toEqual([]);
    expect(conflicts([entry("a", "Mod-/"), entry("b", "Mod-Shift-8")])).toEqual([]);
  });

  it("lo stesso conflitto si dice una volta sola", () => {
    expect(conflicts([entry("a", "Mod-Shift-8"), entry("b", "Shift-Mod-8")])).toHaveLength(1);
    expect(conflicts([entry("a", "Mod-/ || Mod-Shift-7")])).toEqual([]);
  });

  it("anche il prefisso di una sequenza", () => {
    const [found] = shadowedPrefixes([entry("corta", "Mod-/"), entry("lunga", "Mod-Shift-7 d")]);
    expect(found?.short.id).toBe("corta");
    expect(found?.long.map((one) => one.id)).toEqual(["lunga"]);
  });
});
