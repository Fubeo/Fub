import { describe, expect, it } from "vitest";
import {
  cellAtOffset,
  cellContentStart,
  clearFormatting,
  columnName,
  deleteColumns,
  deleteRows,
  insertColumns,
  insertRows,
  isWrapped,
  moveColumns,
  moveRows,
  parseTable,
  parseTsv,
  pasteMatrix,
  rangeTsv,
  serializeTable,
  setAlign,
  setCell,
  sortRows,
  tableChanges,
  tableChangesSince,
  toggleWrap,
  type ParsedTable,
  type TableData,
} from "./table-model";
import { hideable } from "./comments/hide";

function parsed(source: string): ParsedTable {
  const table = parseTable(source);
  if (!table) throw new Error("non è una tabella");
  return table;
}

/// Applica le modifiche alla sorgente, dall'ultima alla prima.
function apply(source: string, next: TableData): string {
  const changes = tableChanges(parsed(source), next);
  let out = source;
  for (const change of [...changes].reverse()) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  return out;
}

describe("la lettura di una tabella", () => {
  it("legge celle e allineamenti, con o senza pipe di bordo", () => {
    expect(parsed("| a | b |\n| :-- | --: |\n| 1 | 2 |")).toMatchObject({
      rows: [["a", "b"], ["1", "2"]],
      aligns: ["left", "right"],
    });
    expect(parsed("a | b\n--- | :-:\n1 | 2")).toMatchObject({
      rows: [["a", "b"], ["1", "2"]],
      aligns: [null, "center"],
    });
  });

  it("una pipe protetta è un dato, e una riga corta si completa", () => {
    expect(parsed("| a \\| b | c |\n| --- | --- |\n| 1 |").rows).toEqual([["a | b", "c"], ["1", ""]]);
    expect(parsed("| a |\n| --- |\n| 1 | 2 |")).toMatchObject({ rows: [["a", ""], ["1", "2"]], aligns: [null, null] });
    expect(parsed("|  |  |\n| --- | --- |").rows).toEqual([["", ""]]);
  });

  it("senza riga di delimitatori non è una tabella", () => {
    expect(parseTable("| a |\n| x |")).toBeNull();
    expect(parseTable("| a |")).toBeNull();
  });

  it("sa dove comincia il testo di una cella e quale cella contiene un punto", () => {
    const table = parsed("| a | bb |\n| --- | --- |\n|  | 2 |");
    expect(cellContentStart(table, 0, 1)).toBe(6);
    expect(cellContentStart(table, 1, 0)).toBeNull();
    expect(cellAtOffset(table, 7)).toEqual({ row: 0, col: 1 });
    expect(cellAtOffset(table, table.source.length - 2)).toEqual({ row: 1, col: 1 });
  });
});

describe("la scrittura", () => {
  it("una cella cambiata tocca soltanto la sua cella", () => {
    const source = "|a|b|\n|---|---|\n|1|2|";
    expect(apply(source, setCell(parsed(source), 1, 1, "due"))).toBe("|a|b|\n|---|---|\n|1| due |");
    const spaced = "| a | b |\n| --- | --- |\n| 1 | 2 |";
    expect(apply(spaced, setCell(parsed(spaced), 1, 0, "uno"))).toBe("| a | b |\n| --- | --- |\n| uno | 2 |");
    expect(apply(spaced, setCell(parsed(spaced), 1, 0, ""))).toBe("| a | b |\n| --- | --- |\n| | 2 |");
    expect(apply(spaced, setCell(parsed(spaced), 0, 0, "x|y"))).toBe("| x\\|y | b |\n| --- | --- |\n| 1 | 2 |");
  });

  it("una riga corta si riscrive per intero quando le si dà la cella che le manca", () => {
    const source = "| a | b |\n| --- | --- |\n| 1 |";
    expect(apply(source, setCell(parsed(source), 1, 1, "2"))).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |");
  });

  it("cambiare la forma riscrive la tabella incolonnata", () => {
    const source = "|a|b|\n|:-|-:|\n|1|2|";
    expect(apply(source, insertRows(parsed(source), 2))).toBe("| a   |   b |\n| :-- | --: |\n| 1   |   2 |\n|     |     |");
    expect(apply(source, setAlign(parsed(source), 0, 1, "center"))).toBe("|  a  |  b  |\n| :-: | :-: |\n|  1  |  2  |");
    expect(serializeTable({ rows: [["a"]], aligns: [null] })).toBe("| a   |\n| --- |");
    // Le colonne larghe quanto la cella più lunga, pipe protette comprese.
    expect(serializeTable({ rows: [["Nome", "Nota"], ["Ada", "a|b"]], aligns: [null, "right"] }))
      .toBe("| Nome | Nota |\n| ---- | ---: |\n| Ada  | a\\|b |");
    // Un carattere largo conta due colonne.
    expect(serializeTable({ rows: [["日本", "x"]], aligns: [null, null] })).toBe("| 日本 | x   |\n| ---- | --- |");
  });

  it("una tabella già incolonnata resta incolonnata quando cambia una cella", () => {
    const source = serializeTable({ rows: [["Nome", "Voto"], ["Ada", "10"]], aligns: [null, null] });
    expect(apply(source, setCell(parsed(source), 1, 0, "Adalberto"))).toBe("| Nome      | Voto |\n| --------- | ---- |\n| Adalberto | 10   |");
    // Una scritta a mano tocca soltanto la cella.
    expect(apply("|Nome|Voto|\n|---|---|\n|Ada|10|", setCell(parsed("|Nome|Voto|\n|---|---|\n|Ada|10|"), 1, 0, "Adalberto")))
      .toBe("|Nome|Voto|\n|---|---|\n| Adalberto |10|");
  });

  it("una tabella incolonnata cambia soltanto ciò che cambia: le altre righe restano intatte", () => {
    const source = serializeTable({ rows: [["Nome", "Voto"], ["Ada", "10"], ["Bea", "9"]], aligns: [null, null] });
    const second = source.indexOf("| Ada");
    const third = source.indexOf("| Bea");
    // Una cella che non sposta l'incolonnatura: un cambio dentro la sua riga.
    const changes = tableChanges(parsed(source), setCell(parsed(source), 1, 1, "8"));
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect(change.from).toBeGreaterThanOrEqual(second);
      expect(change.to).toBeLessThan(third);
    }
    expect(apply(source, setCell(parsed(source), 1, 1, "8"))).toBe(source.replace("| 10   |", "| 8    |"));
    // Una riga in fondo che non allarga le colonne: si aggiunge, il resto resta.
    const added = tableChanges(parsed(source), insertRows(parsed(source), 3));
    expect(added.every((change) => change.from >= source.length - 1)).toBe(true);
  });

  it("una cella di una sola colonna, e una tabella di una cella", () => {
    expect(serializeTable({ rows: [[""]], aligns: [null] })).toBe("|     |\n| --- |");
    const one = "| x |\n| --- |";
    expect(apply(one, insertRows(parsed(one), 1))).toBe("| x   |\n| --- |\n|     |");
  });

  it("una riga senza pipe ai bordi tiene le sue colonne quando una cella di bordo si svuota", () => {
    const source = "a | b | c\n- | - | -\n1 | 2 | 3\n   4 | 5 | 6";
    const cell = (row: number, col: number, text: string) => apply(source, setCell(parsed(source), row, col, text));
    for (const row of [0, 1, 2]) {
      for (const col of [0, 2]) {
        for (const text of ["", "- x", "# x", "> x", "nuova"]) {
          const want = parsed(source).rows.map((cells, r) => cells.map((old, c) => (r === row && c === col ? text : old)));
          expect(parsed(cell(row, col, text)).rows, `${row},${col} ${text}`).toEqual(want);
        }
      }
    }
    expect(cell(1, 0, "")).toBe("a | b | c\n- | - | -\n|  | 2 | 3 |\n   4 | 5 | 6");
    // Quattro spazi sarebbero codice, e una lista chiuderebbe la tabella.
    expect(cell(2, 0, "x").split("\n")[3]).toBe("   x | 5 | 6");
    expect(cell(1, 0, "- x").split("\n")[2]).toBe("| - x | 2 | 3 |");
  });

  it("una riga senza pipe prende le sue pipe quando la prima cella sembra HTML", () => {
    const source = "a | b\n- | -\n1 | 2";
    for (const text of ["<p", "<div>x", "</div>", "<!-- x", "<?x"]) {
      const result = apply(source, setCell(parsed(source), 1, 0, text));
      expect(result.split("\n")[2], text).toBe(`| ${text} | 2 |`);
      expect(parsed(result).rows, text).toEqual([["a", "b"], [text, "2"]]);
    }
  });

  it("anche l'intestazione senza pipe prende le sue pipe quando la prima cella sembra HTML", () => {
    const source = "a | b\n- | -\n1 | 2";
    const result = apply(source, setCell(parsed(source), 0, 0, "<p"));
    expect(result.split("\n")[0]).toBe("| <p | b |");
    expect(parsed(result).rows).toEqual([["<p", "b"], ["1", "2"]]);
  });

  it("una prima cella con < che non apre HTML lascia la riga senza pipe", () => {
    const source = "a | b\n- | -\n1 | 2";
    for (const text of ["<3", "< 3", "<", "a <b"]) {
      const result = apply(source, setCell(parsed(source), 1, 0, text));
      expect(result.split("\n")[2], text).toBe(`${text} | 2`);
    }
  });

  it("una cella che sembra HTML ma non è la prima lascia la riga senza pipe", () => {
    const source = "a | b\n- | -\n1 | 2";
    const result = apply(source, setCell(parsed(source), 1, 1, "<p"));
    expect(result.split("\n")[2]).toBe("1 | <p");
  });

  it("una riga senza pipe prende le sue pipe con quattro spazi o una tabulazione in testa", () => {
    const source = "a | b\n- | -\n1 | 2\n3 | 4";
    for (const text of ["    codice", "     codice", "\tcodice", " \tcodice"]) {
      const result = apply(source, setCell(parsed(source), 1, 0, text));
      const lines = result.split("\n");
      expect(lines[0]).toBe("a | b");
      expect(lines[1]).toBe("- | -");
      expect(lines[2], text).toBe(`| ${text} | 2 |`);
      expect(lines[3]).toBe("3 | 4");
      expect(parsed(result).rows, text).toEqual([["a", "b"], [text.trim(), "2"], ["3", "4"]]);
    }
    const indented = "a | b\n- | -\n   1 | 2\n3 | 4";
    const result = apply(indented, setCell(parsed(indented), 1, 0, " codice"));
    expect(result.split("\n")).toEqual(["a | b", "- | -", "   |  codice | 2 |", "3 | 4"]);
    expect(parsed(result).rows).toEqual([["a", "b"], ["codice", "2"], ["3", "4"]]);
  });

  it("una riga di una sola cella senza pipe prende le sue pipe per separatori e sottolineature setext", () => {
    const source = "a | b\n- | -\n1\n3 | 4";
    for (const text of ["---", "***", "___", "- - -", "* * *", "_ _ _", "===", "==", "--"]) {
      const result = apply(source, setCell(parsed(source), 1, 0, text));
      const lines = result.split("\n");
      expect(lines[0]).toBe("a | b");
      expect(lines[1]).toBe("- | -");
      expect(lines[2], text).toBe(`| ${text} |`);
      expect(lines[3]).toBe("3 | 4");
      expect(parsed(result).rows, text).toEqual([["a", "b"], [text, ""], ["3", "4"]]);
    }
    const two = "a | b\n- | -\n1 | 2";
    for (const text of ["---", "***", "___", "==="]) {
      expect(apply(two, setCell(parsed(two), 1, 0, text)).split("\n")[2], text).toBe(`${text} | 2`);
    }
  });

  it("pipe e barre rovesciate in una cella non cambiano quante celle ha la riga", () => {
    const texts = [""];
    for (let length = 0, from = 0; length < 5; length++) {
      const to = texts.length;
      for (; from < to; from++) for (const char of ["\\", "|", "a"]) texts.push(texts[from]! + char);
    }
    for (const source of ["| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |", "|a|b|c|\n|-|-|-|\n|1|2|3|", "a|b|c\n-|-|-\n1|2|3"]) {
      for (const text of texts) {
        for (const col of [0, 1, 2]) {
          const next = setCell(parsed(source), 1, col, text);
          for (const written of [apply(source, next), serializeTable(next)]) {
            const row = parseTable(written)?.rows[1];
            if (row?.length !== 3 || row.some((cell, c) => c !== col && cell !== ["1", "2", "3"][c])) expect.fail(`${text} in ${col}:\n${written}`);
          }
        }
      }
    }
  });

  it("scrivere l'intestazione di una colonna che c'è soltanto nel corpo allarga anche il delimitatore", () => {
    const source = "| a |\n| :-- |\n| 1 | 2 |";
    expect(apply(source, setCell(parsed(source), 0, 1, "b"))).toBe("| a | b |\n| :-- | --- |\n| 1 | 2 |");
  });

  it("nessuna modifica, nessun cambiamento", () => {
    const source = "| a |\n| --- |\n| 1 |";
    expect(tableChanges(parsed(source), parsed(source))).toEqual([]);
  });
});

describe("le battute di una cella aperta", () => {
  it("riscrivono la cella da com'era prima: gli spazi di un valore a metà non restano", () => {
    const base = parsed("| A | B |\n| --- | --- |\n|  |  |\n");
    // Dopo «Prova » la sorgente ha la cella con lo spazio in coda.
    const middle = "| A | B |\n| --- | --- |\n| Prova  |  |\n";
    const next = setCell(base, 1, 0, "Prova c");
    const changes = tableChangesSince(base, middle, next);
    let out = middle;
    for (const change of [...changes].reverse()) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
    expect(out).toBe("| A | B |\n| --- | --- |\n| Prova c |  |\n");
  });

  it("tornate al valore di prima rimettono la sorgente di prima", () => {
    const base = parsed("| A | B |\n| --- | --- |\n|  |  |\n");
    const changes = tableChangesSince(base, "| A | B |\n| --- | --- |\n| x |  |\n", base);
    let out = "| A | B |\n| --- | --- |\n| x |  |\n";
    for (const change of [...changes].reverse()) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
    expect(out).toBe(base.source);
  });
});

describe("righe e colonne", () => {
  const data: TableData = { rows: [["h1", "h2"], ["a", "b"], ["c", "d"]], aligns: ["left", null] };

  it("le righe nuove nascono nel corpo, mai sopra l'intestazione", () => {
    expect(insertRows(data, 0).rows).toEqual([["h1", "h2"], ["", ""], ["a", "b"], ["c", "d"]]);
    expect(deleteRows(data, 0, 0)).toBe(data);
    expect(deleteRows(data, 0, 1).rows).toEqual([["h1", "h2"], ["c", "d"]]);
  });

  it("le colonne portano con sé l'allineamento, e l'ultima non si toglie", () => {
    expect(insertColumns(data, 1)).toEqual({
      rows: [["h1", "", "h2"], ["a", "", "b"], ["c", "", "d"]],
      aligns: ["left", null, null],
    });
    expect(deleteColumns(data, 0, 0)).toEqual({ rows: [["h2"], ["b"], ["d"]], aligns: [null] });
    expect(deleteColumns(data, 0, 1)).toBe(data);
  });

  it("gli spostamenti restano nel corpo", () => {
    expect(moveRows(data, 1, 1, 1).rows).toEqual([["h1", "h2"], ["c", "d"], ["a", "b"]]);
    expect(moveRows(data, 1, 1, -1)).toBe(data);
  });

  it("le intestazioni trascinate spostano di più posti in un passo, sempre dentro la tabella", () => {
    const four: TableData = { rows: [["h"], ["a"], ["b"], ["c"]], aligns: [null] };
    expect(moveRows(four, 3, 3, -2).rows).toEqual([["h"], ["c"], ["a"], ["b"]]);
    expect(moveRows(four, 1, 2, 1).rows).toEqual([["h"], ["c"], ["a"], ["b"]]);
    expect(moveRows(four, 3, 3, -3)).toBe(four);
    expect(moveRows(four, 1, 1, 0)).toBe(four);
    const wide: TableData = { rows: [["x", "y", "z"]], aligns: ["left", null, "right"] };
    expect(moveColumns(wide, 0, 0, 2)).toEqual({ rows: [["y", "z", "x"]], aligns: [null, "right", "left"] });
    expect(moveColumns(wide, 0, 0, 3)).toBe(wide);
  });

  it("l'ordinamento legge i numeri come numeri e tiene l'intestazione", () => {
    const numbers: TableData = { rows: [["n"], ["10"], ["9"], ["1"]], aligns: [null] };
    expect(sortRows(numbers, 0, 1, "it").rows).toEqual([["n"], ["1"], ["9"], ["10"]]);
    expect(sortRows(numbers, 0, -1, "it").rows).toEqual([["n"], ["10"], ["9"], ["1"]]);
    const column = (values: string[]): TableData => ({ rows: [["n"], ...values.map((value) => [value])], aligns: [null] });
    const sorted = (values: string[], direction: 1 | -1 = 1, language = "it") => sortRows(column(values), 0, direction, language).rows.slice(1).map((row) => row[0]);
    expect(sorted(["1.2", "1.11", "2"])).toEqual(["1.11", "1.2", "2"]);
    expect(sorted(["-1", "-10", "-2"])).toEqual(["-10", "-2", "-1"]);
    expect(sorted(["1,2", "1,11", "2"])).toEqual(["1,11", "1,2", "2"]);
    expect(sorted(["b", "", "3", "a10", "a9", "-0.5"])).toEqual(["-0.5", "3", "a9", "a10", "b", ""]);
    expect(sorted(["b", "", "3", "a10", "a9", "-0.5"], -1)).toEqual(["b", "a10", "a9", "3", "-0.5", ""]);
    // «1.234» è milleduecentotrentaquattro all'italiana, uno e poco all'inglese.
    expect(sorted(["1.234", "5"], 1, "it")).toEqual(["5", "1.234"]);
    expect(sorted(["1.234", "5"], 1, "en")).toEqual(["1.234", "5"]);
    // L'enfasi attorno al numero non lo cambia; il barrato resta un testo.
    expect(sorted(["10", "**9**", "", "~~a~~", "`2`"])).toEqual(["`2`", "**9**", "10", "~~a~~", ""]);
  });
});

describe("gli appunti", () => {
  it("incollare oltre il bordo allarga la tabella", () => {
    const data: TableData = { rows: [["a", "b"], ["1", "2"]], aligns: [null, null] };
    expect(pasteMatrix(data, { row: 1, col: 1 }, [["x", "y"], ["z", "w"]]).rows).toEqual([
      ["a", "b", ""],
      ["1", "x", "y"],
      ["", "z", "w"],
    ]);
  });

  it("tabulazioni e a capo, nei due versi", () => {
    expect(parseTsv("a\tb\nc\td\n")).toEqual([["a", "b"], ["c", "d"]]);
    expect(parseTsv("solo")).toEqual([["solo"]]);
    expect(parseTsv(" a \t b")).toEqual([["a", "b"]]);
    const data: TableData = { rows: [["a", "b"], ["1", "2"]], aligns: [null, null] };
    expect(rangeTsv(data, { top: 0, left: 0, bottom: 1, right: 1 })).toBe("a\tb\n1\t2\n");
  });

  it("una cella multilinea di un foglio è una cella, e l'a capo si scrive <br>", () => {
    expect(parseTsv('"prima\nseconda\tterza"\tx\r\ny\r\n')).toEqual([["prima\nseconda\tterza", "x"], ["y"]]);
    const data: TableData = { rows: [["a", "b"], ["1", "2"]], aligns: [null, null] };
    const pasted = pasteMatrix(data, { row: 1, col: 0 }, parseTsv('"prima\nseconda"\n'));
    expect(serializeTable(pasted)).toBe("| a                | b   |\n| ---------------- | --- |\n| prima<br>seconda | 2   |");
  });
});

describe("la formattazione delle celle", () => {
  it("il corsivo si distingue dal grassetto per la parità dei marcatori", () => {
    expect(isWrapped("**b**", "*", "*")).toBe(false);
    expect(isWrapped("*i*", "*", "*")).toBe(true);
    expect(isWrapped("***x***", "*", "*")).toBe(true);
    expect(isWrapped("**b**", "**", "**")).toBe(true);
  });

  it("avvolge le celle che non lo sono, e le libera quando lo sono tutte", () => {
    const data: TableData = { rows: [["a", "**b**", ""]], aligns: [null, null, null] };
    const range = { top: 0, left: 0, bottom: 0, right: 2 };
    const bold = toggleWrap(data, [range], "**");
    expect(bold.rows).toEqual([["**a**", "**b**", ""]]);
    expect(toggleWrap(bold, [range], "**").rows).toEqual([["a", "b", ""]]);
  });

  it("più tratti formattati nella cella non sono un tratto solo (D04)", () => {
    expect(isWrapped("**uno** e **due**", "**", "**")).toBe(false);
    expect(isWrapped("*uno* e *due*", "*", "*")).toBe(false);
    expect(isWrapped("~~a~~ e ~~b~~", "~~", "~~")).toBe(false);
    expect(isWrapped("*a **b** c*", "*", "*")).toBe(true);
    expect(isWrapped("***a***", "**", "**")).toBe(true);
    expect(isWrapped("**a \\*\\* b**", "**", "**")).toBe(true);
    expect(isWrapped("**a `**` b**", "**", "**")).toBe(true);
    const data: TableData = { rows: [["**uno** e **due**", "*uno* e *due*"]], aligns: [null, null] };
    const range = { top: 0, left: 0, bottom: 0, right: 1 };
    expect(clearFormatting(data, [range]).rows).toEqual(data.rows);
    expect(toggleWrap(data, [{ ...range, right: 0 }], "**").rows[0]![0]).toBe("****uno** e **due****");
  });

  it("una cella di soli segni non è un testo formattato: cancellare la formattazione non la svuota", () => {
    for (const text of ["====", "~~~~", "== ==", "****", "***"]) {
      const data: TableData = { rows: [[text]], aligns: [null] };
      const range = { top: 0, left: 0, bottom: 0, right: 0 };
      expect(clearFormatting(data, [range]).rows).toEqual([[text]]);
      expect(isWrapped(text, text.slice(0, 2), text.slice(0, 2))).toBe(false);
    }
  });

  it("il codice nella cella usa i backtick che servono al contenuto (D05)", () => {
    const data: TableData = { rows: [["a`b", "`x", "a ``b`` c", " y "]], aligns: [null, null, null, null] };
    const range = { top: 0, left: 0, bottom: 0, right: 3 };
    const code = toggleWrap(data, [range], "`");
    expect(code.rows).toEqual([["``a`b``", "`` `x ``", "```a ``b`` c```", "`  y  `"]]);
    expect(code.rows[0]!.every((cell) => isWrapped(cell, "`", "`"))).toBe(true);
    expect(toggleWrap(code, [range], "`").rows).toEqual(data.rows);
    expect(clearFormatting(code, [range]).rows).toEqual(data.rows);
    expect(isWrapped("`a` e `b`", "`", "`")).toBe(false);
  });

  it("cancellare la formattazione toglie i marcatori che avvolgono la cella", () => {
    const data: TableData = { rows: [["**_a_**", "`x`", "a **b**"]], aligns: [null, null, null] };
    expect(clearFormatting(data, [{ top: 0, left: 0, bottom: 0, right: 2 }]).rows).toEqual([["a", "x", "a **b**"]]);
  });
});

describe("i nomi delle colonne", () => {
  it("sono quelli di un foglio di calcolo", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });
});

describe("il commento in una cella", () => {
  it("nasconde anche un testo con una barra in fondo o un commento dentro", () => {
    const data: TableData = { rows: [["C:\\foto\\", "a %%b%% c", "x"]], aligns: [null, null, null] };
    const range = { top: 0, left: 0, bottom: 0, right: 2 };
    expect(toggleWrap(data, [range], "%%", "%%", hideable).rows[0]).toEqual(["%%C:\\foto\\ %%", "%%a b c%%", "%%x%%"]);
  });
});
