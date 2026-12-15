# Production deployment trigger: 2026-12-15

This documentation-only commit intentionally advances the configured
Cloudflare Pages production branch (`main`) so the connected Pages project
can run a fresh Production deployment from the latest revision.

The deployment must include the Local OpenList playback module singleton fix
merged in commit `9f1427580f40a765173652287caf22d8f9a9a6cd` (PR #28):
the app shell and library UI now share the same versioned OpenList client
module instance, and the PWA shell cache is advanced to v11.

This marker is outside the Pages build output directory (`pages`) and does
not change application assets, D1 data, R2 objects, scan checkpoints,
playlists, listening history, source credentials, or original media files.
