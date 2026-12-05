"use client";

/**
 * A list of big buttons to pick one answer from, shown inline under the field
 * it belongs to: the address form's İl → İlçe → Mahalle pickers, and its
 * "this mahalle exists in N places, which is yours?" question.
 *
 * Inline buttons rather than a floating dropdown: our customers are mostly
 * 50+ and on phones, where a big list in the page is easier to hit than a
 * popover. The list narrows by what the customer types — in the field above
 * it (`query`), or in a box of its own when the list is long and there is no
 * field to type in.
 */
import { useId, useMemo, useState } from "react";

import { ShopButton } from "@/features/storefront/ui/kit/shop-button";
import { ShopInput } from "@/features/storefront/ui/kit/shop-field";
import { normalizeProvince } from "@/shared/geo/tr-province";

export interface Choice {
  key: string;
  label: string;
  /** Second line, quieter ("Yüreğir / Adana · 01285"). */
  detail?: string | undefined;
}

/** Past this many answers, a list with no field above it gets a filter box. */
const FILTER_FROM = 8;
/** Buttons rendered at once; typing narrows the rest. */
const SHOWN = 100;

export function ChoiceList({
  heading,
  choices,
  onPick,
  onDismiss,
  dismissLabel = "Listede yok, kendim yazacağım",
  query,
  status,
}: {
  heading: string;
  choices: readonly Choice[];
  onPick: (key: string) => void;
  onDismiss: () => void;
  dismissLabel?: string | undefined;
  /** Text typed in the field above; when given, it narrows the list and no
   *  filter box of its own is shown. */
  query?: string | undefined;
  /** In place of the list: "loading", or why there is none yet. */
  status?: string | undefined;
}) {
  const headingId = useId();
  const [ownFilter, setOwnFilter] = useState("");
  const hasOwnFilter = query === undefined && choices.length > FILTER_FROM;
  const filter = query ?? ownFilter;

  const matching = useMemo(() => {
    const words = normalizeProvince(filter).split(" ").filter(Boolean);
    if (words.length === 0) return choices;
    return choices.filter((choice) => {
      const haystack = normalizeProvince(`${choice.label} ${choice.detail ?? ""}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [choices, filter]);
  const shown = matching.slice(0, SHOWN);

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-2xl border-2 border-primary bg-card p-4"
    >
      <p id={headingId} className="text-base leading-relaxed font-bold text-foreground">
        {heading}
      </p>
      {status ? (
        <p className="text-base text-muted-foreground" role="status">
          {status}
        </p>
      ) : (
        <>
          {hasOwnFilter ? (
            <ShopInput
              aria-label="Yazarak listeyi kısaltın"
              placeholder="İl veya ilçe yazın, liste kısalsın"
              value={ownFilter}
              onChange={(e) => setOwnFilter(e.target.value)}
            />
          ) : null}
          {shown.length > 0 ? (
            <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto">
              {shown.map((choice) => (
                <li key={choice.key}>
                  <button
                    type="button"
                    onClick={() => onPick(choice.key)}
                    className="flex min-h-12 w-full flex-col items-start rounded-xl border border-border px-4 py-3 text-left text-base hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <span className="font-semibold text-foreground">{choice.label}</span>
                    {choice.detail ? (
                      <span className="text-muted-foreground">{choice.detail}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-base text-muted-foreground">Bu yazıyla eşleşen yer yok.</p>
          )}
          {matching.length > shown.length ? (
            <p className="text-base text-muted-foreground">
              {`${matching.length - shown.length} yer daha var. Yazarak listeyi kısaltın.`}
            </p>
          ) : null}
        </>
      )}
      <ShopButton variant="quiet" onClick={onDismiss}>
        {dismissLabel}
      </ShopButton>
    </div>
  );
}
