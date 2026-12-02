import assert from "node:assert/strict";
import test from "node:test";
import { getCustomerBooleanRpcOutcome } from "../lib/customer-rpc-result.mjs";

test("classifies a successful true RPC result", () => {
  assert.equal(getCustomerBooleanRpcOutcome({ data: true, error: null }), "success");
});

test("classifies a valid false result as a business-rule rejection", () => {
  assert.equal(getCustomerBooleanRpcOutcome({ data: false, error: null }), "rejected");
});

test("classifies returned RPC errors as service unavailable", () => {
  assert.equal(getCustomerBooleanRpcOutcome({
    data: null,
    error: { message: "database unavailable" },
  }), "unavailable");
});

test("classifies missing or malformed RPC results as service unavailable", () => {
  const malformed = [
    null,
    undefined,
    "true",
    1,
    [],
    {},
    { error: null },
    { data: null, error: null },
    { data: "true", error: null },
  ];

  for (const result of malformed) {
    assert.equal(getCustomerBooleanRpcOutcome(result), "unavailable");
  }
});
