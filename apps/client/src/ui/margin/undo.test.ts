import { describe, expect, it } from "vitest";
import { currentTab, defaultLayout, movedBox, movedTab, picked, renamedTab, withBox, withHeight, withoutBox, withoutTab, withTab, type MarginLayout } from "./model";
import { resetLayout, withBoxBack, withoutReset, withTabBack } from "./undo";

const ids = (layout: { tabs: readonly { id: string; group: string }[] }, group: string) =>
  layout.tabs.filter((x) => x.group === group).map((x) => x.id);

describe("ui/margin/undo", () => {
  it("senza altri cambi, «Annulla» delle schede di serie torna esattamente a prima", () => {
    const fresh = withTab(renamedTab(defaultLayout(), "n1", "Mia"), "vault", "Bozze", "note");
    const before = picked(withoutTab(picked(fresh.layout, "n2"), "n3"), fresh.id);
    expect(withoutReset(resetLayout(before), before)).toEqual(before);
  });

  it("una scheda di serie eliminata o spostata dopo resta eliminata o spostata", () => {
    const before = renamedTab(defaultLayout(), "n1", "Mia");
    const now = movedTab(withoutTab(resetLayout(before), "n2"), "n3", 0);
    const back = withoutReset(now, before);
    expect(ids(back, "nota")).toEqual(["n3", "n1"]);
    expect(back.tabs.find((x) => x.id === "n1")?.name).toBe("Mia");
  });

  it("i riquadri si uniscono uno per uno: ciò che c'era torna, ciò che si è cambiato dopo resta", () => {
    const doc = (id: string) => ({ id, kind: "document" as const });
    const boxesOf = (layout: MarginLayout) => layout.tabs.find((x) => x.id === "n1")!.boxes.map((b) => [b.view, b.h]);
    const height = (from: MarginLayout, view: string, h: number | "fill") => withHeight(from, "n1", view, h, new Map());
    const before = withBox(height(defaultLayout(), "history", 200), "n1", doc("backlinks"), 300);
    const reset = resetLayout(before);
    const undone = (now: MarginLayout) => boxesOf(withoutReset(now, before));
    // Tolto dopo: non torna. Gli altri come prima.
    expect(undone(withoutBox(reset, "n1", "outline"))).toEqual([["history", 200], ["backlinks", 300]]);
    // L'altezza cambiata dopo vince su quella di prima.
    expect(undone(height(reset, "outline", 150))).toEqual([["outline", 150], ["history", 200], ["backlinks", 300]]);
    // L'ordine cambiato dopo resta, e chi torna tiene il suo posto in fondo.
    expect(undone(movedBox(reset, "n1", "history", 0))).toEqual([["history", 200], ["outline", "fit"], ["backlinks", 300]]);
    // Messo dopo, anche lui a un'altezza sua: vale quello di adesso.
    expect(undone(withBox(reset, "n1", doc("backlinks"), 400))).toEqual([["outline", "fit"], ["history", 200], ["backlinks", 400]]);
    // Un riquadro tolto prima delle schede di serie non resta per averle rimesse.
    const less = withoutBox(before, "n1", "outline");
    expect(boxesOf(withoutReset(resetLayout(less), less))).toEqual([["history", 200], ["backlinks", 300]]);
  });

  it("l'unione non mette due riquadri a filo: resta quello scelto dopo", () => {
    const doc = { id: "backlinks", kind: "document" as const };
    const before = withHeight(withBox(defaultLayout(), "n1", doc, "fit"), "n1", "backlinks", "fill", new Map());
    const now = withHeight(resetLayout(before), "n1", "outline", "fill", new Map());
    const n1 = withoutReset(now, before).tabs.find((x) => x.id === "n1")!;
    expect(n1.boxes.filter((b) => b.h === "fill").map((b) => b.view)).toEqual(["outline"]);
    expect(n1.boxes).toHaveLength(3);
  });

  it("a ogni gruppo resta almeno una scheda", () => {
    const before = withoutTab(withoutTab(defaultLayout(), "n2"), "n3");
    const now = withoutTab(resetLayout(before), "n1");
    expect(ids(withoutReset(now, before), "nota").length).toBeGreaterThan(0);
  });

  it("la scheda eliminata torna quella scelta solo se non se n'è scelta un'altra", () => {
    const before = picked(defaultLayout(), "n2");
    const tab = before.tabs.find((x) => x.id === "n2")!;
    const now = withoutTab(before, "n2");
    const heir = currentTab(now, "nota")!.id;
    expect(currentTab(withTabBack(now, tab, 1, heir), "nota")?.id).toBe("n2");
    expect(currentTab(withTabBack(picked(now, "n3"), tab, 1, heir), "nota")?.id).toBe("n3");
  });

  it("un riquadro a filo che torna dove ce n'è già uno prende un'altezza sua", () => {
    const now = withoutTab(defaultLayout(), "n1");
    const back = withBoxBack(now, { id: "n1", group: "nota" }, { id: "history", kind: "document" }, "fill", 1);
    const host = back.tabs.find((x) => x.boxes.some((b) => b.view === "history"))!;
    expect(host.group).toBe("nota");
    expect(host.boxes.filter((b) => b.h === "fill")).toHaveLength(1);
  });
});
