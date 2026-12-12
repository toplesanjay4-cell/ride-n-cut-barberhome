import { NextResponse } from "next/server";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createHmac, randomUUID } from "node:crypto";
import { readJsonObjectRequest, readRequestBytesWithinLimit } from "@/lib/request-json.mjs";
import { isAllowedPaymentProof } from "@/lib/payment-proof.mjs";
import { getCustomerBooleanRpcOutcome } from "@/lib/customer-rpc-result.mjs";
import { callCustomerDetailRpcSafely } from "@/lib/customer-detail-rpc.mjs";
import { buildPaymentProofObjectPath } from "@/lib/payment-proof-path.mjs";
import { isDefinitivePaymentProofAttachRejection, removeUnattachedPaymentProof, uploadPaymentProofSafely } from "@/lib/payment-proof-cleanup.mjs";
import { getTrustedClientIp } from "@/lib/client-ip.mjs";
import { consumeCustomerRateLimit, getCustomerRateLimitPolicy } from "@/lib/customer-rate-limit.mjs";
import { isValidBookingId, isValidCustomerIdentity, normalizeCustomerPhone } from "@/lib/customer-identity.mjs";
import { parseCustomerBookingDetail, parseCustomerBookingHistory, parseCustomerBookingPayment, parseCustomerBookingQuote } from "@/lib/customer-booking-history.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_JSON_BYTES = 12_000;
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const ALLOWED_PROOF_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

const reply = (body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });

function getAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
}

function requestIp(request: Request): string {
  return getTrustedClientIp(request.headers);
}

async function enforceRateLimit(admin: SupabaseClient, request: Request, action: string, phone: string) {
  const secret = process.env.RNC_RATE_LIMIT_HMAC_SECRET;
  const ip = requestIp(request);
  if (!secret || secret.length < 32 || !ip) return { ok: false as const, unavailable: true as const, retryAfter: 0 };
  const policy = getCustomerRateLimitPolicy(action);
  if (!policy) return { ok: false as const, unavailable: true as const, retryAfter: 0 };

  const ipHash = createHmac("sha256", secret).update("ip:" + action + ":" + ip).digest("hex");
  const phoneHash = createHmac("sha256", secret).update("phone:" + action + ":" + phone).digest("hex");
  return consumeCustomerRateLimit(admin, {
    p_ip_key_hash: ipHash,
    p_phone_key_hash: phoneHash,
    p_ip_limit: policy.ipLimit,
    p_phone_limit: policy.phoneLimit,
    p_window_seconds: policy.windowSeconds,
  });
}

export async function POST(request: Request) {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let body: Record<string, unknown> = {};
  let form: FormData | null = null;

  if (contentType === "multipart/form-data") {
    const contentTypeHeader = request.headers.get("content-type") || "";
    const limitedBody = await readRequestBytesWithinLimit(request, MAX_PROOF_BYTES + 32_000, "Data upload");
    if (!limitedBody.ok) return reply({ error: limitedBody.error }, limitedBody.status);
    try {
      const bodyBuffer = new ArrayBuffer(limitedBody.bytes.byteLength);
      new Uint8Array(bodyBuffer).set(limitedBody.bytes);
      form = await new Response(bodyBuffer, { headers: { "content-type": contentTypeHeader } }).formData();
    } catch {
      return reply({ error: "Data upload tidak valid." }, 400);
    }
    body = Object.fromEntries(Array.from(form.entries()).filter((entry) => typeof entry[1] === "string")) as Record<string, unknown>;
  } else {
    const parsedRequest = await readJsonObjectRequest(request, MAX_JSON_BYTES);
    if (!parsedRequest.ok) return reply({ error: parsedRequest.error }, parsedRequest.status);
    body = parsedRequest.data;
  }

  const action = typeof body.action === "string" ? body.action : "";
  const phone = normalizeCustomerPhone(body.phone);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const bookingId = typeof body.booking_id === "string" ? body.booking_id : "";
  if (!["lookup", "approve_quote", "select_payment", "cancel_booking", "upload_proof"].includes(action)) return reply({ error: "Permintaan tidak valid." }, 400);
  if (!isValidCustomerIdentity(phone, code)) return reply({ error: "Nomor WhatsApp atau kode booking tidak valid." }, 400);
  if (["approve_quote", "select_payment", "cancel_booking", "upload_proof"].includes(action) && !isValidBookingId(bookingId)) return reply({ error: "Booking tidak ditemukan." }, 400);

  const admin = getAdminClient();
  if (!admin) return reply({ error: "Layanan pelanggan belum dikonfigurasi. Silakan hubungi admin." }, 503);
  const limit = await enforceRateLimit(admin, request, action, phone);
  if (limit.unavailable) return reply({ error: "Layanan sementara tidak tersedia. Coba lagi beberapa saat." }, 503);
  if (!limit.ok) return reply({ error: "Terlalu banyak percobaan. Coba lagi nanti." }, 429, { "Retry-After": String(Math.max(1, limit.retryAfter)) });

  if (action === "lookup") {
    let historyResult: { data: unknown; error: unknown };
    try {
      historyResult = await admin.rpc("customer_booking_history", { p_phone: phone, p_code: code });
    } catch {
      return reply({ error: "Riwayat belum bisa dimuat. Coba lagi beberapa saat." }, 503);
    }
    const { data, error } = historyResult;
    if (error) return reply({ error: "Riwayat belum bisa dimuat. Coba lagi beberapa saat." }, 503);
    const bookings = parseCustomerBookingHistory(data);
    if (!bookings) return reply({ error: "Riwayat belum bisa dimuat. Coba lagi atau hubungi admin." }, 503);

    const details = await Promise.all(bookings.map(async (booking) => {
      const [quoteResult, paymentResult, cancellationResult] = await Promise.all([
        callCustomerDetailRpcSafely(admin, "customer_booking_quote", { p_phone: phone, p_code: code, p_booking_id: booking.id }),
        callCustomerDetailRpcSafely(admin, "customer_booking_payment", { p_phone: phone, p_code: code, p_booking_id: booking.id }),
        callCustomerDetailRpcSafely(admin, "customer_booking_cancellation_status", { p_phone: phone, p_code: code, p_booking_id: booking.id }),
      ]);
      const quote = parseCustomerBookingQuote(quoteResult.data);
      const payment = parseCustomerBookingPayment(paymentResult.data);
      const cancellation = parseCustomerBookingDetail(cancellationResult.data);
      const cancellationStatus = cancellation.row?.cancellation_status;
      const cancellationStatusValid = cancellationStatus === undefined
        || cancellationStatus === null
        || typeof cancellationStatus === "string";

      return {
        bookingId: booking.id,
        quote: quote.row,
        payment: payment.row,
        cancellationStatus: typeof cancellationStatus === "string" ? cancellationStatus : "none",
        failed: Boolean(
          quoteResult.error || paymentResult.error || cancellationResult.error
          || !quote.valid || !payment.valid || !cancellation.valid || !cancellationStatusValid
        ),
      };
    }));
    return reply({ bookings, details });
  }

  if (action === "approve_quote") {
    const { data, error } = await admin.rpc("customer_approve_booking_quote", { p_phone: phone, p_code: code, p_booking_id: bookingId, p_approval_channel: "website" });
    const outcome = getCustomerBooleanRpcOutcome({ data, error });
    if (outcome === "unavailable") return reply({ error: "Layanan pelanggan sementara tidak tersedia. Coba lagi." }, 503);
    if (outcome === "rejected") return reply({ error: "Persetujuan gagal diproses. Pastikan penawaran masih berlaku." }, 400);
    return reply({ success: true });
  }

  if (action === "select_payment") {
    const method = typeof body.method === "string" ? body.method : "";
    if (!["cash", "bank_transfer", "e_wallet", "qris"].includes(method)) return reply({ error: "Metode pembayaran tidak valid." }, 400);
    const { data, error } = await admin.rpc("customer_select_booking_payment", { p_phone: phone, p_code: code, p_booking_id: bookingId, p_method: method });
    const outcome = getCustomerBooleanRpcOutcome({ data, error });
    if (outcome === "unavailable") return reply({ error: "Layanan pelanggan sementara tidak tersedia. Coba lagi." }, 503);
    if (outcome === "rejected") return reply({ error: "Metode pembayaran belum bisa disimpan." }, 400);
    return reply({ success: true });
  }

  if (action === "cancel_booking") {
    const { data, error } = await admin.rpc("customer_request_booking_cancellation", { p_phone: phone, p_code: code, p_booking_id: bookingId });
    const outcome = getCustomerBooleanRpcOutcome({ data, error });
    if (outcome === "unavailable") return reply({ error: "Layanan pelanggan sementara tidak tersedia. Coba lagi." }, 503);
    if (outcome === "rejected") return reply({ error: "Permintaan pembatalan gagal dikirim. Periksa status booking." }, 400);
    return reply({ success: true });
  }

  const file = form?.get("file");
  if (typeof File === "undefined" || !(file instanceof File) || file.size < 1 || file.size > MAX_PROOF_BYTES || !ALLOWED_PROOF_TYPES.has(file.type)) {
    return reply({ error: "File harus JPG, PNG, WEBP, atau PDF dengan ukuran maksimal 5 MB." }, 400);
  }
  const proofBytes = new Uint8Array(await file.arrayBuffer());
  if (!isAllowedPaymentProof(file.type, proofBytes)) {
    return reply({ error: "Isi file tidak sesuai dengan format bukti pembayaran yang dipilih." }, 400);
  }
  const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "pdf";
  const path = buildPaymentProofObjectPath({
    bookingId,
    code,
    phone,
    timestamp: Date.now(),
    fileId: randomUUID(),
    extension,
  });
  if (!path) return reply({ error: "Upload bukti pembayaran belum bisa diproses. Coba lagi." }, 503);
  const upload = await uploadPaymentProofSafely(admin.storage, path, proofBytes, file.type);
  if (!upload.uploaded) {
    if (!upload.cleanupConfirmed) {
      return reply({ error: "Status upload bukti belum dapat dipastikan. Hubungi admin untuk pemeriksaan." }, 503);
    }
    return reply({ error: "Layanan upload sementara tidak tersedia. Coba lagi beberapa saat." }, 503);
  }
  let attachResult: { data: unknown; error: unknown };
  try {
    attachResult = await admin.rpc("customer_attach_payment_proof", {
      p_phone: phone,
      p_code: code,
      p_booking_id: bookingId,
      p_proof_path: path,
    });
  } catch {
    // The RPC may have committed before its response was lost. Keep the proof
    // object so a successful database attachment is never left pointing at a
    // file deleted by this request's cleanup path.
    return reply({ error: "Status penautan bukti belum dapat dipastikan. Hubungi admin untuk pemeriksaan." }, 503);
  }

  const outcome = getCustomerBooleanRpcOutcome(attachResult);
  if (outcome === "unavailable") {
    // A transport/database error is ambiguous: do not delete an object that
    // may already be referenced by a committed payment row.
    return reply({ error: "Status penautan bukti belum dapat dipastikan. Hubungi admin untuk pemeriksaan." }, 503);
  }
  if (isDefinitivePaymentProofAttachRejection(outcome)) {
    const cleaned = await removeUnattachedPaymentProof(admin.storage, path);
    if (!cleaned) {
      return reply({ error: "Bukti belum dapat dipastikan aman. Hubungi admin untuk pemeriksaan." }, 503);
    }
    return reply({ error: "Bukti belum berhasil ditautkan ke pembayaran. Periksa status booking." }, 400);
  }
  return reply({ success: true });
}
