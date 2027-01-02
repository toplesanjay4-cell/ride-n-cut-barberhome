/**
 * Classify a Supabase RPC result that is expected to return a boolean.
 * Database/network errors and malformed responses are service failures; a
 * valid false result is a business-rule rejection and should remain a 4xx.
 *
 * @param {{error?:unknown,data?:unknown}|null|undefined} result
 * @returns {"success"|"rejected"|"unavailable"}
 */
export function getCustomerBooleanRpcOutcome(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return "unavailable";
  }

  // Read own data properties without invoking accessors supplied by an
  // unexpected response object. Proxies can also throw from descriptor traps,
  // so keep response inspection inside the same fail-closed boundary.
  try {
    const dataDescriptor = Object.getOwnPropertyDescriptor(result, "data");
    const errorDescriptor = Object.getOwnPropertyDescriptor(result, "error");
    if (!dataDescriptor || !("value" in dataDescriptor)
      || !errorDescriptor || !("value" in errorDescriptor)
      || errorDescriptor.value !== null) {
      return "unavailable";
    }

    if (dataDescriptor.value === true) return "success";
    if (dataDescriptor.value === false) return "rejected";
    return "unavailable";
  } catch {
    return "unavailable";
  }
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
