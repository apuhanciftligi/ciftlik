import "server-only";

/**
 * Best-effort admin notification for a card payment PayTR reported as failed:
 * a bell row plus its push to the admins' phones. Called from the PayTR
 * webhook (features/payments/application/paytr.ts), so the admin can call the
 * customer or send havale details while they still want the order — before
 * this, a declined card only left an audit_log row nobody read.
 *
 * At most one UNREAD alert per order (a partial unique index enforces it), so
 * a customer who tries three cards produces one bell row, not three; once the
 * admin reads it, a later failure alerts again. Every attempt is still listed
 * on the order's detail page.
 *
 * Never throws and never returns a Result, same contract as
 * notifyAdminOfNewOrder: the webhook must still acknowledge PayTR.
 */
import { schedulePushDispatch } from "@/features/admin-notifications/application/dispatch-push";
import {
  buildCardPaymentFailedNotice,
  type CardPaymentFailedNoticeInput,
} from "@/features/admin-notifications/domain/card-payment-failed";
import { insertNotification } from "@/features/admin-notifications/infrastructure/notifications.repository";
import { logger } from "@/shared/logger";

export interface CardPaymentFailedNotificationInput extends CardPaymentFailedNoticeInput {
  readonly orderId: string;
}

export async function notifyAdminOfFailedCardPayment(
  input: CardPaymentFailedNotificationInput,
): Promise<void> {
  const notice = buildCardPaymentFailedNotice(input);
  const inserted = await insertNotification({
    type: "card_payment_failed",
    title: notice.title,
    body: notice.body,
    link: `/orders/${input.orderId}`,
    orderId: input.orderId,
  });
  if (!inserted.ok) {
    logger.warn(
      { code: inserted.error.code, orderId: input.orderId },
      "card_failed_notification_insert_failed",
    );
    return;
  }
  // Already an unread alert for this order (several attempts can fail at
  // once): the admin has the cue, so don't ring their phone again.
  if (inserted.value === "duplicate") return;
  schedulePushDispatch();
}
