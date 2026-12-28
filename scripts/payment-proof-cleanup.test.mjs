import assert from "node:assert/strict";
import test from "node:test";
import { removeUnattachedPaymentProof, uploadPaymentProofSafely } from "../lib/payment-proof-cleanup.mjs";

const path = "booking-id/12345/081234567890/1796083200000-file-id.pdf";
const bytes = new Uint8Array([37, 80, 68, 70]);

test("removes an uploaded object when Storage confirms the exact path", async () => {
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

test("does not claim cleanup when Storage returns an empty deletion list", async () => {
  const storage = {
    from() {
      return { async remove() { return { data: [], error: null }; } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("does not claim cleanup when Storage returns a different object", async () => {
  const storage = {
    from() {
      return { async remove() { return { data: [{ name: "another-object.pdf" }], error: null }; } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("reports a failed cleanup when Storage returns an error", async () => {
  const storage = {
    from() {
      return { async remove() { return { data: null, error: { message: "storage unavailable" } }; } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("contains thrown Storage failures without leaking their details", async () => {
  const storage = {
    from() {
      return { async remove() { throw new Error("private storage failure"); } };
    },
  };

  assert.equal(await removeUnattachedPaymentProof(storage, path), false);
});

test("rejects malformed deletion results and Storage client construction failures", async () => {
  const malformedResults = [
    { data: { name: path }, error: null },
    { data: [null], error: null },
    { data: [{}], error: null },
    { data: [{ name: path }], error: "unexpected error shape" },
    { data: [{ name: path }] },
  ];

  for (const result of malformedResults) {
    const storage = {
      from() {
        return { async remove() { return result; } };
      },
    };
    assert.equal(await removeUnattachedPaymentProof(storage, path), false);
  }

  assert.equal(await removeUnattachedPaymentProof({ from() { throw new Error("client unavailable"); } }, path), false);
});

test("rejects missing Storage clients and empty paths without calling Storage", async () => {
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
        async remove() { return { data: [], error: null }; },
      };
    },
  };

  assert.deepEqual(await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"), {
    uploaded: false,
    cleanupConfirmed: false,
  });
});


test("only a definitive database rejection permits proof cleanup", async () => {
  const { isDefinitivePaymentProofAttachRejection } = await import("../lib/payment-proof-cleanup.mjs");
  assert.equal(isDefinitivePaymentProofAttachRejection("rejected"), true);
  assert.equal(isDefinitivePaymentProofAttachRejection("unavailable"), false);
  assert.equal(isDefinitivePaymentProofAttachRejection("success"), false);
});


test("does not accept an upload response that omits the explicit null error field", async () => {
  const removed = [];
  const storage = {
    from() {
      return {
        async upload() { return { data: { path } }; },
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

test("rejects malformed upload success envelopes and attempts exact-path cleanup", async () => {
  const malformedResults = [
    { data: [{ path }], error: null },
    { data: { path: "another-object.pdf" }, error: null },
    { data: {}, error: null },
    { data: { path }, error: "unexpected error shape" },
  ];

  for (const result of malformedResults) {
    const removed = [];
    const storage = {
      from() {
        return {
          async upload() { return result; },
          async remove(paths) {
            removed.push(paths);
            return { data: [{ name: path }], error: null };
          },
        };
      },
    };

    assert.deepEqual(await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"), {
      uploaded: false,
      cleanupConfirmed: true,
    });
    assert.deepEqual(removed, [[path]]);
  }
});

test("rejects invalid upload inputs before contacting Storage", async () => {
  let storageCalls = 0;
  const storage = {
    from() {
      storageCalls += 1;
      throw new Error("Storage must not be called for invalid input");
    },
  };

  const invalidInputs = [
    ["", bytes, "application/pdf"],
    [null, bytes, "application/pdf"],
    [path, new Uint8Array(), "application/pdf"],
    [path, new ArrayBuffer(4), "application/pdf"],
    [path, bytes, ""],
    [path, bytes, null],
    [path, null, "application/pdf"],
  ];

  for (const [invalidPath, invalidBytes, contentType] of invalidInputs) {
    assert.deepEqual(
      await uploadPaymentProofSafely(storage, invalidPath, invalidBytes, contentType),
      { uploaded: false, cleanupConfirmed: true },
    );
  }

  assert.equal(storageCalls, 0);
});


test("reports uncertain upload and cleanup when the Storage client cannot be constructed", async () => {
  let storageClientAttempts = 0;
  const storage = {
    from() {
      storageClientAttempts += 1;
      throw new Error("Storage client unavailable");
    },
  };

  assert.deepEqual(
    await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"),
    { uploaded: false, cleanupConfirmed: false },
  );
  assert.equal(storageClientAttempts, 2);
});

test("rejects Storage response data inherited from the prototype", async () => {
  const inheritedDeletionData = Object.create({ data: [{ name: path }] });
  inheritedDeletionData.error = null;
  const deletionStorage = {
    from() {
      return { async remove() { return inheritedDeletionData; } };
    },
  };
  assert.equal(await removeUnattachedPaymentProof(deletionStorage, path), false);

  const inheritedUploadData = Object.create({ data: { path } });
  inheritedUploadData.error = null;
  const uploadStorage = {
    from() {
      return {
        async upload() { return inheritedUploadData; },
        async remove() { return { data: [{ name: path }], error: null }; },
      };
    },
  };
  assert.deepEqual(
    await uploadPaymentProofSafely(uploadStorage, path, bytes, "application/pdf"),
    { uploaded: false, cleanupConfirmed: true },
  );
});


test("rejects Storage response error fields inherited from the prototype", async () => {
  const inheritedDeletionError = Object.create({ error: null });
  inheritedDeletionError.data = [{ name: path }];
  const deletionStorage = {
    from() {
      return { async remove() { return inheritedDeletionError; } };
    },
  };
  assert.equal(await removeUnattachedPaymentProof(deletionStorage, path), false);

  const inheritedUploadError = Object.create({ error: null });
  inheritedUploadError.data = { path };
  const uploadStorage = {
    from() {
      return {
        async upload() { return inheritedUploadError; },
        async remove() { return { data: [{ name: path }], error: null }; },
      };
    },
  };
  assert.deepEqual(
    await uploadPaymentProofSafely(uploadStorage, path, bytes, "application/pdf"),
    { uploaded: false, cleanupConfirmed: true },
  );
});


test("rejects inherited object path and deletion name fields", async () => {
  const inheritedDeletionName = Object.create({ name: path });
  const deletionStorage = {
    from() {
      return {
        async remove() { return { data: [inheritedDeletionName], error: null }; },
      };
    },
  };
  assert.equal(await removeUnattachedPaymentProof(deletionStorage, path), false);

  const inheritedUploadPath = Object.create({ path });
  const uploadStorage = {
    from() {
      return {
        async upload() { return { data: inheritedUploadPath, error: null }; },
        async remove() { return { data: [{ name: path }], error: null }; },
      };
    },
  };
  assert.deepEqual(
    await uploadPaymentProofSafely(uploadStorage, path, bytes, "application/pdf"),
    { uploaded: false, cleanupConfirmed: true },
  );
});

test("reports uncertain cleanup when removal throws after an unsuccessful upload", async () => {
  let uploadAttempts = 0;
  let removalAttempts = 0;
  const storage = {
    from() {
      return {
        async upload() {
          uploadAttempts += 1;
          return { data: null, error: { message: "upload failed" } };
        },
        async remove(paths) {
          removalAttempts += 1;
          assert.deepEqual(paths, [path]);
          throw new Error("cleanup transport failed");
        },
      };
    },
  };

  assert.deepEqual(
    await uploadPaymentProofSafely(storage, path, bytes, "application/pdf"),
    { uploaded: false, cleanupConfirmed: false },
  );
  assert.equal(uploadAttempts, 1);
  assert.equal(removalAttempts, 1);
});
