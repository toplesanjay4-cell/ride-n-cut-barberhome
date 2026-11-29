import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCustomerBookingDetail,
  parseCustomerBookingHistory,
} from "../lib/customer-booking-history.mjs";

const bookingId = "6c3a9f1e-4b72-4d18-9a35-7c2e6f8b1d40";

test("accepts an empty customer booking history", () => {
  assert.deepEqual(parseCustomerBookingHistory([]), []);
});

test("accepts history rows with unique valid booking UUIDs", () => {
  const rows = [{ id: bookingId, status: "pending" }];
  assert.deepEqual(parseCustomerBookingHistory(rows), rows);
});

test("rejects non-array, malformed, invalid-ID, and duplicate history results", () => {
  const invalidResults = [
    null,
    undefined,
    {},
    { id: bookingId },
    [null],
    [[]],
    [{ id: "not-a-uuid" }],
    [{ id: bookingId }, { id: bookingId }],
  ];

  for (const result of invalidResults) {
    assert.equal(parseCustomerBookingHistory(result), null);
  }
});

test("accepts zero or one row from a table-returning detail RPC", () => {
  assert.deepEqual(parseCustomerBookingDetail([]), { valid: true, row: null });
  const row = { payment_status: "waiting_verification" };
  assert.deepEqual(parseCustomerBookingDetail([row]), { valid: true, row });
});

test("rejects malformed or duplicate detail RPC rows", () => {
  const invalidResults = [
    null,
    undefined,
    {},
    { payment_status: "paid" },
    [null],
    [[]],
    [{ id: 1 }, { id: 2 }],
  ];

  for (const result of invalidResults) {
    assert.deepEqual(parseCustomerBookingDetail(result), { valid: false, row: null });
  }
});
