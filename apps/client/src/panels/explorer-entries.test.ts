// @vitest-environment happy-dom
//
// «Copia il percorso» dell'albero dice com'è andata, come la stessa voce della
// scheda e «Copia il link»: negli appunti può esserci ancora il testo di prima.
import { afterEach, expect, it, vi } from "vitest";

const write = vi.hoisted(() => vi.fn<(text: string) => Promise<void>>());
vi.mock("../platform/clipboard", async (original) => ({
  ...(await original<typeof import("../platform/clipboard")>()),
  writeClipboardText: write,
}));

// I moduli dei pannelli cercano i loro nodi appena letti.
const html = (await import("../../index.html?raw")).default;
document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, "");

const { copyPath } = await import("./explorer-entries");
const { recentNotices } = await import("../ui/notify");
const { t } = await import("../i18n/strings");

afterEach(() => vi.clearAllMocks());

it("il percorso copiato si dice", async () => {
  write.mockResolvedValueOnce();
  await copyPath("Progetti/Casa.md");
  expect(write).toHaveBeenCalledWith("Progetti/Casa.md");
  expect(recentNotices()[0]?.text).toBe(t("tabmenu.path_copied", { path: "Progetti/Casa.md" }));
});

it("gli appunti che rifiutano si dicono", async () => {
  write.mockRejectedValueOnce(new Error("negato"));
  await copyPath("Progetti/Casa.md");
  expect(recentNotices()[0]?.text).toBe(t("tabmenu.copy_failed"));
});
