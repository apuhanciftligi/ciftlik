import { describe, expect, it } from "vitest";

import { shouldAutoConfirmPaidCargo } from "@/features/orders/domain/paid-cargo-confirm";

const paidCargo = {
  status: "pending",
  fulfillment_channel: "shipping",
  payment_status: "paid",
} as const;

describe("shouldAutoConfirmPaidCargo", () => {
  it("confirms a pending, fully paid cargo order", () => {
    expect(shouldAutoConfirmPaidCargo(paidCargo)).toBe(true);
  });

  it("leaves delivery orders to route planning", () => {
    expect(
      shouldAutoConfirmPaidCargo({ ...paidCargo, fulfillment_channel: "delivery" }),
    ).toBe(false);
  });

  it.each(["pending", "partial", "failed", "refunded"] as const)(
    "does not confirm when payment is %s",
    (payment_status) => {
      expect(shouldAutoConfirmPaidCargo({ ...paidCargo, payment_status })).toBe(false);
    },
  );

  it.each(["confirmed", "shipped", "delivered", "cancelled"] as const)(
    "does nothing for an order already %s",
    (status) => {
      expect(shouldAutoConfirmPaidCargo({ ...paidCargo, status })).toBe(false);
    },
  );
});
