/**
 * Classify a Supabase RPC result that is expected to return a boolean.
 * Database/network errors are service failures; a valid false result is a
 * business-rule rejection and should remain a client-visible 4xx response.
 *
 * @param {{error?:unknown,data?:unknown}|null|undefined} result
 * @returns {"success"|"rejected"|"unavailable"}
 */
export function getCustomerBooleanRpcOutcome(result) {
  if (!result || typeof result !== "object" || result.error) {
    return "unavailable";
  }

  return result.data === true ? "success" : "rejected";
}
