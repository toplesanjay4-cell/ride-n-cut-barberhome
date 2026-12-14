import assert from "node:assert/strict";
import test from "node:test";
import {
  callCustomerBookingHistoryRpcSafely,
  parseCustomerBookingDetail,
  parseCustomerBookingHistory,
  parseCustomerBookingPayment,
  parseCustomerBookingQuote,
} from "../lib/customer-booking-history.mjs";

const bookingId = "6c3a9f1e-4b72-4d18-9a35-7c2e6f8b1d40";
const quoteId = "7d4b0a2f-5c83-4e29-8b46-6d3f7a9c2e51";
const timestamp = "2026-11-30T02:00:00.000Z";

test("accepts an empty customer booking history", () => {
  assert.deepEqual(parseCustomerBookingHistory([]), []);
});

test("accepts history rows with unique valid booking UUIDs", () => {
  const rows = [{
    id: bookingId,
    customer_name: "Pelanggan",
    start_at: timestamp,
    status: "pending",
    notes: null,
    barber_name: "Barber",
  }];
  assert.deepEqual(parseCustomerBookingHistory(rows), rows);
});

test("projects history to customer-safe fields and strips private columns", () => {
  const result = parseCustomerBookingHistory([{
    id: bookingId,
    customer_name: "Pelanggan",
    start_at: timestamp,
    status: "confirmed",
    notes: "Potong rapi",
    barber_name: "Barber",
    phone: "081234567890",
    address: "Alamat pribadi",
    booking_code: "12345",
    customer_latitude: -8.1,
    customer_longitude: 111.9,
  }]);

  assert.deepEqual(result, [{
    id: bookingId,
    customer_name: "Pelanggan",
    start_at: timestamp,
    status: "confirmed",
    notes: "Potong rapi",
    barber_name: "Barber",
  }]);
  assert.equal("phone" in result[0], false);
  assert.equal("address" in result[0], false);
  assert.equal("booking_code" in result[0], false);
  assert.equal("customer_latitude" in result[0], false);
  assert.equal("customer_longitude" in result[0], false);
});

test("rejects non-array, malformed, invalid-ID, and duplicate history results", () => {
  const invalidResults = [
    null,
    undefined,
    {},
    { id: bookingId },
    [null],
    [[]],
    [{ id: "not-a-uuid", customer_name: "Pelanggan", start_at: timestamp, status: "pending" }],
    [
      { id: bookingId, customer_name: "Pelanggan", start_at: timestamp, status: "pending" },
      { id: bookingId.toUpperCase(), customer_name: "Pelanggan", start_at: timestamp, status: "pending" },
    ],
  ];

  for (const result of invalidResults) {
    assert.equal(parseCustomerBookingHistory(result), null);
  }
});

test("rejects history rows with invalid customer-visible fields", () => {
  const base = { id: bookingId, customer_name: "Pelanggan", start_at: timestamp, status: "pending" };
  const invalidRows = [
    { ...base, customer_name: "  " },
    { ...base, start_at: "not-a-date" },
    { ...base, status: "" },
    { ...base, notes: 123 },
    { ...base, barber_name: {} },
  ];

  for (const row of invalidRows) {
    assert.equal(parseCustomerBookingHistory([row]), null);
  }
});

test("accepts zero or one row from a cancellation detail RPC", () => {
  assert.deepEqual(parseCustomerBookingDetail([]), { valid: true, row: null });
  const row = { cancellation_status: "requested" };
  assert.deepEqual(parseCustomerBookingDetail([row]), { valid: true, row });
});

test("rejects malformed or duplicate cancellation detail rows", () => {
  const invalidResults = [
    null,
    undefined,
    {},
    { cancellation_status: "approved" },
    [null],
    [[]],
    [{ id: 1 }, { id: 2 }],
  ];

  for (const result of invalidResults) {
    assert.deepEqual(parseCustomerBookingDetail(result), { valid: false, row: null });
  }
});

test("normalizes quote numeric values and projects only customer-visible fields", () => {
  const result = parseCustomerBookingQuote([{
    quote_id: quoteId,
    service_name: "Potong rambut",
    service_price: "125000.00",
    travel_fee: 10000,
    total_price: "135000.00",
    quoted_at: timestamp,
    customer_approved_at: null,
    quoted_by: "private-user-id",
    notes: "internal admin note",
  }]);

  assert.deepEqual(result, {
    valid: true,
    row: {
      quote_id: quoteId,
      service_name: "Potong rambut",
      service_price: 125000,
      travel_fee: 10000,
      total_price: 135000,
      quoted_at: timestamp,
      customer_approved_at: null,
    },
  });
  assert.equal("quoted_by" in result.row, false);
  assert.equal("notes" in result.row, false);
});

test("rejects malformed quote rows and invalid monetary values", () => {
  const base = {
    quote_id: quoteId,
    service_name: "Potong rambut",
    service_price: 125000,
    travel_fee: 10000,
    total_price: 135000,
    quoted_at: timestamp,
    customer_approved_at: null,
  };
  const invalidResults = [
    null,
    {},
    [null],
    [{ ...base, quote_id: "bad-id" }],
    [{ ...base, service_price: -1 }],
    [{ ...base, total_price: "not-money" }],
    [{ ...base, quoted_at: "not-a-date" }],
    [{ ...base, customer_approved_at: "not-a-date" }],
    [base, base],
  ];

  for (const result of invalidResults) {
    assert.deepEqual(parseCustomerBookingQuote(result), { valid: false, row: null });
  }
});

test("projects only validated payment fields and strips private proof paths", () => {
  const result = parseCustomerBookingPayment([{
    method_type: "bank_transfer",
    payment_status: "waiting_verification",
    has_proof: true,
    created_at: timestamp,
    proof_url: bookingId + "/12345/private/file.pdf",
    verified_by: "private-user-id",
  }]);

  assert.deepEqual(result, {
    valid: true,
    row: {
      method_type: "bank_transfer",
      payment_status: "waiting_verification",
      has_proof: true,
      created_at: timestamp,
    },
  });
  assert.equal("proof_url" in result.row, false);
  assert.equal("verified_by" in result.row, false);
});

test("rejects malformed payment rows and duplicate payment results", () => {
  const base = {
    method_type: "qris",
    payment_status: "waiting_verification",
    has_proof: false,
    created_at: timestamp,
  };
  const invalidResults = [
    null,
    {},
    [null],
    [{ ...base, method_type: "crypto" }],
    [{ ...base, payment_status: "processing" }],
    [{ ...base, has_proof: "false" }],
    [{ ...base, created_at: "not-a-date" }],
    [base, base],
  ];

  for (const result of invalidResults) {
    assert.deepEqual(parseCustomerBookingPayment(result), { valid: false, row: null });
  }
});


test("safely returns a valid customer history RPC envelope", async () => {
  const expected = [{ id: bookingId, customer_name: "Pelanggan", start_at: timestamp, status: "pending" }];
  const client = { rpc: async () => ({ data: expected, error: null }) };
  assert.deepEqual(await callCustomerBookingHistoryRpcSafely(client, "customer_booking_history", {}), {
    data: expected,
    error: null,
  });
});

test("treats thrown, rejected, missing, and malformed history RPC calls as unavailable", async () => {
  const clients = [
    null,
    {},
    { rpc: true },
    { rpc: () => { throw new Error("private database detail"); } },
    { rpc: async () => { throw new Error("private network detail"); } },
    { rpc: async () => null },
    { rpc: async () => ({ data: [] }) },
    { rpc: async () => ({ data: [], error: undefined }) },
    { rpc: async () => ({ data: [], error: "invalid error" }) },
    { rpc: async () => [] },
  ];

  for (const client of clients) {
    assert.equal(await callCustomerBookingHistoryRpcSafely(client, "customer_booking_history", {}), null);
  }
});
