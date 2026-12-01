/**
 * A cargo order paid in full by card needs no admin confirmation: the payment
 * itself is the commitment. The /kargo prep queue (and every cargo action —
 * Aras'a Gönder, Kargolandı, the Aras status sync) works on `confirmed`
 * orders only, so a paid card order left `pending` never reached the people
 * packing it. The PayTR callback confirms such an order right after booking.
 *
 * Shipping channel only: delivery orders are confirmed as part of route
 * planning ("Onayla & Başlat"), which this must not bypass.
 */
import type { Order } from "@/features/orders/domain/order";

export function shouldAutoConfirmPaidCargo(
  order: Pick<Order, "status" | "fulfillment_channel" | "payment_status">,
): boolean {
  return (
    order.status === "pending" &&
    order.fulfillment_channel === "shipping" &&
    order.payment_status === "paid"
  );
}
