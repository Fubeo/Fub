import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCurrentWorkspace,
  currentWorkspaceId,
  forgetWorkspaces,
  lastLoadedWorkspaceId,
  setCurrentWorkspace,
} from "./workspace-current";

beforeEach(() => {
  forgetWorkspaces();
});

describe("workspace-current", () => {
  it("clearCurrentWorkspace toglie il corrente e ricorda l'ultimo caricato", () => {
    setCurrentWorkspace("a");
    clearCurrentWorkspace();
    expect(currentWorkspaceId()).toBeNull();
    expect(lastLoadedWorkspaceId()).toBe("a");
  });

  it("forgetWorkspaces dimentica tutti e due", () => {
    setCurrentWorkspace("a");
    forgetWorkspaces();
    expect(currentWorkspaceId()).toBeNull();
    expect(lastLoadedWorkspaceId()).toBeNull();
  });

  it("setCurrentWorkspace(null) non cancella l'ultimo caricato", () => {
    setCurrentWorkspace("a");
    setCurrentWorkspace(null);
    expect(currentWorkspaceId()).toBeNull();
    expect(lastLoadedWorkspaceId()).toBe("a");
  });
});
