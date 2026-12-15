/**
 * Classify a Supabase RPC result that is expected to return a boolean.
 * Database/network errors and malformed responses are service failures; a
 * valid false result is a business-rule rejection and should remain a 4xx.
 *
 * @param {{error?:unknown,data?:unknown}|null|undefined} result
 * @returns {"success"|"rejected"|"unavailable"}
 */
export function getCustomerBooleanRpcOutcome(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)
    || !Object.prototype.hasOwnProperty.call(result, "data")
    || !Object.prototype.hasOwnProperty.call(result, "error")
    || (result.error !== null
      && (typeof result.error !== "object" || Array.isArray(result.error)))
    || result.error !== null) {
    return "unavailable";
  }

  if (result.data === true) return "success";
  if (result.data === false) return "rejected";
  return "unavailable";
}

/**
 * Invoke a customer boolean RPC without allowing a thrown/rejected request to
 * escape the API route. A lost response is ambiguous, never a business reject.
 *
 * @param {{rpc?:unknown}|null|undefined} client
 * @param {string} functionName
 * @param {Record<string,unknown>} args
 * @returns {Promise<"success"|"rejected"|"unavailable">}
 */
export async function callCustomerBooleanRpcSafely(client, functionName, args) {
  if (!client || typeof client !== "object" || typeof client.rpc !== "function") {
    return "unavailable";
  }

  try {
    return getCustomerBooleanRpcOutcome(await client.rpc(functionName, args));
  } catch {
    return "unavailable";
  }
}
