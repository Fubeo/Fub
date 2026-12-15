// Il prototipo servito da un indirizzo HTTP (`PROTOTIPO.servi` di una mappa):
// per un prototipo che carica con `fetch` i suoi file vicini (il motore e i
// PDF del prototipo del PDF), che da `file:` non arrivano. La cartella
// estratta da `git archive` si serve da `http://fub.test/`, come fa il banco
// del prototipo (`PLAN-ui/scene/t.mjs` del ramo del piano): `/` è il file del
// prototipo, `/<nome>` un file della sua cartella. Niente rete: Playwright
// risponde dalla cartella, e ogni altra richiesta a `fub.test` è un 404.
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const ORIGINE_SERVITA = "http://fub.test/";

const TIPI = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/// Apre il prototipo nella pagina: servito se la mappa dice `servi`, se no
/// dal suo indirizzo `file:` come sempre.
export async function apriPrototipo(page, prototipo, sorgente) {
  if (!prototipo.servi) {
    await page.goto(pathToFileURL(sorgente).href);
    return;
  }
  const cartella = dirname(sorgente);
  const pagina = basename(sorgente);
  await page.route(`${ORIGINE_SERVITA}**`, async (route) => {
    const nome = decodeURIComponent(new URL(route.request().url()).pathname.slice(1)) || pagina;
    // Solo i file della cartella del prototipo, senza sottocartelle: un nome
    // con `/` o `..` non esce di lì.
    if (!/^[\w.-]+$/.test(nome) || nome.startsWith(".")) return route.fulfill({ status: 404, body: "" });
    try {
      const corpo = await readFile(join(cartella, nome));
      const estensione = nome.slice(nome.lastIndexOf("."));
      return route.fulfill({ status: 200, contentType: TIPI[estensione] ?? "application/octet-stream", body: corpo });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
  await page.goto(ORIGINE_SERVITA);
}
