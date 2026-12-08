import { describe, expect, it } from "vitest";

import { buildCardPaymentFailedNotice } from "@/features/admin-notifications/domain/card-payment-failed";
import { formatTRY } from "@/shared/utils/money";

describe("buildCardPaymentFailedNotice", () => {
  it("puts the order number in the title and name, total and reason in the body", () => {
    const notice = buildCardPaymentFailedNotice({
      orderNumber: "ORD-2026-00500",
      customerName: "Ayşe Yılmaz",
      totalMinor: 232500,
      reason: "Banka terminal hatası. Tekrar deneyin.",
    });
    expect(notice.title).toBe("Kart ödemesi alınamadı — ORD-2026-00500");
    expect(notice.body).toBe(
      `Ayşe Yılmaz · ${formatTRY(232500)} · Banka terminal hatası. Tekrar deneyin.`,
    );
  });

  it("falls back when name or reason is missing", () => {
    const notice = buildCardPaymentFailedNotice({
      orderNumber: "ORD-2026-00501",
      customerName: "  ",
      totalMinor: 30000,
      reason: null,
    });
    expect(notice.body).toBe(`Müşteri · ${formatTRY(30000)} · Sebep bildirilmedi.`);
  });

  it("keeps an overlong reason inside the 500-char body limit", () => {
    const notice = buildCardPaymentFailedNotice({
      orderNumber: "ORD-2026-00502",
      customerName: "Ayşe Yılmaz",
      totalMinor: 30000,
      reason: "x".repeat(2000),
    });
    expect(notice.body.length).toBeLessThanOrEqual(500);
  });
});
