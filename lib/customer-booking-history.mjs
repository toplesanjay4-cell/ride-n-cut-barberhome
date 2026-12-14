import { isValidBookingId } from "./customer-identity.mjs";

const PAYMENT_METHODS = new Set(["cash", "bank_transfer", "e_wallet", "qris"]);
const PAYMENT_STATUSES = new Set(["unpaid", "waiting_verification", "paid", "rejected", "refunded"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidTimestamp(value) {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Date.parse(value));
}

function isNullableTimestamp(value) {
  return value === null || isValidTimestamp(value);
}

function parseNonNegativeNumber(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseSingleRow(data, parseRow) {
  if (!Array.isArray(data) || data.length > 1) return { valid: false, row: null };
  if (data.length === 0) return { valid: true, row: null };
  if (!isRecord(data[0])) return { valid: false, row: null };

  const row = parseRow(data[0]);
  return row ? { valid: true, row } : { valid: false, row: null };
}

/**
 * Validate and project the customer-visible booking fields.
 * Sensitive columns returned by an RPC (phone, address, booking code, or map
 * coordinates) are deliberately never copied into the HTTP response.
 *
 * @param {unknown} data
 * @returns {Record<string, unknown>[]|null}
 */
export function parseCustomerBookingHistory(data) {
  if (!Array.isArray(data)) return null;

  const seenIds = new Set();
  const safeRows = [];
  for (const row of data) {
    if (!isRecord(row) || !isValidBookingId(row.id)) return null;
    const normalizedId = row.id.toLowerCase();
    if (seenIds.has(normalizedId)) return null;
    seenIds.add(normalizedId);

    if (typeof row.customer_name !== "string" || row.customer_name.trim() === ""
      || !isValidTimestamp(row.start_at)
      || typeof row.status !== "string" || row.status.trim() === ""
      || (row.notes !== undefined && row.notes !== null && typeof row.notes !== "string")
      || (row.barber_name !== undefined && row.barber_name !== null && typeof row.barber_name !== "string")) {
      return null;
    }

    safeRows.push({
      id: row.id,
      customer_name: row.customer_name,
      start_at: row.start_at,
      status: row.status,
      notes: typeof row.notes === "string" ? row.notes : null,
      barber_name: typeof row.barber_name === "string" ? row.barber_name : null,
    });
  }

  return safeRows;
}

/**
 * Quote RPCs may return zero or one row. Normalize numeric values and expose
 * only the fields rendered by the customer page.
 *
 * @param {unknown} data
 * @returns {{valid:boolean,row:Record<string, unknown>|null}}
 */
export function parseCustomerBookingQuote(data) {
  return parseSingleRow(data, (row) => {
    const servicePrice = parseNonNegativeNumber(row.service_price);
    const travelFee = parseNonNegativeNumber(row.travel_fee);
    const totalPrice = parseNonNegativeNumber(row.total_price);
    if (!isValidBookingId(row.quote_id)
      || typeof row.service_name !== "string" || row.service_name.trim() === ""
      || servicePrice === null || travelFee === null || totalPrice === null
      || !isValidTimestamp(row.quoted_at)
      || !isNullableTimestamp(row.customer_approved_at)) {
      return null;
    }

    return {
      quote_id: row.quote_id,
      service_name: row.service_name,
      service_price: servicePrice,
      travel_fee: travelFee,
      total_price: totalPrice,
      quoted_at: row.quoted_at,
      customer_approved_at: row.customer_approved_at,
    };
  });
}

/**
 * Payment RPCs may return zero or one row. Do not pass proof paths or any
 * unexpected database columns to the public customer response.
 *
 * @param {unknown} data
 * @returns {{valid:boolean,row:Record<string, unknown>|null}}
 */
export function parseCustomerBookingPayment(data) {
  return parseSingleRow(data, (row) => {
    if (!PAYMENT_METHODS.has(row.method_type)
      || !PAYMENT_STATUSES.has(row.payment_status)
      || typeof row.has_proof !== "boolean"
      || !isValidTimestamp(row.created_at)) {
      return null;
    }

    return {
      method_type: row.method_type,
      payment_status: row.payment_status,
      has_proof: row.has_proof,
      created_at: row.created_at,
    };
  });
}

/**
 * Validate the shape of a table-returning detail RPC used for cancellation
 * status. Its caller reads only the cancellation_status scalar.
 *
 * @param {unknown} data
 * @returns {{valid:boolean,row:Record<string, unknown>|null}}
 */
export function parseCustomerBookingDetail(data) {
  return parseSingleRow(data, (row) => row);
}


/**
 * Invoke the primary customer history RPC defensively. A thrown request or
 * malformed Supabase envelope is unavailable, not an empty booking history.
 *
 * @param {{rpc?:unknown}|null|undefined} client
 * @param {string} functionName
 * @param {Record<string,unknown>} args
 * @returns {Promise<{data:unknown,error:unknown}|null>}
 */
export async function callCustomerBookingHistoryRpcSafely(client, functionName, args) {
  if (!client || typeof client !== "object" || typeof client.rpc !== "function") return null;

  try {
    const result = await client.rpc(functionName, args);
    if (!result || typeof result !== "object" || Array.isArray(result)
      || !Object.prototype.hasOwnProperty.call(result, "data")
      || !Object.prototype.hasOwnProperty.call(result, "error")) {
      return null;
    }
    if (result.error !== null && (typeof result.error !== "object" || Array.isArray(result.error))) {
      return null;
    }
    return { data: result.data, error: result.error };
  } catch {
    return null;
  }
}
