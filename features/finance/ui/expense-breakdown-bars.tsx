"use client";

/** "Gider dağılımı" — same bar treatment as the sales channels, with an
 *  "Ana kategori | Detay" toggle (spec §18) so the owner can see both
 *  "Üretim Giderleri" as a whole and "Tavuk Yemi" specifically without
 *  manually searching individual records. Local toggle state only — this
 *  doesn't need to survive a reload, unlike the period filter. */
import { PieChart } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";
import { formatShare } from "@/features/finance/domain/share";
import { SectionCard, SectionEmpty, MeterBar } from "@/components/admin/section-card";
import { formatTRY } from "@/shared/utils/money";

import type { CategoryAmount, ParentCategoryAmount } from "@/features/finance/domain/expense-category";
import { formatCategoryPath } from "@/features/finance/domain/expense-category";

interface ExpenseBreakdownBarsProps {
  byParent: readonly ParentCategoryAmount[];
  byCategory: readonly CategoryAmount[];
}

const VIEWS = [
  { value: "parent", label: "Ana kategori" },
  { value: "detail", label: "Detay" },
] as const;

export function ExpenseBreakdownBars({ byParent, byCategory }: ExpenseBreakdownBarsProps) {
  const [view, setView] = useState<"parent" | "detail">("parent");

  const rows =
    view === "parent"
      ? byParent.map((r) => ({ key: r.id, label: r.name, amountMinor: r.amountMinor }))
      : byCategory.map((r) => ({
          key: r.categoryId,
          label: formatCategoryPath(r.categoryName, r.parentName),
          amountMinor: r.amountMinor,
        }));
  const sorted = [...rows].sort((a, b) => b.amountMinor - a.amountMinor);
  const totalMinor = rows.reduce((acc, r) => acc + Math.max(0, r.amountMinor), 0);
  const maxMinor = Math.max(1, ...rows.map((r) => r.amountMinor));

  return (
    <SectionCard
      title="Gider dağılımı"
      icon={PieChart}
      description="Para nereye gitti"
      action={
        <div role="group" aria-label="Görünüm" className="flex rounded-lg bg-muted p-0.5">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              type="button"
              aria-pressed={view === v.value}
              onClick={() => setView(v.value)}
              className={cn(
                "min-h-8 rounded-md px-2.5 text-xs font-medium transition-[background-color,color] duration-150 ease-(--admin-ease-out) outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                view === v.value
                  ? "bg-card text-foreground shadow-(--admin-shadow-sm)"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      }
    >
      {sorted.length === 0 ? (
        <SectionEmpty>Bu dönemde kayıtlı gider yok.</SectionEmpty>
      ) : (
        <ul className="space-y-3.5">
          {sorted.map((row) => (
            <li key={row.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                  {row.label}
                </span>
                <span className="shrink-0 text-sm whitespace-nowrap tabular-nums">
                  <span className="mr-2 text-xs text-muted-foreground">
                    {formatShare(row.amountMinor, totalMinor)}
                  </span>
                  <span className="font-semibold">{formatTRY(row.amountMinor)}</span>
                </span>
              </div>
              <MeterBar fraction={row.amountMinor / maxMinor} tone="pending" />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
