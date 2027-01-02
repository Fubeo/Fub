// @vitest-environment happy-dom
// Rinominare un vault cambia il nome nel registro, mai la cartella: solo Invio
// salva, Esc o l'uscita dal campo lasciano com'era, e il nome della cartella
// scritto per intero vale come «nessun nome scelto».
import { expect, it, vi } from "vitest";
import type { KnownVault } from "../host/contract";
import { trapFocus } from "../ui/a11y";
import { openLifetime } from "../ui/lifetime";
import { recentNotices } from "../ui/notify";
import { vaultNameEditor } from "./vault-rename";

const vault = (name: string): KnownVault =>
  ({ root: "/v/Appunti", name, icon: "📓", favorite: false, last_opened: 0, keys_seen: {}, keys_seen_profiles: {} }) as KnownVault;

function mount(name: string) {
  const saved: string[] = [];
  const { label, rename } = vaultNameEditor(vault(name), "Appunti", "vn", (next) => void saved.push(next));
  const row = document.createElement("div");
  row.append(label, rename);
  document.body.replaceChildren(row);
  rename.click();
  const input = row.querySelector<HTMLInputElement>("input#vn")!;
  return { row, label, rename, input, saved };
}

const key = (input: HTMLInputElement, k: string) =>
  input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

it("Invio salva il nome ripulito, e l'etichetta torna al suo posto", () => {
  const { row, label, input, saved } = mount("");
  expect(row.querySelector(`label[for="vn"]`)).not.toBeNull();
  expect(input.value).toBe("Appunti");
  input.value = "  Diario  ";
  key(input, "Enter");
  expect(saved).toEqual(["Diario"]);
  expect(row.contains(label)).toBe(true);
  expect(row.querySelector("input")).toBeNull();
});

it("il campo sta al posto del nome: l'icona resta e «Rinomina» tiene il suo posto", () => {
  const { label, rename, input } = mount("Diario");
  expect(label.contains(input)).toBe(true);
  expect(label.textContent).toContain("📓");
  expect(rename.hidden).toBe(false);
  expect(rename.style.visibility).toBe("hidden");
  key(input, "Escape");
  expect(label.textContent).toBe("📓 Diario");
  expect(rename.style.visibility).toBe("");
});

it("Esc e l'uscita dal campo non scrivono niente, e un nome uguale non si riscrive", () => {
  const first = mount("Diario");
  first.input.value = "Altro";
  key(first.input, "Escape");
  expect(first.saved).toEqual([]);
  const second = mount("Diario");
  second.input.blur();
  expect(second.saved).toEqual([]);
  expect(second.row.querySelector("input")).toBeNull();
  const third = mount("Diario");
  key(third.input, "Enter");
  expect(third.saved).toEqual([]);
});

it("il nome della cartella, o un campo vuoto, torna a «nessun nome»", () => {
  const first = mount("Diario");
  first.input.value = "Appunti";
  key(first.input, "Enter");
  expect(first.saved).toEqual([""]);
  const second = mount("Diario");
  second.input.value = "   ";
  key(second.input, "Enter");
  expect(second.saved).toEqual([""]);
});

it("un nome battuto non sparisce per un clic fuori o un Tab: il campo resta con l'avviso, ed Esc lo lascia", async () => {
  const { row, rename, input, saved } = mount("Diario");
  const other = document.createElement("button");
  const pressed = vi.fn();
  other.addEventListener("click", pressed);
  document.body.append(other);
  input.value = "Alt";
  const at = { bubbles: true, cancelable: true, detail: 1 };
  for (const event of [new PointerEvent("pointerdown", at), new MouseEvent("mousedown", at), new MouseEvent("click", at)]) other.dispatchEvent(event);
  expect(pressed).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input);
  expect(recentNotices()[0]!.text).toContain("Diario: il testo non è ancora confermato");
  other.focus();
  await vi.waitFor(() => expect(document.activeElement).toBe(input));
  expect(input.value).toBe("Alt");
  expect(saved).toEqual([]);
  key(input, "Escape");
  expect(row.querySelector("input")).toBeNull();
  expect(document.activeElement).toBe(rename);
  other.click();
  expect(pressed).toHaveBeenCalledTimes(1);
});

it("chiudere la Lifetime proprietaria chiude il campo aperto, toglie l'ascoltatore globale e non sposta il fuoco", () => {
  const owner = openLifetime();
  const saved: string[] = [];
  const { label, rename } = vaultNameEditor(vault("Diario"), "Appunti", "vn", (next) => void saved.push(next), owner);
  const other = document.createElement("button");
  const pressed = vi.fn();
  other.addEventListener("click", pressed);
  const row = document.createElement("div");
  row.append(label, rename, other);
  document.body.replaceChildren(row);
  rename.click();
  const input = row.querySelector<HTMLInputElement>("input#vn")!;
  input.value = "Altro";

  owner.close();

  expect(row.querySelector("input")).toBeNull();
  expect(label.textContent).toBe("📓 Diario");
  expect(rename.style.visibility).toBe("");
  expect(saved).toEqual([]);
  expect(document.activeElement).not.toBe(rename);
  const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(false);
  other.click();
  expect(pressed).toHaveBeenCalledTimes(1);
});

it("chiudere la Lifetime dopo Esc non rilancia né sposta il fuoco", () => {
  const owner = openLifetime();
  const saved: string[] = [];
  const { label, rename } = vaultNameEditor(vault("Diario"), "Appunti", "vn", (next) => void saved.push(next), owner);
  const other = document.createElement("button");
  const row = document.createElement("div");
  row.append(label, rename, other);
  document.body.replaceChildren(row);
  rename.click();
  const input = row.querySelector<HTMLInputElement>("input#vn")!;
  key(input, "Escape");
  other.focus();
  expect(document.activeElement).toBe(other);

  owner.close();

  expect(row.querySelector("input")).toBeNull();
  expect(document.activeElement).toBe(other);
  expect(saved).toEqual([]);
});

it("Esc nel campo lascia il campo, non le Impostazioni; il successivo le chiude", () => {
  const { row, rename, input, saved } = mount("Diario");
  const close = vi.fn();
  const release = trapFocus(row, close, { moveFocus: false });
  input.value = "Altro";
  key(input, "Escape");
  expect(close).not.toHaveBeenCalled();
  expect(row.querySelector("input")).toBeNull();
  expect(saved).toEqual([]);
  rename.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(close).toHaveBeenCalledTimes(1);
  release();
});
