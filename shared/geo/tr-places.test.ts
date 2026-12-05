import { describe, expect, it } from "vitest";

import {
  buildPlaceIndex,
  findPlaces,
  listDistricts,
  listNeighborhoods,
  placeKey,
} from "@/shared/geo/tr-places";
import { TR_NEIGHBORHOODS_DATA } from "@/shared/geo/tr-neighborhoods.data";
import { TR_PROVINCES } from "@/shared/geo/tr-province";

describe("placeKey", () => {
  it("folds Turkish letters and drops the keyword the customer adds", () => {
    expect(placeKey("SARIYER MAHALLESİ")).toBe("sariyer");
    expect(placeKey("Bahçelievler Mah.")).toBe("bahcelievler");
    expect(placeKey("bahcelievler mh")).toBe("bahcelievler");
    expect(placeKey("Akören Köyü")).toBe("akoren");
    expect(placeKey("Sarıyer (Naldöken Köyü)")).toBe("sariyer");
  });

  it("keeps a name that is only a keyword-looking word", () => {
    expect(placeKey("Mahalle")).toBe("mahalle");
  });
});

describe("findPlaces (PTT data)", () => {
  it("uses the 81 provinces exactly as written elsewhere in the app", () => {
    const cities = new Set(
      TR_NEIGHBORHOODS_DATA.split("\n")
        .filter((line) => line.startsWith("@"))
        .map((line) => line.slice(1).split("|")[0]),
    );
    expect([...cities].sort()).toEqual([...TR_PROVINCES].sort());
  });

  it("lists every place a common mahalle name means", () => {
    const places = findPlaces({ neighborhood: "Bahçelievler" });
    expect(places.length).toBeGreaterThan(100);
    // …the İstanbul ilçe of the same name among them.
    expect(places).toContainEqual(
      expect.objectContaining({ kind: "district", city: "İstanbul", district: "Bahçelievler" }),
    );
  });

  it("narrows by the il the customer gave", () => {
    const places = findPlaces({ neighborhood: "Bahçelievler Mah.", city: "MALATYA" });
    expect(places.map((p) => p.district).sort()).toEqual(
      ["Arguvan", "Battalgazi", "Hekimhan", "Kuluncak", "Yazıhan"],
    );
  });

  it("gives one answer, with its postal code, when il and ilçe are known", () => {
    expect(
      findPlaces({ neighborhood: "bahcelievler", district: "battalgazi", city: "Malatya" }),
    ).toEqual([
      {
        kind: "neighborhood",
        city: "Malatya",
        district: "Battalgazi",
        neighborhood: "Bahçelievler",
        postal_code: "44210",
      },
    ]);
  });

  it("offers the ilçe for a name that is one (Sarıyer)", () => {
    expect(findPlaces({ neighborhood: "Sarıyer Mahallesi", city: "İstanbul" })).toEqual([
      { kind: "district", city: "İstanbul", district: "Sarıyer", neighborhood: "", postal_code: "" },
    ]);
  });

  it("finds the il of an ilçe given alone", () => {
    expect(findPlaces({ district: "Battalgazi" })).toEqual([
      { kind: "district", city: "Malatya", district: "Battalgazi", neighborhood: "", postal_code: "" },
    ]);
  });

  it("never offers 'Merkez' as an ilçe answer", () => {
    expect(findPlaces({ district: "Merkez" })).toEqual([]);
  });

  it("returns nothing rather than contradict the il the customer wrote", () => {
    expect(findPlaces({ neighborhood: "Fırat", district: "Battalgazi", city: "Ankara" })).toEqual([]);
  });

  it("returns nothing for an unknown name or an empty query", () => {
    expect(findPlaces({ neighborhood: "Böyle Bir Yer Yok" })).toEqual([]);
    expect(findPlaces({})).toEqual([]);
  });
});

describe("buildPlaceIndex", () => {
  it("keeps village quarters under their own name", () => {
    const index = buildPlaceIndex("@Elazığ|Maden\nSarıyer (Naldöken Köyü)|23402");
    expect(findPlaces({ neighborhood: "Sarıyer" }, index)).toEqual([
      {
        kind: "neighborhood",
        city: "Elazığ",
        district: "Maden",
        neighborhood: "Sarıyer (Naldöken Köyü)",
        postal_code: "23402",
      },
    ]);
  });
});

describe("listDistricts / listNeighborhoods", () => {
  it("lists an il's ilçeler alphabetically, whatever the case it is written in", () => {
    expect(listDistricts("MALATYA")).toEqual([
      "Akçadağ", "Arapgir", "Arguvan", "Battalgazi", "Darende", "Doğanşehir",
      "Doğanyol", "Hekimhan", "Kale", "Kuluncak", "Pütürge", "Yazıhan", "Yeşilyurt",
    ]);
    expect(listDistricts("Isparta")).toContain("Merkez");
  });

  it("lists an ilçe's mahalles with their postal codes", () => {
    const places = listNeighborhoods("Malatya", "battalgazi");
    expect(places.length).toBeGreaterThan(50);
    expect(places).toContainEqual(
      expect.objectContaining({ neighborhood: "Fırat", postal_code: "44320" }),
    );
    const names = places.map((p) => p.neighborhood);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "tr")));
  });

  it("returns [] for names not in the list", () => {
    expect(listDistricts("Atlantis")).toEqual([]);
    expect(listNeighborhoods("Malatya", "Kadıköy")).toEqual([]);
  });
});
