import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const insertNotification = vi.fn();
vi.mock("@/features/admin-notifications/infrastructure/notifications.repository", () => ({
  insertNotification: (...a: unknown[]) => insertNotification(...a),
}));

const schedulePushDispatch = vi.fn();
vi.mock("@/features/admin-notifications/application/dispatch-push", () => ({
  schedulePushDispatch: () => schedulePushDispatch(),
}));

const { notifyAdminOfFailedCardPayment } = await import(
  "@/features/admin-notifications/application/notify-admin-card-payment-failed"
);

const ORDER_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const input = {
  orderId: ORDER_ID,
  orderNumber: "261208-K-01278",
  customerName: "Ayşe Yılmaz",
  totalMinor: 232500,
  reason: "Banka terminal hatası. Tekrar deneyin.",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("notifyAdminOfFailedCardPayment", () => {
  it("writes an order-linked bell row and pushes it", async () => {
    insertNotification.mockResolvedValue({ ok: true, value: "inserted" });

    await notifyAdminOfFailedCardPayment(input);

    expect(insertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "card_payment_failed",
        link: `/orders/${ORDER_ID}`,
        orderId: ORDER_ID,
      }),
    );
    expect(schedulePushDispatch).toHaveBeenCalledTimes(1);
  });

  it("does not ring the phone again when an unread alert for the order exists", async () => {
    insertNotification.mockResolvedValue({ ok: true, value: "duplicate" });

    await notifyAdminOfFailedCardPayment(input);

    expect(schedulePushDispatch).not.toHaveBeenCalled();
  });

  it("swallows an insert failure (the webhook must still answer PayTR)", async () => {
    insertNotification.mockResolvedValue({ ok: false, error: { code: "EXTERNAL_API_ERROR" } });

    await expect(notifyAdminOfFailedCardPayment(input)).resolves.toBeUndefined();
    expect(schedulePushDispatch).not.toHaveBeenCalled();
  });
});
