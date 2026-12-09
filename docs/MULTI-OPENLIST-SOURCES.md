# FRAME Audio - Five mutually exclusive sources

FRAME Audio has five possible sources that share one D1 catalogue and R2 artwork store:

1. **VPS Alist** - Pages Functions proxy.
2. **OpenList Worker** - Pages Functions proxy.
3. **Mobile Device Alist** - Pages Functions proxy.
4. **China Mobile 139 Personal New** - official web-session Authorization imported through a Firefox extension, encrypted in D1, and used by the dedicated 139 Personal New adapter.
5. **LAN OpenList** - browser direct to a device on the same LAN or through a private VPN route.

## Active-source isolation

- The last explicitly saved provider is restored on page load.
- Changing the dropdown only changes the pending selection. A source becomes active only after **Save settings and switch / LAN login** is pressed.
- The Test button always tests the saved active provider, never the pending dropdown selection.
- At startup only the saved active server-side provider may be tested. If LAN is active, the page waits for username/password login from a user gesture.
- An unconfigured active server provider is reported unavailable; the app does not silently fall back to a different provider.
- The settings endpoint reads environment bindings and returns endpoint configuration plus a credential-present flag; it does not contact any Alist/OpenList node.
- VPS / Worker / Mobile Device require dedicated username/password Secrets and automatically call `/api/auth/login`. China Mobile 139 does not use those passwords: it uses a separate Authorization captured from the official web session and encrypted with AES-256-GCM in D1. Static API Token authentication and its environment-variable fallbacks have been removed.
- Provider JWTs are cached in the shared `MEDIA_AUTH_TOKEN_CACHE` KV binding with an expiry TTL, plus per-isolate memory. The generic cache prefix is `media-platform:provider-auth:v1`; separate media applications can reuse cached logins only when provider identity, base URL, username, key derivation and `Client-Id: media-platform-server-{provider}` all match. No credentials or JWTs are returned to browser JavaScript. The Mobile Device provider identity is `mobile-device`, and its stable Client-Id is `media-platform-server-mobile-device`.
- The diagnostic page lists all five providers without probing them. Users can select any 2–5 providers, including all five; the 139 checkbox is enabled only when a valid link is present. Only after the explicit Start test button is pressed are the selected providers temporarily activated for this diagnostic run, one at a time. The saved app-wide active provider is not changed. Unselected providers receive no API requests.
- VPS, Worker, Mobile Device and 139 requests include the explicit active provider ID. Unknown IDs are rejected rather than defaulting to VPS. The 139 adapter alone calls Personal New `/file/list` and `/file/getDownloadUrl`; it does not use the existing Alist/OpenList service-account login.
- Outside an explicitly started comparison, no inactive source receives list/get/login/range requests or next-track prefetch requests. During a comparison, only the 2–4 explicitly selected providers are contacted, in sequence; all remaining providers are untouched.

## Cloudflare Preview / Production values

Configure each Pages environment separately. For the Preview migration, create or select the shared KV namespace `media-platform-auth-cache` and bind it as `MEDIA_AUTH_TOKEN_CACHE`. Keep a separate namespace for Production. Add the service-account Secrets below. No static API Token Secret is used or required. Add these Mobile Device values:

| Name | Type |
|---|---|
| `ALIST_MOBILE_DEVICE_API_BASE_URL` | Variable |
| `ALIST_MOBILE_DEVICE_USERNAME` | Secret |
| `ALIST_MOBILE_DEVICE_PASSWORD` | Secret |

Existing settings:

| Source | URL Variable | Username Secret | Password Secret |
|---|---|---|---|
| VPS Alist | `ALIST_VPS_API_BASE_URL` | `ALIST_VPS_USERNAME` | `ALIST_VPS_PASSWORD` |
| OpenList Worker | `OPENLIST_WORKER_API_BASE_URL` | `OPENLIST_WORKER_USERNAME` | `OPENLIST_WORKER_PASSWORD` |
| Mobile Device Alist | `ALIST_MOBILE_DEVICE_API_BASE_URL` | `ALIST_MOBILE_DEVICE_USERNAME` | `ALIST_MOBILE_DEVICE_PASSWORD` |

`FRAME_AUDIO_API_ADMIN_TOKEN` remains a separate Secret for FRAME Audio's own private API gate. Upstream service credentials are read only by Pages Functions, while short-lived JWTs are cached in KV/memory; neither credentials nor JWTs are sent to browser JavaScript or written to D1/R2. Legacy static API Token Secrets are no longer read and may be removed from Pages environment settings after deployment. The Mobile Device endpoint must be an HTTPS URL reachable from Cloudflare Pages Functions; a private RFC1918 address on a home LAN is not reachable from Cloudflare without a suitable tunnel or public route.

## LAN OpenList username/password login

The browser calls `POST /api/auth/login` directly using the LAN URL, username and password, then uses the temporary JWT for `/api/fs/list` and `/api/fs/get`.

- Only the LAN base URL is stored in this browser's `localStorage`.
- Username, password and JWT are never stored in `localStorage`, D1 or Pages Secrets. The password field is cleared after login; the JWT stays in page memory only.
- Reloading requires login again. Switching away from LAN clears its in-memory JWT.
- LAN OpenList must allow CORS from the exact FRAME Audio origin for `POST, OPTIONS`, `Content-Type` and `Authorization`, including `/api/auth/login`, `/api/fs/list` and `/api/fs/get`.
- HTTP does not encrypt credentials on an untrusted Wi-Fi network. Use HTTPS or Tailscale/WireGuard when travelling or on public Wi-Fi.

## Audio delivery and IP visibility

HTML5 Audio still reads the active source's returned `raw_url` directly; Pages does not relay or transcode audio. The final cloud-drive download host sees the browser's public IP during direct playback or Range reads. Active-source isolation ensures only the selected Alist/OpenList node is asked for file information; it does not hide the browser IP from a direct cloud-drive `raw_url`. Hiding this IP requires audio bytes to be proxied through the active node, with bandwidth and latency trade-offs.

## Shared catalogue behavior

All five sources share the same Music and Podcast root paths, D1 tracks/folders/podcasts/scan checkpoints/listening history, and R2 artwork. Verify that each exposes the same absolute path layout before indexing or playing. Switching sources does not clear or rebuild D1/R2.


## Browser LAN troubleshooting

- `/lan-access-diagnostic.html` separates the browser permission state, a no-auth `GET /api/public/settings`, and the credentialed `POST /api/auth/login` preflight path.
- The diagnostic page performs no provider requests on page load. The 139 connection status is read from the same-origin settings endpoint only; no 139 list/get/refresh request is made until the user explicitly selects 139 and starts the comparison. Each LAN request requires an explicit click. The page does not read files from unselected sources or scan the catalogue.
- Login diagnostics never print or persist the username, password, or returned JWT.


## China Mobile 139 Personal New

- The 139 connection is independent from the VPS / Worker / Mobile Device Alist credentials. Link it from the Music settings card using the Firefox 139 capture extension.
- The extension only captures the Basic Authorization value from the selected official 139 tab after the user explicitly arms capture. It does not collect passwords, OTPs, Cookies or unrelated request headers.
- Pages Functions validates the Authorization with a read-only route-policy request, encrypts it with AES-256-GCM using the Cloudflare Secret `FRAME_139_CREDENTIAL_KEY`, and stores the envelope in the additive D1 migration `0006_139_source.sql`.
- The D1 file-reference cache binds Music paths to IDs from the currently linked 139 account. Relinking or disconnecting clears this ID cache and pageCursor cache, not the existing track/folder catalogue, playback history, playlists or R2 artwork.
- Personal New directory pagination uses `pageCursor`; audio playback resolves a short-lived direct URL with `/file/getDownloadUrl`. HTMLAudio and metadata Range requests go directly from the browser to the returned CDN URL. The Pages Function does not proxy audio bytes.
- The authorization header format, request signature and Personal New endpoints are based on reverse-engineered public implementations rather than an official China Mobile API contract. A real account, browser host allowlist, expiry/refresh, CDN Range and browser CORS test are still required before declaring this source production-ready.
- No password or MailCookies fallback exists. When authorization is rejected or expires, the user must sign in to the official 139 page again and capture a new value.
