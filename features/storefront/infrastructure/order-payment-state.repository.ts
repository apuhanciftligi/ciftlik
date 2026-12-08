import "server-only";

/**
 * Reads one order's payment state by ORDER NUMBER through the service-role
 * client — no session, no RLS.
 *
 * Authorization is NOT this function's job and it cannot do it: the caller must
 * already have established the right to ask about this order (a matching
 * session, or a valid card-return token — see
 * `features/payments/domain/paytr.ts#signOrderReturnToken`). It is deliberately
 * narrow for that reason: it returns the payment state and nothing else, so a
 * mistake upstream leaks a boolean rather than a customer's address, items or
 * name.
 */
import { z } from "zod";

import { ExternalApiError } from "@/shared/errors/app-error";
import { logger } from "@/shared/logger";
import { err, ok, type Result } from "@/shared/result";
import { getSupabaseAdminClient } from "@/shared/supabase/admin";

export async function readOrderPaymentStatus(
  orderNumber: string,
): Promise<Result<string | null, ExternalApiError>> {
  const supabase = getSupabaseAdminClient();

  const { data, error } = await supabase
    .from("orders")
    .select("payment_status")
    .eq("order_number", orderNumber)
    .maybeSingle();
  if (error) {
    logger.warn({ code: error.code }, "order_payment_state_read_failed");
    return err(new ExternalApiError({ message: error.message, cause: error }));
  }

  return ok(data ? String(data.payment_status) : null);
}

const cardRetryRowSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  payment_status: z.string(),
  total_minor: z.coerce.number().int().nullable(),
  customers: z
    .union([
      z.object({ phone: z.string().nullable() }),
      z.array(z.object({ phone: z.string().nullable() })),
    ])
    .nullable(),
});

export interface OrderForCardRetry {
  readonly orderId: string;
  readonly status: string;
  readonly paymentStatus: string;
  readonly totalMinor: number | null;
  /** The order owner's phone, sent to PayTR as `user_phone`. */
  readonly ownerPhone: string | null;
}

/**
 * What re-starting a card payment needs, by ORDER NUMBER, through the
 * service-role client. Same contract as `readOrderPaymentStatus`: the caller
 * must already hold a valid card-return token for this exact order number.
 * Returns no address, items or name — the PayTR basket is built from the
 * confirmation snapshot only after authorization.
 */
export async function readOrderForCardRetry(
  orderNumber: string,
): Promise<Result<OrderForCardRetry | null, ExternalApiError>> {
  const supabase = getSupabaseAdminClient();

  const { data, error } = await supabase
    .from("orders")
    .select("id, status, payment_status, total_minor, customers ( phone )")
    .eq("order_number", orderNumber)
    .maybeSingle();
  if (error) {
    logger.warn({ code: error.code }, "order_card_retry_read_failed");
    return err(new ExternalApiError({ message: error.message, cause: error }));
  }
  if (!data) return ok(null);

  const parsed = cardRetryRowSchema.safeParse(data);
  if (!parsed.success) {
    logger.error({}, "order_card_retry_row_unparsable");
    return err(
      new ExternalApiError({ message: "Sipariş verisi okunamadı.", cause: parsed.error }),
    );
  }

  const row = parsed.data;
  const customer = Array.isArray(row.customers) ? row.customers[0] : row.customers;
  return ok({
    orderId: row.id,
    status: row.status,
    paymentStatus: row.payment_status,
    totalMinor: row.total_minor,
    ownerPhone: customer?.phone ?? null,
  });
}
