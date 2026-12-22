// **Quello che si scrive arriva tutto all'host**: i controlli del banco dei
// gesti della griglia (`grid-gestures.mjs`) per i difetti dei tester in cui
// il testo scritto in un foglio si perdeva o finiva nella cella sbagliata
// (IMP-310, IMP-414, IMP-512). Battute una per una con la tastiera vera,
// pause come chi scrive davvero, clic col mouse vero; poi si confronta ciò
// che si è scritto con le celle mandate all'host (`applyGridBytes`), cella
// per cella. Che quelle celle arrivino al file lo prova il provider vero in
// `crates/fub-format-xlsx/tests/righe_con_buchi.rs` e `tests/grid.rs`.
//
// La scena `grid-workbook-celle` tiene le celle confermate, così un testo
// lungo deborda sulle vuote accanto come con l'host vero. La sua cartella
// (`Dati/Conti.xlsx`) ha la colonna D e la riga 6
// nascoste: Tab salta D, e le righe scritte partono dalla 10.

/// La pausa fra due battute: chi scrive svelto ma a mano.
const KEY_MS = 90;
/// La pausa dopo un tasto che sposta (Tab, Invio) o un pezzo di testo.
const STEP_MS = 170;
/// Quanto si aspetta alla fine perché ogni salvataggio in coda parta e torni.
const SAVE_WAIT_MS = 2_500;

const pause = (page, ms) =>
  page.evaluate((wait) => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), wait)), ms);

/// Le celle scritte all'host dopo l'indice `from`, come «riga,colonna=after».
export async function patchesSince(page, from) {
  return page.evaluate((start) => window.bench.calls.slice(start)
    .filter((call) => call.gate === "applyGridBytes")
    .flatMap((call) => call.args[1]?.patches ?? [])
    .map((patch) => `${patch.cell.row.slice(1)},${patch.cell.column.slice(1)}=${patch.after}`), from);
}

/// Riga e colonna da zero di un indirizzo A1 semplice.
function position(a1) {
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(a1);
  let column = 0;
  for (const letter of letters) column = column * 26 + (letter.charCodeAt(0) - 64);
  return { row: Number(digits) - 1, column: column - 1 };
}

const cellSelector = (a1) => {
  const { row, column } = position(a1);
  return `.pane.focus .grid-cell[data-row="${row}"][data-column="${column}"]`;
};

/// Un clic sulla cella `a1`, quando sta ferma: al centro, o con `over`
/// (l'A1 di una vicina il cui testo deborda) al centro del pezzo di `a1`
/// che quel testo copre, dove chi legge vede il testo e clicca. Restituisce
/// il nome che la griglia mostra dopo il clic; `null` se il testo di `over`
/// non copre `a1`.
async function clickCell(page, a1, over = null) {
  const point = await page.waitForFunction(([sel, coverSel]) => {
    const box = document.querySelector(sel)?.getBoundingClientRect();
    if (!box) return null;
    let area = box;
    if (coverSel) {
      const text = document.querySelector(`${coverSel} .grid-cell-text`)?.getBoundingClientRect();
      const left = Math.max(box.left, text?.left ?? 0);
      const right = Math.min(box.right, text?.right ?? 0);
      if (!text || right - left < 4) return { covered: false };
      area = { x: left, y: box.y, width: right - left, height: box.height };
    }
    const now = `${area.x},${area.y},${area.width},${area.height}`;
    const before = window.__scritturaBox;
    window.__scritturaBox = now;
    return before === now ? { covered: true, x: area.x + area.width / 2, y: area.y + area.height / 2 } : null;
  }, [cellSelector(a1), over && cellSelector(over)], { polling: 100, timeout: 5_000 });
  const { covered, x, y } = await point.jsonValue();
  if (!covered) return null;
  await page.mouse.click(x, y);
  await pause(page, STEP_MS);
  return page.evaluate(() => document.querySelector(".pane.focus .grid-cell-name")?.value ?? null);
}

/// Scrive i pezzi in ordine: «TAB» e «INVIO» sono tasti, un numero è una
/// pausa in millisecondi, il resto è testo battuto un tasto alla volta.
async function typePieces(page, pieces) {
  for (const piece of pieces) {
    if (piece === "TAB") await page.keyboard.press("Tab");
    else if (piece === "INVIO") await page.keyboard.press("Enter");
    else if (typeof piece === "number") await pause(page, piece);
    else await page.keyboard.type(piece, { delay: KEY_MS });
    await pause(page, STEP_MS);
  }
}

/// L'eco dei salvataggi, come la manda l'host vero: dopo ogni scrittura di
/// una cartella arriva l'evento del sorvegliante col cambio fatto dalla
/// shell. Il finto non lo manda da sé, e senza l'eco la cella aperta che un
/// salvataggio automatico chiudeva a metà parola (IMP-310, IMP-414) non si
/// vedrebbe.
async function echoSaves(page) {
  await page.evaluate(() => {
    let seen = window.bench.calls.length;
    setInterval(() => {
      for (const calls = window.bench.calls; seen < calls.length; seen += 1) {
        const call = calls[seen];
        if (call.gate !== "writeDocument" || !String(call.args[0]).endsWith(".xlsx")) continue;
        const id = call.args[0];
        setTimeout(() => window.bench.emit({ type: "document_changed", id }), 30);
      }
    }, 10);
  });
}

/// Le righe `rows` come pezzi: Tab fra le celle, Invio a fine riga.
const asPieces = (rows) => rows.flatMap((row) => row.flatMap((value, i) => [value, i === row.length - 1 ? "INVIO" : "TAB"]));

/// Confronta le celle attese (A1 → input) con l'ultimo valore mandato
/// all'host per ognuna; il fuoco deve essere ancora nella griglia.
async function compare(page, from, expected, clicks = []) {
  await pause(page, SAVE_WAIT_MS);
  const last = new Map();
  for (const patch of await patchesSince(page, from)) {
    const at = patch.indexOf("=");
    last.set(patch.slice(0, at), patch.slice(at + 1));
  }
  const wrong = Object.entries(expected).flatMap(([a1, value]) => {
    const { row, column } = position(a1);
    const got = last.get(`${row},${column}`);
    return got === value ? [] : [`${a1} «${got ?? "niente"}» invece di «${value}»`];
  });
  const focusInGrid = await page.evaluate(() => document.querySelector(".pane.focus .grid-surface")?.contains(document.activeElement) ?? false);
  const missed = clicks.filter(([wanted, got]) => wanted !== got).map(([wanted, got]) => `clic su ${wanted} → ${got}`);
  return {
    ok: wrong.length === 0 && missed.length === 0 && focusInGrid,
    seen: `${Object.keys(expected).length - wrong.length}/${Object.keys(expected).length} celle giuste all'host`
      + (wrong.length ? `; ${wrong.join(", ")}` : "")
      + (missed.length ? `; ${missed.join(", ")}` : "")
      + `; fuoco ${focusInGrid ? "nella griglia" : "fuori dalla griglia"}`,
  };
}

/// Le celle attese di righe scritte con Tab dalla riga `firstRow` in giù,
/// sulle colonne che si vedono (`columns`).
function expectedRows(rows, firstRow, columns) {
  return Object.fromEntries(rows.flatMap((row, r) => row.map((value, c) => [`${columns[c]}${firstRow + r}`, value])));
}

const VISIBLE = ["A", "B", "C", "E", "F", "G"];

export const SCRITTURA_INTERA = [
  {
    id: "imp310-righe-con-tab-e-invio",
    cantiere: "Q1",
    scene: "grid-workbook-celle",
    title: "A10: cinque righe di quattro celle con Tab e Invio, testi, numeri, prodotti e somme, mentre l'autosalvataggio parte e la sua eco torna",
    expected: "ogni cella all'host col suo testo intero, fuoco nella griglia",
    run: async (page) => {
      const rows = [
        ["Voce", "Ore", "Tariffa", "Totale"],
        ["Mockup homepage", "6", "55", "=B11*C11"],
        ["Logo", "3", "60", "=B12*C12"],
        ["Mockup homepage", "4", "40", "=B13*C13"],
        ["Totale", "=SUM(B11:B13)", "fine", "=SUM(E11:E13)"],
      ];
      await echoSaves(page);
      const before = await page.evaluate(() => window.bench.calls.length);
      const name = await clickCell(page, "A10");
      await typePieces(page, asPieces(rows));
      return compare(page, before, expectedRows(rows, 10, VISIBLE), [["A10", name]]);
    },
  },
  {
    id: "imp414-valore-che-comincia-come-un-altro",
    cantiere: "Q1",
    scene: "grid-workbook-celle",
    title: "C11: «kairo», una pausa che lascia partire l'autosalvataggio e tornare la sua eco, «moni», sotto un «kairomoni» già scritto; poi «contr» e «ollo»",
    expected: "C11 «kairomoni» e C12 «controllo» interi, e la riga che continua; fuoco nella griglia",
    run: async (page) => {
      await echoSaves(page);
      const before = await page.evaluate(() => window.bench.calls.length);
      const clicks = [];
      clicks.push(["A10", await clickCell(page, "A10")]);
      await typePieces(page, asPieces([["C04", "20", "kairomoni", "0,402", "4"]]));
      clicks.push(["A11", await clickCell(page, "A11")]);
      await typePieces(page, ["C04", "TAB", "20", "TAB", "kairo", 600, "moni", "TAB", "0,5", "INVIO"]);
      clicks.push(["A12", await clickCell(page, "A12")]);
      await typePieces(page, ["C05", "TAB", "21", "TAB", "contr", 1_200, "ollo", "TAB", "0,7", "INVIO"]);
      return compare(page, before, {
        A10: "C04", B10: "20", C10: "kairomoni", E10: "0.402", F10: "4",
        A11: "C04", B11: "20", C11: "kairomoni", E11: "0.5",
        A12: "C05", B12: "21", C12: "controllo", E12: "0.7",
      }, clicks);
    },
  },
  {
    id: "imp512-clic-dove-deborda",
    cantiere: "Q1",
    scene: "grid-workbook-celle",
    title: "B11 «Studio Dentistico Bruni» e Invio, poi un clic sul suo testo dove deborda su C11, «1500», e il numero della voce in A11",
    expected: "il clic sceglie C11; B11 resta il nome, C11 prende 1500, la riga sotto continua",
    run: async (page) => {
      const before = await page.evaluate(() => window.bench.calls.length);
      const clicks = [];
      clicks.push(["A10", await clickCell(page, "A10")]);
      await typePieces(page, asPieces([["2026/054", "Birrificio Nebbia Alta", "2400", "=C10*0.22", "=C10+E10"]]));
      // Il nome prima, con A11 e C11 vuote: le celle nuove del banco sono
      // centrate, e un testo centrato deborda solo se ha posto dai due lati.
      clicks.push(["B11", await clickCell(page, "B11")]);
      await typePieces(page, ["Studio Dentistico Bruni", "INVIO"]);
      // Il clic cade sul pezzo di C11 coperto dal testo di B11.
      const onText = await clickCell(page, "C11", "B11");
      clicks.push(["C11", onText]);
      await typePieces(page, ["1500", "INVIO"]);
      clicks.push(["A11", await clickCell(page, "A11")]);
      await typePieces(page, ["2026/041", "INVIO"]);
      clicks.push(["A12", await clickCell(page, "A12")]);
      await typePieces(page, asPieces([["2026/060", "Rossi", "900"]]));
      const result = await compare(page, before, {
        A10: "2026/054", B10: "Birrificio Nebbia Alta", C10: "2400", E10: "=C10*0.22", F10: "=C10+E10",
        A11: "2026/041", B11: "Studio Dentistico Bruni", C11: "1500",
        A12: "2026/060", B12: "Rossi", C12: "900",
      }, clicks);
      // Senza il testo che deborda su C11 il clic non prova niente.
      return onText !== null ? result : { ok: false, seen: `il testo di B11 non copriva C11 prima del clic; ${result.seen}` };
    },
  },
  {
    id: "scrittura-dopo-ctrl-fine",
    cantiere: "Q1",
    scene: "grid-workbook-celle",
    title: "da A10, col foglio che non risponde: Ctrl+Fine, «123», Invio; poi Ctrl+Fine e una composizione («é») prima di «b» e Invio",
    expected: "mentre aspetta nessuna cella si apre e la selezione è ferma; alla risposta «123» e «éb» nell'ultima cella, e nient'altro scritto",
    run: async (page) => {
      const look = () => page.evaluate(() => ({
        name: document.querySelector(".pane.focus .grid-cell-name")?.value ?? "",
        open: document.querySelector(".pane.focus .grid-cell-editor")?.hidden === false,
      }));
      const before = await page.evaluate(() => window.bench.calls.length);
      const client = await page.context().newCDPSession(page);
      const rounds = [];
      for (const write of [
        () => page.keyboard.type("123", { delay: KEY_MS }),
        async () => {
          // Il tasto che il metodo d'immissione prende per sé, poi il suo testo.
          await client.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyE", windowsVirtualKeyCode: 229 });
          await client.send("Input.imeSetComposition", { text: "é", selectionStart: 1, selectionEnd: 1 });
          await pause(page, STEP_MS);
          await client.send("Input.insertText", { text: "é" });
          await page.keyboard.type("b");
        },
      ]) {
        // Il giro di prima ha lasciato il foglio in fondo: A10 si riporta in vista.
        await page.evaluate(() => { document.querySelector(".pane.focus .grid-viewport").scrollTo(0, 0); });
        await clickCell(page, "A10");
        await page.evaluate(() => { window.bench.throttle("gridBytesCommand"); });
        await page.keyboard.press("Control+End");
        await write();
        await page.keyboard.press("Enter");
        await pause(page, STEP_MS);
        const waiting = await look();
        await page.evaluate(() => window.bench.releaseAll());
        await page.waitForFunction(() => document.querySelector(".pane.focus .grid-cell-name")?.value !== "A10", null, { timeout: 5_000 }).catch(() => {});
        await pause(page, 600);
        rounds.push({ waiting, after: await look() });
      }
      const written = await patchesSince(page, before);
      const cells = new Set(written.map((patch) => patch.split("=")[0]));
      const ok = rounds.every(({ waiting, after }) => waiting.name === "A10" && !waiting.open && after.name !== "A10" && !after.open)
        && written.map((patch) => patch.split("=")[1]).join(" ") === "123 éb" && cells.size === 1 && !cells.has("9,0");
      return {
        ok,
        seen: `${rounds.map(({ waiting, after }) => `in attesa ${waiting.name}${waiting.open ? " aperta" : ""}, dopo ${after.name}${after.open ? " aperta" : ""}`).join("; ")}; scritto ${written.join(" ") || "niente"}`,
      };
    },
  },
  {
    id: "scrittura-dopo-formula",
    cantiere: "Q1",
    scene: "grid-workbook-celle",
    title: "col motore che non risponde: «=1+1», Invio, «5», Invio e un clic su B12, poi «7»; «=2+2», Invio e Incolla; «=3+3», Invio e un trascinamento; «=1+», Invio, «9», Invio e un clic",
    expected: "mentre aspetta la formula resta aperta e la selezione è ferma; alla risposta ogni cosa va nella cella dopo la formula, o dove si è cliccato; la formula che non si legge resta aperta col fuoco e il suo testo, il resto non si scrive e l'avviso lo dice",
    run: async (page) => {
      const look = () => page.evaluate(() => {
        const pane = document.querySelector(".pane.focus");
        const editor = pane.querySelector(".grid-cell-editor");
        return {
          name: pane.querySelector(".grid-cell-name")?.value ?? "",
          open: editor?.hidden === false ? editor.querySelector(".cm-content").textContent : null,
          focused: editor?.contains(document.activeElement) ?? false,
          selected: pane.querySelectorAll(".grid-cell[aria-selected='true']").length,
          notice: pane.querySelector(".grid-notice:not([hidden])")?.textContent ?? "",
        };
      });
      const centre = (a1) => page.evaluate((selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }, cellSelector(a1));
      /// Scrive `formula` in `at` e, prima della risposta, fa `act`: tutto
      /// entro il secondo che la prova di una formula aspetta.
      const round = async (at, formula, act) => {
        await clickCell(page, at);
        const from = await page.evaluate(() => {
          window.bench.throttle("gridBytesCommand");
          return window.bench.calls.length;
        });
        await page.keyboard.type(formula);
        await page.keyboard.press("Enter");
        await act();
        const waiting = await look();
        const early = await patchesSince(page, from);
        await page.evaluate(() => window.bench.releaseAll());
        await pause(page, 600);
        const after = await look();
        return { at, formula, waiting, early, after, written: (await patchesSince(page, from)).join(" ") };
      };
      const b12 = await centre("B12");
      const b11 = await centre("B11");
      const c12 = await centre("C12");
      const click = await round("A10", "=1+1", async () => {
        await page.keyboard.type("5");
        await page.keyboard.press("Enter");
        await page.mouse.click(b12.x, b12.y);
        await page.keyboard.type("7");
        await page.keyboard.press("Enter");
      });
      const paste = await round("A13", "=2+2", () => page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.setData("text/plain", "XY");
        document.activeElement?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      }));
      const drag = await round("A16", "=3+3", async () => {
        await page.mouse.move(b11.x, b11.y);
        await page.mouse.down();
        await page.mouse.move(c12.x, c12.y, { steps: 4 });
        await page.mouse.up();
      });
      const refused = await round("E10", "=1+", async () => {
        await page.keyboard.type("9");
        await page.keyboard.press("Enter");
        await page.mouse.click(b12.x, b12.y);
      });
      const rounds = [click, paste, drag, refused];
      const still = rounds.every(({ at, formula, waiting, early }) => waiting.name === at && waiting.open === formula && early.length === 0);
      const ok = still
        && click.written === "9,0==1+1 10,0=5 11,1=7" && click.after.name === "B13" && click.after.open === null
        && paste.written === "12,0==2+2 13,0=XY"
        && drag.written === "15,0==3+3" && drag.after.name === "B11" && drag.after.selected === 4
        && refused.written === "" && refused.after.name === "E10" && refused.after.open === "=1+" && refused.after.focused
        && refused.after.notice.length > 0;
      return {
        ok,
        seen: rounds.map(({ at, waiting, early, after, written }) =>
          `${at}: in attesa ${waiting.name} «${waiting.open}»${early.length ? ` scritto ${early.join(" ")}` : ""}, dopo ${after.name}${after.open === null ? "" : ` «${after.open}»${after.focused ? " col fuoco" : ""}`} (${after.selected} scelte), scritto ${written || "niente"}`).join("; "),
      };
    },
  },
];
