import assert from "node:assert/strict";
import test from "node:test";
import { removeUnattachedPaymentProof, uploadPaymentProofSafely } from "../lib/payment-proof-cleanup.mjs";

const path = "booking-id/12345/081234567890/1796083200000-file-id.pdf";
const bytes = new Uint8Array([37, 80, 68, 70]);

test("removes an uploaded object when the storage cleanup succeeds", async () => {
  const calls = [];
  const storage = {
    from(bucket) {
      assert.equal(bucket, "rnc-payment-proofs");
      return {
        async remove(paths) {
          calls.push(paths);
          return { data: [{ name: path }], error: null };
        },
      };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), true);
  assert.deepEqual(calls, [[path]]);
});

test("reports a failed cleanup when storage returns an error", async () => {
  const storage = {
    from() {
      return { async remove() { return { error: { message: "storage unavailable" } }; } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("contains thrown storage failures without leaking their details", async () => {
  const storage = {
    from() {
      return { async remove() { throw new Error("private storage failure"); } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("rejects missing storage clients and empty paths without calling storage", async () => {
  assert.equal(await removeUnattachedPaymentProof(null, path), false);
  assert.equal(await removeUnattachedPaymentProof({ from() { throw new Error("must not run"); } }, ""), false);
});

test("accepts an upload only when Storage confirms the expected object path", async () => {
  const storage = {
    from(bucket) {
      assert.equal(bucket, "rnc-payment-proofs");
      return {
        async upload(actualPath, actualBytes, options) {
          assert.equal(actualPath, path);
          assert.deepEqual(actualBytes, bytes);
          assert.deepEqual(options, { upsert: false, contentType: "application/pdf" });
          return { data: { path }, error: null };
        },
      };
    },
  };

  assert.deepEqual(await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"), {
    uploaded: true,
    cleanupConfirmed: true,
  });
});

test("cleans up when Storage returns an upload error", async () => {
  const removed = [];
  const storage = {
    from() {
      return {
        async upload() { return { data: null, error: { message: "upload failed" } }; },
        async remove(paths) { removed.push(paths); return { data: [{ name: path }], error: null }; },
      };
    },
  };

  assert.deepEqual(await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"), {
    uploaded: false,
    cleanupConfirmed: true,
  });
  assert.deepEqual(removed, [[path]]);
});

test("cleans up after an ambiguous thrown upload and reports uncertain cleanup", async () => {
  const storage = {
    from() {
      return {
        async upload() { throw new Error("connection lost after request"); },
        async remove() { throw new Error("cleanup unavailable"); },
      };
    },
  };

  assert.deepEqual(await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"), {
    uploaded: false,
    cleanupConfirmed: false,
  });
});
