// **La lettura degli stili calcolati**, uguale dai due lati.
//
// La usano l'estrazione dal prototipo (`estrai.mjs`) e la verifica nell'app
// (`verifica.mjs`): un modo solo di leggere, perché due letture scritte in due
// posti divergono, e una differenza nata dal lettore si presenterebbe come una
// differenza di design.

/// Ciò che gira nella pagina: per ogni richiesta `{ selettore, proprieta }`
/// trova il primo elemento visibile dentro `radice` e ne legge le proprietà
/// lunghe con `getComputedStyle`. Un selettore che finisce in `::before` o
/// `::after` legge lo pseudo-elemento. `null` se non trova niente di visibile:
/// chi chiama lo tratta come rosso.
///
/// Il colore di un bordo senza stile (`border-*-style: none`) non disegna
/// niente: si scrive `none`, così due bordi assenti non differiscono per il
/// `currentColor` che il browser restituirebbe.
export function leggiNellaPagina({ radice, richieste }) {
  // Lo schermo del prototipo può essere un `<iframe>` (K6): si legge dal suo
  // documento, che è dello stesso sito (`srcdoc`).
  const contenitore = radice ? document.querySelector(radice) : null;
  const base = !radice ? document : contenitore instanceof HTMLIFrameElement ? contenitore.contentDocument : contenitore;
  return richieste.map(({ selettore, proprieta, marca }) => {
    if (!base) return null;
    const m = /^(.*?)(::(?:before|after))?$/.exec(selettore);
    // Con `marca`, la seconda lettura dello stesso pezzo legge l'elemento della
    // prima anche se nel frattempo è sparito: le sentinelle dei token possono
    // cambiare le misure, e un vassoio che si rimisura nasconde i comandi.
    // Le marche sono una lista: due pezzi sullo stesso elemento (riposo e
    // `:hover`, l'elemento e il suo `::after`) tengono ognuno la sua.
    const marcato = marca ? base.querySelector(`[data-estratto~="${marca}"]`) : null;
    const elementi = marcato ? [] : [...base.querySelectorAll(m[1])];
    const el = marcato ?? elementi.find((e) => e.getClientRects().length > 0);
    if (!el) return null;
    if (marca && !marcato) el.setAttribute("data-estratto", `${el.getAttribute("data-estratto") ?? ""} ${marca}`.trim());
    const stile = getComputedStyle(el, m[2] ?? null);
    if (m[2] && (stile.content === "none" || stile.content === "normal")) return null;
    const valori = {};
    for (const p of proprieta) valori[p] = stile.getPropertyValue(p);
    for (const lato of ["top", "right", "bottom", "left"]) {
      const s = valori[`border-${lato}-style`] ?? stile.getPropertyValue(`border-${lato}-style`);
      if ((s === "none" || s === "hidden") && `border-${lato}-color` in valori) {
        valori[`border-${lato}-color`] = "none";
      }
    }
    return valori;
  });
}

/// Ciò che gira nella pagina dell'app: risolve le espressioni coi token di Fub
/// (`var(--border)`, un `color-mix`…) **sotto l'elemento del pezzo**, così un
/// token ridefinito da un antenato (la luce, un pannello) vale come vale per
/// l'elemento. Una sonda invisibile, figlia dell'elemento (o del suo genitore,
/// se l'elemento non può avere figli resi: un campo, un'icona), prende
/// l'espressione come valore della stessa proprietà, e se ne legge lo stile
/// calcolato. Restituisce, per ogni voce, i valori risolti nell'ordine delle
/// espressioni; `null` se l'elemento non c'è.
export function risolviNellaPagina({ selettore, voci }) {
  const m = /^(.*?)(::(?:before|after))?$/.exec(selettore);
  const el = [...document.querySelectorAll(m[1])].find((e) => e.getClientRects().length > 0);
  if (!el) return null;
  const vuoti = ["INPUT", "TEXTAREA", "SELECT", "IMG"];
  const casa = el instanceof HTMLElement && !vuoti.includes(el.tagName) ? el : el.parentElement;
  const sonda = document.createElement("span");
  sonda.style.setProperty("position", "absolute");
  sonda.style.setProperty("visibility", "hidden");
  sonda.style.setProperty("pointer-events", "none");
  sonda.style.setProperty("border-style", "solid");
  casa.appendChild(sonda);
  try {
    return voci.map(({ proprieta, espressioni }) =>
      espressioni.map((e) => {
        sonda.style.setProperty(proprieta, e);
        const v = getComputedStyle(sonda).getPropertyValue(proprieta);
        sonda.style.removeProperty(proprieta);
        return v;
      }),
    );
  } finally {
    sonda.remove();
  }
}

/// Risolve in `page` le espressioni coi token di Fub sotto l'elemento di
/// `selettore`.
export async function risolvi(page, selettore, voci) {
  return page.evaluate(risolviNellaPagina, { selettore, voci });
}

/// Legge in `page` gli stili di un elenco di richieste.
export async function leggi(page, radice, richieste) {
  return page.evaluate(leggiNellaPagina, { radice, richieste });
}

/// Porta il puntatore o il fuoco dove dice il gesto di un pezzo della mappa:
/// `tipo` è `hover`, `focus` o `click`, `selettore` quello del proprio lato. I
/// selettori del prototipo vivono dentro `#win` (la `radice`), quelli
/// dell'app nella pagina.
///
/// `selettore` può essere un elenco: il gesto passa da ognuno, in ordine, e
/// l'ultimo è quello che conta. Serve a un elemento che compare solo col
/// puntatore sopra un altro (la presa delle maniglie del prototipo, che si
/// accende al passaggio sul blocco e senza la quale la pagina la copre).
export async function gesto(page, radice, tipo, selettore) {
  for (const s of [selettore].flat()) {
    const dove = radice ? `${radice} ${s}` : s;
    if (tipo === "hover") await page.hover(dove);
    else if (tipo === "focus") await page.focus(dove);
    else if (tipo === "click") await page.click(dove);
    else throw new Error(`gesto sconosciuto: «${tipo}»`);
  }
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/// Riporta il puntatore in un angolo neutro dopo un passaggio del mouse.
export async function riposo(page) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
