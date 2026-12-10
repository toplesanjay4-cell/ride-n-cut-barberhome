import assert from "node:assert/strict";
import test from "node:test";
import { callCustomerDetailRpcSafely } from "../lib/customer-detail-rpc.mjs";

test("preserves successful customer detail RPC results", async () => {
  const result = await callCustomerDetailRpcSafely(
    { async rpc(name, parameters) { return { data: [{ name, ...parameters }], error: null }; } },
    "customer_booking_quote",
    { p_booking_id: "booking-1" },
  );
  assert.deepEqual(result, {
    data: [{ name: "customer_booking_quote", p_booking_id: "booking-1" }],
    error: null,
  });
});

test("preserves returned Supabase errors for partial-detail reporting", async () => {
  const error = { code: "PGRST000" };
  const result = await callCustomerDetailRpcSafely(
    { async rpc() { return { data: null, error }; } },
    "customer_booking_payment",
    {},
  );
  assert.deepEqual(result, { data: null, error });
});

test("converts rejected network promises into a safe detail failure", async () => {
  const result = await callCustomerDetailRpcSafely(
    { async rpc() { throw new Error("private network detail"); } },
    "customer_booking_cancellation_status",
    {},
  );
  assert.deepEqual(result, { data: null, error: true });
});

test("rejects malformed RPC envelopes instead of treating missing errors as success", async () => {
  const malformed = [
    null,
    [],
    { data: [{ status: "unexpected" }] },
    { error: null },
    { data: undefined, error: null },
    { data: null, error: undefined },
    { data: null, error: "not-an-error-object" },
    { data: null, error: [] },
  ];
  for (const response of malformed) {
    assert.deepEqual(
      await callCustomerDetailRpcSafely({ async rpc() { return response; } }, "rpc", {}),
      { data: null, error: true },
    );
  }
});

test("handles missing clients and malformed RPC responses", async () => {
  assert.deepEqual(await callCustomerDetailRpcSafely(null, "rpc", {}), {
    data: null,
    error: true,
  });
  assert.deepEqual(await callCustomerDetailRpcSafely(
    { async rpc() { return undefined; } },
    "rpc",
    {},
  ), { data: null, error: true });
});
