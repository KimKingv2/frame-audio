# FRAME Audio · Cloudflare storage, server-side credentials and deployment

FRAME Audio uses Pages Functions as its same-origin API, D1 for catalogue / scan / listening data, and R2 for deduplicated artwork. VPS Alist, OpenList Worker and phone-browser LAN OpenList are interchangeable read-only sources.

## Required Cloudflare resources

- D1 database: `frame-audio-catalog`, binding `DB`
- R2 bucket: `frame-audio-artwork`, binding `ARTWORKS`
- Secret: `FRAME_AUDIO_API_ADMIN_TOKEN` (FRAME Audio internal API admin gate)
- Secret: `FRAME_139_CREDENTIAL_KEY` (32-byte base64url AES-256-GCM key for the 139 Authorization envelope; Preview and Production must use separate keys)
- Shared KV namespace: `media-platform-auth-cache`; binding variable: `MEDIA_AUTH_TOKEN_CACHE` (short-lived upstream JWT cache shared by media apps)
- Secrets: `ALIST_VPS_USERNAME`, `ALIST_VPS_PASSWORD`; Text: `ALIST_VPS_API_BASE_URL`
- Secrets: `OPENLIST_WORKER_USERNAME`, `OPENLIST_WORKER_PASSWORD`; Text: `OPENLIST_WORKER_API_BASE_URL`
- Secrets: `ALIST_MOBILE_DEVICE_USERNAME`, `ALIST_MOBILE_DEVICE_PASSWORD`; Text: `ALIST_MOBILE_DEVICE_API_BASE_URL`

VPS / Worker / Mobile Device service-account credentials are read only by Pages Functions. The separate 139 source does not use those account passwords: the Firefox extension transfers the Authorization value from the official 139 web session, and Pages Functions encrypt it before storing it in D1. Functions obtain upstream JWTs through each provider login API. JWTs are cached in the optional `MEDIA_AUTH_TOKEN_CACHE` KV binding with an expiry TTL and in isolate memory; they are never sent to the browser or stored in D1/R2. Without KV, the application falls back to isolate-memory caching and re-authenticates after a cold start. The existing `FRAME_AUDIO_API_ADMIN_TOKEN` remains a separate application-level gate; do not replace it with an Alist Token or combine the values.

## Environment settings

Open **Workers & Pages → frame-audio → Settings → Variables and Secrets**. Apply the new automatic-login credentials to **Preview first**. Keep Production unchanged until all three Preview sources pass testing:

| Name | Type | Value |
|---|---|---|
| `ALIST_VPS_API_BASE_URL` | Text | `https://drive.kimkingv2.top` |
| `ALIST_VPS_USERNAME` | Secret | Dedicated read-only VPS Alist username |
| `ALIST_VPS_PASSWORD` | Secret | Dedicated read-only VPS Alist password |
| `OPENLIST_WORKER_API_BASE_URL` | Text | Your OpenList Worker API base URL |
| `OPENLIST_WORKER_USERNAME` | Secret | Dedicated OpenList Worker username |
| `OPENLIST_WORKER_PASSWORD` | Secret | Dedicated OpenList Worker password |
| `ALIST_MOBILE_DEVICE_API_BASE_URL` | Text | `https://nas.kimkingv2.top` |
| `ALIST_MOBILE_DEVICE_USERNAME` | Secret | Dedicated Mobile Device Alist username |
| `ALIST_MOBILE_DEVICE_PASSWORD` | Secret | Dedicated Mobile Device Alist password |
| `FRAME_AUDIO_API_ADMIN_TOKEN` | Secret | Existing FRAME Audio internal API admin Secret |

All three server-side providers now require their dedicated username/password Secrets for automatic login and renewal. Static API Token authentication and the `*_API_TOKEN` compatibility aliases have been removed from the application; old Token Secrets are ignored and may be deleted from Pages environment settings after the new deployment is verified. Never paste Secrets into the website, GitHub, URLs or chat. The site shows only whether a profile is configured and never reveals credentials or JWTs.

Keep using the existing D1 and R2 resources. Under **Settings → Bindings → KV namespace bindings**, create or select the shared Preview namespace `media-platform-auth-cache` and bind it with variable name `MEDIA_AUTH_TOKEN_CACHE` in every media application's Preview project. This Preview namespace may be shared by trusted Preview media apps, but must remain separate from Production. The application still works without KV using per-isolate memory cache, but cold starts will perform a new login. To reuse a JWT across separate media applications, they must use the same namespace, identical provider identity/base URL/username cache-key derivation, the `media-platform:provider-auth:v1` key prefix, and matching `Client-Id: media-platform-server-{provider}` on both login and API requests. Production must have its own three provider username/password Secret pairs and a separate Production KV namespace binding before switching traffic to the password-only build. After adding or changing environment values or bindings, redeploy the matching branch.

## D1 migrations

Run only the active migrations, in order, when the corresponding schema is not already present:

1. `migrations/0001_catalog.sql` — Music tracks, folders and scan checkpoints.
2. `migrations/0002_podcasts.sql` — Podcast shows and episodes.
3. `migrations/0003_listening.sql` — playback progress, Podcast playback speed and listening events.
4. `migrations/0005_catalog_meta.sql` — precomputed per-category row counts and independent revisions used by cursor-based catalogue pagination.
5. `migrations/0006_139_source.sql` — encrypted 139 Authorization envelope, Personal New path/fileId mapping, and pageCursor cache.

`migrations/0004_connection_settings.sql` is retired/no-op and is not required. `0005_catalog_meta.sql` is the active catalogue-read optimization migration and must be applied separately to the Preview and Production D1 databases after the first three migrations. It seeds lightweight counters from existing rows and installs insert/delete triggers; it does not drop or rebuild catalogue, listening, or artwork data. The previous D1 credential-storage approach has been removed. If an earlier test created an unused `connection_settings` table, leave it untouched; the current application ignores it.

## Cloudflare Access and APIs

Protect `frame-audio.pages.dev` and the Preview hostname pattern `*.frame-audio.pages.dev` with Cloudflare Access. Pages middleware rejects `/api/*`, `/connect/*` and `/v1/*` requests without the Access assertion and injects the FRAME Audio admin Secret only on the server. The Firefox extension Provider Origin must be the exact FRAME Audio Production or Preview HTTPS origin; do not grant it broad all-URLs access.

- `POST /api/openlist/list` and `POST /api/openlist/get`: server-side selected VPS Alist / OpenList Worker requests.
- `GET /api/settings/connections`: read-only base URL and configured-status metadata; never returns Tokens and does not accept writes. It also returns masked 139 link status and expiry, never the Authorization value.
- `GET /connect/139`: Access-protected no-store extension handoff page.
- `POST /v1/139/authorization/import`: accepts one Authorization value from the same-origin handoff page, validates the 139 Personal route, encrypts it with AES-256-GCM, and stores the envelope in D1.
- `DELETE /v1/139/authorization/import`: removes the 139 credential envelope and its path/fileId/cursor caches. Existing Music catalogue, listening data and R2 artwork are preserved.
- D1 / R2 catalogue and artwork endpoints continue using existing bindings.

## LAN-direct source

The phone browser calls the separate LAN OpenList device directly. Its URL and Token are stored only in the phone browser's local storage. The request bypasses Pages, D1 and R2. Use a least-privilege Token; plain HTTP does not encrypt the Authorization header over Wi-Fi, so use a trusted network and prefer LAN HTTPS where available. Allow the exact FRAME Audio Preview / Production origins in LAN OpenList CORS, including `Authorization` and `Content-Type`; Chrome may request Local Network Access permission.

## Media delivery

HTML5 Audio connects directly to the Alist-provided `raw_url`; Cloudflare does not proxy or transcode the full audio stream. Bounded metadata Range requests go from the browser to the final raw media host, which may need CORS. VPS / Worker API requests are server-to-server and do not require Alist API browser CORS. Indexing remains user-triggered. No catalogue data or R2 artwork is migrated, reset or rebuilt by this credential change.

## China Mobile 139 Personal New source

This source is independent from the Alist/OpenList account-password profiles.

### Preview-only setup

1. Apply `migrations/0006_139_source.sql` to the Preview D1 database after the existing migrations.
2. Generate a random 32-byte key, encode it as unpadded Base64URL, and save it as the Preview Secret `FRAME_139_CREDENTIAL_KEY`. Do not put the key in Wrangler files, GitHub, D1, logs, or ChatGPT. Production must use a different key.
3. Ensure the Preview hostname is behind Cloudflare Access and that Access protects `/connect/*` and `/v1/*` as well as the existing `/api/*`.
4. Install a signed Firefox extension build or use a temporary development install from the Provider branch source. In its options, set the exact FRAME Audio Preview origin `https://feat-139-cloud-drive-source.frame-audio.pages.dev`. Production origin is `https://frame-audio.pages.dev`.
5. Sign in to `https://yun.139.com/w/` normally. Arm the extension only for that tab, refresh/open the file list, then send the captured Authorization to the FRAME Audio Preview handoff page. The extension never asks for the 139 password, SMS code, or Cookie.
6. A successful link stores an AES-256-GCM envelope, masked display label, Personal route host and expiry. No media content is copied to D1 or R2.
7. Run a small directory listing and one-file playback test. Confirm the final media request goes directly to the returned HTTPS CDN URL and that Range/206 works. Browser metadata parsing may also require CORS on the CDN host. Do not fix a CORS failure by proxying media bytes through Pages.

### Important limits

- The Authorization format, mcloud-sign, route policy, Personal New list and download URL operations are based on public reverse-engineered OpenList/Alist research, not an official China Mobile API contract.
- No real 139 account has been tested by this source branch. The fixed request metadata, route response, actual browser request host and real CDN CORS/Range behavior remain unverified.
- The current Authorization `accountName` is used only to produce a masked label and is not stored as a D1 column. Its stability as a canonical immutable account ID is not assumed.
- Automatic refresh is attempted only with the 139 token refresh endpoint while the token is still unexpired. There is no password or MailCookies fallback. When the credential is rejected/expired, the connection status becomes `reauth_required` and the user must re-login to the official page and capture again.
- The Preview and Production `FRAME_139_CREDENTIAL_KEY` secrets must remain separate and stable while data encrypted by them exists. Changing a key without re-encrypting the row makes the saved credential undecryptable.
- Relinking a different 139 account clears only `source_139_file_refs` and `source_139_page_cursors`; existing catalogue paths, tracks, playlists, listening history, and R2 artwork are preserved.
