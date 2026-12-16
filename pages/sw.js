/* FRAME Audio PWA service worker.
 * Cache the static application shell only. API, authentication, stream and
 * Range requests always go directly to the network.
 */
const CACHE_NAME = "frame-audio-pwa-shell-v17";
const FONT_CACHE = "frame-audio-fonts-v1";
const FONT_PATH = "/assets/fonts/NotoSansTC-VF.ttf";
const CORE_FONTS = [
  "/assets/fonts/NotoSansTC-VF.ttf?v=20261216-audio-noto-font-r1"
];

const CORE_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/assets/brand/frame-audio-mark.svg?v=20261208-waveform1",
  "/assets/icons/icon-192.png",
  "/assets/icons/icon-512.png",
  "/assets/css/metadata.css",
  "/assets/css/library.css?v=20261117-podcast-cover-simple1",
  "/assets/css/interaction.css?v=20261214-queue-search-r1",
  "/assets/css/pwa.css?v=20261208-pwa1",
  "/assets/css/now-playing-controls.css?v=20261216-unified-now-playing-visual-r2",
  "/assets/js/app.js?v=20261216-unified-now-playing-controls-r2",
  "/assets/js/local-openlist-session.js?v=20261215-android-native-openlist-api-r1",
  "/assets/js/now-playing-marquee.js?v=20261208-dock-marquee2",
  "/assets/js/pwa.js?v=20261208-pwa1",
  "/assets/js/openlist-client.js?v=20261215-android-native-openlist-api-r1",
  "/assets/js/metadata-inspector.js?v=20261117-download-native1",
  "/assets/js/metadata-inspector.js?v=20261116-provider-module-singleton7",
  "/assets/js/podcast-scanner.js?v=20261208-scan-time-limit-20000s",
  "/assets/js/library-ui.js?v=20261216-unified-now-playing-controls-r2",
  "/assets/js/search-normalization.js?v=20261214-bilingual-search-r1",
  "/assets/js/player-effects.js?v=20261214-track-switch-pop-r1",
  "/assets/js/catalog-cache.js?v=20261214-track-catalog-paint-r1"
];

function isAppDocument(response, requestedUrl) {
  if (!response || !response.ok) return false;
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) return false;

  const finalUrl = new URL(response.url || requestedUrl);
  return finalUrl.origin === self.location.origin && finalUrl.pathname === "/";
}

function isCacheableStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname === "/manifest.webmanifest") return true;
  if (!url.pathname.startsWith("/assets/")) return false;

  return /\.(?:css|js|mjs|svg|png|webp|ico|woff2?|ttf)$/i.test(url.pathname);
}


async function pruneFontVersions(cache, currentUrl) {
  const current = new URL(currentUrl);
  const keys = await cache.keys();
  await Promise.all(keys.filter(key => {
    const candidate = new URL(key.url);
    return candidate.pathname === current.pathname && candidate.href !== current.href;
  }).map(key => cache.delete(key)));
}

function isCacheablePersistentFont(response, expectedUrl) {
  if (!response || !response.ok || response.status !== 200 || response.redirected) return false;
  if (response.type !== "basic") return false;
  const finalUrl = new URL(response.url || expectedUrl);
  if (finalUrl.origin !== self.location.origin) return false;
  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (cacheControl.includes("no-store")) return false;
  if ((response.headers.get("Content-Disposition") || "").toLowerCase().includes("attachment")) return false;
  return (response.headers.get("Content-Type") || "").toLowerCase().includes("font");
}

async function precachePersistentFont(path) {
  const url = new URL(path, self.location.origin);
  const request = new Request(url.href, {
    method: "GET",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "default"
  });
  const cache = await caches.open(FONT_CACHE);
  try {
    if (await cache.match(request)) {
      await pruneFontVersions(cache, url.href);
      return;
    }

    // Migrate an exact font response from any prior shell cache before fetching.
    const names = await caches.keys();
    for (const name of names.filter(value => value.startsWith("frame-audio-pwa-shell-"))) {
      const legacy = await caches.open(name);
      const cached = await legacy.match(request);
      if (isCacheablePersistentFont(cached, url.href)) {
        await cache.put(request, cached.clone());
        await pruneFontVersions(cache, url.href);
        return;
      }
    }

    const response = await fetch(request);
    if (isCacheablePersistentFont(response, url.href)) {
      await cache.put(request, response.clone());
      await pruneFontVersions(cache, url.href);
    }
  } catch (_) {
    // A transient font-origin failure must not prevent the Audio shell update.
  }
}

async function handlePersistentFontAsset(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (isCacheablePersistentFont(response, request.url)) {
      await cache.put(request, response.clone());
      await pruneFontVersions(cache, request.url);
    }
    return response;
  } catch (_) {
    return Response.error();
  }
}

async function preloadApplicationShell() {
  const cache = await caches.open(CACHE_NAME);
  const responses = await Promise.all(CORE_ASSETS.map(async (path) => {
    const request = new Request(new URL(path, self.location.origin), {
      method: "GET",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "reload"
    });
    const response = await fetch(request);

    if (!response.ok) {
      throw new Error("PWA shell resource failed: " + path + " (HTTP " + response.status + ")");
    }

    const finalUrl = new URL(response.url || request.url);
    if (finalUrl.origin !== self.location.origin) {
      throw new Error("PWA shell resource redirected outside the app origin: " + path);
    }
    if (path === "/" && !isAppDocument(response, request.url)) {
      throw new Error("The root request did not return the FRAME Audio application shell. Access may need re-authentication.");
    }
    return { request, response };
  }));

  for (const item of responses) {
    await cache.put(item.request, item.response.clone());
  }
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (isAppDocument(response, request.url)) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put("/", response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cachedShell = await cache.match("/");
    if (cachedShell) return cachedShell;

    return new Response(
      "<!doctype html><html lang=\"zh-Hant\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>FRAME Audio</title><body style=\"margin:0;background:#15131d;color:#f0edf6;font:16px system-ui;padding:32px\"><h1>目前無法連線</h1><p>FRAME Audio 需要網路連線驗證 Access 並讀取曲庫。請恢復網路後重新開啟。</p></body></html>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const update = fetch(request).then(async (response) => {
    if (response.ok && response.type === "basic") {
      const finalUrl = new URL(response.url || request.url);
      if (finalUrl.origin === self.location.origin) {
        await cache.put(request, response.clone());
      }
    }
    return response;
  });

  if (cached) {
    event.waitUntil(update.catch(() => undefined));
    return cached;
  }

  try {
    return await update;
  } catch {
    return Response.error();
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    await preloadApplicationShell();
    await Promise.all(CORE_FONTS.map(precachePersistentFont));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith("frame-audio-pwa-shell-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.headers.has("range")) return;
  // HTMLMediaElement streams and next-track preloads are network/media-engine
  // resources. Never intercept their audio/video bytes into Cache Storage.
  if (request.destination === "audio" || request.destination === "video") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache private data, Access responses, artwork APIs or catalogue APIs.
  if (/^\/api(?:\/|$)/.test(url.pathname)) return;

  if (url.pathname === FONT_PATH) {
    event.respondWith(handlePersistentFontAsset(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isCacheableStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});
