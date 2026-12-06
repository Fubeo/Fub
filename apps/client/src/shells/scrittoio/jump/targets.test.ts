// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { collectJumpTargets } from "./targets";

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

describe("jump/targets (T5)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("orders targets in reading order (14px rows, then left-to-right) and skips hidden/disabled/covered", () => {
    const app = document.createElement("div");
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);

    const b1 = document.createElement("button");
    b1.id = "top-right";
    b1.getBoundingClientRect = () => rect(200, 16, 40, 20);

    const b2 = document.createElement("button");
    b2.id = "top-left";
    b2.getBoundingClientRect = () => rect(20, 18, 40, 20);

    const b3 = document.createElement("button");
    b3.id = "bottom";
    b3.getBoundingClientRect = () => rect(10, 100, 40, 20);

    const hidden = document.createElement("button");
    hidden.hidden = true;
    hidden.getBoundingClientRect = () => rect(10, 200, 40, 20);

    const disabled = document.createElement("button");
    disabled.disabled = true;
    disabled.getBoundingClientRect = () => rect(10, 240, 40, 20);

    const covered = document.createElement("button");
    covered.id = "covered";
    covered.getBoundingClientRect = () => rect(10, 280, 40, 20);

    const overlay = document.createElement("div");

    app.append(b1, b2, b3, hidden, disabled, covered, overlay);

    const found = collectJumpTargets({
      root: app,
      elementFromPoint: (x, y) => {
        if (y >= 280) return overlay;
        if (y >= 100) return b3;
        return x < 100 ? b2 : b1;
      },
    });

    expect(found.map((t) => t.el.id)).toEqual(["top-left", "top-right", "bottom"]);
  });
});
