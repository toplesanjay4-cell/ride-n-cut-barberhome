import { isValidBookingId } from "./customer-identity.mjs";

const PROOF_EXTENSIONS = new Set(["jpg", "png", "webp", "pdf"]);

/**
 * Build the private Storage object path expected by the customer_attach_payment_proof
 * RPC and rnc_can_upload_payment_proof Storage policy:
 * booking UUID / five-digit code / normalized phone / millisecond timestamp-file UUID.
 *
 * @param {{bookingId:unknown,code:unknown,phone:unknown,timestamp:unknown,fileId:unknown,extension:unknown}} input
 * @returns {string|null}
 */
export function buildPaymentProofObjectPath({ bookingId, code, phone, timestamp, fileId, extension }) {
  const timestampText = Number.isSafeInteger(timestamp) ? String(timestamp) : "";

  if (!isValidBookingId(bookingId)
    || typeof code !== "string" || !/^\d{5}$/.test(code)
    || typeof phone !== "string" || !/^\d{8,16}$/.test(phone)
    || !/^\d{10,16}$/.test(timestampText)
    || !isValidBookingId(fileId)
    || typeof extension !== "string" || !PROOF_EXTENSIONS.has(extension)) {
    return null;
  }

  return `${bookingId}/${code}/${phone}/${timestampText}-${fileId}.${extension}`;
}
