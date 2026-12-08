"use client";

/**
 * Finans period filter (Finans Özeti + Ürün Çetelesi). Everything lives in the
 * URL (`range`, `date_basis`, `date_from`, `date_to`), so a period survives a
 * reload and switching between the two pages keeps it.
 *
 * One tap per choice: the presets and the date basis are segmented buttons, not
 * dropdowns. The resolved period (`from`/`to`, computed on the server) is shown
 * as a sentence, and choosing "Özel" starts the date inputs from it — so the
 * custom range opens on what was on screen instead of an empty form.
 */
import { CalendarDays } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatDate } from "@/shared/utils/date";

const RANGES = [
  { value: "today", label: "Bugün" },
  { value: "this_week", label: "Bu Hafta" },
  { value: "this_month", label: "Bu Ay" },
  { value: "this_year", label: "Bu Yıl" },
  { value: "custom", label: "Özel" },
] as const;

const DATE_BASES = [
  { value: "scheduled_for", label: "Teslimat tarihi" },
  { value: "created_at", label: "Sipariş tarihi" },
] as const;

const VALID_RANGES = new Set<string>(RANGES.map((r) => r.value));

/** A YYYY-MM-DD day, written for a reader ("9 Ara 2026"). Noon Istanbul, so
 *  the calendar day is right whatever the device's own timezone. */
function formatDay(ymd: string): string {
  return formatDate(`${ymd}T12:00:00+03:00`);
}

function Segmented({
  label,
  options,
  value,
  disabled,
  onSelect,
}: {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
  disabled: boolean;
  onSelect: (value: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-full min-w-0 gap-1 overflow-x-auto rounded-xl bg-muted p-1 [scrollbar-width:none] sm:w-auto [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onSelect(option.value);
            }}
            className={cn(
              "min-h-9 flex-1 shrink-0 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 ease-(--admin-ease-out) outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-wait sm:flex-none",
              active
                ? "bg-card text-foreground shadow-(--admin-shadow-sm)"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function FinancePeriodFilter({ from, to }: { from: string; to: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const rawRange = params.get("range") ?? "this_month";
  const range = VALID_RANGES.has(rawRange) ? rawRange : "this_month";
  const dateBasis = params.get("date_basis") === "created_at" ? "created_at" : "scheduled_for";
  const customFrom = params.get("date_from") ?? "";
  const customTo = params.get("date_to") ?? "";

  const update = (next: URLSearchParams) => {
    const search = next.toString();
    startTransition(() => router.replace(search ? `${pathname}?${search}` : pathname));
  };

  const setRange = (value: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("range", value);
    if (value === "custom") {
      // Open the custom range on the period that is on screen right now.
      if (!next.get("date_from")) next.set("date_from", from);
      if (!next.get("date_to")) next.set("date_to", to);
    } else {
      next.delete("date_from");
      next.delete("date_to");
    }
    update(next);
  };

  const setDateBasis = (value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value === "scheduled_for") next.delete("date_basis");
    else next.set("date_basis", value);
    update(next);
  };

  const setDate = (key: "date_from" | "date_to", value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.set("range", "custom");
    update(next);
  };

  const periodText = from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;

  return (
    <div
      className={cn(
        "space-y-3 rounded-2xl border bg-card p-3 shadow-(--admin-shadow-sm) transition-opacity sm:p-4",
        pending && "opacity-70",
      )}
      aria-busy={pending}
    >
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <Segmented
          label="Dönem"
          options={RANGES}
          value={range}
          disabled={pending}
          onSelect={setRange}
        />
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
          <span className="text-xs font-medium text-muted-foreground sm:text-sm">
            Siparişler hangi tarihe göre?
          </span>
          <Segmented
            label="Siparişler hangi tarihe göre sayılsın"
            options={DATE_BASES}
            value={dateBasis}
            disabled={pending}
            onSelect={setDateBasis}
          />
        </div>
      </div>

      {range === "custom" ? (
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="finance-date-from" className="text-xs">
              Başlangıç
            </Label>
            <Input
              id="finance-date-from"
              type="date"
              value={customFrom}
              max={customTo || undefined}
              disabled={pending}
              onChange={(e) => setDate("date_from", e.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="finance-date-to" className="text-xs">
              Bitiş
            </Label>
            <Input
              id="finance-date-to"
              type="date"
              value={customTo}
              min={customFrom || undefined}
              disabled={pending}
              onChange={(e) => setDate("date_to", e.target.value)}
            />
          </div>
        </div>
      ) : null}

      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <CalendarDays className="size-4 shrink-0" aria-hidden />
        <span>
          <span className="font-medium text-foreground tabular-nums">{periodText}</span>
          {pending ? " · yükleniyor…" : null}
        </span>
      </p>
    </div>
  );
}
