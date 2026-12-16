import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pages = path.join(root, "pages");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const exists = (relative) => fs.existsSync(path.join(root, relative));

const html = read("pages/index.html");
const manifest = JSON.parse(read("pages/manifest.webmanifest"));
const worker = read("pages/sw.js");
const nowPlayingControlsCss = read("pages/assets/css/now-playing-controls.css");
const fontFunction = read("functions/assets/fonts/NotoSansTC-VF.ttf.js");
const fontLicense = read("pages/assets/licenses/NotoSansTC-OFL.txt");
const pwaCss = read("pages/assets/css/pwa.css");
const pwaJs = read("pages/assets/js/pwa.js");
const player = read("pages/assets/js/library-ui.js");
const searchNormalization = read("pages/assets/js/search-normalization.js");
const indexHtml = read("pages/index.html");
const catalogCache = read("pages/assets/js/catalog-cache.js");
const artworkManifest = read("functions/api/catalog/manifest.js");
const app = read("pages/assets/js/app.js");
const localSession = read("pages/assets/js/local-openlist-session.js");
const client = read("pages/assets/js/openlist-client.js");
const androidCredentialStore = read("android/app/src/main/java/top/kimkingv2/frameaudio/EncryptedLocalOpenListStore.java");
const androidMain = read("android/app/src/main/java/top/kimkingv2/frameaudio/MainActivity.java");
const androidGradle = read("android/app/build.gradle.kts");
const launcherForeground = read("android/app/src/main/res/drawable/ic_launcher_foreground.xml");

assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
assert.match(html, /apple-mobile-web-app-capable/);
assert.match(html, /apple-touch-icon/);
assert.match(html, /assets\/css\/pwa\.css\?v=/);
assert.match(html, /assets\/js\/pwa\.js\?v=/);
assert.ok(html.includes('<link rel="stylesheet" href="/assets/css/now-playing-controls.css?v=20261216-unified-now-playing-visual-r3">'), "The dedicated Now Playing controls stylesheet is linked after legacy inline styles.");
assert.ok(nowPlayingControlsCss.includes("#player-shuffle.active") && nowPlayingControlsCss.includes("#player-mode.active"), "Shuffle and play-mode active states have dedicated muted styling.");
assert.ok(nowPlayingControlsCss.includes("background-image:none!important") && nowPlayingControlsCss.includes("filter:none!important"), "The new control styles neutralize legacy gradient glyph and brightness filters.");
assert.ok(nowPlayingControlsCss.includes("stroke:currentColor") && nowPlayingControlsCss.includes(".player-utility-icon"), "The controls use crisp, consistent SVG stroke icons.");
assert.ok(html.includes('id="player-shuffle" type="button" aria-label="隨機播放：關閉" aria-pressed="false" title="隨機播放：關閉"><svg class="player-utility-icon"'), "Shuffle has an inline SVG icon before JavaScript initializes.");
assert.ok(html.includes('id="player-mode" type="button" aria-label="順序播放" title="順序播放" data-mode="sequential"><svg class="player-utility-icon"'), "Sequential mode has an inline ordered-list SVG before JavaScript initializes.");
assert.ok(nowPlayingControlsCss.includes("#player-lyrics") && nowPlayingControlsCss.includes("#player-stop") && nowPlayingControlsCss.includes("#player-speed"), "Lyrics, stop and speed controls share the muted control styling.");
assert.ok(nowPlayingControlsCss.includes("#player-lyrics:disabled{") && nowPlayingControlsCss.includes("color:#94879f!important;") && nowPlayingControlsCss.includes("opacity:1!important;"), "The disabled Lyrics button retains the same normal icon brightness as the other controls.");
assert.ok(html.includes('id="player-lyrics" type="button" disabled aria-label="歌詞" title="歌詞"><svg class="player-utility-icon"'), "Lyrics starts with a matching inline SVG icon.");
assert.ok(html.includes('id="player-stop" type="button" aria-label="停止播放" title="停止播放"><svg class="player-utility-icon"'), "Stop starts with a matching inline SVG icon.");
for (const speed of ["0.6","0.7","0.8","0.9","1.0","1.1","1.2","1.3","1.4"]) {
  assert.ok(html.includes('<option value="' + speed + '"' + (speed === "1.0" ? " selected" : "") + '>' + speed + '×</option>'), "The speed selector includes " + speed + "x.");
}
assert.ok(player.includes("function normalizePlayerSpeed(value)") &&
  player.includes("Math.min(14,Math.max(6,Math.round(rate*10)))/10") &&
  player.includes('toFixed(1)'),
  "Restored and selected playback speeds normalize to 0.6x–1.4x in 0.1x increments.");
assert.ok(player.includes('state.speed=normalizePlayerSpeed(rate)') &&
  player.includes('state.speed=normalizePlayerSpeed(position.playbackRate)') &&
  player.includes('normalizePlayerSpeed(saved.item?.playback_rate)'),
  "Legacy queue, position and Podcast per-episode rates are normalized on restore.");
assert.ok(player.includes('state.speed=normalizePlayerSpeed(e.target.value)') &&
  player.includes('e.target.value=playerSpeedOptionValue(state.speed)'),
  "The selected speed is normalized before applying HTMLAudioElement.playbackRate.");
assert.ok(!player.includes("speedSelect.value=String(state.speed)") && player.split("speedSelect.value=playerSpeedOptionValue(state.speed)").length - 1 === 2, "Both saved queue and saved position restore paths select a valid one-decimal menu option.");
assert.ok(html.includes('<link rel="preload" href="/assets/fonts/NotoSansTC-VF.ttf?v=20261216-audio-noto-font-r1" as="font" type="font/ttf" crossorigin>'), "Audio preloads the Reader Noto Sans TC font from its same-origin route.");
assert.ok(html.includes('@font-face{font-family:"NotoSansTC";src:url("/assets/fonts/NotoSansTC-VF.ttf?v=20261216-audio-noto-font-r1") format("truetype");font-style:normal;font-weight:100 900;font-display:block}'), "Audio uses the Noto Sans TC variable font face without an immediate fallback swap.");
assert.ok(html.includes('font-family:"NotoSansTC","PingFang TC","Heiti TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif'), "The global Audio UI uses Noto Sans TC with platform fallbacks.");
assert.match(pwaJs, /navigator\.serviceWorker\.register\("\/sw\.js"/);
assert.match(pwaCss, /safe-area-inset-top/);
assert.match(pwaCss, /safe-area-inset-bottom/);

assert.equal(manifest.name, "FRAME Audio");
assert.equal(manifest.short_name, "FRAME Audio");
assert.equal(manifest.start_url, "/");
assert.equal(manifest.scope, "/");
assert.equal(manifest.display, "standalone");
assert.equal(manifest.theme_color, "#15131d");
assert.equal(manifest.background_color, "#15131d");

for (const size of [192, 512]) {
  const icon = manifest.icons.find((entry) => entry.sizes === size + "x" + size && entry.type === "image/png");
  assert.ok(icon, "Manifest must include a " + size + "px PNG icon.");
  const relative = path.join("pages", icon.src.replace(/^\//, ""));
  assert.ok(exists(relative), "Missing PWA icon: " + relative);
  const bytes = fs.readFileSync(path.join(root, relative));
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Invalid PNG signature: " + relative);
  assert.equal(bytes.readUInt32BE(16), size, "Unexpected icon width: " + relative);
  assert.equal(bytes.readUInt32BE(20), size, "Unexpected icon height: " + relative);
}

const coreMatch = worker.match(/const CORE_ASSETS = \[([\s\S]*?)\];/);
assert.ok(coreMatch, "Service worker must define CORE_ASSETS.");
const corePaths = [...coreMatch[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
assert.ok(corePaths.includes("/"), "Application root must be pre-cached.");
assert.ok(corePaths.includes("/manifest.webmanifest"), "Manifest must be pre-cached.");

for (const url of corePaths) {
  if (url === "/") {
    assert.ok(exists("pages/index.html"), "Missing app shell.");
    continue;
  }
  const pathname = new URL(url, "https://frame-audio.invalid").pathname;
  const relative = path.join("pages", pathname.replace(/^\//, ""));
  assert.ok(exists(relative), "Missing precached PWA resource: " + relative);
}

assert.match(worker, /\^\\\/api\(\?:\\\/\|\$\)/);
assert.match(worker, /request\.headers\.has\("range"\)/);
assert.match(worker, /request\.mode === "navigate"/);
assert.match(worker, /url\.pathname\.startsWith\("\/assets\/"\)/);
assert.match(worker, /response\.type === "basic"/);

const fetchHandler = worker.indexOf('self.addEventListener("fetch"');
const apiExclusion = worker.indexOf('if (/^\\/api(?:\\/|$)/.test(url.pathname)) return;', fetchHandler);
const rangeExclusion = worker.indexOf('if (request.headers.has("range")) return;', fetchHandler);
const mediaExclusion = worker.indexOf('if (request.destination === "audio" || request.destination === "video") return;', fetchHandler);
const staticDispatch = worker.indexOf("if (isCacheableStaticAsset(url))", fetchHandler);
assert.ok(fetchHandler >= 0 && apiExclusion >= 0 && rangeExclusion >= 0 && mediaExclusion >= 0 && staticDispatch >= 0, "API, Range, audio/video and static-resource guards are required.");
assert.ok(apiExclusion < staticDispatch && rangeExclusion < staticDispatch && mediaExclusion < staticDispatch, "Network-only guards must run before static caching.");
assert.match(worker, /frame-audio-pwa-shell-v18/);
assert.ok(corePaths.includes("/assets/css/now-playing-controls.css?v=20261216-unified-now-playing-visual-r3"), "The new Now Playing controls stylesheet is precached.");
assert.ok(worker.includes('const FONT_CACHE = "frame-audio-fonts-v1";'), "The font has a separate stable Cache Storage.");
assert.ok(worker.includes('const FONT_PATH = "/assets/fonts/NotoSansTC-VF.ttf";'), "The font route is handled separately from generic static assets.");
assert.ok(worker.includes('/assets/fonts/NotoSansTC-VF.ttf?v=20261216-audio-noto-font-r1'), "The persistent font uses a versioned cache key.");
assert.ok(worker.includes("async function precachePersistentFont(path)") && worker.includes("async function handlePersistentFontAsset(request)"), "Font install and runtime handlers are present.");
assert.ok(worker.includes("await Promise.all(CORE_FONTS.map(precachePersistentFont))"), "Install primes the persistent font cache.");
const fontDispatch = worker.indexOf("if (url.pathname === FONT_PATH)");
const staticDispatchForFont = worker.indexOf("if (isCacheableStaticAsset(url))", fetchHandler);
assert.ok(fontDispatch >= 0 && staticDispatchForFont > fontDispatch, "Font Cache First runs before generic static-asset caching.");
assert.ok(worker.includes('name.startsWith("frame-audio-pwa-shell-")'), "Shell cleanup remains scoped to versioned app-shell caches.");
assert.ok(!"frame-audio-fonts-v1".startsWith("frame-audio-pwa-shell-"), "The persistent font cache survives regular shell cleanup.");
assert.ok(fontFunction.includes("raw.githubusercontent.com/KimKingv2/frame-ebook/f526b8817a4de8fa4c1bac53db6db03247f413d0/pages/assets/fonts/NotoSansTC-VF.ttf"), "Audio streams the exact Reader font from a pinned commit.");
assert.ok(fontFunction.includes('"Content-Type": "font/ttf"') && fontFunction.includes("max-age=31536000, immutable"), "The same-origin font response carries the correct MIME type and immutable browser cache header.");
assert.ok(fontLicense.includes("SIL OPEN FONT LICENSE Version 1.1"), "The font license is included.");
assert.ok(corePaths.includes("/assets/js/local-openlist-session.js?v=20261215-android-native-openlist-api-r1"), "Secure Local OpenList session module is precached");
assert.ok(corePaths.includes("/assets/js/openlist-client.js?v=20261215-android-native-openlist-api-r1"), "OpenList client with the Tailscale local-network allowlist is precached");
assert.ok(app.includes('from "./openlist-client.js?v=20261215-android-native-openlist-api-r1"') && player.includes('from "./openlist-client.js?v=20261215-android-native-openlist-api-r1"'), "App and player share one configured OpenList client module instance");
assert.ok(corePaths.includes("/assets/js/app.js?v=20261216-unified-now-playing-controls-r2"), "Updated Audio app entry bundle is precached");
assert.ok(html.includes('/assets/js/app.js?v=20261216-unified-now-playing-controls-r2'), "The HTML entry point requests the versioned app bundle.");
assert.ok(app.includes('from "./library-ui.js?v=20261216-unified-now-playing-controls-r2"'), "The app imports the versioned player UI bundle.");
const modeButtonStart=player.indexOf("function updatePlayerModeButton()");
const shuffleButtonStart=player.indexOf("function updateShuffleButton()");
const shuffleButtonEnd=player.indexOf("function rebuildShuffleOrder(",shuffleButtonStart);
assert.ok(modeButtonStart>=0&&shuffleButtonStart>modeButtonStart&&shuffleButtonEnd>shuffleButtonStart, "The mode and shuffle state renderers remain present.");
const modeButtonSource=player.slice(modeButtonStart,shuffleButtonStart);
const shuffleButtonSource=player.slice(shuffleButtonStart,shuffleButtonEnd);
assert.ok(modeButtonSource.includes("PLAYER_CONTROL_ICONS.sequential") && modeButtonSource.includes("PLAYER_CONTROL_ICONS.repeatOne") && modeButtonSource.includes("PLAYER_CONTROL_ICONS.repeatAll") && modeButtonSource.includes("button.dataset.mode=state.playMode"), "Sequential, repeat-one and repeat-all each select the appropriate SVG and mode state.");
assert.ok(shuffleButtonSource.includes("PLAYER_CONTROL_ICONS.shuffle") && shuffleButtonSource.includes("button.dataset.enabled=String(state.shuffleEnabled)") && shuffleButtonSource.includes('setAttribute("aria-pressed",String(state.shuffleEnabled))'), "Shuffle SVG, data state and accessible pressed state remain synchronized.");
assert.ok(player.includes('$("#player-shuffle")?.addEventListener("click"') && player.includes('$("#player-mode")?.addEventListener("click"'), "Both original playback control click handlers remain intact.");
assert.ok(corePaths.includes("/assets/js/library-ui.js?v=20261216-unified-now-playing-controls-r2"), "Updated player module is precached");
assert.ok(player.includes("function scheduleTrackCatalogWarmup()") &&
  player.includes('ensureCatalogKind("tracks",{renderOnComplete:false})') &&
  player.includes('window.requestIdleCallback(start,{timeout:1200})'),
  "The all-tracks IndexedDB cache and D1 sync are warmed quietly after the home view starts.");
assert.ok(player.includes('void showView("music").finally(scheduleTrackCatalogWarmup);'),
  "All-tracks warm-up is scheduled automatically after initial Music home bootstrap.");
assert.ok(corePaths.includes("/assets/js/search-normalization.js?v=20261214-bilingual-search-r1"), "OpenCC-based search normalizer is precached");
assert.ok(player.includes('from "./search-normalization.js?v=20261214-bilingual-search-r1"'), "Player imports the versioned search normalizer");
assert.ok(searchNormalization.includes("TSCharacters.txt") && searchNormalization.includes("TSPhrases.txt"), "Search normalization includes attributed OpenCC character and phrase dictionaries");
assert.ok(exists("pages/assets/licenses/opencc-data-1.4.2-Apache-2.0.txt") && exists("pages/assets/licenses/NOTICE-opencc-data.txt"), "OpenCC dictionary attribution and license are shipped");
assert.ok(player.includes("normalizeSearchText(state.search)") && player.includes("normalizeSearchText(searchValue)"), "Library and playback-queue searches use the shared simplified/traditional normalizer");
assert.ok(corePaths.includes("/assets/js/player-effects.js?v=20261214-track-switch-pop-r1"), "Audio transition controller module is precached");
assert.ok(player.includes('from "./player-effects.js?v=20261214-track-switch-pop-r1"'), "Player imports the versioned audio transition controller");
assert.ok(indexHtml.includes('id="player-queue-search"'), "Playback queue has its own search field above the heading.");
assert.ok(player.includes('$("#player-queue-search")') && player.includes('playerQueueSearch?.addEventListener("input"'), "Playback queue search filters the queue without reusing the library search.");
assert.ok(player.includes('queueVirtualState.filterQuery!==searchQuery') && player.includes('entry.row.dataset.queueIndex=String(queueIndex)'), "Filtered virtual queue rows retain their real playback queue indexes.");
assert.ok(client.includes("(a === 100 && b >= 64 && b <= 127)") && client.includes("function isLocalIpv4"), "Audio Web allows Tailscale IPv4 100.64.0.0/10 only as a local address space");
assert.ok(client.includes("100.64.0.0/10"), "Audio Web explains its Tailscale HTTP allowlist");
assert.ok(localSession.includes('window.crypto.subtle.generateKey(') && localSession.includes('{ name: "AES-GCM", length: 256 }') && localSession.includes('    false,\n    ["encrypt", "decrypt"]'), "Web credentials use a non-exportable AES-GCM key");
assert.ok(localSession.includes('indexedDB.open(SESSION_DB, 1)'), "Web credentials are persisted in IndexedDB");
assert.ok(localSession.includes('Android Keystore') && localSession.includes('FrameAudioLocalOpenListSecure'), "Android credentials use the native secure bridge");
assert.ok(app.includes("await restoreLocalOpenListSession();") && app.includes("await persistLocalOpenListSession(token, candidateBaseUrl);"), "Audio restores and persists local credentials asynchronously");
assert.ok(app.includes('localSessionStorageLabel === "Android Keystore"') && app.includes("requireNativeClear"), "Audio logout requires native confirmation when credentials were saved in Android Keystore");
assert.ok(app.includes("if (clearError) {") && app.includes("尚未完成登出"), "Audio keeps the logout state visible when secure deletion cannot be confirmed");
assert.ok(localSession.includes("requireNativeClear = false") && localSession.includes("尚不能確認原生憑證已清除"), "Audio native credential clearing reports missing or failed Keystore bridge confirmation");
assert.ok(androidMain.includes("WebViewFeature.WEB_MESSAGE_LISTENER") && androidMain.includes('https://frame-audio.pages.dev') && androidMain.includes("EncryptedLocalOpenListStore"), "Android credential bridge is restricted to the exact Audio origin");
assert.ok(localSession.includes("export async function requestNativeOpenListApi") && localSession.includes('nativeRequest("api"'), "Android Local OpenList API calls use the secure native message bridge");
assert.ok(client.includes("requestNativeOpenListApi") && client.includes('operation: "login"') && client.includes('operation: endpoint'), "Android login/list/get use the native transport while web retains fetch fallback");
assert.ok(androidMain.includes('if ("api".equals(action))') && androidMain.includes("HttpURLConnection") && androidMain.includes('route = "api/auth/login";') && androidMain.includes('route = "api/fs/" + operation;'), "Android native bridge maps only the fixed Local OpenList API endpoints");
assert.ok(androidMain.includes("setInstanceFollowRedirects(false)") && androidMain.includes("maxResponseBytes = 4 * 1024 * 1024"), "Native API transport prevents redirects and caps response bodies");
assert.ok(androidCredentialStore.includes('"AndroidKeyStore"') && androidCredentialStore.includes('"AES/GCM/NoPadding"'), "Android credentials use AES-GCM backed by Android Keystore");

// Manual track switches fade the current media element down and restore its
// original level after the next source starts, without changing direct streams.
assert.ok(player.includes("createAudioVolumeTransitionController(audio)"));
assert.ok(player.includes("audioTransitions.fadeOut(45,isCurrentRequest)"));
assert.ok(player.includes("audioTransitions.fadeIn(65,isCurrentRequest)"));
assert.ok(player.includes("audioTransitions.cancel();"));
assert.ok(player.includes("audioTransitions.restore();"));
assert.ok(player.includes("await audio.play();"));
assert.ok(player.includes("startupTiming.confirmStartedByPlayPromise()") &&
  player.includes("!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA") &&
  player.includes("setPlaybackConnectionStatus(\"已開始播放 · \""),
  "A fulfilled play() promise with current media data can settle the startup notice when the browser omits the playing event.");

// Audio playback remains direct HTMLAudio streaming. Preserve the existing
// next-track preload while keeping original audio bytes out of app-owned stores.
assert.match(player, /audio\.src=info\.raw_url/);
assert.match(player, /warmedAudio\.preload = "auto"/);
assert.match(player, /warmedAudio\.src = info\.raw_url/);
assert.match(player, /durationSeconds - Number\(audio\.currentTime \|\| 0\) > 30/);
assert.match(player, /removeAttribute\("src"\)/);
assert.match(catalogCache, /const DATA_STORES = \["tracks", "folders", "shows", "episodes"\];/);
assert.match(catalogCache, /const ALL_STORES = \[\.\.\.DATA_STORES, "meta"\];/);
assert.doesNotMatch(catalogCache, /createObjectStore\(["'](?:audio|media|blobs)["']/i);
assert.ok(catalogCache.includes("const DB_VERSION = 4;"));
assert.ok(catalogCache.includes("createObjectStore(\"artworks\", { keyPath: \"hash\" })"));
assert.ok(catalogCache.includes("export async function readCachedArtwork"));
assert.ok(catalogCache.includes("export async function writeCachedArtwork"));
assert.ok(catalogCache.includes("export async function pruneArtworkCache"));
assert.ok(catalogCache.includes("MAX_ARTWORK_CACHE_BYTES = 64 * 1024 * 1024"));
assert.match(artworkManifest, /kind.*artworks/);
assert.match(artworkManifest, /SELECT DISTINCT artwork_hash AS hash FROM tracks/);
assert.match(artworkManifest, /SELECT DISTINCT cover_hash AS hash FROM podcast_shows/);
assert.match(artworkManifest, /SELECT DISTINCT artwork_hash AS hash FROM podcast_episodes/);
assert.match(artworkManifest, /SELECT DISTINCT artwork_hash AS hash FROM listening_progress/);
assert.ok(artworkManifest.includes("result?.success === false || !Array.isArray(result?.results)"));
assert.ok(player.includes('api("/api/catalog/manifest?kind=artworks")'));
assert.ok(player.includes("async function syncArtworkCacheIfNeeded()"));
assert.ok(player.includes("pruneArtworkCache(catalogCacheDb, keepHashes)"));
assert.ok(player.includes('document.addEventListener("visibilitychange"'));
assert.ok(player.includes("const changedKinds=new Set(allKinds.filter(kind"));
assert.ok(app.includes('void libraryUI?.refresh?.({kinds:["tracks","folders"],silent:true});'));
assert.ok(app.includes('void libraryUI?.refresh?.({kinds:["shows","episodes"],silent:true});'));
assert.ok(player.includes("function isAndroidNativeShell()"));
assert.ok(player.includes("function getArtworkBlob(hashValue)"));
assert.ok(player.includes("readCachedArtwork(hash)"));
assert.ok(player.includes("writeCachedArtwork(hash,blob)"));
assert.ok(player.includes("getArtworkBlob(artworkHash)"));
assert.ok(player.includes('cache:nativeShell?"no-store":"force-cache"'));
assert.ok(player.includes("for(const url of coverObjectUrls)URL.revokeObjectURL(url)"));
assert.ok(catalogCache.includes("readStoreInBatches(store, (batch, info) => options.onBatch(name, batch, info))"), "IndexedDB cache restore forwards per-batch progress metadata to the catalogue loader.");
assert.ok(player.includes("function shouldDeferTrackCatalogPaint(kind)") && player.includes('return kind==="tracks"&&state.view==="tracks";'), "The all-tracks view waits for a complete sortable catalogue before its first paint.");
const ensureCatalogStart=player.indexOf("async function ensureCatalogKind(kind,options={})");
const ensureCatalogEnd=player.indexOf("async function syncCatalogInBackground()",ensureCatalogStart);
assert.ok(ensureCatalogStart>=0&&ensureCatalogEnd>ensureCatalogStart,"The catalogue loader source is present.");
const ensureCatalogSource=player.slice(ensureCatalogStart,ensureCatalogEnd);
assert.ok(ensureCatalogSource.includes("if(catalogKindsForView(state.view).includes(kind)&&!deferTrackPaint())render();"), "Partial cache/D1 pages do not repaint the all-tracks view.");
assert.ok(ensureCatalogSource.includes("catalogKindRenderSuppressed.add(kind)") && ensureCatalogSource.includes("!catalogKindRenderSuppressed.has(kind)"), "Concurrent view and background refresh callers cannot double-render a completed catalogue.");
assert.ok(player.includes('ensureCatalogKind(kind,{renderOnComplete:false})'), "The view-level catalogue promise performs the single final render.");
assert.ok(player.includes("function updateCatalogLoadingMessage(kind)"), "All-tracks cache and D1 progress remains visible while the complete catalogue is prepared.");

// Android disables only WebView HTTP caching; durable catalogue/user state
// remains available through DOM Storage and IndexedDB.
assert.match(androidMain, /webView\.clearCache\(true\)/);
assert.match(androidMain, /settings\.setCacheMode\(WebSettings\.LOAD_NO_CACHE\)/);
assert.match(androidMain, /settings\.setDomStorageEnabled\(true\)/);
assert.ok(launcherForeground.includes('android:pivotX="54"') && launcherForeground.includes('android:pivotY="54"') && launcherForeground.includes('android:scaleX="0.72"') && launcherForeground.includes('android:scaleY="0.72"'), "Adaptive launcher foreground keeps balanced black margins on all four sides");
assert.match(androidGradle, /versionCode = 7/);
assert.ok(androidGradle.includes('versionName = "0.1.6"'));

console.log("PWA, original-media protection and encrypted Local OpenList session validation passed.");
console.log("Manifest, app shell, API/Range/audio exclusions, direct streaming, next-track preload, artwork-only Android IndexedDB cache and Android no-cache settings are valid.");
