/**
 * Confirm a cargo order once a card payment has made it fully paid, so it
 * lands in the /kargo prep queue without an admin step (see
 * shouldAutoConfirmPaidCargo). System writer: no signed-in actor; the caller
 * decides which database client applies (the PayTR webhook uses service role).
 *
 * Idempotent — an order that is no longer pending, not cargo, or not fully
 * paid is left alone, so PayTR's retried notifications are harmless.
 */
import "server-only";

import { shouldAutoConfirmPaidCargo } from "@/features/orders/domain/paid-cargo-confirm";
import { transitionOrderAs } from "@/features/orders/application/transition-order-as";
import { findOrderById } from "@/features/orders/infrastructure/order.repository";
import { logger } from "@/shared/logger";

export type ConfirmPaidCargoOutcome = "confirmed" | "not_applicable" | "failed";

export async function confirmPaidCargoOrder(
  orderId: string,
): Promise<ConfirmPaidCargoOutcome> {
  const order = await findOrderById(orderId);
  if (!order.ok) {
    logger.error({ orderId, code: order.error.code }, "paid_cargo_confirm_fetch_failed");
    return "failed";
  }
  if (!shouldAutoConfirmPaidCargo(order.value)) return "not_applicable";

  const result = await transitionOrderAs(
    { id: null },
    { order_id: orderId, to_status: "confirmed" },
    { source: "paytr" },
  );
  if (result.status === "error") {
    logger.error({ orderId, message: result.message }, "paid_cargo_confirm_failed");
    return "failed";
  }
  return "confirmed";
}
