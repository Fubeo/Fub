import { describe, expect, it } from "vitest";
import { IT } from "../i18n/catalog";
import { SETTINGS_WITH_THEIR_OWN_GESTURE } from "../ui/shell-ids.generated";
import { SETTINGS_KEYS } from "./settings-keys.generated";
import {
  fallbackPage,
  placeOf,
  SETTINGS_GROUPS,
  SETTINGS_PAGES,
  UNPLACED,
  type ItemForm,
} from "./settings-layout";

const MANAGED_ELSEWHERE = new Set<string>(SETTINGS_WITH_THEIR_OWN_GESTURE);
const KEYS_MAP = SETTINGS_KEYS as Readonly<
  Record<string, { readonly kind: string; readonly scope: string; readonly group: string }>
>;

const COMPATIBLE_KINDS: Readonly<Record<ItemForm, readonly string[]>> = {
  cards: ["choice"],
  segmented: ["choice"],
  pick: ["choice", "text"],
  switch: ["toggle"],
  step: ["number"],
  number: ["number"],
  hue: ["number"],
  text: ["text"],
  list: ["list"],
  theme: ["text"],
  snippets: ["text"],
  action: [],
};

describe("settings-layout guard (piano/cornice-impostazioni T1)", () => {
  it("places every mapped key once, with valid host kind and no plugin/keybinding keys", () => {
    const seen = new Map<string, string>();
    for (const page of SETTINGS_PAGES) {
      expect(page.title in IT, `missing i18n key ${page.title}`).toBe(true);
      if (page.lead) expect(page.lead in IT, `missing i18n key ${page.lead}`).toBe(true);
      for (const section of page.sections) {
        if (section.title) expect(section.title in IT, `missing i18n key ${section.title}`).toBe(true);
        if (section.hint) expect(section.hint in IT, `missing i18n key ${section.hint}`).toBe(true);
        for (const item of section.items) {
          expect(item.key.includes(":"), `plugin key in map: ${item.key}`).toBe(false);
          expect(item.key.startsWith("keys."), `keybinding key in map: ${item.key}`).toBe(false);
          expect(seen.has(item.key), `duplicate key in map: ${item.key} (in ${seen.get(item.key)} and ${page.id})`).toBe(false);
          seen.set(item.key, page.id);

          const spec = KEYS_MAP[item.key];
          if (item.attende) {
            expect(
              spec,
              `key ${item.key} has attende="${item.attende}" but now exists in SETTINGS_KEYS — remove attende`,
            ).toBeUndefined();
            continue;
          }
          expect(spec, `mapped key ${item.key} does not exist in SETTINGS_KEYS`).toBeDefined();
          if (spec && item.form !== "action") {
            expect(
              COMPATIBLE_KINDS[item.form],
              `key ${item.key} has form "${item.form}" incompatible with host kind "${spec.kind}"`,
            ).toContain(spec.kind);
          }
          if (MANAGED_ELSEWHERE.has(item.key)) {
            expect(
              item.key === "appearance.theme-id" && item.form === "theme",
              `MANAGED_ELSEWHERE key ${item.key} cannot be placed with form "${item.form}"`,
            ).toBe(true);
          }
        }
      }
    }

    // Ogni chiave di SETTINGS_KEYS deve stare in mappa, in MANAGED_ELSEWHERE o in UNPLACED.
    for (const key of Object.keys(KEYS_MAP)) {
      const placed = placeOf(key) !== undefined;
      const managed = MANAGED_ELSEWHERE.has(key);
      const unplaced = key in UNPLACED;
      expect(
        placed || managed || unplaced,
        `host key "${key}" is missing from SETTINGS_PAGES, MANAGED_ELSEWHERE and UNPLACED`,
      ).toBe(true);
    }
  });

  it("maps every group page and fallbackPage to an existing page", () => {
    const pageIds = new Set(SETTINGS_PAGES.map((p) => p.id));
    for (const g of SETTINGS_GROUPS) {
      expect(g.title in IT, `missing group i18n key ${g.title}`).toBe(true);
      for (const pid of g.pages) {
        expect(pageIds.has(pid), `group ${g.id} references unknown page ${pid}`).toBe(true);
      }
    }
    for (const [key, spec] of Object.entries(KEYS_MAP)) {
      const target = fallbackPage(key, spec.group);
      expect(pageIds.has(target), `fallbackPage("${key}", "${spec.group}") -> unknown "${target}"`).toBe(true);
    }
  });
});
