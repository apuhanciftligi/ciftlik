/**
 * Aras Kargo shipment status → our order status. Pure.
 *
 * Codes from Aras's "Kargo Son Durum Sorgulama Servisleri" document
 * (GetQueryJSON, QueryType 39):
 *   DURUM_KODU  1 Çıkış Şubesinde, 2 Yolda, 3 Teslimat Şubesinde,
 *               4 Teslimatta, 5 Parçalı Teslimat, 6 Teslim Edildi,
 *               7 Yönlendirildi
 *   TIP_KODU    1 Normal, 2 Yönlendirildi, 3 İade edildi
 *
 * A return (TIP_KODU 3) is never treated as delivered: "Teslim Edildi" on a
 * return means it came back to us. Returns change nothing automatically; the
 * admin decides what happens to the order.
 */

/** What Aras says about one shipment, in our words. */
export type ArasShipmentState = "in_transit" | "delivered" | "returned";

/** Order statuses the sync looks at; anything else is never touched. */
export type ArasSyncableStatus = "confirmed" | "shipped";

const IN_TRANSIT_CODES: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, 7]);
const DELIVERED_CODE = 6;
const RETURN_TYPE_CODE = 3;

/** One row's state, or null when the codes are missing or unknown. */
export function arasShipmentState(
  statusCode: number | null,
  typeCode: number | null,
): ArasShipmentState | null {
  if (typeCode === RETURN_TYPE_CODE) return "returned";
  if (statusCode === DELIVERED_CODE) return "delivered";
  if (statusCode !== null && IN_TRANSIT_CODES.has(statusCode)) return "in_transit";
  return null;
}

/**
 * One order can have more than one Aras row (e.g. a return waybill next to
 * the original). Conservative merge: any return wins; delivered only when
 * every row says delivered; otherwise in transit if any row does.
 */
export function combineArasStates(
  states: ReadonlyArray<ArasShipmentState | null>,
): ArasShipmentState | null {
  if (states.length === 0) return null;
  if (states.includes("returned")) return "returned";
  if (states.every((s) => s === "delivered")) return "delivered";
  if (states.some((s) => s === "in_transit" || s === "delivered")) return "in_transit";
  return null;
}

/**
 * The status to move the order to, or null to leave it alone. Only ever
 * moves forward (confirmed → shipped → delivered; confirmed → delivered), so
 * running the sync again on the same answer changes nothing.
 */
export function arasSyncTarget(
  current: ArasSyncableStatus,
  state: ArasShipmentState | null,
): "shipped" | "delivered" | null {
  if (state === "delivered") return "delivered";
  if (state === "in_transit" && current === "confirmed") return "shipped";
  return null;
}
