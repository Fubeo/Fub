// @vitest-environment happy-dom
// Le licenze della scheda «Informazioni»: il file della build si legge in una
// finestra, e la pagina che un server dà al posto del file non passa per lui.
import { afterEach, expect, it, vi } from "vitest";
import * as notices from "../ui/notify";
import { LICENCES_TITLE, openLicences, readLicences } from "./licences";

const answer = (body: string, status = 200) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status }));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("il pulsante apre il testo intero, che si scorre da tastiera", async () => {
  const text = `${LICENCES_TITLE}\n\n<b>MIT</b>`;
  answer(text);
  await openLicences();
  const shown = document.querySelector<HTMLElement>("[role=dialog] .palette-detail");
  expect(shown?.textContent).toBe(text);
  expect(shown?.tabIndex).toBe(0);
});

it("senza il file lo dice e non apre niente", async () => {
  const said = vi.spyOn(notices, "notify").mockImplementation(() => undefined as never);
  answer("<!doctype html><title>Fub</title>");
  expect(await readLicences()).toBeNull();
  answer("", 404);
  expect(await readLicences()).toBeNull();
  await openLicences();
  expect(said).toHaveBeenCalledOnce();
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
