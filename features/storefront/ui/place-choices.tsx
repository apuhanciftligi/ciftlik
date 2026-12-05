"use client";

/**
 * "Bahçelievler" is a mahalle in 220 places: the address form asks which one
 * instead of guessing. Each answer is one big button (our customers are mostly
 * 50+); a long list gets a box to narrow it by il or ilçe.
 */
import { useId, useMemo, useState } from "react";

import { ShopButton } from "@/features/storefront/ui/kit/shop-button";
import { ShopInput } from "@/features/storefront/ui/kit/shop-field";
import { normalizeProvince } from "@/shared/geo/tr-province";

// Type only: erased at build, so the server-only data never reaches the browser.
import type { PlaceCandidate } from "@/shared/geo/tr-places";

/** Past this many answers, show the narrowing box. */
const FILTER_FROM = 8;
/** Buttons rendered at once; the box narrows the rest. */
const SHOWN = 30;

export function PlaceChoices({
  asked,
  places,
  onPick,
  onDismiss,
}: {
  /** What the customer wrote, quoted back in the question. */
  asked: string;
  places: readonly PlaceCandidate[];
  onPick: (place: PlaceCandidate) => void;
  onDismiss: () => void;
}) {
  const headingId = useId();
  const [filter, setFilter] = useState("");
  const matching = useMemo(() => {
    const words = normalizeProvince(filter).split(" ").filter(Boolean);
    if (words.length === 0) return places;
    return places.filter((place) => {
      const haystack = normalizeProvince(
        `${place.city} ${place.district} ${place.neighborhood} ${place.postal_code}`,
      );
      return words.every((word) => haystack.includes(word));
    });
  }, [places, filter]);
  const shown = matching.slice(0, SHOWN);

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-2xl border-2 border-primary bg-card p-4"
    >
      <p id={headingId} className="text-base leading-relaxed font-bold text-foreground">
        {`“${asked}” adında ${places.length} yer var. Sizinki hangisi?`}
      </p>
      {places.length > FILTER_FROM ? (
        <ShopInput
          aria-label="İl veya ilçe yazarak listeyi kısaltın"
          placeholder="İl veya ilçe yazın, liste kısalsın"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      ) : null}
      {shown.length > 0 ? (
        <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto">
          {shown.map((place) => (
            <li key={`${place.kind}|${place.city}|${place.district}|${place.neighborhood}|${place.postal_code}`}>
              <button
                type="button"
                onClick={() => onPick(place)}
                className="flex min-h-12 w-full flex-col items-start rounded-xl border border-border px-4 py-3 text-left text-base hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="font-semibold text-foreground">
                  {place.kind === "district" ? `${place.district} (ilçe)` : place.neighborhood}
                </span>
                <span className="text-muted-foreground">
                  {place.kind === "district" ? place.city : `${place.district} / ${place.city}`}
                  {place.postal_code ? ` · ${place.postal_code}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base text-muted-foreground">Bu yazıyla eşleşen yer yok.</p>
      )}
      {matching.length > shown.length ? (
        <p className="text-base text-muted-foreground">
          {`${matching.length - shown.length} yer daha var. İl veya ilçe yazarak listeyi kısaltın.`}
        </p>
      ) : null}
      <ShopButton variant="quiet" onClick={onDismiss}>
        Listede yok, kendim yazacağım
      </ShopButton>
    </div>
  );
}
