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
const pwaCss = read("pages/assets/css/pwa.css");
const pwaJs = read("pages/assets/js/pwa.js");

assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
assert.match(html, /apple-mobile-web-app-capable/);
assert.match(html, /apple-touch-icon/);
assert.match(html, /assets\/css\/pwa\.css\?v=/);
assert.match(html, /assets\/js\/pwa\.js\?v=/);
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
const staticDispatch = worker.indexOf("if (isCacheableStaticAsset(url))", fetchHandler);
assert.ok(fetchHandler >= 0 && apiExclusion >= 0 && rangeExclusion >= 0 && staticDispatch >= 0, "API, Range and static-resource guards are required.");
assert.ok(apiExclusion < staticDispatch && rangeExclusion < staticDispatch, "Network-only guards must run before static caching.");

console.log("PWA static validation passed.");
console.log("Manifest, 192/512 PNG icons, app-shell precache, safe-area rules and API/Range cache exclusions are valid.");
