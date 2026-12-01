/**
 * The status query is hand-built SOAP whose parameters are XML documents sent
 * as text, and the reply's JSON wrapper isn't documented — so check the
 * request is escaped twice, rows are found in any wrapper, and anything we
 * can't read is skipped instead of trusted.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/shared/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { queryArasShipments, parseArasQueryResult, jsonSkeleton } = await import(
  "@/features/cargo/infrastructure/aras-query-client"
);

const creds = { username: "u<1>", password: "p&ss", customerCode: "123", testMode: false };

function reply(result: string, status = 200) {
  return new Response(
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
      `<GetQueryJSONResponse xmlns="http://tempuri.org/"><GetQueryJSONResult>${result}</GetQueryJSONResult></GetQueryJSONResponse>` +
      "</s:Body></s:Envelope>",
    { status },
  );
}

const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

afterEach(() => vi.unstubAllGlobals());

describe("queryArasShipments", () => {
  it("posts QueryType 39 with all codes to the live endpoint, double-escaped", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply("[]"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await queryArasShipments(creds, ["2611010001", "2611010002"]);
    expect(result).toEqual({ ok: true, value: [] });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://customerservices.araskargo.com.tr/ArasCargoCustomerIntegrationService/ArasCargoIntegrationService.svc",
    );
    expect((init.headers as Record<string, string>).SOAPAction).toBe(
      '"http://tempuri.org/IArasCargoIntegrationService/GetQueryJSON"',
    );
    const body = String(init.body);
    // Value escaped inside the inner document, then the document escaped as text.
    expect(body).toContain("&lt;UserName&gt;u&amp;lt;1&amp;gt;&lt;/UserName&gt;");
    expect(body).toContain("&lt;Password&gt;p&amp;amp;ss&lt;/Password&gt;");
    expect(body).toContain("&lt;QueryType&gt;39&lt;/QueryType&gt;");
    expect(body).toContain("&lt;IntegrationCode&gt;2611010001,2611010002&lt;/IntegrationCode&gt;");
    expect(body).not.toContain("<UserName>");
  });

  it("uses the test endpoint in test mode", async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply("[]"));
    vi.stubGlobal("fetch", fetchMock);
    await queryArasShipments({ ...creds, testMode: true }, ["11"]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://customerservicestest.araskargo.com.tr/ArasCargoIntegrationService.svc",
    );
  });

  it("reads rows out of the escaped JSON result", async () => {
    const json = JSON.stringify({
      QueryResult: {
        Cargo: [
          { MUSTERI_OZEL_KODU: "2611010001", DURUM_KODU: "6", TIP_KODU: "1", KARGO_TAKIP_NO: "3513773163316", ALICI: "Ayşe" },
          { MUSTERI_OZEL_KODU: 2611010002, DURUM_KODU: 2, TIP_KODU: 1, KARGO_TAKIP_NO: "" },
        ],
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(escapeText(json))));

    const result = await queryArasShipments(creds, ["2611010001", "2611010002"]);
    expect(result).toEqual({
      ok: true,
      value: [
        { integrationCode: "2611010001", statusCode: 6, typeCode: 1, trackingNumber: "3513773163316" },
        { integrationCode: "2611010002", statusCode: 2, typeCode: 1, trackingNumber: null },
      ],
    });
  });

  it("treats an empty / nil result as no rows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetQueryJSONResponse xmlns="http://tempuri.org/"><GetQueryJSONResult i:nil="true" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"/></GetQueryJSONResponse></s:Body></s:Envelope>',
        ),
      ),
    );
    expect(await queryArasShipments(creds, ["11"])).toEqual({ ok: true, value: [] });
  });

  it("returns an error on an HTTP fault", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<faultstring>x</faultstring>", { status: 500 })));
    const result = await queryArasShipments(creds, ["11"]);
    expect(result.ok).toBe(false);
  });

  it("returns an error when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    const result = await queryArasShipments(creds, ["11"]);
    expect(result.ok).toBe(false);
  });

  it("does not call Aras for an empty list, refuses an oversized one", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await queryArasShipments(creds, [])).toEqual({ ok: true, value: [] });
    const many = Array.from({ length: 26 }, (_, i) => String(10 + i));
    expect((await queryArasShipments(creds, many)).ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("parseArasQueryResult", () => {
  it("finds rows in a bare array, a single object, or nested wrappers", () => {
    const row = { MUSTERI_OZEL_KODU: "55", DURUM_KODU: "3", TIP_KODU: "1" };
    for (const shape of [[row], row, { a: { b: [row] } }, { Table: row }]) {
      const result = parseArasQueryResult(JSON.stringify(shape));
      expect(result).toEqual({
        ok: true,
        value: [{ integrationCode: "55", statusCode: 3, typeCode: 1, trackingNumber: null }],
      });
    }
  });

  it("skips rows it can't read instead of guessing", () => {
    const result = parseArasQueryResult(
      JSON.stringify([
        { MUSTERI_OZEL_KODU: "ABC", DURUM_KODU: "6" },
        { MUSTERI_OZEL_KODU: "77", DURUM_KODU: "x", TIP_KODU: "" },
      ]),
    );
    expect(result).toEqual({
      ok: true,
      value: [{ integrationCode: "77", statusCode: null, typeCode: null, trackingNumber: null }],
    });
  });

  it("no rows in an unknown shape → empty, not an error", () => {
    expect(parseArasQueryResult('{"Message":"Kayıt bulunamadı"}')).toEqual({ ok: true, value: [] });
    expect(parseArasQueryResult("")).toEqual({ ok: true, value: [] });
  });

  it("plain-text error replies become an error carrying Aras's text", () => {
    const result = parseArasQueryResult("Kullanıcı adı veya şifre hatalı");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain("şifre hatalı");
  });
});

describe("jsonSkeleton", () => {
  it("keeps field names and value types, drops every value", () => {
    const skeleton = jsonSkeleton({
      QueryResult: { Cargo: [{ ALICI: "Ayşe Yılmaz", ADET: 2, IADE: null }, { ALICI: "x" }], Empty: [] },
    });
    expect(skeleton).toEqual({
      QueryResult: {
        Cargo: ["array(2)", { ALICI: "string(11)", ADET: "number", IADE: "null" }],
        Empty: "array(0)",
      },
    });
    expect(JSON.stringify(skeleton)).not.toContain("Ayşe");
  });
});
