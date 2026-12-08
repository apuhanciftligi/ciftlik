/**
 * Admin panel section building blocks, shared by the Panel and the Finans
 * pages: one card frame, one bar, one empty/error state — so every section
 * reads as one family (white card on the paper ground, rounded-2xl, the
 * panel's soft shadow, an icon chip in the logo green). Server-safe, no state.
 */
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

import type { ComponentType, ReactNode } from "react";

export function SectionCard({
  title,
  icon: Icon,
  description,
  action,
  children,
  className,
  bodyClassName,
  ...rest
}: {
  title: string;
  icon?: ComponentType<{ className?: string }>;
  description?: ReactNode;
  /** Top-right slot: a link or a small toggle. */
  action?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
  bodyClassName?: string | undefined;
} & Omit<React.ComponentProps<"section">, "title" | "children">) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border bg-card text-card-foreground shadow-(--admin-shadow-sm)",
        className,
      )}
      {...rest}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {Icon ? (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-(--admin-green-soft) text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
          ) : null}
          <div className="min-w-0">
            <h3 className="text-base leading-tight font-semibold tracking-tight">{title}</h3>
            {description ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
        {action}
      </header>
      <div className={cn("flex-1 px-4 pt-3 pb-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Small "go there" link for a card's action slot. */
export function SectionCardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="-mr-1 inline-flex min-h-8 items-center gap-0.5 rounded-md px-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
    >
      {children}
      <ChevronRight className="size-4" aria-hidden />
    </Link>
  );
}

const BAR_TONE = {
  primary: "bg-primary",
  positive: "bg-emerald-500",
  pending: "bg-amber-500",
} as const;

export type MeterTone = keyof typeof BAR_TONE;

/** One horizontal bar, `fraction` (0..1) of the track. A non-zero value always
 *  shows at least a sliver, so a small amount never looks like nothing. */
export function MeterBar({
  fraction,
  tone = "primary",
  className,
}: {
  fraction: number;
  tone?: MeterTone | undefined;
  className?: string | undefined;
}) {
  const pct = fraction > 0 ? Math.max(1.5, Math.min(100, fraction * 100)) : 0;
  return (
    <div className={cn("h-2 overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <div className={cn("h-full rounded-full", BAR_TONE[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Two-part bar (e.g. collected vs. still expected): `first` of `first + second`. */
export function SplitBar({
  first,
  second,
  firstTone,
  secondTone,
}: {
  first: number;
  second: number;
  firstTone: MeterTone;
  secondTone: MeterTone;
}) {
  const total = Math.max(0, first) + Math.max(0, second);
  const firstPct = total > 0 ? (Math.max(0, first) / total) * 100 : 0;
  return (
    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
      {firstPct > 0 ? (
        <div className={cn("h-full rounded-full", BAR_TONE[firstTone])} style={{ width: `${firstPct}%` }} />
      ) : null}
      {total > 0 && firstPct < 100 ? (
        <div className={cn("h-full flex-1 rounded-full", BAR_TONE[secondTone])} />
      ) : null}
    </div>
  );
}

export function SectionEmpty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Load failure inside a page (the page itself still renders). */
export function SectionError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-5 text-sm text-destructive"
    >
      {children}
    </div>
  );
}
