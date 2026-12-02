import assert from "node:assert/strict";
import test from "node:test";
import { getCustomerBooleanRpcOutcome } from "../lib/customer-rpc-result.mjs";

test("classifies a successful true RPC result", () => {
  assert.equal(getCustomerBooleanRpcOutcome({ data: true, error: null }), "success");
});

test("classifies a valid false result as a business-rule rejection", () => {
  for (const data of [false, null, undefined, 0, "true"]) {
    assert.equal(getCustomerBooleanRpcOutcome({ data, error: null }), "rejected");
  }
});

test("classifies returned RPC errors as service unavailable", () => {
  assert.equal(getCustomerBooleanRpcOutcome({
    data: null,
    error: { message: "database unavailable" },
  }), "unavailable");
});

test("classifies missing or malformed RPC results as service unavailable", () => {
  for (const result of [null, undefined, "true", 1]) {
    assert.equal(getCustomerBooleanRpcOutcome(result), "unavailable");
  }
});
