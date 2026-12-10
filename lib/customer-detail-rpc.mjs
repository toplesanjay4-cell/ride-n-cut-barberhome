/**
 * Call a customer-facing detail RPC without allowing a rejected network
 * promise to abort the entire booking-history response. Returned Supabase
 * errors are preserved; thrown failures and malformed response envelopes
 * become a generic error marker.
 *
 * @param {{rpc:(name:string, parameters:Record<string, unknown>)=>PromiseLike<{data:unknown,error:unknown|null}>}} client
 * @param {string} name
 * @param {Record<string, unknown>} parameters
 * @returns {Promise<{data:unknown,error:unknown|null}>}
 */
export async function callCustomerDetailRpcSafely(client, name, parameters) {
  try {
    if (!client || typeof client.rpc !== "function") {
      return { data: null, error: true };
    }
    const result = await client.rpc(name, parameters);
    if (
      !result
      || typeof result !== "object"
      || Array.isArray(result)
      || !Object.prototype.hasOwnProperty.call(result, "data")
      || result.data === undefined
      || !Object.prototype.hasOwnProperty.call(result, "error")
      || (
        result.error !== null
        && (typeof result.error !== "object" || Array.isArray(result.error))
      )
    ) {
      return { data: null, error: true };
    }
    return { data: result.data, error: result.error };
  } catch {
    return { data: null, error: true };
  }
}
