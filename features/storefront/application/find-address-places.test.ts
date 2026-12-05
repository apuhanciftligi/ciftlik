import { describe, expect, it } from "vitest";

import { findAddressPlacesAction } from "@/features/storefront/application/find-address-places";

describe("findAddressPlacesAction", () => {
  it("lists our own province first, then ilçe answers, then mahalles", async () => {
    const { places } = await findAddressPlacesAction({ neighborhood: "Bahçelievler" });
    const firstOther = places.findIndex((p) => p.city !== "Malatya");
    expect(places.slice(0, firstOther).every((p) => p.city === "Malatya")).toBe(true);
    expect(places.slice(firstOther).some((p) => p.city === "Malatya")).toBe(false);
    expect(places[firstOther]).toMatchObject({ kind: "district", district: "Bahçelievler" });
  });

  it("answers bad input with no places instead of throwing", async () => {
    expect(await findAddressPlacesAction({ neighborhood: "x".repeat(500) })).toEqual({ places: [] });
    expect(await findAddressPlacesAction("Bahçelievler")).toEqual({ places: [] });
  });
});
