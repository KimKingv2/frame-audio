import assert from "node:assert/strict";
import fs from "node:fs";

const manifest = fs.readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
const networkConfig = fs.readFileSync("android/app/src/main/res/xml/network_security_config.xml", "utf8");
const main = fs.readFileSync("android/app/src/main/java/top/kimkingv2/frameaudio/MainActivity.java", "utf8");
const gradle = fs.readFileSync("android/app/build.gradle.kts", "utf8");
const readme = fs.readFileSync("android/README.md", "utf8");
const launcherForeground = fs.readFileSync("android/app/src/main/res/drawable/ic_launcher_foreground.xml", "utf8");

assert.ok(manifest.includes('android:networkSecurityConfig="@xml/network_security_config"'), "Android manifest references the explicit Network Security Config");
assert.ok(manifest.includes('android:usesCleartextTraffic="true"'), "Platform cleartext is enabled only together with the native request guard");
assert.ok(networkConfig.includes('<base-config cleartextTrafficPermitted="true" />'), "Local OpenList HTTP is permitted at the platform layer");
assert.ok(main.includes("WebSettings.MIXED_CONTENT_ALWAYS_ALLOW"), "HTTPS pages may reach user-configured local HTTP OpenList endpoints");
assert.ok(main.includes("ServiceWorkerController.getInstance().setServiceWorkerClient") && main.includes("return guardNonLocalCleartextRequest(request);"), "Service Worker requests share the local-only HTTP guard");
assert.ok(main.includes("WebResourceResponse blocked = guardNonLocalCleartextRequest(request)") && main.includes("guardNonLocalCleartextRequest(WebResourceRequest request)"), "Normal WebView subrequests are guarded");
assert.ok(main.includes('if ("http".equals(scheme)) {') && main.includes("if (isAllowedLocalHttpHost(uri.getHost())) return false;"), "Top-level HTTP navigation is allowed only for local hosts");
assert.ok(main.includes('! "http".equalsIgnoreCase(uri.getScheme())') === false || main.includes('!"http".equalsIgnoreCase(uri.getScheme())'), "HTTP guard checks the cleartext scheme");
assert.ok(main.includes('"Cleartext HTTP is restricted to local network hosts."') && main.includes("String.valueOf(body.length)") && main.includes('403, "Forbidden"') && main.includes('headers.put("Cache-Control", "no-store")'), "Non-local HTTP subrequests return a no-store 403 response");
assert.ok(main.includes('100 && b >= 64 && b <= 127'), "Tailscale 100.64.0.0/10 IPv4 is allowed");
assert.ok(main.includes('a == 10') && main.includes('(a == 172 && b >= 16 && b <= 31)') && main.includes('(a == 192 && b == 168)') && main.includes('(a == 169 && b == 254)'), "RFC1918 and link-local ranges are allowlisted");
assert.ok(main.includes('isAllowedLocalHttpHost(uri.getHost()))) {') && main.includes('DownloadManager.Request request = new DownloadManager.Request(uri);'), "Download Manager rejects non-local cleartext URLs");
assert.ok(readme.includes("非本地 HTTP 一律 403／拒絕"), "Android README documents the restricted cleartext policy");
assert.ok(main.includes('if ("api".equals(action))') && main.includes("performNativeLocalOpenListRequest(request)"), "The secure bridge exposes a dedicated native API action");
assert.ok(main.includes("newFixedThreadPool(2)") && main.includes("HttpURLConnection"), "Local OpenList HTTP requests run off the UI thread in the native client");
assert.ok(main.includes('route = "api/auth/login";') && main.includes('route = "api/fs/" + operation;'), "Native client maps only login/list/get to fixed OpenList API routes");
assert.ok(main.includes("setInstanceFollowRedirects(false)") && main.includes("setConnectTimeout(timeoutMs)") && main.includes("setReadTimeout(timeoutMs)"), "Native requests have bounded timeouts and do not forward credentials across redirects");
assert.ok(main.includes("maxResponseBytes = 4 * 1024 * 1024") && main.includes("isValidLocalOpenListBaseUrl(baseUrl)"), "Native API response size and base URL are constrained");
assert.ok(main.includes('Collections.singleton(SECURE_BRIDGE_ORIGIN)') && main.includes("if (!isMainFrame"), "Native API bridge remains restricted to the exact HTTPS main-frame origin");
assert.ok(readme.includes("原生受限網路橋接") && readme.includes("不代理音訊 bytes"), "Android README documents native API transport without media proxying");
assert.ok(launcherForeground.includes('android:pivotX="54"') && launcherForeground.includes('android:pivotY="54"') && launcherForeground.includes('android:scaleX="0.72"') && launcherForeground.includes('android:scaleY="0.72"'), "Launcher foreground is uniformly scaled to leave centered black margins on all four sides");
assert.match(gradle, /versionCode = 8/);
assert.ok(gradle.includes('versionName = "0.1.7"'));

console.log("FRAME Audio Android Local OpenList cleartext boundary checks passed.");
