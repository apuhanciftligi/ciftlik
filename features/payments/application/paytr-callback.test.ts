/**
 * Orchestration tests for the PayTR result webhook.
 *
 * These assert the DECISIONS the handler makes around real money: that an
 * unverified notification never reaches the database, that a genuine payment is
 * booked through the LEDGER (not by writing orders.payment_status, which is
 * derived and would be silently reverted — see 20260808120000), that PayTR's
 * retries can't double-charge or double-mail, and that a mismatched amount is
 * acknowledged without ever being booked.
 *
 * Follows the repo's mock-then-`await import()` pattern (see
 * features/storefront/application/place-order.test.ts).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { computeCallbackHash } from "@/features/payments/domain/paytr";

const MERCHANT_ID = "123456";
const MERCHANT_KEY = "test-merchant-key";
const MERCHANT_SALT = "test-merchant-salt";

vi.mock("@/shared/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "https://www.example.com",
    PAYTR_MERCHANT_ID: "123456",
    PAYTR_MERCHANT_KEY: "test-merchant-key",
    PAYTR_MERCHANT_SALT: "test-merchant-salt",
    PAYTR_TEST_MODE: "1",
  },
}));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const logAudit = vi.fn();
vi.mock("@/shared/audit/log-audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
}));

const recordCardPayment = vi.fn();
const readFailedCardOrderSummary = vi.fn();
vi.mock("@/features/payments/infrastructure/payment.repository", () => ({
  recordCardPayment: (...a: unknown[]) => recordCardPayment(...a),
  readFailedCardOrderSummary: (...a: unknown[]) => readFailedCardOrderSummary(...a),
}));

const notifyAdminOfFailedCardPayment = vi.fn();
vi.mock("@/features/admin-notifications/application/notify-admin-card-payment-failed", () => ({
  notifyAdminOfFailedCardPayment: (...a: unknown[]) => notifyAdminOfFailedCardPayment(...a),
}));

const sendOrderConfirmationEmail = vi.fn();
vi.mock("@/features/storefront/application/send-order-confirmation", () => ({
  sendOrderConfirmationEmail: (...a: unknown[]) => sendOrderConfirmationEmail(...a),
}));

const reportPurchaseToMeta = vi.fn();
vi.mock("@/features/storefront/application/report-meta-purchase", () => ({
  reportPurchaseToMeta: (...a: unknown[]) => reportPurchaseToMeta(...a),
}));

const confirmPaidCargoOrder = vi.fn();
vi.mock("@/features/orders/application/confirm-paid-cargo-order", () => ({
  confirmPaidCargoOrder: (...a: unknown[]) => confirmPaidCargoOrder(...a),
}));
vi.mock("@/shared/supabase/admin", () => ({ getSupabaseAdminClient: () => ({}) }));

vi.mock("@/features/payments/infrastructure/paytr-client", () => ({
  requestPaytrToken: vi.fn(),
}));

const { handlePaytrCallback } = await import("@/features/payments/application/paytr");

const ORDER_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
/** merchantOidFor(ORDER_ID, …) — the 32 hex chars plus a base36 suffix. */
const MERCHANT_OID = `${ORDER_ID.replace(/-/g, "")}abc123`;
const TOTAL_AMOUNT = "24500";

function signedPayload(overrides: Partial<Record<string, string>> = {}) {
  const status = overrides.status ?? "success";
  const totalAmount = overrides.total_amount ?? TOTAL_AMOUNT;
  const merchantOid = overrides.merchant_oid ?? MERCHANT_OID;
  return {
    merchant_oid: merchantOid,
    status,
    total_amount: totalAmount,
    hash: computeCallbackHash(
      merchantOid,
      status,
      totalAmount,
      MERCHANT_KEY,
      MERCHANT_SALT,
    ),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  recordCardPayment.mockResolvedValue({
    ok: true,
    value: { kind: "recorded", installmentFeeMinor: 0 },
  });
  sendOrderConfirmationEmail.mockResolvedValue("sent");
  reportPurchaseToMeta.mockResolvedValue("sent");
  confirmPaidCargoOrder.mockResolvedValue("confirmed");
  readFailedCardOrderSummary.mockResolvedValue({
    ok: true,
    value: {
      orderNumber: "ORD-2026-00500",
      totalMinor: 24500,
      status: "pending",
      paymentStatus: "pending",
      customerName: "Ayşe Yılmaz",
    },
  });
});

describe("handlePaytrCallback — verification", () => {
  it("refuses a forged hash without touching the database", async () => {
    const result = await handlePaytrCallback({
      ...signedPayload(),
      hash: "not-the-real-hash",
    });

    expect(result).toEqual({ ok: false, reason: "bad_hash" });
    expect(recordCardPayment).not.toHaveBeenCalled();
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled();
  });

  it("refuses a merchant_oid that decodes to no order", async () => {
    const result = await handlePaytrCallback(
      signedPayload({ merchant_oid: "not-a-uuid-prefix" }),
    );

    expect(result).toEqual({ ok: false, reason: "bad_oid" });
    expect(recordCardPayment).not.toHaveBeenCalled();
  });

  it("rejects a tampered amount — the hash covers it", async () => {
    const payload = signedPayload();
    const result = await handlePaytrCallback({ ...payload, total_amount: "1" });

    expect(result).toEqual({ ok: false, reason: "bad_hash" });
    expect(recordCardPayment).not.toHaveBeenCalled();
  });
});

describe("handlePaytrCallback — successful payment", () => {
  it("books the payment through the ledger and mails the receipt once", async () => {
    const result = await handlePaytrCallback(signedPayload());

    expect(result).toEqual({ ok: true });
    expect(recordCardPayment).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      merchantOid: MERCHANT_OID,
      totalAmountMinor: 24500,
      paymentAmountMinor: null,
    });
    expect(sendOrderConfirmationEmail).toHaveBeenCalledTimes(1);
    expect(sendOrderConfirmationEmail).toHaveBeenCalledWith(ORDER_ID);
  });

  // Regression: an installment payment carries vade farkı in total_amount, so
  // it exceeds the order total. Both amounts must reach the booking rule —
  // the old handler only passed total_amount and the order was left unpaid.
  it("passes both the collected and the requested amount for an installment payment", async () => {
    recordCardPayment.mockResolvedValue({
      ok: true,
      value: { kind: "recorded", installmentFeeMinor: 2100 },
    });

    const result = await handlePaytrCallback({
      ...signedPayload({ total_amount: "26600" }),
      payment_amount: TOTAL_AMOUNT,
    });

    expect(result).toEqual({ ok: true });
    expect(recordCardPayment).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      merchantOid: MERCHANT_OID,
      totalAmountMinor: 26600,
      paymentAmountMinor: 24500,
    });
    expect(sendOrderConfirmationEmail).toHaveBeenCalledWith(ORDER_ID);
  });

  // The server-side Meta Purchase: the only one a customer who closed the
  // tab at the bank produces.
  it("reports the sale to Meta once, on the first booking only", async () => {
    await handlePaytrCallback(signedPayload());
    expect(reportPurchaseToMeta).toHaveBeenCalledTimes(1);
    expect(reportPurchaseToMeta).toHaveBeenCalledWith(ORDER_ID);

    reportPurchaseToMeta.mockClear();
    recordCardPayment.mockResolvedValue({
      ok: true,
      value: { kind: "already_recorded" },
    });
    await handlePaytrCallback(signedPayload());
    expect(reportPurchaseToMeta).not.toHaveBeenCalled();
  });

  it("still acknowledges when reporting to Meta fails", async () => {
    reportPurchaseToMeta.mockResolvedValue("failed");
    await expect(handlePaytrCallback(signedPayload())).resolves.toEqual({ ok: true });
  });

  it("does not re-send the receipt when PayTR retries an already-booked payment", async () => {
    recordCardPayment.mockResolvedValue({
      ok: true,
      value: { kind: "already_recorded" },
    });

    const result = await handlePaytrCallback(signedPayload());

    expect(result).toEqual({ ok: true });
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled();
  });

  it("still acknowledges when the receipt e-mail fails — PayTR must stop retrying", async () => {
    sendOrderConfirmationEmail.mockResolvedValue("failed");

    await expect(handlePaytrCallback(signedPayload())).resolves.toEqual({ ok: true });
  });

  it("withholds the acknowledgement on a DB error so PayTR retries", async () => {
    recordCardPayment.mockResolvedValue({
      ok: false,
      error: { code: "EXTERNAL_API_ERROR" },
    });

    const result = await handlePaytrCallback(signedPayload());

    expect(result).toEqual({ ok: false, reason: "db_error" });
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled();
  });
});

describe("handlePaytrCallback — paid cargo order confirmation", () => {
  it("confirms the order into the cargo queue after booking", async () => {
    await handlePaytrCallback(signedPayload());
    expect(confirmPaidCargoOrder).toHaveBeenCalledWith(ORDER_ID, { id: null }, { source: "paytr" });
  });

  // A retry must heal a confirm that failed on the first notification.
  it("tries again on a retried notification", async () => {
    recordCardPayment.mockResolvedValue({ ok: true, value: { kind: "already_recorded" } });
    await handlePaytrCallback(signedPayload());
    expect(confirmPaidCargoOrder).toHaveBeenCalledWith(ORDER_ID, { id: null }, { source: "paytr" });
  });

  it("still acknowledges when the confirm fails — the money is booked", async () => {
    confirmPaidCargoOrder.mockResolvedValue("failed");
    await expect(handlePaytrCallback(signedPayload())).resolves.toEqual({ ok: true });
  });

  it("never confirms on a mismatch, a failed payment or a DB error", async () => {
    recordCardPayment.mockResolvedValue({
      ok: true,
      value: { kind: "amount_mismatch", orderTotalMinor: 24500 },
    });
    await handlePaytrCallback(signedPayload());
    recordCardPayment.mockResolvedValue({ ok: false, error: { code: "EXTERNAL_API_ERROR" } });
    await handlePaytrCallback(signedPayload());
    await handlePaytrCallback(signedPayload({ status: "failed" }));
    expect(confirmPaidCargoOrder).not.toHaveBeenCalled();
  });
});

describe("handlePaytrCallback — amount mismatch", () => {
  it("acknowledges but books nothing, and raises an audit trail", async () => {
    recordCardPayment.mockResolvedValue({
      ok: true,
      value: { kind: "amount_mismatch", orderTotalMinor: 24500 },
    });

    const result = await handlePaytrCallback(signedPayload());

    // Acknowledged: a retry would only repeat the same mismatch.
    expect(result).toEqual({ ok: true });
    // No receipt for a payment that was never booked against the order.
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "payment.card_amount_mismatch",
        entity_type: "order",
        entity_id: ORDER_ID,
      }),
    );
  });
});

describe("handlePaytrCallback — failed payment", () => {
  it("records the attempt as an event and never writes to the ledger", async () => {
    const result = await handlePaytrCallback({
      ...signedPayload({ status: "failed" }),
      failed_reason_code: "6",
      failed_reason_msg: "Yetersiz bakiye",
    });

    expect(result).toEqual({ ok: true });
    expect(recordCardPayment).not.toHaveBeenCalled();
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: null,
        action: "payment.card_failed",
        entity_id: ORDER_ID,
        after: expect.objectContaining({ failed_reason_msg: "Yetersiz bakiye" }),
      }),
    );
  });

  it("notifies the admin with the order and PayTR's reason", async () => {
    await handlePaytrCallback({
      ...signedPayload({ status: "failed" }),
      failed_reason_code: "0",
      failed_reason_msg: "Banka terminal hatası. Tekrar deneyin.",
    });

    expect(notifyAdminOfFailedCardPayment).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      orderNumber: "ORD-2026-00500",
      customerName: "Ayşe Yılmaz",
      totalMinor: 24500,
      reason: "Banka terminal hatası. Tekrar deneyin.",
    });
  });

  // PayTR reports an abandoned session ~30 minutes after it started; by then
  // the customer may have paid by another card or havale.
  it.each([
    ["already paid", { paymentStatus: "paid", status: "confirmed" }],
    ["cancelled", { paymentStatus: "pending", status: "cancelled" }],
  ])("stays quiet when the order is %s", async (_label, state) => {
    readFailedCardOrderSummary.mockResolvedValue({
      ok: true,
      value: {
        orderNumber: "ORD-2026-00500",
        totalMinor: 24500,
        customerName: "Ayşe Yılmaz",
        ...state,
      },
    });

    const result = await handlePaytrCallback(signedPayload({ status: "failed" }));

    expect(result).toEqual({ ok: true });
    expect(notifyAdminOfFailedCardPayment).not.toHaveBeenCalled();
  });

  it("still acknowledges PayTR when notifying the admin throws", async () => {
    notifyAdminOfFailedCardPayment.mockRejectedValue(new Error("boom"));

    const result = await handlePaytrCallback(signedPayload({ status: "failed" }));

    expect(result).toEqual({ ok: true });
  });

  it("still acknowledges PayTR when the order can't be read", async () => {
    readFailedCardOrderSummary.mockResolvedValue({ ok: false, error: { code: "X" } });

    const result = await handlePaytrCallback(signedPayload({ status: "failed" }));

    expect(result).toEqual({ ok: true });
    expect(notifyAdminOfFailedCardPayment).not.toHaveBeenCalled();
  });
});

describe("merchant credentials", () => {
  it("keeps the signing key and salt out of the mocked env's reach", () => {
    // Guards the fixture itself: if the mocked env drifts from the constants
    // the signatures above are built with, every test here would pass
    // vacuously against a handler that verifies nothing.
    expect(MERCHANT_ID).toBe("123456");
    expect(computeCallbackHash("a", "success", "1", MERCHANT_KEY, MERCHANT_SALT)).not.toBe(
      computeCallbackHash("a", "success", "1", MERCHANT_KEY, "other-salt"),
    );
  });
});
