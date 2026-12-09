import { error, isObject } from "./api.js";

export const PERSONAL_NEW_ROOT_ID = "/";
const ROUTE_POLICY_URL = "https://user-njs.yun.139.com/user/route/qryRoutePolicy";
const TOKEN_REFRESH_URL = "https://aas.caiyun.feixin.10086.cn:443/tellin/authTokenRefresh.do";
const MAX_AUTHORIZATION_LENGTH = 8192;
const MAX_RESPONSE_BYTES = 512 * 1024;
const PAGE_SIZE_MAX = 100;
const CURSOR_WALK_MAX = 500;
const REFRESH_WINDOW_MS = 15 * 24 * 60 * 60 * 1000;
const CREDENTIAL_AAD = new TextEncoder().encode("frame-audio:139:credential:v1");
const RANDOM_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export class Provider139Error extends Error {
  constructor(message, status = 502, code = "139_UPSTREAM_ERROR") {
    super(message);
    this.name = "Provider139Error";
    this.status = status;
    this.code = code;
  }
}

function b64ToBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    throw new Provider139Error("139 授權格式不正確。", 400, "INVALID_AUTHORIZATION");
  }
  const standard = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = standard.padEnd(Math.ceil(standard.length / 4) * 4, "=");
  try {
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    throw new Provider139Error("139 授權格式不正確。", 400, "INVALID_AUTHORIZATION");
  }
}

function bytesToB64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function bytesToB64Url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Utf8(value) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b64ToBytes(value));
  } catch (cause) {
    if (cause instanceof Provider139Error) throw cause;
    throw new Provider139Error("139 授權內容無法解碼。", 400, "INVALID_AUTHORIZATION");
  }
}

export function parse139Authorization(authorization, now = Date.now()) {
  const raw = String(authorization || "");
  if (!raw || raw.length > MAX_AUTHORIZATION_LENGTH || raw.trim() !== raw || /\s|[\u0000-\u001f\u007f]/.test(raw)) {
    throw new Provider139Error("139 授權格式不正確。", 400, "INVALID_AUTHORIZATION");
  }
  const decoded = decodeBase64Utf8(raw);
  const fields = decoded.split(":");
  if (fields.length < 3 || !fields[1] || !fields[2]) {
    throw new Provider139Error("139 授權格式不正確。", 400, "INVALID_AUTHORIZATION");
  }
  const tokenParts = fields.slice(2).join(":").split("|");
  const expiresAt = Number(tokenParts[3]);
  if (tokenParts.length < 4 || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
    throw new Provider139Error("139 授權缺少有效期限。", 400, "INVALID_AUTHORIZATION");
  }
  if (expiresAt <= now) {
    throw new Provider139Error("139 授權已過期，請重新登入 139 官網並擷取授權。", 409, "REAUTH_REQUIRED");
  }
  return { accountName: fields[1], prefix: fields[0], token: fields.slice(2).join(":"), expiresAt };
}

function leftRotate(value, shift) {
  return (value << shift) | (value >>> (32 - shift));
}

export function md5Hex(input) {
  const source = new TextEncoder().encode(input);
  const paddedLength = Math.ceil((source.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(source);
  padded[source.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLength = source.length * 8;
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);
  const shifts = [
    7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
    5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
    4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
    6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21
  ];
  const constants = Array.from({ length: 64 }, (_, i) =>
    Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
  );
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let offset = 0; offset < paddedLength; offset += 64) {
    const words = new Uint32Array(16);
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4, true);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const priorD = d;
      d = c; c = b;
      const sum = (a + f + constants[i] + words[g]) | 0;
      b = (b + leftRotate(sum, shifts[i])) | 0;
      a = priorD;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  const output = new Uint8Array(16);
  const out = new DataView(output.buffer);
  out.setUint32(0, a0, true); out.setUint32(4, b0, true);
  out.setUint32(8, c0, true); out.setUint32(12, d0, true);
  return Array.from(output, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function calculate139Signature(body, timestamp, random) {
  const encoded = encodeURIComponent(body).split("").sort().join("");
  const bodyDigest = md5Hex(bytesToB64(new TextEncoder().encode(encoded)));
  const timeDigest = md5Hex(timestamp + ":" + random);
  return md5Hex(bodyDigest + timeDigest).toUpperCase();
}

function chinaTimestamp(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = n => String(n).padStart(2, "0");
  return shifted.getUTCFullYear() + "-" + pad(shifted.getUTCMonth() + 1) + "-" +
    pad(shifted.getUTCDate()) + " " + pad(shifted.getUTCHours()) + ":" +
    pad(shifted.getUTCMinutes()) + ":" + pad(shifted.getUTCSeconds());
}

function randomString(length = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, byte => RANDOM_ALPHABET[byte % RANDOM_ALPHABET.length]).join("");
}

function safePersonalHost(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new Provider139Error("139 個人雲端主機回應不正確。"); }
  const host = url.hostname.toLowerCase();
  const allowed = host === "yun.139.com" || host.endsWith(".yun.139.com") ||
    host === "10086.cn" || host.endsWith(".10086.cn") ||
    host === "139.com" || host.endsWith(".139.com");
  if (!allowed || url.protocol !== "https:" || url.username || url.password ||
      (url.port && url.port !== "443") || url.pathname !== "/" || url.search || url.hash) {
    throw new Provider139Error("139 個人雲端主機未通過 HTTPS 網域檢查。", 502, "INVALID_UPSTREAM_HOST");
  }
  return url.origin;
}

function safeDirectUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new Provider139Error("139 回傳的音訊下載網址不正確。"); }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname ||
      (url.port && url.port !== "443")) {
    throw new Provider139Error("139 回傳的音訊下載網址不受支援。", 502, "INVALID_MEDIA_URL");
  }
  return url.href;
}

async function readResponseText(response) {
  const length = Number(response.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) {
    try { await response.body?.cancel(); } catch {}
    throw new Provider139Error("139 API 回應超過大小限制。");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (!part.value?.byteLength) continue;
      total += part.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        try { await reader.cancel(); } catch {}
        throw new Provider139Error("139 API 回應超過大小限制。");
      }
      chunks.push(part.value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Provider139Error("139 API 回應文字編碼不正確。");
  }
}

async function signed139Post(url, authorization, bodyString, timeoutMs = 20000, requestMode = "personal") {
  const timestamp = chinaTimestamp();
  const random = randomString();
  const signature = calculate139Signature(bodyString, timestamp, random);
  const common = {
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/json;charset=UTF-8",
    "Authorization": "Basic " + authorization,
    "Mcloud-Channel": "1000101",
    "Mcloud-Client": "10701",
    "Mcloud-Sign": timestamp + "," + random + "," + signature,
    "Mcloud-Version": "7.14.0",
    "x-DeviceInfo": "||9|7.14.0|chrome|120.0.0.0|||windows 10||zh-CN|||",
    "x-huawei-channelSrc": "10000034",
    "x-inner-ntwk": "2",
    "x-m4c-caller": "PC",
    "x-m4c-src": "10002",
    "x-SvcType": "1"
  };
  const headers = requestMode === "route"
    ? {
        ...common,
        "CMS-DEVICE": "default",
        "Origin": "https://yun.139.com",
        "Referer": "https://yun.139.com/w/",
        "Inner-Hcy-Router-Https": "1"
      }
    : {
        ...common,
        "Caller": "web",
        "Cms-Device": "default",
        "Mcloud-Route": "001",
        "X-Yun-Api-Version": "v1",
        "X-Yun-App-Channel": "10000034",
        "X-Yun-Channel-Source": "10000034",
        "X-Yun-Client-Info": "||9|7.14.0|chrome|120.0.0.0|||windows 10||zh-CN|||dW5kZWZpbmVk||",
        "X-Yun-Module-Type": "100",
        "X-Yun-Svc-Type": "1"
      };
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: bodyString,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    throw new Provider139Error("無法連接中國移動雲盤 API，請稍後重試。", 502, "UPSTREAM_UNAVAILABLE");
  }
  if (response.status === 401 || response.status === 403) {
    throw new Provider139Error("139 拒絕目前授權，請重新登入官網並重新連結。", 409, "REAUTH_REQUIRED");
  }
  if (!response.ok) throw new Provider139Error("139 API 回應 HTTP " + response.status + "。", 502, "UPSTREAM_ERROR");
  let payload;
  try { payload = JSON.parse(await readResponseText(response)); }
  catch (cause) {
    if (cause instanceof Provider139Error) throw cause;
    throw new Provider139Error("139 API 回應不是有效 JSON。");
  }
  if (!isObject(payload) || payload.success !== true) {
    const code = String(payload?.code || "");
    if (code === "401" || code === "403") throw new Provider139Error("139 拒絕目前授權，請重新登入官網並重新連結。", 409, "REAUTH_REQUIRED");
    throw new Provider139Error("139 API 未接受本次唯讀請求。", 502, "UPSTREAM_REJECTED");
  }
  return payload;
}

async function routePolicy(authorization, accountName) {
  const body = JSON.stringify({
    modAddrType: 1,
    userInfo: { accountName, accountType: 1, userType: 1 }
  });
  const payload = await signed139Post(ROUTE_POLICY_URL, authorization, body, 10000, "route");
  const route = payload?.data?.routePolicyList?.find(item => item?.modName === "personal");
  if (!route?.httpsUrl) throw new Provider139Error("139 帳戶未回傳個人雲端路由。", 409, "PERSONAL_ROUTE_MISSING");
  return safePersonalHost(route.httpsUrl);
}

function xmlEscape(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function parseXmlTag(xml, tag) {
  const match = String(xml || "").match(new RegExp("<" + tag + ">\\s*([\\s\\S]*?)\\s*</" + tag + ">", "i"));
  if (!match) return "";
  return String(match[1]).replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
}

async function refreshAuthorization(authorization, parsed) {
  const xml = "<root><token>" + xmlEscape(parsed.token) +
    "</token><account>" + xmlEscape(parsed.accountName) +
    "</account><clienttype>656</clienttype></root>";
  let response;
  try {
    response = await fetch(TOKEN_REFRESH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/xml", "Accept": "application/xml,text/xml,*/*" },
      body: xml,
      redirect: "error",
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    throw new Provider139Error("139 授權刷新服務暫時無法連接。", 502, "REFRESH_UNAVAILABLE");
  }
  if (!response.ok) throw new Provider139Error("139 授權刷新失敗（HTTP " + response.status + "）。", 502, "REFRESH_FAILED");
  const body = await readResponseText(response);
  if (parseXmlTag(body, "return") !== "0") {
    throw new Provider139Error("139 授權刷新未成功。", 502, "REFRESH_FAILED");
  }
  const token = parseXmlTag(body, "token");
  if (!token || /[\r\n]/.test(token)) throw new Provider139Error("139 授權刷新回應缺少新 Token。", 502, "REFRESH_FAILED");
  const next = bytesToB64(new TextEncoder().encode(parsed.prefix + ":" + parsed.accountName + ":" + token));
  const nextParsed = parse139Authorization(next);
  return { authorization: next, parsed: nextParsed };
}

function decodeKey(value) {
  const bytes = b64ToBytes(String(value || ""));
  if (bytes.byteLength !== 32) throw new Provider139Error("FRAME_139_CREDENTIAL_KEY 必須是 32 bytes 的 Base64URL Secret。", 503, "VAULT_NOT_CONFIGURED");
  return bytes;
}

async function encryptAuthorization(env, authorization) {
  if (!env.FRAME_139_CREDENTIAL_KEY) throw new Provider139Error("尚未設定 FRAME_139_CREDENTIAL_KEY Secret。", 503, "VAULT_NOT_CONFIGURED");
  const keyBytes = decodeKey(env.FRAME_139_CREDENTIAL_KEY);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: CREDENTIAL_AAD, tagLength: 128 }, key, new TextEncoder().encode(authorization));
  return JSON.stringify({ v: 1, alg: "A256GCM", iv: bytesToB64Url(iv), ciphertext: bytesToB64Url(new Uint8Array(encrypted)) });
}

async function decryptAuthorization(env, envelopeJson) {
  if (!env.FRAME_139_CREDENTIAL_KEY) throw new Provider139Error("尚未設定 FRAME_139_CREDENTIAL_KEY Secret。", 503, "VAULT_NOT_CONFIGURED");
  let envelope;
  try { envelope = JSON.parse(String(envelopeJson || "")); } catch { throw new Provider139Error("139 憑證封裝格式錯誤。", 503, "VAULT_CORRUPT"); }
  if (!isObject(envelope) || envelope.v !== 1 || envelope.alg !== "A256GCM") throw new Provider139Error("139 憑證封裝版本不支援。", 503, "VAULT_CORRUPT");
  const keyBytes = decodeKey(env.FRAME_139_CREDENTIAL_KEY);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  try {
    const clear = await crypto.subtle.decrypt({
      name: "AES-GCM",
      iv: b64ToBytes(envelope.iv),
      additionalData: CREDENTIAL_AAD,
      tagLength: 128
    }, key, b64ToBytes(envelope.ciphertext));
    return new TextDecoder("utf-8", { fatal: true }).decode(clear);
  } catch {
    throw new Provider139Error("139 憑證無法解密，請檢查 Preview Secret 是否與匯入時相同。", 503, "VAULT_DECRYPT_FAILED");
  }
}

function maskedLabel(accountName) {
  return /^1[3-9]\d{9}$/.test(String(accountName || "")) ? "139 ****" + accountName.slice(-4) : "中國移動雲盤 139";
}

async function getCredentialRow(env) {
  if (!env.DB) throw new Provider139Error("Cloudflare D1 尚未綁定。", 503, "D1_NOT_CONFIGURED");
  return env.DB.prepare("SELECT * FROM source_139_credential WHERE id = 1").first();
}

async function saveCredential(env, authorization, personalHost, status = "connected") {
  const parsed = parse139Authorization(authorization);
  const encrypted = await encryptAuthorization(env, authorization);
  await env.DB.prepare(
    "INSERT INTO source_139_credential (id, credential_envelope, display_label, personal_cloud_host, expires_at, status, updated_at) VALUES (1, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET credential_envelope=excluded.credential_envelope, display_label=excluded.display_label, personal_cloud_host=excluded.personal_cloud_host, expires_at=excluded.expires_at, status=excluded.status, updated_at=CURRENT_TIMESTAMP"
  ).bind(encrypted, maskedLabel(parsed.accountName), personalHost, parsed.expiresAt, status).run();
}

async function saveLinkedCredentialAndResetFileRefs(env, authorization, personalHost) {
  const parsed = parse139Authorization(authorization);
  const encrypted = await encryptAuthorization(env, authorization);
  // The account credential and the account-bound fileId/cursor cache change as
  // one D1 batch. A failed cache clear must never leave old-account IDs active.
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO source_139_credential (id, credential_envelope, display_label, personal_cloud_host, expires_at, status, updated_at) VALUES (1, ?, ?, ?, ?, 'connected', CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET credential_envelope=excluded.credential_envelope, display_label=excluded.display_label, personal_cloud_host=excluded.personal_cloud_host, expires_at=excluded.expires_at, status=excluded.status, updated_at=CURRENT_TIMESTAMP"
    ).bind(encrypted, maskedLabel(parsed.accountName), personalHost, parsed.expiresAt),
    env.DB.prepare("DELETE FROM source_139_file_refs"),
    env.DB.prepare("DELETE FROM source_139_page_cursors")
  ]);
}

async function updateCredentialStatus(env, status) {
  if (!env.DB) return;
  await env.DB.prepare("UPDATE source_139_credential SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1")
    .bind(status).run();
}

async function refreshStoredCredentialIfNeeded(env, row, authorization, parsed) {
  const remaining = parsed.expiresAt - Date.now();
  if (remaining <= 0) {
    await updateCredentialStatus(env, "reauth_required");
    throw new Provider139Error("139 授權已過期，請重新登入 139 官網並重新連結。", 409, "REAUTH_REQUIRED");
  }
  if (remaining > REFRESH_WINDOW_MS) return { authorization, parsed };
  try {
    const refreshed = await refreshAuthorization(authorization, parsed);
    await saveCredential(env, refreshed.authorization, row.personal_cloud_host, "connected");
    return refreshed;
  } catch (cause) {
    // The old credential remains usable until its embedded expiry. Never fall back
    // to a password or MailCookies login.
    if (parsed.expiresAt > Date.now() + 60000) return { authorization, parsed };
    await updateCredentialStatus(env, "reauth_required");
    throw new Provider139Error("139 授權已無法刷新，請重新登入官網並重新連結。", 409, "REAUTH_REQUIRED");
  }
}

export async function get139ConnectionStatus(env) {
  try {
    const row = await getCredentialRow(env);
    if (!row) return { configured: false, status: "not_connected", displayLabel: "", expiresAt: null };
    const status = row.status === "connected" && Number(row.expires_at) <= Date.now()
      ? "reauth_required" : String(row.status || "connected");
    return {
      configured: true,
      status,
      displayLabel: String(row.display_label || "中國移動雲盤 139"),
      expiresAt: Number(row.expires_at) || null
    };
  } catch (cause) {
    return { configured: false, status: "unavailable", displayLabel: "", expiresAt: null, error: cause.message };
  }
}

export async function import139Authorization(env, authorization) {
  if (!env.DB) throw new Provider139Error("Cloudflare D1 尚未綁定。", 503, "D1_NOT_CONFIGURED");
  if (!env.FRAME_139_CREDENTIAL_KEY) throw new Provider139Error("尚未設定 FRAME_139_CREDENTIAL_KEY Secret。", 503, "VAULT_NOT_CONFIGURED");
  let parsed = parse139Authorization(authorization);
  let current = String(authorization);
  const remaining = parsed.expiresAt - Date.now();
  if (remaining <= 0) throw new Provider139Error("139 授權已過期，請重新登入並重新擷取。", 409, "REAUTH_REQUIRED");
  if (remaining <= REFRESH_WINDOW_MS) {
    try {
      const refreshed = await refreshAuthorization(current, parsed);
      current = refreshed.authorization;
      parsed = refreshed.parsed;
    } catch {
      // Keep a still-valid credential; normal signed API requests determine whether it works.
    }
  }
  const personalHost = await routePolicy(current, parsed.accountName);
  // A new link may belong to a different 139 account. Save it and clear stale
  // IDs/cursors atomically; existing FRAME catalogue rows and metadata remain.
  await saveLinkedCredentialAndResetFileRefs(env, current, personalHost);
  return {
    status: "connected",
    account: { displayLabel: maskedLabel(parsed.accountName), expiresAt: parsed.expiresAt }
  };
}

export async function disconnect139(env) {
  if (!env.DB) throw new Provider139Error("Cloudflare D1 尚未綁定。", 503, "D1_NOT_CONFIGURED");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM source_139_credential"),
    env.DB.prepare("DELETE FROM source_139_file_refs"),
    env.DB.prepare("DELETE FROM source_139_page_cursors")
  ]);
  return { status: "disconnected" };
}

async function activeCredential(env) {
  const row = await getCredentialRow(env);
  if (!row || !row.credential_envelope) throw new Provider139Error("尚未連結中國移動雲盤 139。", 409, "NOT_CONNECTED");
  if (row.status !== "connected") throw new Provider139Error("139 授權需要重新連結，請登入官網後重新擷取。", 409, "REAUTH_REQUIRED");
  let authorization = await decryptAuthorization(env, row.credential_envelope);
  let parsed = parse139Authorization(authorization);
  const refreshed = await refreshStoredCredentialIfNeeded(env, row, authorization, parsed);
  authorization = refreshed.authorization;
  parsed = refreshed.parsed;
  return { authorization, parsed, personalHost: safePersonalHost(row.personal_cloud_host), row };
}

async function requestPersonalNew(env, credential, pathname, body, timeoutMs = 25000) {
  const url = credential.personalHost + pathname;
  const bodyString = JSON.stringify(body);
  try {
    return await signed139Post(url, credential.authorization, bodyString, timeoutMs);
  } catch (cause) {
    if (cause?.code === "REAUTH_REQUIRED") await updateCredentialStatus(env, "reauth_required");
    throw cause;
  }
}

function cleanPath(value) {
  const path = String(value || "/").trim();
  if (!path.startsWith("/") || path.includes("\0") || path.split("/").some(part => part === "." || part === "..")) {
    throw new Provider139Error("139 目錄路徑格式不正確。", 400, "INVALID_PATH");
  }
  return path === "/" ? "/" : "/" + path.split("/").filter(Boolean).join("/");
}

function childPath(parent, name) {
  const base = parent === "/" ? "" : parent.replace(/\/+$/, "");
  return base + "/" + String(name || "").replace(/^\/+/, "");
}

async function saveFileRefs(env, parentPath, parentFileId, items) {
  const statements = [];
  for (const item of items) {
    const name = String(item.name || "");
    const fileId = String(item.fileId || "");
    if (!name || !fileId || name.includes("/") || name.includes("\0")) continue;
    const path = childPath(parentPath, name);
    statements.push(env.DB.prepare(
      "INSERT INTO source_139_file_refs (path, parent_path, parent_file_id, file_id, file_type, name, size_bytes, modified_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(path) DO UPDATE SET parent_path=excluded.parent_path, parent_file_id=excluded.parent_file_id, file_id=excluded.file_id, file_type=excluded.file_type, name=excluded.name, size_bytes=excluded.size_bytes, modified_at=excluded.modified_at, updated_at=CURRENT_TIMESTAMP"
    ).bind(path, parentPath, parentFileId, fileId, item.type === "folder" ? "folder" : "file", name,
      Math.max(0, Number(item.size) || 0), item.updatedAt || null));
  }
  for (let i = 0; i < statements.length; i += 50) await env.DB.batch(statements.slice(i, i + 50));
}

async function fetch139ListPage(env, credential, path, folderId, cursor, pageSize) {
  const body = {
    imageThumbnailStyleList: ["Small", "Large"],
    orderBy: "updated_at",
    orderDirection: "DESC",
    pageInfo: { pageCursor: cursor || "", pageSize },
    parentFileId: folderId
  };
  const payload = await requestPersonalNew(env, credential, "/file/list", body, 45000);
  const data = payload?.data;
  if (!isObject(data) || !Array.isArray(data.items)) throw new Provider139Error("139 目錄回應格式不正確。");
  const items = data.items.map(item => ({
    fileId: String(item.fileId || ""),
    name: String(item.name || ""),
    type: String(item.type || ""),
    size: Math.max(0, Number(item.size) || 0),
    updatedAt: item.updatedAt || null,
    createdAt: item.createdAt || null
  })).filter(item => item.fileId && item.name);
  await saveFileRefs(env, path, folderId, items);
  return { items, nextCursor: String(data.nextPageCursor || "") };
}

async function readCachedFileRef(env, path) {
  return env.DB.prepare("SELECT * FROM source_139_file_refs WHERE path = ?").bind(path).first();
}

async function resolve139Path(env, credential, rawPath) {
  const path = cleanPath(rawPath);
  if (path === "/") return { path, fileId: PERSONAL_NEW_ROOT_ID, fileType: "folder", name: "", size: 0 };
  const direct = await readCachedFileRef(env, path);
  if (direct) return { path, fileId: String(direct.file_id), fileType: String(direct.file_type), name: String(direct.name), size: Number(direct.size_bytes) || 0, modified: direct.modified_at || null };

  const segments = path.split("/").filter(Boolean);
  let parentPath = "/";
  let parentId = PERSONAL_NEW_ROOT_ID;
  let resolved = null;
  for (let i = 0; i < segments.length; i++) {
    const targetName = segments[i];
    const targetPath = childPath(parentPath, targetName);
    const cached = await readCachedFileRef(env, targetPath);
    if (cached && String(cached.parent_file_id) === parentId) {
      resolved = { path: targetPath, fileId: String(cached.file_id), fileType: String(cached.file_type), name: String(cached.name), size: Number(cached.size_bytes) || 0, modified: cached.modified_at || null };
    } else {
      let cursor = "";
      let found = null;
      let pageCount = 0;
      do {
        const page = await fetch139ListPage(env, credential, parentPath, parentId, cursor, PAGE_SIZE_MAX);
        found = page.items.find(item => item.name === targetName) || null;
        cursor = page.nextCursor;
        pageCount += 1;
        if (found) break;
      } while (cursor && pageCount < CURSOR_WALK_MAX);
      if (!found) throw new Provider139Error("139 雲盤找不到路徑：" + targetPath, 404, "FILE_NOT_FOUND");
      resolved = { path: targetPath, fileId: found.fileId, fileType: found.type === "folder" ? "folder" : "file", name: found.name, size: found.size, modified: found.updatedAt };
    }
    if (i < segments.length - 1 && resolved.fileType !== "folder") {
      throw new Provider139Error("139 路徑中包含非資料夾項目。", 400, "INVALID_PATH");
    }
    parentPath = targetPath;
    parentId = resolved.fileId;
  }
  return resolved;
}

async function getCursorForPage(env, credential, path, folderId, wantedPage, pageSize) {
  const cached = await env.DB.prepare(
    "SELECT cursor FROM source_139_page_cursors WHERE path = ? AND folder_file_id = ? AND page_number = ?"
  ).bind(path, folderId, wantedPage).first();
  if (cached) return String(cached.cursor || "");
  let cursor = "";
  for (let page = 1; page < wantedPage; page++) {
    const result = await fetch139ListPage(env, credential, path, folderId, cursor, pageSize);
    cursor = result.nextCursor;
    if (!cursor) return null;
    await env.DB.prepare(
      "INSERT INTO source_139_page_cursors (path, folder_file_id, page_number, cursor, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(path, folder_file_id, page_number) DO UPDATE SET cursor=excluded.cursor, updated_at=CURRENT_TIMESTAMP"
    ).bind(path, folderId, page + 1, cursor).run();
  }
  return cursor;
}

export async function list139Directory(env, rawPath, page = 1, perPage = 100) {
  const path = cleanPath(rawPath);
  const safePage = Number.isSafeInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1;
  const pageSize = Number.isSafeInteger(Number(perPage)) && Number(perPage) > 0 ? Math.min(PAGE_SIZE_MAX, Number(perPage)) : PAGE_SIZE_MAX;
  if (safePage > CURSOR_WALK_MAX) throw new Provider139Error("139 目錄頁數超過本次請求上限。", 400, "PAGE_LIMIT");
  const credential = await activeCredential(env);
  const folder = await resolve139Path(env, credential, path);
  if (folder.fileType !== "folder") throw new Provider139Error("選取的 139 路徑不是資料夾。", 400, "NOT_A_FOLDER");
  const cursor = await getCursorForPage(env, credential, path, folder.fileId, safePage, pageSize);
  if (cursor === null) return { code: 200, message: "success", data: { content: [], total: (safePage - 1) * pageSize, page: safePage, per_page: pageSize, has_more: false } };
  const result = await fetch139ListPage(env, credential, path, folder.fileId, cursor, pageSize);
  const content = result.items.map(item => ({
    name: item.name,
    is_dir: item.type === "folder",
    size: item.size,
    modified: item.updatedAt,
    file_id: item.fileId
  }));
  if (result.nextCursor) {
    await env.DB.prepare(
      "INSERT INTO source_139_page_cursors (path, folder_file_id, page_number, cursor, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(path, folder_file_id, page_number) DO UPDATE SET cursor=excluded.cursor, updated_at=CURRENT_TIMESTAMP"
    ).bind(path, folder.fileId, safePage + 1, result.nextCursor).run();
  } else {
    await env.DB.prepare("DELETE FROM source_139_page_cursors WHERE path = ? AND folder_file_id = ? AND page_number > ?")
      .bind(path, folder.fileId, safePage).run();
  }
  const total = (safePage - 1) * pageSize + content.length + (result.nextCursor ? 1 : 0);
  return { code: 200, message: "success", data: { content, total, page: safePage, per_page: pageSize, has_more: Boolean(result.nextCursor) } };
}

export async function get139FileInfo(env, rawPath, requestedFileId = "") {
  // The browser's historical fileId is intentionally not authoritative. Resolve
  // from the current linked account's D1 path mapping to prevent cross-account IDs.
  void requestedFileId;
  const path = cleanPath(rawPath);
  const credential = await activeCredential(env);
  // Only use a cached ID that still belongs to this path in the currently linked
  // account. Never trust a file ID supplied by a stale browser catalogue row.
  const storedRef = await readCachedFileRef(env, path);
  const resolved = storedRef
    ? { path, fileId: String(storedRef.file_id), fileType: String(storedRef.file_type), name: String(storedRef.name), size: Number(storedRef.size_bytes) || 0, modified: storedRef.modified_at || null }
    : await resolve139Path(env, credential, path);
  if (resolved.fileType === "folder") {
    return { code: 200, message: "success", data: { name: resolved.name, is_dir: true, size: 0, file_id: resolved.fileId } };
  }
  const payload = await requestPersonalNew(env, credential, "/file/getDownloadUrl", { fileId: resolved.fileId }, 25000);
  const data = payload?.data;
  if (!isObject(data)) throw new Provider139Error("139 未回傳音訊下載資訊。");
  const useCdn = data.cdnSwitch === true && Boolean(data.cdnUrl);
  const rawUrl = safeDirectUrl(useCdn ? data.cdnUrl : data.url);
  return {
    code: 200,
    message: "success",
    data: {
      name: resolved.name,
      is_dir: false,
      size: resolved.size || 0,
      modified: resolved.modified || null,
      file_id: resolved.fileId,
      raw_url: rawUrl,
      download_url: rawUrl
    }
  };
}

export function respond139Error(cause) {
  if (cause instanceof Provider139Error) return error(cause.message, cause.status);
  return error("中國移動雲盤 139 請求失敗，請稍後再試。", 502);
}
