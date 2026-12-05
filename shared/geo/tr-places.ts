/**
 * Which il / ilçe a mahalle (or a bare ilçe name) belongs to, from PTT's list.
 *
 * Owner request 2026-12-05: a customer who types only "Sarıyer Mahallesi" or
 * "Bahçelievler Mah." should get İl, İlçe and posta kodu filled for them, and
 * when the name exists in more than one place (Bahçelievler: 220 of them),
 * pick theirs from a list instead of us guessing.
 *
 * Local data, no Google call (CLAUDE.md §8): the list ships with the server
 * code (tr-neighborhoods.data.ts, ~1.9 MB) and is indexed once per server
 * instance, on first use. Pure apart from that lazy index, so the matching is
 * unit-tested against the real data.
 */
import "server-only";

import { normalizeProvince } from "@/shared/geo/tr-province";
import { TR_NEIGHBORHOODS_DATA } from "@/shared/geo/tr-neighborhoods.data";

export interface PlaceCandidate {
  /** "neighborhood": a PTT mahalle/köy. "district": the name is an ilçe
   *  ("Sarıyer"), so only il + ilçe are known. */
  kind: "neighborhood" | "district";
  city: string;
  district: string;
  /** As it goes in the Mahalle field ("Bahçelievler", "Sarıyer (Naldöken
   *  Köyü)"); "" for a district. */
  neighborhood: string;
  /** Five digits, or "" for a district (an ilçe has many). */
  postal_code: string;
}

export interface PlaceQuery {
  neighborhood?: string | undefined;
  district?: string | undefined;
  city?: string | undefined;
}

/** Keywords a customer writes after the name; none of them is part of it. */
const TRAILING_WORDS = new Set(["mahallesi", "mahalle", "mah", "mh", "koyu", "koy", "ilcesi"]);

/**
 * Comparison key of a place name: ASCII-folded, punctuation and a trailing
 * "Mah." / "Köyü" dropped, and for "Sarıyer (Naldöken Köyü)" only the part
 * before the brackets — that is the name the customer types.
 */
export function placeKey(raw: string): string {
  const words = normalizeProvince(raw.replace(/\(.*$/u, ""))
    .replace(/[.,:;'"’]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && TRAILING_WORDS.has(words.at(-1) ?? "")) words.pop();
  return words.join(" ");
}

interface DistrictEntry {
  district: string;
  neighborhoods: PlaceCandidate[];
}

interface PlaceIndex {
  neighborhoods: ReadonlyMap<string, readonly PlaceCandidate[]>;
  districts: ReadonlyMap<string, readonly PlaceCandidate[]>;
  /** il key → ilçe key → its mahalles, in PTT's (alphabetical) order. */
  tree: ReadonlyMap<string, ReadonlyMap<string, DistrictEntry>>;
}

function push(map: Map<string, PlaceCandidate[]>, key: string, value: PlaceCandidate) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Indexes the "@İl|İlçe" / "Mahalle|posta kodu" text the build script writes. */
export function buildPlaceIndex(data: string): PlaceIndex {
  const neighborhoods = new Map<string, PlaceCandidate[]>();
  const districts = new Map<string, PlaceCandidate[]>();
  const tree = new Map<string, Map<string, DistrictEntry>>();
  let city = "";
  let district = "";
  let entry: DistrictEntry | null = null;
  for (const line of data.split("\n")) {
    const [left = "", right = ""] = line.split("|");
    if (left.startsWith("@")) {
      city = left.slice(1);
      district = right;
      entry = { district, neighborhoods: [] };
      const cityKey = placeKey(city);
      const cityDistricts = tree.get(cityKey) ?? new Map<string, DistrictEntry>();
      cityDistricts.set(placeKey(district), entry);
      tree.set(cityKey, cityDistricts);
      // "Merkez" is no one's answer to "which district?": it exists in
      // dozens of provinces and says nothing on its own.
      if (placeKey(district) !== "merkez") {
        push(districts, placeKey(district), {
          kind: "district",
          city,
          district,
          neighborhood: "",
          postal_code: "",
        });
      }
    } else if (left !== "") {
      const place: PlaceCandidate = {
        kind: "neighborhood",
        city,
        district,
        neighborhood: left,
        postal_code: right,
      };
      push(neighborhoods, placeKey(left), place);
      entry?.neighborhoods.push(place);
    }
  }
  return { neighborhoods, districts, tree };
}

let index: PlaceIndex | null = null;
function placeIndex(): PlaceIndex {
  index ??= buildPlaceIndex(TR_NEIGHBORHOODS_DATA);
  return index;
}

/**
 * Every place the query can mean, unordered.
 *
 * With a mahalle name: the mahalles of that name, plus the ilçe of that name
 * (a customer who wrote "Sarıyer Mahallesi" may well mean İstanbul/Sarıyer).
 * Without one: the ilçe of the given district name. A city or district the
 * customer already gave narrows the result; one that matches nothing gives an
 * empty result rather than overruling what they wrote.
 */
export function findPlaces(query: PlaceQuery, data: PlaceIndex = placeIndex()): PlaceCandidate[] {
  const neighborhoodKey = placeKey(query.neighborhood ?? "");
  const districtKey = placeKey(query.district ?? "");
  const cityKey = placeKey(query.city ?? "");

  let found: readonly PlaceCandidate[];
  if (neighborhoodKey !== "") {
    found = [
      ...(data.neighborhoods.get(neighborhoodKey) ?? []),
      ...(districtKey === "" ? (data.districts.get(neighborhoodKey) ?? []) : []),
    ];
  } else if (districtKey !== "") {
    found = data.districts.get(districtKey) ?? [];
  } else {
    return [];
  }

  return found.filter(
    (place) =>
      (cityKey === "" || placeKey(place.city) === cityKey) &&
      (districtKey === "" || neighborhoodKey === "" || placeKey(place.district) === districtKey),
  );
}

/** The ilçe names of an il, alphabetical; [] for a name that is no il. */
export function listDistricts(city: string, data: PlaceIndex = placeIndex()): string[] {
  const districts = data.tree.get(placeKey(city));
  if (!districts) return [];
  return [...districts.values()]
    .map((entry) => entry.district)
    .sort((a, b) => a.localeCompare(b, "tr"));
}

/** The mahalles (and villages) of an ilçe, alphabetical; [] when the il or
 *  ilçe is not in the list. */
export function listNeighborhoods(
  city: string,
  district: string,
  data: PlaceIndex = placeIndex(),
): PlaceCandidate[] {
  const entry = data.tree.get(placeKey(city))?.get(placeKey(district));
  if (!entry) return [];
  return [...entry.neighborhoods].sort((a, b) => a.neighborhood.localeCompare(b.neighborhood, "tr"));
}
