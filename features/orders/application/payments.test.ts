/**
 * Manual payments (havale/EFT, nakit, "Tamamı ödendi") must send a now-paid
 * cargo order to the /kargo prep queue, the same as a PayTR card payment.
 * What matters: the confirm runs after the payment is booked, as the signed-in
 * admin, and never when the booking failed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { err, ok } from "@/shared/result";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/audit/log-audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/features/invoicing/application/process-invoices", () => ({
  scheduleInvoiceProcessing: vi.fn(),
}));

const getCurrentUser = vi.fn();
vi.mock("@/features/auth/application/get-session", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

const getOrderById = vi.fn();
vi.mock("@/features/orders/application/get-order", () => ({
  getOrderById: (...a: unknown[]) => getOrderById(...a),
}));

const insertPayment = vi.fn();
vi.mock("@/features/orders/infrastructure/order-payment.repository", () => ({
  insertPayment: (...a: unknown[]) => insertPayment(...a),
  deletePayment: vi.fn(),
  listPaymentsForOrder: vi.fn(),
}));

const confirmPaidCargoOrder = vi.fn();
vi.mock("@/features/orders/application/confirm-paid-cargo-order", () => ({
  confirmPaidCargoOrder: (...a: unknown[]) => confirmPaidCargoOrder(...a),
}));

const { addPaymentAction, markOrderFullyPaidAction } = await import(
  "@/features/orders/application/payments"
);

const ORDER_ID = "4f1c2b9e-8a7d-4c3b-9e2f-1a2b3c4d5e6f";
const ADMIN = { id: "a1b2c3d4-0000-4000-8000-000000000001" };

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue(ADMIN);
  insertPayment.mockResolvedValue(ok(undefined));
  confirmPaidCargoOrder.mockResolvedValue("confirmed");
});

describe("addPaymentAction", () => {
  it("confirms a paid cargo order as the admin after booking a havale", async () => {
    const result = await addPaymentAction({
      order_id: ORDER_ID,
      amount_minor: 195000,
      channel: "bank_transfer",
    });

    expect(result).toEqual({ status: "success" });
    expect(confirmPaidCargoOrder).toHaveBeenCalledWith(ORDER_ID, { id: ADMIN.id });
  });

  it("does not confirm when the payment could not be booked", async () => {
    insertPayment.mockResolvedValue(err({ message: "db down" }));

    const result = await addPaymentAction({
      order_id: ORDER_ID,
      amount_minor: 195000,
      channel: "bank_transfer",
    });

    expect(result.status).toBe("error");
    expect(confirmPaidCargoOrder).not.toHaveBeenCalled();
  });

  it("still succeeds when the confirm fails — the payment is booked", async () => {
    confirmPaidCargoOrder.mockResolvedValue("failed");

    const result = await addPaymentAction({
      order_id: ORDER_ID,
      amount_minor: 195000,
      channel: "bank_transfer",
    });

    expect(result).toEqual({ status: "success" });
  });
});

describe("markOrderFullyPaidAction", () => {
  it("books the balance, then confirms", async () => {
    getOrderById.mockResolvedValue(
      ok({ id: ORDER_ID, total_minor: 195000, amount_paid_minor: 0, payment_method: "bank_transfer" }),
    );

    await markOrderFullyPaidAction({ order_id: ORDER_ID });

    expect(insertPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount_minor: 195000, channel: "bank_transfer" }),
    );
    expect(confirmPaidCargoOrder).toHaveBeenCalledWith(ORDER_ID, { id: ADMIN.id });
  });

  // An order paid before auto-confirm existed is stuck in "Bekliyor";
  // "Tamamı ödendi" on it must still move it to the cargo queue.
  it("confirms an already-settled order without booking anything", async () => {
    getOrderById.mockResolvedValue(
      ok({ id: ORDER_ID, total_minor: 195000, amount_paid_minor: 195000, payment_method: "bank_transfer" }),
    );

    const result = await markOrderFullyPaidAction({ order_id: ORDER_ID });

    expect(result).toEqual({ status: "success" });
    expect(insertPayment).not.toHaveBeenCalled();
    expect(confirmPaidCargoOrder).toHaveBeenCalledWith(ORDER_ID, { id: ADMIN.id });
  });
});
