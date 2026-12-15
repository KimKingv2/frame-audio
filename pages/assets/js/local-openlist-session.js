const SESSION_DB = "frame-audio-local-openlist-secure";
const SESSION_STORE = "vault";
const SESSION_KEY_ID = "aes-gcm-key-v1";
const SESSION_DATA_ID = "credentials-v1";
const LEGACY_SESSION_STORAGE_KEY = "frame-audio-local-openlist-session-v1";
const ANDROID_BRIDGE_NAME = "FrameAudioLocalOpenListSecure";

let dbPromise = null;
let bridgeHandlerInstalled = false;
let bridgeInstance = null;
let requestSequence = 0;
const pendingRequests = new Map();

function isAndroidShell() {
  return !!window.FrameAudioAndroid;
}

function normalizeStoredBaseUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (!["http:", "https:"].includes(url.protocol) ||
        url.username || url.password || url.search || url.hash) return "";
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function openSessionDb() {
  if (!window.indexedDB || !window.crypto?.subtle) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(SESSION_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        db.createObjectStore(SESSION_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error("無法開啟本機加密儲存。"));
    request.onblocked = () => reject(new Error("本機加密儲存正被其他頁面佔用。"));
  }).catch(() => {
    dbPromise = null;
    return null;
  });
  return dbPromise;
}

async function dbRequest(mode, operation) {
  const db = await openSessionDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(SESSION_STORE, mode);
      const request = operation(transaction.objectStore(SESSION_STORE));
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error || new Error("本機加密儲存操作失敗。"));
      transaction.onabort = () => reject(transaction.error || new Error("本機加密儲存交易中止。"));
    } catch (error) {
      reject(error);
    }
  });
}

function encodeBase64(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return window.btoa(binary);
}

function decodeBase64(value) {
  const binary = window.atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function getBrowserKey(createIfMissing) {
  const existing = await dbRequest("readonly", store => store.get(SESSION_KEY_ID));
  if (existing?.key) return existing.key;
  if (!createIfMissing) return null;
  const generated = await window.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  try {
    await dbRequest("readwrite", store => store.add({ id: SESSION_KEY_ID, key: generated }));
  } catch (_) {}
  const saved = await dbRequest("readonly", store => store.get(SESSION_KEY_ID));
  if (!saved?.key) throw new Error("瀏覽器無法保存不可匯出的 AES 金鑰。");
  return saved.key;
}

async function clearBrowserSession() {
  const db = await openSessionDb();
  if (!db) return;
  await Promise.all([
    dbRequest("readwrite", store => store.delete(SESSION_DATA_ID)),
    dbRequest("readwrite", store => store.delete(SESSION_KEY_ID))
  ]);
}

async function loadBrowserSession() {
  try {
    const record = await dbRequest("readonly", store => store.get(SESSION_DATA_ID));
    if (!record) return null;
    if (Number(record.version) !== 1) throw new Error("不支援的本機憑證格式。");
    const key = await getBrowserKey(false);
    if (!key) throw new Error("本機 AES 金鑰不存在。");
    const plaintext = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64(record.iv), tagLength: 128 },
      key,
      decodeBase64(record.ciphertext)
    );
    const payload = JSON.parse(new TextDecoder().decode(plaintext));
    const baseUrl = normalizeStoredBaseUrl(payload?.baseUrl);
    const token = String(payload?.token || "");
    if (!baseUrl || !token) throw new Error("本機加密憑證內容不完整。");
    return { baseUrl, token };
  } catch (_) {
    await clearBrowserSession();
    return null;
  }
}

async function saveBrowserSession(baseUrl, token) {
  try {
    const db = await openSessionDb();
    if (!db) return false;
    const key = await getBrowserKey(true);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify({ baseUrl, token }));
    const ciphertext = await window.crypto.subtle.encrypt(
      { name: "AES-GCM", iv, tagLength: 128 },
      key,
      plaintext
    );
    await dbRequest("readwrite", store => store.put({
      id: SESSION_DATA_ID,
      version: 1,
      iv: encodeBase64(iv),
      ciphertext: encodeBase64(new Uint8Array(ciphertext))
    }));
    const verified = await loadBrowserSession();
    return !!(verified && verified.baseUrl === baseUrl && verified.token === token);
  } catch (_) {
    return false;
  }
}

function getNativeBridge() {
  const bridge = window[ANDROID_BRIDGE_NAME];
  return bridge && typeof bridge.postMessage === "function" ? bridge : null;
}

function installBridgeHandler(bridge) {
  if (bridgeHandlerInstalled && bridgeInstance === bridge) return;
  bridgeHandlerInstalled = true;
  bridgeInstance = bridge;
  bridge.onmessage = event => {
    let response = {};
    try {
      response = JSON.parse(String(event?.data || "{}"));
    } catch (_) {}
    const requestId = String(response.requestId || "");
    const pending = pendingRequests.get(requestId);
    if (!pending) return;
    pendingRequests.delete(requestId);
    window.clearTimeout(pending.timer);
    pending.resolve(response);
  };
}

function nativeRequest(action, payload = {}, timeoutMs = 5000) {
  if (!isAndroidShell()) return Promise.resolve(null);
  const bridge = getNativeBridge();
  if (!bridge) return Promise.resolve(null);
  installBridgeHandler(bridge);
  const requestId = "audio-local-openlist-" + Date.now() + "-" + (++requestSequence);
  const waitMs = Math.max(1000, Math.min(190000, Number(timeoutMs) || 5000));
  return new Promise(resolve => {
    const timer = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      resolve(null);
    }, waitMs);
    pendingRequests.set(requestId, { resolve, timer });
    try {
      bridge.postMessage(JSON.stringify({ requestId, action, ...payload }));
    } catch (_) {
      window.clearTimeout(timer);
      pendingRequests.delete(requestId);
      resolve(null);
    }
  });
}

export async function requestNativeOpenListApi({
  baseUrl, operation, payload = {}, token = "", timeoutMs = 45000
} = {}) {
  if (!isAndroidShell()) return null;
  if (!getNativeBridge()) {
    throw new Error("Android 原生 Local OpenList 安全橋接不可用，請更新 Android 套殼。");
  }
  const normalizedBase = normalizeStoredBaseUrl(baseUrl);
  if (!normalizedBase || !["login", "list", "get"].includes(String(operation || ""))) {
    throw new Error("Android 原生 Local OpenList 請求參數不正確。");
  }
  const boundedTimeout = Math.max(1000, Math.min(180000, Number(timeoutMs) || 45000));
  const response = await nativeRequest("api", {
    baseUrl: normalizedBase,
    operation: String(operation),
    payload,
    token: String(token || ""),
    timeoutMs: boundedTimeout
  }, boundedTimeout + 10000);
  if (!response) {
    throw new Error("Android 原生 Local OpenList API 請求逾時或未收到回覆。");
  }
  if (response.ok !== true) {
    throw new Error(String(response.error || "Android 原生 Local OpenList API 請求失敗。").slice(0, 240));
  }
  const status = Number(response.status);
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new Error("Android 原生 Local OpenList API 回傳狀態無效。");
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    bodyText: String(response.bodyText || "")
  };
}

export async function restoreLocalOpenListSession(expectedBaseUrl = "") {
  let credentials = null;
  let storageLabel = "";
  if (isAndroidShell()) {
    const result = await nativeRequest("load");
    credentials = result?.ok ? result.credentials : null;
    if (credentials) storageLabel = "Android Keystore";
  }
  if (!credentials) {
    credentials = await loadBrowserSession();
    if (credentials) storageLabel = "Web Crypto / IndexedDB";
  }

  const expected = normalizeStoredBaseUrl(expectedBaseUrl);
  if (credentials) {
    const normalized = normalizeStoredBaseUrl(credentials.baseUrl);
    if (!normalized || normalized !== String(credentials.baseUrl) || (expected && normalized !== expected)) {
      if (isAndroidShell()) await nativeRequest("clear");
      await clearBrowserSession();
      credentials = null;
    } else {
      return {
        baseUrl: normalized,
        token: String(credentials.token || ""),
        persisted: true,
        storageLabel
      };
    }
  }

  // Migrate the previous tab-scoped plaintext token once. It is removed only
  // after a secure destination has been verified, so upgrades do not force
  // a needless login when IndexedDB or Android Keystore is temporarily busy.
  try {
    const legacy = JSON.parse(sessionStorage.getItem(LEGACY_SESSION_STORAGE_KEY) || "null");
    const legacyBase = normalizeStoredBaseUrl(legacy?.baseUrl);
    const legacyToken = String(legacy?.token || "");
    if (!legacyBase || !legacyToken || (expected && legacyBase !== expected)) {
      if (legacy) sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
      return null;
    }
    const saved = await saveLocalOpenListSession({ baseUrl: legacyBase, token: legacyToken });
    if (saved.persisted) {
      sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
      return { baseUrl: legacyBase, token: legacyToken, ...saved };
    }
    return {
      baseUrl: legacyBase,
      token: legacyToken,
      persisted: false,
      storageLabel: "舊版分頁暫存"
    };
  } catch (_) {
    try { sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY); } catch {}
    return null;
  }
}

export async function saveLocalOpenListSession({ baseUrl, token }) {
  const normalized = normalizeStoredBaseUrl(baseUrl);
  const safeToken = String(token || "");
  if (!normalized || !safeToken || safeToken.length > 8192) {
    throw new Error("本地 OpenList 加密憑證格式不正確。");
  }
  if (isAndroidShell()) {
    const result = await nativeRequest("save", { baseUrl: normalized, token: safeToken });
    if (result?.ok && result.saved) {
      await clearBrowserSession();
      try { sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY); } catch {}
      return { persisted: true, storageLabel: "Android Keystore" };
    }
  }
  const persisted = await saveBrowserSession(normalized, safeToken);
  if (persisted) {
    try { sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY); } catch {}
  }
  return {
    persisted,
    storageLabel: persisted ? "Web Crypto / IndexedDB" : "目前頁面記憶體"
  };
}

export async function clearLocalOpenListSession({ requireNativeClear = false } = {}) {
  let nativeError = null;
  if (isAndroidShell()) {
    const bridge = getNativeBridge();
    if (bridge) {
      const result = await nativeRequest("clear");
      if (!result?.ok || !result.cleared) {
        nativeError = new Error("Android Keystore 憑證清除未獲確認。請保持 App 開啟後重試登出。");
      }
    } else if (requireNativeClear) {
      nativeError = new Error("目前無法連接 Android Keystore 安全橋接，尚不能確認原生憑證已清除。請重開 App 後重試登出。");
    }
  }
  await clearBrowserSession();
  try { sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY); } catch {}
  if (nativeError) throw nativeError;
}
