/**
 * Bell text for a card payment PayTR reported as failed. Pure, so the wording
 * is unit-tested and the application layer stays a thin I/O wrapper.
 */
import { formatTRY } from "@/shared/utils/money";

const MAX_REASON_CHARS = 300;

export interface CardPaymentFailedNoticeInput {
  readonly orderNumber: string;
  readonly customerName: string;
  readonly totalMinor: number;
  /** PayTR's `failed_reason_msg` — already Turkish; null when not sent. */
  readonly reason: string | null;
}

export function buildCardPaymentFailedNotice(input: CardPaymentFailedNoticeInput): {
  title: string;
  body: string;
} {
  // notifications.body is capped at 500 chars by a CHECK; PayTR's messages are
  // one short sentence, but an outside string must not be able to fail the insert.
  const reason = (input.reason?.trim() || "Sebep bildirilmedi.").slice(0, MAX_REASON_CHARS);
  return {
    title: `Kart ödemesi alınamadı — ${input.orderNumber}`,
    body: `${input.customerName.trim() || "Müşteri"} · ${formatTRY(input.totalMinor)} · ${reason}`,
  };
}
