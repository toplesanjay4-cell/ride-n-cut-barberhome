/**
 * Remove a payment-proof object when its database attachment fails.
 * Storage errors and thrown transport failures are reported as an unsuccessful
 * cleanup so callers can avoid pretending the upload was rolled back.
 *
 * @param {{from:(bucket:string)=>{remove:(paths:string[])=>Promise<{error?:unknown}>}}} storage
 * @param {string} path
 * @returns {Promise<boolean>}
 */
export async function removeUnattachedPaymentProof(storage, path) {
  if (!storage || typeof path !== "string" || !path) return false;

  try {
    const result = await storage.from("rnc-payment-proofs").remove([path]);
    return Boolean(result && typeof result === "object" && !result.error);
  } catch {
    return false;
  }
}
