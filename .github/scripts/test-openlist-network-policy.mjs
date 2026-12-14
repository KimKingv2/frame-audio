import assert from "node:assert/strict";
import { normalizeOpenListUrl, openListTargetAddressSpace } from "../../pages/assets/js/openlist-client.js";

const allowedTailscale = [
  "http://100.64.0.1:5244",
  "http://100.96.12.34:5244",
  "http://100.127.255.254:5244"
];
for (const url of allowedTailscale) {
  assert.equal(openListTargetAddressSpace(url), "local", url + " must be classified as local");
  assert.equal(normalizeOpenListUrl(url), url, url + " must be accepted for Local OpenList");
}

const outsideTailscale = [
  "http://100.63.255.255:5244",
  "http://100.128.0.1:5244",
  "http://8.8.8.8:5244"
];
for (const url of outsideTailscale) {
  assert.equal(openListTargetAddressSpace(url), "", url + " must not be treated as a local address");
  assert.throws(() => normalizeOpenListUrl(url), /HTTP 只允許/, url + " must reject public/non-local HTTP");
}

assert.equal(normalizeOpenListUrl("http://192.168.1.12:5244"), "http://192.168.1.12:5244");
assert.equal(normalizeOpenListUrl("http://127.0.0.1:5244"), "http://127.0.0.1:5244");
assert.equal(normalizeOpenListUrl("https://openlist.example.com"), "https://openlist.example.com");

console.log("FRAME Audio Local OpenList Tailscale 100.64.0.0/10 URL policy tests passed.");
