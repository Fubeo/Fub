import { describe, expect, it } from "vitest";
import { alphabetWithout, buildJumpLabels, JUMP_ALPHABET } from "./labels";

describe("jump/labels (T5)", () => {
  it("excludes the own shortcut letter and preserves home-row order", () => {
    const abc = alphabetWithout("j");
    expect(abc.includes("j")).toBe(false);
    expect(abc.length).toBe(JUMP_ALPHABET.length - 1);
    expect(abc.startsWith("asdfghkl")).toBe(true);
  });

  it("produces prefix-free labels even when count exceeds alphabet size", () => {
    const labels = buildJumpLabels(60, alphabetWithout("j"));
    expect(labels).toHaveLength(60);
    expect(new Set(labels).size).toBe(60);
    for (let i = 0; i < labels.length; i++) {
      for (let j = 0; j < labels.length; j++) {
        if (i === j) continue;
        expect(labels[j]!.startsWith(labels[i]!), `${labels[i]} is prefix of ${labels[j]}`).toBe(false);
      }
    }
  });
});
