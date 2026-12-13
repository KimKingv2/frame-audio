import { error, json, requireAdmin } from "../../_lib/api.js";

export async function onRequestGet({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;
  if (!env.DB || typeof env.DB.prepare !== "function") return error("D1 binding DB 尚未設定。", 503);

  try {
    const url = new URL(request.url);
    if (url.searchParams.get("kind") === "artworks") {
      const hashes = new Set();
      const statements = [
        "SELECT DISTINCT artwork_hash AS hash FROM tracks WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''",
        "SELECT DISTINCT cover_hash AS hash FROM podcast_shows WHERE cover_hash IS NOT NULL AND cover_hash <> ''",
        "SELECT DISTINCT artwork_hash AS hash FROM podcast_episodes WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''",
        "SELECT DISTINCT artwork_hash AS hash FROM listening_progress WHERE artwork_hash IS NOT NULL AND artwork_hash <> ''"
      ];
      const rowsByTable = await Promise.all(statements.map(async sql => {
        const result = await env.DB.prepare(sql).all();
        if (result?.success === false || !Array.isArray(result?.results)) {
          throw new Error("Artwork manifest query did not return a complete result set.");
        }
        return result.results;
      }));
      for (const rows of rowsByTable) {
        for (const row of rows) {
          const hash = String(row.hash || "").toLowerCase();
          if (/^[a-f0-9]{64}$/.test(hash)) hashes.add(hash);
        }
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
