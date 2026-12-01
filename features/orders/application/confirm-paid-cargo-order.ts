/**
 * Confirm a cargo order once a payment has made it fully paid, so it lands in
 * the /kargo prep queue without an admin step (see shouldAutoConfirmPaidCargo).
 * Called after every payment write: the PayTR webhook (system actor, service
 * role) and the admin's manual payments — havale/EFT, "Tamamı ödendi", the
 * grid's payment-status cell (signed-in admin). The caller decides which
 * database client applies.
 *
 * Idempotent — an order that is no longer pending, not cargo, or not fully
 * paid is left alone, so retries and repeated payments are harmless.
 */
import "server-only";

import { shouldAutoConfirmPaidCargo } from "@/features/orders/domain/paid-cargo-confirm";
import {
  transitionOrderAs,
  type TransitionOptions,
} from "@/features/orders/application/transition-order-as";
import { findOrderById } from "@/features/orders/infrastructure/order.repository";
import { logger } from "@/shared/logger";

export type ConfirmPaidCargoOutcome = "confirmed" | "not_applicable" | "failed";

export async function confirmPaidCargoOrder(
  orderId: string,
  /** `id` is null for system writers (the PayTR webhook). */
  actor: { readonly id: string | null },
  options: TransitionOptions = {},
): Promise<ConfirmPaidCargoOutcome> {
  const order = await findOrderById(orderId);
  if (!order.ok) {
    logger.error({ orderId, code: order.error.code }, "paid_cargo_confirm_fetch_failed");
    return "failed";
  }
  if (!shouldAutoConfirmPaidCargo(order.value)) return "not_applicable";

  const result = await transitionOrderAs(
    actor,
    { order_id: orderId, to_status: "confirmed" },
    options,
  );
  if (result.status === "error") {
    logger.error({ orderId, message: result.message }, "paid_cargo_confirm_failed");
    return "failed";
  }
  logger.info({ orderId, source: options.source ?? "panel" }, "paid_cargo_confirmed");
  return "confirmed";
}
