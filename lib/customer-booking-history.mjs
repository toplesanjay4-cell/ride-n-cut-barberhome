import { isValidBookingId } from "./customer-identity.mjs";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validate the row collection returned by customer_booking_history before
 * using its IDs in follow-up RPC calls.
 *
 * @param {unknown} data
 * @returns {Record<string, unknown>[]|null}
 */
export function parseCustomerBookingHistory(data) {
  if (!Array.isArray(data)) return null;

  const seenIds = new Set();
  for (const row of data) {
    if (!isRecord(row) || !isValidBookingId(row.id) || seenIds.has(row.id)) return null;
    seenIds.add(row.id);
  }

  return data;
}

/**
 * Table-returning customer detail RPCs may return zero or one row. Reject
 * unexpected shapes and duplicate rows instead of silently picking the first.
 *
 * @param {unknown} data
 * @returns {{valid:boolean,row:Record<string, unknown>|null}}
 */
export function parseCustomerBookingDetail(data) {
  if (!Array.isArray(data) || data.length > 1) return { valid: false, row: null };
  if (data.length === 0) return { valid: true, row: null };
  if (!isRecord(data[0])) return { valid: false, row: null };

  return { valid: true, row: data[0] };
}
