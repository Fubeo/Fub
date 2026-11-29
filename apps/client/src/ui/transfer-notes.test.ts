import { describe, expect, it } from "vitest";

import samples from "../__fixtures__/mirror-samples.json";
import type { ExportReport, TransferNote } from "../host/contract-settings";
import { transferNoteLine, transferNoteText } from "./transfer-notes";

describe("le righe del rapporto di un trasferimento", () => {
  it("una riga con la sua chiave arriva dal Rust com'è e si legge in italiano", () => {
    const notes = (samples.ExportReport as unknown as ExportReport[]).flatMap((report) => report.log);
    const keyed = notes.find((note) => note.text !== undefined);
    expect(keyed?.text).toEqual({ key: "transfer.limit.reached" });
    const note: TransferNote = {
      level: "warning",
      message: "stopped after 2 notes",
      entry: "Diario.zip",
      text: { key: "transfer.limit.reached", args: [{ name: "limit", value: { kind: "int", value: 2 } }] },
    };
    expect(transferNoteLine(note)).toBe("Diario.zip: L'importazione si è fermata a 2 note");
  });

  it("una riga senza chiave, o con una chiave sconosciuta, mostra il ripiego", () => {
    const plain: TransferNote = { level: "info", message: "fallback", entry: null };
    expect(transferNoteLine(plain)).toBe("fallback");
    expect(transferNoteText({ ...plain, text: { key: "terzi.nota" } })).toBe("fallback");
  });
});
