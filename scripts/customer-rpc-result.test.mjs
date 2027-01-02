import assert from "node:assert/strict";
import test from "node:test";
import {
  callCustomerBooleanRpcSafely,
  getCustomerBooleanRpcOutcome,
} from "../lib/customer-rpc-result.mjs";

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
    { data: true },
    { data: false },
    { data: true, error: undefined },
    { data: false, error: undefined },
    { data: true, error: false },
    { data: false, error: [] },
  ];

  for (const result of malformed) {
    assert.equal(getCustomerBooleanRpcOutcome(result), "unavailable");
  }
});

test("rejects RPC data and error fields inherited from a prototype", () => {
  const inheritedData = Object.create({ data: true, error: null });
  const inheritedError = Object.create({ error: null });
  inheritedError.data = false;

  assert.equal(getCustomerBooleanRpcOutcome(inheritedData), "unavailable");
  assert.equal(getCustomerBooleanRpcOutcome(inheritedError), "unavailable");
});

test("rejects accessor-based RPC fields without invoking their getters", () => {
  let getterCalls = 0;
  const throwingData = { error: null };
  Object.defineProperty(throwingData, "data", {
    get() {
      getterCalls += 1;
      throw new Error("unexpected data getter");
    },
  });

  const throwingError = { data: true };
  Object.defineProperty(throwingError, "error", {
    get() {
      getterCalls += 1;
      throw new Error("unexpected error getter");
    },
  });

  assert.doesNotThrow(() => {
    assert.equal(getCustomerBooleanRpcOutcome(throwingData), "unavailable");
    assert.equal(getCustomerBooleanRpcOutcome(throwingError), "unavailable");
  });
  assert.equal(getterCalls, 0);
});

test("safely classifies successful and rejected RPC calls", async () => {
  const client = {
    rpc: async (_name, _args) => ({ data: true, error: null }),
  };
  assert.equal(await callCustomerBooleanRpcSafely(client, "approve", {}), "success");
  client.rpc = async () => ({ data: false, error: null });
  assert.equal(await callCustomerBooleanRpcSafely(client, "approve", {}), "rejected");
});

test("treats rejected promises and synchronous RPC throws as unavailable", async () => {
  const client = { rpc: () => Promise.reject(new Error("network failure")) };
  assert.equal(await callCustomerBooleanRpcSafely(client, "approve", {}), "unavailable");
  client.rpc = () => { throw new Error("synchronous failure"); };
  assert.equal(await callCustomerBooleanRpcSafely(client, "approve", {}), "unavailable");
});

test("treats a missing RPC client or method as unavailable", async () => {
  assert.equal(await callCustomerBooleanRpcSafely(null, "approve", {}), "unavailable");
  assert.equal(await callCustomerBooleanRpcSafely({}, "approve", {}), "unavailable");
});

test("treats proxy descriptor trap failures as unavailable", () => {
  const throwingDescriptor = new Proxy({ data: true, error: null }, {
    getOwnPropertyDescriptor() {
      throw new Error("unexpected proxy descriptor trap");
    },
  });
  const throwingDataDescriptor = new Proxy({ error: null }, {
    getOwnPropertyDescriptor(target, property) {
      if (property === "data") throw new Error("unexpected data descriptor trap");
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  });

  assert.doesNotThrow(() => {
    assert.equal(getCustomerBooleanRpcOutcome(throwingDescriptor), "unavailable");
    assert.equal(getCustomerBooleanRpcOutcome(throwingDataDescriptor), "unavailable");
  });
});
