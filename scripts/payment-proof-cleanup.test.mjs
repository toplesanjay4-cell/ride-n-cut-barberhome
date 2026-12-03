import assert from "node:assert/strict";
import test from "node:test";
import { removeUnattachedPaymentProof } from "../lib/payment-proof-cleanup.mjs";

const path = "booking-id/12345/081234567890/1796083200000-file-id.pdf";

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
