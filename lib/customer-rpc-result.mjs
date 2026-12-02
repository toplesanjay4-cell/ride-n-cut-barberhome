/**
 * Classify a Supabase RPC result that is expected to return a boolean.
 * Database/network errors and malformed responses are service failures; a
 * valid false result is a business-rule rejection and should remain a 4xx.
 *
 * @param {{error?:unknown,data?:unknown}|null|undefined} result
 * @returns {"success"|"rejected"|"unavailable"}
 */
export function getCustomerBooleanRpcOutcome(result) {
  if (!result || typeof result !== "object" || Array.isArray(result) || result.error) {
    return "unavailable";
  }

  if (result.data === true) return "success";
  if (result.data === false) return "rejected";
  return "unavailable";
}
