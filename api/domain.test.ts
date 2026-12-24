import { describe, expect, it } from "vitest";
import { looseCases, pickSubcontractor, sellablePallets, type SubcontractorPick } from "./index";

const subs: SubcontractorPick[] = [
  { id: 1, name: "SoCal", status: "active", palletCapacity: 4, rateCents: 18000, serviceStates: ["CA"], zipPrefixes: ["906"] },
  { id: 2, name: "Paused", status: "paused", palletCapacity: 10, rateCents: 1000, serviceStates: ["CA"], zipPrefixes: [] },
  { id: 3, name: "Pacific", status: "active", palletCapacity: 6, rateCents: 24000, serviceStates: ["OR"], zipPrefixes: [] },
  { id: 4, name: "Cheap but small", status: "active", palletCapacity: 1, rateCents: 500, serviceStates: ["CA"], zipPrefixes: ["917"] },
];

describe("pallet math", () => {
  it("floors partial pallets and never sells them", () => {
    expect(sellablePallets(370, 125)).toBe(2);
    expect(looseCases(370, 125)).toBe(120);
    expect(sellablePallets(178, 100)).toBe(1);
    expect(looseCases(178, 100)).toBe(78);
    expect(sellablePallets(0, 125)).toBe(0);
    expect(sellablePallets(124, 125)).toBe(0);
  });
});

describe("subcontractor assignment", () => {
  it("picks the cheapest active carrier that covers the state or zip and has capacity", () => {
    expect(pickSubcontractor(subs, "ca", "90603", 2)?.name).toBe("SoCal");
    expect(pickSubcontractor(subs, "CA", "91761", 1)?.name).toBe("Cheap but small");
    expect(pickSubcontractor(subs, "CA", "91761", 3)?.name).toBe("SoCal");
  });

  it("leaves the order unassigned when nobody covers it", () => {
    expect(pickSubcontractor(subs, "AZ", "85004", 1)).toBeNull();
    expect(pickSubcontractor(subs, "OR", "97201", 8)).toBeNull();
  });
});
