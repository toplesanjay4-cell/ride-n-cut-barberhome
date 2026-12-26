/**
 * Remove a payment-proof object when its database attachment fails.
 * A successful cleanup requires Storage to confirm that the requested object
 * appears in the deletion result; an empty or malformed result is ambiguous.
 *
 * @param {{from:(bucket:string)=>{remove:(paths:string[])=>Promise<{data?:unknown,error?:unknown}>}}} storage
 * @param {string} path
 * @returns {Promise<boolean>}
 */
export async function removeUnattachedPaymentProof(storage, path) {
  if (!storage || typeof path !== "string" || !path) return false;

  try {
    const result = await storage.from("rnc-payment-proofs").remove([path]);
    return Boolean(
      result
      && typeof result === "object"
      && Object.prototype.hasOwnProperty.call(result, "data")
      && Object.prototype.hasOwnProperty.call(result, "error")
      && result.error === null
      && Array.isArray(result.data)
      && result.data.some((item) => item && typeof item === "object"
        && Object.prototype.hasOwnProperty.call(item, "name")
        && item.name === path),
    );
  } catch {
    return false;
  }
}

/**
 * Upload a proof while accounting for ambiguous network failures. A rejected
 * upload request can occur after Storage accepted the object, so every
 * unsuccessful or malformed response triggers a best-effort removal.
 *
 * @param {object} storage
 * @param {string} path
 * @param {Uint8Array} bytes
 * @param {string} contentType
 * @returns {Promise<{uploaded:boolean, cleanupConfirmed:boolean}>}
 */
export async function uploadPaymentProofSafely(storage, path, bytes, contentType) {
  if (!storage || typeof path !== "string" || !path || !(bytes instanceof Uint8Array) || !bytes.byteLength || typeof contentType !== "string" || !contentType) {
    return { uploaded: false, cleanupConfirmed: true };
  }

  try {
    const result = await storage.from("rnc-payment-proofs").upload(path, bytes, {
      upsert: false,
      contentType,
    });
    if (result && typeof result === "object"
      && Object.prototype.hasOwnProperty.call(result, "data")
      && Object.prototype.hasOwnProperty.call(result, "error")
      && result.error === null
      && result.data && typeof result.data === "object" && !Array.isArray(result.data)
      && Object.prototype.hasOwnProperty.call(result.data, "path")
      && result.data.path === path) {
      return { uploaded: true, cleanupConfirmed: true };
    }
  } catch {
    // A transport rejection does not prove that Storage rejected the upload.
  }

  return {
    uploaded: false,
    cleanupConfirmed: await removeUnattachedPaymentProof(storage, path),
  };
}

/**
 * A cleanup is safe only after the database explicitly confirms rejection.
 * A timeout or transport error is ambiguous: the attach transaction may
 * already have committed, so deleting the object could break a valid payment.
 *
 * @param {"success"|"rejected"|"unavailable"} outcome
 * @returns {boolean}
 */
export function isDefinitivePaymentProofAttachRejection(outcome) {
  return outcome === "rejected";
}
