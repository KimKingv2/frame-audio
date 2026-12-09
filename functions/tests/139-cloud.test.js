import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculate139Signature,
  md5Hex,
  parse139Authorization,
  PERSONAL_NEW_ROOT_ID
} from "../_lib/139-cloud.js";

test("139 MD5 helper matches standard RFC 1321 vectors", () => {
  assert.equal(md5Hex(""), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(md5Hex("abc"), "900150983cd24fb0d6963f7d28e17f72");
});

test("139 mcloud-sign composition is deterministic for a known request body", () => {
  const body = '{"userInfo":{"userType":1,"accountType":1,"accountName":"13800138000"},"modAddrType":1}';
  assert.equal(
    calculate139Signature(body, "2026-12-09 17:00:00", "0123456789ABCDEF"),
    "14EE13ECB7201C06D7CE6FEC8B8F4AE4"
  );
});

test("139 Authorization parser extracts only the alias and embedded expiry", () => {
  const now = Date.UTC(2026, 11, 9, 9, 0, 0);
  const expiry = now + 24 * 60 * 60 * 1000;
  const authorization = btoa("legacy:13800138000:session|part|metadata|" + expiry);
  const parsed = parse139Authorization(authorization, now);
  assert.equal(parsed.accountName, "13800138000");
  assert.equal(parsed.expiresAt, expiry);
  assert.equal(parsed.token, "session|part|metadata|" + expiry);
});

test("139 Authorization parser rejects malformed and expired credentials", () => {
  const now = Date.UTC(2026, 11, 9, 9, 0, 0);
  assert.throws(() => parse139Authorization("not-base64", now), error => error.code === "INVALID_AUTHORIZATION");
  const expired = btoa("legacy:13800138000:session|part|metadata|" + (now - 1));
  assert.throws(() => parse139Authorization(expired, now), error => error.code === "REAUTH_REQUIRED");
});

test("139 Personal New root folder ID is slash, not legacy root", () => {
  assert.equal(PERSONAL_NEW_ROOT_ID, "/");
});
