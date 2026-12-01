/**
 * The sync must only ever move orders forward through the shared transition
 * path, leave returns and unknown answers alone, be a no-op the second time,
 * and never overwrite tracking info staff typed in.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { err, ok } from "@/shared/result";
import { ExternalApiError } from "@/shared/errors/app-error";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const envMock: Record<string, string | undefined> = {};
vi.mock("@/shared/env", () => ({ env: envMock }));

const queryArasShipments = vi.fn();
vi.mock("@/features/cargo/infrastructure/aras-query-client", () => ({
  ARAS_QUERY_BATCH_SIZE: 2,
  queryArasShipments: (...a: unknown[]) => queryArasShipments(...a),
}));

const listArasSyncCandidates = vi.fn();
const fillArasTrackingInfo = vi.fn();
vi.mock("@/features/cargo/infrastructure/aras-shipment.repository", () => ({
  listArasSyncCandidates: (...a: unknown[]) => listArasSyncCandidates(...a),
  fillArasTrackingInfo: (...a: unknown[]) => fillArasTrackingInfo(...a),
}));

const transitionOrderAs = vi.fn();
vi.mock("@/features/orders/application/transition-order-as", () => ({
  transitionOrderAs: (...a: unknown[]) => transitionOrderAs(...a),
}));

const { syncArasStatusAs, isArasSyncEnabled } = await import(
  "@/features/cargo/application/sync-aras-status"
);

const candidate = (
  id: string,
  status: "confirmed" | "shipped",
  code: string,
  tracking: { number?: string; url?: string } = {},
) => ({
  id,
  status,
  integrationCode: code,
  trackingNumber: tracking.number ?? null,
  trackingUrl: tracking.url ?? null,
});

const row = (code: string, statusCode: number | null, typeCode = 1, trackingNumber: string | null = null) => ({
  integrationCode: code,
  statusCode,
  typeCode,
  trackingNumber,
});

function configure() {
  envMock.ARAS_QUERY_USERNAME = "u";
  envMock.ARAS_QUERY_PASSWORD = "p";
  envMock.ARAS_QUERY_CUSTOMER_CODE = "c";
  envMock.ARAS_TEST_MODE = "0";
  envMock.ARAS_TRACKING_ACCOUNT_ID = undefined;
}

beforeEach(() => {
  for (const k of Object.keys(envMock)) delete envMock[k];
  queryArasShipments.mockReset();
  listArasSyncCandidates.mockReset();
  fillArasTrackingInfo.mockReset().mockResolvedValue(ok(undefined));
  transitionOrderAs.mockReset().mockImplementation(async (_a, input: { order_id: string; to_status: string }) => ({
    status: "success",
    orderId: input.order_id,
    fromStatus: "confirmed",
    toStatus: input.to_status,
  }));
});

describe("syncArasStatusAs", () => {
  it("is off without all three query credentials", async () => {
    envMock.ARAS_QUERY_USERNAME = "u";
    envMock.ARAS_QUERY_PASSWORD = "p";
    expect(isArasSyncEnabled()).toBe(false);
    const result = await syncArasStatusAs({ id: null });
    expect(result.ok).toBe(false);
    expect(queryArasShipments).not.toHaveBeenCalled();
  });

  it("moves each order to its target through transitionOrderAs, tagged aras_sync", async () => {
    configure();
    listArasSyncCandidates.mockResolvedValueOnce(
      ok([candidate("o1", "confirmed", "11"), candidate("o2", "shipped", "22")]),
    ).mockResolvedValueOnce(ok([candidate("o3", "confirmed", "33")]));
    queryArasShipments
      .mockResolvedValueOnce(ok([row("11", 2), row("22", 6)]))
      .mockResolvedValueOnce(ok([row("33", 6)]));

    const result = await syncArasStatusAs({ id: null });

    expect(result).toEqual({
      ok: true,
      value: { checked: 3, shipped: 1, delivered: 2, returned: 0, failed: 0, incomplete: false },
    });
    expect(transitionOrderAs).toHaveBeenCalledWith(
      { id: null },
      { order_id: "o1", to_status: "shipped" },
      { source: "aras_sync" },
    );
    expect(transitionOrderAs).toHaveBeenCalledWith(
      { id: null },
      { order_id: "o2", to_status: "delivered" },
      { source: "aras_sync" },
    );
    expect(transitionOrderAs).toHaveBeenCalledWith(
      { id: null },
      { order_id: "o3", to_status: "delivered" },
      { source: "aras_sync" },
    );
    // Keyset pagination: second page starts after the first page's last id.
    expect(listArasSyncCandidates).toHaveBeenNthCalledWith(2, expect.objectContaining({ afterId: "o2" }));
    expect(queryArasShipments).toHaveBeenNthCalledWith(1, expect.anything(), ["11", "22"]);
  });

  it("second run on the same answer changes nothing (idempotent)", async () => {
    configure();
    listArasSyncCandidates.mockResolvedValueOnce(ok([candidate("o1", "shipped", "11")]));
    queryArasShipments.mockResolvedValueOnce(ok([row("11", 3)]));

    const result = await syncArasStatusAs({ id: null });
    expect(result.ok && result.value.shipped).toBe(0);
    expect(transitionOrderAs).not.toHaveBeenCalled();
  });

  it("leaves returns, unknown codes and orders Aras doesn't know alone", async () => {
    configure();
    listArasSyncCandidates.mockResolvedValueOnce(
      ok([candidate("o1", "shipped", "11"), candidate("o2", "confirmed", "22")]),
    ).mockResolvedValueOnce(ok([candidate("o3", "confirmed", "33")]));
    queryArasShipments
      .mockResolvedValueOnce(ok([row("11", 6, 3), row("22", null)]))
      .mockResolvedValueOnce(ok([]));

    const result = await syncArasStatusAs({ id: null });
    expect(result).toEqual({
      ok: true,
      value: { checked: 3, shipped: 0, delivered: 0, returned: 1, failed: 0, incomplete: false },
    });
    expect(transitionOrderAs).not.toHaveBeenCalled();
  });

  it("counts a rejected transition (state machine / lost race) and carries on", async () => {
    configure();
    listArasSyncCandidates.mockResolvedValueOnce(ok([candidate("o1", "confirmed", "11")]));
    queryArasShipments.mockResolvedValueOnce(ok([row("11", 6)]));
    transitionOrderAs.mockResolvedValueOnce({ status: "error", message: "değişti" });

    const result = await syncArasStatusAs({ id: "admin-1" });
    expect(result.ok && result.value).toMatchObject({ delivered: 0, failed: 1 });
  });

  it("returns Aras's error when nothing was processed yet", async () => {
    configure();
    listArasSyncCandidates.mockResolvedValueOnce(ok([candidate("o1", "confirmed", "11")]));
    queryArasShipments.mockResolvedValueOnce(err(new ExternalApiError({ message: "down" })));

    const result = await syncArasStatusAs({ id: null });
    expect(result.ok).toBe(false);
    expect(transitionOrderAs).not.toHaveBeenCalled();
  });

  it("keeps earlier progress and flags incomplete when Aras fails mid-run", async () => {
    configure();
    listArasSyncCandidates
      .mockResolvedValueOnce(ok([candidate("o1", "confirmed", "11"), candidate("o2", "confirmed", "22")]))
      .mockResolvedValueOnce(ok([candidate("o3", "confirmed", "33")]));
    queryArasShipments
      .mockResolvedValueOnce(ok([row("11", 1)]))
      .mockResolvedValueOnce(err(new ExternalApiError({ message: "down" })));

    const result = await syncArasStatusAs({ id: null });
    expect(result.ok && result.value).toMatchObject({ checked: 2, shipped: 1, incomplete: true });
  });

  it("fills only empty tracking fields, and the link only once Aras knows the parcel", async () => {
    configure();
    envMock.ARAS_TRACKING_ACCOUNT_ID = "ACC";
    listArasSyncCandidates.mockResolvedValueOnce(
      ok([
        candidate("o1", "shipped", "11"),
        candidate("o2", "shipped", "22", { number: "typed-by-staff", url: "https://x" }),
      ]),
    ).mockResolvedValueOnce(ok([candidate("o3", "confirmed", "33")]));
    queryArasShipments
      .mockResolvedValueOnce(ok([row("11", 2, 1, "3513773163316"), row("22", 2, 1, "999")]))
      .mockResolvedValueOnce(ok([]));

    await syncArasStatusAs({ id: null });

    expect(fillArasTrackingInfo).toHaveBeenCalledTimes(1);
    expect(fillArasTrackingInfo).toHaveBeenCalledWith({
      orderId: "o1",
      trackingNumber: "3513773163316",
      trackingUrl: "https://kargotakip.araskargo.com.tr/mainpage.aspx?accountid=ACC&alici_kod=11",
    });
  });
});
