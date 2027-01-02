// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCK_MOVE_ACTION, BLOCK_SYNC_ACTION, TABLE_SHEET_ACTION } from "../editors/text/profiles/markdown/cursor-actions";
import { t } from "../i18n/strings";
import { hasCommandForm, openCommandForm } from "../ui/commands";

const fake = vi.hoisted(() => ({ run: vi.fn(), notify: vi.fn(), remember: vi.fn() }));
vi.mock("./document-controller-modes", () => ({ runEditorAction: fake.run }));
vi.mock("../ui/notify", () => ({ notify: fake.notify }));
vi.mock("./command-memory", () => ({ rememberCommand: fake.remember }));

const { registerCursorCommandForms } = await import("./cursor-command-forms");

describe("i comandi del cursore dalla palette", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["note.block.move", BLOCK_MOVE_ACTION, "commands.cursor.block"],
    ["note.block.sync", BLOCK_SYNC_ACTION, "commands.cursor.block"],
    ["note.table.sheet", TABLE_SHEET_ACTION, "commands.cursor.table"],
  ] as const)("%s fa il gesto della nota, e se non può dice dove mettere il cursore", (command, action, missing) => {
    const remove = registerCursorCommandForms();
    fake.run.mockReturnValueOnce("done");
    openCommandForm(command);
    expect(fake.run).toHaveBeenLastCalledWith(action);
    expect(fake.remember).toHaveBeenCalledWith(command);
    expect(fake.notify).not.toHaveBeenCalled();

    for (const outcome of ["nothing", "unavailable"]) {
      fake.run.mockReturnValueOnce(outcome);
      openCommandForm(command);
      expect(fake.notify).toHaveBeenLastCalledWith(t(missing), "info");
    }
    expect(fake.remember).toHaveBeenCalledTimes(1);
    remove();
    expect(hasCommandForm(command)).toBe(false);
  });
});
