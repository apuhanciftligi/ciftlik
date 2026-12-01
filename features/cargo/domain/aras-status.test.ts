import { describe, expect, it } from "vitest";

import {
  arasShipmentState,
  arasSyncTarget,
  combineArasStates,
} from "@/features/cargo/domain/aras-status";

describe("arasShipmentState", () => {
  it.each([1, 2, 3, 4, 5, 7])("DURUM_KODU %i on a normal shipment is in transit", (code) => {
    expect(arasShipmentState(code, 1)).toBe("in_transit");
  });

  it("DURUM_KODU 6 is delivered", () => {
    expect(arasShipmentState(6, 1)).toBe("delivered");
    expect(arasShipmentState(6, null)).toBe("delivered");
  });

  it("a redirected (TIP_KODU 2) shipment still counts by its status", () => {
    expect(arasShipmentState(6, 2)).toBe("delivered");
    expect(arasShipmentState(7, 2)).toBe("in_transit");
  });

  it("a return (TIP_KODU 3) is returned, even when Aras says delivered", () => {
    expect(arasShipmentState(6, 3)).toBe("returned");
    expect(arasShipmentState(2, 3)).toBe("returned");
    expect(arasShipmentState(null, 3)).toBe("returned");
  });

  it("unknown or missing codes are null", () => {
    expect(arasShipmentState(null, null)).toBeNull();
    expect(arasShipmentState(0, 1)).toBeNull();
    expect(arasShipmentState(8, 1)).toBeNull();
  });
});

describe("combineArasStates", () => {
  it("no rows → null", () => {
    expect(combineArasStates([])).toBeNull();
  });

  it("a return anywhere wins", () => {
    expect(combineArasStates(["delivered", "returned"])).toBe("returned");
  });

  it("delivered only when every row is delivered", () => {
    expect(combineArasStates(["delivered", "delivered"])).toBe("delivered");
    expect(combineArasStates(["delivered", "in_transit"])).toBe("in_transit");
    expect(combineArasStates(["delivered", null])).toBe("in_transit");
  });

  it("only unknown rows → null", () => {
    expect(combineArasStates([null, null])).toBeNull();
  });
});

describe("arasSyncTarget", () => {
  it("confirmed + in transit → shipped", () => {
    expect(arasSyncTarget("confirmed", "in_transit")).toBe("shipped");
  });

  it("shipped + in transit → nothing (already there)", () => {
    expect(arasSyncTarget("shipped", "in_transit")).toBeNull();
  });

  it("confirmed or shipped + delivered → delivered", () => {
    expect(arasSyncTarget("confirmed", "delivered")).toBe("delivered");
    expect(arasSyncTarget("shipped", "delivered")).toBe("delivered");
  });

  it("returned or unknown → nothing", () => {
    expect(arasSyncTarget("confirmed", "returned")).toBeNull();
    expect(arasSyncTarget("shipped", "returned")).toBeNull();
    expect(arasSyncTarget("confirmed", null)).toBeNull();
    expect(arasSyncTarget("shipped", null)).toBeNull();
  });
});
