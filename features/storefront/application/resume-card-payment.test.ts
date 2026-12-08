/**
 * Who may start a new card payment for an existing order.
 *
 * The order number alone is sequential and guessable, so every path must prove
 * ownership: the signed return token (from /odeme/basarisiz), the session, or
 * the guest's phone. These tests pin that a bad token grants nothing, that a
 * good token works for a guest and wins over an unrelated session, and that
 * the amount handed to PayTR is the order's own total.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));

const createPaytrPaymentSession = vi.fn();
const verifyPaytrReturnToken = vi.fn();
vi.mock("@/features/payments/application/paytr", () => ({
  isPaytrEnabled: () => true,
  createPaytrPaymentSession: (...a: unknown[]) => createPaytrPaymentSession(...a),
  verifyPaytrReturnToken: (...a: unknown[]) => verifyPaytrReturnToken(...a),
}));

const lookupGuestOrder = vi.fn();
vi.mock("@/features/storefront/application/lookup-guest-order", () => ({
  lookupGuestOrder: (...a: unknown[]) => lookupGuestOrder(...a),
}));

const getOrderConfirmationSnapshot = vi.fn();
vi.mock("@/features/storefront/infrastructure/order-confirmation.repository", () => ({
  getOrderConfirmationSnapshot: (...a: unknown[]) => getOrderConfirmationSnapshot(...a),
}));

const readOrderForCardRetry = vi.fn();
vi.mock("@/features/storefront/infrastructure/order-payment-state.repository", () => ({
  readOrderForCardRetry: (...a: unknown[]) => readOrderForCardRetry(...a),
}));

let sessionUser: { id: string; email: string } | null = null;
const sessionFrom = vi.fn();
vi.mock("@/shared/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: sessionUser } }) },
    from: (...a: unknown[]) => sessionFrom(...a),
  }),
}));

const { resumeCardPaymentAction } = await import(
  "@/features/storefront/application/resume-card-payment"
);

const ORDER_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ORDER_NUMBER = "261208-K-01278";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const idle = { status: "idle" } as const;

beforeEach(() => {
  vi.clearAllMocks();
  sessionUser = null;
  verifyPaytrReturnToken.mockReturnValue(false);
  readOrderForCardRetry.mockResolvedValue({
    ok: true,
    value: {
      orderId: ORDER_ID,
      status: "pending",
      paymentStatus: "pending",
      totalMinor: 232500,
      ownerPhone: "+905551112233",
    },
  });
  getOrderConfirmationSnapshot.mockResolvedValue({
    ok: true,
    value: {
      orderNumber: ORDER_NUMBER,
      customerEmail: "musteri@example.com",
      customerName: "Ayşe Yılmaz",
      addressText: "Malatya",
      items: [{ name: "Yumurta", quantity: 2, lineTotalMinor: 200000 }],
      deliveryFeeMinor: 32500,
    },
  });
  createPaytrPaymentSession.mockResolvedValue({
    ok: true,
    value: { paymentUrl: "https://www.paytr.com/odeme/guvenli/tok" },
  });
});

describe("resumeCardPaymentAction — return token", () => {
  it("lets a guest with a valid token pay the order's own total", async () => {
    verifyPaytrReturnToken.mockReturnValue(true);

    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, return_token: "good" }),
    );

    expect(result).toEqual({
      status: "redirect",
      url: "https://www.paytr.com/odeme/guvenli/tok",
    });
    expect(verifyPaytrReturnToken).toHaveBeenCalledWith(ORDER_NUMBER, "good");
    expect(readOrderForCardRetry).toHaveBeenCalledWith(ORDER_NUMBER);
    expect(createPaytrPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: ORDER_ID,
        orderNumber: ORDER_NUMBER,
        amountMinor: 232500,
        email: "musteri@example.com",
        userPhone: "+905551112233",
        userIp: "203.0.113.7",
      }),
    );
    // Basket sums to the charged amount (items + delivery fee).
    const basket = createPaytrPaymentSession.mock.calls[0]?.[0].basket as {
      totalMinor: number;
    }[];
    expect(basket.reduce((sum, line) => sum + line.totalMinor, 0)).toBe(232500);
  });

  it("grants nothing for a bad token: no lookup by number, no PayTR session", async () => {
    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, return_token: "forged" }),
    );

    expect(result.status).toBe("error");
    expect(readOrderForCardRetry).not.toHaveBeenCalled();
    expect(createPaytrPaymentSession).not.toHaveBeenCalled();
  });

  it("uses the token, not an unrelated session, when both are present", async () => {
    sessionUser = { id: "someone-else", email: "baska@example.com" };
    verifyPaytrReturnToken.mockReturnValue(true);

    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, return_token: "good" }),
    );

    expect(result.status).toBe("redirect");
    expect(sessionFrom).not.toHaveBeenCalled();
    expect(createPaytrPaymentSession).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: ORDER_ID, amountMinor: 232500 }),
    );
  });

  it.each([
    ["paid", { paymentStatus: "paid", status: "confirmed" }, "Bu sipariş zaten ödenmiş."],
    ["cancelled", { paymentStatus: "pending", status: "cancelled" }, "Bu sipariş iptal edilmiş."],
  ])("refuses a %s order", async (_label, state, message) => {
    verifyPaytrReturnToken.mockReturnValue(true);
    readOrderForCardRetry.mockResolvedValue({
      ok: true,
      value: {
        orderId: ORDER_ID,
        totalMinor: 232500,
        ownerPhone: null,
        ...state,
      },
    });

    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, return_token: "good" }),
    );

    expect(result).toEqual({ status: "error", message });
    expect(createPaytrPaymentSession).not.toHaveBeenCalled();
  });

  it("refuses an order with no total instead of charging a guessed amount", async () => {
    verifyPaytrReturnToken.mockReturnValue(true);
    readOrderForCardRetry.mockResolvedValue({
      ok: true,
      value: {
        orderId: ORDER_ID,
        status: "pending",
        paymentStatus: "pending",
        totalMinor: null,
        ownerPhone: null,
      },
    });

    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, return_token: "good" }),
    );

    expect(result.status).toBe("error");
    expect(createPaytrPaymentSession).not.toHaveBeenCalled();
  });
});

describe("resumeCardPaymentAction — paths without a token are unchanged", () => {
  it("asks a guest with neither token nor phone to sign in or look the order up", async () => {
    const result = await resumeCardPaymentAction(idle, form({ order_number: ORDER_NUMBER }));

    expect(result).toEqual({
      status: "error",
      message: "Oturumunuz sonlanmış. Tekrar giriş yapın veya siparişinizi telefonla sorgulayın.",
    });
    expect(verifyPaytrReturnToken).not.toHaveBeenCalled();
    expect(createPaytrPaymentSession).not.toHaveBeenCalled();
  });

  it("still authorizes a guest by phone (order lookup page)", async () => {
    lookupGuestOrder.mockResolvedValue({
      ok: true,
      value: {
        orderId: ORDER_ID,
        status: "pending",
        paymentStatus: "pending",
        totalMinor: 232500,
      },
    });

    const result = await resumeCardPaymentAction(
      idle,
      form({ order_number: ORDER_NUMBER, phone: "0555 111 22 33" }),
    );

    expect(result.status).toBe("redirect");
    expect(lookupGuestOrder).toHaveBeenCalledWith(ORDER_NUMBER, "0555 111 22 33");
    expect(readOrderForCardRetry).not.toHaveBeenCalled();
  });
});
