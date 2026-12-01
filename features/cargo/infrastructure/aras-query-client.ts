/**
 * Aras Kargo "Kargo Son Durum Sorgulama" service (WCF, SOAP 1.1):
 * GetQueryJSON with QueryType 39 — status of many shipments at once by their
 * integration codes, comma-separated.
 *
 * Wire format, from Aras's document and the service's WSDL: two string
 * parameters, `loginInfo` and `queryInfo`, each holding an XML document as
 * text; the reply's `GetQueryJSONResult` is a JSON string. The document lists
 * the row columns (MUSTERI_OZEL_KODU, DURUM_KODU, …) but not the JSON that
 * wraps them, so rows are found wherever they sit: any object carrying
 * MUSTERI_OZEL_KODU is a row. Each row is Zod-parsed; a row we can't read is
 * skipped, which leaves that order untouched.
 *
 * Server-only: credentials travel in the request body. Rows carry names
 * (ALICI, TESLIM_ALAN); never log a row or the reply body.
 */
import "server-only";

import { z } from "zod";

import { ExternalApiError } from "@/shared/errors/app-error";
import { logger } from "@/shared/logger";
import { err, ok, type Result } from "@/shared/result";
import { escapeXml, readTag } from "@/shared/xml";

const ENDPOINT = {
  test: "https://customerservicestest.araskargo.com.tr/ArasCargoIntegrationService.svc",
  live: "https://customerservices.araskargo.com.tr/ArasCargoCustomerIntegrationService/ArasCargoIntegrationService.svc",
} as const;

const SOAP_ACTION = "http://tempuri.org/IArasCargoIntegrationService/GetQueryJSON";
const TIMEOUT_MS = 20_000;
/** Codes per request. Keeps the request and reply small; one page = one call. */
export const ARAS_QUERY_BATCH_SIZE = 25;

export interface ArasQueryCredentials {
  readonly username: string;
  readonly password: string;
  readonly customerCode: string;
  readonly testMode: boolean;
}

export interface ArasShipmentRow {
  readonly integrationCode: string;
  readonly statusCode: number | null;
  readonly typeCode: number | null;
  readonly trackingNumber: string | null;
}

/** Aras sends numbers either as numbers or as strings; blanks become null. */
const code = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => {
    if (v === null || v === undefined) return null;
    const n = typeof v === "number" ? v : Number(v.trim());
    return Number.isInteger(n) && String(v).trim() !== "" ? n : null;
  });

const text = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => {
    const s = v === null || v === undefined ? "" : String(v).trim();
    return s === "" || s === "-" ? null : s;
  });

const rowSchema = z.object({
  MUSTERI_OZEL_KODU: z
    .union([z.number(), z.string()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(/^[0-9]{2,32}$/)),
  DURUM_KODU: code,
  TIP_KODU: code,
  KARGO_TAKIP_NO: text,
});

/** Every object in `value` that has a MUSTERI_OZEL_KODU key, depth-first. */
export function findArasRows(value: unknown, depth = 0): unknown[] {
  if (depth > 6 || value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap((v) => findArasRows(v, depth + 1));
  if ("MUSTERI_OZEL_KODU" in value) return [value];
  return Object.values(value).flatMap((v) => findArasRows(v, depth + 1));
}

/**
 * The reply's structure with every value replaced by its type: field names
 * only, never data (rows carry names), so it is safe to log. Arrays show
 * their length and first element. Exported for tests.
 */
export function jsonSkeleton(value: unknown, depth = 0): unknown {
  if (value === null) return "null";
  if (typeof value === "string") return `string(${value.length})`;
  if (typeof value !== "object") return typeof value;
  if (depth >= 5) return "…";
  if (Array.isArray(value)) {
    return value.length === 0 ? "array(0)" : [`array(${value.length})`, jsonSkeleton(value[0], depth + 1)];
  }
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 60)
      .map(([k, v]) => [k, jsonSkeleton(v, depth + 1)]),
  );
}

/** Parse GetQueryJSONResult's text into rows. Exported for tests. */
export function parseArasQueryResult(
  json: string,
): Result<ArasShipmentRow[], ExternalApiError> {
  const trimmed = json.trim();
  if (trimmed === "") return ok([]);

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Not JSON: Aras answers errors (wrong password, bad query) as plain
    // text. It's shown to the admin who pressed the button; logs get only
    // its length (it could echo request values).
    logger.error({ length: trimmed.length }, "aras_query_not_json");
    return err(
      new ExternalApiError({
        message: `Aras durum servisi beklenmeyen cevap verdi: ${trimmed.slice(0, 200)}`,
      }),
    );
  }

  const candidates = findArasRows(parsed);
  const rows: ArasShipmentRow[] = [];
  let invalid = 0;
  for (const candidate of candidates) {
    const row = rowSchema.safeParse(candidate);
    if (!row.success) {
      invalid += 1;
      continue;
    }
    rows.push({
      integrationCode: row.data.MUSTERI_OZEL_KODU,
      statusCode: row.data.DURUM_KODU,
      typeCode: row.data.TIP_KODU,
      trackingNumber: row.data.KARGO_TAKIP_NO,
    });
  }

  if (invalid > 0) logger.warn({ invalid, total: candidates.length }, "aras_query_rows_invalid");
  if (candidates.length === 0) {
    // Either nothing is registered yet or the reply has a shape we don't
    // know. The skeleton (field names and value types, no data) tells which.
    logger.info({ skeleton: JSON.stringify(jsonSkeleton(parsed)).slice(0, 2000) }, "aras_query_no_rows");
  }
  return ok(rows);
}

function soapBody(creds: ArasQueryCredentials, integrationCodes: ReadonlyArray<string>): string {
  // The two parameters are XML documents carried as text: build them with
  // escaped values, then escape the whole document once more as element text
  // (equivalent to the CDATA in Aras's sample, without CDATA's "]]>" pitfall).
  const loginInfo =
    "<LoginInfo>" +
    `<UserName>${escapeXml(creds.username)}</UserName>` +
    `<Password>${escapeXml(creds.password)}</Password>` +
    `<CustomerCode>${escapeXml(creds.customerCode)}</CustomerCode>` +
    "</LoginInfo>";
  const queryInfo =
    "<QueryInfo>" +
    "<QueryType>39</QueryType>" +
    `<IntegrationCode>${escapeXml(integrationCodes.join(","))}</IntegrationCode>` +
    "</QueryInfo>";
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
    '<GetQueryJSON xmlns="http://tempuri.org/">' +
    `<loginInfo>${escapeXml(loginInfo)}</loginInfo>` +
    `<queryInfo>${escapeXml(queryInfo)}</queryInfo>` +
    "</GetQueryJSON></soap:Body></soap:Envelope>"
  );
}

/** Current Aras status rows for up to ARAS_QUERY_BATCH_SIZE integration codes. */
export async function queryArasShipments(
  creds: ArasQueryCredentials,
  integrationCodes: ReadonlyArray<string>,
): Promise<Result<ArasShipmentRow[], ExternalApiError>> {
  if (integrationCodes.length === 0) return ok([]);
  if (integrationCodes.length > ARAS_QUERY_BATCH_SIZE) {
    return err(new ExternalApiError({ message: "Aras sorgusu için çok fazla kod." }));
  }

  const url = creds.testMode ? ENDPOINT.test : ENDPOINT.live;
  let xml: string;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${SOAP_ACTION}"`,
      },
      body: soapBody(creds, integrationCodes),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    xml = await res.text();
    if (!res.ok) {
      logger.error(
        { status: res.status, fault: readTag(xml, "faultstring"), codes: integrationCodes.length },
        "aras_query_http_error",
      );
      return err(new ExternalApiError({ message: "Aras durum servisi hata döndürdü." }));
    }
  } catch (cause) {
    logger.error(
      { message: cause instanceof Error ? cause.message : "unknown" },
      "aras_query_request_failed",
    );
    return err(new ExternalApiError({ message: "Aras durum servisine bağlanılamadı.", cause }));
  }

  const result = readTag(xml, "GetQueryJSONResult");
  if (result === undefined) {
    // An empty result comes back as a self-closing / nil element.
    if (/<(?:\w+:)?GetQueryJSONResult\b[^>]*\/>/.test(xml)) return ok([]);
    logger.error({ length: xml.length }, "aras_query_unexpected_reply");
    return err(new ExternalApiError({ message: "Aras durum servisinden beklenmeyen cevap geldi." }));
  }

  const rows = parseArasQueryResult(result);
  if (rows.ok) {
    logger.info(
      { codes: integrationCodes.length, rows: rows.value.length, testMode: creds.testMode },
      "aras_query_done",
    );
  }
  return rows;
}
