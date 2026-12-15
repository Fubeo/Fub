// foto-foglio.cjs <foglio.html> <prefisso> [pezzi]: fotografa un foglio di
// contatto del banco visivo. Nasconde le scene uguali alla baseline (sono
// centinaia), lascia quelle cambiate, instabili, nuove o guaste e le
// fotografa a pezzi alti 1800 px (al più [pezzi], 8), così ogni immagine
// resta leggibile. Stampa il sommario, le scene rimaste e i PNG scritti.
// Usato da foto.sh.
const { chromium } = require("playwright");

(async () => {
  const [html, prefisso, pezzi = "8"] = process.argv.slice(2);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1800 } });
    await page.goto(`file://${html}`, { waitUntil: "load" });
    const info = await page.evaluate(() => {
      const rimaste = [];
      for (const s of document.querySelectorAll("section")) {
        const esiti = [...s.querySelectorAll("[class^='esito-']")];
        if (esiti.length > 0 && esiti.every((e) => e.classList.contains("esito-uguale"))) {
          s.style.display = "none";
          continue;
        }
        rimaste.push(`${(s.querySelector("h2")?.textContent ?? "?").trim()}: ${esiti.map((e) => e.textContent.trim()).join(", ")}`);
      }
      // Le immagini «lazy» si caricano solo vicino alla vista: le forziamo.
      document.querySelectorAll("img[loading=lazy]").forEach((i) => (i.loading = "eager"));
      return { sommario: document.querySelector(".sommario")?.textContent.replace(/\s+/g, " ").trim() ?? "", rimaste };
    });
    console.log(info.sommario);
    info.rimaste.forEach((r) => console.log(`  ${r}`));
    if (info.rimaste.length === 0) return console.log("nessuna scena diversa dalla baseline");
    await page.waitForLoadState("networkidle");
    const alto = await page.evaluate(() => document.documentElement.scrollHeight);
    const tot = Math.ceil(alto / 1800);
    const n = Math.min(Number(pezzi), tot);
    for (let i = 0; i < n; i++) {
      const path = `${prefisso}-${i + 1}.png`;
      const clip = { x: 0, y: i * 1800, width: 1400, height: Math.min(1800, alto - i * 1800) };
      await page.screenshot({ path, fullPage: true, clip });
      console.log(path);
    }
    if (tot > n) console.log(`(altri ${tot - n} pezzi non fotografati: FUB_FOTO_PEZZI=${tot})`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
