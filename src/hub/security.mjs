import { randomBytes, timingSafeEqual } from "node:crypto";

export const MAX_JSON_BODY_BYTES = 256 * 1024;

export function createSecurityBoundary({ allowedOrigin = null } = {}) {
  const csrfToken = randomBytes(24).toString("base64url");

  function verifyCsrf(req) {
    const provided = req.headers["x-ch-csrf"];
    if (typeof provided !== "string" || provided.length !== csrfToken.length) {
      return false;
    }
    return timingSafeEqual(Buffer.from(provided), Buffer.from(csrfToken));
  }

  function verifyOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true; // Same-origin navigations or curl/Stream Deck GETs without Origin
    if (allowedOrigin && origin === allowedOrigin) return true;
    try {
      const parsed = new URL(origin);
      return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1";
    } catch {
      return false;
    }
  }

  function setSecurityHeaders(res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'",
    );
  }

  async function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error("Request body exceeds size limit.");
        err.statusCode = 413;
        throw err;
      }
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        const err = new Error("Request body must be a JSON object.");
        err.statusCode = 400;
        throw err;
      }
      return parsed;
    } catch (err) {
      if (err.statusCode) throw err;
      const parseErr = new Error("Invalid JSON body.");
      parseErr.statusCode = 400;
      throw parseErr;
    }
  }

  return {
    csrfToken,
    verifyCsrf,
    verifyOrigin,
    setSecurityHeaders,
    readJsonBody,
  };
}
