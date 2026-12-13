import { constants, createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renameWithRetrySync } from "../durable-rename.mjs";
import { parseJson } from "../../packages/contracts/src/json.mjs";
import { PreviewError } from "./domain.mjs";

export const JWKS_TTL_MS = 5 * 60 * 1000;
export const JWKS_REFETCH_MS = 30 * 1000;
export const REMOTE_IDLE_MS = 12 * 60 * 60 * 1000;
export const REMOTE_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_REMOTE_SESSIONS = 8;
const CLOCK_SKEW_SECONDS = 30;
const SESSION_TOUCH_MS = 60 * 1000;
const MAX_FILE_BYTES = 65536;
const MAX_SIGNOUT_BYTES = 1024 * 1024;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[a-f0-9]{64}$/;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i;
const denied = () => new PreviewError("remote_access_denied", "Remote access denied.", 401);
const emailMismatch = () => new PreviewError("remote_access_denied", "Remote access denied.", 403);
const unavailable = () => new PreviewError("remote_storage_unavailable", "Remote sign-in is unavailable.", 503);
const signInRequired = () => new PreviewError("sign_in_required", "Remote sign-in required.", 401);
const SIGN_IN_PATH = "/cdn-cgi/access/logout";
const SIGN_IN_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign-in required</title></head><body><p>Remote sign-in required. <a href="${SIGN_IN_PATH}">Sign in again through Cloudflare Access</a>.</p></body></html>`;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
function exactKeys(value, keys) {
  return record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function emailOf(value) {
  if (typeof value !== "string" || value.length > 254 || !EMAIL.test(value)) return null;
  const [local, domain] = value.toLowerCase().split("@");
  return local.length <= 64 && !local.startsWith(".") && !local.endsWith(".") && !local.includes("..") &&
    HOSTNAME.test(domain) ? `${local}@${domain}` : null;
}

export function validateRemoteAccessConfig(value) {
  const invalid = () => { throw new Error("Remote access config must contain an exact public HTTPS origin, a hostname-only Cloudflare Access team domain, a 64-character hex AUD and non-empty allowedEmails."); };
  if (!exactKeys(value, ["publicOrigin", "accessTeamDomain", "accessAudience", "allowedEmails"])) invalid();
  let url;
  try { url = new URL(value.publicOrigin); } catch { invalid(); }
  if (typeof value.publicOrigin !== "string" || url.protocol !== "https:" || url.origin !== value.publicOrigin ||
      url.username || url.password || !HOSTNAME.test(url.hostname)) invalid();
  if (typeof value.accessTeamDomain !== "string" || !HOSTNAME.test(value.accessTeamDomain) ||
      !value.accessTeamDomain.endsWith(".cloudflareaccess.com")) invalid();
  if (typeof value.accessAudience !== "string" || !/^[a-fA-F0-9]{64}$/.test(value.accessAudience) ||
      !Array.isArray(value.allowedEmails) || value.allowedEmails.length < 1 || value.allowedEmails.length > 32 ||
      value.allowedEmails.some(value => !emailOf(value))) invalid();
  const emails = value.allowedEmails.map(emailOf);
  if (new Set(emails).size !== emails.length) invalid();
  return Object.freeze({ ...value, allowedEmails: Object.freeze(emails) });
}

function ordinary(path, directory = false, optional = false, maxBytes = MAX_FILE_BYTES) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry && optional) return null;
  if (!entry || entry.isSymbolicLink() || (directory ? !entry.isDirectory() : !entry.isFile() || entry.nlink !== 1 || entry.size > maxBytes))
    throw new Error("Expected bounded ordinary local storage.");
  return entry;
}
export function loadRemoteAccessConfig(root) {
  try {
    const directory = join(root, ".local-preview");
    if (!ordinary(directory, true, true)) return null;
    const file = join(directory, "remote-access.json");
    if (!ordinary(file, false, true)) return null;
    return validateRemoteAccessConfig(parseJson(readFileSync(file, "utf8")));
  } catch {
    throw new Error("Remote access config (.local-preview\\remote-access.json) is invalid or unreadable. Use setup\\remote-access.example.json; no remote settings were guessed.");
  }
}

function decodePart(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw denied();
  const bytes = Buffer.from(text, "base64url");
  if (bytes.toString("base64url") !== text) throw denied();
  return bytes;
}
async function boundedJwks(response) {
  if (!response.ok || response.redirected || !response.body ||
      Number(response.headers.get("content-length") || 0) > MAX_FILE_BYTES) throw denied();
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FILE_BYTES) throw denied();
      chunks.push(value);
    }
    return parseJson(Buffer.concat(chunks).toString("utf8"));
  } finally { void reader.cancel().catch(() => {}); }
}
export function createAccessVerifier(settings, { fetcher = globalThis.fetch, now = Date.now, fetchTimeoutMs = 3000 } = {}) {
  const config = validateRemoteAccessConfig(settings);
  let keys = new Map(), expires = 0, lastAttempt = -Infinity, pending = null;
  async function refresh() {
    if (pending) return pending;
    if (now() - lastAttempt < JWKS_REFETCH_MS) throw denied();
    lastAttempt = now();
    const controller = new AbortController();
    let timer;
    pending = Promise.race([
      (async () => {
        const response = await fetcher(`https://${config.accessTeamDomain}/cdn-cgi/access/certs`, {
          signal: controller.signal, redirect: "error", headers: { Accept: "application/json" },
        });
        const jwks = await boundedJwks(response), next = new Map();
        if (!record(jwks) || !Array.isArray(jwks.keys) || !jwks.keys.length || jwks.keys.length > 16) throw denied();
        for (const jwk of jwks.keys) {
          if (!record(jwk) || typeof jwk.kid !== "string" || !jwk.kid.length || jwk.kid.length > 256 ||
              next.has(jwk.kid) || jwk.kty !== "RSA" || jwk.alg !== undefined && jwk.alg !== "RS256" ||
              jwk.use !== undefined && jwk.use !== "sig" || jwk.d !== undefined ||
              jwk.key_ops !== undefined && (!Array.isArray(jwk.key_ops) || !jwk.key_ops.includes("verify"))) throw denied();
          const key = createPublicKey({ key: jwk, format: "jwk" });
          if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 2048) throw denied();
          next.set(jwk.kid, key);
        }
        return next;
      })(),
      new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(denied()); }, fetchTimeoutMs);
      }),
    ]);
    try { keys = await pending; expires = now() + JWKS_TTL_MS; }
    finally { clearTimeout(timer); pending = null; }
  }
  return async token => {
    try {
      if (typeof token !== "string" || token.length > 16384) throw denied();
      const parts = token.split(".");
      if (parts.length !== 3) throw denied();
      const header = parseJson(decodePart(parts[0]).toString("utf8"));
      const claims = parseJson(decodePart(parts[1]).toString("utf8"));
      if (!record(header) || header.alg !== "RS256" || header.crit !== undefined ||
          typeof header.kid !== "string" || !header.kid.length || header.kid.length > 256 || !record(claims)) throw denied();
      if (now() >= expires || !keys.has(header.kid)) await refresh();
      const key = keys.get(header.kid);
      if (!key || now() >= expires || !verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`),
        { key, padding: constants.RSA_PKCS1_PADDING }, decodePart(parts[2]))) throw denied();
      const seconds = now() / 1000, aud = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
      if (!Array.isArray(aud) || !aud.every(value => typeof value === "string") || !aud.includes(config.accessAudience) ||
          claims.iss !== `https://${config.accessTeamDomain}` ||
          !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) || claims.iat < 0 ||
          claims.exp <= claims.iat || claims.exp <= seconds - CLOCK_SKEW_SECONDS ||
          claims.iat > seconds + CLOCK_SKEW_SECONDS ||
          claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf < 0 ||
            claims.nbf > seconds + CLOCK_SKEW_SECONDS || claims.nbf >= claims.exp)) throw denied();
      const email = emailOf(claims.email);
      if (!email || !config.allowedEmails.includes(email)) throw denied();
      return Object.freeze({ email, iat: claims.iat });
    } catch { throw denied(); }
  };
}

function sessionId(request) {
  const values = (request.headers.cookie ?? "").split(";").map(value => value.trim())
    .filter(value => value.startsWith("__Host-ch_session="));
  if (values.length > 1) throw emailMismatch();
  const id = values[0]?.slice("__Host-ch_session=".length);
  return typeof id === "string" && SECRET.test(id) ? id : null;
}
const hashId = id => createHash("sha256").update(id).digest("hex");
export function syncRemoteSessionDirectory(directory, {
  platform = process.platform, open = openSync, sync = fsyncSync, close = closeSync,
} = {}) {
  if (platform === "win32") return;
  const handle = open(directory, "r");
  try { sync(handle); } finally { close(handle); }
}
export function openRemoteAccess({ config: settings, directory, fetcher, now = Date.now, log = console.log, fetchTimeoutMs,
  syncDirectory = syncRemoteSessionDirectory } = {}) {
  const config = validateRemoteAccessConfig(settings);
  const publicHost = new URL(config.publicOrigin).host;
  const verifyJwt = createAccessVerifier(config, { fetcher, now, fetchTimeoutMs });
  const file = join(directory, "remote-sessions.json");
  const signoutFile = join(directory, "remote-signouts.jsonl");
  let sessions = new Map(), signedOutAt = new Map(), failed = false;
  const current = (session, time = now()) => session && config.allowedEmails.includes(session.email) &&
    time >= session.createdAt - CLOCK_SKEW_SECONDS * 1000 &&
    time - session.lastSeen < REMOTE_IDLE_MS && time - session.createdAt < REMOTE_ABSOLUTE_MS &&
    (signedOutAt.get(session.email) ?? -1) < session.createdAt;
  function rememberSignout(entry) {
    if (!exactKeys(entry, ["email", "at"]) || !emailOf(entry.email) || entry.email !== emailOf(entry.email) ||
        !Number.isSafeInteger(entry.at) || entry.at < 0) throw new Error();
    if (config.allowedEmails.includes(entry.email))
      signedOutAt.set(entry.email, Math.max(signedOutAt.get(entry.email) ?? -1, entry.at));
  }
  try {
    ordinary(directory, true);
    let saved = null;
    if (ordinary(file, false, true)) {
      saved = parseJson(readFileSync(file, "utf8"));
      if (!(saved?.version === 1 && exactKeys(saved, ["version", "sessions"]) ||
          saved?.version === 2 && exactKeys(saved, ["version", "sessions", "signedOutAt"]) &&
          Array.isArray(saved.signedOutAt) && saved.signedOutAt.length <= 32) ||
          !Array.isArray(saved.sessions) || saved.sessions.length > MAX_REMOTE_SESSIONS) throw new Error();
      for (const entry of saved.signedOutAt ?? []) rememberSignout(entry);
    }
    if (ordinary(signoutFile, false, true, MAX_SIGNOUT_BYTES)) {
      const journal = readFileSync(signoutFile, "utf8");
      if (journal && !journal.endsWith("\n")) throw new Error();
      for (const line of journal.split("\n").slice(0, -1)) rememberSignout(parseJson(line));
    } else {
      if (saved?.version === 2) throw new Error();
      const handle = openSync(signoutFile, "wx", 0o600);
      try { fsyncSync(handle); } finally { closeSync(handle); }
      syncDirectory(directory);
    }
    if (saved) {
      const seen = new Set();
      for (const entry of saved.sessions) {
        if (!exactKeys(entry, ["idHash", "email", "csrf", "createdAt", "lastSeen"]) ||
            typeof entry.idHash !== "string" || !HASH.test(entry.idHash) ||
            typeof entry.csrf !== "string" || !SECRET.test(entry.csrf) ||
            !emailOf(entry.email) || entry.email !== emailOf(entry.email) ||
            !Number.isSafeInteger(entry.createdAt) || entry.createdAt < 0 ||
            !Number.isSafeInteger(entry.lastSeen) || entry.lastSeen < entry.createdAt || seen.has(entry.idHash)) throw new Error();
        seen.add(entry.idHash);
        if (current(entry)) sessions.set(entry.idHash, entry);
      }
      if (sessions.size !== saved.sessions.length) persist(new Map(sessions));
    }
  } catch { throw new Error("Remote session storage is invalid or unreadable; remote sign-in was not enabled."); }
  function persist(next, markers = signedOutAt) {
    let handle, temporary;
    try {
      if (failed) throw unavailable();
      ordinary(directory, true); ordinary(file, false, true);
      temporary = join(directory, `remote-sessions-${randomBytes(16).toString("hex")}.tmp`);
      handle = openSync(temporary, "wx", 0o600);
      writeFileSync(handle, JSON.stringify({ version: 2, sessions: [...next.values()],
        signedOutAt: [...markers].map(([email, at]) => ({ email, at })) }));
      fsyncSync(handle); closeSync(handle); handle = undefined;
      renameWithRetrySync(temporary, file); temporary = null;
      syncDirectory(directory);
      sessions = next; signedOutAt = markers;
    } catch {
      failed = true;
      throw unavailable();
    } finally {
      if (handle !== undefined) closeSync(handle);
      if (temporary) { try { unlinkSync(temporary); } catch {} }
    }
  }
  function recordSignout(email, at) {
    let handle;
    try {
      const entry = ordinary(signoutFile, false, false, MAX_SIGNOUT_BYTES);
      const line = `${JSON.stringify({ email, at })}\n`;
      if (entry.size + Buffer.byteLength(line) > MAX_SIGNOUT_BYTES) throw unavailable();
      // The stable, fsynced journal also fences a restored pre-rename snapshot on Windows.
      handle = openSync(signoutFile, "a");
      writeFileSync(handle, line); fsyncSync(handle);
      closeSync(handle); handle = undefined;
    } catch { failed = true; throw unavailable(); }
    finally { if (handle !== undefined) { try { closeSync(handle); } catch {} } }
  }
  function requireActiveLogin(identity) {
    if (failed) throw unavailable();
    const email = identity?.email;
    if (!config.allowedEmails.includes(email)) throw emailMismatch();
    if (!Number.isSafeInteger(identity.iat) || !Number.isSafeInteger(identity.iat * 1000)) throw denied();
    if (identity.iat * 1000 <= (signedOutAt.get(email) ?? -1))
      throw new PreviewError("remote_sign_in_required", "Remote sign-in required. Open /cdn-cgi/access/logout to sign in again.", 401);
    return email;
  }
  function lookup(request, identity) {
    const email = requireActiveLogin(identity);
    const id = sessionId(request), candidate = id && sessions.get(hashId(id));
    const session = current(candidate) ? candidate : null;
    if (session && session.email !== email) throw emailMismatch();
    return { id, session };
  }
  return {
    publicOrigin: config.publicOrigin,
    publicHost,
    signInPage: SIGN_IN_PAGE,
    challenge(request, error) {
      if (request.headers.host !== publicHost || !(error instanceof PreviewError) || ![401, 403].includes(error.status)) return null;
      const acceptsHtml = (request.headers.accept ?? "").split(",").some(entry => {
        const [type, ...parameters] = entry.toLowerCase().split(";");
        return type.trim() === "text/html" && !parameters.some(value => /^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(value));
      });
      let pathname;
      try { pathname = new URL(request.url, config.publicOrigin).pathname; } catch {}
      const rootNavigation = ["GET", "HEAD"].includes(request.method) && pathname === "/";
      return { status: error.status, page: acceptsHtml || rootNavigation, signIn: SIGN_IN_PATH };
    },
    async authenticate(request) {
      if (failed) throw unavailable();
      if (request.headersDistinct?.["cf-access-jwt-assertion"]?.length > 1) throw denied();
      const identity = await verifyJwt(request.headers["cf-access-jwt-assertion"]);
      requireActiveLogin(identity);
      return identity;
    },
    session(request, identity, { create = false } = {}) {
      // Bootstrap uses GET for the existing UI; cross-site embeds must not mint browser sessions.
      if (create && (request.headers["sec-fetch-site"] !== "same-origin" ||
          request.headers.origin !== undefined && request.headers.origin !== config.publicOrigin))
        throw new PreviewError("invalid_origin", "Cross-origin sign-in is not accepted.", 403);
      let { id, session } = lookup(request, identity);
      const email = identity.email;
      const time = now();
      if (!session) {
        if (!create) throw signInRequired();
        const next = new Map([...sessions].filter(([, value]) => current(value, time)));
        if (next.size >= MAX_REMOTE_SESSIONS) throw new PreviewError("session_limit", "Remote session limit reached. Sign out in another browser.", 429);
        id = randomBytes(32).toString("base64url");
        const createdAt = Math.max(time, (signedOutAt.get(email) ?? -1) + 1);
        session = { idHash: hashId(id), email, csrf: randomBytes(32).toString("base64url"), createdAt, lastSeen: createdAt };
        next.set(session.idHash, session); persist(next);
        log(`Public sign-in: ${email} at ${new Date(time).toISOString()}.`);
      } else if (time - session.lastSeen >= SESSION_TOUCH_MS) {
        session = { ...session, lastSeen: time };
        const next = new Map(sessions); next.set(session.idHash, session); persist(next);
      }
      const maxAge = Math.max(0, Math.floor((session.createdAt + REMOTE_ABSOLUTE_MS - time) / 1000));
      return { csrf: session.csrf, cookie: `__Host-ch_session=${id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}` };
    },
    end(request, identity) {
      const { session } = lookup(request, identity);
      if (!session) throw signInRequired();
      const email = identity.email;
      const at = Math.max(now() + CLOCK_SKEW_SECONDS * 1000, identity.iat * 1000, signedOutAt.get(email) ?? -1);
      recordSignout(email, at);
      const markers = new Map(signedOutAt); markers.set(email, at);
      const next = new Map([...sessions].filter(([, value]) => value.email !== email));
      persist(next, markers);
      return "__Host-ch_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0";
    },
  };
}
