import { error, json, requireAdmin } from "../../_lib/api.js";

export async function onRequestGet({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB || typeof env.DB.prepare !== "function") return error("D1 binding DB 尚未設定。", 503);

  try {
    const url = new URL(request.url);
    if (url.searchParams.get("kind") === "artworks") {
      const hashes = new Set();
      const trackRows = await env.DB.prepare(
        "SELECT DISTINCT artwork_hash AS hash FROM tracks WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''"
      ).all();
      for (const row of trackRows.results || []) {
        const hash = String(row.hash || "").toLowerCase();
        if (/^[a-f0-9]{64}$/.test(hash)) hashes.add(hash);
      }
      try {
        const [showRows, episodeRows, progressRows] = await Promise.all([
          env.DB.prepare("SELECT DISTINCT cover_hash AS hash FROM podcast_shows WHERE cover_hash IS NOT NULL AND cover_hash <> ''").all(),
          env.DB.prepare("SELECT DISTINCT artwork_hash AS hash FROM podcast_episodes WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''").all(),
          env.DB.prepare("SELECT DISTINCT artwork_hash AS hash FROM listening_progress WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''").all()
        ]);
        for (const row of [...(showRows.results || []), ...(episodeRows.results || []), ...(progressRows.results || [])]) {
          const hash = String(row.hash || "").toLowerCase();
          if (/^[a-f0-9]{64}$/.test(hash)) hashes.add(hash);
        }
      } catch {
        // Podcast and listening tables are optional additive migrations.
      }
      return json({ ok: true, artworkHashes: [...hashes].sort() });
    }

    const [tracks, folders] = await Promise.all([
      env.DB.prepare("SELECT id FROM tracks").all(),
      env.DB.prepare("SELECT id FROM folders").all()
    ]);
    let shows = [];
    let episodes = [];
    try {
      const [showRows, episodeRows] = await Promise.all([
        env.DB.prepare("SELECT id FROM podcast_shows").all(),
        env.DB.prepare("SELECT id FROM podcast_episodes").all()
      ]);
      shows = (showRows.results || []).map(row => row.id);
      episodes = (episodeRows.results || []).map(row => row.id);
    } catch {
      // Podcast tables are an optional additive migration.
    }
    return json({
      ok: true,
      manifest: {
        tracks: (tracks.results || []).map(row => row.id),
        folders: (folders.results || []).map(row => row.id),
        shows,
        episodes
      }
    });
  } catch {
    return error("讀取曲庫同步清單失敗。", 503);
  }
}
