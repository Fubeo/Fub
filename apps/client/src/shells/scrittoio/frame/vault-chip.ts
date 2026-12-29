// Il chip del vault: dice quale vault è aperto e porta agli altri.
//
// Il nome lo scrive la shell comune dentro `#vault-path`; qui lo si segue per
// dare al chip il suo nome accessibile e il suo stato vuoto. L'elenco viene dal
// registro dei vault conosciuti, preferiti in testa.
import { closeVault, openVault, refreshVaultName } from "../../../desktop-shell";
import { vaultGestures } from "../../../ui/vault-gestures";
import { errorText } from "../../../host/errors";
import { api } from "../../../host/ipc";
import type { KnownVault } from "../../../host/contract";
import { onLanguage, t } from "../../../i18n/strings";
import { state } from "../../../state/store";
import { iconEl } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import type { MenuItem } from "../../../ui/menu";
import { notify } from "../../../ui/notify";
import { setTooltip } from "../../../ui/tooltip";
import { run } from "./commands";
import { below, byId, follow, menuTrigger } from "./dom";

/** Quanti vault il chip propone: oltre, c'è l'elenco intero nelle preferenze. */
const LISTED = 8;

function folderName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

/** I vault da proporre: i preferiti, poi i più recenti. */
export function listedVaults(known: readonly KnownVault[]): KnownVault[] {
  return [...known]
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.last_opened - a.last_opened)
    .slice(0, LISTED);
}

/** Un'icona del set, alla misura che il simulatore le dà nel chip. */
function sized(name: string, size: number): SVGElement | null {
  const svg = iconEl(name);
  svg?.setAttribute("width", String(size));
  svg?.setAttribute("height", String(size));
  return svg;
}

/**
 * Le due figure del chip, come nel simulatore: la cartella del vault davanti
 * al nome e la freccina del menu dopo. La cartella cede il posto all'icona che
 * la persona ha scelto per il vault (la scrive `desktop-shell` come testo), e
 * torna quando l'icona scelta si toglie.
 */
function drawChipFigures(lifetime: Lifetime, chip: HTMLElement): void {
  const caret = chip.querySelector<HTMLElement>(".vault-chip-caret");
  if (caret && !caret.firstChild) {
    const svg = sized("caret-down", 12);
    if (svg) caret.append(svg);
  }
  const mark = byId("vault-chip-icon");
  if (!mark) return;
  const folder = (): void => {
    if (mark.firstChild) return;
    const svg = sized("vault", 16);
    if (svg) mark.append(svg);
  };
  folder();
  follow(lifetime, mark, folder);
}

export function mountVaultChip(lifetime: Lifetime): void {
  const chip = byId<HTMLButtonElement>("vault-chip");
  const name = byId("vault-path");
  if (!chip || !name) return;
  const none = byId("vault-chip-none");
  const label = (): void => {
    const shown = name.textContent?.trim() ?? "";
    chip.toggleAttribute("data-empty", shown === "");
    if (none) none.hidden = shown !== "";
    chip.setAttribute("aria-label", shown === "" ? t("frame.vault_chip") : t("frame.vault_chip.named", { name: shown }));
    // Un suggerimento solo, per tutto il chip, come nel simulatore: «Cambia
    // vault», o «Apri un vault» quando non ce n'è uno.
    setTooltip(chip, t(shown === "" ? "frame.vault_chip" : "frame.vault_chip.tip"));
  };
  label();
  follow(lifetime, name, label);
  // Con la barra sinistra chiusa il chip si toglie (`frame-states.css`); nella
  // finestra stretta la barra è un cassetto chiuso da sé e il chip resta. Lo
  // stato si scrive sul chip: un `:has()` su `#app` che guarda la barra
  // ricalcolerebbe lo stile di tutta la pagina a ogni elemento inserito (#588).
  const sidebar = byId("sidebar");
  const layoutEl = byId("layout");
  const barClosed = (): void => {
    chip.toggleAttribute("data-bar-closed", sidebar?.hidden === true && layoutEl?.classList.contains("layout-compact") !== true);
  };
  barClosed();
  if (sidebar) follow(lifetime, sidebar, barClosed, { attributes: ["hidden"] });
  if (layoutEl) follow(lifetime, layoutEl, barClosed, { attributes: ["class"] });
  drawChipFigures(lifetime, chip);
  lifetime.add(onLanguage(label));

  const menu = menuTrigger(chip);
  // L'elenco arriva dopo un'attesa: una seconda pressione nel frattempo vale
  // più della prima, e la risposta vecchia non apre niente.
  let asked = 0;
  const open = async (): Promise<void> => {
    if (!state.vaultRoot) {
      run("shell.vault.open");
      return;
    }
    const mine = ++asked;
    // Premuto a menu aperto lo chiude.
    if (menu.open) {
      menu.close();
      return;
    }
    let known: KnownVault[] = [];
    try {
      known = await api.knownVaults();
    } catch {
      // Senza registro resta la voce che apre una cartella: il chip non
      // diventa un vicolo cieco perché l'elenco non è arrivato.
    }
    if (lifetime.closed || mine !== asked) return;
    // L'ordine e le icone del menu del vault nel simulatore (`menus.js` 5):
    // i vault, poi dove se ne apre un altro o una parte, poi i gesti su
    // questo, e in fondo la chiusura.
    const items: MenuItem[] = listedVaults(known).map((vault) => ({
      label: `${vault.icon ?? ""} ${vault.name || folderName(vault.root)}`.trim(),
      // La cartella a destra, come nel simulatore (`menus.js` 5); il percorso
      // intero sta nelle Impostazioni, e qui taglierebbe il nome.
      aside: `/${folderName(vault.root)}`,
      choice: "radio",
      checked: vault.root === state.vaultRoot,
      selected: vault.root === state.vaultRoot,
      run: () => {
        if (vault.root === state.vaultRoot) return;
        openVault(vault.root).catch((error: unknown) => notify(errorText(error), "guasto"));
      },
    }));
    const root = state.vaultRoot;
    items.push(
      { label: t("frame.vault.new_space"), icon: "plus", separator: items.length > 0, run: () => void import("../../../panels/explorer-spaces").then(({ pickNewSpace }) => pickNewSpace(below(chip))) },
      { label: t("app.open_vault"), icon: "folder", run: () => run("shell.vault.open") },
      {
        label: t("frame.vault.rename"),
        icon: "pencil",
        separator: true,
        run: () => void renameVault(root, known.find((vault) => vault.root === root)),
      },
    );
    for (const gesture of vaultGestures()) items.push(gesture);
    items.push({ label: t("frame.vault.close"), icon: "close", separator: true, run: () => void closeVault() });
    menu.show(below(chip), items);
  };
  lifetime.listen(chip, "click", (event) => {
    event.stopPropagation();
    void open();
  });
}

/**
 * «Rinomina il vault…»: la finestrella del simulatore (`dialoghi.js` 555). Il
 * nome vuoto è il nome della cartella, che il registro tiene come `""`; la
 * cartella sul disco non cambia. Dopo, l'avviso offre di tornare indietro.
 */
async function renameVault(root: string, vault: KnownVault | undefined): Promise<void> {
  const folder = folderName(root);
  const current = vault?.name || folder;
  // La finestrella e il menu degli spazi si caricano solo quando servono:
  // `ui/form-dialog` sta nel pezzo dei disegni, che non deve arrivare all'avvio
  // (budget `bundle-size-budgets`).
  const { promptForm } = await import("../../../ui/form-dialog");
  const answer = await promptForm({
    title: t("vault.rename.title"),
    message: t("vault.rename.message"),
    fields: [{
      id: "name",
      label: t("vault.rename.field"),
      value: current,
      kind: "text",
      maxLength: 120,
      help: t("vault.rename.help", { folder }),
    }],
    okLabel: t("vault.rename.ok"),
  });
  if (answer === null) return;
  const next = (answer.name ?? "").trim() || folder;
  if (next === current) return;
  const put = async (name: string): Promise<void> => {
    // L'icona è quella di adesso: può essere cambiata da quando si è aperto il menu.
    const now = (await api.knownVaults()).find((known) => known.root === root);
    await api.setVaultLook(root, now?.icon ?? null, name === folder ? "" : name);
    if (state.vaultRoot === root) refreshVaultName();
  };
  try {
    await put(next);
  } catch (error) {
    notify(t("settings.registry_failed", { reason: errorText(error) }), "guasto");
    return;
  }
  notify(t("vault.rename.done", { name: next }), "info", {
    label: t("vault.rename.undo"),
    hint: t("vault.rename.undo.hint"),
    run: async () => {
      try {
        await put(current);
      } catch (error) {
        notify(t("settings.registry_failed", { reason: errorText(error) }), "guasto");
      }
    },
  });
}
