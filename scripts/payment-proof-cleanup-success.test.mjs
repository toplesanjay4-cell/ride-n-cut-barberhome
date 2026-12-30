import assert from "node:assert/strict";
import test from "node:test";
import { uploadPaymentProofSafely } from "../lib/payment-proof-cleanup.mjs";

const path = "booking-id/12345/081234567890/1796083200000-file-id.pdf";
const bytes = new Uint8Array([37, 80, 68, 70]);

test("does not attempt cleanup after Storage confirms the exact uploaded object", async () => {
  let clientCreations = 0;
  let uploadAttempts = 0;
  let removalAttempts = 0;

  const storage = {
    from(bucket) {
      clientCreations += 1;
      assert.equal(bucket, "rnc-payment-proofs");
      return {
        async upload(actualPath, actualBytes, options) {
          uploadAttempts += 1;
          assert.equal(actualPath, path);
          assert.deepEqual(actualBytes, bytes);
          assert.deepEqual(options, {
            upsert: false,
            contentType: "application/pdf",
          });
          return { data: { path }, error: null };
        },
        async remove() {
          removalAttempts += 1;
          throw new Error("cleanup must not run after confirmed upload");
        },
      };
    },
  };

  assert.deepEqual(
    await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"),
    { uploaded: true, cleanupConfirmed: true },
  );
  assert.equal(clientCreations, 1);
  assert.equal(uploadAttempts, 1);
  assert.equal(removalAttempts, 0);
});
