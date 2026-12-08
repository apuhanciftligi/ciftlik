import { ChevronRight, ClipboardList, PackageIcon, TruckIcon, Users } from "lucide-react";
import Link from "next/link";

import { getRecurringExpenseOverview } from "@/features/finance/application/get-recurring-expense-overview";
import { materializeDueRecurringExpenses } from "@/features/finance/application/materialize-due-recurring-expenses";
import { RecurringExpenseOverviewPanel } from "@/features/finance/ui/recurring-expense-overview-panel";
import { countActiveCustomers } from "@/features/customers/application/count-active-customers";
import { getDashboardOrderStats } from "@/features/orders/application/get-dashboard-order-stats";
import { DashboardOrderListPanel } from "@/features/orders/ui/dashboard-order-list-panel";
import { DashboardPrepPanel } from "@/features/orders/ui/dashboard-prep-panel";
import { SectionError } from "@/components/admin/section-card";
import { cn } from "@/lib/utils";
import { formatLongDate, istanbulMinutesOfDay, todayInIstanbul } from "@/shared/utils/date";

/** Time-of-day greeting on the farm's clock (Istanbul), not the server's. */
function greeting(now: Date): string {
  const hour = Math.floor(istanbulMinutesOfDay(now) / 60);
  if (hour >= 5 && hour < 12) return "Günaydın";
  if (hour >= 12 && hour < 18) return "İyi günler";
  return "İyi akşamlar";
}

export default async function DashboardHome() {
  // Lazy materialization, same as the Finans pages (no cron — spec §14): this
  // is the landing page, so this month's rutin giderler are generated the
  // first time anyone opens the panel in a new month. It must finish BEFORE
  // the recurring-expense overview is read, so the two are chained — but the
  // order and customer counts don't touch expenses and start alongside.
  const today = todayInIstanbul();
  const [orderStats, activeCustomers, recurringOverview] = await Promise.all([
    getDashboardOrderStats(),
    countActiveCustomers(),
    materializeDueRecurringExpenses(today).then(() => getRecurringExpenseOverview(today)),
  ]);

  // Each tile opens the screen where that work is done.
  const cards = [
    // Every order not yet delivered/cancelled, both channels — not just
    // status="pending" (the old tile hid confirmed/shipped orders that are
    // just as unfinished).
    {
      title: "Teslim edilmemiş sipariş",
      value: orderStats.undeliveredOrders,
      href: "/orders",
      icon: ClipboardList,
    },
    // Scheduled for today and not yet delivered — what's due out with the van
    // today, not a count of what's already been delivered.
    {
      title: "Bugün teslim edilecek",
      value: orderStats.prepManifest.route.orderCount,
      href: "/routes",
      icon: TruckIcon,
    },
    // The cargo backlog has no date scope (see dashboard-manifest.ts) — kept
    // as its own tile rather than folded into "today" above.
    {
      title: "Bekleyen kargo",
      value: orderStats.prepManifest.cargo.orderCount,
      href: "/kargo",
      icon: PackageIcon,
    },
    { title: "Aktif müşteri", value: activeCustomers, href: "/customers", icon: Users },
  ];

  const now = new Date();

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{greeting(now)}</h2>
        <p className="text-sm text-muted-foreground">{formatLongDate(now)}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.title}
              href={card.href}
              className="admin-pressable group flex min-h-32 flex-col justify-between gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-(--admin-shadow-sm) outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex items-center justify-between">
                <span className="flex size-9 items-center justify-center rounded-xl bg-(--admin-green-soft) text-primary">
                  <Icon className="size-[1.125rem]" aria-hidden />
                </span>
                <ChevronRight
                  className="size-4 text-muted-foreground transition-transform duration-150 ease-(--admin-ease-out) group-hover:translate-x-0.5"
                  aria-hidden
                />
              </span>
              <span>
                <span
                  className={cn(
                    "block text-4xl leading-none font-semibold tabular-nums",
                    card.value === 0 && "text-muted-foreground",
                  )}
                >
                  {card.value}
                </span>
                <span className="mt-1.5 block text-sm leading-tight font-medium text-muted-foreground">
                  {card.title}
                </span>
              </span>
            </Link>
          );
        })}
      </div>

      {/* Order lists take the wide column; the combined product prep list is
          the narrow sidebar. */}
      <div className="grid items-start gap-3 sm:gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-3 sm:gap-4">
          <DashboardOrderListPanel
            title="Bugünkü rota"
            icon={TruckIcon}
            href="/routes"
            orders={orderStats.prepManifest.routeOrders}
            totals={orderStats.prepManifest.route}
            emptyLabel="Bugün planlı rota siparişi yok."
          />
          <DashboardOrderListPanel
            title="Bekleyen kargo"
            icon={PackageIcon}
            href="/kargo"
            orders={orderStats.prepManifest.cargoOrders}
            totals={orderStats.prepManifest.cargo}
            emptyLabel="Bekleyen kargo siparişi yok."
          />
        </div>
        <DashboardPrepPanel manifest={orderStats.prepManifest} />
      </div>

      {recurringOverview.ok ? (
        <RecurringExpenseOverviewPanel overview={recurringOverview.value} />
      ) : (
        <SectionError>Yaklaşan rutin giderler yüklenemedi: {recurringOverview.error.message}</SectionError>
      )}
    </div>
  );
}
