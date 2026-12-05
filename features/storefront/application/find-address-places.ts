"use server";

/**
 * Address form, from PTT's list (shared/geo/tr-places.ts):
 *
 *   - which il / ilçe / posta kodu does the mahalle the customer wrote belong
 *     to? The form fills the fields itself when there is one answer, and lists
 *     the answers when there are several ("Bahçelievler" exists in 220 places);
 *   - the ilçe list of an il and the mahalle list of an ilçe, for the İl →
 *     İlçe → Mahalle pickers.
 *
 * Read-only and local: no database, no Google call, no session needed — a
 * guest types the address too. Input is capped, and so is the answer.
 */
import { z } from "zod";

import { DELIVERY_PROVINCE } from "@/features/storefront/domain/storefront.config";
import {
  findPlaces,
  listDistricts,
  listNeighborhoods,
  type PlaceCandidate,
} from "@/shared/geo/tr-places";
import { isSameProvince } from "@/shared/geo/tr-province";

const MAX_PLACES = 300;

const querySchema = z.object({
  neighborhood: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
});

/**
 * Our own province first (most customers are there), then whole ilçe answers,
 * then mahalles, then village quarters ("… (… Köyü)"), each alphabetical.
 */
function rank(place: PlaceCandidate): number {
  const home = isSameProvince(place.city, DELIVERY_PROVINCE) ? 0 : 4;
  if (place.kind === "district") return home;
  return home + (place.neighborhood.includes("(") ? 2 : 1);
}

export async function findAddressPlacesAction(
  query: unknown,
): Promise<{ places: PlaceCandidate[] }> {
  const parsed = querySchema.safeParse(query);
  if (!parsed.success) return { places: [] };

  const places = findPlaces(parsed.data)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.city.localeCompare(b.city, "tr") ||
        a.district.localeCompare(b.district, "tr") ||
        a.neighborhood.localeCompare(b.neighborhood, "tr"),
    )
    .slice(0, MAX_PLACES);
  return { places };
}

const citySchema = z.string().trim().min(1).max(80);

export async function listAddressDistrictsAction(
  city: unknown,
): Promise<{ districts: string[] }> {
  const parsed = citySchema.safeParse(city);
  if (!parsed.success) return { districts: [] };
  return { districts: listDistricts(parsed.data) };
}

const districtQuerySchema = z.object({ city: citySchema, district: citySchema });

export async function listAddressNeighborhoodsAction(
  query: unknown,
): Promise<{ neighborhoods: PlaceCandidate[] }> {
  const parsed = districtQuerySchema.safeParse(query);
  if (!parsed.success) return { neighborhoods: [] };
  return { neighborhoods: listNeighborhoods(parsed.data.city, parsed.data.district) };
}
