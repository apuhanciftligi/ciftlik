import "server-only";

/**
 * Aras Kargo status sync: ask Aras where every sent, not-yet-delivered cargo
 * order is, and move it forward — "Kargolandı" once Aras has the parcel,
 * "Teslim edildi" once it's delivered. Runs daily from the cron
 * (app/api/cron/aras-status) and on demand from the admin's "Aras
 * durumlarını güncelle" button.
 *
 * Safe to run any number of times, concurrently too: it only moves orders
 * forward, through the same transition path as the panel (state machine,
 * compare-and-set write, audit), and an order already at the target is
 * skipped. Returns (iade) never change anything; they are counted so the
 * admin sees them.
 *
 * Off until the three ARAS_QUERY_* settings are present; cargo then stays
 * manual, exactly as before.
 */
import {
  arasShipmentState,
  arasSyncTarget,
  combineArasStates,
} from "@/features/cargo/domain/aras-status";
import { arasTrackingUrl } from "@/features/cargo/domain/aras-order";
import {
  ARAS_QUERY_BATCH_SIZE,
  queryArasShipments,
  type ArasQueryCredentials,
  type ArasShipmentRow,
} from "@/features/cargo/infrastructure/aras-query-client";
import {
  fillArasTrackingInfo,
  listArasSyncCandidates,
} from "@/features/cargo/infrastructure/aras-shipment.repository";
import { transitionOrderAs } from "@/features/orders/application/transition-order-as";
import { AppError } from "@/shared/errors/app-error";
import { ErrorCode } from "@/shared/errors/error-codes";
import { env } from "@/shared/env";
import { logger } from "@/shared/logger";
import { err, ok, type Result } from "@/shared/result";

/** Pages per run: 40 × 25 = 1000 open shipments, far above today's volume. */
const MAX_PAGES = 40;
/** Orders sent longer ago than this are left to staff. */
const SENT_WITHIN_DAYS = 90;
/** Stop starting new pages after this long (the cron function has 60 s). */
const TIME_BUDGET_MS = 40_000;

export interface ArasSyncSummary {
  /** Orders Aras was asked about. */
  checked: number;
  shipped: number;
  delivered: number;
  /** Aras says these are coming back to us; nothing was changed. */
  returned: number;
  /** Transitions that failed (logged); the next run retries them. */
  failed: number;
  /** True when the run stopped early (time, page cap, or Aras error mid-run). */
  incomplete: boolean;
}

function queryCreds(): ArasQueryCredentials | null {
  const username = env.ARAS_QUERY_USERNAME;
  const password = env.ARAS_QUERY_PASSWORD;
  const customerCode = env.ARAS_QUERY_CUSTOMER_CODE;
  if (!username || !password || !customerCode) return null;
  return { username, password, customerCode, testMode: env.ARAS_TEST_MODE === "1" };
}

/** True when the Aras status-query credentials are configured. */
export function isArasSyncEnabled(): boolean {
  return queryCreds() !== null;
}

function rowsByCode(rows: ReadonlyArray<ArasShipmentRow>): Map<string, ArasShipmentRow[]> {
  const map = new Map<string, ArasShipmentRow[]>();
  for (const row of rows) {
    const list = map.get(row.integrationCode);
    if (list) list.push(row);
    else map.set(row.integrationCode, [row]);
  }
  return map;
}

/**
 * `actor.id` is null for the cron (no signed-in user); the admin button
 * passes the admin. The caller decides which database client applies.
 */
export async function syncArasStatusAs(
  actor: { readonly id: string | null },
): Promise<Result<ArasSyncSummary, AppError>> {
  const creds = queryCreds();
  if (!creds) {
    return err(
      new AppError(ErrorCode.BUSINESS_RULE_VIOLATION, {
        message: "Aras durum sorgulama ayarlanmamış.",
      }),
    );
  }

  const accountId = env.ARAS_TRACKING_ACCOUNT_ID;
  const startedAt = Date.now();
  const summary: ArasSyncSummary = {
    checked: 0,
    shipped: 0,
    delivered: 0,
    returned: 0,
    failed: 0,
    incomplete: false,
  };

  let afterId: string | null = null;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES || Date.now() - startedAt > TIME_BUDGET_MS) {
      summary.incomplete = true;
      break;
    }

    const candidates = await listArasSyncCandidates({
      afterId,
      limit: ARAS_QUERY_BATCH_SIZE,
      sentWithinDays: SENT_WITHIN_DAYS,
    });
    if (!candidates.ok) {
      if (summary.checked === 0) return candidates;
      summary.incomplete = true;
      break;
    }
    const batch = candidates.value;
    if (batch.length === 0) break;

    const rows = await queryArasShipments(
      creds,
      batch.map((c) => c.integrationCode),
    );
    if (!rows.ok) {
      // Aras down or refusing: nothing changes. Before any progress the
      // caller sees the error; mid-run we keep what was done.
      if (summary.checked === 0) return rows;
      summary.incomplete = true;
      break;
    }
    const byCode = rowsByCode(rows.value);
    summary.checked += batch.length;

    for (const order of batch) {
      const orderRows = byCode.get(order.integrationCode) ?? [];
      const state = combineArasStates(
        orderRows.map((r) => arasShipmentState(r.statusCode, r.typeCode)),
      );

      if (state === "returned") {
        summary.returned += 1;
        logger.warn({ orderId: order.id }, "aras_sync_return_detected");
      }

      // Customer-facing tracking info: fill what's still empty once Aras
      // knows the parcel. Best effort; a failure is logged and retried next run.
      const trackingNumber = order.trackingNumber
        ? null
        : (orderRows.find((r) => r.trackingNumber)?.trackingNumber ?? null);
      const trackingUrl =
        order.trackingUrl || !accountId || state === null
          ? null
          : arasTrackingUrl(accountId, order.integrationCode);
      if (trackingNumber || trackingUrl) {
        await fillArasTrackingInfo({ orderId: order.id, trackingNumber, trackingUrl });
      }

      const target = arasSyncTarget(order.status, state);
      if (!target) continue;

      const moved = await transitionOrderAs(
        actor,
        { order_id: order.id, to_status: target },
        { source: "aras_sync" },
      );
      if (moved.status === "success") {
        summary[target] += 1;
      } else {
        // Rejected by the state machine or lost a race with an admin: the
        // order is wherever someone else put it, which is fine.
        summary.failed += 1;
        logger.warn({ orderId: order.id, target }, "aras_sync_transition_failed");
      }
    }

    if (batch.length < ARAS_QUERY_BATCH_SIZE) break;
    afterId = batch[batch.length - 1]?.id ?? null;
  }

  logger.info({ ...summary, ms: Date.now() - startedAt }, "aras_sync_done");
  return ok(summary);
}
