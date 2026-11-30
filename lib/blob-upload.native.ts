import type { BlobUploadRequest, BlobUploadResult } from "./blob-upload";

/**
 * Native Blob upload transport — a plain-fetch mirror of the wire
 * protocol that `@vercel/blob/client`'s `upload()` speaks (v2.9.0),
 * because that package cannot be bundled for native (it pulls in
 * `@vercel/oidc` → `jose` → `node:buffer`). Nothing in this file may
 * import `@vercel/blob` or `@vercel/oidc`.
 *
 * Protocol (extracted from the installed @vercel/blob client source):
 *
 * 1. Client token — POST to our token route (handleUpload):
 *      headers: content-type: application/json, plus caller headers
 *               (the Better Auth session Cookie on native)
 *      body:    {"type":"blob.generate-client-token",
 *                "payload":{"pathname":<pathname>,
 *                           "clientPayload":null,"multipart":false}}
 *      reply:   {"type":"blob.generate-client-token",
 *                "clientToken":"vercel_blob_client_<storeId>_…"}
 *
 * 2. Upload — PUT https://vercel.com/api/blob/?pathname=<encoded>
 *      headers: authorization: Bearer <clientToken>
 *               x-vercel-blob-store-id: <storeId> (token segment 3)
 *               x-api-version: 13
 *               x-api-blob-request-id: <storeId>:<now>:<random hex>
 *               x-api-blob-request-attempt: <attempt number>
 *               x-vercel-blob-access: public
 *               x-content-type: <the file's content type>
 *      body:    the raw file bytes
 *      reply:   JSON whose `url` field is the public blob URL.
 *      errors:  {"error":{"code":…,"message":…}} — the codes
 *               unknown_error / service_unavailable /
 *               internal_server_error (and network failures) are
 *               retried, mirroring the official client's requestApi.
 */

const BLOB_API_URL = "https://vercel.com/api/blob";
const BLOB_API_VERSION = "13"; // BLOB_API_VERSION in @vercel/blob 2.9.0
const MAX_ATTEMPTS = 5;

const RETRYABLE_CODES = new Set([
  "unknown_error",
  "service_unavailable",
  "internal_server_error",
]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retrieveClientToken(req: BlobUploadRequest): Promise<string> {
  let res: Response;
  try {
    res = await fetch(req.handleUploadUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(req.headers ?? {}),
      },
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: {
          pathname: req.pathname,
          clientPayload: null,
          multipart: false,
        },
      }),
    });
  } catch {
    throw new Error("Failed to retrieve the client token.");
  }
  const data = (await res.json().catch(() => null)) as {
    clientToken?: string;
    error?: string;
  } | null;
  if (!res.ok || !data?.clientToken) {
    // Our token route explains itself with an `error` string (e.g. the
    // sign-in and rate-limit messages from onBeforeGenerateToken).
    throw new Error(
      typeof data?.error === "string"
        ? data.error
        : "Failed to retrieve the client token.",
    );
  }
  return data.clientToken;
}

export async function uploadToBlob(
  req: BlobUploadRequest,
): Promise<BlobUploadResult> {
  const clientToken = await retrieveClientToken(req);
  // Client tokens are `vercel_blob_client_<storeId>_<signed payload>`.
  const storeId = clientToken.split("_")[3] ?? "";
  const requestId = `${storeId}:${Date.now()}:${Math.random()
    .toString(16)
    .slice(2)}`;
  const url = `${BLOB_API_URL}/?pathname=${encodeURIComponent(req.pathname)}`;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "PUT",
        headers: {
          "x-api-blob-request-id": requestId,
          "x-vercel-blob-store-id": storeId,
          "x-api-blob-request-attempt": String(attempt),
          "x-api-version": BLOB_API_VERSION,
          authorization: `Bearer ${clientToken}`,
          "x-vercel-blob-access": "public",
          "x-content-type": req.contentType,
        },
        body: req.body,
      });
    } catch (err) {
      // Network failure — retryable, like the official client.
      if (attempt < MAX_ATTEMPTS - 1) {
        await delay(500 * (attempt + 1));
        continue;
      }
      throw err;
    }

    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        url?: string;
      } | null;
      if (!data?.url) throw new Error("Upload failed.");
      return { url: data.url };
    }

    const data = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    const code = data?.error?.code ?? "unknown_error";
    if (RETRYABLE_CODES.has(code) && attempt < MAX_ATTEMPTS - 1) {
      await delay(500 * (attempt + 1));
      continue;
    }
    throw new Error(data?.error?.message ?? "Upload failed.");
  }

  // Unreachable — the loop always returns or throws — but keeps TS happy.
  throw new Error("Upload failed.");
}
