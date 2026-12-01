import assert from "node:assert/strict";
import test from "node:test";
import { buildPaymentProofObjectPath } from "../lib/payment-proof-path.mjs";

const bookingId = "6c3a9f1e-4b72-4d18-9a35-7c2e6f8b1d40";
const fileId = "7d4b0a2f-5c83-4e29-8b46-6d3f7a9c2e51";

test("builds the four-segment object path required by the Storage policy and attach RPC", () => {
  const path = buildPaymentProofObjectPath({
    bookingId,
    code: "12345",
    phone: "081234567890",
    timestamp: 1796083200000,
    fileId,
    extension: "pdf",
  });

  assert.equal(
    path,
    `${bookingId}/12345/081234567890/1796083200000-${fileId}.pdf`,
  );

  const [pathBookingId, pathCode, pathPhone, filename] = path.split("/");
  assert.equal(pathBookingId, bookingId);
  assert.match(pathCode, /^\\d{5}$/);
  assert.match(pathPhone, /^\\d{8,16}$/);
  assert.match(filename, /^\\d{10,16}-[A-Za-z0-9._-]{1,200}$/);
});

test("supports every file extension accepted by the payment proof API", () => {
  for (const extension of ["jpg", "png", "webp", "pdf"]) {
    const path = buildPaymentProofObjectPath({
      bookingId,
      code: "12345",
      phone: "081234567890",
      timestamp: 1796083200000,
      fileId,
      extension,
    });

    assert.ok(path?.endsWith(`.${extension}`));
  }
});

test("rejects path components that would fail the database and Storage guards", () => {
  const base = {
    bookingId,
    code: "12345",
    phone: "081234567890",
    timestamp: 1796083200000,
    fileId,
    extension: "jpg",
  };
  const invalidInputs = [
    { bookingId: "not-a-uuid" },
    { code: "1234" },
    { phone: "0812345" },
    { phone: "0812345678901234567" },
    { timestamp: "1796083200000" },
    { timestamp: 123 },
    { fileId: "../proof" },
    { extension: "svg" },
    { extension: ".pdf" },
  ];

  for (const invalid of invalidInputs) {
    assert.equal(buildPaymentProofObjectPath({ ...base, ...invalid }), null);
  }
});
