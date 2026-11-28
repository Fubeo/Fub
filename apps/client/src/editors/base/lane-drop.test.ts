// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { BASE_DOC_MIME } from "./calendar";
import { laneDropTarget } from "./lane-drop";

describe("la corsia della bacheca sotto una scheda trascinata", () => {
  it("si accende sotto la scheda, si spegne quando la scheda esce o cade", () => {
    const lane = document.createElement("div");
    const card = lane.appendChild(document.createElement("div"));
    document.body.append(lane);
    const drop = vi.fn();
    laneDropTarget(lane, drop);
    lane.dispatchEvent(new Event("dragover", { cancelable: true }));
    expect(lane.dataset.over).toBe("true");
    // Dentro la corsia, sopra una sua scheda: resta accesa.
    const inside = new Event("dragleave");
    Object.defineProperty(inside, "relatedTarget", { value: card });
    lane.dispatchEvent(inside);
    expect(lane.dataset.over).toBe("true");
    lane.dispatchEvent(new Event("dragleave"));
    expect(lane.dataset.over).toBeUndefined();
    lane.dispatchEvent(new Event("dragover", { cancelable: true }));
    const dropped = new Event("drop", { cancelable: true });
    Object.defineProperty(dropped, "dataTransfer", { value: { getData: (type: string) => (type === BASE_DOC_MIME ? "nota.md" : "") } });
    lane.dispatchEvent(dropped);
    expect(lane.dataset.over).toBeUndefined();
    expect(drop).toHaveBeenCalledWith("nota.md");
    lane.remove();
  });
});
